import { useState, type FormEvent } from 'react';
import { Trash2, X } from 'lucide-react';
import type { Workspace } from '../types/workspace';

const WORKSPACE_COLORS = [
  '#2563EB', // blue
  '#10B981', // emerald
  '#F59E0B', // amber
  '#EF4444', // red
  '#8B5CF6', // violet
  '#EC4899', // pink
  '#06B6D4', // cyan
  '#737373', // neutral
];

interface WorkspaceModalProps {
  workspace?: Workspace | null;
  canDelete?: boolean;
  onClose: () => void;
  onSubmit: (data: { name: string; description: string; color: string }) => Promise<void>;
  onDelete?: (workspaceId: string) => Promise<void>;
}

export function WorkspaceModal({
  workspace,
  canDelete = false,
  onClose,
  onSubmit,
  onDelete,
}: WorkspaceModalProps) {
  const isEditing = Boolean(workspace);
  const [name, setName] = useState(workspace?.name || '');
  const [description, setDescription] = useState(workspace?.description || '');
  const [color, setColor] = useState(workspace?.color || WORKSPACE_COLORS[0]);
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await onSubmit({ name: name.trim(), description: description.trim(), color });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save workspace.');
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!workspace || !onDelete) return;
    setError('');
    setDeleting(true);
    try {
      await onDelete(workspace.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete workspace.');
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-modal-title"
    >
      <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg max-w-md w-full max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
          <h2
            id="workspace-modal-title"
            className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100"
          >
            {isEditing ? 'Edit Workspace' : 'Create Workspace'}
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
          <div>
            <label
              htmlFor="ws-name"
              className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5"
            >
              Workspace Name
            </label>
            <input
              id="ws-name"
              type="text"
              required
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Personal, Client Work, Labs"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label
              htmlFor="ws-desc"
              className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5"
            >
              Description
            </label>
            <textarea
              id="ws-desc"
              rows={2}
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional notes on what projects live in this workspace..."
              className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-2">
              Accent Color
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              {WORKSPACE_COLORS.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setColor(hex)}
                  aria-label={`Color ${hex}`}
                  className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                    color === hex
                      ? 'ring-2 ring-offset-2 ring-blue-500 dark:ring-offset-neutral-900 scale-110'
                      : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          </div>

          {error && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-400 dark:bg-red-500/15 dark:border-red-500/30 rounded-md">
              {error}
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <div>
              {isEditing && workspace && canDelete && onDelete && (
                confirmDelete ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-red-600 dark:text-red-400 font-medium">
                      Projects will move to default.
                    </span>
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
                      onClick={() => setConfirmDelete(false)}
                      className="px-2 py-1.5 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-100 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                )
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !name.trim()}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md transition-colors cursor-pointer"
              >
                {submitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Workspace'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
