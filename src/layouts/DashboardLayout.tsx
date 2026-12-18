import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  ChevronDown,
  FileText,
  Gauge,
  GitCompare,
  History,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Search,
  Send,
  Settings,
  User,
} from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { CommandSearchModal } from '../components/CommandSearchModal';
import { OnboardingModal } from '../components/OnboardingModal';
import { formatTimestamp } from '../utils/format';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/explorer', label: 'Request Explorer', icon: Send },
  { to: '/replay', label: 'Traffic Replay', icon: Play },
  { to: '/load-testing', label: 'Load Testing', icon: Gauge },
  { to: '/diff', label: 'Response Diff', icon: GitCompare },
  { to: '/analytics', label: 'Endpoint Analytics', icon: BarChart3 },
  { to: '/history', label: 'Test History', icon: History },
  { to: '/reports', label: 'Reports', icon: FileText },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function DashboardLayout() {
  const {
    workspaces,
    activeWorkspaceId,
    setActiveWorkspaceId,
    environments,
    activeEnvironment,
    activateEnvironment,
    includeDemoData,
    setIncludeDemoData,
    hasDemoData,
    enableDemoMode,
    disableDemoMode,
    wsConnected,
    notifications,
    markAllNotificationsRead,
    clearNotifications,
  } = useAppContext();

  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const activeRoute = NAV_ITEMS.find((item) =>
    item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to)
  );

  return (
    <div className="min-h-screen flex bg-[#090B0E] text-[#E6EDF3]">
      <OnboardingModal />
      <CommandSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />

      {/* Collapsible Left Sidebar */}
      <aside
        className={`shrink-0 border-r border-[#1F2631] bg-[#0D1015] flex flex-col transition-all duration-150 ${
          collapsed ? 'w-[64px]' : 'w-[244px]'
        }`}
      >
        <div className="h-14 px-4 border-b border-[#1F2631] flex items-center justify-between gap-2">
          {!collapsed && (
            <span className="font-display text-base font-bold tracking-tight text-[#E6EDF3] whitespace-nowrap">
              TRAFFICLAB
            </span>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 text-slate-400 hover:text-[#E6EDF3] hover:bg-[#171C24] rounded-md transition-colors"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 py-3 px-2.5 space-y-1 overflow-y-auto" aria-label="Main Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#151B24] text-emerald-400 border border-[#243040]'
                      : 'text-slate-400 hover:text-[#E6EDF3] hover:bg-[#13171E] border border-transparent'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>

        {!collapsed && (
          <div className="p-3 border-t border-[#1F2631] text-xs text-slate-400 space-y-2">
            <div className="flex items-center justify-between">
              <span>Live Stream</span>
              <span className={`font-mono ${wsConnected ? 'text-emerald-400' : 'text-amber-400'}`}>
                {wsConnected ? 'WS Connected' : 'Reconnecting'}
              </span>
            </div>
            {hasDemoData && (
              <div className="flex items-center justify-between pt-1 border-t border-[#1A2029]">
                <span className="text-amber-400">Simulated Data</span>
                <button
                  type="button"
                  onClick={() => setIncludeDemoData(!includeDemoData)}
                  className="text-xs font-mono text-slate-300 hover:text-white underline"
                >
                  {includeDemoData ? 'Shown' : 'Hidden'}
                </button>
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Navigation Bar */}
        <header className="h-14 px-5 border-b border-[#1F2631] bg-[#0D1015] flex items-center justify-between gap-4 shrink-0">
          {/* Left: Workspace & Environment Selectors + Context */}
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <label htmlFor="workspace-select" className="text-xs text-slate-500 hidden sm:inline whitespace-nowrap">
                Workspace
              </label>
              <div className="relative">
                <select
                  id="workspace-select"
                  value={activeWorkspaceId}
                  onChange={(e) => setActiveWorkspaceId(e.target.value)}
                  className="appearance-none bg-[#12161D] border border-[#222A35] rounded-md pl-3 pr-7 py-1.5 text-xs font-medium text-[#E6EDF3] focus:outline-none focus:border-emerald-500/60"
                >
                  {workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            <span className="text-slate-700 hidden md:inline" aria-hidden="true">
              /
            </span>

            <div className="hidden md:flex items-center gap-2">
              <label htmlFor="env-select" className="text-xs text-slate-500 whitespace-nowrap">
                Environment
              </label>
              <div className="relative">
                <select
                  id="env-select"
                  value={activeEnvironment?.id ?? ''}
                  onChange={(e) => void activateEnvironment(e.target.value)}
                  className="appearance-none bg-[#12161D] border border-[#222A35] rounded-md pl-3 pr-7 py-1.5 text-xs font-mono text-cyan-300 focus:outline-none focus:border-cyan-500/60"
                >
                  {environments.map((env) => (
                    <option key={env.id} value={env.id}>
                      {env.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            <span className="text-slate-700 hidden xl:inline" aria-hidden="true">
              ·
            </span>
            <span className="hidden xl:inline text-xs font-medium text-slate-400 whitespace-nowrap">
              {activeRoute?.label ?? 'Console'}
            </span>
          </div>

          {/* Right: Global Search, Notifications, Profile Menu */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 px-3 py-1.5 bg-[#12161D] border border-[#222A35] rounded-md text-xs text-slate-400 hover:text-[#E6EDF3] hover:border-[#2F3A48] transition-colors whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden md:inline font-mono text-[11px] text-slate-500 ml-1">⌘K</kbd>
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  setProfileOpen(false);
                }}
                className="relative p-2 bg-[#12161D] border border-[#222A35] rounded-md text-slate-400 hover:text-[#E6EDF3] transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-emerald-400 text-[#06120C] text-[10px] font-bold rounded-full flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-[#101318] border border-[#232B36] rounded-xl z-40 overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-[#1F2631] flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#E6EDF3]">Notifications</span>
                    <div className="flex items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="text-cyan-400 hover:text-cyan-300"
                      >
                        Mark read
                      </button>
                      <button
                        type="button"
                        onClick={clearNotifications}
                        className="text-slate-400 hover:text-slate-200"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#1F2631]">
                    {notifications.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        No recent alerts or test notifications.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div key={n.id} className={`p-3 text-xs ${n.read ? 'opacity-70' : 'bg-[#141922]'}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[#E6EDF3]">{n.title}</span>
                            <span className="text-[11px] text-slate-500 font-mono">
                              {formatTimestamp(n.timestamp)}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-400">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((o) => !o);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 bg-[#12161D] border border-[#222A35] rounded-md text-xs text-slate-300 hover:text-white transition-colors whitespace-nowrap"
              >
                <User className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden sm:inline">Operator</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-60 bg-[#101318] border border-[#232B36] rounded-xl z-40 p-2 space-y-1 text-xs">
                  <div className="px-2.5 py-2 border-b border-[#1F2631]">
                    <div className="font-medium text-[#E6EDF3]">Performance Engineer</div>
                    <div className="text-slate-500 font-mono mt-0.5">Local SQLite Session</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      void (hasDemoData ? disableDemoMode() : enableDemoMode());
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#171C24] text-slate-300 flex items-center justify-between"
                  >
                    <span>{hasDemoData ? 'Clear Simulated Demo Data' : 'Load Demo Mode Dataset'}</span>
                    <Activity className="w-3.5 h-3.5 text-amber-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate('/settings');
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[#171C24] text-slate-300 flex items-center justify-between"
                  >
                    <span>Security &amp; Engine Settings</span>
                    <Settings className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 min-w-0 p-5 lg:p-6 overflow-x-hidden">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
