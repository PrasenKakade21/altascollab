import { useMemo, useState } from 'react';
import { ArrowUpRight, FolderPlus, Search, Sparkles, X } from 'lucide-react';
import { Dropdown } from './Dropdown';
import {
  formatTimestamp,
  getProjectStatusMeta,
  PROJECT_STATUSES,
  type Agent,
  type Project,
  type ProjectStatus,
  type Task,
  type WebhookLog,
} from '../types/workspace';

export interface OverviewActivityItem {
  id: string;
  taskId: string;
  taskKey: string;
  taskTitle: string;
  authorType: 'human' | 'agent';
  authorName: string;
  kind: string;
  message: string;
  artifactUrl: string;
  createdAt: string;
}

interface OverviewViewProps {
  projects: Project[];
  tasks: Task[];
  agents: Agent[];
  webhookLogs: WebhookLog[];
  activity?: OverviewActivityItem[];
  selectedProjectId: string;
  onSelectProjectAndBoard: (projectId: string) => void;
  onOpenProjects?: () => void;
  onOpenTask: (taskId: string) => void;
  onOpenAgents: () => void;
  onOpenNewProject: () => void;
  onSeedSample: () => Promise<void>;
  seeding: boolean;
}

type ProjectSortKey =
  | 'progress_desc'
  | 'progress_asc'
  | 'tasks_desc'
  | 'name_asc'
  | 'newest';

function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === 'number') return value;
  if (typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  return 0;
}

const RECENT_PROJECTS_LIMIT = 10;

