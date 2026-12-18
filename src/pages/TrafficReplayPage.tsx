import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, KeyRound, Pause, Play, Plus, Square, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { ApiRequest, Collection, KeyValueItem, TestRun } from '../types';
import { MethodBadge } from '../components/MethodBadge';
import { StatusText } from '../components/StatusText';
import { formatLatency, getStatusColorClass } from '../utils/format';

interface TimelineEntry {
  executionId: string;
  requestName: string;
  method: string;
  url: string;
  statusCode: number | null;
  latencyMs: number;
  success: boolean;
  errorMessage: string | null;
  index: number;
}

export function TrafficReplayPage() {
  const { activeWorkspaceId, limits, lastWsEvent, addNotification } = useAppContext();

  const [collections, setCollections] = useState<Collection[]>([]);
  const [requests, setRequests] = useState<ApiRequest[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('');
  const [selectedRequestIds, setSelectedRequestIds] = useState<Set<string>>(new Set());

  // Replay config
  const [runName, setRunName] = useState('API Traffic Replay');
  const [order, setOrder] = useState<'sequential' | 'reverse' | 'interleaved'>('sequential');
  const [delayMs, setDelayMs] = useState(150);
  const [maxRequests, setMaxRequests] = useState(50);
  const [concurrency, setConcurrency] = useState(1);
  const [explicitAuthHeaders, setExplicitAuthHeaders] = useState<KeyValueItem[]>([]);

  // Live run state
  const [activeRun, setActiveRun] = useState<TestRun | null>(null);
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [currentRequestLabel, setCurrentRequestLabel] = useState<string>('Idle');
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [cols, reqs] = await Promise.all([
      api.listCollections(activeWorkspaceId),
      api.listRequests(activeWorkspaceId),
    ]);
    setCollections(cols);
    setRequests(reqs);
    const liveReqs = reqs.filter((r) => r.is_demo === 0);
    if (liveReqs.length > 0 && selectedRequestIds.size === 0) {
      setSelectedRequestIds(new Set(liveReqs.map((r) => r.id)));
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Listen to WebSocket updates for active replay run
  useEffect(() => {
    if (!lastWsEvent || !activeRun) return;
    if (lastWsEvent.testRunId !== activeRun.id) return;

    if (lastWsEvent.type === 'request:completed' || lastWsEvent.type === 'request:failed') {
      const d = lastWsEvent.data as {
        executionId: string;
        requestName: string;
        method: string;
        url: string;
        statusCode: number | null;
        latencyMs: number;
        success: boolean;
        errorMessage: string | null;
        completed: number;
        total: number;
        metrics: {
          successCount: number;
          failureCount: number;
          avgMs: number;
          p95Ms: number;
        };
      };

      setCurrentRequestLabel(`${d.method} ${d.url}`);
      setTimeline((prev) => {
        if (prev.some((e) => e.executionId === d.executionId)) return prev;
        return [
          ...prev,
          {
            executionId: d.executionId,
            requestName: d.requestName,
            method: d.method,
            url: d.url,
            statusCode: d.statusCode,
            latencyMs: d.latencyMs,
            success: d.success,
            errorMessage: d.errorMessage,
            index: prev.length + 1,
          },
        ];
      });

      setActiveRun((prev) =>
        prev
          ? {
              ...prev,
              completed_requests: d.completed,
              total_requests: d.total,
              success_count: d.metrics?.successCount ?? prev.success_count,
              failure_count: d.metrics?.failureCount ?? prev.failure_count,
              avg_latency_ms: d.metrics?.avgMs ?? prev.avg_latency_ms,
              p95_latency_ms: d.metrics?.p95Ms ?? prev.p95_latency_ms,
            }
          : prev
      );
    } else if (lastWsEvent.type === 'test:status') {
      const status = lastWsEvent.data.status as TestRun['status'];
      setActiveRun((prev) => (prev ? { ...prev, status } : prev));
    } else if (lastWsEvent.type === 'test:completed') {
      const run = lastWsEvent.data.run as TestRun | undefined;
      if (run) setActiveRun(run);
      setCurrentRequestLabel('Completed');
    }
  }, [lastWsEvent, activeRun]);

  const filteredRequests = requests.filter((r) =>
    selectedCollectionId ? r.collection_id === selectedCollectionId : true
  );

  const toggleRequest = (id: string) => {
    setSelectedRequestIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectCollectionAll = (colId: string) => {
    const ids = requests.filter((r) => (!colId || r.collection_id === colId)).map((r) => r.id);
    setSelectedRequestIds(new Set(ids));
  };

  const handleStart = async () => {
    setError(null);
    if (selectedRequestIds.size === 0) {
      setError('Select at least one request to replay.');
      return;
    }
    setTimeline([]);
    setCurrentRequestLabel('Starting...');
    try {
      const run = await api.startReplay({
        workspaceId: activeWorkspaceId,
        name: runName,
        requestIds: Array.from(selectedRequestIds),
        order,
        delayMs,
        maxRequests,
        concurrency,
        explicitAuthHeaders,
      });
      setActiveRun(run);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start replay');
    }
  };

  const handlePauseResume = async () => {
    if (!activeRun) return;
    if (activeRun.status === 'paused') {
      await api.resumeReplay(activeRun.id);
      setActiveRun({ ...activeRun, status: 'running' });
    } else if (activeRun.status === 'running') {
      await api.pauseReplay(activeRun.id);
      setActiveRun({ ...activeRun, status: 'paused' });
    }
  };

  const handleStop = async () => {
    if (!activeRun) return;
    await api.stopReplay(activeRun.id);
    setActiveRun({ ...activeRun, status: 'stopped' });
    addNotification({ title: 'Replay Stopped', message: `Stopped "${activeRun.name}".`, level: 'warning' });
  };

  const isRunningOrPaused = activeRun?.status === 'running' || activeRun?.status === 'paused';
  const pendingCount = activeRun ? Math.max(0, activeRun.total_requests - activeRun.completed_requests) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EDF3]">Traffic Replay Engine</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Replay imported or saved HTTP collections with controlled pacing, live WebSocket telemetry, and instant cancellation.
          </p>
        </div>
        {activeRun && (
          <div className="flex items-center gap-2">
            <StatusText status={activeRun.status} />
            {isRunningOrPaused && (
              <>
                <button
                  type="button"
                  onClick={() => void handlePauseResume()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#141922] border border-[#252E3B] rounded-md text-[#E6EDF3] hover:bg-[#1B222D]"
                >
                  {activeRun.status === 'paused' ? (
                    <>
                      <Play className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Resume</span>
                    </>
                  ) : (
                    <>
                      <Pause className="w-3.5 h-3.5 text-amber-400" />
                      <span>Pause</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleStop()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-rose-500/15 border border-rose-500/40 rounded-md text-rose-300 hover:bg-rose-500/25"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-md flex items-center gap-2 text-xs text-rose-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Request Selection & Replay Configuration */}
        <div className="xl:col-span-5 space-y-4">
          {/* Collection & Requests Selector */}
          <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
            <div className="p-3.5 border-b border-[#1F2631] flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#E6EDF3]">
                1. Select Requests ({selectedRequestIds.size} selected)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => selectCollectionAll(selectedCollectionId)}
                  className="text-xs text-cyan-400 hover:text-cyan-300"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRequestIds(new Set())}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="p-3 border-b border-[#1F2631]">
              <select
                value={selectedCollectionId}
                onChange={(e) => setSelectedCollectionId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
              >
                <option value="">All Collections</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.is_demo === 1 ? '(Simulated)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-[#1A2029]">
              {filteredRequests.map((req) => (
                <label
                  key={req.id}
                  className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-[#141922] cursor-pointer text-xs"
                >
                  <input
                    type="checkbox"
                    checked={selectedRequestIds.has(req.id)}
                    onChange={() => toggleRequest(req.id)}
                    className="accent-emerald-400"
                  />
                  <MethodBadge method={req.method} />
                  <span className="text-[#E6EDF3] truncate flex-1">{req.name}</span>
                  <span className="font-mono text-[11px] text-slate-500 truncate max-w-[140px]">{req.url}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Replay Parameters */}
          <div className="bg-[#101318] border border-[#1F2631] rounded-lg p-4 space-y-3.5">
            <div className="text-xs font-semibold text-[#E6EDF3]">2. Replay Controls &amp; Rate Limits</div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Replay Run Name</label>
              <input
                type="text"
                value={runName}
                onChange={(e) => setRunName(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Execution Order</label>
                <select
                  value={order}
                  onChange={(e) => setOrder(e.target.value as 'sequential' | 'reverse' | 'interleaved')}
                  className="w-full px-2.5 py-1.5 text-xs bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
                >
                  <option value="sequential">Sequential</option>
                  <option value="reverse">Reverse Order</option>
                  <option value="interleaved">Interleaved</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Delay Between Requests (ms)</label>
                <input
                  type="number"
                  min={0}
                  max={limits?.MAX_REPLAY_DELAY_MS ?? 10000}
                  value={delayMs}
                  onChange={(e) => setDelayMs(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Max Requests (cap {limits?.MAX_REPLAY_REQUESTS ?? 500})
                </label>
                <input
                  type="number"
                  min={1}
                  max={limits?.MAX_REPLAY_REQUESTS ?? 500}
                  value={maxRequests}
                  onChange={(e) => setMaxRequests(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Concurrency (cap {limits?.MAX_REPLAY_CONCURRENCY ?? 5})
                </label>
                <input
                  type="number"
                  min={1}
                  max={limits?.MAX_REPLAY_CONCURRENCY ?? 5}
                  value={concurrency}
                  onChange={(e) => setConcurrency(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
                />
              </div>
            </div>

            {/* Explicit Auth Override */}
            <div className="pt-2 border-t border-[#1F2631] space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Explicit Auth Headers (Optional)</span>
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setExplicitAuthHeaders((prev) => [
                      ...prev,
                      { key: 'Authorization', value: '', enabled: true },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Credential</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Captured auth headers are never auto-replayed. Configure explicit credentials here only for authorized test targets.
              </p>
              {explicitAuthHeaders.map((h, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={h.key}
                    onChange={(e) =>
                      setExplicitAuthHeaders((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, key: e.target.value } : row))
                      )
                    }
                    placeholder="Header"
                    className="w-1/3 px-2 py-1 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
                  />
                  <input
                    type="password"
                    value={h.value}
                    onChange={(e) =>
                      setExplicitAuthHeaders((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, value: e.target.value } : row))
                      )
                    }
                    placeholder="Bearer ..."
                    className="flex-1 px-2 py-1 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
                  />
                  <button
                    type="button"
                    onClick={() => setExplicitAuthHeaders((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1 text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void handleStart()}
              disabled={isRunningOrPaused || selectedRequestIds.size === 0}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#06120C] bg-emerald-400 rounded-md hover:bg-emerald-300 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isRunningOrPaused ? 'Replay In Progress...' : 'Start Controlled Replay'}</span>
            </button>
          </div>
        </div>

        {/* Right: Live Execution Telemetry & Timeline */}
        <div className="xl:col-span-7 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-3.5 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="text-[11px] text-slate-400">Completed</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#E6EDF3]">
                {activeRun?.completed_requests ?? 0}
              </div>
            </div>
            <div className="p-3.5 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="text-[11px] text-slate-400">Pending</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-300">
                {pendingCount}
              </div>
            </div>
            <div className="p-3.5 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="text-[11px] text-slate-400">Successful</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-emerald-400">
                {activeRun?.success_count ?? 0}
              </div>
            </div>
            <div className="p-3.5 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="text-[11px] text-slate-400">Failed</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-rose-400">
                {activeRun?.failure_count ?? 0}
              </div>
            </div>
            <div className="p-3.5 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="text-[11px] text-slate-400">Avg Latency</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-cyan-400">
                {formatLatency(activeRun?.avg_latency_ms ?? 0)}
              </div>
            </div>
          </div>

          <div className="p-3.5 bg-[#101318] border border-[#1F2631] rounded-lg flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-400 shrink-0">Current Request:</span>
            <span className="font-mono text-[#E6EDF3] truncate">{currentRequestLabel}</span>
          </div>

          {/* Live Latency Chart */}
          <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-medium text-[#E6EDF3]">Live Response Latency</h2>
              <span className="text-xs font-mono text-slate-500">Per-Request Latency (ms)</span>
            </div>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timeline}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1D2430" />
                  <XAxis dataKey="index" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0D1015',
                      borderColor: '#252E3B',
                      fontSize: '12px',
                      color: '#E6EDF3',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="latencyMs"
                    name="Latency (ms)"
                    stroke="#06B6D4"
                    fill="#06B6D4"
                    fillOpacity={0.16}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Execution Timeline Table */}
          <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1F2631] flex items-center justify-between">
              <h2 className="text-sm font-medium text-[#E6EDF3]">Execution Timeline</h2>
              <span className="text-xs font-mono text-slate-500">{timeline.length} events</span>
            </div>
            {timeline.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Start a replay to stream request-by-request execution results over WebSocket.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#1F2631] bg-[#0D1015] text-slate-400 text-left">
                      <th className="py-2 px-3 font-medium">#</th>
                      <th className="py-2 px-3 font-medium">Request</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                      <th className="py-2 px-3 font-medium text-right">Latency</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2029]">
                    {[...timeline].reverse().map((item) => (
                      <tr key={item.executionId}>
                        <td className="py-2 px-3 font-mono tabular-nums text-slate-500">{item.index}</td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-2">
                            <MethodBadge method={item.method} />
                            <span className="text-[#E6EDF3] truncate max-w-[240px]">{item.requestName}</span>
                          </div>
                          {item.errorMessage && (
                            <div className="text-[11px] font-mono text-rose-400 truncate max-w-[320px]">
                              {item.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className={`py-2 px-3 font-mono tabular-nums ${getStatusColorClass(item.statusCode)}`}>
                          {item.statusCode ?? 'ERR'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-300">
                          {formatLatency(item.latencyMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
