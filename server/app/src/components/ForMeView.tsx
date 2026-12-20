import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ExternalLink,
  FileText,
  Pencil,
  Plus,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { Dropdown } from './Dropdown';
import { MarkdownViewer } from './MarkdownViewer';
import {
  formatTimestamp,
  LIMITS,
  TASK_STATUS_COLUMNS,
  timestampToMillis,
  type Project,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from '../types/workspace';
import { updateTaskDetails } from '../services/workspaceService';

type ForMeStatusFilter = 'open' | 'all' | TaskStatus | 'blocked';

interface ForMeViewProps {
  projects: Project[];
  tasks: Task[];
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
  onMoveTask: (task: Task, nextStatus: TaskStatus) => Promise<void>;
  onOpenTask: (taskId: string) => void;
  onOpenNewTask: () => void;
  onRefresh: () => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

const PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const PRIORITY_BADGE: Record<TaskPriority, string> = {
  urgent:
    'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30',
  high:
    'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-400 dark:border-amber-500/30',
  medium:
    'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-400 dark:border-blue-500/30',
  low:
    'bg-slate-100 text-slate-600 border-slate-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700',
};

const STATUS_BADGE: Record<TaskStatus, string> = {
  backlog:
    'bg-slate-100 text-slate-600 border-slate-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700',
  in_progress:
    'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-400 dark:border-blue-500/30',
  in_review:
    'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-400 dark:border-violet-500/30',
  done:
    'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30',
};

const STATUS_LABELS: Record<TaskStatus, string> = {
  backlog: 'Backlog',
  in_progress: 'In Progress',
  in_review: 'In Review',
  done: 'Done',
};

export function ForMeView({
  projects,
  tasks,
  selectedProjectId,
  onSelectProject,
  onMoveTask,
  onOpenTask,
  onOpenNewTask,
  onRefresh,
  onNotify,
}: ForMeViewProps) {
  const [statusFilter, setStatusFilter] = useState<ForMeStatusFilter>('all');
  const [search, setSearch] = useState('');
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [editingGuide, setEditingGuide] = useState(false);
  const [draftGuide, setDraftGuide] = useState('');
  const [savingGuide, setSavingGuide] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const humanTasks = useMemo(
    () => tasks.filter((t) => t.assigneeType === 'human'),
    [tasks]
  );

  const openCount = useMemo(
    () =>
      humanTasks.filter((t) => {
        if (selectedProjectId !== 'all' && t.projectId !== selectedProjectId) return false;
        return t.status !== 'done';
      }).length,
    [humanTasks, selectedProjectId]
  );

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return humanTasks
      .filter((t) => {
        if (selectedProjectId !== 'all' && t.projectId !== selectedProjectId) return false;
        if (statusFilter === 'open' && t.status === 'done') return false;
        if (statusFilter === 'blocked' && !t.blocked) return false;
        if (
          statusFilter !== 'open' &&
          statusFilter !== 'all' &&
          statusFilter !== 'blocked' &&
          t.status !== statusFilter
        ) {
          return false;
        }
        if (q) {
          const proj = projectMap.get(t.projectId);
          const haystack = [
            t.taskKey,
            t.title,
            t.description,
            t.guideMd || '',
            proj?.name || '',
            proj?.key || '',
            ...(t.tags || []),
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Done tasks sink to bottom in 'all' view
        if (a.status === 'done' && b.status !== 'done') return 1;
        if (b.status === 'done' && a.status !== 'done') return -1;
        // Priority rank first
        const pDiff = (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2);
        if (pDiff !== 0) return pDiff;
        // Most recently updated first
        return timestampToMillis(b.updatedAt) - timestampToMillis(a.updatedAt);
      });
  }, [humanTasks, selectedProjectId, statusFilter, search, projectMap]);

  const selectedTask = useMemo(() => {
    if (activeTaskId) {
      const found = filteredTasks.find((t) => t.id === activeTaskId);
      if (found) return found;
    }
    return filteredTasks[0] || null;
  }, [activeTaskId, filteredTasks]);

  useEffect(() => {
    setEditingGuide(false);
    setDraftGuide(selectedTask?.guideMd || '');
  }, [selectedTask?.id]);

  useEffect(() => {
    if (!editingGuide) {
      setDraftGuide(selectedTask?.guideMd || '');
    }
  }, [selectedTask?.guideMd, editingGuide]);

  const handleMarkDone = async (task: Task) => {
    if (task.status === 'done') return;
    setBusyTaskId(task.id);
    try {
      await onMoveTask(task, 'done');
      onNotify(`Marked ${task.taskKey} as done`, 'success');
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleStageChange = async (task: Task, nextStatus: TaskStatus) => {
    if (task.status === nextStatus) return;
    setBusyTaskId(task.id);
    try {
      await onMoveTask(task, nextStatus);
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleSaveGuide = async () => {
    if (!selectedTask) return;
    setSavingGuide(true);
    try {
      await updateTaskDetails(selectedTask.id, {
        title: selectedTask.title,
        description: selectedTask.description,
        guideMd: draftGuide,
        status: selectedTask.status,
        priority: selectedTask.priority,
        assigneeType: selectedTask.assigneeType,
        assigneeId: selectedTask.assigneeId,
        assigneeName: selectedTask.assigneeName,
        progress: selectedTask.progress,
        blocked: selectedTask.blocked,
        blockerReason: selectedTask.blockerReason,
        dueDate: selectedTask.dueDate,
        subtasks: selectedTask.subtasks || [],
        tags: selectedTask.tags,
      });
      setEditingGuide(false);
      onRefresh();
      onNotify(`Saved Markdown guide for ${selectedTask.taskKey}`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save guide.', 'error');
    } finally {
      setSavingGuide(false);
    }
  };

  const selectedProject = selectedTask ? projectMap.get(selectedTask.projectId) : undefined;

  return (
    <div className="space-y-5 min-w-0">
      {/* Top Bar */}
      <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-md bg-blue-50 text-blue-600 border border-blue-200 dark:bg-neutral-800 dark:text-blue-400 dark:border-neutral-700 shrink-0">
              <UserCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
                  For Me — Action Required
                </h2>
                <span className="font-mono tabular-nums text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-400 dark:border-blue-500/30">
                  {openCount} open
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
                Tasks assigned to you by AI agents or yourself, complete with step-by-step Markdown guides.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenNewTask}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Personal Task
          </button>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-col md:flex-row md:items-center gap-2.5 pt-3 border-t border-slate-100 dark:border-neutral-800">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks, instructions, keys, or tags..."
              aria-label="Search For Me tasks"
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:bg-white dark:focus:bg-neutral-800 focus:border-blue-500"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Dropdown
              value={selectedProjectId}
              onChange={onSelectProject}
              ariaLabel="Filter by project"
              className="min-w-[145px]"
              options={[
                { value: 'all', label: 'All Projects', meta: `${humanTasks.length}` },
                ...projects.map((p) => ({
                  value: p.id,
                  label: p.name,
                  meta: p.key,
                })),
              ]}
            />

            <Dropdown
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as ForMeStatusFilter)}
              ariaLabel="Filter by status"
              className="min-w-[130px]"
              options={[
                { value: 'all', label: 'All' },
                { value: 'open', label: 'Open' },
                { value: 'backlog', label: 'Backlog' },
                { value: 'in_progress', label: 'In Progress' },
                { value: 'in_review', label: 'In Review' },
                { value: 'done', label: 'Done' },
                { value: 'blocked', label: 'Blocked' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* Main 2-Pane Layout */}
      {filteredTasks.length === 0 ? (
        <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg p-10 text-center space-y-3">
          <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-neutral-800 text-slate-400 dark:text-neutral-500 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-neutral-100">
            {statusFilter === 'open' && !search
              ? 'All caught up — nothing waiting on you'
              : 'No matching personal tasks'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-neutral-400 max-w-md mx-auto">
            When AI agents assign work to you via{' '}
            <code className="font-mono px-1 py-0.5 rounded bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-300">
              POST /api/v1/for-me
            </code>
            , their tasks and Markdown guides will appear right here.
          </p>
          <div className="pt-1 flex items-center justify-center gap-2">
            {(statusFilter !== 'all' || search || selectedProjectId !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setSearch('');
                  onSelectProject('all');
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-300 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md cursor-pointer"
              >
                Show All
              </button>
            )}
            <button
              type="button"
              onClick={onOpenNewTask}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Personal Task
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Pane: Task Queue (5 cols) */}
          <div className="lg:col-span-5 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-800/40 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
              <span>Action Queue</span>
              <span className="font-mono tabular-nums">{filteredTasks.length}</span>
            </div>
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800/80 max-h-[68vh] lg:max-h-[calc(100dvh-290px)] overflow-y-auto">
              {filteredTasks.map((task) => {
                const proj = projectMap.get(task.projectId);
                const isSelected = selectedTask?.id === task.id;
                const hasGuide = Boolean(task.guideMd && task.guideMd.trim().length > 0);
                const isBusy = busyTaskId === task.id;

                return (
                  <li
                    key={task.id}
                    onClick={() => setActiveTaskId(task.id)}
                    className={`p-3.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-neutral-800/90 border-l-2 border-l-blue-600 dark:border-l-blue-500'
                        : task.status === 'done'
                          ? 'bg-slate-50/40 dark:bg-neutral-900/60 hover:bg-slate-50 dark:hover:bg-neutral-800/50 border-l-2 border-l-transparent'
                          : 'hover:bg-slate-50 dark:hover:bg-neutral-800/50 border-l-2 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-neutral-200">
                          {task.taskKey}
                        </span>
                        {proj && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700 truncate max-w-[120px]">
                            {proj.name}
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded border capitalize ${PRIORITY_BADGE[task.priority]}`}
                        >
                          {task.priority}
                        </span>
                        {hasGuide && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30">
                            <FileText className="w-2.5 h-2.5" />
                            Guide (.md)
                          </span>
                        )}
                        {task.blocked && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30">
                            <AlertCircle className="w-2.5 h-2.5" />
                            Blocked
                          </span>
                        )}
                      </div>

                      {task.status !== 'done' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleMarkDone(task);
                          }}
                          title="Mark as Done"
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 dark:text-emerald-400 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/20 dark:border-emerald-500/30 rounded transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          <span className="hidden sm:inline">Done</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>

                    <div
                      className={`mt-1.5 text-sm font-medium leading-snug ${
                        task.status === 'done'
                          ? 'line-through text-slate-400 dark:text-neutral-500'
                          : 'text-slate-900 dark:text-neutral-100'
                      }`}
                    >
                      {task.title}
                    </div>

                    <div className="mt-2 flex items-center gap-3 text-[11px] text-slate-500 dark:text-neutral-400">
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${STATUS_BADGE[task.status]}`}
                      >
                        {STATUS_LABELS[task.status]}
                      </span>
                      <div className="flex-1 flex items-center gap-2 min-w-0">
                        <div className="flex-1 h-1.5 bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              task.status === 'done'
                                ? 'bg-emerald-500'
                                : 'bg-blue-600 dark:bg-blue-500'
                            }`}
                            style={{ width: `${Math.max(0, Math.min(100, task.progress))}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums shrink-0">{task.progress}%</span>
                      </div>
                      {task.dueDate && (
                        <span className="font-mono tabular-nums shrink-0">{task.dueDate}</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Right Pane: Guide & Instructions Reader (7 cols) */}
          <div className="lg:col-span-7 min-w-0 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden lg:sticky lg:top-20">
            {selectedTask ? (
              <>
                {/* Reader Header */}
                <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-neutral-800 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-slate-900 dark:text-neutral-100">
                        {selectedTask.taskKey}
                      </span>
                      {selectedProject && (
                        <span className="text-slate-500 dark:text-neutral-400">
                          · {selectedProject.name}
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded border capitalize ${PRIORITY_BADGE[selectedTask.priority]}`}
                      >
                        {selectedTask.priority}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Dropdown
                        value={selectedTask.status}
                        onChange={(v) => void handleStageChange(selectedTask, v as TaskStatus)}
                        ariaLabel="Change task stage"
                        disabled={busyTaskId === selectedTask.id}
                        options={TASK_STATUS_COLUMNS.map((c) => ({
                          value: c.id,
                          label: c.label,
                        }))}
                      />
                      {selectedTask.status !== 'done' && (
                        <button
                          type="button"
                          disabled={busyTaskId === selectedTask.id}
                          onClick={() => void handleMarkDone(selectedTask)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Mark Done
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenTask(selectedTask.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md transition-colors cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Full Details
                      </button>
                    </div>
                  </div>

                  <div>
                    <h3 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-neutral-100 leading-snug">
                      {selectedTask.title}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-neutral-400">
                      <span>Updated {formatTimestamp(selectedTask.updatedAt)}</span>
                      {selectedTask.dueDate && (
                        <span className="font-mono">Due {selectedTask.dueDate}</span>
                      )}
                      {selectedTask.tags && selectedTask.tags.length > 0 && (
                        <span className="inline-flex flex-wrap items-center gap-1">
                          {selectedTask.tags.map((tag) => (
                            <span
                              key={tag}
                              className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300"
                            >
                              #{tag}
                            </span>
                          ))}
                        </span>
                      )}
                    </div>
                  </div>

                  {selectedTask.blocked && selectedTask.blockerReason && (
                    <div className="p-2.5 rounded-md bg-red-50 border border-red-200 dark:bg-red-500/10 dark:border-red-500/30 text-xs text-red-700 dark:text-red-400 flex items-start gap-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        <strong>Blocked:</strong> {selectedTask.blockerReason}
                      </span>
                    </div>
                  )}
                </div>

                {/* Guide Body */}
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-neutral-300">
                      <BookOpen className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Markdown Guide & Instructions</span>
                    </div>
                    {!editingGuide ? (
                      <button
                        type="button"
                        onClick={() => {
                          setDraftGuide(selectedTask.guideMd || '');
                          setEditingGuide(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 dark:text-neutral-300 dark:hover:text-neutral-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 dark:border-neutral-700 rounded-md transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        {selectedTask.guideMd?.trim() ? 'Edit Guide' : 'Add .md Guide'}
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingGuide(false);
                            setDraftGuide(selectedTask.guideMd || '');
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 rounded-md cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingGuide}
                          onClick={() => void handleSaveGuide()}
                          className="px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md cursor-pointer"
                        >
                          {savingGuide ? 'Saving...' : 'Save Guide'}
                        </button>
                      </div>
                    )}
                  </div>

                  {editingGuide ? (
                    <div className="space-y-1.5">
                      <textarea
                        rows={14}
                        maxLength={LIMITS.TASK_GUIDE_MAX}
                        value={draftGuide}
                        onChange={(e) => setDraftGuide(e.target.value)}
                        placeholder={`# Step-by-step Instructions\n\n1. Open the dashboard and verify...\n2. Run:\n\`\`\`bash\nnpm run deploy\n\`\`\`\n- [ ] Confirm webhook responds with 200 OK`}
                        className="w-full px-3.5 py-2.5 text-xs font-mono leading-relaxed bg-slate-50 dark:bg-neutral-950 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                      />
                      <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-neutral-500">
                        <span>Supports headings, code blocks, checklists, bold, italic, links</span>
                        <span className="font-mono tabular-nums">
                          {draftGuide.length}/{LIMITS.TASK_GUIDE_MAX}
                        </span>
                      </div>
                    </div>
                  ) : selectedTask.guideMd && selectedTask.guideMd.trim().length > 0 ? (
                    <div className="rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50/40 dark:bg-neutral-950/50 p-4 sm:p-5">
                      <MarkdownViewer content={selectedTask.guideMd} />
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {selectedTask.description && selectedTask.description.trim().length > 0 ? (
                        <div className="rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50/60 dark:bg-neutral-950/40 p-4">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500 mb-1.5">
                            Specification
                          </div>
                          <p className="text-sm text-slate-700 dark:text-neutral-300 whitespace-pre-wrap leading-relaxed">
                            {selectedTask.description}
                          </p>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 dark:text-neutral-400">
                          No description or Markdown guide has been added to this task yet.
                        </p>
                      )}
                      <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-dashed border-slate-300 dark:border-neutral-700 bg-slate-50/50 dark:bg-neutral-800/30">
                        <div className="text-xs text-slate-600 dark:text-neutral-400">
                          Attach a <span className="font-mono">.md</span> guide with commands, checklists, and links.
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDraftGuide('');
                            setEditingGuide(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 dark:text-blue-300 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 dark:border-blue-500/30 rounded-md whitespace-nowrap cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add .md Guide
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
