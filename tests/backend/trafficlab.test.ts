import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../../server/database/db.js';
import { TrafficLabRepository } from '../../server/database/repository.js';
import { SsrfProtectionError, validateTargetUrl } from '../../server/security/ssrf.js';
import { executeHttpRequest } from '../../server/engines/http_executor.js';
import { parseImportPayload } from '../../server/engines/importer.js';
import { calculatePercentile, computeLatencyMetrics } from '../../server/engines/metrics_engine.js';
import { compareResponses } from '../../server/engines/diff_engine.js';
import { ReplayEngine } from '../../server/engines/replay_engine.js';
import { LoadTestEngine } from '../../server/engines/load_test_engine.js';
import { WsManager } from '../../server/websocket/ws_manager.js';
import { buildReportData, generateCsvReport, generatePdfReport } from '../../server/reports/report_generator.js';
import { ENGINE_LIMITS } from '../../server/core/config.js';

function createTestRepo() {
  const db = createDatabase(':memory:');
  return new TrafficLabRepository(db);
}

test('1. Request creation & SQLite CRUD persistence', () => {
  const repo = createTestRepo();
  const col = repo.createCollection('ws-default', 'Auth API', 'Test collection');
  const created = repo.createRequest({
    workspaceId: 'ws-default',
    collectionId: col.id,
    name: 'Fetch Profile',
    method: 'GET',
    url: 'https://api.example.com/v1/profile',
    headers: [{ key: 'Accept', value: 'application/json', enabled: true }],
    queryParams: [{ key: 'include', value: 'roles', enabled: true }],
    body: '',
    timeoutMs: 5000,
  });

  assert.equal(created.name, 'Fetch Profile');
  assert.equal(created.method, 'GET');

  const fetched = repo.getRequest(created.id);
  assert.ok(fetched);
  assert.equal(fetched.url, 'https://api.example.com/v1/profile');

  const dup = repo.duplicateRequest(created.id);
  assert.ok(dup);
  assert.equal(dup.name, 'Fetch Profile (Copy)');
});

test('2. SSRF protection blocks localhost, private IPs, metadata IPs, and DNS rebinding', async () => {
  await assert.rejects(
    () => validateTargetUrl('http://127.0.0.1:8080/admin'),
    (err: unknown) => err instanceof SsrfProtectionError && err.reason === 'BLOCKED_PRIVATE_IP'
  );

  await assert.rejects(
    () => validateTargetUrl('http://localhost:3000/api/health'),
    (err: unknown) => err instanceof SsrfProtectionError && err.reason === 'BLOCKED_HOST'
  );

  await assert.rejects(
    () => validateTargetUrl('http://169.254.169.254/latest/meta-data/'),
    (err: unknown) => err instanceof SsrfProtectionError
  );

  await assert.rejects(
    () => validateTargetUrl('file:///etc/passwd'),
    (err: unknown) => err instanceof SsrfProtectionError && err.reason === 'INVALID_SCHEME'
  );

  // DNS resolution returning private IP must be blocked
  await assert.rejects(
    () =>
      validateTargetUrl('https://evil-rebind.example.com/data', { blockPrivateNetworks: true }, async () => [
        { address: '10.0.0.42', family: 4 },
      ]),
    (err: unknown) => err instanceof SsrfProtectionError && err.reason === 'BLOCKED_PRIVATE_IP'
  );

  // Public IP resolves cleanly
  const valid = await validateTargetUrl(
    'https://api.example.com/users',
    { blockPrivateNetworks: true },
    async () => [{ address: '93.184.216.34', family: 4 }]
  );
  assert.equal(valid.resolvedIps[0], '93.184.216.34');
});

test('3. Request execution validates redirects against SSRF and captures response metrics', async () => {
  const mockDns = async () => [{ address: '93.184.216.34', family: 4 }];
  const mockFetch: typeof fetch = async (url) => {
    const sUrl = String(url);
    if (sUrl.includes('/redirect-to-internal')) {
      return new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data' },
      });
    }
    return new Response(JSON.stringify({ ok: true, source: 'mock-upstream' }), {
      status: 200,
      headers: { 'content-type': 'application/json', authorization: 'secret-should-redact' },
    });
  };

  // Normal public execution succeeds and redacts sensitive headers
  const okRes = await executeHttpRequest({
    requestName: 'Public Echo',
    method: 'GET',
    url: 'https://api.example.com/ping',
    redactSecrets: true,
    fetchFn: mockFetch,
    dnsResolver: mockDns,
  });

  assert.equal(okRes.success, true);
  assert.equal(okRes.statusCode, 200);
  assert.equal(okRes.responseHeaders.authorization, '[REDACTED]');
  assert.ok(okRes.responseBody.includes('mock-upstream'));

  // Redirect into metadata IP is blocked
  const ssrfRedirect = await executeHttpRequest({
    requestName: 'Redirect Probe',
    method: 'GET',
    url: 'https://api.example.com/redirect-to-internal',
    fetchFn: mockFetch,
    dnsResolver: mockDns,
  });

  assert.equal(ssrfRedirect.success, false);
  assert.equal(ssrfRedirect.statusCode, null);
  assert.ok(ssrfRedirect.errorMessage?.toLowerCase().includes('blocked'));
});

