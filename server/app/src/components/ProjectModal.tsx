import { useState, type FormEvent } from 'react';
import { Trash2, X } from 'lucide-react';
import { Dropdown } from './Dropdown';
import { LIMITS, PROJECT_STATUSES, type Project, type ProjectStatus, type Workspace } from '../types/workspace';

interface ProjectModalProps {
  project?: Project | null;
  workspaces?: Workspace[];
  defaultWorkspaceId?: string;
  onClose: () => void;
  onSubmit: (data: {
    name: string;
    key: string;
    description: string;
    status: ProjectStatus;
    workspaceId?: string;
  }) => Promise<void>;
  onDelete?: (projectId: string) => Promise<void>;
}

export function ProjectModal({
  project,
  workspaces = [],
  defaultWorkspaceId,
  onClose,
  onSubmit,
  onDelete,
}: ProjectModalProps) {
  const isEditing = Boolean(project);
  const [name, setName] = useState(project?.name || '');
  const [key, setKey] = useState(project?.key || '');
  const [description, setDescription] = useState(project?.description || '');
  const [status, setStatus] = useState<ProjectStatus>(project?.status || 'active');
  const [workspaceId, setWorkspaceId] = useState<string>(
    project?.workspaceId || defaultWorkspaceId || workspaces.find((w) => w.isDefault)?.id || workspaces[0]?.id || ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const handleNameChange = (val: string) => {
    setName(val);
    if (!isEditing && !key) {
      const derived = val
        .replace(/[^a-zA-Z0-9]/g, '')
        .toUpperCase()
        .slice(0, 4);
      if (derived.length >= 2) {
        setKey(derived);
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await onSubmit({ name, key, description, status, workspaceId: workspaceId || undefined });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save project.');
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!project || !onDelete) return;
    setError('');
    setDeleting(true);
    try {
      await onDelete(project.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete project.');
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-modal-title"
    >
      <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
          <h2 id="project-modal-title" className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
            {isEditing ? 'Edit Project' : 'Create Project'}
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
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="project-name" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                Project Name
              </label>
              <input
                id="project-name"
                type="text"
                required
                maxLength={LIMITS.PROJECT_NAME_MAX}
                value={name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Data Ingestion Pipeline"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label htmlFor="project-key" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                Task Key Prefix
              </label>
              <input
                id="project-key"
                type="text"
                required
                disabled={isEditing}
                maxLength={LIMITS.PROJECT_KEY_MAX}
                value={key}
                onChange={(e) => setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="CORE"
                className="w-full px-3 py-2 text-sm font-mono uppercase bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 disabled:bg-slate-100 disabled:text-slate-500 dark:disabled:bg-neutral-800/50 dark:disabled:text-neutral-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="project-desc" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
              Description
            </label>
            <textarea
              id="project-desc"
              rows={3}
              maxLength={LIMITS.PROJECT_DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Goals, repositories, and conventions shared with your AI agents..."
              className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          {workspaces.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                Workspace
              </label>
              <Dropdown
                value={workspaceId}
                size="sm"
                className="w-full"
                ariaLabel="Workspace"
                onChange={(v) => setWorkspaceId(v)}
                options={workspaces.map((ws) => ({
                  value: ws.id,
                  label: ws.name,
                  dotColor: ws.color,
                }))}
              />
            </div>
          )}

          {isEditing && (
            <div>
              <label htmlFor="project-status" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                Project Status
              </label>
              <Dropdown
                value={status}
                size="sm"
                className="w-full"
                ariaLabel="Project Status"
                disabled={project?.status === 'archived'}
                onChange={(v) => setStatus(v as ProjectStatus)}
                options={PROJECT_STATUSES.map((s) => ({
                  value: s.id,
                  label: s.id === 'archived' ? 'Archived (read-only)' : s.label,
                }))}
              />
            </div>
          )}

          {error && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-400 dark:bg-red-500/15 dark:border-red-500/30 rounded-md">
              {error}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <div>
              {isEditing && project && onDelete && (
                confirmDelete ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-red-600 dark:text-red-400 font-medium">Delete project & tasks?</span>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDelete()}
                      className="px-2.5 py-1.5 font-medium text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded cursor-pointer"
                    >
                      {deleting ? 'Deleting...' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setConfirmDelete(false)}
                      className="px-2 py-1.5 text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 cursor-pointer"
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
                    Delete Project
                  </button>
                )
              )}
            </div>

            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-300 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || deleting || project?.status === 'archived'}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md cursor-pointer"
              >
                {submitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Project'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
