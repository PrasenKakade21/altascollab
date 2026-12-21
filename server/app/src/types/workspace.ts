export interface WorkspaceUser {
  uid: string;
  displayName: string;
  email: string;
}

export type ProjectStatus =
  | 'active'
  | 'published'
  | 'paused'
  | 'stopped'
  | 'bored'
  | 'burned_out'
  | 'archived';

export interface ProjectStatusMeta {
  id: ProjectStatus;
  label: string;
  badgeClass: string;
}

export const PROJECT_STATUSES: { id: ProjectStatus; label: string }[] = [
  { id: 'active', label: 'Active' },
  { id: 'published', label: 'Published' },
  { id: 'paused', label: 'Paused' },
  { id: 'stopped', label: 'Stopped' },
  { id: 'bored', label: 'Bored' },
  { id: 'burned_out', label: 'Burned Out' },
  { id: 'archived', label: 'Archived' },
];

const PROJECT_STATUS_META: Record<ProjectStatus, ProjectStatusMeta> = {
  active: {
    id: 'active',
    label: 'Active',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-500/30',
  },
  published: {
    id: 'published',
    label: 'Published',
    badgeClass:
      'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-400 dark:border-blue-500/30',
  },
  paused: {
    id: 'paused',
    label: 'Paused',
    badgeClass:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-400 dark:border-amber-500/30',
  },
  stopped: {
    id: 'stopped',
    label: 'Stopped',
    badgeClass:
      'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-400 dark:border-red-500/30',
  },
  bored: {
    id: 'bored',
    label: 'Bored',
    badgeClass:
      'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-400 dark:border-violet-500/30',
  },
  burned_out: {
    id: 'burned_out',
    label: 'Burned Out',
    badgeClass:
      'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-400 dark:border-orange-500/30',
  },
  archived: {
    id: 'archived',
    label: 'Archived',
    badgeClass:
      'bg-slate-100 text-slate-600 border-slate-200 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700',
  },
};

export function getProjectStatusMeta(status: ProjectStatus): ProjectStatusMeta {
  return PROJECT_STATUS_META[status] ?? PROJECT_STATUS_META.active;
}
export type AgentStatus = 'active' | 'paused';
export type TaskStatus = 'backlog' | 'in_progress' | 'in_review' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type ActorType = 'human' | 'agent';
export type UpdateKind = 'comment' | 'progress' | 'status_change' | 'deliverable' | 'blocker';
export type WebhookDirection = 'outbound' | 'inbound';

export interface SubtaskItem {
  id: string;
  title: string;
  done: boolean;
}

