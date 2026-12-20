import { useMemo, useState } from 'react';
import { ArrowDownUp, Search } from 'lucide-react';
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

interface TaskListViewProps {
  projects: Project[];
  tasks: Task[];
  agents: Agent[];
  selectedProjectId: string;
  onSelectProject?: (projectId: string) => void;
  onMoveTask: (task: Task, nextStatus: TaskStatus) => Promise<void>;
  onOpenTask: (taskId: string) => void;
  onOpenNewTask: () => void;
}

type SortKey = 'taskKey' | 'priority' | 'progress' | 'dueDate';

const PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const PRIORITY_LABEL_CLASS: Record<TaskPriority, string> = {
  low: 'text-slate-500 dark:text-neutral-500',
  medium: 'text-slate-700 dark:text-neutral-300',
  high: 'text-amber-700 dark:text-amber-400 font-medium',
  urgent: 'text-red-600 dark:text-red-400 font-medium',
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

export function TaskListView({
  projects,
  tasks,
  agents,
  selectedProjectId,
  onSelectProject,
  onMoveTask,
  onOpenTask,
  onOpenNewTask,
}: TaskListViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TaskStatus>('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TaskPriority>('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [sortKey, setSortKey] = useState<SortKey>('priority');
  const [sortAsc, setSortAsc] = useState(false);

  const todayIso = useMemo(() => getTodayIso(), []);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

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

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = tasks.filter((task) => {
      if (selectedProjectId !== 'all' && task.projectId !== selectedProjectId) return false;
      if (statusFilter !== 'all' && task.status !== statusFilter) return false;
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

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'taskKey') {
        cmp = a.taskKey.localeCompare(b.taskKey);
      } else if (sortKey === 'priority') {
        cmp = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      } else if (sortKey === 'progress') {
        cmp = a.progress - b.progress;
      } else if (sortKey === 'dueDate') {
        cmp = (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31');
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [tasks, selectedProjectId, statusFilter, priorityFilter, tagFilter, assigneeFilter, searchQuery, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === 'taskKey' || key === 'dueDate');
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Segmented Status Controls & Filters */}
      <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg p-3 sm:p-3.5 flex flex-col lg:flex-row lg:flex-wrap lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-neutral-800 rounded-md overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              statusFilter === 'all'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-900 dark:text-neutral-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'
            }`}
          >
            All
          </button>
          {TASK_STATUS_COLUMNS.map((col) => (
            <button
              key={col.id}
              type="button"
              onClick={() => setStatusFilter(col.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === col.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-900 dark:text-neutral-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'
              }`}
            >
              {col.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 flex-1 lg:justify-end min-w-0">
          <div className="relative flex-1 min-w-[160px] w-full sm:w-auto sm:max-w-xs">
            <Search className="w-4 h-4 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks..."
              aria-label="Search tasks"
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
                label: p.label,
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
      </div>

      {/* High-Density Table */}
      <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden min-w-0">
        {filtered.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <p className="text-sm text-slate-600 dark:text-neutral-400">No tasks match the current filter criteria.</p>
            <button
              type="button"
              onClick={onOpenNewTask}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer"
            >
              Create New Task
            </button>
          </div>
        ) : (
          <>
            {/* Mobile Stacked Card List (< md) */}
            <ul className="md:hidden divide-y divide-slate-100 dark:divide-neutral-800/80">
              {filtered.map((task) => {
                const project = projectMap.get(task.projectId);
                const taskTags = getTaskTags(task);
                const isOverdue = Boolean(
                  task.dueDate && task.status !== 'done' && task.dueDate < todayIso
                );
                return (
                  <li
                    key={task.id}
                    onClick={() => onOpenTask(task.id)}
                    className="p-3.5 space-y-2.5 hover:bg-slate-50 active:bg-slate-50 dark:hover:bg-neutral-800/50 dark:active:bg-neutral-800/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-slate-600 dark:text-neutral-300 shrink-0">{task.taskKey}</span>
                        {selectedProjectId === 'all' && project && (
                          <span className="text-slate-400 dark:text-neutral-500 truncate">· {project.name}</span>
                        )}
                      </div>
                      <span className={`capitalize shrink-0 ${PRIORITY_LABEL_CLASS[task.priority]}`}>
                        {task.priority}
                      </span>
                    </div>

                    <div className="text-sm font-medium text-slate-900 dark:text-neutral-100 leading-snug">
                      {task.title}
                    </div>

                    {task.blocked && (
                      <div className="text-xs text-red-600 dark:text-red-400 font-medium">
                        Blocked{task.blockerReason ? `: ${task.blockerReason}` : ''}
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
                      </div>
                    )}

                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 h-1.5 bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            task.blocked
                              ? 'bg-red-500'
                              : task.status === 'done'
                                ? 'bg-emerald-600 dark:bg-emerald-500'
                                : 'bg-blue-600 dark:bg-blue-500'
                          }`}
                          style={{ width: `${task.progress}%` }}
                        />
                      </div>
                      <span className="font-mono tabular-nums text-xs text-slate-700 dark:text-neutral-300 w-9 text-right">
                        {task.progress}%
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="text-xs text-slate-600 dark:text-neutral-400 truncate">
                        {task.assigneeName}
                        <span className="text-slate-400 dark:text-neutral-500">
                          {' '}
                          · {task.assigneeType === 'agent' ? 'Agent' : 'Human'}
                        </span>
                        {task.dueDate && (
                          <span
                            className={`ml-2 font-mono tabular-nums text-[11px] ${
                              isOverdue ? 'text-red-600 dark:text-red-400 font-medium' : 'text-slate-500 dark:text-neutral-400'
                            }`}
                          >
                            {task.dueDate}
                          </span>
                        )}
                      </div>
                      <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                        <Dropdown
                          value={task.status}
                          ariaLabel={`Change status for ${task.taskKey}`}
                          align="right"
                          onChange={(v) => void onMoveTask(task, v as TaskStatus)}
                          options={TASK_STATUS_COLUMNS.map((c) => ({
                            value: c.id,
                            label: c.label,
                          }))}
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-800/50 text-xs font-medium text-slate-500 dark:text-neutral-400">
                  <th className="py-2.5 px-4 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('taskKey')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-neutral-100 cursor-pointer"
                    >
                      Key
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4">Task</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Assignee</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('priority')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-neutral-100 cursor-pointer"
                    >
                      Priority
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('progress')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-neutral-100 cursor-pointer"
                    >
                      Progress
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort('dueDate')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-neutral-100 cursor-pointer"
                    >
                      Due
                      <ArrowDownUp className="w-3 h-3" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-neutral-800/80 text-sm">
                {filtered.map((task) => {
                  const project = projectMap.get(task.projectId);
                  const taskTags = getTaskTags(task);
                  const isOverdue = Boolean(
                    task.dueDate && task.status !== 'done' && task.dueDate < todayIso
                  );
                  return (
                    <tr
                      key={task.id}
                      onClick={() => onOpenTask(task.id)}
                      className="hover:bg-slate-50 dark:hover:bg-neutral-800/50 transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-600 dark:text-neutral-400 whitespace-nowrap">
                        {task.taskKey}
                      </td>
                      <td className="py-2.5 px-4 max-w-md">
                        <div className="font-medium text-slate-900 dark:text-neutral-100 truncate">{task.title}</div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          {(selectedProjectId === 'all' && project) || task.blocked ? (
                            <span className="text-xs text-slate-500 dark:text-neutral-400 truncate">
                              {selectedProjectId === 'all' && project ? project.name : ''}
                              {task.blocked && (
                                <span className="text-red-600 dark:text-red-400 font-medium">
                                  {selectedProjectId === 'all' && project ? ' · ' : ''}
                                  Blocked{task.blockerReason ? `: ${task.blockerReason}` : ''}
                                </span>
                              )}
                            </span>
                          ) : null}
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
                      </td>
                      <td
                        className="py-2.5 px-4 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Dropdown
                          value={task.status}
                          ariaLabel={`Change status for ${task.taskKey}`}
                          align="right"
                          onChange={(v) => void onMoveTask(task, v as TaskStatus)}
                          options={TASK_STATUS_COLUMNS.map((c) => ({
                            value: c.id,
                            label: c.label,
                          }))}
                        />
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-xs text-slate-700 dark:text-neutral-300">
                        {task.assigneeName}
                        <span className="text-slate-400 dark:text-neutral-500">
                          {' '}
                          · {task.assigneeType === 'agent' ? 'Agent' : 'Human'}
                        </span>
                      </td>
                      <td className={`py-2.5 px-4 whitespace-nowrap text-xs capitalize ${PRIORITY_LABEL_CLASS[task.priority]}`}>
                        {task.priority}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-2.5">
                          <div className="w-16 h-1.5 bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                task.blocked
                                  ? 'bg-red-500'
                                  : task.status === 'done'
                                    ? 'bg-emerald-600 dark:bg-emerald-500'
                                    : 'bg-blue-600 dark:bg-blue-500'
                              }`}
                              style={{ width: `${task.progress}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-xs text-slate-700 dark:text-neutral-300 w-9 text-right">
                            {task.progress}%
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-right font-mono tabular-nums text-xs">
                        {task.dueDate ? (
                          <span
                            title={isOverdue ? 'Overdue' : undefined}
                            className={
                              isOverdue
                                ? 'text-red-600 font-medium bg-red-50 border border-red-200/70 dark:text-red-400 dark:bg-red-500/15 dark:border-red-500/30 px-1.5 py-0.5 rounded'
                                : 'text-slate-500 dark:text-neutral-400'
                            }
                          >
                            {task.dueDate}
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-neutral-500">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
