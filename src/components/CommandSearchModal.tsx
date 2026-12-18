import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { ApiRequest, Collection, TestRun } from '../types';
import { MethodBadge } from './MethodBadge';
import { StatusText } from './StatusText';

interface CommandSearchModalProps {
  open: boolean;
  onClose: () => void;
}

export function CommandSearchModal({ open, onClose }: CommandSearchModalProps) {
  const { activeWorkspaceId, includeDemoData } = useAppContext();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [requests, setRequests] = useState<ApiRequest[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [runs, setRuns] = useState<TestRun[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    void Promise.all([
      api.listRequests(activeWorkspaceId),
      api.listCollections(activeWorkspaceId),
      api.listTestRuns(activeWorkspaceId, includeDemoData),
    ]).then(([reqs, cols, testRuns]) => {
      setRequests(reqs);
      setCollections(cols);
      setRuns(testRuns);
    });
  }, [open, activeWorkspaceId, includeDemoData]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const matchedRequests = requests
    .filter((r) => !q || r.name.toLowerCase().includes(q) || r.url.toLowerCase().includes(q) || r.method.toLowerCase().includes(q))
    .slice(0, 6);
  const matchedCollections = collections
    .filter((c) => !q || c.name.toLowerCase().includes(q))
    .slice(0, 4);
  const matchedRuns = runs
    .filter((r) => !q || r.name.toLowerCase().includes(q) || r.target_endpoint.toLowerCase().includes(q))
    .slice(0, 5);

  const go = (path: string) => {
    onClose();
    navigate(path);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-black/70 px-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global Search"
    >
      <div
        className="w-full max-w-2xl bg-[#101318] border border-[#232B36] rounded-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#1F2631]">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search saved requests, endpoints, collections, or test runs..."
            className="w-full bg-transparent text-sm text-[#E6EDF3] placeholder-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[420px] overflow-y-auto divide-y divide-[#1F2631]">
          {matchedRequests.length > 0 && (
            <div className="p-3">
              <div className="px-2 pb-1.5 text-xs font-medium text-slate-400">Saved Requests</div>
              {matchedRequests.map((req) => (
                <button
                  key={req.id}
                  type="button"
                  onClick={() => go(`/explorer?requestId=${encodeURIComponent(req.id)}`)}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left hover:bg-[#171C24] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <MethodBadge method={req.method} />
                    <span className="text-sm text-[#E6EDF3] truncate">{req.name}</span>
                    <span className="text-xs font-mono text-slate-500 truncate">{req.url}</span>
                  </div>
                  {req.is_demo === 1 && <span className="text-xs text-amber-400 shrink-0">Simulated</span>}
                </button>
              ))}
            </div>
          )}

          {matchedRuns.length > 0 && (
            <div className="p-3">
              <div className="px-2 pb-1.5 text-xs font-medium text-slate-400">Test Runs</div>
              {matchedRuns.map((run) => (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => go(`/history?runId=${encodeURIComponent(run.id)}`)}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left hover:bg-[#171C24] transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm text-[#E6EDF3] truncate">{run.name}</div>
                    <div className="text-xs font-mono text-slate-500 truncate">{run.target_endpoint}</div>
                  </div>
                  <StatusText status={run.status} />
                </button>
              ))}
            </div>
          )}

          {matchedCollections.length > 0 && (
            <div className="p-3">
              <div className="px-2 pb-1.5 text-xs font-medium text-slate-400">Collections</div>
              {matchedCollections.map((col) => (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => go(`/explorer?collectionId=${encodeURIComponent(col.id)}`)}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-left hover:bg-[#171C24] transition-colors"
                >
                  <span className="text-sm text-[#E6EDF3] truncate">{col.name}</span>
                  <span className="text-xs text-slate-500 font-mono">{col.source}</span>
                </button>
              ))}
            </div>
          )}

          {matchedRequests.length === 0 && matchedRuns.length === 0 && matchedCollections.length === 0 && (
            <div className="p-8 text-center text-sm text-slate-500">
              No matching requests, collections, or test runs found.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
