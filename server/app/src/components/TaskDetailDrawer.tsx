import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  ExternalLink,
  FileText,
  Plus,
  Send,
  Square,
  Tag,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { Dropdown } from './Dropdown';
import { MarkdownViewer } from './MarkdownViewer';
import {
  addTaskUpdate,
  deleteTask,
  dispatchAgentWebhook,
  fetchTaskUpdates,
  generateDocId,
  updateTaskDetails,
} from '../services/workspaceService';
import {
  formatTimestamp,
  LIMITS,
  sanitizeOptionalUrl,
  TASK_PRIORITIES,
  TASK_STATUS_COLUMNS,
  type ActorType,
  type Agent,
  type Project,
  type SubtaskItem,
  type Task,
  type TaskPriority,
  type TaskStatus,
  type TaskUpdate,
  type UpdateKind,
  type WorkspaceUser,
} from '../types/workspace';

interface TaskDetailDrawerProps {
  task: Task;
  project?: Project;
  agents: Agent[];
  user: WorkspaceUser;
  ownerName: string;
  onClose: () => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  onRefresh: () => void;
}

const MAX_TASK_TAGS = 10;
const MAX_TAG_LENGTH = 24;

function readTaskTags(task: Task): string[] {
  const tags = (task as Task & { tags?: string[] }).tags;
  return Array.isArray(tags) ? tags : [];
}

