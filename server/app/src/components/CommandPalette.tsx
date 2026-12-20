import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CornerDownLeft,
  Download,
  FileCode2,
  FolderKanban,
  FolderPlus,
  ListChecks,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import type { Agent, Project, Task } from '../types/workspace';

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  tasks: Task[];
  projects: Project[];
  agents: Agent[];
  onOpenTask: (taskId: string) => void;
  onSelectProject: (projectId: string) => void;
  onOpenProjects?: () => void;
  onOpenForMe?: () => void;
  onOpenAgents: () => void;
  onNewTask: () => void;
  onNewProject: () => void;
  onRefresh: () => void;
  onExportBackup: () => void;
  onOpenOpenApi: () => void;
  theme?: 'light' | 'charcoal';
  onToggleTheme?: () => void;
}

type ResultGroup = 'Actions' | 'Tasks' | 'Projects' | 'Agents';

interface PaletteItem {
  id: string;
  group: ResultGroup;
  title: string;
  subtitle?: string;
  badge?: string;
  shortcut?: string;
  keywords: string;
  icon:
    | 'new-task'
    | 'new-project'
    | 'refresh'
    | 'export'
    | 'openapi'
    | 'theme'
    | 'task'
    | 'project'
    | 'for-me'
    | 'agent';
  statusTone?: 'done' | 'blocked' | 'active' | 'paused' | 'default';
  onSelect: () => void;
}

function fuzzyScore(query: string, target: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const t = target.toLowerCase();

  const idx = t.indexOf(q);
  if (idx !== -1) {
    // Prefer exact prefix or word-boundary matches
    return 100 - Math.min(idx, 50) + (idx === 0 ? 40 : t[idx - 1] === ' ' || t[idx - 1] === '-' ? 20 : 0);
  }

  // Subsequence match
  let qi = 0;
  let score = 0;
  let consecutive = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      qi++;
      consecutive++;
      score += 10 + consecutive * 4;
    } else {
      consecutive = 0;
    }
  }
  return qi === q.length ? score : 0;
}

function formatStatusLabel(status: string): string {
  return status.replace('_', ' ');
}

