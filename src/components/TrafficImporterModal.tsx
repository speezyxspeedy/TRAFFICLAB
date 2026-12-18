import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, History, ShieldAlert, X } from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { Collection, ImportPreviewResponse, ImportRecord } from '../types';
import { MethodBadge } from '../components/MethodBadge';
import { formatTimestamp } from '../utils/format';

interface TrafficImporterModalProps {
  open: boolean;
  onClose: () => void;
  collections: Collection[];
  onImported: (collectionId: string) => void;
}

const SAMPLE_HAR = JSON.stringify(
  {
    log: {
      version: '1.2',
      entries: [
        {
          request: {
            method: 'GET',
            url: 'https://jsonplaceholder.typicode.com/users',
            headers: [
              { name: 'Accept', value: 'application/json' },
              { name: 'Authorization', value: 'Bearer secret-token-stripped-on-import' },
            ],
          },
        },
        {
          request: {
            method: 'POST',
            url: 'https://httpbin.org/post',
            headers: [{ name: 'Content-Type', value: 'application/json' }],
            postData: { text: JSON.stringify({ event: 'har_replay_check' }) },
          },
        },
      ],
    },
  },
  null,
  2
);

export function TrafficImporterModal({ open, onClose, collections, onImported }: TrafficImporterModalProps) {
  const { activeWorkspaceId, addNotification } = useAppContext();
  const [tab, setTab] = useState<'upload' | 'history'>('upload');
  const [filename, setFilename] = useState('capture.har');
  const [format, setFormat] = useState<'har' | 'json' | 'csv'>('har');
  const [content, setContent] = useState('');
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [targetCollectionId, setTargetCollectionId] = useState<string>('');
  const [newCollectionName, setNewCollectionName] = useState('');
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [history, setHistory] = useState<ImportRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    void api.listImports(activeWorkspaceId).then(setHistory);
  }, [open, activeWorkspaceId]);

  if (!open) return null;

  const handleFile = async (file: File) => {
    const text = await file.text();
    const lower = file.name.toLowerCase();
    const detected: 'har' | 'json' | 'csv' = lower.endsWith('.har')
      ? 'har'
      : lower.endsWith('.csv')
        ? 'csv'
        : 'json';
    setFilename(file.name);
    setFormat(detected);
    setContent(text);
    setPreview(null);
    setError(null);
    await runPreview(file.name, text, detected);
  };

  const runPreview = async (fName = filename, raw = content, fmt = format) => {
    if (!raw.trim()) {
      setError('Upload a file or paste HAR / JSON / CSV content first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.previewImport({
        workspaceId: activeWorkspaceId,
        filename: fName,
        content: raw,
        format: fmt,
      });
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!preview || preview.validCount === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.commitImport({
        workspaceId: activeWorkspaceId,
        filename,
        content,
        format,
        collectionId: targetCollectionId || undefined,
        newCollectionName: targetCollectionId ? undefined : newCollectionName || `Import · ${filename}`,
        skipDuplicates,
      });
      addNotification({
        title: 'Traffic Import Completed',
        message: `Imported ${res.importedCount} requests (${res.duplicatesSkipped} duplicates skipped, ${res.secretsStripped} captured secrets stripped).`,
        level: 'success',
      });
      const updatedHist = await api.listImports(activeWorkspaceId);
      setHistory(updatedHist);
      onImported(res.collectionId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Traffic Importer"
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-[#101318] border border-[#232B36] rounded-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#1F2631] flex items-center justify-between">
          <div className="flex items-center gap-4">
            <h2 className="text-base font-semibold text-[#E6EDF3]">Traffic Importer</h2>
            <div className="flex items-center gap-1 p-0.5 bg-[#0B0E13] border border-[#1F2631] rounded-md">
              <button
                type="button"
                onClick={() => setTab('upload')}
                className={`px-3 py-1 text-xs font-medium rounded ${
                  tab === 'upload' ? 'bg-[#171C24] text-emerald-400' : 'text-slate-400 hover:text-white'
                }`}
              >
                Import &amp; Preview
              </button>
              <button
                type="button"
                onClick={() => setTab('history')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded ${
                  tab === 'history' ? 'bg-[#171C24] text-cyan-400' : 'text-slate-400 hover:text-white'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>Import History ({history.length})</span>
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded"
            aria-label="Close importer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'history' ? (
            history.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">No imports recorded yet.</div>
            ) : (
              <div className="border border-[#1F2631] rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#1F2631] bg-[#0D1015] text-slate-400 text-left">
                      <th className="py-2.5 px-4 font-medium">File</th>
                      <th className="py-2.5 px-3 font-medium">Format</th>
                      <th className="py-2.5 px-3 font-medium text-right">Parsed</th>
                      <th className="py-2.5 px-3 font-medium text-right">Imported</th>
                      <th className="py-2.5 px-3 font-medium text-right">Duplicates</th>
                      <th className="py-2.5 px-3 font-medium text-right">Secrets Stripped</th>
                      <th className="py-2.5 px-4 font-medium text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A2029]">
                    {history.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2.5 px-4 font-mono text-[#E6EDF3]">{h.filename}</td>
                        <td className="py-2.5 px-3 font-mono uppercase text-cyan-400">{h.format}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">{h.total_parsed}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-400">
                          {h.imported_count}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-400">
                          {h.duplicates_skipped}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-400">
                          {h.secrets_stripped}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-slate-500">
                          {formatTimestamp(h.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <>
              {/* Drag and drop zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleFile(file);
                }}
                className={`p-5 border border-dashed rounded-lg text-center transition-colors ${
                  dragActive
                    ? 'border-emerald-400 bg-emerald-500/5'
                    : 'border-[#2A3442] bg-[#0B0E13] hover:border-[#3A4758]'
                }`}
              >
                <FileUp className="w-6 h-6 text-emerald-400 mx-auto mb-2" />
                <div className="text-sm font-medium text-[#E6EDF3]">
                  Drop a <span className="font-mono">.har</span>, <span className="font-mono">.json</span>, or{' '}
                  <span className="font-mono">.csv</span> file here
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Captured Authorization, Cookie, and API-Key headers are automatically stripped for safety. Scripts are never executed.
                </p>
                <div className="mt-3 flex items-center justify-center gap-3">
                  <label className="px-3.5 py-1.5 text-xs font-medium bg-[#171C24] border border-[#2B3544] rounded-md text-[#E6EDF3] hover:bg-[#1E2530] cursor-pointer">
                    <span>Choose File</span>
                    <input
                      type="file"
                      accept=".har,.json,.csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleFile(f);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setFilename('sample-capture.har');
                      setFormat('har');
                      setContent(SAMPLE_HAR);
                      void runPreview('sample-capture.har', SAMPLE_HAR, 'har');
                    }}
                    className="px-3.5 py-1.5 text-xs font-medium text-cyan-400 border border-cyan-500/30 rounded-md hover:bg-cyan-500/10"
                  >
                    Load Sample HAR
                  </button>
                </div>
              </div>

              {/* Paste / Raw Input */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Filename</label>
                  <input
                    type="text"
                    value={filename}
                    onChange={(e) => setFilename(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded-md text-[#E6EDF3]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Format</label>
                  <select
                    value={format}
                    onChange={(e) => setFormat(e.target.value as 'har' | 'json' | 'csv')}
                    className="w-full px-3 py-1.5 text-xs bg-[#0B0E13] border border-[#222A35] rounded-md text-[#E6EDF3]"
                  >
                    <option value="har">HAR 1.2 (.har)</option>
                    <option value="json">JSON / Postman Collection (.json)</option>
                    <option value="csv">CSV Dataset (.csv)</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => void runPreview()}
                    disabled={busy || !content.trim()}
                    className="w-full px-4 py-1.5 text-xs font-medium bg-[#171C24] border border-[#2B3544] rounded-md text-[#E6EDF3] hover:bg-[#1F2632] disabled:opacity-50"
                  >
                    {busy ? 'Parsing...' : 'Validate & Preview'}
                  </button>
                </div>
              </div>

              <textarea
                rows={5}
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  setPreview(null);
                }}
                placeholder="Or paste raw HAR JSON, JSON request array, or CSV rows (name,method,url,headers,body)..."
                className="w-full px-3 py-2 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded-md text-slate-300 focus:outline-none focus:border-emerald-500/60"
              />

              {error && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-md flex items-center gap-2 text-xs text-rose-300">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Import Preview */}
              {preview && (
                <div className="space-y-3 border border-[#1F2631] rounded-lg p-4 bg-[#0D1015]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-4 text-xs">
                      <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{preview.validCount} valid requests parsed</span>
                      </span>
                      <span className="text-slate-400 font-mono tabular-nums">
                        Duplicates detected: {preview.duplicateCount}
                      </span>
                      {preview.secretsStripped > 0 && (
                        <span className="inline-flex items-center gap-1 text-amber-400 font-mono">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>{preview.secretsStripped} captured auth headers stripped</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {preview.warnings.length > 0 && (
                    <div className="p-2.5 bg-amber-500/10 border border-amber-500/30 rounded text-xs text-amber-200 space-y-1">
                      {preview.warnings.slice(0, 5).map((w, idx) => (
                        <div key={idx}>{w}</div>
                      ))}
                    </div>
                  )}

                  <div className="max-h-48 overflow-y-auto border border-[#1F2631] rounded">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#1F2631] bg-[#101318] text-slate-400 text-left">
                          <th className="py-2 px-3 font-medium">Method</th>
                          <th className="py-2 px-3 font-medium">Name</th>
                          <th className="py-2 px-3 font-medium">URL</th>
                          <th className="py-2 px-3 font-medium text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1A2029]">
                        {preview.items.map((item, idx) => (
                          <tr key={idx}>
                            <td className="py-2 px-3">
                              <MethodBadge method={item.method} />
                            </td>
                            <td className="py-2 px-3 text-[#E6EDF3] truncate max-w-[180px]">{item.name}</td>
                            <td className="py-2 px-3 font-mono text-slate-400 truncate max-w-[300px]">{item.url}</td>
                            <td className="py-2 px-3 text-right font-mono">
                              {item.isDuplicate ? (
                                <span className="text-amber-400">Duplicate</span>
                              ) : (
                                <span className="text-emerald-400">Ready</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Destination Collection Options */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Destination Collection</label>
                      <select
                        value={targetCollectionId}
                        onChange={(e) => setTargetCollectionId(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs bg-[#0B0E13] border border-[#222A35] rounded-md text-[#E6EDF3]"
                      >
                        <option value="">Create New Collection</option>
                        {collections
                          .filter((c) => c.is_demo === 0)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    {!targetCollectionId && (
                      <div>
                        <label className="block text-xs text-slate-400 mb-1">New Collection Name</label>
                        <input
                          type="text"
                          value={newCollectionName}
                          onChange={(e) => setNewCollectionName(e.target.value)}
                          placeholder={`Import · ${filename}`}
                          className="w-full px-3 py-1.5 text-xs bg-[#0B0E13] border border-[#222A35] rounded-md text-[#E6EDF3]"
                        />
                      </div>
                    )}
                    <div className="flex items-end justify-between gap-3">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer pb-1.5">
                        <input
                          type="checkbox"
                          checked={skipDuplicates}
                          onChange={(e) => setSkipDuplicates(e.target.checked)}
                          className="accent-emerald-400"
                        />
                        <span>Skip duplicates</span>
                      </label>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        {tab === 'upload' && (
          <div className="px-5 py-3.5 border-t border-[#1F2631] bg-[#0D1015] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-300 border border-[#26303E] rounded-md hover:bg-[#171C24]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleCommit()}
              disabled={busy || !preview || preview.validCount === 0}
              className="px-4 py-2 text-xs font-semibold text-[#06120C] bg-emerald-400 rounded-md hover:bg-emerald-300 disabled:opacity-40"
            >
              {busy ? 'Importing...' : 'Commit Import to SQLite'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
