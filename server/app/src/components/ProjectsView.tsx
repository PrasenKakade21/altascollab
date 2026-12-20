import { useMemo, useState } from 'react';
import {
  FolderKanban,
  FolderPlus,
  LayoutGrid,
  List,
  ListChecks,
  Pencil,
  Search,
  X,
} from 'lucide-react';
import { Dropdown } from './Dropdown';
import {
  getProjectStatusMeta,
  PROJECT_STATUSES,
  type Project,
  type ProjectStatus,
  type Task,
} from '../types/workspace';

export interface ProjectsViewProps {
  projects: Project[];
  tasks: Task[];
  onOpenProjectBoard: (projectId: string) => void;
  onOpenProjectTasks: (projectId: string) => void;
  onEditProject: (project: Project) => void;
  onOpenNewProject: () => void;
}

type ProjectSortKey =
  | 'newest'
  | 'progress_desc'
  | 'progress_asc'
  | 'tasks_desc'
  | 'name_asc';

type LayoutMode = 'grid' | 'table';

function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === 'number') return value;
  if (
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  return 0;
}

export function ProjectsView({
  projects,
  tasks,
  onOpenProjectBoard,
  onOpenProjectTasks,
  onEditProject,
  onOpenNewProject,
}: ProjectsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');
  const [blockedOnly, setBlockedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<ProjectSortKey>('newest');
  const [layout, setLayout] = useState<LayoutMode>('grid');

  const enrichedProjects = useMemo(() => {
    return projects.map((project) => {
      const pTasks = tasks.filter((t) => t.projectId === project.id);
      const total = pTasks.length;
      const done = pTasks.filter((t) => t.status === 'done').length;
      const inProgress = pTasks.filter((t) => t.status === 'in_progress').length;
      const inReview = pTasks.filter((t) => t.status === 'in_review').length;
      const backlog = pTasks.filter((t) => t.status === 'backlog').length;
      const blocked = pTasks.filter((t) => t.blocked).length;
      const progress =
        total > 0
          ? Math.round(pTasks.reduce((sum, item) => sum + (item.progress || 0), 0) / total)
          : 0;
      const recentMs = Math.max(toMillis(project.updatedAt), toMillis(project.createdAt));

      return {
        project,
        total,
        done,
        inProgress,
        inReview,
        backlog,
        blocked,
        progress,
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
    const q = searchQuery.trim().toLowerCase();
    const list = enrichedProjects.filter((item) => {
      if (statusFilter !== 'all' && item.project.status !== statusFilter) return false;
      if (blockedOnly && item.blocked === 0) return false;
      if (q) {
        const hay = `${item.project.name} ${item.project.key} ${item.project.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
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
        default:
          return b.recentMs - a.recentMs || a.project.name.localeCompare(b.project.name);
      }
    });
  }, [enrichedProjects, searchQuery, statusFilter, blockedOnly, sortBy]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || statusFilter !== 'all' || blockedOnly;

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setBlockedOnly(false);
    setSortBy('newest');
  };

  if (projects.length === 0) {
    return (
      <div className="max-w-2xl mx-auto py-16">
        <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg p-10 text-center space-y-4">
          <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-neutral-800 flex items-center justify-center mx-auto">
            <FolderPlus className="w-5 h-5 text-slate-500 dark:text-neutral-400" />
          </div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-neutral-100">
            No projects yet
          </h2>
          <p className="text-sm text-slate-600 dark:text-neutral-400 max-w-md mx-auto leading-relaxed">
            Create your first project to organize tasks, track progress, and dispatch work to AI agents.
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={onOpenNewProject}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              New Project
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 min-w-0">
      {/* Header & Toolbar Card */}
      <section className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg px-4 sm:px-5 py-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-neutral-100">
              All Projects
            </h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              Showing {filteredProjects.length} of {projects.length}{' '}
              {projects.length === 1 ? 'project' : 'projects'}
              {' · '}
              {PROJECT_STATUSES.filter((s) => s.id === 'active' || statusCounts[s.id] > 0)
                .map((s) => `${statusCounts[s.id]} ${s.label.toLowerCase()}`)
                .join(' · ')}
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenNewProject}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            New Project
          </button>
        </div>

        <div className="flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <div className="relative flex-1 min-w-[180px] w-full sm:w-auto sm:max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, key, or description..."
                aria-label="Search projects"
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:bg-white dark:focus:bg-neutral-800 focus:border-blue-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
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
                { value: 'newest', label: 'Sort: Newest' },
                { value: 'progress_desc', label: 'Sort: Progress (High → Low)' },
                { value: 'progress_asc', label: 'Sort: Progress (Low → High)' },
                { value: 'tasks_desc', label: 'Sort: Most Tasks' },
                { value: 'name_asc', label: 'Sort: Name (A → Z)' },
              ]}
            />

            <div
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-neutral-800 rounded-md border border-slate-200 dark:border-neutral-700"
              role="group"
              aria-label="Layout toggle"
            >
              <button
                type="button"
                onClick={() => setLayout('grid')}
                aria-pressed={layout === 'grid'}
                title="Grid view"
                aria-label="Grid view"
                className={`p-1.5 rounded transition-colors cursor-pointer ${
                  layout === 'grid'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-900 dark:text-neutral-100'
                    : 'text-slate-500 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setLayout('table')}
                aria-pressed={layout === 'table'}
                title="Table view"
                aria-label="Table view"
                className={`p-1.5 rounded transition-colors cursor-pointer ${
                  layout === 'table'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-900 dark:text-neutral-100'
                    : 'text-slate-500 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 whitespace-nowrap cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Filtered Empty State */}
      {filteredProjects.length === 0 ? (
        <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg py-12 px-6 text-center space-y-2.5">
          <p className="text-sm text-slate-600 dark:text-neutral-400">
            No projects match your current filters.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 cursor-pointer"
          >
            Reset filters
          </button>
        </div>
      ) : layout === 'grid' ? (
        /* Responsive Card Grid */
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0">
          {filteredProjects.map(({ project, total, done, inProgress, inReview, blocked, progress }) => (
            <article
              key={project.id}
              className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 hover:border-slate-300 dark:hover:border-neutral-700 rounded-lg p-5 flex flex-col gap-4 transition-colors min-w-0"
            >
              <div className="flex items-start justify-between gap-3 min-w-0">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onOpenProjectBoard(project.id)}
                    className="font-display text-base font-semibold text-slate-900 hover:text-blue-600 dark:text-neutral-100 dark:hover:text-blue-400 text-left truncate block w-full cursor-pointer transition-colors"
                  >
                    {project.name}
                  </button>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700">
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
                  onClick={() => onEditProject(project)}
                  aria-label={`Edit ${project.name}`}
                  title={`Edit ${project.name}`}
                  className="p-1.5 text-slate-400 hover:text-slate-800 hover:bg-slate-100 dark:text-neutral-500 dark:hover:text-neutral-200 dark:hover:bg-neutral-800 rounded-md transition-colors shrink-0 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>

              <p className="text-xs text-slate-500 dark:text-neutral-400 line-clamp-2 leading-relaxed min-h-[2.25rem]">
                {project.description || 'No description provided for this project.'}
              </p>

              <div className="space-y-2 mt-auto">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono tabular-nums text-slate-600 dark:text-neutral-400">
                    {done}/{total} done
                    {inProgress > 0 ? ` · ${inProgress} active` : ''}
                    {inReview > 0 ? ` · ${inReview} review` : ''}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-neutral-100">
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

              <div className="pt-3 border-t border-slate-100 dark:border-neutral-800 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenProjectBoard(project.id)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:text-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 dark:border-neutral-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FolderKanban className="w-3.5 h-3.5 text-slate-500 dark:text-neutral-400" />
                  Board
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProjectTasks(project.id)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:text-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 dark:border-neutral-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ListChecks className="w-3.5 h-3.5 text-slate-500 dark:text-neutral-400" />
                  Tasks
                </button>
                <button
                  type="button"
                  onClick={() => onEditProject(project)}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  Edit
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        /* Table View (Mobile cards + Desktop table) */
        <section className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden min-w-0">
          {/* Mobile stacked rows */}
          <ul className="sm:hidden divide-y divide-slate-100 dark:divide-neutral-800/80">
            {filteredProjects.map(({ project, total, done, inProgress, blocked, progress }) => (
              <li key={project.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenProjectBoard(project.id)}
                      className="font-display text-sm font-semibold text-slate-900 dark:text-neutral-100 truncate block text-left w-full cursor-pointer"
                    >
                      {project.name}
                    </button>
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
                    onClick={() => onEditProject(project)}
                    aria-label={`Edit ${project.name}`}
                    className="p-1.5 text-slate-400 hover:text-slate-800 dark:text-neutral-500 dark:hover:text-neutral-200 rounded cursor-pointer shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>

                {project.description && (
                  <p className="text-xs text-slate-500 dark:text-neutral-400 line-clamp-2">
                    {project.description}
                  </p>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono tabular-nums text-slate-500 dark:text-neutral-400">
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

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenProjectBoard(project.id)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:text-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 dark:border-neutral-700 rounded-md cursor-pointer"
                  >
                    <FolderKanban className="w-3.5 h-3.5" />
                    Board
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenProjectTasks(project.id)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:text-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 dark:border-neutral-700 rounded-md cursor-pointer"
                  >
                    <ListChecks className="w-3.5 h-3.5" />
                    Tasks
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop table */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-800/50 text-xs font-medium text-slate-500 dark:text-neutral-400">
                  <th className="py-2.5 px-5">Project</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Tasks</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Blocked</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Progress</th>
                  <th className="py-2.5 px-5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-neutral-800/80 text-sm">
                {filteredProjects.map(({ project, total, done, inProgress, blocked, progress }) => (
                  <tr
                    key={project.id}
                    onClick={() => onOpenProjectBoard(project.id)}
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
                    <td className="py-3.5 px-4 min-w-[170px]">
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
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenProjectBoard(project.id);
                          }}
                          className="px-2 py-1 text-xs font-medium text-slate-700 hover:text-blue-600 hover:bg-slate-100 dark:text-neutral-300 dark:hover:text-blue-400 dark:hover:bg-neutral-800 rounded transition-colors cursor-pointer"
                        >
                          Board
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenProjectTasks(project.id);
                          }}
                          className="px-2 py-1 text-xs font-medium text-slate-700 hover:text-blue-600 hover:bg-slate-100 dark:text-neutral-300 dark:hover:text-blue-400 dark:hover:bg-neutral-800 rounded transition-colors cursor-pointer"
                        >
                          Tasks
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditProject(project);
                          }}
                          aria-label={`Edit ${project.name}`}
                          className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 dark:text-neutral-500 dark:hover:text-neutral-100 dark:hover:bg-neutral-800 rounded transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
