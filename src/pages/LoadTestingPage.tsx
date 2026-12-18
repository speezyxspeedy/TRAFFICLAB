import { useCallback, useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Gauge, Pause, Play, ShieldCheck, Square } from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { HttpMethod, KeyValueItem, LatencyMetrics, TestRun } from '../types';
import { StatusText } from '../components/StatusText';
import { formatBytes, formatLatency, formatTimestamp } from '../utils/format';

interface LiveSamplePoint {
  step: number;
  rps: number;
  p50: number;
  p95: number;
  avg: number;
}

export function LoadTestingPage() {
  const { activeWorkspaceId, includeDemoData, limits, lastWsEvent, addNotification } = useAppContext();

  // Config state
  const [name, setName] = useState('Controlled Endpoint Benchmark');
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [url, setUrl] = useState('https://httpbin.org/get');
  const [headersText, setHeadersText] = useState('{\n  "Accept": "application/json"\n}');
  const [body, setBody] = useState('');
  const [totalRequests, setTotalRequests] = useState(30);
  const [concurrency, setConcurrency] = useState(5);
  const [timeoutMs, setTimeoutMs] = useState(8000);
  const [durationSec, setDurationSec] = useState(20);
  const [rampUpSec, setRampUpSec] = useState(3);

  // Live run state
  const [activeRun, setActiveRun] = useState<TestRun | null>(null);
  const [liveMetrics, setLiveMetrics] = useState<LatencyMetrics | null>(null);
  const [chartPoints, setChartPoints] = useState<LiveSamplePoint[]>([]);
  const [history, setHistory] = useState<TestRun[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    const runs = await api.listTestRuns(activeWorkspaceId, includeDemoData);
    setHistory(runs.filter((r) => r.run_type === 'load'));
  }, [activeWorkspaceId, includeDemoData]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (!lastWsEvent || !activeRun || lastWsEvent.testRunId !== activeRun.id) return;

    if (lastWsEvent.type === 'test:progress') {
      const m = lastWsEvent.data.metrics as LatencyMetrics | undefined;
      const completed = Number(lastWsEvent.data.completed ?? 0);
      if (m) {
        setLiveMetrics(m);
        setActiveRun((prev) =>
          prev
            ? {
                ...prev,
                completed_requests: completed,
                success_count: m.successCount,
                failure_count: m.failureCount,
                avg_latency_ms: m.avgMs,
                p50_latency_ms: m.p50Ms,
                p95_latency_ms: m.p95Ms,
                p99_latency_ms: m.p99Ms,
                rps: m.rps,
                throughput_bps: m.throughputBytesPerSec,
              }
            : prev
        );
        setChartPoints((prev) => [
          ...prev.slice(-39),
          {
            step: prev.length + 1,
            rps: m.rps,
            p50: m.p50Ms,
            p95: m.p95Ms,
            avg: m.avgMs,
          },
        ]);
      }
    } else if (lastWsEvent.type === 'test:status') {
      const status = lastWsEvent.data.status as TestRun['status'];
      setActiveRun((prev) => (prev ? { ...prev, status } : prev));
    } else if (lastWsEvent.type === 'test:completed') {
      const run = lastWsEvent.data.run as TestRun | undefined;
      const m = lastWsEvent.data.metrics as LatencyMetrics | undefined;
      if (run) setActiveRun(run);
      if (m) setLiveMetrics(m);
      void loadHistory();
    }
  }, [lastWsEvent, activeRun, loadHistory]);

  const handleStart = async () => {
    setError(null);
    let parsedHeaders: KeyValueItem[] = [];
    if (headersText.trim()) {
      try {
        const obj = JSON.parse(headersText) as Record<string, string>;
        parsedHeaders = Object.entries(obj).map(([key, value]) => ({
          key,
          value: String(value),
          enabled: true,
        }));
      } catch {
        setError('Headers must be valid JSON key-value pairs.');
        return;
      }
    }

    setChartPoints([]);
    setLiveMetrics(null);
    try {
      const run = await api.startLoadTest({
        workspaceId: activeWorkspaceId,
        name,
        url,
        method,
        headers: parsedHeaders,
        body,
        totalRequests,
        concurrency,
        timeoutMs,
        durationSec,
        rampUpSec,
      });
      setActiveRun(run);
      void loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start load test');
    }
  };

  const handlePauseResume = async () => {
    if (!activeRun) return;
    if (activeRun.status === 'paused') {
      await api.resumeLoadTest(activeRun.id);
      setActiveRun({ ...activeRun, status: 'running' });
    } else if (activeRun.status === 'running') {
      await api.pauseLoadTest(activeRun.id);
      setActiveRun({ ...activeRun, status: 'paused' });
    }
  };

  const handleStop = async () => {
    if (!activeRun) return;
    await api.stopLoadTest(activeRun.id);
    setActiveRun({ ...activeRun, status: 'stopped' });
    addNotification({ title: 'Load Test Stopped', message: `Stopped "${activeRun.name}".`, level: 'warning' });
    void loadHistory();
  };

  const isRunningOrPaused = activeRun?.status === 'running' || activeRun?.status === 'paused';
  const progressPct =
    activeRun && activeRun.total_requests > 0
      ? Math.min(100, Math.round((activeRun.completed_requests / activeRun.total_requests) * 100))
      : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EDF3]">Controlled Load Testing</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Simulate bounded concurrent traffic against authorized public endpoints with live percentile telemetry.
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#141922] border border-[#252E3B] rounded-md text-[#E6EDF3]"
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-rose-500/15 border border-rose-500/40 rounded-md text-rose-300"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Explicit Pre-Execution Safety Limits Banner */}
      <div className="p-3.5 bg-[#0D1015] border border-[#1F2631] rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-emerald-400 font-medium">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Enforced Safety Limits (Authorized Endpoints Only)</span>
        </div>
        <div className="flex flex-wrap items-center gap-4 font-mono text-slate-400 tabular-nums">
          <span>Max Requests: {limits?.MAX_LOAD_TOTAL_REQUESTS ?? 1000}</span>
          <span>Max Concurrency: {limits?.MAX_LOAD_CONCURRENCY ?? 25}</span>
          <span>Max Rate: {limits?.MAX_LOAD_RPS ?? 50} req/s</span>
          <span>Max Duration: {limits?.MAX_LOAD_DURATION_SEC ?? 60}s</span>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-md flex items-center gap-2 text-xs text-rose-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Load Configuration */}
        <div className="xl:col-span-5 bg-[#101318] border border-[#1F2631] rounded-lg p-4 space-y-3.5">
          <div className="text-xs font-semibold text-[#E6EDF3]">Test Configuration</div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Test Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-1.5 text-xs bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
            />
          </div>

          <div className="flex gap-2">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as HttpMethod)}
              className="px-2.5 py-1.5 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
            >
              {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as HttpMethod[]).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://httpbin.org/get"
              className="flex-1 px-3 py-1.5 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Total Requests</label>
              <input
                type="number"
                min={1}
                max={limits?.MAX_LOAD_TOTAL_REQUESTS ?? 1000}
                value={totalRequests}
                onChange={(e) => setTotalRequests(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Concurrency</label>
              <input
                type="number"
                min={1}
                max={limits?.MAX_LOAD_CONCURRENCY ?? 25}
                value={concurrency}
                onChange={(e) => setConcurrency(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Timeout (ms)</label>
              <input
                type="number"
                min={500}
                max={30000}
                step={500}
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Max Duration (s)</label>
              <input
                type="number"
                min={1}
                max={limits?.MAX_LOAD_DURATION_SEC ?? 60}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Ramp-up (s)</label>
              <input
                type="number"
                min={0}
                max={limits?.MAX_LOAD_RAMP_UP_SEC ?? 30}
                value={rampUpSec}
                onChange={(e) => setRampUpSec(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Request Headers (JSON)</label>
            <textarea
              rows={3}
              value={headersText}
              onChange={(e) => setHeadersText(e.target.value)}
              className="w-full p-2.5 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
            />
          </div>

          {method !== 'GET' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Request Body</label>
              <textarea
                rows={3}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder='{"check": "load"}'
                className="w-full p-2.5 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleStart()}
            disabled={isRunningOrPaused}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#06120C] bg-emerald-400 rounded-md hover:bg-emerald-300 disabled:opacity-50"
          >
            <Gauge className="w-4 h-4" />
            <span>{isRunningOrPaused ? 'Load Test Running...' : 'Start Controlled Load Test'}</span>
          </button>
        </div>

        {/* Right: Live Metrics + Chart + Historical Comparisons */}
        <div className="xl:col-span-7 space-y-4">
          {/* Progress Bar */}
          <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium">
                Execution Progress: {activeRun?.completed_requests ?? 0} / {activeRun?.total_requests ?? totalRequests}
              </span>
              <span className="font-mono tabular-nums text-cyan-400">{progressPct}%</span>
            </div>
            <div className="h-2 bg-[#0B0E13] rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* 9 Live Telemetry Metrics */}
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
            <MetricBox label="Req / sec" value={`${(activeRun?.rps ?? 0).toFixed(1)}`} accent="text-cyan-400" />
            <MetricBox label="Success" value={`${activeRun?.success_count ?? 0}`} accent="text-emerald-400" />
            <MetricBox label="Failed" value={`${activeRun?.failure_count ?? 0}`} accent="text-rose-400" />
            <MetricBox
              label="Error %"
              value={`${(liveMetrics?.errorRate ?? (activeRun && activeRun.completed_requests ? (activeRun.failure_count / activeRun.completed_requests) * 100 : 0)).toFixed(1)}%`}
            />
            <MetricBox label="Throughput" value={`${formatBytes(activeRun?.throughput_bps ?? 0)}/s`} />
            <MetricBox label="Avg Latency" value={formatLatency(activeRun?.avg_latency_ms ?? 0)} />
            <MetricBox label="P50" value={formatLatency(activeRun?.p50_latency_ms ?? 0)} />
            <MetricBox label="P95" value={formatLatency(activeRun?.p95_latency_ms ?? 0)} accent="text-cyan-400" />
            <MetricBox label="P99" value={formatLatency(activeRun?.p99_latency_ms ?? 0)} accent="text-amber-400" />
          </div>

          {/* Live Percentiles Chart */}
          <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-medium text-[#E6EDF3]">Live Latency Percentiles</h2>
              <span className="text-xs font-mono text-slate-500">Avg · P50 · P95 (ms)</span>
            </div>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartPoints}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1D2430" />
                  <XAxis dataKey="step" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0D1015',
                      borderColor: '#252E3B',
                      fontSize: '12px',
                      color: '#E6EDF3',
                    }}
                  />
                  <Line type="monotone" dataKey="p95" name="P95 ms" stroke="#06B6D4" dot={false} strokeWidth={2} isAnimationActive={false} />
                  <Line type="monotone" dataKey="avg" name="Avg ms" stroke="#10B981" dot={false} strokeWidth={2} isAnimationActive={false} />
                  <Line type="monotone" dataKey="p50" name="P50 ms" stroke="#94A3B8" dot={false} strokeWidth={1.5} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Historical Comparisons */}
          <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1F2631] flex items-center justify-between">
              <h2 className="text-sm font-medium text-[#E6EDF3]">Historical Load Test Comparisons</h2>
              <span className="text-xs font-mono text-slate-500">{history.length} runs</span>
            </div>
            {history.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">No historical load test runs yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#1F2631] bg-[#0D1015] text-slate-400 text-left">
                      <th className="py-2 px-3 font-medium">Run</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                      <th className="py-2 px-3 font-medium text-right">RPS</th>
                      <th className="py-2 px-3 font-medium text-right">Avg</th>
                      <th className="py-2 px-3 font-medium text-right">P95</th>
                      <th className="py-2 px-3 font-medium text-right">P99</th>
                      <th className="py-2 px-3 font-medium text-right">When</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2029]">
                    {history.slice(0, 8).map((r) => (
                      <tr key={r.id} className="hover:bg-[#141922]">
                        <td className="py-2 px-3">
                          <div className="text-[#E6EDF3] font-medium truncate max-w-[180px]">{r.name}</div>
                          <div className="text-[11px] font-mono text-slate-500 truncate max-w-[180px]">
                            {r.target_endpoint}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <StatusText status={r.status} />
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-cyan-400">{r.rps.toFixed(1)}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{formatLatency(r.avg_latency_ms)}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{formatLatency(r.p95_latency_ms)}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-400">
                          {formatLatency(r.p99_latency_ms)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-slate-500">
                          {formatTimestamp(r.started_at)}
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

function MetricBox({ label, value, accent = 'text-[#E6EDF3]' }: { label: string; value: string; accent?: string }) {
  return (
    <div className="p-3 bg-[#101318] border border-[#1F2631] rounded-lg">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className={`mt-1 text-base font-semibold font-mono tabular-nums ${accent}`}>{value}</div>
    </div>
  );
}
