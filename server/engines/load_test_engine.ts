import crypto from 'node:crypto';
import { ENGINE_LIMITS } from '../core/config.js';
import { HttpMethod, KeyValueItem, TestRun } from '../core/types.js';
import { TrafficLabRepository } from '../database/repository.js';
import { executeHttpRequest } from './http_executor.js';
import { computeLatencyMetrics, ExecutionSample } from './metrics_engine.js';
import { validateTargetUrl } from '../security/ssrf.js';
import { WsManager } from '../websocket/ws_manager.js';

export interface LoadTestConfigInput {
  workspaceId: string;
  name: string;
  url: string;
  method: HttpMethod;
  headers: KeyValueItem[];
  body: string;
  totalRequests: number;
  concurrency: number;
  timeoutMs: number;
  durationSec: number;
  rampUpSec: number;
}

interface ActiveLoadControl {
  runId: string;
  abortController: AbortController;
  paused: boolean;
  resumeResolvers: Array<() => void>;
}

export class LoadTestEngine {
  private activeRuns = new Map<string, ActiveLoadControl>();

  constructor(
    private readonly repo: TrafficLabRepository,
    private readonly ws: WsManager
  ) {}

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
    ctrl.abortController.abort(new Error('Load test stopped by operator'));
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

  private async waitIfPaused(ctrl: ActiveLoadControl): Promise<void> {
    if (!ctrl.paused) return;
    await new Promise<void>((resolve) => {
      ctrl.resumeResolvers.push(resolve);
    });
  }

  async startLoadTest(
    rawInput: LoadTestConfigInput,
    options?: { fetchFn?: typeof fetch; dnsResolver?: (h: string) => Promise<Array<{ address: string; family: number }>> }
  ): Promise<TestRun> {
    // Enforce hard safety caps (never allow unrestricted load generation)
    const totalRequests = Math.min(
      Math.max(Math.floor(rawInput.totalRequests), 1),
      ENGINE_LIMITS.MAX_LOAD_TOTAL_REQUESTS
    );
    const concurrency = Math.min(
      Math.max(Math.floor(rawInput.concurrency), 1),
      ENGINE_LIMITS.MAX_LOAD_CONCURRENCY
    );
    const timeoutMs = Math.min(
      Math.max(Math.floor(rawInput.timeoutMs), ENGINE_LIMITS.MIN_TIMEOUT_MS),
      ENGINE_LIMITS.MAX_TIMEOUT_MS
    );
    const durationSec = Math.min(
      Math.max(Math.floor(rawInput.durationSec), 1),
      ENGINE_LIMITS.MAX_LOAD_DURATION_SEC
    );
    const rampUpSec = Math.min(
      Math.max(Math.floor(rawInput.rampUpSec), 0),
      ENGINE_LIMITS.MAX_LOAD_RAMP_UP_SEC
    );

    const sec = this.repo.getSecuritySettings();
    const approvedHosts = JSON.parse(sec.approved_hosts_json) as string[];
    const activeEnv = this.repo.getActiveEnvironment(rawInput.workspaceId);
    const baseUrl = activeEnv?.base_url ?? '';
    const resolvedInputUrl = rawInput.url.startsWith('/') && baseUrl
      ? `${baseUrl.replace(/\/+$/, '')}${rawInput.url}`
      : rawInput.url;

    // Validate SSRF policy upfront before creating run
    await validateTargetUrl(
      resolvedInputUrl,
      {
        blockPrivateNetworks: sec.block_private_networks === 1,
        approvedHosts,
      },
      options?.dnsResolver
    );

    const runId = crypto.randomUUID();
    const safeConfig = {
      method: rawInput.method,
      url: resolvedInputUrl,
      totalRequests,
      concurrency,
      timeoutMs,
      durationSec,
      rampUpSec,
      maxRpsCap: ENGINE_LIMITS.MAX_LOAD_RPS,
    };

    const run = this.repo.createTestRun({
      id: runId,
      workspaceId: rawInput.workspaceId,
      name: rawInput.name.trim() || `Load Test: ${rawInput.method} ${new URL(resolvedInputUrl).pathname}`,
      runType: 'load',
      targetEndpoint: resolvedInputUrl,
      status: 'running',
      config: safeConfig,
      totalRequests,
      isDemo: false,
    });

    const ctrl: ActiveLoadControl = {
      runId,
      abortController: new AbortController(),
      paused: false,
      resumeResolvers: [],
    };
    this.activeRuns.set(runId, ctrl);

    this.ws.broadcast({
      type: 'test:started',
      testRunId: runId,
      workspaceId: rawInput.workspaceId,
      timestamp: new Date().toISOString(),
      data: { run },
    });

    void this.runWorkers(
      runId,
      {
        ...rawInput,
        url: resolvedInputUrl,
        totalRequests,
        concurrency,
        timeoutMs,
        durationSec,
        rampUpSec,
      },
      ctrl,
      options
    );

    return run;
  }

