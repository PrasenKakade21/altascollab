import { useState, type FormEvent } from 'react';
import { ChevronDown, ChevronRight, FileText, Tag, X } from 'lucide-react';
import { Dropdown } from './Dropdown';
import {
  LIMITS,
  TASK_PRIORITIES,
  TASK_STATUS_COLUMNS,
  type ActorType,
  type Agent,
  type Project,
  type TaskPriority,
  type TaskStatus,
} from '../types/workspace';

const MAX_TASK_TAGS = 10;
const MAX_TAG_LENGTH = 24;

interface NewTaskModalProps {
  projects: Project[];
  agents: Agent[];
  ownerId: string;
  ownerName: string;
  defaultProjectId: string;
  defaultStatus: TaskStatus;
  onClose: () => void;
  onCreate: (data: {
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
  }) => Promise<void>;
}

export function NewTaskModal({
  projects,
  agents,
  ownerId,
  ownerName,
  defaultProjectId,
  defaultStatus,
  onClose,
  onCreate,
}: NewTaskModalProps) {
  const activeProjects = projects.filter((p) => p.status !== 'archived');
  const initialProjectId =
    activeProjects.find((p) => p.id === defaultProjectId)?.id || activeProjects[0]?.id || '';

  const [projectId, setProjectId] = useState(initialProjectId);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [guideMd, setGuideMd] = useState('');
  const [showGuideInput, setShowGuideInput] = useState(false);
  const [status, setStatus] = useState<TaskStatus>(defaultStatus);
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [assigneeValue, setAssigneeValue] = useState(`human:${ownerId}`);
  const [dueDate, setDueDate] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [dispatchWebhook, setDispatchWebhook] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const addTagsFromText = (raw: string) => {
    const pieces = raw
      .split(',')
      .map((s) => s.trim().slice(0, MAX_TAG_LENGTH))
      .filter(Boolean);
    if (pieces.length === 0) return;
    setTags((prev) => {
      const next = [...prev];
      for (const piece of pieces) {
        if (next.length >= MAX_TASK_TAGS) break;
        if (!next.includes(piece)) next.push(piece);
      }
      return next;
    });
    setTagInput('');
  };

  const removeTag = (tagToRemove: string) => {
    setTags((prev) => prev.filter((t) => t !== tagToRemove));
  };

  const selectedAgent = assigneeValue.startsWith('agent:')
    ? agents.find((a) => a.id === assigneeValue.slice(6))
    : undefined;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!projectId) {
      setError('Create an active project before adding tasks.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const isAgent = assigneeValue.startsWith('agent:') && Boolean(selectedAgent);
      const pendingTags = tagInput
        .split(',')
        .map((s) => s.trim().slice(0, MAX_TAG_LENGTH))
        .filter(Boolean);
      const finalTags = Array.from(new Set([...tags, ...pendingTags])).slice(0, MAX_TASK_TAGS);
      await onCreate({
        projectId,
        title,
        description,
        ...(guideMd.trim() ? { guideMd } : {}),
        status,
        priority,
        assigneeType: isAgent ? 'agent' : 'human',
        assigneeId: isAgent ? selectedAgent!.id : ownerId,
        assigneeName: isAgent ? selectedAgent!.name : ownerName,
        dueDate,
        tags: finalTags,
        dispatchWebhook: Boolean(isAgent && selectedAgent?.webhookUrl && dispatchWebhook),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create task.');
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-task-title"
    >
      <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg max-w-xl w-full max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
          <h2 id="new-task-title" className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
            New Task
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="task-project" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                Project
              </label>
              <Dropdown
                value={projectId}
                size="sm"
                className="w-full"
                ariaLabel="Project"
                onChange={setProjectId}
                options={activeProjects.map((p) => ({
                  value: p.id,
                  label: p.name,
                  meta: p.key,
                }))}
              />
            </div>

            <div>
              <label htmlFor="task-assignee" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                Assignee
              </label>
              <Dropdown
                value={assigneeValue}
                size="sm"
                className="w-full"
                ariaLabel="Assignee"
                onChange={setAssigneeValue}
                options={[
                  { value: `human:${ownerId}`, label: ownerName, meta: 'Human' },
                  ...agents.map((a) => ({
                    value: `agent:${a.id}`,
                    label: a.name,
                    meta: a.role,
                  })),
                ]}
              />
            </div>
          </div>

          <div>
            <label htmlFor="task-title" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
              Title
            </label>
            <input
              id="task-title"
              type="text"
              required
              maxLength={LIMITS.TASK_TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Clear outcome or specification headline"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label htmlFor="task-desc" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
              Specification & Acceptance Criteria
            </label>
            <textarea
              id="task-desc"
              rows={3}
              maxLength={LIMITS.TASK_DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Context, inputs, expected deliverable format, or repo paths..."
              className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="border border-slate-200 dark:border-neutral-800 rounded-md overflow-hidden">
            <button
              type="button"
              onClick={() => setShowGuideInput((prev) => !prev)}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 dark:text-neutral-300 bg-slate-50/70 hover:bg-slate-100/80 dark:bg-neutral-800/60 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500" />
                Instructions / .md Guide (optional)
              </span>
              {showGuideInput ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500" />
              )}
            </button>
            {showGuideInput && (
              <div className="p-3 bg-white dark:bg-neutral-900 border-t border-slate-200 dark:border-neutral-800 space-y-1.5">
                <textarea
                  id="task-guide-md"
                  rows={5}
                  maxLength={LIMITS.TASK_GUIDE_MAX}
                  value={guideMd}
                  onChange={(e) => setGuideMd(e.target.value)}
                  placeholder={`# Step-by-step guide\n\n- [ ] Check dashboard\n- [ ] Run \`npm run deploy\``}
                  className="w-full px-3 py-2 text-xs font-mono leading-relaxed bg-slate-50 dark:bg-neutral-950 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                />
                <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-neutral-500">
                  <span>Rendered as formatted Markdown in the For Me & task views</span>
                  <span className="font-mono tabular-nums">
                    {guideMd.length}/{LIMITS.TASK_GUIDE_MAX}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="task-status" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                Stage
              </label>
              <Dropdown
                value={status}
                size="sm"
                className="w-full"
                ariaLabel="Stage"
                onChange={(v) => setStatus(v as TaskStatus)}
                options={TASK_STATUS_COLUMNS.map((c) => ({
                  value: c.id,
                  label: c.label,
                }))}
              />
            </div>

            <div>
              <label htmlFor="task-priority" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                Priority
              </label>
              <Dropdown
                value={priority}
                size="sm"
                className="w-full"
                ariaLabel="Priority"
                onChange={(v) => setPriority(v as TaskPriority)}
                options={TASK_PRIORITIES.map((p) => ({
                  value: p.id,
                  label: p.label,
                }))}
              />
            </div>

            <div>
              <label htmlFor="task-due" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                Due Date
              </label>
              <input
                id="task-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="task-tags" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-neutral-300">
                <Tag className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500" />
                Tags ({tags.length}/{MAX_TASK_TAGS})
              </label>
              <span className="text-[11px] text-slate-400 dark:text-neutral-500">Comma-separated or press Enter</span>
            </div>
            {tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mb-2">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700 rounded"
                  >
                    {tag}
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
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
                id="task-tags"
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addTagsFromText(tagInput);
                  }
                }}
                onBlur={() => {
                  if (tagInput.trim()) addTagsFromText(tagInput);
                }}
                placeholder="e.g. api, frontend, sprint-4"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
              />
            )}
          </div>

          {selectedAgent && selectedAgent.webhookUrl && (
            <label className="flex items-start gap-2.5 p-3 bg-slate-50 border border-slate-200 dark:bg-neutral-800/70 dark:border-neutral-700 rounded-md text-xs text-slate-700 dark:text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={dispatchWebhook}
                onChange={(e) => setDispatchWebhook(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 dark:border-neutral-600 text-blue-600 focus:ring-blue-500"
              />
              <span>
                Dispatch signed <span className="font-mono">task.assigned</span> webhook to{' '}
                <span className="font-medium">{selectedAgent.name}</span> immediately on create
              </span>
            </label>
          )}

          {error && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-400 dark:bg-red-500/15 dark:border-red-500/30 rounded-md">
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-300 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || activeProjects.length === 0}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md cursor-pointer"
            >
              {submitting ? 'Creating...' : 'Create Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
