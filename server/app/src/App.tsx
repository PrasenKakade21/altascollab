import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Moon,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sun,
  UserCheck,
  Webhook,
  X,
} from 'lucide-react';
import { useWorkspace } from './hooks/useWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignInView } from './components/SignInView';
import { OverviewView } from './components/OverviewView';
import { ForMeView } from './components/ForMeView';
import { ProjectsView } from './components/ProjectsView';
import { KanbanBoardView } from './components/KanbanBoardView';
import { TaskListView } from './components/TaskListView';
import { AgentsWebhooksView } from './components/AgentsWebhooksView';
import { ProjectModal } from './components/ProjectModal';
import { WorkspaceModal } from './components/WorkspaceModal';
import { Dropdown } from './components/Dropdown';
import { NewTaskModal } from './components/NewTaskModal';
import { TaskDetailDrawer } from './components/TaskDetailDrawer';
import { CommandPalette } from './components/CommandPalette';
import {
  addTaskUpdate,
  createProject,
  createTask,
  createWorkspace,
  deleteProject,
  deleteWorkspace,
  dispatchAgentWebhook,
  exportWorkspaceBackup,
  moveTaskStatus,
  seedSampleWorkspace,
  updateProject,
  updateWorkspace,
} from './services/workspaceService';
import {
  buildRouteUrl,
  parseRoute,
  syncBrowserUrl,
  type ActiveView,
  type AgentsTab,
} from './lib/routing';
import type {
  ActorType,
  Project,
  ProjectStatus,
  Task,
  TaskPriority,
  TaskStatus,
  Workspace,
} from './types/workspace';

type ThemeMode = 'light' | 'charcoal';

const THEME_STORAGE_KEY = 'relaygrid_theme';
const WORKSPACE_STORAGE_KEY = 'altascollab_workspace';

function readInitialWorkspaceId(): string {
  if (typeof window === 'undefined') return 'all';
  try {
    return window.localStorage.getItem(WORKSPACE_STORAGE_KEY) || 'all';
  } catch {
    return 'all';
  }
}

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'charcoal' || saved === 'light') return saved;
  } catch {
    // Ignore storage access errors
  }
  return document.documentElement.dataset.theme === 'charcoal' ? 'charcoal' : 'light';
}

const VIEW_LABELS: Record<ActiveView, string> = {
  overview: 'Overview',
  for_me: 'For Me',
  projects: 'Projects',
  board: 'Kanban Board',
  list: 'Task List',
  agents: 'Agents & Webhooks',
};

const AGENTS_TAB_LABELS: Record<AgentsTab, string> = {
  roster: 'Roster',
  integration: 'API & Simulator',
  logs: 'Delivery Logs',
};