test('4. Import validation parses HAR/JSON/CSV and strips captured auth secrets', () => {
  const har = JSON.stringify({
    log: {
      entries: [
        {
          request: {
            method: 'POST',
            url: 'https://api.example.com/orders?dryRun=true',
            headers: [
              { name: 'Content-Type', value: 'application/json' },
              { name: 'Authorization', value: 'Bearer captured-live-secret' },
              { name: 'Cookie', value: 'session=abc123' },
            ],
            postData: { text: '{"item":1}' },
          },
        },
        {
          request: {
            method: 'GET',
            url: 'ftp://invalid.example.com/file',
            headers: [],
          },
        },
      ],
    },
  });

  const harResult = parseImportPayload('traffic.har', har);
  assert.equal(harResult.format, 'har');
  assert.equal(harResult.requests.length, 1);
  assert.equal(harResult.warnings.length, 1);
  assert.equal(harResult.secretsStripped, 2);
  const authHeader = harResult.requests[0].headers.find((h) => h.key.toLowerCase() === 'authorization');
  assert.equal(authHeader?.value, '');
  assert.equal(authHeader?.enabled, false);

  const csv = 'name,method,url,body\nGet Users,GET,https://api.example.com/users,\nBad Row,TRACE,https://api.example.com/bad,';
  const csvResult = parseImportPayload('dataset.csv', csv);
  assert.equal(csvResult.format, 'csv');
  assert.equal(csvResult.requests.length, 1);
  assert.equal(csvResult.warnings.length, 1);
});

test('5. Latency calculations compute exact P50, P95, P99, avg, and error rate', () => {
  const sorted = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  assert.equal(calculatePercentile(sorted, 50), 55);
  assert.equal(calculatePercentile(sorted, 95), 95.5);
  assert.equal(calculatePercentile(sorted, 99), 99.1);

  const metrics = computeLatencyMetrics(
    [
      { latencyMs: 100, success: true, responseSizeBytes: 500 },
      { latencyMs: 200, success: true, responseSizeBytes: 500 },
      { latencyMs: 300, success: false, responseSizeBytes: 200 },
      { latencyMs: 400, success: true, responseSizeBytes: 800 },
    ],
    2000
  );
  assert.equal(metrics.count, 4);
  assert.equal(metrics.successCount, 3);
  assert.equal(metrics.failureCount, 1);
  assert.equal(metrics.errorRate, 25);
  assert.equal(metrics.avgMs, 250);
  assert.equal(metrics.rps, 2);
});

test('6. Replay cancellation stops active replay cleanly', async () => {
  const repo = createTestRepo();
  const ws = new WsManager();
  const engine = new ReplayEngine(repo, ws);
  const col = repo.createCollection('ws-default', 'Replay Set');
  const reqIds: string[] = [];
  for (let i = 0; i < 6; i++) {
    const r = repo.createRequest({
      workspaceId: 'ws-default',
      collectionId: col.id,
      name: `Req ${i}`,
      method: 'GET',
      url: `https://api.example.com/item/${i}`,
    });
    reqIds.push(r.id);
  }

  const run = await engine.startReplay(
    {
      workspaceId: 'ws-default',
      name: 'Cancellable Replay',
      requestIds: reqIds,
      order: 'sequential',
      delayMs: 250,
      maxRequests: 6,
      concurrency: 1,
    },
    {
      dnsResolver: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchFn: async () => new Response('{"ok":true}', { status: 200 }),
    }
  );

  // Stop immediately after first request starts/finishes
  await new Promise((r) => setTimeout(r, 80));
  const stopped = engine.stopRun(run.id);
  assert.equal(stopped, true);

  await new Promise((r) => setTimeout(r, 60));
  const updated = repo.getTestRun(run.id);
  assert.equal(updated?.status, 'stopped');
  assert.ok((updated?.completed_requests ?? 0) < 6);
});

