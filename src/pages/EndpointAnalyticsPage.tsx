import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowDownUp } from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { EndpointAnalyticsItem } from '../types';
import { MethodBadge } from '../components/MethodBadge';
import { formatLatency, formatTimestamp } from '../utils/format';

type SortField = 'totalRequests' | 'avgLatencyMs' | 'p95LatencyMs' | 'p99LatencyMs' | 'errorRate';

export function EndpointAnalyticsPage() {
  const { activeWorkspaceId, includeDemoData } = useAppContext();
  const [items, setItems] = useState<EndpointAnalyticsItem[]>([]);
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<SortField>('p95LatencyMs');
  const [sortDesc, setSortDesc] = useState(true);
  const [selectedEndpoint, setSelectedEndpoint] = useState<EndpointAnalyticsItem | null>(null);

  const loadAnalytics = useCallback(async () => {
    const res = await api.getEndpointAnalytics(activeWorkspaceId, includeDemoData);
    setItems(res);
    if (res.length > 0 && !selectedEndpoint) {
      setSelectedEndpoint(res[0]);
    }
  }, [activeWorkspaceId, includeDemoData]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const filtered = items
    .filter((ep) => {
      if (methodFilter !== 'ALL' && ep.method !== methodFilter) return false;
      const q = search.trim().toLowerCase();
      return !q || ep.url.toLowerCase().includes(q) || ep.method.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      const diff = a[sortBy] - b[sortBy];
      return sortDesc ? -diff : diff;
    });

  const toggleSort = (field: SortField) => {
    if (sortBy === field) setSortDesc((d) => !d);
    else {
      setSortBy(field);
      setSortDesc(true);
    }
  };

  const mostFrequent = [...items].sort((a, b) => b.totalRequests - a.totalRequests)[0];
  const slowest = [...items].sort((a, b) => b.p95LatencyMs - a.p95LatencyMs)[0];
  const highestFail = [...items].sort((a, b) => b.errorRate - a.errorRate)[0];

  const statusChartData = selectedEndpoint
    ? Object.entries(selectedEndpoint.statusCounts).map(([code, count]) => ({ code, count }))
    : [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-[#E6EDF3]">Endpoint Analytics</h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Per-endpoint latency quantiles, failure rates, status distributions, and performance trends calculated from stored test executions.
        </p>
      </div>

      {/* Top Insights */}
      {items.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
            <div className="text-xs text-slate-400">Most Frequently Tested</div>
            <div className="mt-1.5 flex items-center gap-2 min-w-0">
              {mostFrequent && <MethodBadge method={mostFrequent.method} />}
              <span className="text-xs font-mono text-[#E6EDF3] truncate">{mostFrequent?.url}</span>
            </div>
            <div className="mt-1 text-sm font-mono tabular-nums text-emerald-400">
              {mostFrequent?.totalRequests ?? 0} executions
            </div>
          </div>

          <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
            <div className="text-xs text-slate-400">Slowest Endpoint (P95)</div>
            <div className="mt-1.5 flex items-center gap-2 min-w-0">
              {slowest && <MethodBadge method={slowest.method} />}
              <span className="text-xs font-mono text-[#E6EDF3] truncate">{slowest?.url}</span>
            </div>
            <div className="mt-1 text-sm font-mono tabular-nums text-amber-400">
              {formatLatency(slowest?.p95LatencyMs ?? 0)} P95
            </div>
          </div>

          <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
            <div className="text-xs text-slate-400">Highest Failure Rate</div>
            <div className="mt-1.5 flex items-center gap-2 min-w-0">
              {highestFail && <MethodBadge method={highestFail.method} />}
              <span className="text-xs font-mono text-[#E6EDF3] truncate">{highestFail?.url}</span>
            </div>
            <div className="mt-1 text-sm font-mono tabular-nums text-rose-400">
              {(highestFail?.errorRate ?? 0).toFixed(1)}% error rate
            </div>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter endpoints by URL..."
          className="sm:w-80 px-3 py-2 text-xs font-mono bg-[#101318] border border-[#222A35] rounded-md text-[#E6EDF3] placeholder-slate-500"
        />
        <div className="flex items-center gap-1 p-1 bg-[#101318] border border-[#1F2631] rounded-md text-xs">
          {['ALL', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMethodFilter(m)}
              className={`px-2.5 py-1 rounded font-mono ${
                methodFilter === m ? 'bg-[#18202B] text-emerald-400 font-semibold' : 'text-slate-400 hover:text-white'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* Sortable Endpoint Table */}
      <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No endpoint metrics match your filter. Execute requests or enable Demo Mode to populate analytics.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#1F2631] bg-[#0D1015] text-slate-400 text-left">
                  <th className="py-2.5 px-4 font-medium">Endpoint</th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button type="button" onClick={() => toggleSort('totalRequests')} className="inline-flex items-center gap-1 hover:text-white">
                      <span>Calls</span>
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button type="button" onClick={() => toggleSort('errorRate')} className="inline-flex items-center gap-1 hover:text-white">
                      <span>Error %</span>
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button type="button" onClick={() => toggleSort('avgLatencyMs')} className="inline-flex items-center gap-1 hover:text-white">
                      <span>Avg</span>
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button type="button" onClick={() => toggleSort('p95LatencyMs')} className="inline-flex items-center gap-1 hover:text-white">
                      <span>P95</span>
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button type="button" onClick={() => toggleSort('p99LatencyMs')} className="inline-flex items-center gap-1 hover:text-white">
                      <span>P99</span>
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right">Last Tested</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2029]">
                {filtered.map((ep) => (
                  <tr
                    key={ep.key}
                    onClick={() => setSelectedEndpoint(ep)}
                    className={`cursor-pointer transition-colors ${
                      selectedEndpoint?.key === ep.key ? 'bg-[#161C25]' : 'hover:bg-[#141922]'
                    }`}
                  >
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2">
                        <MethodBadge method={ep.method} />
                        <span className="font-mono text-[#E6EDF3] truncate max-w-[340px]">{ep.url}</span>
                        {ep.isDemo && <span className="text-[11px] text-amber-400">· Simulated</span>}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                      {ep.totalRequests}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                        ep.errorRate > 5 ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {ep.errorRate.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{formatLatency(ep.avgLatencyMs)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-cyan-400">
                      {formatLatency(ep.p95LatencyMs)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-400">
                      {formatLatency(ep.p99LatencyMs)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-500">
                      {formatTimestamp(ep.lastTestedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Selected Endpoint Drilldown */}
      {selectedEndpoint && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-medium text-[#E6EDF3] truncate">
                Latency Trend: {selectedEndpoint.method} {selectedEndpoint.url}
              </h2>
            </div>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={selectedEndpoint.trend}>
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
                  <Line type="monotone" dataKey="latencyMs" name="Latency (ms)" stroke="#10B981" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-medium text-[#E6EDF3]">HTTP Status Distribution</h2>
              <span className="text-xs font-mono text-slate-500">
                Min {formatLatency(selectedEndpoint.minLatencyMs)} · Max {formatLatency(selectedEndpoint.maxLatencyMs)}
              </span>
            </div>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={statusChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1D2430" />
                  <XAxis dataKey="code" stroke="#64748B" fontSize={11} />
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
      )}
    </div>
  );
}
