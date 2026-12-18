import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import {
  ApiRequest,
  Collection,
  Environment,
  ExecutionRecord,
  HttpMethod,
  ImportRecord,
  KeyValueItem,
  SecuritySettings,
  TestRun,
  TestRunStatus,
  TestRunType,
  Workspace,
} from '../core/types.js';
import { computeLatencyMetrics } from '../engines/metrics_engine.js';

export class TrafficLabRepository {
  constructor(private readonly db: DatabaseSync) {}

  // --- Workspaces & Environments ---
  listWorkspaces(): Workspace[] {
    return this.db.prepare('SELECT * FROM workspaces ORDER BY created_at ASC').all() as unknown as Workspace[];
  }

  createWorkspace(name: string, description = ''): Workspace {
    const id = `ws-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare('INSERT INTO workspaces (id, name, description, created_at) VALUES (?, ?, ?, ?)')
      .run(id, name.trim(), description.trim(), now);
    // Create default environment for the new workspace
    this.createEnvironment(id, 'Public Sandbox', 'https://httpbin.org', {}, true);
    return this.db.prepare('SELECT * FROM workspaces WHERE id = ?').get(id) as unknown as Workspace;
  }

  listEnvironments(workspaceId: string): Environment[] {
    return this.db
      .prepare('SELECT * FROM environments WHERE workspace_id = ? ORDER BY created_at ASC')
      .all(workspaceId) as unknown as Environment[];
  }

  getActiveEnvironment(workspaceId: string): Environment | null {
    const row = this.db
      .prepare('SELECT * FROM environments WHERE workspace_id = ? AND is_active = 1 LIMIT 1')
      .get(workspaceId) as unknown as Environment | undefined;
    return row ?? null;
  }

  createEnvironment(
    workspaceId: string,
    name: string,
    baseUrl: string,
    variables: Record<string, string>,
    isActive = false
  ): Environment {
    const id = `env-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    if (isActive) {
      this.db.prepare('UPDATE environments SET is_active = 0 WHERE workspace_id = ?').run(workspaceId);
    }
    this.db
      .prepare(
        'INSERT INTO environments (id, workspace_id, name, base_url, variables_json, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(id, workspaceId, name.trim(), baseUrl.trim(), JSON.stringify(variables), isActive ? 1 : 0, now);
    return this.db.prepare('SELECT * FROM environments WHERE id = ?').get(id) as unknown as Environment;
  }

  setActiveEnvironment(workspaceId: string, envId: string): Environment | null {
    this.db.prepare('UPDATE environments SET is_active = 0 WHERE workspace_id = ?').run(workspaceId);
    this.db
      .prepare('UPDATE environments SET is_active = 1 WHERE id = ? AND workspace_id = ?')
      .run(envId, workspaceId);
    const row = this.db.prepare('SELECT * FROM environments WHERE id = ?').get(envId) as unknown as Environment | undefined;
    return row ?? null;
  }

  // --- Collections ---
  listCollections(workspaceId: string): Collection[] {
    return this.db
      .prepare('SELECT * FROM collections WHERE workspace_id = ? ORDER BY created_at DESC')
      .all(workspaceId) as unknown as Collection[];
  }

  createCollection(
    workspaceId: string,
    name: string,
    description = '',
    source: Collection['source'] = 'manual',
    isDemo = false
  ): Collection {
    const id = `col-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO collections (id, workspace_id, name, description, source, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(id, workspaceId, name.trim(), description.trim(), source, isDemo ? 1 : 0, now);
    return this.db.prepare('SELECT * FROM collections WHERE id = ?').get(id) as unknown as Collection;
  }

  deleteCollection(id: string): boolean {
    const res = this.db.prepare('DELETE FROM collections WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // --- Requests ---
  listRequests(workspaceId: string, collectionId?: string): ApiRequest[] {
    if (collectionId) {
      return this.db
        .prepare('SELECT * FROM requests WHERE workspace_id = ? AND collection_id = ? ORDER BY updated_at DESC')
        .all(workspaceId, collectionId) as unknown as ApiRequest[];
    }
    return this.db
      .prepare('SELECT * FROM requests WHERE workspace_id = ? ORDER BY updated_at DESC')
      .all(workspaceId) as unknown as ApiRequest[];
  }

  getRequest(id: string): ApiRequest | null {
    const row = this.db.prepare('SELECT * FROM requests WHERE id = ?').get(id) as unknown as ApiRequest | undefined;
    return row ?? null;
  }

  createRequest(input: {
    workspaceId: string;
    collectionId: string;
    name: string;
    method: HttpMethod;
    url: string;
    headers?: KeyValueItem[];
    queryParams?: KeyValueItem[];
    body?: string;
    timeoutMs?: number;
    isDemo?: boolean;
  }): ApiRequest {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO requests (
          id, workspace_id, collection_id, name, method, url, headers_json, query_params_json, body, timeout_ms, is_demo, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.workspaceId,
        input.collectionId,
        input.name.trim(),
        input.method,
        input.url.trim(),
        JSON.stringify(input.headers ?? []),
        JSON.stringify(input.queryParams ?? []),
        input.body ?? '',
        input.timeoutMs ?? 10000,
        input.isDemo ? 1 : 0,
        now,
        now
      );
    return this.getRequest(id)!;
  }

  updateRequest(
    id: string,
    patch: Partial<{
      collectionId: string;
      name: string;
      method: HttpMethod;
      url: string;
      headers: KeyValueItem[];
      queryParams: KeyValueItem[];
      body: string;
      timeoutMs: number;
    }>
  ): ApiRequest | null {
    const existing = this.getRequest(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE requests SET
          collection_id = ?,
          name = ?,
          method = ?,
          url = ?,
          headers_json = ?,
          query_params_json = ?,
          body = ?,
          timeout_ms = ?,
          updated_at = ?
        WHERE id = ?`
      )
      .run(
        patch.collectionId ?? existing.collection_id,
        patch.name !== undefined ? patch.name.trim() : existing.name,
        patch.method ?? existing.method,
        patch.url !== undefined ? patch.url.trim() : existing.url,
        patch.headers !== undefined ? JSON.stringify(patch.headers) : existing.headers_json,
        patch.queryParams !== undefined ? JSON.stringify(patch.queryParams) : existing.query_params_json,
        patch.body !== undefined ? patch.body : existing.body,
        patch.timeoutMs ?? existing.timeout_ms,
        now,
        id
      );
    return this.getRequest(id);
  }