export function CommandPalette({
  open,
  onClose,
  tasks,
  projects,
  agents,
  onOpenTask,
  onSelectProject,
  onOpenProjects,
  onOpenForMe,
  onOpenAgents,
  onNewTask,
  onNewProject,
  onRefresh,
  onExportBackup,
  onOpenOpenApi,
  theme = 'light',
  onToggleTheme,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Map<number, HTMLButtonElement>>(new Map());

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) map.set(p.id, p);
    return map;
  }, [projects]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const actions: PaletteItem[] = [
      {
        id: 'action-new-task',
        group: 'Actions',
        title: 'New Task',
        subtitle: 'Create a task and optionally dispatch to an AI agent',
        shortcut: 'N',
        keywords: 'new create add task issue ticket',
        icon: 'new-task',
        onSelect: () => {
          onClose();
          onNewTask();
        },
      },
      {
        id: 'action-new-project',
        group: 'Actions',
        title: 'New Project',
        subtitle: 'Start a new project board with a custom key',
        keywords: 'new create project workspace board',
        icon: 'new-project',
        onSelect: () => {
          onClose();
          onNewProject();
        },
      },
      ...(onOpenForMe
        ? [
            {
              id: 'action-open-for-me',
              group: 'Actions' as const,
              title: 'Go to For Me',
              subtitle: `Action items assigned to you (${tasks.filter((t) => t.assigneeType === 'human' && t.status !== 'done').length} open)`,
              shortcut: '2',
              keywords: 'for me inbox personal human guide md instructions action required',
              icon: 'for-me' as const,
              onSelect: () => {
                onClose();
                onOpenForMe();
              },
            },
          ]
        : []),
      ...(onOpenProjects
        ? [
            {
              id: 'action-open-projects',
              group: 'Actions' as const,
              title: 'Go to Projects',
              subtitle: `Browse all ${projects.length} workspace projects`,
              keywords: 'projects all directory list grid overview',
              icon: 'project' as const,
              onSelect: () => {
                onClose();
                onOpenProjects();
              },
            },
          ]
        : []),
      {
        id: 'action-refresh',
        group: 'Actions',
        title: 'Refresh Workspace',
        subtitle: 'Sync latest tasks, activity, and webhook logs from D1',
        keywords: 'refresh reload sync workspace data',
        icon: 'refresh',
        onSelect: () => {
          onClose();
          onRefresh();
        },
      },
      {
        id: 'action-export',
        group: 'Actions',
        title: 'Export Backup JSON',
        subtitle: 'Download full workspace snapshot (projects, tasks, updates)',
        keywords: 'export backup json download archive snapshot',
        icon: 'export',
        onSelect: () => {
          onClose();
          onExportBackup();
        },
      },
      {
        id: 'action-openapi',
        group: 'Actions',
        title: 'Open OpenAPI Spec',
        subtitle: 'View /api/v1/openapi.json for external AI agent discovery',
        keywords: 'openapi swagger api spec json docs schema',
        icon: 'openapi',
        onSelect: () => {
          onClose();
          onOpenOpenApi();
        },
      },
      ...(onToggleTheme
        ? [
            {
              id: 'action-toggle-theme',
              group: 'Actions' as const,
              title: theme === 'charcoal' ? 'Switch to Light Theme' : 'Switch to Charcoal Theme',
              subtitle:
                theme === 'charcoal'
                  ? 'Return to the crisp light workspace palette'
                  : 'Switch to the refined matte dark charcoal palette',
              keywords: 'theme dark charcoal light mode appearance color toggle',
              icon: 'theme' as const,
              onSelect: () => {
                onClose();
                onToggleTheme();
              },
            },
          ]
        : []),
    ];

    const taskItems: PaletteItem[] = tasks.map((task) => {
      const proj = projectMap.get(task.projectId);
      const tagText = task.tags?.length ? ` · ${task.tags.map((t) => `#${t}`).join(' ')}` : '';
      return {
        id: `task-${task.id}`,
        group: 'Tasks',
        title: task.title,
        subtitle: `${proj?.name || 'Project'} · ${task.assigneeName || 'Unassigned'}${tagText}`,
        badge: task.taskKey,
        shortcut: formatStatusLabel(task.status),
        keywords: `${task.taskKey} ${task.title} ${task.description} ${task.assigneeName} ${task.status} ${task.priority} ${(task.tags || []).join(' ')}`,
        icon: 'task',
        statusTone: task.blocked ? 'blocked' : task.status === 'done' ? 'done' : 'default',
        onSelect: () => {
          onClose();
          onOpenTask(task.id);
        },
      };
    });

    const projectItems: PaletteItem[] = projects.map((project) => {
      const count = tasks.filter((t) => t.projectId === project.id).length;
      return {
        id: `project-${project.id}`,
        group: 'Projects',
        title: project.name,
        subtitle: project.description || `${count} ${count === 1 ? 'task' : 'tasks'}`,
        badge: project.key,
        shortcut: `${count} tasks`,
        keywords: `${project.key} ${project.name} ${project.description} ${project.status}`,
        icon: 'project',
        statusTone: project.status === 'active' ? 'active' : 'paused',
        onSelect: () => {
          onClose();
          onSelectProject(project.id);
        },
      };
    });

    const agentItems: PaletteItem[] = agents.map((agent) => ({
      id: `agent-${agent.id}`,
      group: 'Agents',
      title: agent.name,
      subtitle: agent.role || agent.description || 'AI Agent',
      badge: agent.status,
      keywords: `${agent.name} ${agent.role} ${agent.description} ${agent.status} agent webhook`,
      icon: 'agent',
      statusTone: agent.status === 'active' ? 'active' : 'paused',
      onSelect: () => {
        onClose();
        onOpenAgents();
      },
    }));

    return [...actions, ...taskItems, ...projectItems, ...agentItems];
  }, [
    agents,
    onClose,
    onExportBackup,
    onNewProject,
    onNewTask,
    onOpenAgents,
    onOpenOpenApi,
    onOpenForMe,
    onOpenProjects,
    onOpenTask,
    onRefresh,
    onSelectProject,
    onToggleTheme,
    projectMap,
    projects,
    tasks,
    theme,
  ]);

  const filteredItems = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      // Show all actions, top 6 tasks, top 4 projects, top 4 agents
      const actions = allItems.filter((i) => i.group === 'Actions');
      const topTasks = allItems.filter((i) => i.group === 'Tasks').slice(0, 6);
      const topProjects = allItems.filter((i) => i.group === 'Projects').slice(0, 4);
      const topAgents = allItems.filter((i) => i.group === 'Agents').slice(0, 4);
      return [...actions, ...topTasks, ...topProjects, ...topAgents];
    }

    const scored = allItems
      .map((item) => ({
        item,
        score: Math.max(
          fuzzyScore(trimmed, item.title) * 1.2,
          fuzzyScore(trimmed, item.badge || '') * 1.3,
          fuzzyScore(trimmed, item.keywords)
        ),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 24)
      .map((entry) => entry.item);

    return scored;
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const el = itemRefs.current.get(activeIndex);
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (!open) return null;

  const groupedSections: { group: ResultGroup; items: { item: PaletteItem; flatIndex: number }[] }[] = [];
  const groupOrder: ResultGroup[] = ['Actions', 'Tasks', 'Projects', 'Agents'];
  let flatCounter = 0;

  if (query.trim()) {
    // Keep relevance order grouped cleanly
    for (const group of groupOrder) {
      const matches = filteredItems.filter((i) => i.group === group);
      if (matches.length > 0) {
        groupedSections.push({
          group,
          items: matches.map((item) => ({ item, flatIndex: flatCounter++ })),
        });
      }
    }
  } else {
    for (const group of groupOrder) {
      const matches = filteredItems.filter((i) => i.group === group);
      if (matches.length > 0) {
        groupedSections.push({
          group,
          items: matches.map((item) => ({ item, flatIndex: flatCounter++ })),
        });
      }
    }
  }

  const orderedItems = groupedSections.flatMap((section) => section.items.map((x) => x.item));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (orderedItems.length > 0) {
        setActiveIndex((prev) => (prev + 1) % orderedItems.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (orderedItems.length > 0) {
        setActiveIndex((prev) => (prev - 1 + orderedItems.length) % orderedItems.length);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const current = orderedItems[activeIndex];
      if (current) {
        current.onSelect();
      }
    }
  };

  const renderIcon = (icon: PaletteItem['icon'], active: boolean) => {
    const cls = `w-4 h-4 shrink-0 ${active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-neutral-500'}`;
    switch (icon) {
      case 'new-task':
        return <Plus className={cls} />;
      case 'new-project':
        return <FolderPlus className={cls} />;
      case 'refresh':
        return <RefreshCw className={cls} />;
      case 'export':
        return <Download className={cls} />;
      case 'openapi':
        return <FileCode2 className={cls} />;
      case 'theme':
        return theme === 'charcoal' ? <Sun className={cls} /> : <Moon className={cls} />;
      case 'task':
        return <ListChecks className={cls} />;
      case 'project':
        return <FolderKanban className={cls} />;
      case 'for-me':
        return <UserCheck className={cls} />;
      case 'agent':
        return <Bot className={cls} />;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 backdrop-blur-[1px] flex items-start justify-center pt-[6vh] sm:pt-[12vh] px-3 sm:px-4"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        className="animate-palette-in w-full max-w-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl shadow-xl dark:shadow-black/60 overflow-hidden flex flex-col max-h-[85dvh] sm:max-h-[72vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Header */}
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-neutral-800">
          <Search className="w-4 h-4 text-slate-400 dark:text-neutral-500 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks, projects, agents, or type a command..."
            className="flex-1 text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 bg-transparent focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1 text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <kbd className="kbd-chip hidden sm:inline-flex">ESC</kbd>
        </div>

        {/* Results */}
        <div className="overflow-y-auto py-2 flex-1">
          {orderedItems.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-neutral-300">No matching results</p>
              <p className="text-xs text-slate-500 dark:text-neutral-400 mt-1">
                Try searching by task key, title, tag, project, agent, or action.
              </p>
            </div>
          ) : (
            groupedSections.map((section) => (
              <div key={section.group} className="mb-2 last:mb-0">
                <div className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
                  {section.group}
                </div>
                <div className="px-2 space-y-0.5">
                  {section.items.map(({ item, flatIndex }) => {
                    const isActive = flatIndex === activeIndex;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          if (el) itemRefs.current.set(flatIndex, el);
                          else itemRefs.current.delete(flatIndex);
                        }}
                        type="button"
                        onMouseEnter={() => setActiveIndex(flatIndex)}
                        onClick={item.onSelect}
                        className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-blue-50 text-slate-900 dark:bg-neutral-800 dark:text-neutral-100'
                            : 'text-slate-700 hover:bg-slate-50 dark:text-neutral-300 dark:hover:bg-neutral-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {renderIcon(item.icon, isActive)}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              {item.badge && (
                                <span
                                  className={`font-mono text-[11px] px-1.5 py-0.5 rounded shrink-0 ${
                                    item.statusTone === 'blocked'
                                      ? 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30'
                                      : item.statusTone === 'done' || item.statusTone === 'active'
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30'
                                        : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700'
                                  }`}
                                >
                                  {item.badge}
                                </span>
                              )}
                              <span className="text-sm font-medium text-slate-900 dark:text-neutral-100 truncate">
                                {item.title}
                              </span>
                            </div>
                            {item.subtitle && (
                              <div className="text-xs text-slate-500 dark:text-neutral-400 truncate mt-0.5">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {item.shortcut && (
                            <span className="text-[11px] font-mono text-slate-400 dark:text-neutral-500 capitalize">
                              {item.shortcut}
                            </span>
                          )}
                          {isActive && <CornerDownLeft className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2 border-t border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/60 flex items-center justify-between text-[11px] text-slate-500 dark:text-neutral-400">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <kbd className="kbd-chip">↑</kbd>
              <kbd className="kbd-chip">↓</kbd>
              Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="kbd-chip">↵</kbd>
              Select
            </span>
          </div>
          <span className="inline-flex items-center gap-1">
            <kbd className="kbd-chip">ESC</kbd>
            Close
          </span>
        </div>
      </div>
    </div>
  );
}