export function OverviewView({
  projects,
  tasks,
  agents,
  webhookLogs,
  selectedProjectId,
  onSelectProjectAndBoard,
  onOpenProjects,
  onOpenTask,
  onOpenAgents,
  onOpenNewProject,
  onSeedSample,
  seeding,
}: OverviewViewProps) {
  const [projectSearch, setProjectSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const [sortBy, setSortBy] = useState<ProjectSortKey>('newest');
  const [blockedOnly, setBlockedOnly] = useState(false);
  const [showAllProjects, setShowAllProjects] = useState(false);

  const scopedTasks =
    selectedProjectId === 'all'
      ? tasks
      : tasks.filter((t) => t.projectId === selectedProjectId);

  const totalTasks = scopedTasks.length;
  const backlogTasks = scopedTasks.filter((t) => t.status === 'backlog').length;
  const inProgressTasks = scopedTasks.filter((t) => t.status === 'in_progress').length;
  const inReviewTasks = scopedTasks.filter((t) => t.status === 'in_review').length;
  const doneTasks = scopedTasks.filter((t) => t.status === 'done').length;
  const blockedTasks = scopedTasks.filter((t) => t.blocked).length;
  const completionRate = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  const stageSegments = [
    { id: 'backlog', label: 'Backlog', count: backlogTasks, barClass: 'bg-slate-300 dark:bg-neutral-600', dotClass: 'bg-slate-400 dark:bg-neutral-500' },
    { id: 'in_progress', label: 'In Progress', count: inProgressTasks, barClass: 'bg-blue-600 dark:bg-blue-500', dotClass: 'bg-blue-600 dark:bg-blue-500' },
    { id: 'in_review', label: 'In Review', count: inReviewTasks, barClass: 'bg-amber-500 dark:bg-amber-400', dotClass: 'bg-amber-500 dark:bg-amber-400' },
    { id: 'done', label: 'Done', count: doneTasks, barClass: 'bg-emerald-600 dark:bg-emerald-500', dotClass: 'bg-emerald-600 dark:bg-emerald-500' },
  ];

  const activeAgents = agents.filter((a) => a.status === 'active').length;
  const totalLogs = webhookLogs.length;
  const successfulLogs = webhookLogs.filter((l) => l.success).length;
  const deliveryRate = totalLogs > 0 ? Math.round((successfulLogs / totalLogs) * 100) : 100;

  const enrichedProjects = useMemo(() => {
    return projects.map((project) => {
      const pTasks = tasks.filter((t) => t.projectId === project.id);
      const pTotal = pTasks.length;
      const pDone = pTasks.filter((t) => t.status === 'done').length;
      const pInProgress = pTasks.filter((t) => t.status === 'in_progress').length;
      const pInReview = pTasks.filter((t) => t.status === 'in_review').length;
      const pBlocked = pTasks.filter((t) => t.blocked).length;
      const pAvg =
        pTotal > 0
          ? Math.round(pTasks.reduce((sum, item) => sum + (item.progress || 0), 0) / pTotal)
          : 0;
      const recentMs = Math.max(toMillis(project.updatedAt), toMillis(project.createdAt));
      return {
        project,
        total: pTotal,
        done: pDone,
        inProgress: pInProgress,
        inReview: pInReview,
        blocked: pBlocked,
        progress: pAvg,
        recentMs,
      };
    });
  }, [projects, tasks]);

  const statusCounts = useMemo(() => {
    const counts: Record<'all' | ProjectStatus, number> = {
      all: projects.length,
      active: 0,
      published: 0,
      paused: 0,
      stopped: 0,
      bored: 0,
      burned_out: 0,
      archived: 0,
    };
    for (const p of projects) {
      counts[p.status] = (counts[p.status] || 0) + 1;
    }
    return counts;
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const query = projectSearch.trim().toLowerCase();
    const list = enrichedProjects.filter((item) => {
      if (statusFilter !== 'all' && item.project.status !== statusFilter) return false;
      if (blockedOnly && item.blocked === 0) return false;
      if (query) {
        const hay = `${item.project.name} ${item.project.key} ${item.project.description || ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'progress_desc':
          return b.progress - a.progress || b.total - a.total || a.project.name.localeCompare(b.project.name);
        case 'progress_asc':
          return a.progress - b.progress || b.total - a.total || a.project.name.localeCompare(b.project.name);
        case 'tasks_desc':
          return b.total - a.total || b.progress - a.progress || a.project.name.localeCompare(b.project.name);
        case 'name_asc':
          return a.project.name.localeCompare(b.project.name);
        case 'newest':
          return b.recentMs - a.recentMs || a.project.name.localeCompare(b.project.name);
        default:
          return 0;
      }
    });
  }, [enrichedProjects, projectSearch, statusFilter, blockedOnly, sortBy]);

  const visibleProjects = showAllProjects
    ? filteredProjects
    : filteredProjects.slice(0, RECENT_PROJECTS_LIMIT);

  const hasActiveProjectFilters =
    projectSearch.trim().length > 0 || statusFilter !== 'all' || blockedOnly;

  const resetProjectFilters = () => {
    setProjectSearch('');
    setStatusFilter('all');
    setBlockedOnly(false);
    setSortBy('newest');
    setShowAllProjects(false);
  };

  if (projects.length === 0) {
    return (
      <div className="max-w-3xl mx-auto py-16">
        <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg p-10 text-center space-y-5">
          <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-neutral-100">
            Start your collaborative workspace
          </h2>
          <p className="text-sm text-slate-600 dark:text-neutral-400 max-w-md mx-auto leading-relaxed">
            Create your first project to organize tasks and register external AI agents, or load a
            sample workspace with preconfigured projects and agents to test the API and webhook flow
            immediately.
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenNewProject}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              Create First Project
            </button>
            <button
              type="button"
              onClick={() => void onSeedSample()}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 disabled:opacity-60 rounded-md transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              {seeding ? 'Loading Sample Workspace...' : 'Load Sample Workspace'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 sm:space-y-8 min-w-0">
      {/* 4-Metric KPI Strip (flat single-elevation hairline container) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-neutral-800">
        <div className="p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-neutral-400">Tracked Tasks</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-neutral-100">
            {totalTasks}
          </p>
          <p className="text-xs text-slate-500 dark:text-neutral-400 tabular-nums">
            {inProgressTasks} in progress · {blockedTasks} blocked
          </p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-neutral-400">Completion Rate</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-neutral-100">
            {completionRate}%
          </p>
          <p className="text-xs text-slate-500 dark:text-neutral-400 tabular-nums">
            {doneTasks} of {totalTasks} completed
          </p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-neutral-400">Registered Agents</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-neutral-100">
            {activeAgents}
            <span className="text-sm font-normal text-slate-400 dark:text-neutral-500"> / {agents.length}</span>
          </p>
          <p className="text-xs text-slate-500 dark:text-neutral-400">Active API & webhook workers</p>
        </div>

        <div className="p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500 dark:text-neutral-400">Webhook Reliability</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-neutral-100">
            {totalLogs > 0 ? `${deliveryRate}%` : '—'}
          </p>
          <p className="text-xs text-slate-500 dark:text-neutral-400 tabular-nums">
            {totalLogs > 0 ? `${successfulLogs}/${totalLogs} calls succeeded` : 'No dispatches logged yet'}
          </p>
        </div>
      </section>

      {/* Stage Distribution Progress Bar */}
      <section className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg px-5 py-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-neutral-100">
            Stage Distribution
          </h2>
          <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-neutral-400">
            {totalTasks} {totalTasks === 1 ? 'task' : 'tasks'} · {completionRate}% done
          </span>
        </div>

        <div
          className="h-2.5 w-full bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden flex"
          role="img"
          aria-label={`Stage distribution: ${backlogTasks} backlog, ${inProgressTasks} in progress, ${inReviewTasks} in review, ${doneTasks} done`}
        >
          {totalTasks > 0 &&
            stageSegments.map((seg) => {
              if (seg.count === 0) return null;
              const pct = (seg.count / totalTasks) * 100;
              return (
                <div
                  key={seg.id}
                  className={`${seg.barClass} h-full transition-all duration-300 first:rounded-l-full last:rounded-r-full`}
                  style={{ width: `${pct}%` }}
                  title={`${seg.label}: ${seg.count} (${Math.round(pct)}%)`}
                />
              );
            })}
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          {stageSegments.map((seg) => {
            const pct = totalTasks > 0 ? Math.round((seg.count / totalTasks) * 100) : 0;
            return (
              <div key={seg.id} className="inline-flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${seg.dotClass}`} aria-hidden="true" />
                <span className="text-slate-600 dark:text-neutral-400 font-medium">{seg.label}</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-neutral-100 font-medium">
                  {seg.count}
                </span>
                <span className="font-mono tabular-nums text-slate-400 dark:text-neutral-500">({pct}%)</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Centerpiece: Projects & Progress (with Search, Status, Blocked & Sort Toolbar) */}
      <section className="min-w-0 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-neutral-800 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
                Projects & Progress
              </h2>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Showing {visibleProjects.length} of {filteredProjects.length}{' '}
                {filteredProjects.length === 1 ? 'project' : 'projects'}
                {filteredProjects.length !== projects.length ? ` (${projects.length} total)` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onOpenProjects && (
                <button
                  type="button"
                  onClick={onOpenProjects}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors whitespace-nowrap cursor-pointer px-2 py-1.5"
                >
                  View all {projects.length} projects →
                </button>
              )}
              <button
                type="button"
                onClick={onOpenNewProject}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                New Project
              </button>
            </div>
          </div>

          {/* Filter & Sort Toolbar */}
          <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
              <div className="relative flex-1 min-w-[180px] w-full sm:w-auto sm:max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Search projects by name, key..."
                  aria-label="Search projects"
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:bg-white dark:focus:bg-neutral-800 focus:border-blue-500"
                />
                {projectSearch && (
                  <button
                    type="button"
                    onClick={() => setProjectSearch('')}
                    aria-label="Clear project search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <Dropdown
                value={statusFilter}
                onChange={(v) => setStatusFilter(v as 'all' | ProjectStatus)}
                ariaLabel="Filter by project status"
                options={[
                  { value: 'all', label: `All Statuses (${statusCounts.all})` },
                  ...PROJECT_STATUSES.map((s) => ({
                    value: s.id,
                    label: `${s.label} (${statusCounts[s.id]})`,
                  })),
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setBlockedOnly((prev) => !prev)}
                aria-pressed={blockedOnly}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                  blockedOnly
                    ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700 dark:hover:bg-neutral-700'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    blockedOnly ? 'bg-red-500' : 'bg-slate-400 dark:bg-neutral-500'
                  }`}
                  aria-hidden="true"
                />
                Blocked only
              </button>

              <Dropdown
                value={sortBy}
                onChange={(v) => setSortBy(v as ProjectSortKey)}
                ariaLabel="Sort projects"
                align="right"
                options={[
                  { value: 'progress_desc', label: 'Sort: Progress (High → Low)' },
                  { value: 'progress_asc', label: 'Sort: Progress (Low → High)' },
                  { value: 'tasks_desc', label: 'Sort: Most Tasks' },
                  { value: 'name_asc', label: 'Sort: Name (A → Z)' },
                  { value: 'newest', label: 'Sort: Newest' },
                ]}
              />

              {hasActiveProjectFilters && (
                <button
                  type="button"
                  onClick={resetProjectFilters}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 whitespace-nowrap cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        {filteredProjects.length === 0 ? (
          <div className="py-12 px-6 text-center space-y-2.5">
            <p className="text-sm text-slate-600 dark:text-neutral-400">
              No projects match your current filters.
            </p>
            {hasActiveProjectFilters && (
              <button
                type="button"
                onClick={resetProjectFilters}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Stacked Project Cards (< sm) */}
            <ul className="sm:hidden divide-y divide-slate-100 dark:divide-neutral-800/80">
              {visibleProjects.map(({ project, total, done, inProgress, blocked, progress }) => (
                <li key={project.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-sm font-semibold text-slate-900 dark:text-neutral-100 truncate">
                          {project.name}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-mono text-slate-500 dark:text-neutral-400">
                          {project.key}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-medium border rounded whitespace-nowrap ${getProjectStatusMeta(project.status).badgeClass}`}
                        >
                          {getProjectStatusMeta(project.status).label}
                        </span>
                        {blocked > 0 && (
                          <span className="px-1.5 py-0.5 text-[10px] font-medium bg-red-50 text-red-700 border border-red-200 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30 rounded font-mono tabular-nums">
                            {blocked} blocked
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectProjectAndBoard(project.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:text-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 dark:border-neutral-700 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Open
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {project.description && (
                    <p className="text-xs text-slate-500 dark:text-neutral-400 line-clamp-2">
                      {project.description}
                    </p>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-neutral-400 font-mono tabular-nums">
                        {done}/{total} done · {inProgress} active
                      </span>
                      <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-neutral-100">
                        {progress}%
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          blocked > 0
                            ? 'bg-amber-500 dark:bg-amber-400'
                            : progress === 100 && total > 0
                              ? 'bg-emerald-600 dark:bg-emerald-500'
                              : 'bg-blue-600 dark:bg-blue-500'
                        }`}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {/* Desktop Table (>= sm) */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-800/50 text-xs font-medium text-slate-500 dark:text-neutral-400">
                    <th className="py-2.5 px-5">Project</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Tasks</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Blocked</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Progress</th>
                    <th className="py-2.5 px-5 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-neutral-800/80 text-sm">
                  {visibleProjects.map(({ project, total, done, inProgress, blocked, progress }) => (
                    <tr
                      key={project.id}
                      onClick={() => onSelectProjectAndBoard(project.id)}
                      className="hover:bg-slate-50/90 dark:hover:bg-neutral-800/50 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-5 max-w-md">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium text-slate-900 dark:text-neutral-100 truncate">
                            {project.name}
                          </span>
                          <span className="font-mono text-xs text-slate-500 dark:text-neutral-400 shrink-0">
                            {project.key}
                          </span>
                        </div>
                        {project.description && (
                          <div className="text-xs text-slate-500 dark:text-neutral-400 truncate mt-0.5">
                            {project.description}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 text-[11px] font-medium border rounded whitespace-nowrap ${getProjectStatusMeta(project.status).badgeClass}`}
                        >
                          {getProjectStatusMeta(project.status).label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="font-mono tabular-nums text-xs font-medium text-slate-800 dark:text-neutral-200">
                          {done}/{total}
                        </div>
                        <div className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-neutral-500">
                          {inProgress} active
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono tabular-nums text-xs">
                        {blocked > 0 ? (
                          <span className="px-1.5 py-0.5 text-[11px] font-medium bg-red-50 text-red-700 border border-red-200 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30 rounded">
                            {blocked}
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-neutral-600">0</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 min-w-[180px]">
                        <div className="flex items-center gap-3">
                          <div className="flex-1 h-2 bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                blocked > 0
                                  ? 'bg-amber-500 dark:bg-amber-400'
                                  : progress === 100 && total > 0
                                    ? 'bg-emerald-600 dark:bg-emerald-500'
                                    : 'bg-blue-600 dark:bg-blue-500'
                              }`}
                              style={{ width: `${progress}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-xs font-medium text-slate-700 dark:text-neutral-300 w-9 text-right">
                            {progress}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectProjectAndBoard(project.id);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-blue-600 dark:text-neutral-300 dark:hover:text-blue-400 whitespace-nowrap cursor-pointer"
                        >
                          Open Board
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredProjects.length > RECENT_PROJECTS_LIMIT && (
              <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-900 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-500 dark:text-neutral-400 font-mono tabular-nums">
                  Showing {visibleProjects.length} of {filteredProjects.length} projects
                </span>
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setShowAllProjects((prev) => !prev)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {showAllProjects
                      ? `Show recent ${RECENT_PROJECTS_LIMIT}`
                      : `Expand here (${filteredProjects.length})`}
                  </button>
                  {onOpenProjects && (
                    <button
                      type="button"
                      onClick={onOpenProjects}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      View all {projects.length} projects →
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Supporting Grid: Active & Blocked Tasks, AI Agent Workload, Recent Events */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-4 min-w-0 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-neutral-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
              Active & Blocked Tasks
            </h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              Tasks currently executing or waiting for review
            </p>
          </div>
          {scopedTasks.filter((t) => t.status !== 'done').length === 0 ? (
            <div className="p-6 text-sm text-slate-500 dark:text-neutral-400">
              All tasks in this scope are completed.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800/80">
              {scopedTasks
                .filter((t) => t.status !== 'done')
                .slice(0, 6)
                .map((task) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      onClick={() => onOpenTask(task.id)}
                      className="w-full text-left px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-neutral-800/50 transition-colors flex items-center justify-between gap-4 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 dark:text-neutral-100 truncate">
                          {task.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-neutral-400 truncate">
                          <span className="font-mono">{task.taskKey}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{task.assigneeName}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="capitalize">{task.status.replace('_', ' ')}</span>
                          {task.blocked && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="text-red-600 dark:text-red-400 font-medium">Blocked</span>
                            </>
                          )}
                        </div>
                      </div>
                      <span className="font-mono tabular-nums text-xs font-medium text-slate-700 dark:text-neutral-300 shrink-0">
                        {task.progress}%
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </section>

        <section className="xl:col-span-4 min-w-0 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
                AI Agent Workload
              </h2>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Assigned queue and last check-in
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAgents}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Manage
            </button>
          </div>

          {agents.length === 0 ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-neutral-400">
                No external AI agents registered yet.
              </p>
              <button
                type="button"
                onClick={onOpenAgents}
                className="px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer"
              >
                Register First Agent
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800/80">
              {agents.map((agent) => {
                const aTasks = scopedTasks.filter(
                  (t) => t.assigneeType === 'agent' && t.assigneeId === agent.id
                );
                const aDone = aTasks.filter((t) => t.status === 'done').length;
                const aBlocked = aTasks.filter((t) => t.blocked).length;
                return (
                  <li key={agent.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-neutral-100 truncate">
                        {agent.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-neutral-400 truncate">
                        {agent.role}
                        <span aria-hidden="true"> · </span>
                        <span
                          className={
                            agent.status === 'active'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          {agent.status === 'active' ? 'Active' : 'Paused'}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono tabular-nums text-xs font-medium text-slate-900 dark:text-neutral-100">
                        {aTasks.length} {aTasks.length === 1 ? 'task' : 'tasks'}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-neutral-400 tabular-nums">
                        {aDone} done{aBlocked > 0 ? ` · ${aBlocked} blocked` : ''}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="xl:col-span-4 min-w-0 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
                Recent Events
              </h2>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Latest API & webhook traffic
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAgents}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              View Logs
            </button>
          </div>
          {webhookLogs.length === 0 ? (
            <div className="p-6 text-sm text-slate-500 dark:text-neutral-400">
              No webhook or agent API traffic recorded yet.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800/80">
              {webhookLogs.slice(0, 6).map((log) => (
                <li
                  key={log.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-neutral-100 truncate">
                      {log.agentName}{' '}
                      <span className="font-mono font-normal text-slate-500 dark:text-neutral-400">
                        {log.event}
                      </span>
                    </div>
                    <div className="text-slate-500 dark:text-neutral-400 truncate">
                      <span className="capitalize">{log.direction}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono">{log.endpoint}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0 font-mono tabular-nums">
                    <div
                      className={
                        log.success
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }
                    >
                      {log.httpStatus > 0 ? `HTTP ${log.httpStatus}` : 'Failed'}
                    </div>
                    <div className="text-slate-400 dark:text-neutral-500">
                      {log.durationMs}ms · {formatTimestamp(log.createdAt)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