export interface Workspace {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  description: string;
  color: string;
  isDefault: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Project {
  id: string;
  ownerId: string;
  workspaceId: string;
  name: string;
  key: string;
  description: string;
  status: ProjectStatus;
  taskSeq: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Agent {
  id: string;
  ownerId: string;
  workspaceId: string;
  allowedWorkspaceIds: string[];
  name: string;
  role: string;
  description: string;
  webhookUrl: string;
  webhookSecret: string;
  apiKey?: string;
  apiKeyPrefix: string;
  apiKeyHash: string;
  status: AgentStatus;
  lastSeenAt: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Task {
  id: string;
  ownerId: string;
  projectId: string;
  taskKey: string;
  title: string;
  description: string;
  guideMd?: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeType: ActorType;
  assigneeId: string;
  assigneeName: string;
  progress: number;
  blocked: boolean;
  blockerReason: string;
  dueDate: string;
  subtasks: SubtaskItem[];
  tags?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActivityItem {
  id: string;
  taskId: string;
  taskKey: string;
  taskTitle: string;
  authorType: ActorType;
  authorName: string;
  kind: UpdateKind;
  message: string;
  artifactUrl: string;
  createdAt: string;
}

export interface TaskUpdate {
  id: string;
  ownerId: string;
  taskId: string;
  authorType: ActorType;
  authorId: string;
  authorName: string;
  kind: UpdateKind;
  message: string;
  artifactUrl: string;
  createdAt?: unknown;
}

export interface WebhookLog {
  id: string;
  ownerId: string;
  agentId: string;
  agentName: string;
  direction: WebhookDirection;
  event: string;
  endpoint: string;
  httpStatus: number;
  durationMs: number;
  payloadPreview: string;
  success: boolean;
  createdAt?: unknown;
}

export interface AgentRelayMutation {
  mutationId: string;
  receivedAt: string;
  agentId: string;
  agentName: string;
  endpoint: string;
  event: string;
  httpStatus: number;
  durationMs: number;
  payloadPreview: string;
  action:
    | {
        type: 'create_task';
        projectId: string;
        title: string;
        description: string;
        priority: TaskPriority;
        status: TaskStatus;
        dueDate: string;
      }
    | {
        type: 'update_task';
        taskId: string;
        status?: TaskStatus;
        progress?: number;
        blocked?: boolean;
        blockerReason?: string;
        note?: string;
        kind?: UpdateKind;
        artifactUrl?: string;
      }
    | {
        type: 'add_update';
        taskId: string;
        kind: UpdateKind;
        message: string;
        artifactUrl: string;
      };
}

// Blueprint-synchronized validation bounds (verbatim match with firebase-blueprint.json & firestore.rules)
export const LIMITS = {
  ID_MAX: 128,
  PROJECT_NAME_MAX: 100,
  PROJECT_KEY_MIN: 2,
  PROJECT_KEY_MAX: 10,
  PROJECT_DESC_MAX: 1000,
  AGENT_NAME_MAX: 80,
  AGENT_ROLE_MAX: 80,
  AGENT_DESC_MAX: 500,
  URL_MAX: 500,
  SECRET_MIN: 16,
  SECRET_MAX: 128,
  TASK_TITLE_MAX: 160,
  TASK_DESC_MAX: 4000,
  TASK_GUIDE_MAX: 20000,
  TASK_BLOCKER_MAX: 400,
  TASK_DUE_MAX: 20,
  SUBTASK_MAX_ITEMS: 20,
  SUBTASK_TITLE_MAX: 160,
  TASK_TAGS_MAX: 10,
  TASK_TAG_MAX_LEN: 24,
  UPDATE_MESSAGE_MAX: 2000,
  LOG_PREVIEW_MAX: 2000,
  EVENT_MAX: 80,
} as const;

export const PATTERNS = {
  ID: /^[a-zA-Z0-9_-]+$/,
  PROJECT_KEY: /^[A-Z0-9]+$/,
  TASK_KEY: /^[A-Z0-9]+-[0-9]+$/,
  HTTP_URL: /^https?:\/\/.+/,
} as const;

export const TASK_STATUS_COLUMNS: { id: TaskStatus; label: string; description: string }[] = [
  { id: 'backlog', label: 'Backlog', description: 'Scoped work awaiting dispatch' },
  { id: 'in_progress', label: 'In Progress', description: 'Active human or agent execution' },
  { id: 'in_review', label: 'In Review', description: 'Deliverables ready for verification' },
  { id: 'done', label: 'Done', description: 'Verified and completed' },
];

export const TASK_PRIORITIES: { id: TaskPriority; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'urgent', label: 'Urgent' },
];

export function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function sanitizeOptionalUrl(val: unknown): string {
  const s = clampString(val, LIMITS.URL_MAX);
  if (!s) return '';
  return PATTERNS.HTTP_URL.test(s) ? s : '';
}

export function clampProgress(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  let date: Date | null = null;
  if (typeof ts === 'string') {
    const parsed = new Date(ts);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  } else if (typeof ts === 'object' && ts !== null) {
    const maybe = ts as { toDate?: () => Date; seconds?: number };
    if (typeof maybe.toDate === 'function') {
      date = maybe.toDate();
    } else if (typeof maybe.seconds === 'number') {
      date = new Date(maybe.seconds * 1000);
    }
  }
  if (!date) return 'Just now';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function timestampToMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object' && ts !== null) {
    const maybe = ts as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') return maybe.toMillis();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  }
  return 0;
}
