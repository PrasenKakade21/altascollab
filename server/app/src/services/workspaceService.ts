import {
  clampProgress,
  clampString,
  LIMITS,
  sanitizeOptionalUrl,
  type ActivityItem,
  type ActorType,
  type Agent,
  type AgentStatus,
  type Project,
  type ProjectStatus,
  type SubtaskItem,
  type Task,
  type TaskPriority,
  type TaskStatus,
  type TaskUpdate,
  type UpdateKind,
  type WebhookLog,
  type Workspace,
  type WorkspaceUser,
} from '../types/workspace';

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateDocId(prefix: string): string {
  return `${prefix}_${randomHex(8)}`;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });

  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

// ---------------------------------------------------------------------------
// Single-Owner Auth
// ---------------------------------------------------------------------------
export interface AuthStateResponse {
  initialized: boolean;
  authenticated: boolean;
  user: WorkspaceUser | null;
}

export async function fetchAuthState(): Promise<AuthStateResponse> {
  return apiRequest<AuthStateResponse>('/api/auth/me');
}

export async function setupWorkspaceOwner(input: {
  displayName: string;
  email: string;
  passcode: string;
}): Promise<{ authenticated: boolean; user: WorkspaceUser }> {
  return apiRequest('/api/auth/setup', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function loginWorkspaceOwner(
  passcode: string
): Promise<{ authenticated: boolean; user: WorkspaceUser }> {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ passcode }),
  });
}

export async function logoutWorkspaceOwner(): Promise<void> {
  await apiRequest('/api/auth/logout', { method: 'POST' });
}

// ---------------------------------------------------------------------------
// Workspace Snapshot
// ---------------------------------------------------------------------------
export interface WorkspaceSnapshotResponse {
  workspaces: Workspace[];
  projects: Project[];
  agents: Agent[];
  tasks: Task[];
  webhookLogs: WebhookLog[];
}

export async function fetchWorkspaceSnapshot(): Promise<WorkspaceSnapshotResponse> {
  return apiRequest<WorkspaceSnapshotResponse>('/api/workspace/snapshot');
}

export async function fetchWorkspaceActivity(): Promise<ActivityItem[]> {
  const res = await apiRequest<{ activity?: ActivityItem[] }>('/api/workspace/activity');
  return Array.isArray(res.activity) ? res.activity : [];
}

export async function exportWorkspaceBackup(): Promise<unknown> {
  return apiRequest<unknown>('/api/workspace/export');
}

