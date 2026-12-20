import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  detail: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', detail: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = 'Something went wrong while synchronizing workspace data.';
    let detail = error.message || '';

    try {
      const parsed = JSON.parse(error.message) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed.error) {
        if (parsed.error.includes('Quota exceeded')) {
          message = 'Daily Firestore free-tier quota reached. Quota resets at midnight Pacific.';
        } else if (parsed.error.toLowerCase().includes('permission')) {
          message = `Permission check blocked ${parsed.operationType || 'operation'} on ${parsed.path || 'workspace'}.`;
        } else {
          message = parsed.error;
        }
        detail = `${parsed.operationType || 'operation'} · ${parsed.path || 'unknown path'}`;
      }
    } catch {
      // Non-JSON error message
    }

    return { hasError: true, message, detail };
  }

  handleReload = () => {
    this.setState({ hasError: false, message: '', detail: '' });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-neutral-950 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg p-8">
            <div className="flex items-center gap-3 text-red-600 dark:text-red-400 mb-3">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-lg font-semibold text-slate-900 dark:text-neutral-100">Workspace Interrupted</h1>
            </div>
            <p className="text-sm text-slate-600 dark:text-neutral-400 leading-relaxed mb-4">{this.state.message}</p>
            {this.state.detail && (
              <p className="text-xs font-mono text-slate-500 dark:text-neutral-300 bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded p-3 mb-6 break-words">
                {this.state.detail}
              </p>
            )}
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
