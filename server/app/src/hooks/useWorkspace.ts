import { useCallback, useEffect, useState } from 'react';
import {
  fetchAuthState,
  fetchWorkspaceActivity,
  fetchWorkspaceSnapshot,
  logoutWorkspaceOwner,
} from '../services/workspaceService';
import type {
  ActivityItem,
  Agent,
  Project,
  Task,
  WebhookLog,
  Workspace,
  WorkspaceUser,
} from '../types/workspace';

export interface ToastNotice {
  id: string;
  tone: 'info' | 'success' | 'error';
  message: string;
}

export function useWorkspace() {
  const [user, setUser] = useState<WorkspaceUser | null>(null);
  const [initialized, setInitialized] = useState(true);
  const [authReady, setAuthReady] = useState(false);

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLog[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [relayConnected, setRelayConnected] = useState(false);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const pushToast = useCallback((message: string, tone: ToastNotice['tone'] = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const state = await fetchAuthState();
      setInitialized(state.initialized);
      setUser(state.authenticated ? state.user : null);
      if (!state.authenticated) {
        setWorkspaces([]);
        setProjects([]);
        setAgents([]);
        setTasks([]);
        setWebhookLogs([]);
        setActivity([]);
        setLastSyncedAt(null);
        setLoadingData(false);
        setRelayConnected(false);
      }
    } catch {
      setUser(null);
      setRelayConnected(false);
      setLoadingData(false);
    } finally {
      setAuthReady(true);
    }
  }, []);

  const refreshWorkspace = useCallback(async (silent = true) => {
    if (!silent) setLoadingData(true);
    setSyncing(true);
    try {
      const [snapshotResult, activityResult] = await Promise.allSettled([
        fetchWorkspaceSnapshot(),
        fetchWorkspaceActivity(),
      ]);

      if (snapshotResult.status === 'fulfilled') {
        const snap = snapshotResult.value;
        setWorkspaces(Array.isArray(snap.workspaces) ? snap.workspaces : []);
        setProjects(snap.projects);
        setAgents(snap.agents);
        setTasks(snap.tasks);
        setWebhookLogs(snap.webhookLogs);
        setRelayConnected(true);
        setLastSyncedAt(new Date());
      } else {
        setRelayConnected(false);
        const err = snapshotResult.reason;
        if (err instanceof Error && err.message.includes('401')) {
          setUser(null);
        }
      }

      if (activityResult.status === 'fulfilled') {
        setActivity(activityResult.value);
      }
    } finally {
      setLoadingData(false);
      setSyncing(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      await logoutWorkspaceOwner();
    } finally {
      setUser(null);
      setWorkspaces([]);
      setProjects([]);
      setAgents([]);
      setTasks([]);
      setWebhookLogs([]);
      setActivity([]);
      setLastSyncedAt(null);
      setRelayConnected(false);
    }
  }, []);

  // 1. Check owner session on boot
  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  // 2. Fetch D1 workspace snapshot and poll every 6s while tab is visible
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;
    void refreshWorkspace(false);

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshWorkspace(true);
      }
    }, 6000);

    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshWorkspace(true);
      }
    };
    document.addEventListener('visibilitychange', onFocus);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [authReady, uid, refreshWorkspace]);

  return {
    user,
    initialized,
    authReady,
    workspaces,
    projects,
    agents,
    tasks,
    webhookLogs,
    activity,
    loadingData,
    syncing,
    lastSyncedAt,
    relayConnected,
    toasts,
    pushToast,
    dismissToast,
    refreshAuth,
    refreshWorkspace,
    signOut: handleSignOut,
  };
}
