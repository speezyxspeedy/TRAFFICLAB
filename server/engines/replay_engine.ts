import crypto from 'node:crypto';
import { ENGINE_LIMITS, SENSITIVE_HEADER_NAMES } from '../core/config.js';
import { ApiRequest, KeyValueItem, TestRun } from '../core/types.js';
import { TrafficLabRepository } from '../database/repository.js';
import { executeHttpRequest } from './http_executor.js';
import { computeLatencyMetrics, ExecutionSample } from './metrics_engine.js';
import { WsManager } from '../websocket/ws_manager.js';

export interface ReplayConfigInput {
  workspaceId: string;
  name: string;
  requestIds: string[];
  order: 'sequential' | 'reverse' | 'interleaved';
  delayMs: number;
  maxRequests: number;
  concurrency: number;
  explicitAuthHeaders?: KeyValueItem[];
  overrideTimeoutMs?: number;
}

interface ActiveRunControl {
  runId: string;
  abortController: AbortController;
  paused: boolean;
  resumeResolvers: Array<() => void>;
}

export class ReplayEngine {
  private activeRuns = new Map<string, ActiveRunControl>();

  constructor(
    private readonly repo: TrafficLabRepository,
    private readonly ws: WsManager
  ) {}

  getActiveRunIds(): string[] {
    return Array.from(this.activeRuns.keys());
  }

  pauseRun(runId: string): boolean {
    const ctrl = this.activeRuns.get(runId);
    if (!ctrl || ctrl.paused) return false;
    ctrl.paused = true;
    this.repo.updateTestRun(runId, { status: 'paused' });
    this.ws.broadcast({
      type: 'test:status',
      testRunId: runId,
      timestamp: new Date().toISOString(),
      data: { status: 'paused' },
    });
    return true;
  }

  resumeRun(runId: string): boolean {
    const ctrl = this.activeRuns.get(runId);
    if (!ctrl || !ctrl.paused) return false;
    ctrl.paused = false;
    this.repo.updateTestRun(runId, { status: 'running' });
    this.ws.broadcast({
      type: 'test:status',
      testRunId: runId,
      timestamp: new Date().toISOString(),
      data: { status: 'running' },
    });
    const resolvers = ctrl.resumeResolvers.splice(0);
    resolvers.forEach((r) => r());
    return true;
  }

  stopRun(runId: string): boolean {
    const ctrl = this.activeRuns.get(runId);
    if (!ctrl) return false;
    ctrl.paused = false;
    const resolvers = ctrl.resumeResolvers.splice(0);
    resolvers.forEach((r) => r());
    ctrl.abortController.abort(new Error('Replay stopped by operator'));
    this.repo.updateTestRun(runId, {
      status: 'stopped',
      endedAt: new Date().toISOString(),
    });
    this.ws.broadcast({
      type: 'test:status',
      testRunId: runId,
      timestamp: new Date().toISOString(),
      data: { status: 'stopped' },
    });
    return true;
  }

  private async waitIfPaused(ctrl: ActiveRunControl): Promise<void> {
    if (!ctrl.paused) return;
    await new Promise<void>((resolve) => {
      ctrl.resumeResolvers.push(resolve);
    });
  }

