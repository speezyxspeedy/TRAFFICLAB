export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface KeyValueItem {
  key: string;
  value: string;
  enabled: boolean;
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

export type TestRunType = 'single' | 'replay' | 'load';
export type TestRunStatus = 'running' | 'paused' | 'completed' | 'stopped' | 'failed';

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

export interface TestRun {
  id: string;
  workspace_id: string;
  name: string;
  run_type: TestRunType;
  target_endpoint: string;
  status: TestRunStatus;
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

export interface SecuritySettings {
  id: number;
  block_private_networks: number;
  default_timeout_ms: number;
  max_response_bytes: number;
  redact_secrets: number;
  approved_hosts_json: string;
  updated_at: string;
}

export interface ExecutionOutput {
  executionId: string;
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