test('7. Load test enforces strict safety caps and blocks private targets', async () => {
  const repo = createTestRepo();
  const ws = new WsManager();
  const loadEngine = new LoadTestEngine(repo, ws);

  // Attempting to load test localhost is rejected before starting
  await assert.rejects(
    () =>
      loadEngine.startLoadTest({
        workspaceId: 'ws-default',
        name: 'Blocked Localhost',
        url: 'http://127.0.0.1:3000/api/health',
        method: 'GET',
        headers: [],
        body: '',
        totalRequests: 10,
        concurrency: 2,
        timeoutMs: 2000,
        durationSec: 5,
        rampUpSec: 0,
      }),
    (err: unknown) => err instanceof SsrfProtectionError
  );

  // Excessive values are clamped to ENGINE_LIMITS
  const run = await loadEngine.startLoadTest(
    {
      workspaceId: 'ws-default',
      name: 'Clamped Load',
      url: 'https://api.example.com/health',
      method: 'GET',
      headers: [],
      body: '',
      totalRequests: 999999,
      concurrency: 500,
      timeoutMs: 5000,
      durationSec: 500,
      rampUpSec: 120,
    },
    {
      dnsResolver: async () => [{ address: '93.184.216.34', family: 4 }],
      fetchFn: async () => new Response('{"ok":true}', { status: 200 }),
    }
  );
  // Stop immediately after verifying clamped configuration
  loadEngine.stopRun(run.id);

  const cfg = JSON.parse(run.config_json) as Record<string, number>;
  assert.equal(cfg.totalRequests, ENGINE_LIMITS.MAX_LOAD_TOTAL_REQUESTS);
  assert.equal(cfg.concurrency, ENGINE_LIMITS.MAX_LOAD_CONCURRENCY);
  assert.equal(cfg.durationSec, ENGINE_LIMITS.MAX_LOAD_DURATION_SEC);
  assert.equal(cfg.rampUpSec, ENGINE_LIMITS.MAX_LOAD_RAMP_UP_SEC);
});

test('8. Response comparison detects added, removed, changed JSON fields and header diffs', () => {
  const diff = compareResponses(
    {
      statusCode: 200,
      latencyMs: 50,
      responseSizeBytes: 120,
      responseHeaders: { 'content-type': 'application/json', 'x-old': '1' },
      responseBody: JSON.stringify({ version: '1.0', user: { name: 'Alice', role: 'admin' }, legacy: true }),
    },
    {
      statusCode: 201,
      latencyMs: 85,
      responseSizeBytes: 140,
      responseHeaders: { 'content-type': 'application/json', 'x-new': '2' },
      responseBody: JSON.stringify({ version: '2.0', user: { name: 'Alice', role: 'owner' }, region: 'eu' }),
    }
  );

  assert.equal(diff.statusMatch, false);
  assert.equal(diff.latencyDeltaMs, 35);
  assert.equal(diff.summary.added, 1);
  assert.equal(diff.summary.removed, 1);
  assert.equal(diff.summary.changed, 2);
});

test('9. Report generation produces valid JSON, CSV, and PDF buffers from stored runs', async () => {
  const repo = createTestRepo();
  const run = repo.createTestRun({
    workspaceId: 'ws-default',
    name: 'Report Verification Run',
    runType: 'replay',
    targetEndpoint: 'https://api.example.com/v1/items',
    status: 'completed',
    config: { concurrency: 2 },
    totalRequests: 2,
    startedAt: new Date(Date.now() - 2000).toISOString(),
  });

  repo.recordExecution({
    workspaceId: 'ws-default',
    testRunId: run.id,
    requestName: 'List Items',
    method: 'GET',
    url: 'https://api.example.com/v1/items',
    statusCode: 200,
    latencyMs: 42.5,
    responseSizeBytes: 256,
    responseHeaders: { 'content-type': 'application/json' },
    responseBody: '{"items":[]}',
    errorMessage: null,
    success: true,
  });

  const storedRun = repo.getTestRun(run.id)!;
  const execs = repo.listExecutionsForRun(run.id);

  const jsonReport = buildReportData(storedRun, execs);
  assert.equal(jsonReport.summary.completedRequests, 1);
  assert.equal(jsonReport.endpointBreakdown.length, 1);

  const csv = generateCsvReport(storedRun, execs);
  assert.ok(csv.includes('Report Verification Run'));
  assert.ok(csv.includes('https://api.example.com/v1/items'));

  const pdfBuf = await generatePdfReport(storedRun, execs);
  assert.ok(pdfBuf.subarray(0, 4).toString('utf8') === '%PDF');
  assert.ok(pdfBuf.length > 500);
});