  async startReplay(
    input: ReplayConfigInput,
    options?: { fetchFn?: typeof fetch; dnsResolver?: (h: string) => Promise<Array<{ address: string; family: number }>> }
  ): Promise<TestRun> {
    const requests: ApiRequest[] = [];
    for (const reqId of input.requestIds) {
      const req = this.repo.getRequest(reqId);
      if (req && req.workspace_id === input.workspaceId) {
        requests.push(req);
      }
    }
    if (requests.length === 0) {
      throw new Error('No valid requests selected for replay.');
    }

    const delayMs = Math.min(Math.max(input.delayMs, 0), ENGINE_LIMITS.MAX_REPLAY_DELAY_MS);
    const maxRequests = Math.min(
      Math.max(input.maxRequests, 1),
      ENGINE_LIMITS.MAX_REPLAY_REQUESTS
    );
    const concurrency = Math.min(
      Math.max(input.concurrency || 1, 1),
      ENGINE_LIMITS.MAX_REPLAY_CONCURRENCY
    );

    let ordered = [...requests];
    if (input.order === 'reverse') {
      ordered.reverse();
    } else if (input.order === 'interleaved' && ordered.length > 2) {
      const reordered: ApiRequest[] = [];
      let left = 0;
      let right = ordered.length - 1;
      while (left <= right) {
        reordered.push(ordered[left++]);
        if (left <= right) reordered.push(ordered[right--]);
      }
      ordered = reordered;
    }

    // Build capped queue
    const queue: ApiRequest[] = [];
    while (queue.length < maxRequests && queue.length < ordered.length) {
      queue.push(ordered[queue.length]);
    }
    // If maxRequests > ordered.length, only cycle up to maxRequests if user explicitly requested more?
    // Wait: for replay, usually we replay each selected request once up to maxRequests.
    // Let's replay each selected request once, capped at maxRequests.

    const runId = crypto.randomUUID();
    const targetSummary =
      queue.length === 1 ? queue[0].url : `${queue.length} endpoints (${queue[0].url} + ${queue.length - 1} more)`;

    const safeConfig = {
      order: input.order,
      delayMs,
      maxRequests,
      concurrency,
      requestCount: queue.length,
      explicitAuthConfigured: Boolean(input.explicitAuthHeaders?.some((h) => h.enabled && h.value.trim())),
    };

    const run = this.repo.createTestRun({
      id: runId,
      workspaceId: input.workspaceId,
      name: input.name.trim() || `Replay (${queue.length} requests)`,
      runType: 'replay',
      targetEndpoint: targetSummary,
      status: 'running',
      config: safeConfig,
      totalRequests: queue.length,
      isDemo: false,
    });

    const ctrl: ActiveRunControl = {
      runId,
      abortController: new AbortController(),
      paused: false,
      resumeResolvers: [],
    };
    this.activeRuns.set(runId, ctrl);

    this.ws.broadcast({
      type: 'test:started',
      testRunId: runId,
      workspaceId: input.workspaceId,
      timestamp: new Date().toISOString(),
      data: { run },
    });

    // Run asynchronously so HTTP caller receives runId immediately
    void this.executeQueue(runId, input, queue, delayMs, concurrency, ctrl, options);

    return run;
  }

