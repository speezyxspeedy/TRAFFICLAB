export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface KeyValueItem {
  key: string;
  value: string;
  enabled: boolean;
}

export interface LatencyMetrics {
  count: number;
  successCount: number;
  failureCount: number;
  errorRate: number;
  avgMs: number;
  minMs: number;
  maxMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  rps: number;
  throughputBytesPerSec: number;
  totalBytes: number;
}

export interface Workspace {
  id: string;
  name: string;
  description: string;
  created_at: string;
}

export interface Environment {
  id: string;
  workspace_id: string;
  name: string;
  base_url: string;
  variables_json: string;
  is_active: number;
  created_at: string;
}

export interface Collection {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  source: 'manual' | 'har' | 'json' | 'csv' | 'demo';
  is_demo: number;
  created_at: string;
}

export interface ApiRequest {
  id: string;
  workspace_id: string;
  collection_id: string;
  name: string;
  method: HttpMethod;
  url: string;
  headers_json: string;
  query_params_json: string;
  body: string;
  timeout_ms: number;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

export interface ImportRecord {
  id: string;
  workspace_id: string;
  collection_id: string | null;
  filename: string;
  format: 'har' | 'json' | 'csv';
  total_parsed: number;
  imported_count: number;
  duplicates_skipped: number;
  secrets_stripped: number;
  warnings_json: string;
  created_at: string;
}

export interface ImportPreviewItem {
  name: string;
  method: HttpMethod;
  url: string;
  headers: KeyValueItem[];
  queryParams: KeyValueItem[];
  body: string;
  timeoutMs: number;
  secretsStripped: number;
  isDuplicate: boolean;
}

export interface ImportPreviewResponse {
  format: 'har' | 'json' | 'csv';
  totalParsed: number;
  validCount: number;
  duplicateCount: number;
  secretsStripped: number;
  warnings: string[];
  items: ImportPreviewItem[];
}

export interface ExecutionOutput {
  executionId: string;
  testRunId?: string;
  requestName: string;
  method: HttpMethod;
  url: string;
  finalUrl: string;
  statusCode: number | null;
  latencyMs: number;
  responseSizeBytes: number;
  responseHeaders: Record<string, string>;
  responseBody: string;
  errorMessage: string | null;
  success: boolean;
  executedAt: string;
}

export interface TestRun {
  id: string;
  workspace_id: string;
  name: string;
  run_type: 'single' | 'replay' | 'load';
  target_endpoint: string;
  status: 'running' | 'paused' | 'completed' | 'stopped' | 'failed';
  config_json: string;
  total_requests: number;
  completed_requests: number;
  success_count: number;
  failure_count: number;
  avg_latency_ms: number;
  p50_latency_ms: number;
  p95_latency_ms: number;
  p99_latency_ms: number;
  rps: number;
  throughput_bps: number;
  is_demo: number;
  started_at: string;
  ended_at: string | null;
}

export interface ExecutionRecord {
  id: string;
  workspace_id: string;
  test_run_id: string | null;
  request_id: string | null;
  request_name: string;
  method: HttpMethod;
  url: string;
  status_code: number | null;
  latency_ms: number;
  response_size_bytes: number;
  response_headers_json: string;
  response_body: string;
  error_message: string | null;
  success: number;
  is_demo: number;
  executed_at: string;
}

export interface EndpointAnalyticsItem {
  key: string;
  method: HttpMethod;
  url: string;
  totalRequests: number;
  successCount: number;
  failureCount: number;
  errorRate: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
  minLatencyMs: number;
  maxLatencyMs: number;
  statusCounts: Record<string, number>;
  isDemo: boolean;
  lastTestedAt: string;
  trend: Array<{ index: number; latencyMs: number; success: boolean }>;
}

export interface OverviewAnalytics {
  summary: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    errorRate: number;
    totalTestRuns: number;
    hasDemoData: boolean;
  };
  statusDistribution: Array<{ bucket: string; count: number }>;
  timeSeries: Array<{
    time: string;
    requests: number;
    errors: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
  }>;
  recentTestRuns: TestRun[];
  slowestEndpoints: EndpointAnalyticsItem[];
  recentErrors: Array<{
    id: string;
    method: HttpMethod;
    url: string;
    statusCode: number | null;
    errorMessage: string;
    latencyMs: number;
    isDemo: boolean;
    executedAt: string;
  }>;
}

export interface ResponseDiffPayload {
  left: ExecutionRecord;
  right: ExecutionRecord;
  diff: {
    statusMatch: boolean;
    leftStatus: number | null;
    rightStatus: number | null;
    latencyDeltaMs: number;
    sizeDeltaBytes: number;
    headerDiffs: Array<{
      key: string;
      type: 'added' | 'removed' | 'changed' | 'unchanged';
      leftValue: string | null;
      rightValue: string | null;
    }>;
    jsonComparable: boolean;
    jsonDiffs: Array<{
      path: string;
      type: 'added' | 'removed' | 'changed';
      leftValue: unknown;
      rightValue: unknown;
    }>;
    summary: { added: number; removed: number; changed: number };
  };
}

export interface SecuritySettings {
  id: number;
  block_private_networks: number;
  default_timeout_ms: number;
  max_response_bytes: number;
  redact_secrets: number;
  approved_hosts_json: string;
  updated_at: string;
}

export interface EngineLimits {
  MIN_TIMEOUT_MS: number;
  MAX_TIMEOUT_MS: number;
  DEFAULT_TIMEOUT_MS: number;
  MIN_RESPONSE_BYTES: number;
  MAX_RESPONSE_BYTES: number;
  DEFAULT_RESPONSE_BYTES: number;
  MAX_REDIRECTS: number;
  MAX_REPLAY_REQUESTS: number;
  DEFAULT_REPLAY_MAX_REQUESTS: number;
  MAX_REPLAY_DELAY_MS: number;
  DEFAULT_REPLAY_DELAY_MS: number;
  MAX_REPLAY_CONCURRENCY: number;
  MAX_LOAD_TOTAL_REQUESTS: number;
  DEFAULT_LOAD_TOTAL_REQUESTS: number;
  MAX_LOAD_CONCURRENCY: number;
  DEFAULT_LOAD_CONCURRENCY: number;
  MAX_LOAD_DURATION_SEC: number;
  DEFAULT_LOAD_DURATION_SEC: number;
  MAX_LOAD_RAMP_UP_SEC: number;
  DEFAULT_LOAD_RAMP_UP_SEC: number;
  MAX_LOAD_RPS: number;
}

export interface WsEventMessage {
  type:
    | 'connected'
    | 'test:started'
    | 'test:progress'
    | 'request:completed'
    | 'request:failed'
    | 'test:status'
    | 'test:completed';
  testRunId?: string;
  workspaceId?: string;
  timestamp: string;
  data: Record<string, unknown>;
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  level: 'info' | 'success' | 'warning' | 'error';
  timestamp: string;
  read: boolean;
}
