import {
  ApiRequest,
  Collection,
  EndpointAnalyticsItem,
  EngineLimits,
  Environment,
  ExecutionOutput,
  ExecutionRecord,
  HttpMethod,
  ImportPreviewResponse,
  ImportRecord,
  KeyValueItem,
  OverviewAnalytics,
  ResponseDiffPayload,
  SecuritySettings,
  TestRun,
  Workspace,
} from '../types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let errMsg = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) errMsg = data.error;
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }
  return (await res.json()) as T;
}

export const api = {
  getLimits: () => requestJson<EngineLimits>('/api/limits'),

  // Workspaces & Environments
  listWorkspaces: () => requestJson<Workspace[]>('/api/workspaces'),
  createWorkspace: (name: string, description = '') =>
    requestJson<Workspace>('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    }),
  listEnvironments: (workspaceId: string) =>
    requestJson<Environment[]>(`/api/environments?workspaceId=${encodeURIComponent(workspaceId)}`),
  createEnvironment: (payload: {
    workspaceId: string;
    name: string;
    baseUrl: string;
    variables: Record<string, string>;
    isActive?: boolean;
  }) =>
    requestJson<Environment>('/api/environments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  activateEnvironment: (envId: string, workspaceId: string) =>
    requestJson<Environment>(`/api/environments/${encodeURIComponent(envId)}/activate`, {
      method: 'POST',
      body: JSON.stringify({ workspaceId }),
    }),

  // Collections & Requests
  listCollections: (workspaceId: string) =>
    requestJson<Collection[]>(`/api/collections?workspaceId=${encodeURIComponent(workspaceId)}`),
  createCollection: (workspaceId: string, name: string, description = '') =>
    requestJson<Collection>('/api/collections', {
      method: 'POST',
      body: JSON.stringify({ workspaceId, name, description }),
    }),
  deleteCollection: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/collections/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listRequests: (workspaceId: string, collectionId?: string) => {
    const q = new URLSearchParams({ workspaceId });
    if (collectionId) q.set('collectionId', collectionId);
    return requestJson<ApiRequest[]>(`/api/requests?${q.toString()}`);
  },
  createRequest: (payload: {
    workspaceId: string;
    collectionId: string;
    name: string;
    method: HttpMethod;
    url: string;
    headers: KeyValueItem[];
    queryParams: KeyValueItem[];
    body: string;
    timeoutMs: number;
  }) =>
    requestJson<ApiRequest>('/api/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRequest: (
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
  ) =>
    requestJson<ApiRequest>(`/api/requests/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  duplicateRequest: (id: string) =>
    requestJson<ApiRequest>(`/api/requests/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
  deleteRequest: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/requests/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  executeRequest: (payload: {
    workspaceId: string;
    requestId?: string | null;
    name: string;
    method: HttpMethod;
    url: string;
    headers: KeyValueItem[];
    queryParams: KeyValueItem[];
    body: string;
    timeoutMs: number;
  }) =>
    requestJson<ExecutionOutput>('/api/requests/execute', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Imports
  listImports: (workspaceId: string) =>
    requestJson<ImportRecord[]>(`/api/imports?workspaceId=${encodeURIComponent(workspaceId)}`),
  previewImport: (payload: {
    workspaceId: string;
    filename: string;
    content: string;
    format?: 'har' | 'json' | 'csv';
  }) =>
    requestJson<ImportPreviewResponse>('/api/imports/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  commitImport: (payload: {
    workspaceId: string;
    filename: string;
    content: string;
    format?: 'har' | 'json' | 'csv';
    collectionId?: string;
    newCollectionName?: string;
    skipDuplicates: boolean;
  }) =>
    requestJson<{
      importRecord: ImportRecord;
      collectionId: string;
      importedCount: number;
      duplicatesSkipped: number;
      secretsStripped: number;
      warnings: string[];
    }>('/api/imports/commit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Replay
  startReplay: (payload: {
    workspaceId: string;
    name: string;
    requestIds: string[];
    order: 'sequential' | 'reverse' | 'interleaved';
    delayMs: number;
    maxRequests: number;
    concurrency: number;
    explicitAuthHeaders: KeyValueItem[];
    overrideTimeoutMs?: number;
  }) =>
    requestJson<TestRun>('/api/replay/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  pauseReplay: (runId: string) =>
    requestJson<{ status: string }>(`/api/replay/${encodeURIComponent(runId)}/pause`, { method: 'POST' }),
  resumeReplay: (runId: string) =>
    requestJson<{ status: string }>(`/api/replay/${encodeURIComponent(runId)}/resume`, { method: 'POST' }),
  stopReplay: (runId: string) =>
    requestJson<{ status: string }>(`/api/replay/${encodeURIComponent(runId)}/stop`, { method: 'POST' }),

  // Load Testing
  startLoadTest: (payload: {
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
  }) =>
    requestJson<TestRun>('/api/load-test/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  pauseLoadTest: (runId: string) =>
    requestJson<{ status: string }>(`/api/load-test/${encodeURIComponent(runId)}/pause`, { method: 'POST' }),
  resumeLoadTest: (runId: string) =>
    requestJson<{ status: string }>(`/api/load-test/${encodeURIComponent(runId)}/resume`, { method: 'POST' }),
  stopLoadTest: (runId: string) =>
    requestJson<{ status: string }>(`/api/load-test/${encodeURIComponent(runId)}/stop`, { method: 'POST' }),

  // History, Executions, Diff
  listTestRuns: (workspaceId: string, includeDemo = true) =>
    requestJson<TestRun[]>(
      `/api/test-runs?workspaceId=${encodeURIComponent(workspaceId)}&includeDemo=${includeDemo}`
    ),
  getTestRunDetail: (id: string) =>
    requestJson<{ run: TestRun; executions: ExecutionRecord[] }>(`/api/test-runs/${encodeURIComponent(id)}`),
  deleteTestRun: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/test-runs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listExecutions: (workspaceId: string, includeDemo = true, limit = 150) =>
    requestJson<ExecutionRecord[]>(
      `/api/executions?workspaceId=${encodeURIComponent(workspaceId)}&includeDemo=${includeDemo}&limit=${limit}`
    ),
  diffExecutions: (leftExecutionId: string, rightExecutionId: string) =>
    requestJson<ResponseDiffPayload>('/api/diff', {
      method: 'POST',
      body: JSON.stringify({ leftExecutionId, rightExecutionId }),
    }),

  // Analytics & Reports
  getOverviewAnalytics: (workspaceId: string, includeDemo = true) =>
    requestJson<OverviewAnalytics>(
      `/api/analytics/overview?workspaceId=${encodeURIComponent(workspaceId)}&includeDemo=${includeDemo}`
    ),
  getEndpointAnalytics: (workspaceId: string, includeDemo = true) =>
    requestJson<EndpointAnalyticsItem[]>(
      `/api/analytics/endpoints?workspaceId=${encodeURIComponent(workspaceId)}&includeDemo=${includeDemo}`
    ),
  getReportJson: (runId: string) => requestJson<Record<string, unknown>>(`/api/reports/${encodeURIComponent(runId)}?format=json`),
  getReportDownloadUrl: (runId: string, format: 'json' | 'csv' | 'pdf') =>
    `/api/reports/${encodeURIComponent(runId)}?format=${format}&download=true`,

  // Settings & Demo
  getSecuritySettings: () => requestJson<SecuritySettings>('/api/settings/security'),
  updateSecuritySettings: (patch: {
    blockPrivateNetworks?: boolean;
    defaultTimeoutMs?: number;
    maxResponseBytes?: number;
    redactSecrets?: boolean;
    approvedHosts?: string[];
  }) =>
    requestJson<SecuritySettings>('/api/settings/security', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  seedDemo: (workspaceId: string) =>
    requestJson<{ alreadySeeded: boolean }>('/api/demo/seed', {
      method: 'POST',
      body: JSON.stringify({ workspaceId }),
    }),
  clearDemo: (workspaceId: string) =>
    requestJson<{ clearedCollections: number; clearedRuns: number }>('/api/demo/clear', {
      method: 'POST',
      body: JSON.stringify({ workspaceId }),
    }),
};