// ---------------------------------------------------------------------------
// Workspaces CRUD
// ---------------------------------------------------------------------------
export async function createWorkspace(input: {
  name: string;
  description?: string;
  color?: string;
}): Promise<{ workspaceId: string; slug: string }> {
  return apiRequest('/api/workspace/workspaces', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateWorkspace(
  workspaceId: string,
  input: { name: string; description?: string; color?: string }
): Promise<void> {
  await apiRequest(`/api/workspace/workspaces/${encodeURIComponent(workspaceId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteWorkspace(workspaceId: string): Promise<void> {
  await apiRequest(`/api/workspace/workspaces/${encodeURIComponent(workspaceId)}`, {
    method: 'DELETE',
  });
}

// ---------------------------------------------------------------------------
// Projects CRUD
// ---------------------------------------------------------------------------
export async function createProject(
  _ownerId: string,
  input: { name: string; key: string; description: string; workspaceId?: string }
): Promise<string> {
  const res = await apiRequest<{ projectId: string }>('/api/workspace/projects', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.projectId;
}

export async function updateProject(
  projectId: string,
  input: { name: string; description: string; status: ProjectStatus; workspaceId?: string }
): Promise<void> {
  await apiRequest(`/api/workspace/projects/${encodeURIComponent(projectId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function deleteProject(projectId: string): Promise<void> {
  await apiRequest(`/api/workspace/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
  });
}

// ---------------------------------------------------------------------------
// Agents CRUD
// ---------------------------------------------------------------------------
export async function createAgent(
  _ownerId: string,
  input: {
    name: string;
    role: string;
    description: string;
    webhookUrl: string;
    workspaceId?: string;
    allowedWorkspaceIds?: string[];
  }
): Promise<{ agentId: string; rawApiKey: string; webhookSecret: string }> {
  return apiRequest('/api/workspace/agents', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateAgent(
  agentId: string,
  input: {
    name: string;
    role: string;
    description: string;
    webhookUrl: string;
    status: AgentStatus;
    workspaceId?: string;
    allowedWorkspaceIds?: string[];
  }
): Promise<void> {
  await apiRequest(`/api/workspace/agents/${encodeURIComponent(agentId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function rotateAgentCredentials(agentId: string): Promise<{
  rawApiKey: string;
  webhookSecret: string;
}> {
  return apiRequest(`/api/workspace/agents/${encodeURIComponent(agentId)}/rotate`, {
    method: 'POST',
  });
}

export async function deleteAgent(agentId: string): Promise<void> {
  await apiRequest(`/api/workspace/agents/${encodeURIComponent(agentId)}`, {
    method: 'DELETE',
  });
}

// ---------------------------------------------------------------------------
// Tasks & Updates CRUD
// ---------------------------------------------------------------------------
function sanitizeSubtasks(items: SubtaskItem[]): SubtaskItem[] {
  return items
    .slice(0, LIMITS.SUBTASK_MAX_ITEMS)
    .map((item) => ({
      id: clampString(item.id || generateDocId('sub'), 64),
      title: clampString(item.title, LIMITS.SUBTASK_TITLE_MAX),
      done: Boolean(item.done),
    }))
    .filter((item) => item.title.length > 0);
}

function sanitizeTags(tags?: string[]): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, '')
      .slice(0, LIMITS.TASK_TAG_MAX_LEN);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= LIMITS.TASK_TAGS_MAX) break;
  }
  return out;
}

export async function createTask(
  _ownerId: string,
  project: Project,
  input: {
    title: string;
    description: string;
    guideMd?: string;
    status: TaskStatus;
    priority: TaskPriority;
    assigneeType: ActorType;
    assigneeId: string;
    assigneeName: string;
    dueDate: string;
    subtasks?: SubtaskItem[];
    tags?: string[];
  }
): Promise<{ taskId: string; taskKey: string }> {
  return apiRequest('/api/workspace/tasks', {
    method: 'POST',
    body: JSON.stringify({
      projectId: project.id,
      ...input,
      ...(input.guideMd !== undefined ? { guideMd: clampString(input.guideMd, LIMITS.TASK_GUIDE_MAX) } : {}),
      subtasks: sanitizeSubtasks(input.subtasks || []),
      ...(input.tags !== undefined ? { tags: sanitizeTags(input.tags) } : {}),
    }),
  });
}

export async function moveTaskStatus(task: Task, nextStatus: TaskStatus): Promise<void> {
  const nextProgress =
    nextStatus === 'done'
      ? 100
      : nextStatus === 'backlog' && task.progress === 100
        ? 0
        : task.progress;
  await apiRequest(`/api/workspace/tasks/${encodeURIComponent(task.id)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      status: nextStatus,
      progress: nextProgress,
    }),
  });
}

export async function updateTaskDetails(
  taskId: string,
  input: {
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
  }
): Promise<void> {
  await apiRequest(`/api/workspace/tasks/${encodeURIComponent(taskId)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      ...input,
      ...(input.guideMd !== undefined ? { guideMd: clampString(input.guideMd, LIMITS.TASK_GUIDE_MAX) } : {}),
      progress: clampProgress(input.progress),
      subtasks: sanitizeSubtasks(input.subtasks),
      ...(input.tags !== undefined ? { tags: sanitizeTags(input.tags) } : {}),
    }),
  });
}

export async function deleteTask(taskId: string): Promise<void> {
  await apiRequest(`/api/workspace/tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
  });
}

export async function addTaskUpdate(
  _ownerId: string,
  taskId: string,
  input: {
    authorType: ActorType;
    authorId: string;
    authorName: string;
    kind: UpdateKind;
    message: string;
    artifactUrl?: string;
  }
): Promise<string> {
  const res = await apiRequest<{ updateId: string }>(
    `/api/workspace/tasks/${encodeURIComponent(taskId)}/updates`,
    {
      method: 'POST',
      body: JSON.stringify({
        ...input,
        artifactUrl: sanitizeOptionalUrl(input.artifactUrl || ''),
      }),
    }
  );
  return res.updateId;
}

export async function fetchTaskUpdates(_ownerId: string, taskId: string): Promise<TaskUpdate[]> {
  const res = await apiRequest<{ updates: TaskUpdate[] }>(
    `/api/workspace/tasks/${encodeURIComponent(taskId)}/updates`
  );
  return res.updates || [];
}

// ---------------------------------------------------------------------------
// Outbound Webhooks, Inbound Simulator & Sample Seeding
// ---------------------------------------------------------------------------
export interface OutboundDispatchResult {
  success: boolean;
  httpStatus: number;
  durationMs: number;
  endpoint: string;
  event: string;
  signaturePreview?: string;
  payloadPreview: string;
  responsePreview?: string;
  error?: string;
}

export async function dispatchAgentWebhook(
  _user: WorkspaceUser,
  agent: Agent,
  event: string,
  payload: Record<string, unknown>
): Promise<OutboundDispatchResult> {
  return apiRequest<OutboundDispatchResult>('/api/webhooks/dispatch', {
    method: 'POST',
    body: JSON.stringify({
      agentId: agent.id,
      event,
      payload,
    }),
  });
}

export async function simulateInboundAgentWebhook(
  _user: WorkspaceUser,
  agentId: string,
  payload: Record<string, unknown>
): Promise<{ accepted: boolean }> {
  return apiRequest<{ accepted: boolean }>('/api/simulator/inbound', {
    method: 'POST',
    body: JSON.stringify({ agentId, payload }),
  });
}

export async function seedSampleWorkspace(_user: WorkspaceUser): Promise<void> {
  await apiRequest('/api/workspace/seed', { method: 'POST' });
}