  private async runWorkers(
    runId: string,
    cfg: LoadTestConfigInput,
    ctrl: ActiveLoadControl,
    options?: { fetchFn?: typeof fetch; dnsResolver?: (h: string) => Promise<Array<{ address: string; family: number }>> }
  ): Promise<void> {
    const startWall = performance.now();
    const deadlineMs = startWall + cfg.durationSec * 1000;
    const samples: ExecutionSample[] = [];
    const activeEnv = this.repo.getActiveEnvironment(cfg.workspaceId);
    const envVars = activeEnv ? (JSON.parse(activeEnv.variables_json) as Record<string, string>) : {};
    const sec = this.repo.getSecuritySettings();
    const approvedHosts = JSON.parse(sec.approved_hosts_json) as string[];

    let dispatchedCount = 0;
    const minIntervalMs = 1000 / ENGINE_LIMITS.MAX_LOAD_RPS;
    let lastDispatchTime = 0;

    const progressTimer = setInterval(() => {
      if (ctrl.abortController.signal.aborted) return;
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
        type: 'test:progress',
        testRunId: runId,
        workspaceId: cfg.workspaceId,
        timestamp: new Date().toISOString(),
        data: {
          completed: samples.length,
          total: cfg.totalRequests,
          metrics,
        },
      });
    }, 350);

    const worker = async (workerIdx: number) => {
      // Stagger worker startup smoothly across ramp-up period
      if (cfg.rampUpSec > 0 && cfg.concurrency > 1) {
        const staggerMs = (workerIdx / cfg.concurrency) * cfg.rampUpSec * 1000;
        if (staggerMs > 0) {
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, staggerMs);
            ctrl.abortController.signal.addEventListener(
              'abort',
              () => {
                clearTimeout(t);
                resolve();
              },
              { once: true }
            );
          });
        }
      }

      while (true) {
        if (ctrl.abortController.signal.aborted) break;
        if (performance.now() >= deadlineMs) break;
        await this.waitIfPaused(ctrl);
        if (ctrl.abortController.signal.aborted) break;

        if (dispatchedCount >= cfg.totalRequests) break;
        dispatchedCount += 1;
        const reqNum = dispatchedCount;

        // Enforce global RPS safety cap
        const now = performance.now();
        const waitMs = Math.max(0, lastDispatchTime + minIntervalMs - now);
        lastDispatchTime = now + waitMs;
        if (waitMs > 1) {
          await new Promise((r) => setTimeout(r, waitMs));
        }
        if (ctrl.abortController.signal.aborted) break;

        const result = await executeHttpRequest({
          requestName: `${cfg.name} #${reqNum}`,
          method: cfg.method,
          url: cfg.url,
          headers: cfg.headers,
          body: cfg.body,
          timeoutMs: cfg.timeoutMs,
          maxResponseBytes: sec.max_response_bytes,
          redactSecrets: sec.redact_secrets === 1,
          ssrfPolicy: {
            blockPrivateNetworks: sec.block_private_networks === 1,
            approvedHosts,
          },
          envVariables: envVars,
          baseUrl: activeEnv?.base_url ?? '',
          signal: ctrl.abortController.signal,
          fetchFn: options?.fetchFn,
          dnsResolver: options?.dnsResolver,
        });

        this.repo.recordExecution({
          id: result.executionId,
          workspaceId: cfg.workspaceId,
          testRunId: runId,
          requestId: null,
          requestName: result.requestName,
          method: result.method,
          url: result.url,
          statusCode: result.statusCode,
          latencyMs: result.latencyMs,
          responseSizeBytes: result.responseSizeBytes,
          responseHeaders: result.responseHeaders,
          responseBody: samples.length < 40 ? result.responseBody : '', // Store full bodies for first 40 samples, metrics for all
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

        this.ws.broadcast({
          type: result.success ? 'request:completed' : 'request:failed',
          testRunId: runId,
          workspaceId: cfg.workspaceId,
          timestamp: new Date().toISOString(),
          data: {
            executionId: result.executionId,
            requestName: result.requestName,
            statusCode: result.statusCode,
            latencyMs: result.latencyMs,
            errorMessage: result.errorMessage,
            success: result.success,
            completed: samples.length,
            total: cfg.totalRequests,
          },
        });
      }
    };

    try {
      await Promise.all(
        Array.from({ length: Math.min(cfg.concurrency, cfg.totalRequests) }, (_, idx) => worker(idx))
      );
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
        workspaceId: cfg.workspaceId,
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
        workspaceId: cfg.workspaceId,
        timestamp: new Date().toISOString(),
        data: { error: err instanceof Error ? err.message : String(err), status: 'failed' },
      });
    } finally {
      clearInterval(progressTimer);
      this.activeRuns.delete(runId);
    }
  }
}
