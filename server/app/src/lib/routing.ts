export type ActiveView = 'overview' | 'for_me' | 'projects' | 'board' | 'list' | 'agents';
export type AgentsTab = 'roster' | 'integration' | 'logs';

export interface ParsedRoute {
  view: ActiveView;
  projectRef: string | null;
  agentsTab: AgentsTab;
  taskRef: string | null;
}

export interface RouteTarget {
  view: ActiveView;
  projectKey?: string | null;
  agentsTab?: AgentsTab;
  taskKey?: string | null;
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parseRoute(pathname: string, search: string): ParsedRoute {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const segments = cleanPath === '/' ? [] : cleanPath.split('/').filter(Boolean).map(safeDecode);
  const params = new URLSearchParams(search);
  const queryTask = params.get('task')?.trim() || null;

  let view: ActiveView = 'overview';
  let projectRef: string | null = null;
  let agentsTab: AgentsTab = 'roster';
  let pathTask: string | null = null;

  if (segments.length === 0 || segments[0] === 'overview') {
    view = 'overview';
  } else if (segments[0] === 'for-me') {
    view = 'for_me';
  } else if (segments[0] === 'board') {
    view = 'board';
  } else if (segments[0] === 'tasks') {
    view = 'list';
    if (segments[1]) pathTask = segments[1];
  } else if (segments[0] === 'agents') {
    view = 'agents';
    if (segments[1] === 'integration' || segments[1] === 'logs' || segments[1] === 'roster') {
      agentsTab = segments[1];
    }
  } else if (segments[0] === 'projects') {
    if (segments[1]) {
      projectRef = segments[1];
      if (segments[2] === 'tasks') {
        view = 'list';
        if (segments[3]) pathTask = segments[3];
      } else if (segments[2] === 'for-me') {
        view = 'for_me';
      } else {
        view = 'board';
      }
    } else {
      view = 'projects';
      projectRef = 'all';
    }
  }

  return {
    view,
    projectRef,
    agentsTab,
    taskRef: queryTask || pathTask,
  };
}

export function buildRouteUrl(target: RouteTarget): string {
  let pathname = '/overview';
  const key = target.projectKey ? encodeURIComponent(target.projectKey) : null;

  if (target.view === 'agents') {
    const tab = target.agentsTab || 'roster';
    pathname = `/agents/${tab}`;
  } else if (target.view === 'projects') {
    pathname = '/projects';
  } else if (key) {
    if (target.view === 'board') {
      pathname = `/projects/${key}/board`;
    } else if (target.view === 'list') {
      pathname = `/projects/${key}/tasks`;
    } else if (target.view === 'for_me') {
      pathname = `/projects/${key}/for-me`;
    } else {
      pathname = `/projects/${key}`;
    }
  } else if (target.view === 'for_me') {
    pathname = '/for-me';
  } else if (target.view === 'board') {
    pathname = '/board';
  } else if (target.view === 'list') {
    pathname = '/tasks';
  }

  if (target.taskKey) {
    return `${pathname}?task=${encodeURIComponent(target.taskKey)}`;
  }
  return pathname;
}

export function syncBrowserUrl(url: string, replace = false): void {
  if (typeof window === 'undefined') return;
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === url) return;
  if (replace) {
    window.history.replaceState(null, '', url);
  } else {
    window.history.pushState(null, '', url);
  }
}
