import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDownUp, Eye, FileText, GitCompare, Trash2, X } from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { ExecutionRecord, TestRun } from '../types';
import { StatusText } from '../components/StatusText';
import { MethodBadge } from '../components/MethodBadge';
import { formatLatency, formatTimestamp, getStatusColorClass } from '../utils/format';

export function TestHistoryPage() {
  const { activeWorkspaceId, includeDemoData, addNotification } = useAppContext();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [runs, setRuns] = useState<TestRun[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'single' | 'replay' | 'load'>('all');
  const [sortBy, setSortBy] = useState<'started_at' | 'p95_latency_ms' | 'completed_requests'>('started_at');
  const [sortDesc, setSortDesc] = useState(true);

  // Run comparison checkboxes
  const [compareIds, setCompareIds] = useState<string[]>([]);

  // Detail drawer
  const [detailRun, setDetailRun] = useState<TestRun | null>(null);
  const [detailExecs, setDetailExecs] = useState<ExecutionRecord[]>([]);

  const loadRuns = useCallback(async () => {
    const list = await api.listTestRuns(activeWorkspaceId, includeDemoData);
    setRuns(list);
    const paramRunId = searchParams.get('runId');
    if (paramRunId) {
      void openDetail(paramRunId);
    }
  }, [activeWorkspaceId, includeDemoData, searchParams]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const openDetail = async (runId: string) => {
    const res = await api.getTestRunDetail(runId);
    setDetailRun(res.run);
    setDetailExecs(res.executions);
  };

  const handleDelete = async (runId: string) => {
    await api.deleteTestRun(runId);
    setRuns((prev) => prev.filter((r) => r.id !== runId));
    if (detailRun?.id === runId) {
      setDetailRun(null);
      setDetailExecs([]);
    }
    addNotification({ title: 'Run Deleted', message: 'Removed test run from SQLite history.', level: 'info' });
  };

  const toggleCompare = (runId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(runId)) return prev.filter((x) => x !== runId);
      if (prev.length >= 2) return [prev[1], runId];
      return [...prev, runId];
    });
  };

  const handleCompareRuns = async () => {
    if (compareIds.length !== 2) return;
    const [d1, d2] = await Promise.all([
      api.getTestRunDetail(compareIds[0]),
      api.getTestRunDetail(compareIds[1]),
    ]);
    if (d1.executions[0] && d2.executions[0]) {
      navigate(
        `/diff?left=${encodeURIComponent(d1.executions[0].id)}&right=${encodeURIComponent(d2.executions[0].id)}`
      );
    } else {
      addNotification({
        title: 'Cannot Compare Runs',
        message: 'Both selected runs must have at least one stored execution record.',
        level: 'warning',
      });
    }
  };

  const filtered = runs
    .filter((r) => {
      if (typeFilter !== 'all' && r.run_type !== typeFilter) return false;
      const q = search.trim().toLowerCase();
      return !q || r.name.toLowerCase().includes(q) || r.target_endpoint.toLowerCase().includes(q) || r.id.includes(q);
    })
    .sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'started_at') cmp = a.started_at.localeCompare(b.started_at);
      else cmp = a[sortBy] - b[sortBy];
      return sortDesc ? -cmp : cmp;
    });

  const comparedRuns = compareIds.map((id) => runs.find((r) => r.id === id)).filter(Boolean) as TestRun[];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EDF3]">Test History</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Inspect persisted test runs, compare baseline vs replay metrics, and launch detailed reports.
          </p>
        </div>

        {compareIds.length === 2 && (
          <button
            type="button"
            onClick={() => void handleCompareRuns()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#06120C] bg-emerald-400 rounded-md hover:bg-emerald-300"
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Diff Selected Runs</span>
          </button>
        )}
      </div>

      {/* Inline Run-to-Run Metric Comparison */}
      {comparedRuns.length === 2 && (
        <div className="p-4 bg-[#0D1015] border border-cyan-500/30 rounded-lg grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-slate-400">Comparing Runs</div>
            <div className="mt-1 font-medium text-[#E6EDF3] truncate">{comparedRuns[0].name}</div>
            <div className="text-cyan-400 truncate">vs {comparedRuns[1].name}</div>
          </div>
          <div>
            <div className="text-slate-400">Avg Latency</div>
            <div className="mt-1 font-mono tabular-nums text-[#E6EDF3]">
              {formatLatency(comparedRuns[0].avg_latency_ms)} → {formatLatency(comparedRuns[1].avg_latency_ms)}
            </div>
          </div>
          <div>
            <div className="text-slate-400">P95 Latency</div>
            <div className="mt-1 font-mono tabular-nums text-cyan-400">
              {formatLatency(comparedRuns[0].p95_latency_ms)} → {formatLatency(comparedRuns[1].p95_latency_ms)}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Success Rate</div>
            <div className="mt-1 font-mono tabular-nums text-emerald-400">
              {comparedRuns[0].success_count}/{comparedRuns[0].completed_requests} → {comparedRuns[1].success_count}/
              {comparedRuns[1].completed_requests}
            </div>
          </div>
        </div>
      )}

      {/* Search & Filter Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search test name, endpoint, or run ID..."
          className="sm:w-80 px-3 py-2 text-xs bg-[#101318] border border-[#222A35] rounded-md text-[#E6EDF3] placeholder-slate-500"
        />
        <div className="flex items-center gap-1 p-1 bg-[#101318] border border-[#1F2631] rounded-md text-xs">
          {(['all', 'single', 'replay', 'load'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1 rounded capitalize ${
                typeFilter === t ? 'bg-[#18202B] text-emerald-400 font-medium' : 'text-slate-400 hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Runs Table */}
      <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No test runs found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#1F2631] bg-[#0D1015] text-slate-400 text-left">
                  <th className="py-2.5 px-3 font-medium w-8">Cmp</th>
                  <th className="py-2.5 px-3 font-medium">Test Name</th>
                  <th className="py-2.5 px-3 font-medium">Type</th>
                  <th className="py-2.5 px-3 font-medium">Status</th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setSortBy('completed_requests');
                        setSortDesc((d) => !d);
                      }}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      <span>Pass / Total</span>
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setSortBy('p95_latency_ms');
                        setSortDesc((d) => !d);
                      }}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      <span>P95</span>
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setSortBy('started_at');
                        setSortDesc((d) => !d);
                      }}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      <span>Started</span>
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2029]">
                {filtered.map((run) => (
                  <tr key={run.id} className="hover:bg-[#141922] transition-colors">
                    <td className="py-2.5 px-3">
                      <input
                        type="checkbox"
                        checked={compareIds.includes(run.id)}
                        onChange={() => toggleCompare(run.id)}
                        className="accent-cyan-400"
                        title="Select up to 2 runs to compare"
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-[#E6EDF3]">
                        {run.name}
                        {run.is_demo === 1 && <span className="ml-2 text-[11px] text-amber-400">· Simulated</span>}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate max-w-[260px]">
                        {run.target_endpoint}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono uppercase text-slate-400">{run.run_type}</td>
                    <td className="py-2.5 px-3">
                      <StatusText status={run.status} />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-300">
                      {run.success_count} / {run.completed_requests}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-cyan-400">
                      {formatLatency(run.p95_latency_ms)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-500">
                      {formatTimestamp(run.started_at)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void openDetail(run.id)}
                          title="Inspect run details"
                          className="p-1 text-slate-400 hover:text-emerald-400"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/reports?runId=${encodeURIComponent(run.id)}`)}
                          title="Open report"
                          className="p-1 text-slate-400 hover:text-cyan-400"
                        >
                          <FileText className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(run.id)}
                          title="Delete run"
                          className="p-1 text-slate-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Run Detail Panel */}
      {detailRun && (
        <div className="bg-[#101318] border border-[#243040] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#1F2631] flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-[#E6EDF3]">{detailRun.name}</div>
              <div className="text-xs font-mono text-slate-500">
                ID: {detailRun.id} · Avg {formatLatency(detailRun.avg_latency_ms)} · P95 {formatLatency(detailRun.p95_latency_ms)} · P99 {formatLatency(detailRun.p99_latency_ms)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDetailRun(null)}
              className="p-1 text-slate-400 hover:text-white"
              aria-label="Close run details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#1F2631] bg-[#0D1015] text-slate-400 text-left">
                  <th className="py-2 px-4 font-medium">Request</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-3 font-medium text-right">Latency</th>
                  <th className="py-2 px-4 font-medium">Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2029]">
                {detailExecs.map((ex) => (
                  <tr key={ex.id}>
                    <td className="py-2 px-4">
                      <div className="flex items-center gap-2">
                        <MethodBadge method={ex.method} />
                        <span className="font-mono text-[#E6EDF3] truncate max-w-[340px]">{ex.url}</span>
                      </div>
                    </td>
                    <td className={`py-2 px-3 font-mono tabular-nums ${getStatusColorClass(ex.status_code)}`}>
                      {ex.status_code ?? 'ERR'}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {formatLatency(ex.latency_ms)}
                    </td>
                    <td className="py-2 px-4 text-rose-300 truncate max-w-[260px]">
                      {ex.error_message ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