  duplicateRequest(id: string): ApiRequest | null {
    const existing = this.getRequest(id);
    if (!existing) return null;
    return this.createRequest({
      workspaceId: existing.workspace_id,
      collectionId: existing.collection_id,
      name: `${existing.name} (Copy)`,
      method: existing.method,
      url: existing.url,
      headers: JSON.parse(existing.headers_json),
      queryParams: JSON.parse(existing.query_params_json),
      body: existing.body,
      timeoutMs: existing.timeout_ms,
      isDemo: existing.is_demo === 1,
    });
  }

  deleteRequest(id: string): boolean {
    const res = this.db.prepare('DELETE FROM requests WHERE id = ?').run(id);
    return res.changes > 0;
  }

  // --- Imports ---
  recordImport(input: {
    workspaceId: string;
    collectionId: string | null;
    filename: string;
    format: 'har' | 'json' | 'csv';
    totalParsed: number;
    importedCount: number;
    duplicatesSkipped: number;
    secretsStripped: number;
    warnings: string[];
  }): ImportRecord {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO imports (
          id, workspace_id, collection_id, filename, format, total_parsed, imported_count, duplicates_skipped, secrets_stripped, warnings_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.workspaceId,
        input.collectionId,
        input.filename,
        input.format,
        input.totalParsed,
        input.importedCount,
        input.duplicatesSkipped,
        input.secretsStripped,
        JSON.stringify(input.warnings),
        now
      );
    return this.db.prepare('SELECT * FROM imports WHERE id = ?').get(id) as unknown as ImportRecord;
  }