  private async executeQueue(
    runId: string,
    input: ReplayConfigInput,
    queue: ApiRequest[],
    delayMs: number,
    concurrency: number,
    ctrl: ActiveRunControl,
    options?: { fetchFn?: typeof fetch; dnsResolver?: (h: string) => Promise<Array<{ address: string; family: number }>> }
  ): Promise<void> {
    const startWall = performance.now();
    const samples: ExecutionSample[] = [];
    const activeEnv = this.repo.getActiveEnvironment(input.workspaceId);
    const envVars = activeEnv ? (JSON.parse(activeEnv.variables_json) as Record<string, string>) : {};
    const baseUrl = activeEnv?.base_url ?? '';
    const sec = this.repo.getSecuritySettings();
    const approvedHosts = JSON.parse(sec.approved_hosts_json) as string[];

    let nextIndex = 0;

    const worker = async () => {
      while (true) {
        if (ctrl.abortController.signal.aborted) break;
        await this.waitIfPaused(ctrl);
        if (ctrl.abortController.signal.aborted) break;

        const idx = nextIndex++;
        if (idx >= queue.length) break;

        const req = queue[idx];
        const parsedHeaders = JSON.parse(req.headers_json) as KeyValueItem[];

        // Never auto-replay captured sensitive auth headers; only use explicit user-configured auth headers
        const nonSecretHeaders = parsedHeaders.filter(
          (h) => !SENSITIVE_HEADER_NAMES.has(h.key.trim().toLowerCase())
        );
        const explicitHeaders = (input.explicitAuthHeaders ?? []).filter(
          (h) => h.enabled && h.key.trim() && h.value.trim()
        );
        const finalHeaders = [...nonSecretHeaders, ...explicitHeaders];
        const queryParams = JSON.parse(req.query_params_json) as KeyValueItem[];

        const result = await executeHttpRequest({
          requestName: req.name,
          method: req.method,
          url: req.url,
          headers: finalHeaders,
          queryParams,
          body: req.body,
          timeoutMs: input.overrideTimeoutMs ?? req.timeout_ms ?? sec.default_timeout_ms,
          maxResponseBytes: sec.max_response_bytes,
          redactSecrets: sec.redact_secrets === 1,
          ssrfPolicy: {
            blockPrivateNetworks: sec.block_private_networks === 1,
            approvedHosts,
          },
          envVariables: envVars,
          baseUrl,
          signal: ctrl.abortController.signal,
          fetchFn: options?.fetchFn,
          dnsResolver: options?.dnsResolver,
        });

        this.repo.recordExecution({
          id: result.executionId,
          workspaceId: input.workspaceId,
          testRunId: runId,
          requestId: req.id,
          requestName: result.requestName,
          method: result.method,
          url: result.url,
          statusCode: result.statusCode,
          latencyMs: result.latencyMs,
          responseSizeBytes: result.responseSizeBytes,
          responseHeaders: result.responseHeaders,
          responseBody: result.responseBody,
          errorMessage: result.errorMessage,
          success: result.success,
          isDemo: false,
          executedAt: result.executedAt,
        });

        samples.push({
          latencyMs: result.latencyMs,
          success: result.success,
          responseSizeBytes: result.responseSizeBytes,
        });

        const metrics = computeLatencyMetrics(samples, performance.now() - startWall);
        this.repo.updateTestRun(runId, {
          completedRequests: samples.length,
          successCount: metrics.successCount,
          failureCount: metrics.failureCount,
          avgLatencyMs: metrics.avgMs,
          p50LatencyMs: metrics.p50Ms,
          p95LatencyMs: metrics.p95Ms,
          p99LatencyMs: metrics.p99Ms,
          rps: metrics.rps,
          throughputBps: metrics.throughputBytesPerSec,
        });

        this.ws.broadcast({
          type: result.success ? 'request:completed' : 'request:failed',
          testRunId: runId,
          workspaceId: input.workspaceId,
          timestamp: new Date().toISOString(),
          data: {
            executionId: result.executionId,
            requestName: result.requestName,
            method: result.method,
            url: result.url,
            statusCode: result.statusCode,
            latencyMs: result.latencyMs,
            errorMessage: result.errorMessage,
            success: result.success,
            completed: samples.length,
            total: queue.length,
            metrics,
          },
        });

        if (delayMs > 0 && idx < queue.length - 1 && !ctrl.abortController.signal.aborted) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, delayMs);
            ctrl.abortController.signal.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                resolve();
              },
              { once: true }
            );
          });
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, () => worker()));
      const finalMetrics = computeLatencyMetrics(samples, performance.now() - startWall);
      const finalStatus = ctrl.abortController.signal.aborted ? 'stopped' : 'completed';
      const updated = this.repo.updateTestRun(runId, {
        status: finalStatus,
        completedRequests: samples.length,
        successCount: finalMetrics.successCount,
        failureCount: finalMetrics.failureCount,
        avgLatencyMs: finalMetrics.avgMs,
        p50LatencyMs: finalMetrics.p50Ms,
        p95LatencyMs: finalMetrics.p95Ms,
        p99LatencyMs: finalMetrics.p99Ms,
        rps: finalMetrics.rps,
        throughputBps: finalMetrics.throughputBytesPerSec,
        endedAt: new Date().toISOString(),
      });

      this.ws.broadcast({
        type: 'test:completed',
        testRunId: runId,
        workspaceId: input.workspaceId,
        timestamp: new Date().toISOString(),
        data: { run: updated, metrics: finalMetrics },
      });
    } catch (err) {
      this.repo.updateTestRun(runId, {
        status: 'failed',
        endedAt: new Date().toISOString(),
      });
      this.ws.broadcast({
        type: 'test:completed',
        testRunId: runId,
        workspaceId: input.workspaceId,
        timestamp: new Date().toISOString(),
        data: { error: err instanceof Error ? err.message : String(err), status: 'failed' },
      });
    } finally {
      this.activeRuns.delete(runId);
    }
  }
}