function WorkspaceApp() {
  const {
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
    signOut,
  } = useWorkspace();

  const initialRoute = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseRoute(window.location.pathname, window.location.search)
        : { view: 'overview' as ActiveView, projectRef: null, agentsTab: 'roster' as AgentsTab, taskRef: null },
    []
  );

  const [activeView, setActiveView] = useState<ActiveView>(initialRoute.view);
  const [agentsTab, setAgentsTab] = useState<AgentsTab>(initialRoute.agentsTab);
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(readInitialWorkspaceId);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const pendingProjectRef = useRef<string | null>(initialRoute.projectRef);
  const pendingTaskRef = useRef<string | null>(initialRoute.taskRef);
  const hasNormalizedInitialRef = useRef(false);

  const [projectModalState, setProjectModalState] = useState<{
    open: boolean;
    editing: Project | null;
  }>({ open: false, editing: null });

  const [workspaceModalState, setWorkspaceModalState] = useState<{
    open: boolean;
    editing: Workspace | null;
  }>({ open: false, editing: null });

  const [newTaskModalState, setNewTaskModalState] = useState<{
    open: boolean;
    defaultStatus: TaskStatus;
  }>({ open: false, defaultStatus: 'backlog' });

  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'charcoal' ? 'light' : 'charcoal'));
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(WORKSPACE_STORAGE_KEY, activeWorkspaceId);
    } catch {
      // Ignore storage access errors
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    if (
      activeWorkspaceId !== 'all' &&
      workspaces.length > 0 &&
      !workspaces.some((w) => w.id === activeWorkspaceId)
    ) {
      setActiveWorkspaceId(workspaces.find((w) => w.isDefault)?.id || workspaces[0].id);
    }
  }, [workspaces, activeWorkspaceId]);

  const activeWorkspace = useMemo(
    () => workspaces.find((w) => w.id === activeWorkspaceId) || null,
    [workspaces, activeWorkspaceId]
  );

  const scopedProjects = useMemo(
    () =>
      activeWorkspaceId === 'all'
        ? projects
        : projects.filter((p) => p.workspaceId === activeWorkspaceId),
    [projects, activeWorkspaceId]
  );

  const scopedTasks = useMemo(() => {
    if (activeWorkspaceId === 'all') return tasks;
    const ids = new Set(scopedProjects.map((p) => p.id));
    return tasks.filter((t) => ids.has(t.projectId));
  }, [tasks, scopedProjects, activeWorkspaceId]);

  const scopedAgents = useMemo(
    () =>
      activeWorkspaceId === 'all'
        ? agents
        : agents.filter(
            (a) =>
              !a.allowedWorkspaceIds?.length ||
              a.allowedWorkspaceIds.includes(activeWorkspaceId)
          ),
    [agents, activeWorkspaceId]
  );

  const scopedWebhookLogs = useMemo(() => {
    if (activeWorkspaceId === 'all') return webhookLogs;
    const ids = new Set(scopedAgents.map((a) => a.id));
    return webhookLogs.filter((l) => ids.has(l.agentId));
  }, [webhookLogs, scopedAgents, activeWorkspaceId]);

  const activeProject = useMemo(
    () => scopedProjects.find((p) => p.id === selectedProjectId) || null,
    [scopedProjects, selectedProjectId]
  );

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) || null,
    [tasks, selectedTaskId]
  );

  const resolveProjectRef = useCallback(
    (ref: string | null): string => {
      if (!ref) return 'all';
      const lower = ref.toLowerCase();
      const match =
        projects.find((p) => p.key.toLowerCase() === lower) ||
        projects.find((p) => p.id === ref);
      return match ? match.id : 'all';
    },
    [projects]
  );

  const resolveTaskRef = useCallback(
    (ref: string | null): string | null => {
      if (!ref) return null;
      const lower = ref.toLowerCase();
      const match =
        tasks.find((t) => t.taskKey.toLowerCase() === lower) ||
        tasks.find((t) => t.id === ref);
      return match ? match.id : null;
    },
    [tasks]
  );

  // Resolve initial URL project/task refs once workspace data loads
  useEffect(() => {
    if (loadingData) return;

    let changed = false;
    if (pendingProjectRef.current && projects.length > 0) {
      const resolvedProj = resolveProjectRef(pendingProjectRef.current);
      if (resolvedProj !== 'all') {
        setSelectedProjectId(resolvedProj);
        changed = true;
      }
      pendingProjectRef.current = null;
    } else if (pendingProjectRef.current && projects.length === 0) {
      pendingProjectRef.current = null;
    }

    if (pendingTaskRef.current && tasks.length > 0) {
      const resolvedTask = resolveTaskRef(pendingTaskRef.current);
      if (resolvedTask) {
        setSelectedTaskId(resolvedTask);
        changed = true;
      }
      pendingTaskRef.current = null;
    } else if (pendingTaskRef.current && tasks.length === 0) {
      pendingTaskRef.current = null;
    }

    if (!hasNormalizedInitialRef.current && !pendingProjectRef.current && !pendingTaskRef.current) {
      hasNormalizedInitialRef.current = true;
      if (window.location.pathname === '/' || changed) {
        const proj = projects.find((p) => p.id === selectedProjectId) || null;
        const t = tasks.find((item) => item.id === selectedTaskId) || null;
        syncBrowserUrl(
          buildRouteUrl({
            view: activeView,
            projectKey: proj?.key || null,
            agentsTab,
            taskKey: t?.taskKey || null,
          }),
          true
        );
      }
    }
  }, [
    loadingData,
    projects,
    tasks,
    resolveProjectRef,
    resolveTaskRef,
    activeView,
    agentsTab,
    selectedProjectId,
    selectedTaskId,
  ]);

  // Listen to browser Back / Forward navigation
  useEffect(() => {
    const onPopState = () => {
      const parsed = parseRoute(window.location.pathname, window.location.search);
      setActiveView(parsed.view);
      setAgentsTab(parsed.agentsTab);
      setSelectedProjectId(resolveProjectRef(parsed.projectRef));
      setSelectedTaskId(resolveTaskRef(parsed.taskRef));
      pendingProjectRef.current = null;
      pendingTaskRef.current = null;
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [resolveProjectRef, resolveTaskRef]);

  // Push URL updates on state changes (after initial load settles)
  useEffect(() => {
    if (loadingData || !hasNormalizedInitialRef.current) return;
    if (pendingProjectRef.current || pendingTaskRef.current) return;

    const url = buildRouteUrl({
      view: activeView,
      projectKey: activeProject?.key || null,
      agentsTab,
      taskKey: selectedTask?.taskKey || null,
    });
    syncBrowserUrl(url, false);
  }, [loadingData, activeView, activeProject?.key, agentsTab, selectedTask?.taskKey]);

  // Update document title dynamically
  useEffect(() => {
    const base = 'AltasCollab';
    if (selectedTask) {
      document.title = `${selectedTask.taskKey} · ${base}`;
    } else if (activeView === 'agents') {
      const tabLabel =
        agentsTab === 'integration'
          ? 'API & Webhooks'
          : agentsTab === 'logs'
            ? 'Webhook Logs'
            : 'Agents';
      document.title = `${tabLabel} · ${base}`;
    } else if (activeProject) {
      document.title = `${activeProject.name} · ${VIEW_LABELS[activeView]} · ${base}`;
    } else {
      document.title = `${VIEW_LABELS[activeView]} · ${base}`;
    }
  }, [activeView, activeProject, agentsTab, selectedTask]);

  const openNewTaskFlow = useCallback(
    (defaultStatus: TaskStatus = 'backlog') => {
      if (projects.filter((p) => p.status !== 'archived').length === 0) {
        setProjectModalState({ open: true, editing: null });
      } else {
        setNewTaskModalState({ open: true, defaultStatus });
      }
    },
    [projects]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    if (!user) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
        } else if (newTaskModalState.open) {
          setNewTaskModalState({ open: false, defaultStatus: 'backlog' });
        } else if (projectModalState.open) {
          setProjectModalState({ open: false, editing: null });
        } else if (mobileNavOpen) {
          setMobileNavOpen(false);
        } else if (selectedTaskId) {
          setSelectedTaskId(null);
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const tagName = target?.tagName;
      if (
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (commandPaletteOpen || projectModalState.open || newTaskModalState.open) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'n') {
        e.preventDefault();
        openNewTaskFlow('backlog');
      } else if (key === '1') {
        e.preventDefault();
        setActiveView('overview');
      } else if (key === '2') {
        e.preventDefault();
        setActiveView('for_me');
      } else if (key === '3') {
        e.preventDefault();
        setActiveView('board');
      } else if (key === '4') {
        e.preventDefault();
        setActiveView('list');
      } else if (key === '5') {
        e.preventDefault();
        setActiveView('agents');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    user,
    commandPaletteOpen,
    newTaskModalState.open,
    projectModalState.open,
    mobileNavOpen,
    selectedTaskId,
    openNewTaskFlow,
  ]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-neutral-950 flex items-center justify-center p-6">
        <div className="w-64 space-y-3">
          <div className="h-5 w-28 bg-slate-200 dark:bg-neutral-800 rounded animate-pulse mx-auto" />
          <div className="h-2 w-full bg-slate-200 dark:bg-neutral-800 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <SignInView
        initialized={initialized}
        onAuthenticated={refreshAuth}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  const ownerName = user.displayName || user.email?.split('@')[0] || 'Workspace Owner';

  const handleSaveWorkspace = async (data: {
    name: string;
    description: string;
    color: string;
  }) => {
    if (workspaceModalState.editing) {
      await updateWorkspace(workspaceModalState.editing.id, data);
      await refreshWorkspace(true);
      pushToast(`Updated workspace "${data.name}"`, 'success');
    } else {
      const res = await createWorkspace(data);
      await refreshWorkspace(true);
      setActiveWorkspaceId(res.workspaceId);
      setSelectedProjectId('all');
      pushToast(`Created workspace "${data.name}"`, 'success');
    }
  };

  const handleDeleteWorkspace = async (workspaceId: string) => {
    const target = workspaces.find((w) => w.id === workspaceId);
    await deleteWorkspace(workspaceId);
    if (activeWorkspaceId === workspaceId) {
      setActiveWorkspaceId('all');
    }
    setSelectedProjectId('all');
    await refreshWorkspace(true);
    pushToast(`Deleted workspace "${target?.name || 'Workspace'}"`, 'success');
  };

  const handleSaveProject = async (data: {
    name: string;
    key: string;
    description: string;
    status: ProjectStatus;
    workspaceId?: string;
  }) => {
    if (projectModalState.editing) {
      await updateProject(projectModalState.editing.id, {
        name: data.name,
        description: data.description,
        status: data.status,
        workspaceId: data.workspaceId,
      });
      await refreshWorkspace(true);
      pushToast(`Updated project "${data.name}"`, 'success');
    } else {
      const newId = await createProject(user.uid, {
        name: data.name,
        key: data.key,
        description: data.description,
        workspaceId: data.workspaceId,
      });
      await refreshWorkspace(true);
      setSelectedProjectId(newId);
      setActiveView('board');
      pushToast(`Created project "${data.name}"`, 'success');
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    const target = projects.find((p) => p.id === projectId);
    await deleteProject(projectId);
    if (selectedProjectId === projectId) {
      setSelectedProjectId('all');
    }
    if (selectedTask && selectedTask.projectId === projectId) {
      setSelectedTaskId(null);
    }
    await refreshWorkspace(true);
    pushToast(`Deleted project "${target?.name || 'Project'}"`, 'success');
  };

  const handleExportBackup = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const backup = await exportWorkspaceBackup();
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `altascollab-backup-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      pushToast('Workspace backup exported as JSON', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to export backup.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleManualRefresh = async () => {
    await refreshWorkspace(true);
  };

  const syncedTimeLabel = lastSyncedAt
    ? new Intl.DateTimeFormat('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(lastSyncedAt)
    : null;

  const handleCreateTask = async (data: {
    projectId: string;
    title: string;
    description: string;
    guideMd?: string;
    status: TaskStatus;
    priority: TaskPriority;
    assigneeType: ActorType;
    assigneeId: string;
    assigneeName: string;
    dueDate: string;
    tags?: string[];
    dispatchWebhook: boolean;
  }) => {
    const project = projects.find((p) => p.id === data.projectId);
    if (!project) throw new Error('Selected project not found.');

    const created = await createTask(user.uid, project, data);
    await refreshWorkspace(true);
    pushToast(`Created ${created.taskKey}`, 'success');

    if (data.dispatchWebhook && data.assigneeType === 'agent') {
      const targetAgent = agents.find((a) => a.id === data.assigneeId);
      if (targetAgent && targetAgent.webhookUrl) {
        try {
          const res = await dispatchAgentWebhook(user, targetAgent, 'task.assigned', {
            taskId: created.taskId,
            taskKey: created.taskKey,
            projectId: project.id,
            projectName: project.name,
            title: data.title,
            description: data.description,
            status: data.status,
            priority: data.priority,
            dueDate: data.dueDate,
            ...(data.tags?.length ? { tags: data.tags } : {}),
          });
          if (res.success) {
            pushToast(`Dispatched task.assigned webhook to ${targetAgent.name}`, 'info');
          } else {
            pushToast(res.error || `Webhook to ${targetAgent.name} failed`, 'error');
          }
        } catch (err) {
          pushToast(
            err instanceof Error ? err.message : 'Failed to dispatch assignment webhook',
            'error'
          );
        }
      }
    }
  };

  const handleMoveTask = async (task: Task, nextStatus: TaskStatus) => {
    try {
      await moveTaskStatus(task, nextStatus);
      await addTaskUpdate(user.uid, task.id, {
        authorType: 'human',
        authorId: user.uid,
        authorName: ownerName,
        kind: 'status_change',
        message: `Moved from ${task.status.replace('_', ' ')} to ${nextStatus.replace('_', ' ')}.`,
      });
      await refreshWorkspace(true);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to move task.', 'error');
    }
  };

  const handleSeedSample = async () => {
    setSeeding(true);
    try {
      await seedSampleWorkspace(user);
      await refreshWorkspace(true);
      pushToast('Sample projects, AI agents, and tasks loaded', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to load sample workspace.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const forMeOpenCount = scopedTasks.filter(
    (t) => t.assigneeType === 'human' && t.status !== 'done'
  ).length;

  const navItems: {
    id: ActiveView;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'for_me', label: 'For Me', icon: UserCheck, badge: forMeOpenCount },
    { id: 'board', label: 'Kanban Board', icon: FolderKanban },
    { id: 'list', label: 'Task List', icon: ListChecks },
    { id: 'agents', label: 'Agents & Webhooks', icon: Webhook },
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-neutral-900 border-r border-slate-200 dark:border-neutral-800 w-64">
      <div className="h-15 px-5 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
        <span className="inline-flex items-center gap-2 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-neutral-100 whitespace-nowrap">
          <svg
            width="22"
            height="22"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="32" height="32" rx="7" fill="#171717" />
            <rect x="6" y="6" width="8.5" height="8.5" rx="2" fill="#F5F5F5" />
            <rect x="17.5" y="6" width="8.5" height="8.5" rx="2" fill="#2563EB" />
            <rect x="6" y="17.5" width="8.5" height="8.5" rx="2" fill="#525252" />
            <rect x="17.5" y="17.5" width="8.5" height="8.5" rx="2" fill="#F5F5F5" />
            <path d="M14.5 10.25H17.5M21.75 14.5V17.5M14.5 21.75H17.5" stroke="#60A5FA" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          AltasCollab
        </span>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Workspace Switcher */}
      <div className="shrink-0 px-3 pt-3 pb-2 border-b border-slate-200 dark:border-neutral-800">
        <div className="flex items-center gap-1.5">
          <Dropdown
            value={activeWorkspaceId}
            size="xs"
            className="flex-1 min-w-0"
            ariaLabel="Active Workspace"
            onChange={(val) => {
              setActiveWorkspaceId(val);
              setSelectedProjectId('all');
            }}
            options={[
              {
                value: 'all',
                label: 'All Workspaces',
                meta: String(projects.length),
              },
              ...workspaces.map((ws) => ({
                value: ws.id,
                label: ws.name,
                dotColor: ws.color,
                meta: String(projects.filter((p) => p.workspaceId === ws.id).length),
              })),
            ]}
          />
          {activeWorkspace && (
            <button
              type="button"
              onClick={() => setWorkspaceModalState({ open: true, editing: activeWorkspace })}
              title={`Edit ${activeWorkspace.name}`}
              aria-label={`Edit ${activeWorkspace.name}`}
              className="p-1.5 text-slate-400 hover:text-slate-800 dark:text-neutral-500 dark:hover:text-neutral-200 border border-slate-200 dark:border-neutral-700 rounded-md transition-colors cursor-pointer shrink-0"
            >
              <Pencil className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setWorkspaceModalState({ open: true, editing: null })}
            title="New workspace"
            aria-label="New workspace"
            className="p-1.5 text-slate-400 hover:text-blue-600 dark:text-neutral-500 dark:hover:text-neutral-200 border border-slate-200 dark:border-neutral-700 rounded-md transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Locked Primary Navigation */}
      <nav aria-label="Primary" className="shrink-0 px-3 pt-4 pb-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveView(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-blue-50 text-blue-700 dark:bg-neutral-800 dark:text-neutral-100'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800/70'
              }`}
            >
              <span className="inline-flex items-center gap-2.5 min-w-0">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span
                  className={`font-mono tabular-nums text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${
                    active
                      ? 'bg-blue-100 text-blue-700 dark:bg-neutral-700 dark:text-neutral-100'
                      : 'bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-400 dark:border-blue-500/30'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Locked Projects Header */}
      <div className="shrink-0 px-3 pt-3 pb-1.5 border-t border-slate-200 dark:border-neutral-800 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setSelectedProjectId('all');
            setActiveView('projects');
            setMobileNavOpen(false);
          }}
          className="px-3 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 transition-colors cursor-pointer"
        >
          Projects
        </button>
        <button
          type="button"
          onClick={() => {
            setProjectModalState({ open: true, editing: null });
            setMobileNavOpen(false);
          }}
          aria-label="Create project"
          className="p-1 text-slate-500 hover:text-blue-600 dark:text-neutral-400 dark:hover:text-neutral-100 rounded cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable Projects List */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3">
        <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setSelectedProjectId('all');
                setActiveView('projects');
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                activeView === 'projects' || selectedProjectId === 'all'
                  ? 'bg-slate-100 text-slate-900 dark:bg-neutral-800 dark:text-neutral-100'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800/60'
              }`}
            >
              <span className="truncate">All Projects</span>
              <span className="font-mono tabular-nums text-slate-400 dark:text-neutral-500">{scopedTasks.length}</span>
            </button>

            {scopedProjects.map((prj) => {
              const count = scopedTasks.filter((t) => t.projectId === prj.id).length;
              const isSelected = selectedProjectId === prj.id;
              return (
                <div
                  key={prj.id}
                  className={`group flex items-center justify-between rounded-md transition-colors ${
                    isSelected
                      ? 'bg-slate-100 text-slate-900 dark:bg-neutral-800 dark:text-neutral-100'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-neutral-400 dark:hover:bg-neutral-800/60 dark:hover:text-neutral-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProjectId(prj.id);
                      if (activeView === 'agents') setActiveView('board');
                      setMobileNavOpen(false);
                    }}
                    className="flex-1 flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium min-w-0 cursor-pointer"
                  >
                    <span className="truncate">{prj.name}</span>
                    <span className="font-mono tabular-nums text-slate-400 dark:text-neutral-500 shrink-0">
                      {count}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProjectModalState({ open: true, editing: prj })}
                    aria-label={`Edit ${prj.name}`}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 mr-1 text-slate-400 hover:text-slate-800 dark:text-neutral-500 dark:hover:text-neutral-200 rounded cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
        </div>
      </div>

      {/* Signed-in Account Footer */}
      <div className="p-3 border-t border-slate-200 dark:border-neutral-800 space-y-2.5 shrink-0">
        <button
          type="button"
          onClick={() => void handleExportBackup()}
          disabled={exporting}
          className="w-full flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:text-neutral-300 dark:hover:text-neutral-100 dark:bg-neutral-800/70 dark:hover:bg-neutral-800 dark:border-neutral-700 rounded-md transition-colors disabled:opacity-50 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span>{exporting ? 'Exporting...' : 'Export Backup'}</span>
        </button>

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-900 dark:text-neutral-100 truncate">{ownerName}</div>
            <div className="text-[11px] text-slate-500 dark:text-neutral-400 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            title="Sign out"
            aria-label="Sign out"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800 rounded-md transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-neutral-950 flex overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 h-dvh sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-900/40 dark:bg-black/70 flex"
          onClick={() => setMobileNavOpen(false)}
        >
          <div className="h-dvh" onClick={(e) => e.stopPropagation()}>{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Contextual Top Bar */}
        <header className="h-14 sm:h-15 bg-white dark:bg-neutral-900 border-b border-slate-200 dark:border-neutral-800 px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-2 sm:gap-6 sticky top-0 z-20">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 rounded-md cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 sm:gap-2 text-sm min-w-0 truncate"
            >
              <button
                type="button"
                onClick={() => {
                  setSelectedProjectId('all');
                  setSelectedTaskId(null);
                  setActiveView('overview');
                }}
                className="text-slate-400 hover:text-slate-900 dark:text-neutral-500 dark:hover:text-neutral-100 hidden sm:inline transition-colors cursor-pointer whitespace-nowrap"
              >
                Workspace
              </button>
              <span className="text-slate-300 dark:text-neutral-700 hidden sm:inline" aria-hidden="true">
                /
              </span>

              {activeView === 'agents' ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTaskId(null);
                      setAgentsTab('roster');
                      setActiveView('agents');
                    }}
                    className="text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 truncate hidden sm:inline transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Agents
                  </button>
                  <span className="text-slate-300 dark:text-neutral-700 hidden sm:inline" aria-hidden="true">
                    /
                  </span>
                  {selectedTask ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setSelectedTaskId(null)}
                        className="text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 whitespace-nowrap truncate transition-colors cursor-pointer"
                      >
                        {AGENTS_TAB_LABELS[agentsTab]}
                      </button>
                      <span className="text-slate-300 dark:text-neutral-700" aria-hidden="true">
                        /
                      </span>
                      <h1 className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap truncate">
                        {selectedTask.taskKey}
                      </h1>
                    </>
                  ) : (
                    <h1 className="font-display font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap truncate">
                      {AGENTS_TAB_LABELS[agentsTab]}
                    </h1>
                  )}
                </>
              ) : activeView === 'for_me' ? (
                selectedTask ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedTaskId(null)}
                      className="text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 whitespace-nowrap truncate transition-colors cursor-pointer"
                    >
                      For Me
                    </button>
                    <span className="text-slate-300 dark:text-neutral-700" aria-hidden="true">
                      /
                    </span>
                    <h1 className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap truncate">
                      {selectedTask.taskKey}
                    </h1>
                  </>
                ) : (
                  <h1 className="font-display font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap truncate">
                    For Me
                  </h1>
                )
              ) : activeView === 'projects' ? (
                selectedTask ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setSelectedTaskId(null)}
                      className="text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 whitespace-nowrap truncate transition-colors cursor-pointer"
                    >
                      Projects
                    </button>
                    <span className="text-slate-300 dark:text-neutral-700" aria-hidden="true">
                      /
                    </span>
                    <h1 className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap truncate">
                      {selectedTask.taskKey}
                    </h1>
                  </>
                ) : (
                  <h1 className="font-display font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap truncate">
                    Projects
                  </h1>
                )
              ) : activeProject ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProjectId('all');
                      setSelectedTaskId(null);
                      setActiveView('projects');
                    }}
                    className="text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 hidden md:inline transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Projects
                  </button>
                  <span className="text-slate-300 dark:text-neutral-700 hidden md:inline" aria-hidden="true">
                    /
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTaskId(null);
                      setActiveView('board');
                    }}
                    className="text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 truncate hidden sm:inline transition-colors cursor-pointer max-w-[180px]"
                    title={activeProject.name}
                  >
                    {activeProject.name}
                  </button>
                  <span className="text-slate-300 dark:text-neutral-700 hidden sm:inline" aria-hidden="true">
                    /
                  </span>
                  {selectedTask ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setSelectedTaskId(null)}
                        className="text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 whitespace-nowrap truncate transition-colors cursor-pointer"
                      >
                        {VIEW_LABELS[activeView]}
                      </button>
                      <span className="text-slate-300 dark:text-neutral-700" aria-hidden="true">
                        /
                      </span>
                      <h1 className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap truncate">
                        {selectedTask.taskKey}
                      </h1>
                    </>
                  ) : (
                    <h1 className="font-display font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap truncate">
                      {VIEW_LABELS[activeView]}
                    </h1>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProjectId('all');
                      setSelectedTaskId(null);
                      setActiveView('projects');
                    }}
                    className="text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 truncate hidden sm:inline transition-colors cursor-pointer whitespace-nowrap"
                  >
                    All Projects
                  </button>
                  <span className="text-slate-300 dark:text-neutral-700 hidden sm:inline" aria-hidden="true">
                    /
                  </span>
                  {selectedTask ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setSelectedTaskId(null)}
                        className="text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 whitespace-nowrap truncate transition-colors cursor-pointer"
                      >
                        {VIEW_LABELS[activeView]}
                      </button>
                      <span className="text-slate-300 dark:text-neutral-700" aria-hidden="true">
                        /
                      </span>
                      <h1 className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap truncate">
                        {selectedTask.taskKey}
                      </h1>
                    </>
                  ) : (
                    <h1 className="font-display font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap truncate">
                      {VIEW_LABELS[activeView]}
                    </h1>
                  )}
                </>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Open command palette"
              className="inline-flex items-center gap-2 p-2 sm:px-3 sm:py-1.5 text-xs text-slate-500 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:text-neutral-400 dark:hover:text-neutral-100 dark:bg-neutral-800/70 dark:hover:bg-neutral-800 dark:border-neutral-700 rounded-md transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 shrink-0" />
              <span className="hidden md:inline">Search...</span>
              <kbd className="kbd-chip hidden sm:inline-flex">⌘K</kbd>
            </button>

            <div className="hidden sm:flex items-center gap-1.5 pl-1">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  syncing
                    ? 'bg-blue-500 animate-pulse'
                    : relayConnected
                      ? 'bg-emerald-500'
                      : 'bg-amber-500'
                }`}
                aria-hidden="true"
              />
              <span className="text-[11px] text-slate-500 dark:text-neutral-400 whitespace-nowrap font-mono tabular-nums">
                {syncing
                  ? 'Syncing'
                  : relayConnected
                    ? syncedTimeLabel
                      ? `Synced ${syncedTimeLabel}`
                      : 'Synced'
                    : 'Offline'}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'charcoal' ? 'Switch to Light theme' : 'Switch to Charcoal theme'}
              aria-label={theme === 'charcoal' ? 'Switch to Light theme' : 'Switch to Charcoal theme'}
              className="p-2 sm:p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800 dark:border-neutral-700 rounded-md transition-colors cursor-pointer"
            >
              {theme === 'charcoal' ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              disabled={syncing}
              title="Refresh workspace"
              aria-label="Refresh workspace"
              className="p-2 sm:p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800 dark:border-neutral-700 rounded-md transition-colors disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => openNewTaskFlow('backlog')}
              aria-label="New Task"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New Task</span>
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 min-w-0 px-3 py-4 sm:p-5 lg:p-8 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {loadingData ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-24 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg animate-pulse"
                  />
                ))}
              </div>
              <div className="h-72 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg animate-pulse" />
            </div>
          ) : (
            <>
              {activeView === 'overview' && (
                <OverviewView
                  projects={scopedProjects}
                  tasks={scopedTasks}
                  agents={scopedAgents}
                  webhookLogs={scopedWebhookLogs}
                  activity={activity}
                  selectedProjectId={selectedProjectId}
                  onSelectProjectAndBoard={(projectId) => {
                    setSelectedProjectId(projectId);
                    setActiveView('board');
                  }}
                  onOpenProjects={() => {
                    setSelectedProjectId('all');
                    setActiveView('projects');
                  }}
                  onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                  onOpenAgents={() => setActiveView('agents')}
                  onOpenNewProject={() =>
                    setProjectModalState({ open: true, editing: null })
                  }
                  onSeedSample={handleSeedSample}
                  seeding={seeding}
                />
              )}

              {activeView === 'for_me' && (
                <ForMeView
                  projects={scopedProjects}
                  tasks={scopedTasks}
                  selectedProjectId={selectedProjectId}
                  onSelectProject={setSelectedProjectId}
                  onMoveTask={handleMoveTask}
                  onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                  onOpenNewTask={() => openNewTaskFlow('backlog')}
                  onRefresh={() => void refreshWorkspace(true)}
                  onNotify={pushToast}
                />
              )}

              {activeView === 'projects' && (
                <ProjectsView
                  projects={scopedProjects}
                  tasks={scopedTasks}
                  onOpenProjectBoard={(projectId) => {
                    setSelectedProjectId(projectId);
                    setActiveView('board');
                  }}
                  onOpenProjectTasks={(projectId) => {
                    setSelectedProjectId(projectId);
                    setActiveView('list');
                  }}
                  onEditProject={(project) =>
                    setProjectModalState({ open: true, editing: project })
                  }
                  onOpenNewProject={() =>
                    setProjectModalState({ open: true, editing: null })
                  }
                />
              )}

              {activeView === 'board' && (
                <KanbanBoardView
                  projects={scopedProjects}
                  tasks={scopedTasks}
                  agents={scopedAgents}
                  selectedProjectId={selectedProjectId}
                  onSelectProject={setSelectedProjectId}
                  onMoveTask={handleMoveTask}
                  onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                  onOpenNewTask={(defaultStatus = 'backlog') => {
                    if (scopedProjects.filter((p) => p.status !== 'archived').length === 0) {
                      setProjectModalState({ open: true, editing: null });
                    } else {
                      setNewTaskModalState({ open: true, defaultStatus });
                    }
                  }}
                />
              )}

              {activeView === 'list' && (
                <TaskListView
                  projects={scopedProjects}
                  tasks={scopedTasks}
                  agents={scopedAgents}
                  selectedProjectId={selectedProjectId}
                  onSelectProject={setSelectedProjectId}
                  onMoveTask={handleMoveTask}
                  onOpenTask={(taskId) => setSelectedTaskId(taskId)}
                  onOpenNewTask={() => {
                    if (scopedProjects.filter((p) => p.status !== 'archived').length === 0) {
                      setProjectModalState({ open: true, editing: null });
                    } else {
                      setNewTaskModalState({ open: true, defaultStatus: 'backlog' });
                    }
                  }}
                />
              )}

              {activeView === 'agents' && (
                <AgentsWebhooksView
                  user={user}
                  agents={agents}
                  tasks={tasks}
                  webhookLogs={webhookLogs}
                  workspaces={workspaces}
                  defaultWorkspaceId={activeWorkspaceId === 'all' ? undefined : activeWorkspaceId}
                  relayConnected={relayConnected}
                  activeTab={agentsTab}
                  onTabChange={setAgentsTab}
                  onNotify={pushToast}
                  onRefresh={() => void refreshWorkspace(true)}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Modals & Drawers */}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        tasks={scopedTasks}
        projects={scopedProjects}
        agents={scopedAgents}
        onOpenTask={(taskId) => setSelectedTaskId(taskId)}
        onSelectProject={(projectId) => {
          setSelectedProjectId(projectId);
          setActiveView('board');
        }}
        onOpenProjects={() => {
          setSelectedProjectId('all');
          setActiveView('projects');
        }}
        onOpenForMe={() => {
          setSelectedTaskId(null);
          setActiveView('for_me');
        }}
        onOpenAgents={() => setActiveView('agents')}
        onNewTask={() => openNewTaskFlow('backlog')}
        onNewProject={() => setProjectModalState({ open: true, editing: null })}
        onRefresh={() => void handleManualRefresh()}
        onExportBackup={() => void handleExportBackup()}
        onOpenOpenApi={() => window.open('/api/v1/openapi.json', '_blank', 'noopener,noreferrer')}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      {workspaceModalState.open && (
        <WorkspaceModal
          workspace={workspaceModalState.editing}
          canDelete={workspaces.length > 1}
          onClose={() => setWorkspaceModalState({ open: false, editing: null })}
          onSubmit={handleSaveWorkspace}
          onDelete={handleDeleteWorkspace}
        />
      )}

      {projectModalState.open && (
        <ProjectModal
          project={projectModalState.editing}
          workspaces={workspaces}
          defaultWorkspaceId={activeWorkspaceId === 'all' ? undefined : activeWorkspaceId}
          onClose={() => setProjectModalState({ open: false, editing: null })}
          onSubmit={handleSaveProject}
          onDelete={handleDeleteProject}
        />
      )}

      {newTaskModalState.open && (
        <NewTaskModal
          projects={scopedProjects}
          agents={scopedAgents}
          ownerId={user.uid}
          ownerName={ownerName}
          defaultProjectId={selectedProjectId}
          defaultStatus={newTaskModalState.defaultStatus}
          onClose={() => setNewTaskModalState({ open: false, defaultStatus: 'backlog' })}
          onCreate={handleCreateTask}
        />
      )}

      {selectedTask && (
        <TaskDetailDrawer
          task={selectedTask}
          project={projects.find((p) => p.id === selectedTask.projectId)}
          agents={scopedAgents}
          user={user}
          ownerName={ownerName}
          onClose={() => setSelectedTaskId(null)}
          onNotify={pushToast}
          onRefresh={() => void refreshWorkspace(true)}
        />
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-neutral-900 border-t border-slate-200 dark:border-neutral-800 px-1 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] grid grid-cols-5 gap-0.5"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          const shortLabel =
            item.id === 'for_me'
              ? 'For Me'
              : item.id === 'board'
                ? 'Board'
                : item.id === 'list'
                  ? 'List'
                  : item.id === 'agents'
                    ? 'Agents'
                    : 'Overview';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveView(item.id);
                setMobileNavOpen(false);
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md text-[10px] sm:text-[11px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'text-blue-700 bg-blue-50 dark:text-neutral-100 dark:bg-neutral-800'
                  : 'text-slate-500 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'
              }`}
            >
              <span className="relative">
                <Icon className="w-4 h-4 shrink-0" />
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-blue-600 text-white font-mono text-[9px] font-bold leading-[14px] text-center">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </span>
              <span className="truncate max-w-full">{shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-5 left-3 right-3 sm:left-auto sm:right-5 z-50 flex flex-col gap-2 sm:max-w-sm sm:w-full pointer-events-none"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto bg-white dark:bg-neutral-900 border rounded-md px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 shadow-sm dark:shadow-black/50 ${
                toast.tone === 'error'
                  ? 'border-red-300 text-red-700 dark:border-red-500/40 dark:text-red-400'
                  : toast.tone === 'success'
                    ? 'border-emerald-300 text-slate-900 dark:border-emerald-500/40 dark:text-neutral-100'
                    : 'border-slate-200 text-slate-800 dark:border-neutral-700 dark:text-neutral-200'
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceApp />
    </ErrorBoundary>
  );
}
