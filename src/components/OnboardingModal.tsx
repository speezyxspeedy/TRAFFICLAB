import { useState } from 'react';
import { Activity, ArrowRight, Database, ShieldCheck, Terminal } from 'lucide-react';
import { useAppContext } from '../context/AppContext';

export function OnboardingModal() {
  const { showOnboarding, enableDemoMode, dismissOnboarding } = useAppContext();
  const [busy, setBusy] = useState(false);

  if (!showOnboarding) return null;

  const handleEnterDemo = async () => {
    setBusy(true);
    try {
      await enableDemoMode();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div className="w-full max-w-2xl bg-[#101318] border border-[#232B36] rounded-xl overflow-hidden">
        <div className="p-6 border-b border-[#1F2631]">
          <div className="flex items-center gap-2.5 text-emerald-400 text-xs font-mono mb-2">
            <Terminal className="w-4 h-4" />
            <span>TRAFFICLAB PLATFORM INITIALIZATION</span>
          </div>
          <h2 id="onboarding-title" className="text-xl font-semibold text-[#E6EDF3] text-balance">
            Welcome to TRAFFICLAB
          </h2>
          <p className="mt-2 text-sm text-slate-400 leading-relaxed">
            Import HTTP collections, replay authorized API traffic, execute bounded load bursts, compare JSON responses, and export performance reports backed by local SQLite storage.
          </p>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-4 border-b border-[#1F2631]">
          <div className="p-4 bg-[#0B0E13] border border-[#1F2631] rounded-lg">
            <ShieldCheck className="w-4 h-4 text-emerald-400 mb-2" />
            <div className="text-sm font-medium text-[#E6EDF3]">SSRF &amp; Rate Guardrails</div>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Private networks, link-local metadata, and captured auth tokens are blocked or stripped by default.
            </p>
          </div>
          <div className="p-4 bg-[#0B0E13] border border-[#1F2631] rounded-lg">
            <Activity className="w-4 h-4 text-cyan-400 mb-2" />
            <div className="text-sm font-medium text-[#E6EDF3]">Live WebSocket Stream</div>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Monitor real-time replay progress, latency percentiles, and pause or cancel runs instantly.
            </p>
          </div>
          <div className="p-4 bg-[#0B0E13] border border-[#1F2631] rounded-lg">
            <Database className="w-4 h-4 text-emerald-400 mb-2" />
            <div className="text-sm font-medium text-[#E6EDF3]">SQLite Persistence</div>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              Every request, collection, execution, and test report is persisted locally with clear demo separation.
            </p>
          </div>
        </div>

        <div className="p-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-[#0D1015]">
          <button
            type="button"
            onClick={dismissOnboarding}
            disabled={busy}
            className="px-4 py-2.5 text-sm font-medium text-slate-300 border border-[#2A3441] rounded-lg hover:bg-[#171C24] transition-colors whitespace-nowrap"
          >
            Start with Empty Live Workspace
          </button>
          <button
            type="button"
            onClick={handleEnterDemo}
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#06120C] bg-emerald-400 rounded-lg hover:bg-emerald-300 transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            <span>{busy ? 'Loading Demo Dataset...' : 'Enter Demo Mode (Simulated Data)'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
