import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Layers, Lock, Moon, Sun, Webhook } from 'lucide-react';
import { loginWorkspaceOwner, setupWorkspaceOwner } from '../services/workspaceService';

interface SignInViewProps {
  initialized: boolean;
  onAuthenticated: () => Promise<void>;
  theme?: 'light' | 'charcoal';
  onToggleTheme?: () => void;
}

export function SignInView({
  initialized,
  onAuthenticated,
  theme = 'light',
  onToggleTheme,
}: SignInViewProps) {
  const [displayName, setDisplayName] = useState('Prasen');
  const [email, setEmail] = useState('prasenkakade@gmail.com');
  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!initialized) {
      if (passcode.length < 8) {
        setError('Passcode must be at least 8 characters.');
        return;
      }
      if (passcode !== confirmPasscode) {
        setError('Passcodes do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (initialized) {
        await loginWorkspaceOwner(passcode);
      } else {
        await setupWorkspaceOwner({ displayName, email, passcode });
      }
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to authenticate.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-neutral-950 flex flex-col">
      <header className="h-16 bg-white dark:bg-neutral-900 border-b border-slate-200 dark:border-neutral-800 px-6 lg:px-10 flex items-center justify-between gap-8">
        <span className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-neutral-100 whitespace-nowrap shrink-0">
          <svg
            width="24"
            height="24"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="32" height="32" rx="7" fill="#171717" />
            <rect x="6" y="6" width="8.5" height="8.5" rx="2" fill="#F5F5F5" />
            <rect x="17.5" y="6" width="8.5" height="8.5" rx="2" fill="#2563EB" />
            <rect x="6" y="17.5" width="8.5" height="8.5" rx="2" fill="#525252" />
            <rect x="17.5" y="17.5" width="8.5" height="8.5" rx="2" fill="#F5F5F5" />
            <path d="M14.5 10.25H17.5M21.75 14.5V17.5M14.5 21.75H17.5" stroke="#60A5FA" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          AltasCollab
        </span>
        <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600 dark:text-neutral-400">
          <span className="whitespace-nowrap shrink-0">Projects & Kanban</span>
          <span className="whitespace-nowrap shrink-0">24/7 Agent REST API</span>
          <span className="whitespace-nowrap shrink-0">Cloudflare Workers + D1</span>
        </nav>
        <div className="flex items-center gap-3">
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'charcoal' ? 'Switch to Light theme' : 'Switch to Charcoal theme'}
              aria-label={theme === 'charcoal' ? 'Switch to Light theme' : 'Switch to Charcoal theme'}
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 dark:text-neutral-400 dark:hover:text-neutral-100 dark:hover:bg-neutral-800 dark:border-neutral-700 rounded-md transition-colors cursor-pointer"
            >
              {theme === 'charcoal' ? (
                <Sun className="w-3.5 h-3.5" />
              ) : (
                <Moon className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-neutral-400">
            <Lock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            Private Workspace
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 lg:px-10 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-6 min-w-0 space-y-6">
          <p className="text-sm font-medium text-blue-600 dark:text-blue-400">
            Personal Human & AI Agent Command Center
          </p>
          <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-neutral-100 leading-tight">
            Coordinate projects with your AI agents 24/7
          </h1>
          <p className="text-base text-slate-600 dark:text-neutral-400 leading-relaxed max-w-xl">
            Manage tasks across Kanban boards, scannable lists, and progress dashboards while your
            AI workers pull assignments via REST API and push live updates directly to Cloudflare D1
            even when your browser is closed.
          </p>

          <form
            onSubmit={handleSubmit}
            className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg p-5 space-y-4 max-w-md"
          >
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
                {initialized ? 'Sign in to AltasCollab' : 'Initialize Your Private Workspace'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
                {initialized
                  ? 'Enter your workspace passcode to unlock your dashboard.'
                  : 'Set a personal passcode (8+ chars) to lock this deployment to you.'}
              </p>
            </div>

            {!initialized && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="owner-name" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1">
                    Your Name
                  </label>
                  <input
                    id="owner-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label htmlFor="owner-email" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1">
                    Email Label
                  </label>
                  <input
                    id="owner-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="workspace-passcode" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1">
                Workspace Passcode
              </label>
              <input
                id="workspace-passcode"
                type="password"
                required
                minLength={8}
                autoComplete={initialized ? 'current-password' : 'new-password'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder={initialized ? 'Enter your passcode' : 'At least 8 characters'}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            {!initialized && (
              <div>
                <label htmlFor="confirm-passcode" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1">
                  Confirm Passcode
                </label>
                <input
                  id="confirm-passcode"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="Re-enter passcode"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                />
              </div>
            )}

            {error && (
              <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 dark:text-red-400 dark:bg-red-500/15 dark:border-red-500/30 rounded-md">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md transition-colors cursor-pointer"
            >
              <span>
                {submitting
                  ? initialized
                    ? 'Signing in...'
                    : 'Initializing...'
                  : initialized
                    ? 'Unlock Workspace'
                    : 'Create Private Workspace'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="pt-4 border-t border-slate-200 dark:border-neutral-800 grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div className="space-y-1.5">
              <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Board, List & Overview</h2>
              <p className="text-xs text-slate-600 dark:text-neutral-400 leading-relaxed">
                Track tasks by stage, assignee, blocker state, and completion percentage.
              </p>
            </div>
            <div className="space-y-1.5">
              <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Scoped Agent API Keys</h2>
              <p className="text-xs text-slate-600 dark:text-neutral-400 leading-relaxed">
                Issue per-agent bearer tokens for fetching queues and posting progress 24/7.
              </p>
            </div>
            <div className="space-y-1.5">
              <Webhook className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">Signed Webhooks</h2>
              <p className="text-xs text-slate-600 dark:text-neutral-400 leading-relaxed">
                Dispatch HMAC-SHA256 payloads when tasks change and audit every delivery in D1.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 min-w-0">
          <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-neutral-800/60 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-neutral-300">Agent Webhook Protocol</span>
              <span className="text-xs font-mono text-slate-500 dark:text-neutral-400 truncate">POST /api/v1/webhooks/inbound</span>
            </div>
            <div className="p-5 space-y-5">
              <pre className="text-xs font-mono text-slate-800 dark:text-neutral-200 bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-md p-4 overflow-x-auto max-w-full leading-relaxed">
{`curl -X POST https://relaygrid.<subdomain>.workers.dev/api/v1/webhooks/inbound \\
  -H "Authorization: Bearer rg_live_9f2a..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "event": "task.progress",
    "taskKey": "CORE-1",
    "status": "in_review",
    "progress": 90,
    "message": "Contract suite passed (18/18).",
    "artifactUrl": "https://github.com/org/repo/pull/42"
  }'`}
              </pre>

              <div className="border-t border-slate-200 dark:border-neutral-800 pt-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-500 dark:text-neutral-400">CORE-1</span>
                  <span className="text-slate-600 dark:text-neutral-400">In Review · 90% · Codex Worker</span>
                </div>
                <div className="w-full h-1.5 bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-600 dark:bg-blue-500 rounded-full" style={{ width: '90%' }} />
                </div>
                <p className="text-xs text-slate-500 dark:text-neutral-400">
                  Inbound agent updates persist directly to Cloudflare D1 and appear automatically
                  in your Kanban board, task timeline, and audit log.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
