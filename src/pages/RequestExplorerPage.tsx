import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Copy,
  FolderPlus,
  Plus,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { ApiRequest, Collection, ExecutionOutput, HttpMethod, KeyValueItem } from '../types';
import { MethodBadge } from '../components/MethodBadge';
import { TrafficImporterModal } from '../components/TrafficImporterModal';
import { formatBytes, formatLatency, getStatusColorClass, tryPrettyJson } from '../utils/format';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export function RequestExplorerPage() {
  const { activeWorkspaceId, activeEnvironment, addNotification } = useAppContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const [collections, setCollections] = useState<Collection[]>([]);
  const [requests, setRequests] = useState<ApiRequest[]>([]);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('');
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [filterText, setFilterText] = useState('');

  // Active editor form
  const [name, setName] = useState('New API Request');
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [url, setUrl] = useState('https://httpbin.org/get');
  const [timeoutMs, setTimeoutMs] = useState(10000);
  const [headers, setHeaders] = useState<KeyValueItem[]>([
    { key: 'Accept', value: 'application/json', enabled: true },
  ]);
  const [queryParams, setQueryParams] = useState<KeyValueItem[]>([]);
  const [body, setBody] = useState('');
  const [editorTab, setEditorTab] = useState<'params' | 'headers' | 'body'>('params');

  // Response panel
  const [response, setResponse] = useState<ExecutionOutput | null>(null);
  const [responseTab, setResponseTab] = useState<'pretty' | 'raw' | 'headers'>('pretty');
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);

  // Modals / dialogs
  const [importerOpen, setImporterOpen] = useState(false);
  const [newColOpen, setNewColOpen] = useState(false);
  const [newColName, setNewColName] = useState('');

  const loadExplorerData = useCallback(async () => {
    const [cols, reqs] = await Promise.all([
      api.listCollections(activeWorkspaceId),
      api.listRequests(activeWorkspaceId),
    ]);
    setCollections(cols);
    setRequests(reqs);

    const paramCol = searchParams.get('collectionId');
    const paramReq = searchParams.get('requestId');
    const paramImport = searchParams.get('import');

    if (paramImport === '1') {
      setImporterOpen(true);
    }

    if (paramCol && cols.some((c) => c.id === paramCol)) {
      setSelectedCollectionId(paramCol);
    } else if (!selectedCollectionId && cols.length > 0) {
      setSelectedCollectionId(cols[0].id);
    }

    if (paramReq) {
      const found = reqs.find((r) => r.id === paramReq);
      if (found) {
        loadRequestIntoEditor(found);
      }
    } else if (!selectedRequestId && reqs.length > 0) {
      loadRequestIntoEditor(reqs[0]);
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    void loadExplorerData();
  }, [loadExplorerData]);

  const loadRequestIntoEditor = (req: ApiRequest) => {
    setSelectedRequestId(req.id);
    setSelectedCollectionId(req.collection_id);
    setName(req.name);
    setMethod(req.method);
    setUrl(req.url);
    setTimeoutMs(req.timeout_ms);
    try {
      setHeaders(JSON.parse(req.headers_json || '[]'));
    } catch {
      setHeaders([]);
    }
    try {
      setQueryParams(JSON.parse(req.query_params_json || '[]'));
    } catch {
      setQueryParams([]);
    }
    setBody(req.body || '');
  };

  const handleNewRequest = () => {
    setSelectedRequestId(null);
    setName('Untitled Request');
    setMethod('GET');
    setUrl('https://jsonplaceholder.typicode.com/posts/1');
    setTimeoutMs(10000);
    setHeaders([{ key: 'Accept', value: 'application/json', enabled: true }]);
    setQueryParams([]);
    setBody('');
    setResponse(null);
  };

  const handleSaveRequest = async () => {
    const colId = selectedCollectionId || collections[0]?.id;
    if (!colId) {
      addNotification({ title: 'Collection Required', message: 'Create a collection first.', level: 'warning' });
      return;
    }
    setSaving(true);
    try {
      if (selectedRequestId) {
        const updated = await api.updateRequest(selectedRequestId, {
          collectionId: colId,
          name,
          method,
          url,
          headers,
          queryParams,
          body,
          timeoutMs,
        });
        setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        addNotification({ title: 'Request Saved', message: `Updated "${updated.name}".`, level: 'success' });
      } else {
        const created = await api.createRequest({
          workspaceId: activeWorkspaceId,
          collectionId: colId,
          name,
          method,
          url,
          headers,
          queryParams,
          body,
          timeoutMs,
        });
        setRequests((prev) => [created, ...prev]);
        setSelectedRequestId(created.id);
        addNotification({ title: 'Request Created', message: `Saved "${created.name}" to SQLite.`, level: 'success' });
      }
    } catch (err) {
      addNotification({
        title: 'Save Failed',
        message: err instanceof Error ? err.message : 'Unable to save request',
        level: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (reqId: string) => {
    const dup = await api.duplicateRequest(reqId);
    setRequests((prev) => [dup, ...prev]);
    loadRequestIntoEditor(dup);
    addNotification({ title: 'Request Duplicated', message: `Created "${dup.name}".`, level: 'info' });
  };

  const handleDelete = async (reqId: string) => {
    await api.deleteRequest(reqId);
    setRequests((prev) => prev.filter((r) => r.id !== reqId));
    if (selectedRequestId === reqId) {
      handleNewRequest();
    }
    addNotification({ title: 'Request Deleted', message: 'Removed request from SQLite.', level: 'info' });
  };

  const handleCreateCollection = async () => {
    if (!newColName.trim()) return;
    const col = await api.createCollection(activeWorkspaceId, newColName.trim());
    setCollections((prev) => [col, ...prev]);
    setSelectedCollectionId(col.id);
    setNewColName('');
    setNewColOpen(false);
  };

  const handleSend = async () => {
    setSending(true);
    try {
      const result = await api.executeRequest({
        workspaceId: activeWorkspaceId,
        requestId: selectedRequestId,
        name,
        method,
        url,
        headers,
        queryParams,
        body,
        timeoutMs,
      });
      setResponse(result);
    } catch (err) {
      addNotification({
        title: 'Execution Error',
        message: err instanceof Error ? err.message : 'Request dispatch failed',
        level: 'error',
      });
    } finally {
      setSending(false);
    }
  };

  const visibleRequests = requests.filter((r) => {
    const matchCol = !selectedCollectionId || r.collection_id === selectedCollectionId;
    const q = filterText.trim().toLowerCase();
    const matchText = !q || r.name.toLowerCase().includes(q) || r.url.toLowerCase().includes(q);
    return matchCol && matchText;
  });

  const prettyResult = response ? tryPrettyJson(response.responseBody) : { formatted: '', isJson: false };

  return (
    <div className="space-y-4">
      <TrafficImporterModal
        open={importerOpen}
        onClose={() => {
          setImporterOpen(false);
          searchParams.delete('import');
          setSearchParams(searchParams, { replace: true });
        }}
        collections={collections}
        onImported={(colId) => {
          setSelectedCollectionId(colId);
          void loadExplorerData();
        }}
      />

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[#E6EDF3]">Request Explorer</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Build, organize, and execute authorized HTTP requests with active environment variables and SSRF protection.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setImporterOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#141922] border border-[#252E3B] rounded-md text-[#E6EDF3] hover:bg-[#1B222D]"
          >
            <Upload className="w-3.5 h-3.5 text-cyan-400" />
            <span>Import HAR / JSON / CSV</span>
          </button>
          <button
            type="button"
            onClick={handleNewRequest}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#06120C] bg-emerald-400 rounded-md hover:bg-emerald-300"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Request</span>
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Sidebar: Collections & Requests */}
        <div className="lg:col-span-4 xl:col-span-3 bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
          <div className="p-3 border-b border-[#1F2631] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-300">Collections</span>
              <button
                type="button"
                onClick={() => setNewColOpen((o) => !o)}
                className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>New</span>
              </button>
            </div>

            {newColOpen && (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  placeholder="Collection name..."
                  className="flex-1 px-2.5 py-1.5 text-xs bg-[#0B0E13] border border-[#252E3B] rounded text-[#E6EDF3]"
                />
                <button
                  type="button"
                  onClick={() => void handleCreateCollection()}
                  className="px-2.5 py-1.5 text-xs font-medium bg-emerald-400 text-[#06120C] rounded"
                >
                  Add
                </button>
              </div>
            )}

            <select
              value={selectedCollectionId}
              onChange={(e) => setSelectedCollectionId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs bg-[#0B0E13] border border-[#222A35] rounded-md text-[#E6EDF3]"
            >
              <option value="">All Collections ({requests.length})</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.is_demo === 1 ? '(Simulated)' : ''}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter requests..."
              className="w-full px-2.5 py-1.5 text-xs bg-[#0B0E13] border border-[#222A35] rounded-md text-[#E6EDF3] placeholder-slate-500"
            />
          </div>

          <div className="max-h-[540px] overflow-y-auto divide-y divide-[#1A2029]">
            {visibleRequests.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No requests in this collection.</div>
            ) : (
              visibleRequests.map((req) => (
                <div
                  key={req.id}
                  onClick={() => loadRequestIntoEditor(req)}
                  className={`group p-3 cursor-pointer transition-colors ${
                    selectedRequestId === req.id ? 'bg-[#161C25]' : 'hover:bg-[#13171E]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <MethodBadge method={req.method} />
                      <span className="text-xs font-medium text-[#E6EDF3] truncate">{req.name}</span>
                    </div>
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDuplicate(req.id);
                        }}
                        title="Duplicate request"
                        className="p-1 text-slate-400 hover:text-cyan-400"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDelete(req.id);
                        }}
                        title="Delete request"
                        className="p-1 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-1 text-[11px] font-mono text-slate-500 truncate">{req.url}</div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Workspace: Request Builder + Response Viewer */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-4">
          {/* Request Builder */}
          <div className="bg-[#101318] border border-[#1F2631] rounded-lg p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="Request Name"
                className="flex-1 bg-transparent text-sm font-semibold text-[#E6EDF3] border-b border-transparent focus:border-[#2B3544] focus:outline-none pb-0.5"
              />
              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>SSRF Guard Active</span>
                </span>
                {activeEnvironment?.base_url && (
                  <span className="font-mono text-slate-500 truncate max-w-[200px]">
                    Base: {activeEnvironment.base_url}
                  </span>
                )}
              </div>
            </div>

            {/* URL Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as HttpMethod)}
                className="px-3 py-2 text-xs font-mono font-semibold bg-[#0B0E13] border border-[#252E3B] rounded-md text-[#E6EDF3] focus:outline-none focus:border-emerald-500/60"
              >
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://api.example.com/v1/resource or /path using active environment"
                className="flex-1 px-3 py-2 text-xs font-mono bg-[#0B0E13] border border-[#252E3B] rounded-md text-[#E6EDF3] focus:outline-none focus:border-emerald-500/60"
              />

              <div className="flex items-center gap-1.5">
                <label className="text-[11px] text-slate-500 whitespace-nowrap">Timeout</label>
                <input
                  type="number"
                  min={500}
                  max={30000}
                  step={500}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(Number(e.target.value))}
                  className="w-20 px-2 py-2 text-xs font-mono tabular-nums bg-[#0B0E13] border border-[#252E3B] rounded-md text-[#E6EDF3]"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleSaveRequest()}
                disabled={saving}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#141922] border border-[#252E3B] rounded-md text-[#E6EDF3] hover:bg-[#1B222D] whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={sending}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#06120C] bg-emerald-400 rounded-md hover:bg-emerald-300 disabled:opacity-60 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? 'Sending...' : 'Send'}</span>
              </button>
            </div>

            {/* Config Tabs */}
            <div className="border-b border-[#1F2631] flex items-center gap-5 text-xs">
              <button
                type="button"
                onClick={() => setEditorTab('params')}
                className={`pb-2 border-b-2 transition-colors ${
                  editorTab === 'params'
                    ? 'border-emerald-400 text-emerald-400 font-medium'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                Query Params ({queryParams.filter((q) => q.enabled && q.key).length})
              </button>
              <button
                type="button"
                onClick={() => setEditorTab('headers')}
                className={`pb-2 border-b-2 transition-colors ${
                  editorTab === 'headers'
                    ? 'border-emerald-400 text-emerald-400 font-medium'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                Headers ({headers.filter((h) => h.enabled && h.key).length})
              </button>
              <button
                type="button"
                onClick={() => setEditorTab('body')}
                className={`pb-2 border-b-2 transition-colors ${
                  editorTab === 'body'
                    ? 'border-emerald-400 text-emerald-400 font-medium'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                JSON Body
              </button>
            </div>

            {editorTab === 'params' && (
              <KeyValueEditor items={queryParams} onChange={setQueryParams} keyPlaceholder="Param key" valuePlaceholder="Value" />
            )}

            {editorTab === 'headers' && (
              <KeyValueEditor items={headers} onChange={setHeaders} keyPlaceholder="Header name" valuePlaceholder="Header value" />
            )}

            {editorTab === 'body' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">Request Payload (sent for POST, PUT, PATCH, DELETE)</span>
                  <button
                    type="button"
                    onClick={() => {
                      const p = tryPrettyJson(body);
                      if (p.isJson) setBody(p.formatted);
                    }}
                    className="text-xs text-cyan-400 hover:text-cyan-300"
                  >
                    Format JSON
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder='{"key": "value"}'
                  className="w-full p-3 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded-md text-[#E6EDF3] focus:outline-none focus:border-emerald-500/60"
                />
              </div>
            )}
          </div>

          {/* Response Viewer */}
          <div className="bg-[#101318] border border-[#1F2631] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1F2631] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4 text-xs">
                <span className="font-semibold text-[#E6EDF3]">Response</span>
                {response && (
                  <>
                    <span className={`font-mono font-semibold tabular-nums ${getStatusColorClass(response.statusCode)}`}>
                      {response.statusCode !== null ? `HTTP ${response.statusCode}` : 'Blocked / Error'}
                    </span>
                    <span className="text-slate-400 font-mono tabular-nums">
                      Time: {formatLatency(response.latencyMs)}
                    </span>
                    <span className="text-slate-400 font-mono tabular-nums">
                      Size: {formatBytes(response.responseSizeBytes)}
                    </span>
                  </>
                )}
              </div>

              {response && (
                <div className="flex items-center gap-1 p-0.5 bg-[#0B0E13] border border-[#1F2631] rounded-md text-xs">
                  <button
                    type="button"
                    onClick={() => setResponseTab('pretty')}
                    className={`px-2.5 py-1 rounded ${
                      responseTab === 'pretty' ? 'bg-[#171C24] text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    Pretty JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => setResponseTab('raw')}
                    className={`px-2.5 py-1 rounded ${
                      responseTab === 'raw' ? 'bg-[#171C24] text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    Raw
                  </button>
                  <button
                    type="button"
                    onClick={() => setResponseTab('headers')}
                    className={`px-2.5 py-1 rounded ${
                      responseTab === 'headers' ? 'bg-[#171C24] text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    Headers ({Object.keys(response.responseHeaders).length})
                  </button>
                </div>
              )}
            </div>

            {!response ? (
              <div className="p-10 text-center text-xs text-slate-500">
                Click <span className="text-emerald-400 font-medium">Send</span> to execute the request via the backend HTTP engine and inspect the live response.
              </div>
            ) : (
              <div className="p-4 space-y-3">
                {response.errorMessage && (
                  <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-md flex items-start gap-2 text-xs text-rose-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-medium">Execution Notice</div>
                      <div className="mt-0.5 font-mono">{response.errorMessage}</div>
                    </div>
                  </div>
                )}

                {responseTab === 'pretty' && (
                  <pre className="p-3 bg-[#0B0E13] border border-[#1F2631] rounded-md text-xs font-mono text-slate-200 overflow-x-auto max-h-[380px]">
                    {prettyResult.formatted || '(Empty response body)'}
                  </pre>
                )}

                {responseTab === 'raw' && (
                  <pre className="p-3 bg-[#0B0E13] border border-[#1F2631] rounded-md text-xs font-mono text-slate-300 overflow-x-auto max-h-[380px] whitespace-pre-wrap break-all">
                    {response.responseBody || '(Empty response body)'}
                  </pre>
                )}

                {responseTab === 'headers' && (
                  <div className="border border-[#1F2631] rounded-md overflow-hidden">
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-[#1A2029]">
                        {Object.entries(response.responseHeaders).map(([k, v]) => (
                          <tr key={k}>
                            <td className="py-2 px-3 font-mono text-cyan-300 w-1/3">{k}</td>
                            <td className="py-2 px-3 font-mono text-slate-300 break-all">{v}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function KeyValueEditor({
  items,
  onChange,
  keyPlaceholder,
  valuePlaceholder,
}: {
  items: KeyValueItem[];
  onChange: (next: KeyValueItem[]) => void;
  keyPlaceholder: string;
  valuePlaceholder: string;
}) {
  const update = (idx: number, patch: Partial<KeyValueItem>) => {
    const next = items.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    onChange(next);
  };
  const remove = (idx: number) => {
    onChange(items.filter((_, i) => i !== idx));
  };
  const add = () => {
    onChange([...items, { key: '', value: '', enabled: true }]);
  };

  return (
    <div className="space-y-2">
      {items.map((item, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={item.enabled}
            onChange={(e) => update(idx, { enabled: e.target.checked })}
            className="accent-emerald-400"
          />
          <input
            type="text"
            value={item.key}
            onChange={(e) => update(idx, { key: e.target.value })}
            placeholder={keyPlaceholder}
            className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
          />
          <input
            type="text"
            value={item.value}
            onChange={(e) => update(idx, { value: e.target.value })}
            placeholder={valuePlaceholder}
            className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
          />
          <button
            type="button"
            onClick={() => remove(idx)}
            className="p-1.5 text-slate-500 hover:text-rose-400"
            aria-label="Remove row"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add Row</span>
      </button>
    </div>
  );
}
