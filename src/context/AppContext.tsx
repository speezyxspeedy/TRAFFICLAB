import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../services/api';
import { useTrafficWebSocket } from '../hooks/useWebSocket';
import {
  AppNotification,
  EngineLimits,
  Environment,
  Workspace,
  WsEventMessage,
} from '../types';

interface AppContextValue {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  setActiveWorkspaceId: (id: string) => void;
  environments: Environment[];
  activeEnvironment: Environment | null;
  activateEnvironment: (envId: string) => Promise<void>;
  includeDemoData: boolean;
  setIncludeDemoData: (val: boolean) => void;
  hasDemoData: boolean;
  enableDemoMode: () => Promise<void>;
  disableDemoMode: () => Promise<void>;
  showOnboarding: boolean;
  dismissOnboarding: () => void;
  limits: EngineLimits | null;
  wsConnected: boolean;
  lastWsEvent: WsEventMessage | null;
  notifications: AppNotification[];
  addNotification: (n: Omit<AppNotification, 'id' | 'timestamp' | 'read'>) => void;
  markAllNotificationsRead: () => void;
  clearNotifications: () => void;
  refreshWorkspaceContext: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const ONBOARDING_KEY = 'trafficlab_onboarded_v1';

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('ws-default');
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [includeDemoData, setIncludeDemoData] = useState<boolean>(true);
  const [hasDemoData, setHasDemoData] = useState<boolean>(false);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);
  const [limits, setLimits] = useState<EngineLimits | null>(null);
  const [lastWsEvent, setLastWsEvent] = useState<WsEventMessage | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const addNotification = useCallback((n: Omit<AppNotification, 'id' | 'timestamp' | 'read'>) => {
    setNotifications((prev) => [
      {
        ...n,
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        read: false,
      },
      ...prev.slice(0, 29),
    ]);
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const handleWsEvent = useCallback(
    (evt: WsEventMessage) => {
      setLastWsEvent(evt);
      if (evt.type === 'test:completed') {
        const run = evt.data.run as { name?: string; status?: string } | undefined;
        addNotification({
          title: 'Test Run Finished',
          message: `${run?.name ?? 'Execution'} ended with status ${run?.status ?? 'completed'}.`,
          level: run?.status === 'failed' ? 'error' : 'success',
        });
      }
    },
    [addNotification]
  );

  const { connected: wsConnected } = useTrafficWebSocket(handleWsEvent);

  const refreshWorkspaceContext = useCallback(async () => {
    try {
      const [wsList, envList, lim, overview] = await Promise.all([
        api.listWorkspaces(),
        api.listEnvironments(activeWorkspaceId),
        api.getLimits(),
        api.getOverviewAnalytics(activeWorkspaceId, true),
      ]);
      setWorkspaces(wsList);
      setEnvironments(envList);
      setLimits(lim);
      setHasDemoData(overview.summary.hasDemoData);

      const onboarded = localStorage.getItem(ONBOARDING_KEY);
      if (!onboarded && overview.summary.totalRequests === 0) {
        setShowOnboarding(true);
      }
    } catch (err) {
      console.error('Failed to initialize workspace context:', err);
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    void refreshWorkspaceContext();
  }, [refreshWorkspaceContext]);

  const activateEnvironment = useCallback(
    async (envId: string) => {
      await api.activateEnvironment(envId, activeWorkspaceId);
      const envList = await api.listEnvironments(activeWorkspaceId);
      setEnvironments(envList);
      const activated = envList.find((e) => e.id === envId);
      if (activated) {
        addNotification({
          title: 'Environment Switched',
          message: `Active environment set to ${activated.name} (${activated.base_url || 'No base URL'}).`,
          level: 'info',
        });
      }
    },
    [activeWorkspaceId, addNotification]
  );

  const dismissOnboarding = useCallback(() => {
    localStorage.setItem(ONBOARDING_KEY, 'true');
    setShowOnboarding(false);
  }, []);

  const enableDemoMode = useCallback(async () => {
    await api.seedDemo(activeWorkspaceId);
    setIncludeDemoData(true);
    setHasDemoData(true);
    localStorage.setItem(ONBOARDING_KEY, 'true');
    setShowOnboarding(false);
    await refreshWorkspaceContext();
    addNotification({
      title: 'Demo Mode Active',
      message: 'Loaded simulated API collections and sample test runs (clearly labeled as Simulated).',
      level: 'info',
    });
  }, [activeWorkspaceId, addNotification, refreshWorkspaceContext]);

  const disableDemoMode = useCallback(async () => {
    await api.clearDemo(activeWorkspaceId);
    setHasDemoData(false);
    await refreshWorkspaceContext();
    addNotification({
      title: 'Demo Data Cleared',
      message: 'Removed all simulated collections and simulated test runs from this workspace.',
      level: 'info',
    });
  }, [activeWorkspaceId, addNotification, refreshWorkspaceContext]);

  const activeEnvironment = environments.find((e) => e.is_active === 1) ?? null;

  return (
    <AppContext.Provider
      value={{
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
        showOnboarding,
        dismissOnboarding,
        limits,
        wsConnected,
        lastWsEvent,
        notifications,
        addNotification,
        markAllNotificationsRead,
        clearNotifications,
        refreshWorkspaceContext,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppContext() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppContext must be used inside AppProvider');
  return ctx;
}