export function TaskDetailDrawer({
  task,
  project,
  agents,
  user,
  ownerName,
  onClose,
  onNotify,
  onRefresh,
}: TaskDetailDrawerProps) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [guideMd, setGuideMd] = useState(task.guideMd || '');
  const [guideTab, setGuideTab] = useState<'preview' | 'edit'>(
    task.guideMd && task.guideMd.trim().length > 0 ? 'preview' : 'edit'
  );
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [assigneeValue, setAssigneeValue] = useState(
    `${task.assigneeType}:${task.assigneeId}`
  );
  const [progress, setProgress] = useState(task.progress);
  const [blocked, setBlocked] = useState(task.blocked);
  const [blockerReason, setBlockerReason] = useState(task.blockerReason);
  const [dueDate, setDueDate] = useState(task.dueDate);
  const [tags, setTags] = useState<string[]>(() => readTaskTags(task));
  const [newTagInput, setNewTagInput] = useState('');
  const [subtasks, setSubtasks] = useState<SubtaskItem[]>(task.subtasks || []);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [updates, setUpdates] = useState<TaskUpdate[]>([]);
  const [loadingUpdates, setLoadingUpdates] = useState(true);
  const [commentText, setCommentText] = useState('');
  const [commentKind, setCommentKind] = useState<UpdateKind>('comment');
  const [artifactUrl, setArtifactUrl] = useState('');

  const [saving, setSaving] = useState(false);
  const [postingUpdate, setPostingUpdate] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [showPing, setShowPing] = useState(false);
  const [pingNote, setPingNote] = useState('');
  const [pinging, setPinging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  // Reset form when switching to a different task, or when external updates arrive and user hasn't edited
  useEffect(() => {
    setTitle(task.title);
    setDescription(task.description);
    setGuideMd(task.guideMd || '');
    setGuideTab(task.guideMd && task.guideMd.trim().length > 0 ? 'preview' : 'edit');
    setStatus(task.status);
    setPriority(task.priority);
    setAssigneeValue(`${task.assigneeType}:${task.assigneeId}`);
    setProgress(task.progress);
    setBlocked(task.blocked);
    setBlockerReason(task.blockerReason);
    setDueDate(task.dueDate);
    setTags(readTaskTags(task));
    setNewTagInput('');
    setSubtasks(task.subtasks || []);
    setIsDirty(false);
  }, [task.id]);

  useEffect(() => {
    if (isDirty) return;
    setTitle(task.title);
    setDescription(task.description);
    setGuideMd(task.guideMd || '');
    setStatus(task.status);
    setPriority(task.priority);
    setAssigneeValue(`${task.assigneeType}:${task.assigneeId}`);
    setProgress(task.progress);
    setBlocked(task.blocked);
    setBlockerReason(task.blockerReason);
    setDueDate(task.dueDate);
    setTags(readTaskTags(task));
    setSubtasks(task.subtasks || []);
  }, [task, isDirty]);

  const loadUpdates = async () => {
    setLoadingUpdates(true);
    try {
      const list = await fetchTaskUpdates(user.uid, task.id);
      setUpdates(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load task updates.', 'error');
    } finally {
      setLoadingUpdates(false);
    }
  };

  useEffect(() => {
    void loadUpdates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id, task.updatedAt]);

  const assignedAgent = assigneeValue.startsWith('agent:')
    ? agents.find((a) => a.id === assigneeValue.slice(6))
    : undefined;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const isAgent = assigneeValue.startsWith('agent:') && Boolean(assignedAgent);
      const assigneeType: ActorType = isAgent ? 'agent' : 'human';
      const assigneeId = isAgent ? assignedAgent!.id : user.uid;
      const assigneeName = isAgent ? assignedAgent!.name : ownerName;

      const pendingTags = newTagInput
        .split(',')
        .map((t) => t.trim().slice(0, MAX_TAG_LENGTH))
        .filter(Boolean);
      const mergedTags = Array.from(new Set([...tags, ...pendingTags])).slice(0, MAX_TASK_TAGS);
      if (pendingTags.length > 0) {
        setTags(mergedTags);
        setNewTagInput('');
      }

      await updateTaskDetails(task.id, {
        title,
        description,
        guideMd,
        status,
        priority,
        assigneeType,
        assigneeId,
        assigneeName,
        progress,
        blocked,
        blockerReason: blocked ? blockerReason : '',
        dueDate,
        subtasks,
        tags: mergedTags,
      });
      setIsDirty(false);
      onRefresh();
      onNotify(`Saved changes to ${task.taskKey}`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save task.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddTagsFromInput = (raw: string) => {
    const pieces = raw
      .split(',')
      .map((s) => s.trim().slice(0, MAX_TAG_LENGTH))
      .filter(Boolean);
    if (pieces.length === 0) return;
    setIsDirty(true);
    setTags((prev) => {
      const next = [...prev];
      for (const piece of pieces) {
        if (next.length >= MAX_TASK_TAGS) break;
        if (!next.includes(piece)) next.push(piece);
      }
      return next;
    });
    setNewTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setIsDirty(true);
    setTags((prev) => prev.filter((t) => t !== tagToRemove));
  };

  const handleCopyAgentPrompt = async () => {
    const origin = window.location.origin;
    const promptAgent =
      assignedAgent || agents.find((a) => a.status === 'active' && a.apiKey) || agents.find((a) => a.apiKey);
    const promptApiKey = promptAgent?.apiKey || 'YOUR_AGENT_API_KEY';

    const subtasksMarkdown =
      subtasks.length > 0
        ? subtasks.map((s) => `- [${s.done ? 'x' : ' '}] ${s.title}`).join('\n')
        : '_None_';

    const metaLines = [
      project ? `- **Project:** ${project.name} (${project.key})` : null,
      `- **Task Key:** ${task.taskKey}`,
      `- **Stage:** ${status}`,
      `- **Priority:** ${priority}`,
      `- **Progress:** ${progress}%`,
      dueDate ? `- **Due Date:** ${dueDate}` : null,
      tags.length > 0 ? `- **Tags:** ${tags.join(', ')}` : null,
      blocked ? `- **Blocked:** ${blockerReason || 'Yes'}` : null,
    ].filter(Boolean);

    const prompt = [
      `# ${task.taskKey}: ${title}`,
      '',
      ...metaLines,
      '',
      '## Specification',
      description.trim() || '_No specification provided._',
      '',
      '## Subtasks',
      subtasksMarkdown,
      '',
      '## Update This Task via AltasCollab API',
      ...(promptAgent ? [`- **Agent:** ${promptAgent.name} (\`${promptAgent.id}\`)`] : []),
      `- **Auth Header:** \`Authorization: Bearer ${promptApiKey}\``,
      '```bash',
      `curl -X PATCH "${origin}/api/v1/tasks/${task.taskKey}" \\`,
      `  -H "Authorization: Bearer ${promptApiKey}" \\`,
      '  -H "Content-Type: application/json" \\',
      '  -d \'{"status":"in_progress","progress":50,"note":"Working on this task"}\'',
      '```',
    ].join('\n');

    try {
      await navigator.clipboard.writeText(prompt);
      setCopiedPrompt(true);
      onNotify(`Copied agent prompt for ${task.taskKey}`, 'success');
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      onNotify('Unable to copy to clipboard.', 'error');
    }
  };

  const handleToggleSubtask = (subId: string) => {
    setIsDirty(true);
    const next = subtasks.map((s) => (s.id === subId ? { ...s, done: !s.done } : s));
    setSubtasks(next);
    if (next.length > 0) {
      const pct = Math.round((next.filter((s) => s.done).length / next.length) * 100);
      setProgress(pct);
    }
  };

  const handleAddSubtask = () => {
    const clean = newSubtaskTitle.trim().slice(0, LIMITS.SUBTASK_TITLE_MAX);
    if (!clean || subtasks.length >= LIMITS.SUBTASK_MAX_ITEMS) return;
    setIsDirty(true);
    const next = [...subtasks, { id: generateDocId('sub'), title: clean, done: false }];
    setSubtasks(next);
    setNewSubtaskTitle('');
  };

  const handleRemoveSubtask = (subId: string) => {
    setIsDirty(true);
    setSubtasks((prev) => prev.filter((s) => s.id !== subId));
  };

  const handlePostUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    if (artifactUrl.trim() && !sanitizeOptionalUrl(artifactUrl)) {
      onNotify('Artifact URL must start with http:// or https://', 'error');
      return;
    }
    setPostingUpdate(true);
    try {
      await addTaskUpdate(user.uid, task.id, {
        authorType: 'human',
        authorId: user.uid,
        authorName: ownerName,
        kind: commentKind,
        message: commentText,
        artifactUrl,
      });
      setCommentText('');
      setArtifactUrl('');
      await loadUpdates();
      onRefresh();
      onNotify('Update added to task timeline', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to post update.', 'error');
    } finally {
      setPostingUpdate(false);
    }
  };

  const handleDispatchWebhook = async () => {
    if (!assignedAgent) return;
    setDispatching(true);
    try {
      const res = await dispatchAgentWebhook(user, assignedAgent, 'task.dispatched', {
        taskId: task.id,
        taskKey: task.taskKey,
        projectId: task.projectId,
        projectName: project?.name || '',
        title,
        description,
        status,
        priority,
        progress,
        blocked,
        dueDate,
      });
      if (res.success) {
        onNotify(
          `Webhook delivered to ${assignedAgent.name} (HTTP ${res.httpStatus} · ${res.durationMs}ms)`,
          'success'
        );
      } else {
        onNotify(
          res.error || `Webhook to ${assignedAgent.name} returned HTTP ${res.httpStatus}`,
          'error'
        );
      }
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Webhook dispatch failed.', 'error');
    } finally {
      setDispatching(false);
    }
  };

  const handleSendPing = async () => {
    if (!assignedAgent) return;
    setPinging(true);
    try {
      const res = await dispatchAgentWebhook(user, assignedAgent, 'agent.ping', {
        message: pingNote.trim() || `Please work on ${task.taskKey}`,
        taskId: task.id,
        taskKey: task.taskKey,
        projectId: task.projectId,
        projectName: project?.name || '',
        title,
        description,
        status,
      });
      if (res.success) {
        onNotify(`Pinged ${assignedAgent.name} (HTTP ${res.httpStatus} · ${res.durationMs}ms)`, 'success');
        setPingNote('');
        setShowPing(false);
      } else {
        onNotify(res.error || `Ping returned HTTP ${res.httpStatus}`, 'error');
      }
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ping failed.', 'error');
    } finally {
      setPinging(false);
    }
  };

  const handleDelete = async () => {
    try {
      await deleteTask(task.id);
      onRefresh();
      onNotify(`Deleted ${task.taskKey}`, 'info');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete task.', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-slate-900/30 dark:bg-black/70 flex justify-end"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Task ${task.taskKey} details`}
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white dark:bg-neutral-900 border-l border-slate-200 dark:border-neutral-800 h-full flex flex-col overflow-hidden"
      >
        {/* Drawer Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2.5 sm:gap-4 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="text-xs text-slate-500 dark:text-neutral-400 truncate">
              <span className="font-mono font-medium text-slate-700 dark:text-neutral-300">{task.taskKey}</span>
              {project && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{project.name}</span>
                </>
              )}
            </div>
            <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-neutral-100 truncate">
              Task Specification & Activity
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyAgentPrompt()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 dark:text-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 dark:border-neutral-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              {copiedPrompt ? (
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-neutral-400" />
              )}
              <span className="hidden sm:inline">{copiedPrompt ? 'Copied!' : 'Copy Agent Prompt'}</span>
              <span className="sm:hidden">{copiedPrompt ? 'Copied!' : 'Prompt'}</span>
            </button>
            {assignedAgent && assignedAgent.webhookUrl && (
              <button
                type="button"
                onClick={() => void handleDispatchWebhook()}
                disabled={dispatching}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 dark:text-blue-300 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 dark:border-blue-500/30 rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <Webhook className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{dispatching ? 'Dispatching...' : 'Dispatch Webhook'}</span>
                <span className="sm:hidden">{dispatching ? 'Sending...' : 'Dispatch'}</span>
              </button>
            )}
            {assignedAgent && assignedAgent.webhookUrl && (
              <button
                type="button"
                onClick={() => setShowPing((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Ping Agent
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="p-1.5 text-slate-400 hover:text-slate-800 dark:text-neutral-500 dark:hover:text-neutral-200 rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {showPing && assignedAgent && assignedAgent.webhookUrl && (
          <div className="px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-800/50 flex items-center gap-2 shrink-0">
            <input
              type="text"
              autoFocus
              value={pingNote}
              onChange={(e) => setPingNote(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSendPing();
                }
              }}
              placeholder={`Instruction for ${assignedAgent.name} (e.g. implement the fix)`}
              className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              onClick={() => void handleSendPing()}
              disabled={pinging}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md cursor-pointer"
            >
              <Send className="w-3 h-3" />
              {pinging ? 'Sending...' : 'Send'}
            </button>
          </div>
        )}

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-6 sm:space-y-8">
          <form onSubmit={handleSave} onChange={() => setIsDirty(true)} className="space-y-4">
            <div>
              <label htmlFor="drawer-title" className="block text-xs font-medium text-slate-600 dark:text-neutral-400 mb-1">
                Title
              </label>
              <input
                id="drawer-title"
                type="text"
                required
                maxLength={LIMITS.TASK_TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="drawer-status" className="block text-xs font-medium text-slate-600 dark:text-neutral-400 mb-1">
                  Stage
                </label>
                <Dropdown
                  value={status}
                  className="w-full py-2"
                  ariaLabel="Stage"
                  onChange={(v) => {
                    const next = v as TaskStatus;
                    setStatus(next);
                    if (next === 'done') setProgress(100);
                  }}
                  options={TASK_STATUS_COLUMNS.map((c) => ({
                    value: c.id,
                    label: c.label,
                  }))}
                />
              </div>

              <div>
                <label htmlFor="drawer-priority" className="block text-xs font-medium text-slate-600 dark:text-neutral-400 mb-1">
                  Priority
                </label>
                <Dropdown
                  value={priority}
                  className="w-full py-2"
                  ariaLabel="Priority"
                  onChange={(v) => setPriority(v as TaskPriority)}
                  options={TASK_PRIORITIES.map((p) => ({
                    value: p.id,
                    label: p.label,
                  }))}
                />
              </div>

              <div>
                <label htmlFor="drawer-assignee" className="block text-xs font-medium text-slate-600 dark:text-neutral-400 mb-1">
                  Assignee
                </label>
                <Dropdown
                  value={assigneeValue}
                  className="w-full py-2"
                  ariaLabel="Assignee"
                  onChange={setAssigneeValue}
                  options={[
                    { value: `human:${user.uid}`, label: ownerName, meta: 'Human' },
                    ...agents.map((a) => ({
                      value: `agent:${a.id}`,
                      label: a.name,
                      meta: a.role,
                    })),
                  ]}
                />
              </div>

              <div>
                <label htmlFor="drawer-due" className="block text-xs font-medium text-slate-600 dark:text-neutral-400 mb-1">
                  Due Date
                </label>
                <input
                  id="drawer-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {/* Progress Slider */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="drawer-progress" className="font-medium text-slate-600 dark:text-neutral-400">
                  Progress
                </label>
                <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-neutral-100">
                  {progress}%
                </span>
              </div>
              <input
                id="drawer-progress"
                type="range"
                min={0}
                max={100}
                step={5}
                value={progress}
                onChange={(e) => setProgress(Number(e.target.value))}
                className="w-full accent-blue-600 dark:accent-blue-500 cursor-pointer"
              />
            </div>

            <div>
              <label htmlFor="drawer-desc" className="block text-xs font-medium text-slate-600 dark:text-neutral-400 mb-1">
                Specification
              </label>
              <textarea
                id="drawer-desc"
                rows={4}
                maxLength={LIMITS.TASK_DESC_MAX}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            {/* Markdown Guide (.md) */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="drawer-guide-md"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-neutral-400"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500" />
                  Markdown Guide (.md)
                </label>
                <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-neutral-800 rounded-md border border-slate-200 dark:border-neutral-700">
                  <button
                    type="button"
                    onClick={() => setGuideTab('preview')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      guideTab === 'preview'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-900 dark:text-neutral-100'
                        : 'text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-100'
                    }`}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setGuideTab('edit')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      guideTab === 'edit'
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-900 dark:text-neutral-100'
                        : 'text-slate-500 hover:text-slate-800 dark:text-neutral-400 dark:hover:text-neutral-100'
                    }`}
                  >
                    Edit
                  </button>
                </div>
              </div>

              {guideTab === 'preview' ? (
                <div className="rounded-md border border-slate-200 dark:border-neutral-800 bg-slate-50/50 dark:bg-neutral-950/50 p-3.5 min-h-[96px]">
                  {guideMd.trim().length > 0 ? (
                    <MarkdownViewer content={guideMd} />
                  ) : (
                    <div className="text-xs text-slate-400 dark:text-neutral-500 italic">
                      No Markdown guide attached yet. Switch to Edit to add step-by-step instructions.
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1">
                  <textarea
                    id="drawer-guide-md"
                    rows={7}
                    maxLength={LIMITS.TASK_GUIDE_MAX}
                    value={guideMd}
                    onChange={(e) => {
                      setIsDirty(true);
                      setGuideMd(e.target.value);
                    }}
                    placeholder={`# Step-by-step Instructions\n\n1. Open the console and ...\n2. Run:\n\`\`\`bash\nnpm run deploy\n\`\`\``}
                    className="w-full px-3 py-2 text-xs font-mono leading-relaxed bg-slate-50 dark:bg-neutral-950 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                  />
                  <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-neutral-500">
                    <span>Click Save Changes below to persist</span>
                    <span className="font-mono tabular-nums">
                      {guideMd.length}/{LIMITS.TASK_GUIDE_MAX}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Tags Editor */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="drawer-tags" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-neutral-400">
                  <Tag className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500" />
                  Tags ({tags.length}/{MAX_TASK_TAGS})
                </label>
                <span className="text-[11px] text-slate-400 dark:text-neutral-500">Press Enter to add</span>
              </div>
              {tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700 rounded"
                    >
                      {tag}
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(tag)}
                        aria-label={`Remove tag ${tag}`}
                        className="text-slate-400 hover:text-slate-800 dark:text-neutral-500 dark:hover:text-neutral-200 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {tags.length < MAX_TASK_TAGS && (
                <input
                  id="drawer-tags"
                  type="text"
                  maxLength={MAX_TAG_LENGTH}
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      handleAddTagsFromInput(newTagInput);
                    }
                  }}
                  placeholder="Add tag (e.g. backend, api, q2)..."
                  className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 dark:bg-neutral-800 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:bg-white dark:focus:bg-neutral-800 focus:border-blue-500"
                />
              )}
            </div>

            {/* Blocker Flag */}
            <div className="space-y-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={blocked}
                  onChange={(e) => setBlocked(e.target.checked)}
                  className="rounded border-slate-300 dark:border-neutral-600 text-red-600 focus:ring-red-500"
                />
                Flag task as blocked
              </label>
              {blocked && (
                <input
                  type="text"
                  maxLength={LIMITS.TASK_BLOCKER_MAX}
                  value={blockerReason}
                  onChange={(e) => setBlockerReason(e.target.value)}
                  placeholder="Describe what is blocking execution..."
                  className="w-full px-3 py-2 text-xs bg-red-50/40 border border-red-200 dark:bg-red-500/10 dark:border-red-500/30 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-red-400"
                />
              )}
            </div>

            {/* Subtasks Checklist */}
            <div className="pt-2 border-t border-slate-200 dark:border-neutral-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-neutral-300">
                  Subtasks ({subtasks.filter((s) => s.done).length}/{subtasks.length})
                </span>
                <span className="text-[11px] text-slate-400 dark:text-neutral-500">Max {LIMITS.SUBTASK_MAX_ITEMS}</span>
              </div>

              {subtasks.length > 0 && (
                <ul className="space-y-1.5">
                  {subtasks.map((sub) => (
                    <li
                      key={sub.id}
                      className="flex items-center justify-between gap-2 text-sm py-1"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleSubtask(sub.id)}
                        className="flex items-center gap-2 text-left flex-1 min-w-0 cursor-pointer"
                      >
                        {sub.done ? (
                          <CheckSquare className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 dark:text-neutral-500 shrink-0" />
                        )}
                        <span
                          className={`truncate ${
                            sub.done ? 'line-through text-slate-400 dark:text-neutral-500' : 'text-slate-800 dark:text-neutral-200'
                          }`}
                        >
                          {sub.title}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveSubtask(sub.id)}
                        aria-label="Remove subtask"
                        className="p-1 text-slate-400 hover:text-red-600 dark:text-neutral-500 dark:hover:text-red-400 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {subtasks.length < LIMITS.SUBTASK_MAX_ITEMS && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newSubtaskTitle}
                    onChange={(e) => setNewSubtaskTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddSubtask();
                      }
                    }}
                    placeholder="Add checklist item..."
                    className="flex-1 px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 dark:bg-neutral-800 dark:border-neutral-700 text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 rounded-md focus:outline-none focus:bg-white dark:focus:bg-neutral-800 focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddSubtask}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>
              )}
            </div>

            {/* Save & Delete Footer */}
            <div className="pt-3 border-t border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-3">
              {confirmDelete ? (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-red-600 dark:text-red-400 font-medium">Delete task?</span>
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    className="px-2.5 py-1 text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1 text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-red-600 dark:text-neutral-400 dark:hover:text-red-400 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Task
                </button>
              )}

              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md transition-colors cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>

          {/* Updates & Agent Deliverables Timeline */}
          <section className="pt-6 border-t border-slate-200 dark:border-neutral-800 space-y-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-neutral-100">
                Updates & Agent Deliverables
              </h3>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Chronological feed of human notes and external agent callbacks
              </p>
            </div>

            <form onSubmit={handlePostUpdate} className="space-y-2.5 bg-slate-50 border border-slate-200 dark:bg-neutral-800/50 dark:border-neutral-800 rounded-md p-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <Dropdown
                  value={commentKind}
                  onChange={(v) => setCommentKind(v as UpdateKind)}
                  ariaLabel="Update type"
                  options={[
                    { value: 'comment', label: 'Comment' },
                    { value: 'progress', label: 'Progress Note' },
                    { value: 'deliverable', label: 'Deliverable' },
                    { value: 'blocker', label: 'Blocker' },
                  ]}
                />
                <input
                  type="url"
                  value={artifactUrl}
                  onChange={(e) => setArtifactUrl(e.target.value)}
                  placeholder="Optional artifact URL (https://...)"
                  className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <textarea
                rows={2}
                maxLength={LIMITS.UPDATE_MESSAGE_MAX}
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Post an instruction, review note, or deliverable link..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={postingUpdate || !commentText.trim()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-white disabled:opacity-50 rounded-md cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  {postingUpdate ? 'Posting...' : 'Post Update'}
                </button>
              </div>
            </form>

            {loadingUpdates ? (
              <div className="space-y-2">
                <div className="h-14 bg-slate-100 dark:bg-neutral-800 rounded animate-pulse" />
                <div className="h-14 bg-slate-100 dark:bg-neutral-800 rounded animate-pulse" />
              </div>
            ) : updates.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-neutral-400 py-2">
                No updates posted yet. External agents posting to{' '}
                <span className="font-mono">/api/v1/tasks/{task.taskKey}/updates</span> appear here.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-neutral-800/80 border-t border-slate-200 dark:border-neutral-800">
                {updates.map((upd) => (
                  <li key={upd.id} className="py-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-neutral-400">
                      <div>
                        <span className="font-medium text-slate-900 dark:text-neutral-100">{upd.authorName}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="capitalize">
                          {upd.authorType === 'agent' ? 'AI Agent' : 'Human'}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span className="capitalize">{upd.kind.replace('_', ' ')}</span>
                      </div>
                      <span className="font-mono tabular-nums text-[11px]">
                        {formatTimestamp(upd.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-neutral-300 leading-relaxed whitespace-pre-wrap">
                      {upd.message}
                    </p>
                    {upd.artifactUrl && sanitizeOptionalUrl(upd.artifactUrl) && (
                      <a
                        href={sanitizeOptionalUrl(upd.artifactUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-mono text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 break-all"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        {upd.artifactUrl}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
