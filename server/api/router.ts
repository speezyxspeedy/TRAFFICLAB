import express from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { ENGINE_LIMITS } from '../core/config.js';
import { TrafficLabRepository } from '../database/repository.js';
import { executeHttpRequest } from '../engines/http_executor.js';
import { parseImportPayload } from '../engines/importer.js';
import { ReplayEngine } from '../engines/replay_engine.js';
import { LoadTestEngine } from '../engines/load_test_engine.js';
import { compareResponses } from '../engines/diff_engine.js';
import { buildReportData, generateCsvReport, generatePdfReport } from '../reports/report_generator.js';
import { clearDemoWorkspaceData, seedDemoWorkspaceData } from '../services/demo_service.js';
import { HttpMethod, KeyValueItem } from '../core/types.js';

const keyValueSchema = z.object({
  key: z.string(),
  value: z.string(),
  enabled: z.boolean().default(true),
});

const methodSchema = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

export function createApiRouter(
  repo: TrafficLabRepository,
  replayEngine: ReplayEngine,
  loadTestEngine: LoadTestEngine
): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'trafficlab', timestamp: new Date().toISOString() });
  });

  router.get('/limits', (_req, res) => {
    res.json(ENGINE_LIMITS);
  });

  // --- Workspaces & Environments ---
  router.get('/workspaces', (_req, res) => {
    res.json(repo.listWorkspaces());
  });

  router.post('/workspaces', (req, res) => {
    const schema = z.object({ name: z.string().min(1).max(80), description: z.string().max(300).optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    res.status(201).json(repo.createWorkspace(parsed.data.name, parsed.data.description ?? ''));
  });

  router.get('/environments', (req, res) => {
    const workspaceId = String(req.query.workspaceId || 'ws-default');
    res.json(repo.listEnvironments(workspaceId));
  });

  router.post('/environments', (req, res) => {
    const schema = z.object({
      workspaceId: z.string().min(1),
      name: z.string().min(1).max(80),
      baseUrl: z.string().max(500).default(''),
      variables: z.record(z.string(), z.string()).default({}),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    res.status(201).json(
      repo.createEnvironment(
        parsed.data.workspaceId,
        parsed.data.name,
        parsed.data.baseUrl,
        parsed.data.variables,
        Boolean(parsed.data.isActive)
      )
    );
  });

  router.post('/environments/:id/activate', (req, res) => {
    const workspaceId = String(req.body?.workspaceId || 'ws-default');
    const env = repo.setActiveEnvironment(workspaceId, req.params.id);
    if (!env) return res.status(404).json({ error: 'Environment not found' });
    res.json(env);
  });

  // --- Collections ---
  router.get('/collections', (req, res) => {
    const workspaceId = String(req.query.workspaceId || 'ws-default');
    res.json(repo.listCollections(workspaceId));
  });

  router.post('/collections', (req, res) => {
    const schema = z.object({
      workspaceId: z.string().min(1).default('ws-default'),
      name: z.string().min(1).max(120),
      description: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    res.status(201).json(repo.createCollection(parsed.data.workspaceId, parsed.data.name, parsed.data.description ?? ''));
  });

  router.delete('/collections/:id', (req, res) => {
    const ok = repo.deleteCollection(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Collection not found' });
    res.json({ deleted: true });
  });

  // --- Requests ---
  router.get('/requests', (req, res) => {
    const workspaceId = String(req.query.workspaceId || 'ws-default');
    const collectionId = req.query.collectionId ? String(req.query.collectionId) : undefined;
    res.json(repo.listRequests(workspaceId, collectionId));
  });

  router.post('/requests', (req, res) => {
    const schema = z.object({
      workspaceId: z.string().min(1).default('ws-default'),
      collectionId: z.string().min(1),
      name: z.string().min(1).max(160),
      method: methodSchema,
      url: z.string().min(1).max(2048),
      headers: z.array(keyValueSchema).default([]),
      queryParams: z.array(keyValueSchema).default([]),
      body: z.string().default(''),
      timeoutMs: z.number().int().min(ENGINE_LIMITS.MIN_TIMEOUT_MS).max(ENGINE_LIMITS.MAX_TIMEOUT_MS).default(10000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request payload' });
    res.status(201).json(repo.createRequest(parsed.data));
  });

  router.put('/requests/:id', (req, res) => {
    const schema = z.object({
      collectionId: z.string().min(1).optional(),
      name: z.string().min(1).max(160).optional(),
      method: methodSchema.optional(),
      url: z.string().min(1).max(2048).optional(),
      headers: z.array(keyValueSchema).optional(),
      queryParams: z.array(keyValueSchema).optional(),
      body: z.string().optional(),
      timeoutMs: z.number().int().min(ENGINE_LIMITS.MIN_TIMEOUT_MS).max(ENGINE_LIMITS.MAX_TIMEOUT_MS).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid request payload' });
    const updated = repo.updateRequest(req.params.id, parsed.data);
    if (!updated) return res.status(404).json({ error: 'Request not found' });
    res.json(updated);
  });

  router.post('/requests/:id/duplicate', (req, res) => {
    const dup = repo.duplicateRequest(req.params.id);
    if (!dup) return res.status(404).json({ error: 'Request not found' });
    res.status(201).json(dup);
  });

  router.delete('/requests/:id', (req, res) => {
    const ok = repo.deleteRequest(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Request not found' });
    res.json({ deleted: true });
  });

  // --- Single Request Execution ---
  router.post('/requests/execute', async (req, res) => {
    const schema = z.object({
      workspaceId: z.string().min(1).default('ws-default'),
      requestId: z.string().optional().nullable(),
      name: z.string().default('Ad-hoc Request'),
      method: methodSchema,
      url: z.string().min(1).max(2048),
      headers: z.array(keyValueSchema).default([]),
      queryParams: z.array(keyValueSchema).default([]),
      body: z.string().default(''),
      timeoutMs: z.number().int().min(ENGINE_LIMITS.MIN_TIMEOUT_MS).max(ENGINE_LIMITS.MAX_TIMEOUT_MS).default(10000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload' });

    const data = parsed.data;
    const sec = repo.getSecuritySettings();
    const approvedHosts = JSON.parse(sec.approved_hosts_json) as string[];
    const activeEnv = repo.getActiveEnvironment(data.workspaceId);
    const envVariables = activeEnv ? (JSON.parse(activeEnv.variables_json) as Record<string, string>) : {};

    const output = await executeHttpRequest({
      requestName: data.name,
      method: data.method as HttpMethod,
      url: data.url,
      headers: data.headers as KeyValueItem[],
      queryParams: data.queryParams as KeyValueItem[],
      body: data.body,
      timeoutMs: data.timeoutMs,
      maxResponseBytes: sec.max_response_bytes,
      redactSecrets: sec.redact_secrets === 1,
      ssrfPolicy: {
        blockPrivateNetworks: sec.block_private_networks === 1,
        approvedHosts,
      },
      envVariables,
      baseUrl: activeEnv?.base_url ?? '',
    });

    const runId = crypto.randomUUID();
    repo.createTestRun({
      id: runId,
      workspaceId: data.workspaceId,
      name: data.name,
      runType: 'single',
      targetEndpoint: output.url,
      status: output.success ? 'completed' : 'failed',
      config: { method: data.method, timeoutMs: data.timeoutMs },
      totalRequests: 1,
      isDemo: false,
      startedAt: output.executedAt,
    });

    repo.updateTestRun(runId, {
      completedRequests: 1,
      successCount: output.success ? 1 : 0,
      failureCount: output.success ? 0 : 1,
      avgLatencyMs: output.latencyMs,
      p50LatencyMs: output.latencyMs,
      p95LatencyMs: output.latencyMs,
      p99LatencyMs: output.latencyMs,
      rps: 1,
      throughputBps: output.responseSizeBytes,
      endedAt: new Date().toISOString(),
    });

    repo.recordExecution({
      id: output.executionId,
      workspaceId: data.workspaceId,
      testRunId: runId,
      requestId: data.requestId ?? null,
      requestName: output.requestName,
      method: output.method,
      url: output.url,
      statusCode: output.statusCode,
      latencyMs: output.latencyMs,
      responseSizeBytes: output.responseSizeBytes,
      responseHeaders: output.responseHeaders,
      responseBody: output.responseBody,
      errorMessage: output.errorMessage,
      success: output.success,
      isDemo: false,
      executedAt: output.executedAt,
    });

    res.json({ ...output, testRunId: runId });
  });

  // --- Traffic Importer ---
  router.get('/imports', (req, res) => {
    const workspaceId = String(req.query.workspaceId || 'ws-default');
    res.json(repo.listImports(workspaceId));
  });

  router.post('/imports/preview', (req, res) => {
    const schema = z.object({
      workspaceId: z.string().min(1).default('ws-default'),
      filename: z.string().min(1),
      content: z.string().min(1).max(5 * 1024 * 1024),
      format: z.enum(['har', 'json', 'csv']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid import payload' });

    try {
      const result = parseImportPayload(parsed.data.filename, parsed.data.content, parsed.data.format);
      const existing = repo.listRequests(parsed.data.workspaceId);
      const existingKeys = new Set(existing.map((r) => `${r.method} ${r.url.trim()}`));

      const seenInFile = new Set<string>();
      const previewItems = result.requests.map((r) => {
        const sig = `${r.method} ${r.url.trim()}`;
        const isDuplicate = existingKeys.has(sig) || seenInFile.has(sig);
        seenInFile.add(sig);
        return { ...r, isDuplicate };
      });

      res.json({
        format: result.format,
        totalParsed: result.totalParsed,
        validCount: previewItems.length,
        duplicateCount: previewItems.filter((p) => p.isDuplicate).length,
        secretsStripped: result.secretsStripped,
        warnings: result.warnings,
        items: previewItems,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to parse file' });
    }
  });

  router.post('/imports/commit', (req, res) => {
    const schema = z.object({
      workspaceId: z.string().min(1).default('ws-default'),
      filename: z.string().min(1),
      content: z.string().min(1).max(5 * 1024 * 1024),
      format: z.enum(['har', 'json', 'csv']).optional(),
      collectionId: z.string().optional(),
      newCollectionName: z.string().optional(),
      skipDuplicates: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid commit payload' });

    try {
      const result = parseImportPayload(parsed.data.filename, parsed.data.content, parsed.data.format);
      let targetCollectionId = parsed.data.collectionId;
      if (!targetCollectionId) {
        const colName = parsed.data.newCollectionName?.trim() || `Imported (${parsed.data.filename})`;
        const createdCol = repo.createCollection(
          parsed.data.workspaceId,
          colName,
          `Imported from ${parsed.data.filename} (${result.format.toUpperCase()})`,
          result.format
        );
        targetCollectionId = createdCol.id;
      }

      const existing = repo.listRequests(parsed.data.workspaceId);
      const existingKeys = new Set(existing.map((r) => `${r.method} ${r.url.trim()}`));

      let importedCount = 0;
      let duplicatesSkipped = 0;

      for (const item of result.requests) {
        const sig = `${item.method} ${item.url.trim()}`;
        if (parsed.data.skipDuplicates && existingKeys.has(sig)) {
          duplicatesSkipped += 1;
          continue;
        }
        existingKeys.add(sig);
        repo.createRequest({
          workspaceId: parsed.data.workspaceId,
          collectionId: targetCollectionId,
          name: item.name,
          method: item.method,
          url: item.url,
          headers: item.headers,
          queryParams: item.queryParams,
          body: item.body,
          timeoutMs: item.timeoutMs,
        });
        importedCount += 1;
      }

      const record = repo.recordImport({
        workspaceId: parsed.data.workspaceId,
        collectionId: targetCollectionId,
        filename: parsed.data.filename,
        format: result.format,
        totalParsed: result.totalParsed,
        importedCount,
        duplicatesSkipped,
        secretsStripped: result.secretsStripped,
        warnings: result.warnings,
      });

      res.status(201).json({
        importRecord: record,
        collectionId: targetCollectionId,
        importedCount,
        duplicatesSkipped,
        secretsStripped: result.secretsStripped,
        warnings: result.warnings,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to import traffic file' });
    }
  });

  // --- Traffic Replay Engine ---
  router.post('/replay/start', async (req, res) => {
    const schema = z.object({
      workspaceId: z.string().min(1).default('ws-default'),
      name: z.string().max(160).default('Traffic Replay Run'),
      requestIds: z.array(z.string().min(1)).min(1),
      order: z.enum(['sequential', 'reverse', 'interleaved']).default('sequential'),
      delayMs: z.number().int().min(0).max(ENGINE_LIMITS.MAX_REPLAY_DELAY_MS).default(ENGINE_LIMITS.DEFAULT_REPLAY_DELAY_MS),
      maxRequests: z.number().int().min(1).max(ENGINE_LIMITS.MAX_REPLAY_REQUESTS).default(ENGINE_LIMITS.DEFAULT_REPLAY_MAX_REQUESTS),
      concurrency: z.number().int().min(1).max(ENGINE_LIMITS.MAX_REPLAY_CONCURRENCY).default(1),
      explicitAuthHeaders: z.array(keyValueSchema).default([]),
      overrideTimeoutMs: z.number().int().min(ENGINE_LIMITS.MIN_TIMEOUT_MS).max(ENGINE_LIMITS.MAX_TIMEOUT_MS).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid replay configuration' });

    try {
      const run = await replayEngine.startReplay(parsed.data);
      res.status(202).json(run);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start replay' });
    }
  });

  router.post('/replay/:runId/pause', (req, res) => {
    const ok = replayEngine.pauseRun(req.params.runId);
    if (!ok) return res.status(404).json({ error: 'Active replay run not found or already paused' });
    res.json({ status: 'paused' });
  });

  router.post('/replay/:runId/resume', (req, res) => {
    const ok = replayEngine.resumeRun(req.params.runId);
    if (!ok) return res.status(404).json({ error: 'Paused replay run not found' });
    res.json({ status: 'running' });
  });

  router.post('/replay/:runId/stop', (req, res) => {
    const ok = replayEngine.stopRun(req.params.runId);
    if (!ok) return res.status(404).json({ error: 'Active replay run not found' });
    res.json({ status: 'stopped' });
  });

  // --- Load Testing Engine ---
  router.post('/load-test/start', async (req, res) => {
    const schema = z.object({
      workspaceId: z.string().min(1).default('ws-default'),
      name: z.string().max(160).default('Load Test'),
      url: z.string().min(1).max(2048),
      method: methodSchema.default('GET'),
      headers: z.array(keyValueSchema).default([]),
      body: z.string().default(''),
      totalRequests: z.number().int().min(1).max(ENGINE_LIMITS.MAX_LOAD_TOTAL_REQUESTS).default(ENGINE_LIMITS.DEFAULT_LOAD_TOTAL_REQUESTS),
      concurrency: z.number().int().min(1).max(ENGINE_LIMITS.MAX_LOAD_CONCURRENCY).default(ENGINE_LIMITS.DEFAULT_LOAD_CONCURRENCY),
      timeoutMs: z.number().int().min(ENGINE_LIMITS.MIN_TIMEOUT_MS).max(ENGINE_LIMITS.MAX_TIMEOUT_MS).default(ENGINE_LIMITS.DEFAULT_TIMEOUT_MS),
      durationSec: z.number().int().min(1).max(ENGINE_LIMITS.MAX_LOAD_DURATION_SEC).default(ENGINE_LIMITS.DEFAULT_LOAD_DURATION_SEC),
      rampUpSec: z.number().int().min(0).max(ENGINE_LIMITS.MAX_LOAD_RAMP_UP_SEC).default(ENGINE_LIMITS.DEFAULT_LOAD_RAMP_UP_SEC),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid load test configuration' });

    try {
      const run = await loadTestEngine.startLoadTest(parsed.data);
      res.status(202).json(run);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to start load test' });
    }
  });

  router.post('/load-test/:runId/pause', (req, res) => {
    const ok = loadTestEngine.pauseRun(req.params.runId);
    if (!ok) return res.status(404).json({ error: 'Active load test not found' });
    res.json({ status: 'paused' });
  });

  router.post('/load-test/:runId/resume', (req, res) => {
    const ok = loadTestEngine.resumeRun(req.params.runId);
    if (!ok) return res.status(404).json({ error: 'Paused load test not found' });
    res.json({ status: 'running' });
  });

  router.post('/load-test/:runId/stop', (req, res) => {
    const ok = loadTestEngine.stopRun(req.params.runId);
    if (!ok) return res.status(404).json({ error: 'Active load test not found' });
    res.json({ status: 'stopped' });
  });

  // --- Test History & Executions ---
  router.get('/test-runs', (req, res) => {
    const workspaceId = String(req.query.workspaceId || 'ws-default');
    const includeDemo = req.query.includeDemo !== 'false';
    res.json(repo.listTestRuns(workspaceId, includeDemo));
  });

  router.get('/test-runs/:id', (req, res) => {
    const run = repo.getTestRun(req.params.id);
    if (!run) return res.status(404).json({ error: 'Test run not found' });
    const executions = repo.listExecutionsForRun(run.id);
    res.json({ run, executions });
  });

  router.delete('/test-runs/:id', (req, res) => {
    const ok = repo.deleteTestRun(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Test run not found' });
    res.json({ deleted: true });
  });

  router.get('/executions', (req, res) => {
    const workspaceId = String(req.query.workspaceId || 'ws-default');
    const includeDemo = req.query.includeDemo !== 'false';
    const limit = Math.min(Number(req.query.limit || 100), 300);
    res.json(repo.listRecentExecutions(workspaceId, includeDemo, limit));
  });

  router.get('/executions/:id', (req, res) => {
    const ex = repo.getExecution(req.params.id);
    if (!ex) return res.status(404).json({ error: 'Execution not found' });
    res.json(ex);
  });

  // --- Response Diff ---
  router.post('/diff', (req, res) => {
    const schema = z.object({
      leftExecutionId: z.string().min(1),
      rightExecutionId: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'leftExecutionId and rightExecutionId are required' });

    const left = repo.getExecution(parsed.data.leftExecutionId);
    const right = repo.getExecution(parsed.data.rightExecutionId);
    if (!left || !right) return res.status(404).json({ error: 'One or both execution records not found' });

    const diff = compareResponses(
      {
        statusCode: left.status_code,
        latencyMs: left.latency_ms,
        responseSizeBytes: left.response_size_bytes,
        responseHeaders: JSON.parse(left.response_headers_json || '{}'),
        responseBody: left.response_body,
      },
      {
        statusCode: right.status_code,
        latencyMs: right.latency_ms,
        responseSizeBytes: right.response_size_bytes,
        responseHeaders: JSON.parse(right.response_headers_json || '{}'),
        responseBody: right.response_body,
      }
    );

    res.json({ left, right, diff });
  });

  // --- Analytics ---
  router.get('/analytics/overview', (req, res) => {
    const workspaceId = String(req.query.workspaceId || 'ws-default');
    const includeDemo = req.query.includeDemo !== 'false';
    res.json(repo.getOverviewAnalytics(workspaceId, includeDemo));
  });

  router.get('/analytics/endpoints', (req, res) => {
    const workspaceId = String(req.query.workspaceId || 'ws-default');
    const includeDemo = req.query.includeDemo !== 'false';
    res.json(repo.getEndpointAnalytics(workspaceId, includeDemo));
  });

  // --- Reports ---
  router.get('/reports/:runId', async (req, res) => {
    const format = String(req.query.format || 'json').toLowerCase();
    const run = repo.getTestRun(req.params.runId);
    if (!run) return res.status(404).json({ error: 'Test run not found' });
    const executions = repo.listExecutionsForRun(run.id);
    const safeFileBase = `trafficlab-report-${run.id.slice(0, 8)}`;

    if (format === 'csv') {
      const csv = generateCsvReport(run, executions);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileBase}.csv"`);
      return res.send(csv);
    }

    if (format === 'pdf') {
      const pdfBuf = await generatePdfReport(run, executions);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileBase}.pdf"`);
      return res.send(pdfBuf);
    }

    const report = buildReportData(run, executions);
    if (req.query.download === 'true') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileBase}.json"`);
    }
    return res.json(report);
  });

  // --- Security Settings ---
  router.get('/settings/security', (_req, res) => {
    res.json(repo.getSecuritySettings());
  });

  router.put('/settings/security', (req, res) => {
    const schema = z.object({
      blockPrivateNetworks: z.boolean().optional(),
      defaultTimeoutMs: z.number().int().min(ENGINE_LIMITS.MIN_TIMEOUT_MS).max(ENGINE_LIMITS.MAX_TIMEOUT_MS).optional(),
      maxResponseBytes: z.number().int().min(ENGINE_LIMITS.MIN_RESPONSE_BYTES).max(ENGINE_LIMITS.MAX_RESPONSE_BYTES).optional(),
      redactSecrets: z.boolean().optional(),
      approvedHosts: z.array(z.string().max(255)).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings' });
    res.json(repo.updateSecuritySettings(parsed.data));
  });

  // --- Demo Mode ---
  router.post('/demo/seed', (req, res) => {
    const workspaceId = String(req.body?.workspaceId || 'ws-default');
    res.json(seedDemoWorkspaceData(repo, workspaceId));
  });

  router.post('/demo/clear', (req, res) => {
    const workspaceId = String(req.body?.workspaceId || 'ws-default');
    res.json(clearDemoWorkspaceData(repo, workspaceId));
  });

  return router;
}
