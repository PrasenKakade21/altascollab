import { useMemo, useState, type DragEvent } from 'react';
import { CheckCircle2, Plus, Search } from 'lucide-react';
import { Dropdown } from './Dropdown';
import {
  TASK_PRIORITIES,
  TASK_STATUS_COLUMNS,
  type Agent,
  type Project,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from '../types/workspace';

interface KanbanBoardViewProps {
  projects: Project[];
  tasks: Task[];
  agents: Agent[];
  selectedProjectId: string;
  onSelectProject?: (projectId: string) => void;
  onMoveTask: (task: Task, nextStatus: TaskStatus) => Promise<void>;
  onOpenTask: (taskId: string) => void;
  onOpenNewTask: (defaultStatus?: TaskStatus) => void;
}

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  low: 'text-slate-500 dark:text-neutral-500',
  medium: 'text-slate-700 dark:text-neutral-300',
  high: 'text-amber-700 dark:text-amber-400 font-medium',
  urgent: 'text-red-600 dark:text-red-400 font-medium',
};

const STAGE_DOT_CLASS: Record<TaskStatus, string> = {
  backlog: 'bg-slate-400 dark:bg-neutral-500',
  in_progress: 'bg-blue-600 dark:bg-blue-500',
  in_review: 'bg-amber-500 dark:bg-amber-400',
  done: 'bg-emerald-600 dark:bg-emerald-500',
};

const STAGE_SHORT_LABEL: Record<TaskStatus, string> = {
  backlog: 'Backlog',
  in_progress: 'Active',
  in_review: 'Review',
  done: 'Done',
};

