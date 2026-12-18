import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, GitCompare } from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { ExecutionRecord, ResponseDiffPayload } from '../types';
import { formatBytes, formatLatency, formatTimestamp, getStatusColorClass, tryPrettyJson } from '../utils/format';

export function ResponseDiffPage() {
  const { activeWorkspaceId, includeDemoData } = useAppContext();
  const [searchParams] = useSearchParams();

  const [executions, setExecutions] = useState<ExecutionRecord[]>([]);
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('');
  const [result, setResult] = useState<ResponseDiffPayload | null>(null);
  const [loading, setLoading] = useState(false);

  const loadExecutions = useCallback(async () => {
    const list = await api.listExecutions(activeWorkspaceId, includeDemoData, 150);
    setExecutions(list);

    const pLeft = searchParams.get('left');
    const pRight = searchParams.get('right');
    if (pLeft && pRight) {
      setLeftId(pLeft);
      setRightId(pRight);
      return;
    }

    if (list.length >= 2) {
      // Pick two records with the same request name or URL if available for a meaningful default diff
      const seenByUrl = new Map<string, ExecutionRecord[]>();
      for (const ex of list) {
        const arr = seenByUrl.get(ex.url) ?? [];
        arr.push(ex);
        seenByUrl.set(ex.url, arr);
      }
      const pair = Array.from(seenByUrl.values()).find((arr) => arr.length >= 2);
      if (pair) {
        setLeftId(pair[1].id);
        setRightId(pair[0].id);
      } else {
        setLeftId(list[1].id);
        setRightId(list[0].id);
      }
    }
  }, [activeWorkspaceId, includeDemoData, searchParams]);

  useEffect(() => {
    void loadExecutions();
  }, [loadExecutions]);

  const runDiff = useCallback(async (lId: string, rId: string) => {
    if (!lId || !rId) return;
    setLoading(true);
    try {
      const res = await api.diffExecutions(lId, rId);
      setResult(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (leftId && rightId) {
      void runDiff(leftId, rightId);
    }
  }, [leftId, rightId, runDiff]);

  const leftPretty = result ? tryPrettyJson(result.left.response_body).formatted : '';
  const rightPretty = result ? tryPrettyJson(result.right.response_body).formatted : '';

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EDF3]">Response Diff</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Compare baseline vs replay responses across HTTP status, headers, latency, and deep JSON fields.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            const tmp = leftId;
            setLeftId(rightId);
            setRightId(tmp);
          }}
          disabled={!leftId || !rightId}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#141922] border border-[#252E3B] rounded-md text-[#E6EDF3] hover:bg-[#1B222D] disabled:opacity-50"
        >
          <ArrowLeftRight className="w-3.5 h-3.5 text-cyan-400" />
          <span>Swap Sides</span>
        </button>
      </div>

      {/* Selector Bar */}
      <div className="p-4 bg-[#101318] border border-[#1F2631] rounded-lg grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-slate-400 mb-1.5">Baseline / Left Response</label>
          <select
            value={leftId}
            onChange={(e) => setLeftId(e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded-md text-[#E6EDF3]"
          >
            <option value="">Select execution...</option>
            {executions.map((ex) => (
              <option key={ex.id} value={ex.id}>
                [{ex.status_code ?? 'ERR'}] {ex.method} {ex.request_name} · {formatTimestamp(ex.executed_at)}
                {ex.is_demo === 1 ? ' (Simulated)' : ''}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1.5">Replay / Right Response</label>
          <select
            value={rightId}
            onChange={(e) => setRightId(e.target.value)}
            className="w-full px-3 py-2 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded-md text-[#E6EDF3]"
          >
            <option value="">Select execution...</option>
            {executions.map((ex) => (
              <option key={ex.id} value={ex.id}>
                [{ex.status_code ?? 'ERR'}] {ex.method} {ex.request_name} · {formatTimestamp(ex.executed_at)}
                {ex.is_demo === 1 ? ' (Simulated)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {executions.length < 2 ? (
        <div className="p-8 bg-[#101318] border border-[#1F2631] rounded-lg text-center text-xs text-slate-500">
          Execute at least two requests or load Demo Mode to compare responses side by side.
        </div>
      ) : loading || !result ? (
        <div className="p-8 bg-[#101318] border border-[#1F2631] rounded-lg text-center text-xs text-slate-400">
          Computing structural diff...
        </div>
      ) : (
        <>
          {/* Summary Deltas */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-3.5 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="text-[11px] text-slate-400">HTTP Status</div>
              <div className="mt-1 flex items-center gap-2 font-mono text-sm font-semibold tabular-nums">
                <span className={getStatusColorClass(result.diff.leftStatus)}>{result.diff.leftStatus ?? 'ERR'}</span>
                <span className="text-slate-600">→</span>
                <span className={getStatusColorClass(result.diff.rightStatus)}>{result.diff.rightStatus ?? 'ERR'}</span>
              </div>
            </div>
            <div className="p-3.5 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="text-[11px] text-slate-400">Latency Delta</div>
              <div
                className={`mt-1 text-base font-semibold font-mono tabular-nums ${
                  result.diff.latencyDeltaMs > 0 ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {result.diff.latencyDeltaMs > 0 ? '+' : ''}
                {formatLatency(result.diff.latencyDeltaMs)}
              </div>
            </div>
            <div className="p-3.5 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="text-[11px] text-slate-400">Size Delta</div>
              <div className="mt-1 text-base font-semibold font-mono tabular-nums text-[#E6EDF3]">
                {result.diff.sizeDeltaBytes > 0 ? '+' : ''}
                {formatBytes(Math.abs(result.diff.sizeDeltaBytes))}
              </div>
            </div>
            <div className="p-3.5 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="text-[11px] text-slate-400">JSON Added / Removed</div>
              <div className="mt-1 text-base font-semibold font-mono tabular-nums">
                <span className="text-emerald-400">+{result.diff.summary.added}</span>
                <span className="text-slate-600 mx-1.5">/</span>
                <span className="text-rose-400">-{result.diff.summary.removed}</span>
              </div>
            </div>
            <div className="p-3.5 bg-[#101318] border border-[#1F2631] rounded-lg">
              <div className="text-[11px] text-slate-400">JSON Changed Fields</div>
              <div className="mt-1 text-base font-semibold font-mono tabular-nums text-amber-400">
                {result.diff.summary.changed}
              </div>
            </div>
          </div>

          {/* Structural JSON Field Differences */}
          <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1F2631] flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-medium text-[#E6EDF3]">
                <GitCompare className="w-4 h-4 text-cyan-400" />
                <span>Structural JSON Field Diff</span>
              </div>
              <span className="text-xs font-mono text-slate-500">
                {result.diff.jsonComparable ? `${result.diff.jsonDiffs.length} differences` : 'Non-JSON payload'}
              </span>
            </div>
            {!result.diff.jsonComparable ? (
              <div className="p-5 text-xs text-slate-500">
                One or both response bodies are not valid JSON. Inspect raw payloads side by side below.
              </div>
            ) : result.diff.jsonDiffs.length === 0 ? (
              <div className="p-5 text-xs text-emerald-400">
                JSON structures and values are identical across both responses.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#1F2631] bg-[#0D1015] text-slate-400 text-left">
                      <th className="py-2 px-4 font-medium">Field Path</th>
                      <th className="py-2 px-3 font-medium">Change</th>
                      <th className="py-2 px-3 font-medium">Left Value</th>
                      <th className="py-2 px-4 font-medium">Right Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2029] font-mono">
                    {result.diff.jsonDiffs.map((d, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-4 text-[#E6EDF3]">{d.path}</td>
                        <td className="py-2 px-3 uppercase">
                          {d.type === 'added' && <span className="text-emerald-400">Added</span>}
                          {d.type === 'removed' && <span className="text-rose-400">Removed</span>}
                          {d.type === 'changed' && <span className="text-amber-400">Changed</span>}
                        </td>
                        <td className="py-2 px-3 text-rose-300/90 max-w-[260px] truncate">
                          {d.leftValue === undefined ? '—' : JSON.stringify(d.leftValue)}
                        </td>
                        <td className="py-2 px-4 text-emerald-300/90 max-w-[260px] truncate">
                          {d.rightValue === undefined ? '—' : JSON.stringify(d.rightValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Header Differences */}
          <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1F2631]">
              <h2 className="text-sm font-medium text-[#E6EDF3]">Response Header Comparison</h2>
            </div>
            <div className="max-h-56 overflow-y-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[#1F2631] bg-[#0D1015] text-slate-400 text-left">
                    <th className="py-2 px-4 font-medium">Header</th>
                    <th className="py-2 px-3 font-medium">State</th>
                    <th className="py-2 px-3 font-medium">Left</th>
                    <th className="py-2 px-4 font-medium">Right</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A2029] font-mono">
                  {result.diff.headerDiffs.map((h) => (
                    <tr key={h.key}>
                      <td className="py-2 px-4 text-cyan-300">{h.key}</td>
                      <td className="py-2 px-3 uppercase">
                        {h.type === 'added' && <span className="text-emerald-400">Added</span>}
                        {h.type === 'removed' && <span className="text-rose-400">Removed</span>}
                        {h.type === 'changed' && <span className="text-amber-400">Changed</span>}
                        {h.type === 'unchanged' && <span className="text-slate-500">Same</span>}
                      </td>
                      <td className="py-2 px-3 text-slate-400 break-all">{h.leftValue ?? '—'}</td>
                      <td className="py-2 px-4 text-slate-300 break-all">{h.rightValue ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Side-by-Side Pretty JSON Viewer */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#1F2631] flex items-center justify-between text-xs">
                <span className="font-medium text-[#E6EDF3]">Left: {result.left.request_name}</span>
                <span className="font-mono text-slate-400">{formatLatency(result.left.latency_ms)}</span>
              </div>
              <pre className="p-4 text-xs font-mono text-slate-300 overflow-x-auto max-h-80 bg-[#0B0E13]">
                {leftPretty || '(Empty body)'}
              </pre>
            </div>
            <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#1F2631] flex items-center justify-between text-xs">
                <span className="font-medium text-[#E6EDF3]">Right: {result.right.request_name}</span>
                <span className="font-mono text-slate-400">{formatLatency(result.right.latency_ms)}</span>
              </div>
              <pre className="p-4 text-xs font-mono text-slate-300 overflow-x-auto max-h-80 bg-[#0B0E13]">
                {rightPretty || '(Empty body)'}
              </pre>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
