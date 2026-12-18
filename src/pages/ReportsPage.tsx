import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, FileText } from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { TestRun } from '../types';
import { formatLatency, formatTimestamp } from '../utils/format';

interface ReportPreview {
  generatedAt: string;
  testRun: {
    id: string;
    name: string;
    runType: string;
    targetEndpoint: string;
    status: string;
    isDemo: boolean;
    startedAt: string;
    endedAt: string | null;
    configuration: Record<string, unknown>;
  };
  summary: {
    totalRequests: number;
    completedRequests: number;
    successCount: number;
    failureCount: number;
    errorRatePercent: number;
    avgLatencyMs: number;
    minLatencyMs: number;
    maxLatencyMs: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
    p99LatencyMs: number;
    rps: number;
    throughputBytesPerSec: number;
  };
  endpointBreakdown: Array<{
    method: string;
    url: string;
    requests: number;
    successCount: number;
    failureCount: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
  }>;
  errorSummary: Array<{
    errorMessage: string;
    statusCode: number | null;
    count: number;
  }>;
  observations: string[];
}

export function ReportsPage() {
  const { activeWorkspaceId, includeDemoData } = useAppContext();
  const [searchParams] = useSearchParams();

  const [runs, setRuns] = useState<TestRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [report, setReport] = useState<ReportPreview | null>(null);
  const [loading, setLoading] = useState(false);

  const loadRuns = useCallback(async () => {
    const list = await api.listTestRuns(activeWorkspaceId, includeDemoData);
    setRuns(list);
    const paramRunId = searchParams.get('runId');
    if (paramRunId && list.some((r) => r.id === paramRunId)) {
      setSelectedRunId(paramRunId);
    } else if (list.length > 0 && !selectedRunId) {
      setSelectedRunId(list[0].id);
    }
  }, [activeWorkspaceId, includeDemoData, searchParams]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  useEffect(() => {
    if (!selectedRunId) {
      setReport(null);
      return;
    }
    setLoading(true);
    void api
      .getReportJson(selectedRunId)
      .then((res) => setReport(res as unknown as ReportPreview))
      .finally(() => setLoading(false));
  }, [selectedRunId]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EDF3]">Report Generator</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Generate and export structured performance reports in JSON, CSV, and PDF from actual stored execution data.
          </p>
        </div>

        {selectedRunId && (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={api.getReportDownloadUrl(selectedRunId, 'json')}
              download
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#141922] border border-[#252E3B] rounded-md text-[#E6EDF3] hover:bg-[#1B222D]"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>Export JSON</span>
            </a>
            <a
              href={api.getReportDownloadUrl(selectedRunId, 'csv')}
              download
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#141922] border border-[#252E3B] rounded-md text-[#E6EDF3] hover:bg-[#1B222D]"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Export CSV</span>
            </a>
            <a
              href={api.getReportDownloadUrl(selectedRunId, 'pdf')}
              download
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#06120C] bg-emerald-400 rounded-md hover:bg-emerald-300"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </a>
          </div>
        )}
      </div>

      {/* Run Picker */}
      <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg">
        <label className="block text-xs text-slate-400 mb-1.5">Select Test Run</label>
        <select
          value={selectedRunId}
          onChange={(e) => setSelectedRunId(e.target.value)}
          className="w-full md:w-2/3 px-3 py-2 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded-md text-[#E6EDF3]"
        >
          <option value="">Choose a test run...</option>
          {runs.map((r) => (
            <option key={r.id} value={r.id}>
              [{r.run_type.toUpperCase()}] {r.name} · {formatTimestamp(r.started_at)}
              {r.is_demo === 1 ? ' (Simulated)' : ''}
            </option>
          ))}
        </select>
      </div>

      {!selectedRunId ? (
        <div className="p-8 bg-[#101318] border border-[#1F2631] rounded-lg text-center text-xs text-slate-500">
          Select a completed or stopped test run to preview and export its report.
        </div>
      ) : loading || !report ? (
        <div className="p-8 bg-[#101318] border border-[#1F2631] rounded-lg text-center text-xs text-slate-400">
          Generating report from SQLite execution records...
        </div>
      ) : (
        <div className="space-y-4">
          {/* Report Header Summary */}
          <div className="p-5 bg-[#101318] border border-[#1F2631] rounded-lg space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1F2631] pb-4">
              <div>
                <h2 className="text-base font-semibold text-[#E6EDF3]">{report.testRun.name}</h2>
                <div className="mt-1 text-xs font-mono text-slate-400">
                  Run ID: {report.testRun.id} · Type: {report.testRun.runType.toUpperCase()} · Target:{' '}
                  {report.testRun.targetEndpoint}
                </div>
              </div>
              {report.testRun.isDemo && (
                <span className="text-xs font-mono text-amber-400">Simulated Demo Report</span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
              <div>
                <div className="text-slate-400">Completed</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                  {report.summary.completedRequests} / {report.summary.totalRequests}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Pass / Fail</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                  <span className="text-emerald-400">{report.summary.successCount}</span>
                  <span className="text-slate-600 mx-1">/</span>
                  <span className="text-rose-400">{report.summary.failureCount}</span>
                </div>
              </div>
              <div>
                <div className="text-slate-400">Error Rate</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                  {report.summary.errorRatePercent}%
                </div>
              </div>
              <div>
                <div className="text-slate-400">Avg / P50</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                  {formatLatency(report.summary.avgLatencyMs)} / {formatLatency(report.summary.p50LatencyMs)}
                </div>
              </div>
              <div>
                <div className="text-slate-400">P95 / P99</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-cyan-400">
                  {formatLatency(report.summary.p95LatencyMs)} / {formatLatency(report.summary.p99LatencyMs)}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Throughput</div>
                <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                  {report.summary.rps} req/s
                </div>
              </div>
            </div>
          </div>

          {/* Performance Observations & Configuration */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg space-y-2.5">
              <h3 className="text-sm font-medium text-[#E6EDF3]">Performance Observations</h3>
              <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                {report.observations.map((obs, idx) => (
                  <li key={idx}>{obs}</li>
                ))}
              </ul>
            </div>

            <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg space-y-2.5">
              <h3 className="text-sm font-medium text-[#E6EDF3]">Test Configuration</h3>
              <pre className="p-3 bg-[#0B0E13] border border-[#1F2631] rounded text-xs font-mono text-slate-300 overflow-x-auto">
                {JSON.stringify(report.testRun.configuration, null, 2)}
              </pre>
            </div>
          </div>

          {/* Endpoint Breakdown */}
          <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1F2631]">
              <h3 className="text-sm font-medium text-[#E6EDF3]">Endpoint Breakdown</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#1F2631] bg-[#0D1015] text-slate-400 text-left">
                    <th className="py-2 px-4 font-medium">Method</th>
                    <th className="py-2 px-3 font-medium">URL</th>
                    <th className="py-2 px-3 font-medium text-right">Requests</th>
                    <th className="py-2 px-3 font-medium text-right">Success</th>
                    <th className="py-2 px-3 font-medium text-right">Failures</th>
                    <th className="py-2 px-3 font-medium text-right">Avg</th>
                    <th className="py-2 px-4 font-medium text-right">P95</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2029]">
                  {report.endpointBreakdown.map((ep, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-4 font-mono text-emerald-400">{ep.method}</td>
                      <td className="py-2 px-3 font-mono text-[#E6EDF3] truncate max-w-[300px]">{ep.url}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{ep.requests}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-400">{ep.successCount}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-rose-400">{ep.failureCount}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatLatency(ep.avgLatencyMs)}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums text-cyan-400">
                        {formatLatency(ep.p95LatencyMs)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Error Summary */}
          {report.errorSummary.length > 0 && (
            <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-[#1F2631]">
                <h3 className="text-sm font-medium text-[#E6EDF3]">Error Summary</h3>
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#1F2631] bg-[#0D1015] text-slate-400 text-left">
                    <th className="py-2 px-4 font-medium">Status</th>
                    <th className="py-2 px-3 font-medium">Error Message</th>
                    <th className="py-2 px-4 font-medium text-right">Occurrences</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2029]">
                  {report.errorSummary.map((errItem, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-4 font-mono text-rose-400">{errItem.statusCode ?? 'ERR'}</td>
                      <td className="py-2 px-3 font-mono text-slate-300">{errItem.errorMessage}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">{errItem.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
