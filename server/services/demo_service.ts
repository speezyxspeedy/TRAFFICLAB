import crypto from 'node:crypto';
import { TrafficLabRepository } from '../database/repository.js';
import { computeLatencyMetrics } from '../engines/metrics_engine.js';

export function seedDemoWorkspaceData(repo: TrafficLabRepository, workspaceId: string) {
  // Check if demo collection already exists
  const existingCols = repo.listCollections(workspaceId);
  if (existingCols.some((c) => c.is_demo === 1)) {
    return { alreadySeeded: true };
  }

  const demoCol = repo.createCollection(
    workspaceId,
    'Demo E-Commerce Gateway (Simulated)',
    'Simulated API collection for exploring Replay, Diff, Analytics, and Reports safely offline',
    'demo',
    true
  );

  const r1 = repo.createRequest({
    workspaceId,
    collectionId: demoCol.id,
    name: 'List Product Catalog',
    method: 'GET',
    url: 'https://api.demo-commerce.example/v1/products',
    headers: [{ key: 'Accept', value: 'application/json', enabled: true }],
    queryParams: [{ key: 'limit', value: '20', enabled: true }],
    timeoutMs: 8000,
    isDemo: true,
  });

  const r2 = repo.createRequest({
    workspaceId,
    collectionId: demoCol.id,
    name: 'Fetch Order Detail',
    method: 'GET',
    url: 'https://api.demo-commerce.example/v1/orders/ord_88412',
    headers: [{ key: 'Accept', value: 'application/json', enabled: true }],
    timeoutMs: 8000,
    isDemo: true,
  });

  const r3 = repo.createRequest({
    workspaceId,
    collectionId: demoCol.id,
    name: 'Create Checkout Session',
    method: 'POST',
    url: 'https://api.demo-commerce.example/v1/checkout/sessions',
    headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }],
    body: JSON.stringify({ cartId: 'cart_9921', currency: 'USD', coupon: 'WINTER26' }, null, 2),
    timeoutMs: 8000,
    isDemo: true,
  });

  const r4 = repo.createRequest({
    workspaceId,
    collectionId: demoCol.id,
    name: 'Inventory Stock Reserve',
    method: 'PATCH',
    url: 'https://api.demo-commerce.example/v1/inventory/reserve',
    headers: [{ key: 'Content-Type', value: 'application/json', enabled: true }],
    body: JSON.stringify({ sku: 'SKU-402', quantity: 2 }, null, 2),
    timeoutMs: 8000,
    isDemo: true,
  });

  // Create two simulated test runs (baseline + replay) with realistic differing JSON bodies for Response Diff!
  const now = Date.now();
  const run1Id = crypto.randomUUID();
  const run1Start = new Date(now - 25 * 60_000).toISOString();
  const run1End = new Date(now - 24 * 60_000).toISOString();

  repo.createTestRun({
    id: run1Id,
    workspaceId,
    name: 'Baseline Staging Replay (Simulated)',
    runType: 'replay',
    targetEndpoint: '4 endpoints (api.demo-commerce.example)',
    status: 'completed',
    config: { order: 'sequential', delayMs: 100, concurrency: 2, simulated: true },
    totalRequests: 12,
    isDemo: true,
    startedAt: run1Start,
  });

  const run1Samples = [
    { req: r1, status: 200, latency: 48.4, ok: true, body: JSON.stringify({ version: '1.4.0', total: 20, items: [{ id: 'p1', price: 49.0, stock: 18 }] }, null, 2) },
    { req: r2, status: 200, latency: 84.1, ok: true, body: JSON.stringify({ orderId: 'ord_88412', status: 'processing', totalCents: 12900, region: 'us-east-1' }, null, 2) },
    { req: r3, status: 201, latency: 162.5, ok: true, body: JSON.stringify({ sessionId: 'cs_live_101', expiresIn: 1800, currency: 'USD' }, null, 2) },
    { req: r4, status: 200, latency: 118.2, ok: true, body: JSON.stringify({ reserved: true, sku: 'SKU-402', remaining: 14 }, null, 2) },
    { req: r1, status: 200, latency: 52.0, ok: true, body: JSON.stringify({ version: '1.4.0', total: 20, items: [{ id: 'p1', price: 49.0, stock: 18 }] }, null, 2) },
    { req: r2, status: 200, latency: 91.6, ok: true, body: JSON.stringify({ orderId: 'ord_88412', status: 'processing', totalCents: 12900, region: 'us-east-1' }, null, 2) },
    { req: r3, status: 503, latency: 420.8, ok: false, body: JSON.stringify({ error: 'Upstream payment gateway timeout' }, null, 2), err: 'HTTP 503 Service Unavailable' },
    { req: r4, status: 200, latency: 130.4, ok: true, body: JSON.stringify({ reserved: true, sku: 'SKU-402', remaining: 12 }, null, 2) },
  ];

  run1Samples.forEach((s, idx) => {
    repo.recordExecution({
      workspaceId,
      testRunId: run1Id,
      requestId: s.req.id,
      requestName: s.req.name,
      method: s.req.method,
      url: s.req.url,
      statusCode: s.status,
      latencyMs: s.latency,
      responseSizeBytes: Buffer.byteLength(s.body),
      responseHeaders: { 'content-type': 'application/json', 'x-upstream-region': 'us-east-1', 'x-cache': 'HIT' },
      responseBody: s.body,
      errorMessage: s.err ?? null,
      success: s.ok,
      isDemo: true,
      executedAt: new Date(now - (25 - idx * 0.2) * 60_000).toISOString(),
    });
  });

  const m1 = computeLatencyMetrics(
    run1Samples.map((s) => ({ latencyMs: s.latency, success: s.ok, responseSizeBytes: Buffer.byteLength(s.body) })),
    60_000
  );
  repo.updateTestRun(run1Id, {
    totalRequests: run1Samples.length,
    completedRequests: run1Samples.length,
    successCount: m1.successCount,
    failureCount: m1.failureCount,
    avgLatencyMs: m1.avgMs,
    p50LatencyMs: m1.p50Ms,
    p95LatencyMs: m1.p95Ms,
    p99LatencyMs: m1.p99Ms,
    rps: 6.4,
    throughputBps: 4280,
    endedAt: run1End,
  });

  // Second simulated run (load test + regression comparison)
  const run2Id = crypto.randomUUID();
  const run2Start = new Date(now - 8 * 60_000).toISOString();
  const run2End = new Date(now - 7 * 60_000).toISOString();

  repo.createTestRun({
    id: run2Id,
    workspaceId,
    name: 'Release Candidate Load Burst (Simulated)',
    runType: 'load',
    targetEndpoint: 'https://api.demo-commerce.example/v1/orders/ord_88412',
    status: 'completed',
    config: { method: 'GET', totalRequests: 16, concurrency: 4, durationSec: 15, rampUpSec: 3, simulated: true },
    totalRequests: 16,
    isDemo: true,
    startedAt: run2Start,
  });

  const run2Samples = [
    { req: r2, status: 200, latency: 62.1, ok: true, body: JSON.stringify({ orderId: 'ord_88412', status: 'shipped', totalCents: 12900, region: 'us-east-1', trackingCode: 'TRK-9910' }, null, 2) },
    { req: r2, status: 200, latency: 74.3, ok: true, body: JSON.stringify({ orderId: 'ord_88412', status: 'shipped', totalCents: 12900, region: 'us-east-1', trackingCode: 'TRK-9910' }, null, 2) },
    { req: r2, status: 200, latency: 112.8, ok: true, body: JSON.stringify({ orderId: 'ord_88412', status: 'shipped', totalCents: 12900, region: 'us-east-1', trackingCode: 'TRK-9910' }, null, 2) },
    { req: r2, status: 200, latency: 98.4, ok: true, body: JSON.stringify({ orderId: 'ord_88412', status: 'shipped', totalCents: 12900, region: 'us-east-1', trackingCode: 'TRK-9910' }, null, 2) },
    { req: r2, status: 429, latency: 21.5, ok: false, body: JSON.stringify({ error: 'Rate limit exceeded', retryAfter: 2 }, null, 2), err: 'HTTP 429 Too Many Requests' },
    { req: r2, status: 200, latency: 145.9, ok: true, body: JSON.stringify({ orderId: 'ord_88412', status: 'shipped', totalCents: 12900, region: 'us-east-1', trackingCode: 'TRK-9910' }, null, 2) },
    { req: r2, status: 200, latency: 218.6, ok: true, body: JSON.stringify({ orderId: 'ord_88412', status: 'shipped', totalCents: 12900, region: 'us-east-1', trackingCode: 'TRK-9910' }, null, 2) },
    { req: r2, status: 200, latency: 89.2, ok: true, body: JSON.stringify({ orderId: 'ord_88412', status: 'shipped', totalCents: 12900, region: 'us-east-1', trackingCode: 'TRK-9910' }, null, 2) },
  ];

  run2Samples.forEach((s, idx) => {
    repo.recordExecution({
      workspaceId,
      testRunId: run2Id,
      requestId: s.req.id,
      requestName: s.req.name,
      method: s.req.method,
      url: s.req.url,
      statusCode: s.status,
      latencyMs: s.latency,
      responseSizeBytes: Buffer.byteLength(s.body),
      responseHeaders: { 'content-type': 'application/json', 'x-upstream-region': 'us-west-2', 'x-cache': 'MISS' },
      responseBody: s.body,
      errorMessage: s.err ?? null,
      success: s.ok,
      isDemo: true,
      executedAt: new Date(now - (8 - idx * 0.15) * 60_000).toISOString(),
    });
  });

  const m2 = computeLatencyMetrics(
    run2Samples.map((s) => ({ latencyMs: s.latency, success: s.ok, responseSizeBytes: Buffer.byteLength(s.body) })),
    15_000
  );
  repo.updateTestRun(run2Id, {
    totalRequests: run2Samples.length,
    completedRequests: run2Samples.length,
    successCount: m2.successCount,
    failureCount: m2.failureCount,
    avgLatencyMs: m2.avgMs,
    p50LatencyMs: m2.p50Ms,
    p95LatencyMs: m2.p95Ms,
    p99LatencyMs: m2.p99Ms,
    rps: 14.8,
    throughputBps: 9840,
    endedAt: run2End,
  });

  return { alreadySeeded: false, collectionId: demoCol.id, runIds: [run1Id, run2Id] };
}

export function clearDemoWorkspaceData(repo: TrafficLabRepository, workspaceId: string) {
  // Delete demo collections (cascades to requests) and demo test_runs (cascades to executions)
  const cols = repo.listCollections(workspaceId).filter((c) => c.is_demo === 1);
  for (const c of cols) {
    repo.deleteCollection(c.id);
  }
  const runs = repo.listTestRuns(workspaceId, true).filter((r) => r.is_demo === 1);
  for (const r of runs) {
    repo.deleteTestRun(r.id);
  }
  return { clearedCollections: cols.length, clearedRuns: runs.length };
}
