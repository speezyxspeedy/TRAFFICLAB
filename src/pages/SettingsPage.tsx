import { useEffect, useState } from 'react';
import { Database, Plus, Save, ShieldCheck } from 'lucide-react';
import { api } from '../services/api';
import { useAppContext } from '../context/AppContext';
import { formatBytes } from '../utils/format';

export function SettingsPage() {
  const {
    activeWorkspaceId,
    environments,
    hasDemoData,
    enableDemoMode,
    disableDemoMode,
    refreshWorkspaceContext,
    addNotification,
  } = useAppContext();

  // Security settings
  const [blockPrivate, setBlockPrivate] = useState(true);
  const [redactSecrets, setRedactSecrets] = useState(true);
  const [defaultTimeoutMs, setDefaultTimeoutMs] = useState(10000);
  const [maxResponseBytes, setMaxResponseBytes] = useState(2 * 1024 * 1024);
  const [approvedHostsText, setApprovedHostsText] = useState('');
  const [savingSec, setSavingSec] = useState(false);

  // New Workspace / Environment
  const [newWsName, setNewWsName] = useState('');
  const [newEnvName, setNewEnvName] = useState('');
  const [newEnvBaseUrl, setNewEnvBaseUrl] = useState('');

  useEffect(() => {
    void api.getSecuritySettings().then((s) => {
      setBlockPrivate(s.block_private_networks === 1);
      setRedactSecrets(s.redact_secrets === 1);
      setDefaultTimeoutMs(s.default_timeout_ms);
      setMaxResponseBytes(s.max_response_bytes);
      try {
        const list = JSON.parse(s.approved_hosts_json || '[]') as string[];
        setApprovedHostsText(list.join('\n'));
      } catch {
        setApprovedHostsText('');
      }
    });
  }, []);

  const handleSaveSecurity = async () => {
    setSavingSec(true);
    try {
      const approvedHosts = approvedHostsText
        .split('\n')
        .map((h) => h.trim())
        .filter(Boolean);
      await api.updateSecuritySettings({
        blockPrivateNetworks: blockPrivate,
        redactSecrets,
        defaultTimeoutMs,
        maxResponseBytes,
        approvedHosts,
      });
      addNotification({
        title: 'Security Settings Saved',
        message: 'SSRF guardrails, timeout defaults, and response limits updated in SQLite.',
        level: 'success',
      });
    } catch (err) {
      addNotification({
        title: 'Save Failed',
        message: err instanceof Error ? err.message : 'Unable to save settings',
        level: 'error',
      });
    } finally {
      setSavingSec(false);
    }
  };

  const handleCreateWorkspace = async () => {
    if (!newWsName.trim()) return;
    await api.createWorkspace(newWsName.trim());
    setNewWsName('');
    await refreshWorkspaceContext();
    addNotification({ title: 'Workspace Created', message: 'New workspace added.', level: 'success' });
  };

  const handleCreateEnvironment = async () => {
    if (!newEnvName.trim()) return;
    await api.createEnvironment({
      workspaceId: activeWorkspaceId,
      name: newEnvName.trim(),
      baseUrl: newEnvBaseUrl.trim(),
      variables: {},
      isActive: true,
    });
    setNewEnvName('');
    setNewEnvBaseUrl('');
    await refreshWorkspaceContext();
    addNotification({ title: 'Environment Created', message: 'New environment activated.', level: 'success' });
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="text-xl font-semibold text-[#E6EDF3]">Platform Settings</h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Configure SSRF network guardrails, response size caps, workspaces, environments, and Demo Mode data.
        </p>
      </div>

      {/* Security & SSRF Guardrails */}
      <div className="bg-[#101318] border border-[#1F2631] rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-[#1F2631] pb-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#E6EDF3]">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>SSRF &amp; Execution Guardrails</span>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveSecurity()}
            disabled={savingSec}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-[#06120C] bg-emerald-400 rounded-md hover:bg-emerald-300 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingSec ? 'Saving...' : 'Save Guardrails'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <label className="flex items-start gap-3 p-3 bg-[#0B0E13] border border-[#1F2631] rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={blockPrivate}
              onChange={(e) => setBlockPrivate(e.target.checked)}
              className="mt-0.5 accent-emerald-400"
            />
            <div>
              <div className="font-medium text-[#E6EDF3]">Block Private, Loopback &amp; Internal Networks</div>
              <p className="text-slate-400 mt-0.5">
                Blocks localhost, RFC 1918 private subnets, and DNS rebinding into private IPs. Cloud metadata (169.254.169.254) is always blocked unconditionally.
              </p>
            </div>
          </label>

          <label className="flex items-start gap-3 p-3 bg-[#0B0E13] border border-[#1F2631] rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={redactSecrets}
              onChange={(e) => setRedactSecrets(e.target.checked)}
              className="mt-0.5 accent-emerald-400"
            />
            <div>
              <div className="font-medium text-[#E6EDF3]">Redact Sensitive Headers in Logs &amp; Storage</div>
              <p className="text-slate-400 mt-0.5">
                Masks Authorization, Cookie, Set-Cookie, and X-API-Key headers before persisting execution records.
              </p>
            </div>
          </label>

          <div>
            <label className="block text-slate-400 mb-1">Default Request Timeout (ms)</label>
            <input
              type="number"
              min={500}
              max={30000}
              step={500}
              value={defaultTimeoutMs}
              onChange={(e) => setDefaultTimeoutMs(Number(e.target.value))}
              className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">
              Max Response Body Size ({formatBytes(maxResponseBytes)})
            </label>
            <input
              type="number"
              min={16384}
              max={10485760}
              step={65536}
              value={maxResponseBytes}
              onChange={(e) => setMaxResponseBytes(Number(e.target.value))}
              className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs text-slate-400 mb-1">
            Approved Public Test Hosts Allowlist (optional, one hostname per line)
          </label>
          <textarea
            rows={3}
            value={approvedHostsText}
            onChange={(e) => setApprovedHostsText(e.target.value)}
            placeholder="httpbin.org&#10;jsonplaceholder.typicode.com"
            className="w-full p-2.5 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
          />
        </div>
      </div>

      {/* Workspaces & Environments */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#101318] border border-[#1F2631] rounded-lg p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#E6EDF3]">Create Workspace</h2>
          <div className="flex gap-2">
            <input
              type="text"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="e.g. Payments API Team"
              className="flex-1 px-3 py-2 text-xs bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
            />
            <button
              type="button"
              onClick={() => void handleCreateWorkspace()}
              className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium bg-[#171C24] border border-[#2A3441] rounded text-[#E6EDF3] hover:bg-[#1E2530]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create</span>
            </button>
          </div>
        </div>

        <div className="bg-[#101318] border border-[#1F2631] rounded-lg p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#E6EDF3]">
            Add Environment ({environments.length} in workspace)
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              value={newEnvName}
              onChange={(e) => setNewEnvName(e.target.value)}
              placeholder="Env name (e.g. Staging)"
              className="px-3 py-2 text-xs bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
            />
            <input
              type="text"
              value={newEnvBaseUrl}
              onChange={(e) => setNewEnvBaseUrl(e.target.value)}
              placeholder="https://api.example.com"
              className="px-3 py-2 text-xs font-mono bg-[#0B0E13] border border-[#222A35] rounded text-[#E6EDF3]"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleCreateEnvironment()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-[#171C24] border border-[#2A3441] rounded text-[#E6EDF3] hover:bg-[#1E2530]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create &amp; Activate Environment</span>
          </button>
        </div>
      </div>

      {/* Demo Data Controls */}
      <div className="bg-[#101318] border border-[#1F2631] rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#E6EDF3]">
            <Database className="w-4 h-4 text-amber-400" />
            <span>Demo Mode Dataset</span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Simulated collections and runs are tagged separately in SQLite and never mixed silently with live executions.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {hasDemoData ? (
            <button
              type="button"
              onClick={() => void disableDemoMode()}
              className="px-4 py-2 text-xs font-medium bg-rose-500/15 border border-rose-500/40 text-rose-300 rounded-md hover:bg-rose-500/25"
            >
              Clear Simulated Demo Data
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void enableDemoMode()}
              className="px-4 py-2 text-xs font-semibold text-[#06120C] bg-emerald-400 rounded-md hover:bg-emerald-300"
            >
              Load Simulated Demo Data
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