  listImports(workspaceId: string): ImportRecord[] {
    return this.db
      .prepare('SELECT * FROM imports WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(workspaceId) as unknown as ImportRecord[];
  }

  // --- Test Runs & Executions ---
  createTestRun(input: {
    id?: string;
    workspaceId: string;
    name: string;
    runType: TestRunType;
    targetEndpoint: string;
    status: TestRunStatus;
    config: Record<string, unknown>;
    totalRequests: number;
    isDemo?: boolean;
    startedAt?: string;
  }): TestRun {
    const id = input.id ?? crypto.randomUUID();
    const startedAt = input.startedAt ?? new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO test_runs (
          id, workspace_id, name, run_type, target_endpoint, status, config_json, total_requests, is_demo, started_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.workspaceId,
        input.name,
        input.runType,
        input.targetEndpoint,
        input.status,
        JSON.stringify(input.config),
        input.totalRequests,
        input.isDemo ? 1 : 0,
        startedAt
      );
    return this.getTestRun(id)!;
  }

  updateTestRun(
    id: string,
    patch: Partial<{
      status: TestRunStatus;
      totalRequests: number;
      completedRequests: number;
      successCount: number;
      failureCount: number;
      avgLatencyMs: number;
      p50LatencyMs: number;
      p95LatencyMs: number;
      p99LatencyMs: number;
      rps: number;
      throughputBps: number;
      endedAt: string | null;
    }>
  ): TestRun | null {
    const existing = this.getTestRun(id);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE test_runs SET
          status = ?,
          total_requests = ?,
          completed_requests = ?,
          success_count = ?,
          failure_count = ?,
          avg_latency_ms = ?,
          p50_latency_ms = ?,
          p95_latency_ms = ?,
          p99_latency_ms = ?,
          rps = ?,
          throughput_bps = ?,
          ended_at = ?
        WHERE id = ?`
      )
      .run(
        patch.status ?? existing.status,
        patch.totalRequests ?? existing.total_requests,
        patch.completedRequests ?? existing.completed_requests,
        patch.successCount ?? existing.success_count,
        patch.failureCount ?? existing.failure_count,
        patch.avgLatencyMs ?? existing.avg_latency_ms,
        patch.p50LatencyMs ?? existing.p50_latency_ms,
        patch.p95LatencyMs ?? existing.p95_latency_ms,
        patch.p99LatencyMs ?? existing.p99_latency_ms,
        patch.rps ?? existing.rps,
        patch.throughputBps ?? existing.throughput_bps,
        patch.endedAt !== undefined ? patch.endedAt : existing.ended_at,
        id
      );
    return this.getTestRun(id);
  }

  getTestRun(id: string): TestRun | null {
    const row = this.db.prepare('SELECT * FROM test_runs WHERE id = ?').get(id) as unknown as TestRun | undefined;
    return row ?? null;
  }

  listTestRuns(workspaceId: string, includeDemo = true): TestRun[] {
    if (includeDemo) {
      return this.db
        .prepare('SELECT * FROM test_runs WHERE workspace_id = ? ORDER BY started_at DESC LIMIT 200')
        .all(workspaceId) as unknown as TestRun[];
    }
    return this.db
      .prepare('SELECT * FROM test_runs WHERE workspace_id = ? AND is_demo = 0 ORDER BY started_at DESC LIMIT 200')
      .all(workspaceId) as unknown as TestRun[];
  }

  deleteTestRun(id: string): boolean {
    const res = this.db.prepare('DELETE FROM test_runs WHERE id = ?').run(id);
    return res.changes > 0;
  }

  recordExecution(input: {
    id?: string;
    workspaceId: string;
    testRunId?: string | null;
    requestId?: string | null;
    requestName: string;
    method: HttpMethod;
    url: string;
    statusCode: number | null;
    latencyMs: number;
    responseSizeBytes: number;
    responseHeaders: Record<string, string>;
    responseBody: string;
    errorMessage: string | null;
    success: boolean;
    isDemo?: boolean;
    executedAt?: string;
  }): ExecutionRecord {
    const id = input.id ?? crypto.randomUUID();
    const executedAt = input.executedAt ?? new Date().toISOString();
    // Cap stored response body at 256 KB per execution row to keep SQLite snappy
    const storedBody =
      input.responseBody.length > 262144
        ? input.responseBody.slice(0, 262144) + '\n[Truncated in storage]'
        : input.responseBody;

    this.db
      .prepare(
        `INSERT INTO executions (
          id, workspace_id, test_run_id, request_id, request_name, method, url, status_code,
          latency_ms, response_size_bytes, response_headers_json, response_body, error_message, success, is_demo, executed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.workspaceId,
        input.testRunId ?? null,
        input.requestId ?? null,
        input.requestName,
        input.method,
        input.url,
        input.statusCode,
        input.latencyMs,
        input.responseSizeBytes,
        JSON.stringify(input.responseHeaders ?? {}),
        storedBody,
        input.errorMessage,
        input.success ? 1 : 0,
        input.isDemo ? 1 : 0,
        executedAt
      );
    return this.db.prepare('SELECT * FROM executions WHERE id = ?').get(id) as unknown as ExecutionRecord;
  }

  getExecution(id: string): ExecutionRecord | null {
    const row = this.db.prepare('SELECT * FROM executions WHERE id = ?').get(id) as unknown as ExecutionRecord | undefined;
    return row ?? null;
  }

  listExecutionsForRun(testRunId: string): ExecutionRecord[] {
    return this.db
      .prepare('SELECT * FROM executions WHERE test_run_id = ? ORDER BY executed_at ASC')
      .all(testRunId) as unknown as ExecutionRecord[];
  }

  listRecentExecutions(workspaceId: string, includeDemo = true, limit = 100): ExecutionRecord[] {
    if (includeDemo) {
      return this.db
        .prepare('SELECT * FROM executions WHERE workspace_id = ? ORDER BY executed_at DESC LIMIT ?')
        .all(workspaceId, limit) as unknown as ExecutionRecord[];
    }
    return this.db
      .prepare('SELECT * FROM executions WHERE workspace_id = ? AND is_demo = 0 ORDER BY executed_at DESC LIMIT ?')
      .all(workspaceId, limit) as unknown as ExecutionRecord[];
  }

  // --- Security Settings ---
  getSecuritySettings(): SecuritySettings {
    return this.db.prepare('SELECT * FROM security_settings WHERE id = 1').get() as unknown as SecuritySettings;
  }

  updateSecuritySettings(patch: {
    blockPrivateNetworks?: boolean;
    defaultTimeoutMs?: number;
    maxResponseBytes?: number;
    redactSecrets?: boolean;
    approvedHosts?: string[];
  }): SecuritySettings {
    const current = this.getSecuritySettings();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE security_settings SET
          block_private_networks = ?,
          default_timeout_ms = ?,
          max_response_bytes = ?,
          redact_secrets = ?,
          approved_hosts_json = ?,
          updated_at = ?
        WHERE id = 1`
      )
      .run(
        patch.blockPrivateNetworks !== undefined ? (patch.blockPrivateNetworks ? 1 : 0) : current.block_private_networks,
        patch.defaultTimeoutMs ?? current.default_timeout_ms,
        patch.maxResponseBytes ?? current.max_response_bytes,
        patch.redactSecrets !== undefined ? (patch.redactSecrets ? 1 : 0) : current.redact_secrets,
        patch.approvedHosts !== undefined ? JSON.stringify(patch.approvedHosts) : current.approved_hosts_json,
        now
      );
    return this.getSecuritySettings();
  }

  // --- Overview & Endpoint Analytics (100% SQLite-derived) ---
  getOverviewAnalytics(workspaceId: string, includeDemo = true) {
    const demoClause = includeDemo ? '' : 'AND is_demo = 0';
    const executions = this.db
      .prepare(`SELECT * FROM executions WHERE workspace_id = ? ${demoClause} ORDER BY executed_at ASC`)
      .all(workspaceId) as unknown as ExecutionRecord[];

    const runs = this.db
      .prepare(`SELECT * FROM test_runs WHERE workspace_id = ? ${demoClause} ORDER BY started_at DESC LIMIT 25`)
      .all(workspaceId) as unknown as TestRun[];

    const metrics = computeLatencyMetrics(
      executions.map((e) => ({
        latencyMs: e.latency_ms,
        success: e.success === 1,
        responseSizeBytes: e.response_size_bytes,
      })),
      60_000
    );

    // Status distribution buckets
    const statusBuckets: Record<string, number> = {
      '2xx': 0,
      '3xx': 0,
      '4xx': 0,
      '5xx': 0,
      NetworkError: 0,
    };
    for (const e of executions) {
      if (e.status_code === null) statusBuckets.NetworkError += 1;
      else if (e.status_code >= 200 && e.status_code < 300) statusBuckets['2xx'] += 1;
      else if (e.status_code >= 300 && e.status_code < 400) statusBuckets['3xx'] += 1;
      else if (e.status_code >= 400 && e.status_code < 500) statusBuckets['4xx'] += 1;
      else statusBuckets['5xx'] += 1;
    }

    // Time-series grouping by minute/bucket from recent executions (up to 20 buckets)
    const bucketMap = new Map<
      string,
      { label: string; requests: number; errors: number; totalLatency: number; latencies: number[] }
    >();
    const recentSlice = executions.slice(-300);
    for (const e of recentSlice) {
      const dt = new Date(e.executed_at);
      const bucketKey = `${String(dt.getUTCHours()).padStart(2, '0')}:${String(dt.getUTCMinutes()).padStart(2, '0')}`;
      const existing = bucketMap.get(bucketKey) ?? {
        label: bucketKey,
        requests: 0,
        errors: 0,
        totalLatency: 0,
        latencies: [],
      };
      existing.requests += 1;
      if (e.success === 0) existing.errors += 1;
      existing.totalLatency += e.latency_ms;
      existing.latencies.push(e.latency_ms);
      bucketMap.set(bucketKey, existing);
    }

    const timeSeries = Array.from(bucketMap.values())
      .slice(-24)
      .map((b) => {
        const sorted = [...b.latencies].sort((a, c) => a - c);
        const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
        return {
          time: b.label,
          requests: b.requests,
          errors: b.errors,
          avgLatencyMs: Number((b.totalLatency / b.requests).toFixed(2)),
          p95LatencyMs: Number((sorted[p95Idx] ?? 0).toFixed(2)),
        };
      });

    const endpointStats = this.getEndpointAnalytics(workspaceId, includeDemo);
    const slowestEndpoints = [...endpointStats]
      .sort((a, b) => b.p95LatencyMs - a.p95LatencyMs)
      .slice(0, 6);

    const recentErrors = executions
      .filter((e) => e.success === 0)
      .slice(-10)
      .reverse()
      .map((e) => ({
        id: e.id,
        method: e.method,
        url: e.url,
        statusCode: e.status_code,
        errorMessage: e.error_message ?? 'Request failed',
        latencyMs: e.latency_ms,
        isDemo: e.is_demo === 1,
        executedAt: e.executed_at,
      }));

    return {
      summary: {
        totalRequests: metrics.count,
        successfulRequests: metrics.successCount,
        failedRequests: metrics.failureCount,
        avgLatencyMs: metrics.avgMs,
        p95LatencyMs: metrics.p95Ms,
        errorRate: metrics.errorRate,
        totalTestRuns: runs.length,
        hasDemoData: executions.some((e) => e.is_demo === 1),
      },
      statusDistribution: Object.entries(statusBuckets).map(([bucket, count]) => ({ bucket, count })),
      timeSeries,
      recentTestRuns: runs.slice(0, 8),
      slowestEndpoints,
      recentErrors,
    };
  }

  getEndpointAnalytics(workspaceId: string, includeDemo = true) {
    const demoClause = includeDemo ? '' : 'AND is_demo = 0';
    const executions = this.db
      .prepare(`SELECT * FROM executions WHERE workspace_id = ? ${demoClause} ORDER BY executed_at ASC`)
      .all(workspaceId) as unknown as ExecutionRecord[];

    const grouped = new Map<string, ExecutionRecord[]>();
    for (const ex of executions) {
      const key = `${ex.method} ${ex.url}`;
      const list = grouped.get(key) ?? [];
      list.push(ex);
      grouped.set(key, list);
    }

    return Array.from(grouped.entries()).map(([key, rows]) => {
      const firstSpace = key.indexOf(' ');
      const method = key.slice(0, firstSpace) as HttpMethod;
      const url = key.slice(firstSpace + 1);
      const metrics = computeLatencyMetrics(
        rows.map((r) => ({
          latencyMs: r.latency_ms,
          success: r.success === 1,
          responseSizeBytes: r.response_size_bytes,
        })),
        60_000
      );

      const statusCounts: Record<string, number> = {};
      for (const r of rows) {
        const sKey = r.status_code !== null ? String(r.status_code) : 'ERR';
        statusCounts[sKey] = (statusCounts[sKey] ?? 0) + 1;
      }

      const trend = rows.slice(-16).map((r, idx) => ({
        index: idx + 1,
        latencyMs: r.latency_ms,
        success: r.success === 1,
      }));

      return {
        key,
        method,
        url,
        totalRequests: metrics.count,
        successCount: metrics.successCount,
        failureCount: metrics.failureCount,
        errorRate: metrics.errorRate,
        avgLatencyMs: metrics.avgMs,
        p50LatencyMs: metrics.p50Ms,
        p95LatencyMs: metrics.p95Ms,
        p99LatencyMs: metrics.p99Ms,
        minLatencyMs: metrics.minMs,
        maxLatencyMs: metrics.maxMs,
        statusCounts,
        isDemo: rows.every((r) => r.is_demo === 1),
        lastTestedAt: rows[rows.length - 1]?.executed_at ?? '',
        trend,
      };
    });
  }
}
