import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, ArrowUpRight, Database, Play, Send, Upload } from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { OverviewAnalytics } from '../types';
import { formatLatency, formatTimestamp, getStatusColorClass } from '../utils/format';
import { MethodBadge } from '../components/MethodBadge';
import { StatusText } from '../components/StatusText';

export function OverviewPage() {
  const { activeWorkspaceId, includeDemoData, setIncludeDemoData, enableDemoMode, lastWsEvent } =
    useAppContext();
  const navigate = useNavigate();
  const [data, setData] = useState<OverviewAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      setError(null);
      const res = await api.getOverviewAnalytics(activeWorkspaceId, includeDemoData);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load overview metrics');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId, includeDemoData]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (lastWsEvent && (lastWsEvent.type === 'test:completed' || lastWsEvent.type === 'request:completed')) {
      void loadOverview();
    }
  }, [lastWsEvent, loadOverview]);

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-8 w-56 bg-[#141820] rounded animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div key={idx} className="h-24 bg-[#101318] border border-[#1F2631] rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-72 bg-[#101318] border border-[#1F2631] rounded-lg animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 bg-[#101318] border border-rose-500/40 rounded-lg text-sm text-rose-300">
        {error ?? 'Overview data unavailable.'}
      </div>
    );
  }

  const s = data.summary;
  const isEmpty = s.totalRequests === 0 && s.totalTestRuns === 0;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EDF3] text-balance">Platform Overview</h1>
          <p className="text-xs text-slate-400 mt-1">
            Aggregated execution telemetry, response latency percentiles, and recent test runs from SQLite.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {s.hasDemoData && (
            <button
              type="button"
              onClick={() => setIncludeDemoData(!includeDemoData)}
              className="px-3 py-1.5 text-xs font-medium border border-amber-500/40 bg-amber-500/10 text-amber-300 rounded-md hover:bg-amber-500/20 transition-colors whitespace-nowrap"
            >
              {includeDemoData ? 'Simulated Data Included · Hide' : 'Simulated Data Hidden · Show'}
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate('/explorer')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#06120C] bg-emerald-400 rounded-md hover:bg-emerald-300 transition-colors whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            <span>New Request</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/replay')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#E6EDF3] bg-[#141922] border border-[#252E3B] rounded-md hover:bg-[#1B222D] transition-colors whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 text-cyan-400" />
            <span>Start Replay</span>
          </button>
        </div>
      </div>

      {/* 7 Real Database-Backed Metric Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3">
        <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
          <div className="text-xs text-slate-400">Total Requests</div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#E6EDF3]">
            {s.totalRequests.toLocaleString()}
          </div>
        </div>
        <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
          <div className="text-xs text-slate-400">Successful</div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-emerald-400">
            {s.successfulRequests.toLocaleString()}
          </div>
        </div>
        <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
          <div className="text-xs text-slate-400">Failed</div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-rose-400">
            {s.failedRequests.toLocaleString()}
          </div>
        </div>
        <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
          <div className="text-xs text-slate-400">Avg Latency</div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#E6EDF3]">
            {formatLatency(s.avgLatencyMs)}
          </div>
        </div>
        <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
          <div className="text-xs text-slate-400">P95 Latency</div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-cyan-400">
            {formatLatency(s.p95LatencyMs)}
          </div>
        </div>
        <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
          <div className="text-xs text-slate-400">Error Rate</div>
          <div
            className={`mt-1.5 text-xl font-semibold font-mono tabular-nums ${
              s.errorRate > 5 ? 'text-rose-400' : 'text-[#E6EDF3]'
            }`}
          >
            {s.errorRate.toFixed(1)}%
          </div>
        </div>
        <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
          <div className="text-xs text-slate-400">Test Runs</div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-[#E6EDF3]">
            {s.totalTestRuns.toLocaleString()}
          </div>
        </div>
      </div>

      {isEmpty ? (
        <div className="p-8 bg-[#101318] border border-[#1F2631] rounded-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#E6EDF3]">
              <Database className="w-4 h-4 text-emerald-400" />
              <span>No execution records in this view yet</span>
            </div>
            <p className="mt-1.5 text-xs text-slate-400 max-w-xl leading-relaxed">
              Send a live request in Request Explorer, import a HAR/JSON/CSV collection, or load the clearly labeled Simulated Demo dataset to explore charts and analytics.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/explorer?import=1')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#151A22] border border-[#26303E] rounded-md text-[#E6EDF3] hover:bg-[#1B222D]"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Traffic</span>
            </button>
            <button
              type="button"
              onClick={() => void enableDemoMode().then(loadOverview)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#06120C] bg-emerald-400 rounded-md hover:bg-emerald-300"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Load Demo Dataset</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Charts Row: Throughput, Latency, Status Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-medium text-[#E6EDF3]">Request Throughput &amp; Errors</h2>
                <span className="text-xs font-mono text-slate-500">Requests / Bucket</span>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.timeSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1D2430" />
                    <XAxis dataKey="time" stroke="#64748B" fontSize={11} />
                    <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0D1015',
                        borderColor: '#252E3B',
                        fontSize: '12px',
                        color: '#E6EDF3',
                      }}
                    />
                    <Bar dataKey="requests" name="Requests" fill="#10B981" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="errors" name="Errors" fill="#EF4444" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-medium text-[#E6EDF3]">Response Time Trend</h2>
                <span className="text-xs font-mono text-slate-500">Avg vs P95 (ms)</span>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.timeSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1D2430" />
                    <XAxis dataKey="time" stroke="#64748B" fontSize={11} />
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
                      dataKey="p95LatencyMs"
                      name="P95 ms"
                      stroke="#06B6D4"
                      fill="#06B6D4"
                      fillOpacity={0.14}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="avgLatencyMs"
                      name="Avg ms"
                      stroke="#10B981"
                      fill="#10B981"
                      fillOpacity={0.16}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-medium text-[#E6EDF3]">HTTP Status Distribution</h2>
                <span className="text-xs font-mono text-slate-500">Response Codes</span>
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.statusDistribution}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1D2430" />
                    <XAxis dataKey="bucket" stroke="#64748B" fontSize={11} />
                    <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0D1015',
                        borderColor: '#252E3B',
                        fontSize: '12px',
                        color: '#E6EDF3',
                      }}
                    />
                    <Bar dataKey="count" name="Responses" fill="#06B6D4" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Bottom Data Grids */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {/* Recent Test Runs */}
            <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[#1F2631] flex items-center justify-between">
                <h2 className="text-sm font-medium text-[#E6EDF3]">Recent Test Runs</h2>
                <button
                  type="button"
                  onClick={() => navigate('/history')}
                  className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
                >
                  <span>View all</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#1F2631] text-slate-400 text-left">
                      <th className="py-2.5 px-4 font-medium">Run</th>
                      <th className="py-2.5 px-3 font-medium">Type</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium text-right">Pass / Total</th>
                      <th className="py-2.5 px-4 font-medium text-right">P95</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2029]">
                    {data.recentTestRuns.map((run) => (
                      <tr
                        key={run.id}
                        onClick={() => navigate(`/history?runId=${encodeURIComponent(run.id)}`)}
                        className="hover:bg-[#141922] cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-[#E6EDF3] truncate max-w-[220px]">{run.name}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {formatTimestamp(run.started_at)}
                            {run.is_demo === 1 ? ' · Simulated' : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono uppercase text-slate-400">{run.run_type}</td>
                        <td className="py-2.5 px-3">
                          <StatusText status={run.status} />
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                          {run.success_count} / {run.completed_requests}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-cyan-400">
                          {formatLatency(run.p95_latency_ms)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Slowest Endpoints */}
            <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[#1F2631] flex items-center justify-between">
                <h2 className="text-sm font-medium text-[#E6EDF3]">Slowest Endpoints (by P95)</h2>
                <button
                  type="button"
                  onClick={() => navigate('/analytics')}
                  className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
                >
                  <span>Endpoint analytics</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#1F2631] text-slate-400 text-left">
                      <th className="py-2.5 px-4 font-medium">Endpoint</th>
                      <th className="py-2.5 px-3 font-medium text-right">Calls</th>
                      <th className="py-2.5 px-3 font-medium text-right">Avg</th>
                      <th className="py-2.5 px-4 font-medium text-right">P95</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2029]">
                    {data.slowestEndpoints.map((ep) => (
                      <tr key={ep.key} className="hover:bg-[#141922] transition-colors">
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-2 min-w-0">
                            <MethodBadge method={ep.method} />
                            <span className="font-mono text-[#E6EDF3] truncate max-w-[260px]">{ep.url}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                          {ep.totalRequests}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                          {formatLatency(ep.avgLatencyMs)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-400">
                          {formatLatency(ep.p95LatencyMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Recent Errors */}
          <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1F2631] flex items-center justify-between">
              <h2 className="text-sm font-medium text-[#E6EDF3]">Recent Errors &amp; Failures</h2>
              <span className="text-xs font-mono text-slate-500">Latest {data.recentErrors.length} errors</span>
            </div>
            {data.recentErrors.length === 0 ? (
              <div className="p-6 text-xs text-slate-500">No failed requests recorded.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#1F2631] text-slate-400 text-left">
                      <th className="py-2.5 px-4 font-medium">Endpoint</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">Reason</th>
                      <th className="py-2.5 px-4 font-medium text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2029]">
                    {data.recentErrors.map((errItem) => (
                      <tr key={errItem.id} className="hover:bg-[#141922]">
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-2">
                            <MethodBadge method={errItem.method} />
                            <span className="font-mono text-slate-300 truncate max-w-[320px]">{errItem.url}</span>
                          </div>
                        </td>
                        <td className={`py-2.5 px-3 font-mono tabular-nums ${getStatusColorClass(errItem.statusCode)}`}>
                          {errItem.statusCode ?? 'ERR'}
                        </td>
                        <td className="py-2.5 px-3 text-rose-300 truncate max-w-[340px]">
                          {errItem.errorMessage}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-slate-500">
                          {formatTimestamp(errItem.executedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