function getTaskTags(task: Task): string[] {
  const tags = (task as Task & { tags?: string[] }).tags;
  return Array.isArray(tags) ? tags : [];
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function KanbanBoardView({
  projects,
  tasks,
  agents,
  selectedProjectId,
  onSelectProject,
  onMoveTask,
  onOpenTask,
  onOpenNewTask,
}: KanbanBoardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<TaskStatus | null>(null);
  const [activeMobileStage, setActiveMobileStage] = useState<TaskStatus>(() =>
    tasks.some((t) => t.status === 'in_progress') ? 'in_progress' : 'backlog'
  );

  const todayIso = useMemo(() => getTodayIso(), []);

  const projectById = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects]
  );

  const sortedProjects = useMemo(
    () => [...projects].sort((a, b) => a.name.localeCompare(b.name)),
    [projects]
  );

  const projectTaskCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const task of tasks) {
      counts.set(task.projectId, (counts.get(task.projectId) || 0) + 1);
    }
    return counts;
  }, [tasks]);

  const availableTags = useMemo(() => {
    const set = new Set<string>();
    for (const task of tasks) {
      if (selectedProjectId !== 'all' && task.projectId !== selectedProjectId) continue;
      for (const tag of getTaskTags(task)) {
        if (tag.trim()) set.add(tag.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [tasks, selectedProjectId]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter((task) => {
      if (selectedProjectId !== 'all' && task.projectId !== selectedProjectId) return false;
      if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
      const taskTags = getTaskTags(task);
      if (tagFilter !== 'all' && !taskTags.includes(tagFilter)) return false;
      if (assigneeFilter === 'human' && task.assigneeType !== 'human') return false;
      if (assigneeFilter === 'agents' && task.assigneeType !== 'agent') return false;
      if (
        assigneeFilter !== 'all' &&
        assigneeFilter !== 'human' &&
        assigneeFilter !== 'agents' &&
        task.assigneeId !== assigneeFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${task.taskKey} ${task.title} ${task.assigneeName} ${task.description} ${taskTags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, selectedProjectId, priorityFilter, tagFilter, assigneeFilter, searchQuery]);

  const handleDragStart = (e: DragEvent, taskId: string) => {
    setDraggingTaskId(taskId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', taskId);
  };

  const handleDragOver = (e: DragEvent, columnId: TaskStatus) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColumn !== columnId) {
      setDragOverColumn(columnId);
    }
  };

  const handleDrop = async (e: DragEvent, targetStatus: TaskStatus) => {
    e.preventDefault();
    const taskId = e.dataTransfer.getData('text/plain') || draggingTaskId;
    setDraggingTaskId(null);
    setDragOverColumn(null);
    if (!taskId) return;
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.status === targetStatus) return;
    await onMoveTask(task, targetStatus);
  };

  const handleDragEnd = () => {
    setDraggingTaskId(null);
    setDragOverColumn(null);
  };

  const activeMobileColumn =
    TASK_STATUS_COLUMNS.find((c) => c.id === activeMobileStage) || TASK_STATUS_COLUMNS[0];
  const activeMobileTasks = filteredTasks.filter((t) => t.status === activeMobileStage);

  return (
    <div className="space-y-4 sm:space-y-5 min-w-0">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg px-3 sm:px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[180px] sm:max-w-xs w-full sm:w-auto">
            <Search className="w-4 h-4 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tasks by key or title..."
              aria-label="Filter tasks"
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:bg-white dark:focus:bg-neutral-800 focus:border-blue-500"
            />
          </div>

          <Dropdown
            value={selectedProjectId}
            onChange={(v) => onSelectProject?.(v)}
            ariaLabel="Filter by project"
            className="max-w-full sm:max-w-[230px]"
            options={[
              { value: 'all', label: 'All Projects', meta: `${tasks.length}` },
              ...sortedProjects.map((project) => ({
                value: project.id,
                label: `${project.name} (${project.key})`,
                meta: `${projectTaskCounts.get(project.id) || 0}`,
              })),
            ]}
          />

          <Dropdown
            value={assigneeFilter}
            onChange={setAssigneeFilter}
            ariaLabel="Filter by assignee"
            options={[
              { value: 'all', label: 'All Assignees' },
              { value: 'human', label: 'Assigned to Me' },
              { value: 'agents', label: 'All AI Agents' },
              ...agents.map((a) => ({
                value: a.id,
                label: `Agent: ${a.name}`,
              })),
            ]}
          />

          <Dropdown
            value={priorityFilter}
            onChange={(v) => setPriorityFilter(v as 'all' | TaskPriority)}
            ariaLabel="Filter by priority"
            options={[
              { value: 'all', label: 'All Priorities' },
              ...TASK_PRIORITIES.map((p) => ({
                value: p.id,
                label: `Priority: ${p.label}`,
              })),
            ]}
          />

          <Dropdown
            value={tagFilter}
            onChange={setTagFilter}
            ariaLabel="Filter by tag"
            options={[
              { value: 'all', label: 'All Tags' },
              ...availableTags.map((tag) => ({
                value: tag,
                label: `#${tag}`,
              })),
            ]}
          />
        </div>

        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-neutral-400 whitespace-nowrap">
          {filteredTasks.length} {filteredTasks.length === 1 ? 'task' : 'tasks'}
        </span>
      </div>

      {/* Mobile Stage-Tabbed Board (< md) — Zero Horizontal Scroll */}
      <div className="md:hidden space-y-3 min-w-0">
        {/* 4-Tab Stage Switcher */}
        <div
          role="tablist"
          aria-label="Board stages"
          className="grid grid-cols-4 gap-1 p-1 bg-slate-100 dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg"
        >
          {TASK_STATUS_COLUMNS.map((col) => {
            const count = filteredTasks.filter((t) => t.status === col.id).length;
            const isActive = activeMobileStage === col.id;
            return (
              <button
                key={col.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveMobileStage(col.id)}
                className={`flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer min-w-0 ${
                  isActive
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-800 dark:text-neutral-100'
                    : 'text-slate-500 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'
                }`}
              >
                <span className="inline-flex items-center gap-1 max-w-full">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${STAGE_DOT_CLASS[col.id]}`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{STAGE_SHORT_LABEL[col.id]}</span>
                </span>
                <span
                  className={`font-mono tabular-nums text-[10px] ${
                    isActive
                      ? 'text-slate-700 dark:text-neutral-200 font-semibold'
                      : 'text-slate-400 dark:text-neutral-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Stage Vertical Task Stack */}
        <div role="tabpanel" aria-label={activeMobileColumn.label} className="space-y-2.5 min-w-0">
          {activeMobileTasks.length === 0 ? (
            <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg py-10 px-4 text-center space-y-1.5">
              <p className="text-sm font-medium text-slate-700 dark:text-neutral-300">
                No tasks in {activeMobileColumn.label}
              </p>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Add a new task or move one here from another stage.
              </p>
            </div>
          ) : (
            activeMobileTasks.map((task) => {
              const project = projectById.get(task.projectId);
              const completedSubtasks = task.subtasks.filter((s) => s.done).length;
              const taskTags = getTaskTags(task);
              const isOverdue = Boolean(
                task.dueDate && task.status !== 'done' && task.dueDate < todayIso
              );
              return (
                <div
                  key={task.id}
                  onClick={() => onOpenTask(task.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenTask(task.id);
                    }
                  }}
                  className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg p-3.5 space-y-2.5 cursor-pointer active:bg-slate-50 dark:active:bg-neutral-800/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono font-medium text-slate-700 dark:text-neutral-300 shrink-0">
                        {task.taskKey}
                      </span>
                      {selectedProjectId === 'all' && project && (
                        <span className="px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200/80 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700 rounded truncate">
                          {project.key}
                        </span>
                      )}
                    </div>
                    <span className={`capitalize shrink-0 ${PRIORITY_TEXT_CLASS[task.priority]}`}>
                      {task.priority}
                    </span>
                  </div>

                  <h4 className="text-sm font-medium text-slate-900 dark:text-neutral-100 leading-snug">
                    {task.title}
                  </h4>

                  {task.blocked && (
                    <div className="px-2.5 py-1.5 rounded-md bg-red-50 border border-red-200/80 dark:bg-red-500/10 dark:border-red-500/30 text-xs text-red-700 dark:text-red-400 font-medium">
                      Blocked{task.blockerReason ? ` · ${task.blockerReason}` : ''}
                    </div>
                  )}

                  {taskTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      {taskTags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200/80 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700 rounded"
                        >
                          {tag}
                        </span>
                      ))}
                      {taskTags.length > 4 && (
                        <span className="text-[10px] font-mono text-slate-400 dark:text-neutral-500">
                          +{taskTags.length - 4}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-neutral-400">
                      <span>
                        {task.subtasks.length > 0
                          ? `${completedSubtasks}/${task.subtasks.length} subtasks`
                          : 'Progress'}
                      </span>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-neutral-300">
                        {task.progress}%
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          task.blocked
                            ? 'bg-red-500'
                            : task.status === 'done'
                              ? 'bg-emerald-600 dark:bg-emerald-500'
                              : 'bg-blue-600 dark:bg-blue-500'
                        }`}
                        style={{ width: `${task.progress}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-neutral-400">
                    <span className="truncate">
                      {task.assigneeType === 'agent' ? 'Agent: ' : ''}
                      <span className="text-slate-700 dark:text-neutral-200 font-medium">
                        {task.assigneeName}
                      </span>
                    </span>
                    {task.dueDate && (
                      <span
                        className={`font-mono tabular-nums text-[11px] shrink-0 ${
                          isOverdue
                            ? 'text-red-600 font-medium bg-red-50 border border-red-200/70 dark:text-red-400 dark:bg-red-500/15 dark:border-red-500/30 px-1.5 py-0.5 rounded'
                            : ''
                        }`}
                      >
                        {task.dueDate}
                      </span>
                    )}
                  </div>

                  <div
                    className="pt-2.5 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Dropdown
                      value={task.status}
                      ariaLabel={`Move ${task.taskKey} to stage`}
                      align="left"
                      onChange={(v) => void onMoveTask(task, v as TaskStatus)}
                      options={TASK_STATUS_COLUMNS.map((c) => ({
                        value: c.id,
                        label: c.label,
                      }))}
                    />
                    {task.status !== 'done' && (
                      <button
                        type="button"
                        onClick={() => void onMoveTask(task, 'done')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 dark:text-emerald-400 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 dark:border-emerald-500/30 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Done
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}

          <button
            type="button"
            onClick={() => onOpenNewTask(activeMobileStage)}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-50 border border-dashed border-slate-300 dark:text-neutral-300 dark:hover:text-neutral-100 dark:bg-neutral-900 dark:hover:bg-neutral-800 dark:border-neutral-700 rounded-lg transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add task to {activeMobileColumn.label}
          </button>
        </div>
      </div>

      {/* Desktop 4-Column Drag-and-Drop Kanban Grid (md+) */}
      <div className="hidden md:grid md:grid-cols-2 xl:grid-cols-4 gap-5 items-start">
        {TASK_STATUS_COLUMNS.map((col) => {
          const columnTasks = filteredTasks.filter((t) => t.status === col.id);
          const isDropTarget = dragOverColumn === col.id;
          return (
            <div
              key={col.id}
              onDragOver={(e) => handleDragOver(e, col.id)}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node) && dragOverColumn === col.id) {
                  setDragOverColumn(null);
                }
              }}
              onDrop={(e) => void handleDrop(e, col.id)}
              className={`min-w-0 rounded-lg border transition-all min-h-[360px] flex flex-col ${
                isDropTarget
                  ? 'bg-blue-50/70 border-blue-400 ring-2 ring-blue-500/20 dark:bg-blue-500/10 dark:border-blue-500/60'
                  : draggingTaskId
                    ? 'bg-slate-100/80 border-slate-300 border-dashed dark:bg-neutral-900/80 dark:border-neutral-600'
                    : 'bg-slate-100/70 border-slate-200 dark:bg-neutral-900/60 dark:border-neutral-800'
              }`}
            >
              {/* Column Header */}
              <div className="px-4 py-3 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-neutral-100">
                      {col.label}
                    </h3>
                    <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-neutral-400">
                      {columnTasks.length}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenNewTask(col.id)}
                  title={`Add task to ${col.label}`}
                  aria-label={`Add task to ${col.label}`}
                  className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800 rounded transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Cards */}
              <div className="p-3 space-y-2.5 flex-1">
                {isDropTarget && (
                  <div className="px-3 py-2 text-center text-[11px] font-medium text-blue-700 bg-blue-100/70 border border-dashed border-blue-400 dark:text-blue-300 dark:bg-blue-500/15 dark:border-blue-500/50 rounded-md">
                    Drop to move to {col.label}
                  </div>
                )}
                {columnTasks.length === 0 ? (
                  <div className="py-10 px-3 text-center text-xs text-slate-400 dark:text-neutral-500">
                    Drop a task here or click + to add
                  </div>
                ) : (
                  columnTasks.map((task) => {
                    const project = projectById.get(task.projectId);
                    const completedSubtasks = task.subtasks.filter((s) => s.done).length;
                    const taskTags = getTaskTags(task);
                    const isOverdue = Boolean(
                      task.dueDate && task.status !== 'done' && task.dueDate < todayIso
                    );
                    return (
                      <div
                        key={task.id}
                        draggable
                        onDragStart={(e) => handleDragStart(e, task.id)}
                        onDragEnd={handleDragEnd}
                        onClick={() => onOpenTask(task.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onOpenTask(task.id);
                          }
                        }}
                        className={`group bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 hover:border-slate-300 dark:hover:border-neutral-700 hover:shadow-xs rounded-md p-3.5 space-y-2.5 transition-all cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                          draggingTaskId === task.id ? 'opacity-40 scale-[0.98] ring-2 ring-blue-400' : ''
                        }`}
                      >
                        {/* Quiet 1-line unboxed kicker */}
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-neutral-400">
                          <div className="truncate">
                            <span className="font-mono text-slate-600 dark:text-neutral-300">{task.taskKey}</span>
                            {selectedProjectId === 'all' && project && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span>{project.name}</span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {task.status !== 'done' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void onMoveTask(task, 'done');
                                }}
                                title="Mark Done"
                                aria-label={`Mark ${task.taskKey} as done`}
                                className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 p-0.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:text-neutral-500 dark:hover:text-emerald-400 dark:hover:bg-emerald-500/15 rounded transition-all cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <span className={`capitalize ${PRIORITY_TEXT_CLASS[task.priority]}`}>
                              {task.priority}
                            </span>
                          </div>
                        </div>

                        {/* Title */}
                        <h4 className="text-sm font-medium text-slate-900 dark:text-neutral-100 leading-snug line-clamp-2">
                          {task.title}
                        </h4>

                        {/* Compact Tag Pills */}
                        {taskTags.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {taskTags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="px-1.5 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200/80 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700 rounded"
                              >
                                {tag}
                              </span>
                            ))}
                            {taskTags.length > 3 && (
                              <span className="text-[10px] font-mono text-slate-400 dark:text-neutral-500">
                                +{taskTags.length - 3}
                              </span>
                            )}
                          </div>
                        )}

                        {task.blocked && (
                          <p className="text-xs text-red-600 dark:text-red-400 font-medium truncate">
                            Blocked{task.blockerReason ? ` · ${task.blockerReason}` : ''}
                          </p>
                        )}

                        {/* Progress bar */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-neutral-400">
                            <span>
                              {task.subtasks.length > 0
                                ? `${completedSubtasks}/${task.subtasks.length} subtasks`
                                : 'Progress'}
                            </span>
                            <span className="font-mono tabular-nums text-slate-700 dark:text-neutral-300">
                              {task.progress}%
                            </span>
                          </div>
                          <div className="h-1 bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                task.blocked
                                  ? 'bg-red-500'
                                  : task.status === 'done'
                                    ? 'bg-emerald-600 dark:bg-emerald-500'
                                    : 'bg-blue-600 dark:bg-blue-500'
                              }`}
                              style={{ width: `${task.progress}%` }}
                            />
                          </div>
                        </div>

                        {/* Clean unboxed footer */}
                        <div className="pt-1 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-neutral-400">
                          <span className="truncate">
                            {task.assigneeType === 'agent' ? 'Agent: ' : ''}
                            <span className="text-slate-700 dark:text-neutral-200 font-medium">{task.assigneeName}</span>
                          </span>
                          {task.dueDate && (
                            <span
                              title={isOverdue ? 'Overdue' : undefined}
                              className={`font-mono tabular-nums text-[11px] shrink-0 ${
                                isOverdue
                                  ? 'text-red-600 font-medium bg-red-50 border border-red-200/70 dark:text-red-400 dark:bg-red-500/15 dark:border-red-500/30 px-1.5 py-0.5 rounded'
                                  : ''
                              }`}
                            >
                              {task.dueDate}
                            </span>
                          )}
                        </div>

                        {/* Touch-friendly stage switcher (mobile/tablet only) */}
                        <div
                          className="md:hidden pt-1 flex items-center justify-between gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="text-[11px] text-slate-400 dark:text-neutral-500">Move to</span>
                          <Dropdown
                            value={task.status}
                            ariaLabel={`Move ${task.taskKey} to stage`}
                            align="right"
                            onChange={(v) => void onMoveTask(task, v as TaskStatus)}
                            options={TASK_STATUS_COLUMNS.map((c) => ({
                              value: c.id,
                              label: c.label,
                            }))}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
