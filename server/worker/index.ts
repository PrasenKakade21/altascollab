import {
  clampProgress,
  clampString,
  LIMITS,
  PATTERNS,
  sanitizeOptionalUrl,
  type ActorType,
  type AgentStatus,
  type ProjectStatus,
  type SubtaskItem,
  type TaskPriority,
  type TaskStatus,
  type UpdateKind,
  type WebhookDirection,
} from '../app/src/types/workspace';

const OWNER_ID = 'owner_primary';
const SESSION_COOKIE = 'rg_session';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const MAX_BODY_BYTES = 256 * 1024;

const VALID_PROJECT_STATUSES = new Set<ProjectStatus>([
  'active',
  'published',
  'paused',
  'stopped',
  'bored',
  'burned_out',
  'archived',
]);
const VALID_AGENT_STATUSES = new Set<AgentStatus>(['active', 'paused']);
const VALID_TASK_STATUSES = new Set<TaskStatus>(['backlog', 'in_progress', 'in_review', 'done']);
const VALID_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high', 'urgent']);
const VALID_ACTOR_TYPES = new Set<ActorType>(['human', 'agent']);
const VALID_UPDATE_KINDS = new Set<UpdateKind>([
  'comment',
  'progress',
  'status_change',
  'deliverable',
  'blocker',
]);

interface OwnerProfile {
  uid: string;
  displayName: string;
  email: string;
}

interface DbWorkspaceRow {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  description: string;
  color: string;
  is_default: number;
  created_at: string;
  updated_at: string;
}

interface DbProjectRow {
  id: string;
  owner_id: string;
  workspace_id: string;
  name: string;
  key: string;
  description: string;
  status: ProjectStatus;
  task_seq: number;
  created_at: string;
  updated_at: string;
}

interface DbAgentRow {
  id: string;
  owner_id: string;
  workspace_id: string;
  allowed_workspaces_json?: string;
  name: string;
  role: string;
  description: string;
  webhook_url: string;
  webhook_secret: string;
  api_key_prefix: string;
  api_key_hash: string;
  api_key_raw: string;
  status: AgentStatus;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

interface DbTaskRow {
  id: string;
  owner_id: string;
  project_id: string;
  task_key: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_type: ActorType;
  assignee_id: string;
  assignee_name: string;
  progress: number;
  blocked: number;
  blocker_reason: string;
  due_date: string;
  subtasks_json: string;
  tags_json?: string;
  guide_md: string;
  created_at: string;
  updated_at: string;
}

interface DbActivityRow {
  id: string;
  task_id: string;
  task_key: string;
  task_title: string;
  author_type: ActorType;
  author_name: string;
  kind: UpdateKind;
  message: string;
  artifact_url: string;
  created_at: string;
}

interface DbTaskUpdateRow {
  id: string;
  owner_id: string;
  task_id: string;
  author_type: ActorType;
  author_id: string;
  author_name: string;
  kind: UpdateKind;
  message: string;
  artifact_url: string;
  created_at: string;
}

interface DbWebhookLogRow {
  id: string;
  owner_id: string;
  agent_id: string;
  agent_name: string;
  direction: WebhookDirection;
  event: string;
  endpoint: string;
  http_status: number;
  duration_ms: number;
  payload_preview: string;
  success: number;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Crypto & Encoding Utilities (Web Crypto API)
// ---------------------------------------------------------------------------
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  if (hex.length % 2 !== 0) return new Uint8Array(new ArrayBuffer(0));
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

function generateId(prefix: string): string {
  return `${prefix}_${randomHex(8)}`;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = textEncoder.encode(a);
  const bufB = textEncoder.encode(b);
  if (bufA.byteLength !== bufB.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < bufA.byteLength; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

async function hashPasscode(passcode: string, saltHex: string): Promise<string> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(passcode),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return bytesToHex(new Uint8Array(derived));
}

function toBase64Url(input: string): string {
  const bytes = textEncoder.encode(input);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return textDecoder.decode(bytes);
}

async function signSessionToken(secret: string, uid: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = toBase64Url(JSON.stringify({ uid, exp }));
  const sig = await hmacSha256Hex(secret, payload);
  return `${payload}.${sig}`;
}

async function verifySessionToken(secret: string, token: string): Promise<string | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigHex] = parts;
  const expectedSig = await hmacSha256Hex(secret, payloadB64);
  if (!timingSafeStringEqual(expectedSig, sigHex)) return null;
  try {
    const parsed = JSON.parse(fromBase64Url(payloadB64)) as { uid?: string; exp?: number };
    if (!parsed.uid || !parsed.exp || parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed.uid;
  } catch {
    return null;
  }
}

function getCookie(request: Request, name: string): string | null {
  const raw = request.headers.get('cookie');
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

function buildSessionCookie(request: Request, token: string, maxAge = SESSION_TTL_SECONDS): string {
  const isHttps = new URL(request.url).protocol === 'https:';
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

// ---------------------------------------------------------------------------
// Response & Parsing Helpers
// ---------------------------------------------------------------------------
const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

async function readBoundedText(request: Request, maxBytes = MAX_BODY_BYTES): Promise<string> {
  const contentLength = request.headers.get('content-length');
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  const text = await request.text();
  if (textEncoder.encode(text).byteLength > maxBytes) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  return text;
}

async function readJsonBody(request: Request): Promise<{ raw: string; body: Record<string, unknown> }> {
  const raw = await readBoundedText(request);
  if (!raw.trim()) return { raw: '', body: {} };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('INVALID_JSON');
    }
    return { raw, body: parsed as Record<string, unknown> };
  } catch {
    throw new Error('INVALID_JSON');
  }
}

async function readBoundedResponseSnippet(response: Response, maxChars = 400): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let result = '';
  try {
    while (result.length < maxChars) {
      const { value, done } = await reader.read();
      if (done) break;
      result += decoder.decode(value, { stream: true });
    }
    await reader.cancel();
  } catch {
    // Ignore stream cancellation errors
  }
  return result.slice(0, maxChars);
}

// ---------------------------------------------------------------------------
// Data Mappers & Sanitizers
// ---------------------------------------------------------------------------
function mapWorkspace(row: DbWorkspaceRow) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    color: row.color || '#2563EB',
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function slugifyWorkspace(input: string): string {
  const s = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return s || `ws-${randomHex(3)}`;
}

async function ensureDefaultWorkspace(db: D1Database, ownerId: string): Promise<DbWorkspaceRow> {
  let def = await db
    .prepare('SELECT * FROM workspaces WHERE owner_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 1')
    .bind(ownerId)
    .first<DbWorkspaceRow>();

  if (!def) {
    const now = new Date().toISOString();
    const id = generateId('ws');
    await db
      .prepare(
        `INSERT INTO workspaces (id, owner_id, name, slug, description, color, is_default, created_at, updated_at)
         VALUES (?, ?, 'Main', 'main', 'Default workspace', '#2563EB', 1, ?, ?)`
      )
      .bind(id, ownerId, now, now)
      .run();
    def = {
      id,
      owner_id: ownerId,
      name: 'Main',
      slug: 'main',
      description: 'Default workspace',
      color: '#2563EB',
      is_default: 1,
      created_at: now,
      updated_at: now,
    };
  }

  await db.batch([
    db
      .prepare("UPDATE projects SET workspace_id = ? WHERE owner_id = ? AND (workspace_id = '' OR workspace_id IS NULL)")
      .bind(def.id, ownerId),
    db
      .prepare("UPDATE agents SET workspace_id = ? WHERE owner_id = ? AND (workspace_id = '' OR workspace_id IS NULL)")
      .bind(def.id, ownerId),
  ]);

  return def;
}

async function resolveWorkspace(
  db: D1Database,
  ownerId: string,
  idOrSlug: string
): Promise<DbWorkspaceRow | null> {
  const param = idOrSlug.trim();
  if (!param) return null;
  return db
    .prepare('SELECT * FROM workspaces WHERE owner_id = ? AND (id = ? OR LOWER(slug) = LOWER(?)) LIMIT 1')
    .bind(ownerId, param, param)
    .first<DbWorkspaceRow>();
}

function mapProject(row: DbProjectRow) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id || '',
    name: row.name,
    key: row.key,
    description: row.description,
    status: row.status,
    taskSeq: row.task_seq,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseAllowedWorkspaces(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim()))
    );
  } catch {
    return [];
  }
}

function sanitizeAllowedWorkspaces(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return Array.from(
    new Set(
      input
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim().slice(0, 64))
    )
  ).slice(0, 50);
}

function mapAgent(row: DbAgentRow, includeSecrets = false) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id || '',
    allowedWorkspaceIds: parseAllowedWorkspaces(row.allowed_workspaces_json),
    name: row.name,
    role: row.role,
    description: row.description,
    webhookUrl: row.webhook_url,
    webhookSecret: includeSecrets ? row.webhook_secret || '' : '',
    apiKey: includeSecrets ? row.api_key_raw || '' : '',
    apiKeyPrefix: row.api_key_prefix,
    apiKeyHash: row.api_key_hash,
    status: row.status,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseSubtasksJson(raw: string): SubtaskItem[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return sanitizeSubtasks(parsed);
  } catch {
    return [];
  }
}

function sanitizeSubtasks(items: unknown[]): SubtaskItem[] {
  return items
    .slice(0, LIMITS.SUBTASK_MAX_ITEMS)
    .map((raw) => {
      const item = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
      return {
        id: clampString(item.id, 64) || generateId('sub'),
        title: clampString(item.title, LIMITS.SUBTASK_TITLE_MAX),
        done: Boolean(item.done),
      };
    })
    .filter((item) => item.title.length > 0);
}

const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 24;
const MAX_GUIDE_MD_CHARS = 20000;

function sanitizeGuideMd(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n/g, '\n').trim().slice(0, MAX_GUIDE_MD_CHARS);
}

function sanitizeTags(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\-_]/g, '')
      .slice(0, MAX_TAG_LENGTH);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

function parseTagsJson(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return sanitizeTags(parsed);
  } catch {
    return [];
  }
}

function mapTask(row: DbTaskRow) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    projectId: row.project_id,
    taskKey: row.task_key,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    assigneeType: row.assignee_type,
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_name,
    progress: row.progress,
    blocked: row.blocked === 1,
    blockerReason: row.blocker_reason,
    dueDate: row.due_date,
    subtasks: parseSubtasksJson(row.subtasks_json),
    tags: parseTagsJson(row.tags_json),
    guideMd: row.guide_md || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTaskUpdate(row: DbTaskUpdateRow) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    taskId: row.task_id,
    authorType: row.author_type,
    authorId: row.author_id,
    authorName: row.author_name,
    kind: row.kind,
    message: row.message,
    artifactUrl: row.artifact_url,
    createdAt: row.created_at,
  };
}

function mapWebhookLog(row: DbWebhookLogRow) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    agentId: row.agent_id,
    agentName: row.agent_name,
    direction: row.direction,
    event: row.event,
    endpoint: row.endpoint,
    httpStatus: row.http_status,
    durationMs: row.duration_ms,
    payloadPreview: row.payload_preview,
    success: row.success === 1,
    createdAt: row.created_at,
  };
}

function clampOptionalInt(val: unknown, min: number, max: number): number | undefined {
  if (val === undefined || val === null) return undefined;
  const n = Number(val);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function isSafeWebhookUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid webhook URL format.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Webhook URL must use http:// or https://.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    host === '169.254.169.254'
  ) {
    throw new Error('Cloud metadata target is not permitted.');
  }
  return parsed;
}

// ---------------------------------------------------------------------------
// App Config & Auth Helpers (D1-backed single-owner auth)
// ---------------------------------------------------------------------------
async function getConfigMap(db: D1Database): Promise<Map<string, string>> {
  const { results } = await db.prepare('SELECT key, value FROM app_config').all<{
    key: string;
    value: string;
  }>();
  return new Map((results || []).map((r) => [r.key, r.value]));
}

async function getAuthenticatedOwner(
  request: Request,
  db: D1Database
): Promise<OwnerProfile | null> {
  const cfg = await getConfigMap(db);
  const secret = cfg.get('session_secret');
  if (!secret) return null;

  const cookieToken = getCookie(request, SESSION_COOKIE);
  if (!cookieToken) return null;

  const uid = await verifySessionToken(secret, cookieToken);
  if (!uid || uid !== OWNER_ID) return null;

  return {
    uid: OWNER_ID,
    displayName: cfg.get('owner_name') || 'Workspace Owner',
    email: cfg.get('owner_email') || 'owner@relaygrid.local',
  };
}

async function authenticateAgent(
  request: Request,
  db: D1Database,
  rawBody: string
): Promise<{ ok: true; agent: DbAgentRow } | { ok: false; status: number; error: string }> {
  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const apiKey = authHeader.slice(7).trim();
    if (!apiKey) {
      return { ok: false, status: 401, error: 'Empty Bearer API key.' };
    }
    const keyHash = await sha256Hex(apiKey);
    const agent = await db
      .prepare('SELECT * FROM agents WHERE api_key_hash = ? LIMIT 1')
      .bind(keyHash)
      .first<DbAgentRow>();
    if (!agent || !timingSafeStringEqual(agent.api_key_hash, keyHash)) {
      return { ok: false, status: 401, error: 'Invalid Agent API key.' };
    }
    if (agent.status !== 'active') {
      return { ok: false, status: 403, error: `Agent "${agent.name}" is currently paused.` };
    }
    return { ok: true, agent };
  }

  const agentIdHeader = (request.headers.get('x-relaygrid-agent-id') || '').trim();
  const sigHeader = (request.headers.get('x-relaygrid-signature-256') || '').trim();
  if (agentIdHeader && sigHeader) {
    const timestampHeader = (request.headers.get('x-relaygrid-timestamp') || '').trim();
    if (timestampHeader) {
      let tsMs = Number.NaN;
      if (/^\d+$/.test(timestampHeader)) {
        const num = Number(timestampHeader);
        tsMs = timestampHeader.length <= 10 ? num * 1000 : num;
      } else {
        tsMs = Date.parse(timestampHeader);
      }
      if (!Number.isFinite(tsMs)) {
        return { ok: false, status: 401, error: 'Invalid X-RelayGrid-Timestamp header.' };
      }
      if (Math.abs(Date.now() - tsMs) > 300_000) {
        return {
          ok: false,
          status: 401,
          error: 'HMAC request timestamp expired (must be within 5 minutes of server time).',
        };
      }
    }

    const agent = await db
      .prepare('SELECT * FROM agents WHERE id = ? LIMIT 1')
      .bind(agentIdHeader)
      .first<DbAgentRow>();
    if (!agent) {
      return { ok: false, status: 401, error: 'Unknown agent ID.' };
    }
    if (agent.status !== 'active') {
      return { ok: false, status: 403, error: `Agent "${agent.name}" is currently paused.` };
    }
    const expectedSig = `sha256=${await hmacSha256Hex(agent.webhook_secret, rawBody)}`;
    if (!timingSafeStringEqual(expectedSig, sigHeader)) {
      return { ok: false, status: 401, error: 'Invalid HMAC-SHA256 webhook signature.' };
    }
    return { ok: true, agent };
  }

  return {
    ok: false,
    status: 401,
    error:
      'Provide Authorization: Bearer <agent_api_key> or X-RelayGrid-Agent-Id + X-RelayGrid-Signature-256 headers.',
  };
}

async function generateAgentCredentials() {
  const rawApiKey = `rg_live_${randomHex(20)}`;
  const apiKeyPrefix = rawApiKey.slice(0, 14);
  const apiKeyHash = await sha256Hex(rawApiKey);
  const webhookSecret = `whsec_${randomHex(20)}`;
  return { rawApiKey, apiKeyPrefix, apiKeyHash, webhookSecret };
}

async function recordWebhookLog(
  db: D1Database,
  entry: {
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
  }
) {
  const now = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO webhook_logs
        (id, owner_id, agent_id, agent_name, direction, event, endpoint, http_status, duration_ms, payload_preview, success, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      generateId('whl'),
      entry.ownerId,
      clampString(entry.agentId, LIMITS.ID_MAX),
      clampString(entry.agentName, LIMITS.AGENT_NAME_MAX),
      entry.direction,
      clampString(entry.event, LIMITS.EVENT_MAX) || 'webhook.event',
      clampString(entry.endpoint, LIMITS.URL_MAX) || '/api/v1/webhooks/inbound',
      Math.max(0, Math.min(599, Math.round(entry.httpStatus || 0))),
      Math.max(0, Math.min(60000, Math.round(entry.durationMs || 0))),
      clampString(entry.payloadPreview, LIMITS.LOG_PREVIEW_MAX),
      entry.success ? 1 : 0,
      now
    )
    .run();
}

async function createTaskAtomic(
  db: D1Database,
  ownerId: string,
  projectIdOrKey: string,
  input: {
    title: string;
    description: string;
    status: TaskStatus;
    priority: TaskPriority;
    assigneeType: ActorType;
    assigneeId: string;
    assigneeName: string;
    dueDate: string;
    subtasks?: SubtaskItem[];
    tags?: string[];
    guideMd?: string;
  }
): Promise<{ ok: true; taskId: string; taskKey: string; projectId: string } | { ok: false; status: number; error: string }> {
  const cleanTitle = clampString(input.title, LIMITS.TASK_TITLE_MAX);
  if (!cleanTitle) {
    return { ok: false, status: 400, error: 'Task title is required.' };
  }

  const now = new Date().toISOString();
  const project = await db
    .prepare(
      `UPDATE projects
       SET task_seq = task_seq + 1, updated_at = ?
       WHERE owner_id = ? AND (id = ? OR key = ?) AND status != 'archived'
       RETURNING id, key, task_seq`
    )
    .bind(now, ownerId, projectIdOrKey, projectIdOrKey)
    .first<{ id: string; key: string; task_seq: number }>();

  if (!project) {
    return {
      ok: false,
      status: 404,
      error: 'Active project not found. Archived projects cannot accept new tasks.',
    };
  }

  const taskId = generateId('tsk');
  const taskKey = `${project.key}-${project.task_seq}`;
  const subtasks = sanitizeSubtasks(input.subtasks || []);
  const tags = sanitizeTags(input.tags || []);
  const guideMd = sanitizeGuideMd(input.guideMd);

  await db
    .prepare(
      `INSERT INTO tasks
        (id, owner_id, project_id, task_key, title, description, status, priority,
         assignee_type, assignee_id, assignee_name, progress, blocked, blocker_reason,
         due_date, subtasks_json, tags_json, guide_md, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      taskId,
      ownerId,
      project.id,
      taskKey,
      cleanTitle,
      clampString(input.description, LIMITS.TASK_DESC_MAX),
      input.status,
      input.priority,
      input.assigneeType,
      clampString(input.assigneeId, LIMITS.ID_MAX),
      clampString(input.assigneeName, LIMITS.AGENT_NAME_MAX),
      input.status === 'done' ? 100 : 0,
      0,
      '',
      clampString(input.dueDate, LIMITS.TASK_DUE_MAX),
      JSON.stringify(subtasks),
      JSON.stringify(tags),
      guideMd,
      now,
      now
    )
    .run();

  return { ok: true, taskId, taskKey, projectId: project.id };
}

async function processInboundWebhook(
  db: D1Database,
  agent: DbAgentRow,
  body: Record<string, unknown>,
  endpoint: string,
  startedAt: number
): Promise<{ ok: true; taskId: string; taskKey: string; event: string } | { ok: false; status: number; error: string }> {
  const event = typeof body.event === 'string' && body.event.trim() ? body.event.trim().slice(0, 80) : 'task.progress';
  const taskIdOrKey =
    typeof body.taskId === 'string' && body.taskId.trim()
      ? body.taskId.trim()
      : typeof body.taskKey === 'string' && body.taskKey.trim()
        ? body.taskKey.trim()
        : '';

  if (!taskIdOrKey) {
    return { ok: false, status: 400, error: 'Pass a valid taskId or taskKey.' };
  }

  const task = await db
    .prepare('SELECT * FROM tasks WHERE owner_id = ? AND (id = ? OR task_key = ?) LIMIT 1')
    .bind(agent.owner_id, taskIdOrKey, taskIdOrKey)
    .first<DbTaskRow>();

  if (!task) {
    return { ok: false, status: 404, error: 'Task not found in workspace. Pass a valid taskId or taskKey.' };
  }

  const message =
    typeof body.message === 'string' && body.message.trim().length > 0
      ? body.message.trim().slice(0, LIMITS.UPDATE_MESSAGE_MAX)
      : '';
  const artifactUrl = sanitizeOptionalUrl(body.artifactUrl);
  let nextStatus =
    typeof body.status === 'string' && VALID_TASK_STATUSES.has(body.status.trim() as TaskStatus)
      ? (body.status.trim() as TaskStatus)
      : undefined;
  let nextProgress = clampOptionalInt(body.progress, 0, 100);
  let blocked = typeof body.blocked === 'boolean' ? body.blocked : undefined;
  let blockerReason =
    typeof body.blockerReason === 'string'
      ? body.blockerReason.trim().slice(0, LIMITS.TASK_BLOCKER_MAX)
      : undefined;
  let kind: UpdateKind = 'progress';

  if (event === 'task.completed') {
    nextStatus = 'done';
    nextProgress = 100;
    blocked = false;
    blockerReason = '';
    kind = 'deliverable';
  } else if (event === 'task.blocked') {
    blocked = true;
    blockerReason = blockerReason || message.slice(0, LIMITS.TASK_BLOCKER_MAX) || 'Blocked reported by agent.';
    kind = 'blocker';
  } else if (event === 'task.deliverable') {
    kind = 'deliverable';
    if (!nextStatus && task.status === 'in_progress') {
      nextStatus = 'in_review';
    }
  } else if (event === 'task.comment') {
    kind = 'comment';
  } else if (event === 'task.status') {
    kind = 'status_change';
  }

  const now = new Date().toISOString();
  const isCommentOnly =
    event === 'task.comment' &&
    nextStatus === undefined &&
    nextProgress === undefined &&
    blocked === undefined;

  const statements: D1PreparedStatement[] = [];

  if (!isCommentOnly) {
    statements.push(
      db
        .prepare(
          `UPDATE tasks
           SET status = ?, progress = ?, blocked = ?, blocker_reason = ?, updated_at = ?
           WHERE id = ? AND owner_id = ?`
        )
        .bind(
          nextStatus ?? task.status,
          nextProgress ?? task.progress,
          blocked !== undefined ? (blocked ? 1 : 0) : task.blocked,
          blockerReason !== undefined ? blockerReason : task.blocker_reason,
          now,
          task.id,
          agent.owner_id
        )
    );
  }

  const noteText = message || (isCommentOnly ? 'Agent posted an update.' : `Received ${event} event from ${agent.name}.`);
  statements.push(
    db
      .prepare(
        `INSERT INTO task_updates
          (id, owner_id, task_id, author_type, author_id, author_name, kind, message, artifact_url, created_at)
         VALUES (?, ?, ?, 'agent', ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        generateId('upd'),
        agent.owner_id,
        task.id,
        agent.id,
        agent.name,
        kind,
        noteText,
        artifactUrl,
        now
      )
  );

  statements.push(
    db
      .prepare('UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?')
      .bind(now, now, agent.id)
  );

  const durationMs = Math.max(1, Date.now() - startedAt);
  statements.push(
    db
      .prepare(
        `INSERT INTO webhook_logs
          (id, owner_id, agent_id, agent_name, direction, event, endpoint, http_status, duration_ms, payload_preview, success, created_at)
         VALUES (?, ?, ?, ?, 'inbound', ?, ?, 200, ?, ?, 1, ?)`
      )
      .bind(
        generateId('whl'),
        agent.owner_id,
        agent.id,
        agent.name,
        event,
        endpoint,
        durationMs,
        JSON.stringify(body).slice(0, 1800),
        now
      )
  );

  await db.batch(statements);
  return { ok: true, taskId: task.id, taskKey: task.task_key, event };
}

function buildOpenApiSpec(origin: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'RelayGrid Agent API',
      version: '1.1.0',
      description:
        'REST and inbound webhook API for AI agents collaborating in a personal RelayGrid workspace.',
    },
    servers: [{ url: origin, description: 'RelayGrid Worker endpoint' }],
    security: [
      { BearerAuth: [] },
      { HmacAgentId: [], HmacSignature: [] },
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Agent API key passed as Authorization: Bearer rg_live_...',
        },
        HmacAgentId: {
          type: 'apiKey',
          in: 'header',
          name: 'X-RelayGrid-Agent-Id',
          description: 'Agent ID paired with X-RelayGrid-Signature-256.',
        },
        HmacSignature: {
          type: 'apiKey',
          in: 'header',
          name: 'X-RelayGrid-Signature-256',
          description: 'HMAC-SHA256 hex signature of raw request body prefixed with sha256=.',
        },
        HmacTimestamp: {
          type: 'apiKey',
          in: 'header',
          name: 'X-RelayGrid-Timestamp',
          description: 'Optional replay-guard timestamp (Unix seconds, milliseconds, or ISO-8601; max 5m skew).',
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          properties: { error: { type: 'string' } },
          required: ['error'],
        },
        Project: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            key: { type: 'string' },
            description: { type: 'string' },
            status: {
              type: 'string',
              enum: ['active', 'published', 'paused', 'stopped', 'bored', 'burned_out', 'archived'],
            },
          },
          required: ['id', 'name', 'key', 'description', 'status'],
        },
        Subtask: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string' },
            done: { type: 'boolean' },
          },
          required: ['id', 'title', 'done'],
        },
        Task: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            ownerId: { type: 'string' },
            projectId: { type: 'string' },
            taskKey: { type: 'string' },
            title: { type: 'string' },
            description: { type: 'string' },
            status: { type: 'string', enum: ['backlog', 'in_progress', 'in_review', 'done'] },
            priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
            assigneeType: { type: 'string', enum: ['human', 'agent'] },
            assigneeId: { type: 'string' },
            assigneeName: { type: 'string' },
            progress: { type: 'integer', minimum: 0, maximum: 100 },
            blocked: { type: 'boolean' },
            blockerReason: { type: 'string' },
            dueDate: { type: 'string' },
            subtasks: { type: 'array', items: { $ref: '#/components/schemas/Subtask' } },
            tags: {
              type: 'array',
              maxItems: 10,
              items: { type: 'string', maxLength: 24, pattern: '^[a-z0-9_-]+$' },
            },
            guideMd: {
              type: 'string',
              maxLength: 20000,
              description: 'Optional Markdown guide/instructions attached to the task.',
            },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
          required: ['id', 'projectId', 'taskKey', 'title', 'status', 'priority', 'tags'],
        },
        AgentMeResponse: {
          type: 'object',
          properties: {
            agent: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                role: { type: 'string' },
                status: { type: 'string', enum: ['active', 'paused'] },
                lastSeenAt: { type: 'string' },
              },
              required: ['id', 'name', 'role', 'status', 'lastSeenAt'],
            },
            stats: {
              type: 'object',
              properties: {
                assignedTotal: { type: 'integer' },
                backlog: { type: 'integer' },
                inProgress: { type: 'integer' },
                inReview: { type: 'integer' },
                done: { type: 'integer' },
                blocked: { type: 'integer' },
              },
              required: ['assignedTotal', 'backlog', 'inProgress', 'inReview', 'done', 'blocked'],
            },
            workspace: {
              type: 'object',
              properties: {
                projectCount: { type: 'integer' },
                openTasks: { type: 'integer' },
              },
              required: ['projectCount', 'openTasks'],
            },
          },
          required: ['agent', 'stats', 'workspace'],
        },
        CreateProjectRequest: {
          type: 'object',
          required: ['name', 'key'],
          properties: {
            name: { type: 'string', maxLength: 100 },
            key: { type: 'string', minLength: 2, maxLength: 10, pattern: '^[A-Z0-9]+$' },
            description: { type: 'string', maxLength: 1000 },
          },
        },
        PatchProjectRequest: {
          type: 'object',
          properties: {
            name: { type: 'string', maxLength: 100 },
            description: { type: 'string', maxLength: 1000 },
            status: {
              type: 'string',
              enum: ['active', 'published', 'paused', 'stopped', 'bored', 'burned_out', 'archived'],
            },
          },
        },
        ActivityItem: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            taskId: { type: 'string' },
            taskKey: { type: 'string' },
            taskTitle: { type: 'string' },
            authorType: { type: 'string', enum: ['human', 'agent'] },
            authorName: { type: 'string' },
            kind: { type: 'string', enum: ['comment', 'progress', 'status_change', 'deliverable', 'blocker'] },
            message: { type: 'string' },
            artifactUrl: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
          },
          required: ['id', 'taskId', 'taskKey', 'taskTitle', 'authorType', 'authorName', 'kind', 'message', 'createdAt'],
        },
        CreateTaskRequest: {
          type: 'object',
          required: ['projectId', 'title'],
          properties: {
            projectId: { type: 'string', description: 'Project ID or uppercase project key (e.g. CORE).' },
            title: { type: 'string', maxLength: 160 },
            description: { type: 'string', maxLength: 4000 },
            status: { type: 'string', enum: ['backlog', 'in_progress', 'in_review', 'done'] },
            priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
            assigneeType: { type: 'string', enum: ['human', 'agent'] },
            forHuman: {
              type: 'boolean',
              description: 'When true, assigns the task directly to the workspace human owner.',
            },
            assigneeId: { type: 'string' },
            assigneeName: { type: 'string' },
            dueDate: { type: 'string', description: 'YYYY-MM-DD' },
            subtasks: { type: 'array', items: { $ref: '#/components/schemas/Subtask' } },
            tags: { type: 'array', maxItems: 10, items: { type: 'string', maxLength: 24 } },
            guideMd: {
              type: 'string',
              maxLength: 20000,
              description: 'Optional Markdown guide/instructions for the task.',
            },
          },
        },
        CreateForMeTaskRequest: {
          type: 'object',
          required: ['projectId', 'title'],
          properties: {
            projectId: { type: 'string', description: 'Project ID or uppercase project key (e.g. CORE).' },
            title: { type: 'string', maxLength: 160 },
            description: { type: 'string', maxLength: 4000 },
            guideMd: {
              type: 'string',
              maxLength: 20000,
              description: 'Optional Markdown guide/instructions for the human owner.',
            },
            priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
            status: { type: 'string', enum: ['backlog', 'in_progress', 'in_review', 'done'] },
            dueDate: { type: 'string', description: 'YYYY-MM-DD' },
            subtasks: { type: 'array', items: { $ref: '#/components/schemas/Subtask' } },
            tags: { type: 'array', maxItems: 10, items: { type: 'string', maxLength: 24 } },
          },
        },
        PatchTaskRequest: {
          type: 'object',
          properties: {
            title: { type: 'string', maxLength: 160 },
            description: { type: 'string', maxLength: 4000 },
            status: { type: 'string', enum: ['backlog', 'in_progress', 'in_review', 'done'] },
            priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
            assigneeType: { type: 'string', enum: ['human', 'agent'] },
            assigneeId: { type: 'string' },
            assigneeName: { type: 'string' },
            progress: { type: 'integer', minimum: 0, maximum: 100 },
            blocked: { type: 'boolean' },
            blockerReason: { type: 'string', maxLength: 400 },
            dueDate: { type: 'string', maxLength: 20 },
            subtasks: { type: 'array', items: { $ref: '#/components/schemas/Subtask' } },
            tags: { type: 'array', maxItems: 10, items: { type: 'string', maxLength: 24 } },
            guideMd: {
              type: 'string',
              maxLength: 20000,
              description: 'Optional Markdown guide/instructions for the task.',
            },
            note: { type: 'string', maxLength: 2000 },
            artifactUrl: { type: 'string', format: 'uri' },
          },
        },
        ClaimTaskRequest: {
          type: 'object',
          properties: {
            includeUnassigned: {
              type: 'boolean',
              description: 'When true, claims any backlog task instead of only tasks assigned to this agent.',
            },
            projectId: { type: 'string', description: 'Optional project ID or project key filter.' },
          },
        },
        ClaimTaskResponse: {
          type: 'object',
          properties: {
            claimed: { type: 'boolean' },
            task: { oneOf: [{ $ref: '#/components/schemas/Task' }, { type: 'null' }] },
          },
          required: ['claimed', 'task'],
        },
        CreateUpdateRequest: {
          type: 'object',
          required: ['message'],
          properties: {
            message: { type: 'string', maxLength: 2000 },
            kind: {
              type: 'string',
              enum: ['comment', 'progress', 'status_change', 'deliverable', 'blocker'],
            },
            artifactUrl: { type: 'string', format: 'uri' },
          },
        },
        InboundWebhookRequest: {
          type: 'object',
          properties: {
            event: {
              type: 'string',
              enum: ['task.progress', 'task.completed', 'task.blocked', 'task.deliverable', 'task.comment', 'task.status'],
            },
            taskId: { type: 'string' },
            taskKey: { type: 'string' },
            status: { type: 'string', enum: ['backlog', 'in_progress', 'in_review', 'done'] },
            progress: { type: 'integer', minimum: 0, maximum: 100 },
            blocked: { type: 'boolean' },
            blockerReason: { type: 'string' },
            message: { type: 'string' },
            artifactUrl: { type: 'string', format: 'uri' },
          },
        },
      },
    },
    paths: {
      '/api/v1/health': {
        get: {
          summary: 'Health check and endpoint index',
          security: [],
          responses: { '200': { description: 'Service status' } },
        },
      },
      '/api/v1/openapi.json': {
        get: {
          summary: 'OpenAPI 3.1.0 specification',
          security: [],
          responses: { '200': { description: 'OpenAPI JSON document' } },
        },
      },
      '/api/v1/me': {
        get: {
          summary: 'Get authenticated agent profile and workload stats',
          responses: {
            '200': {
              description: 'Agent identity, task counts, and workspace totals',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/AgentMeResponse' } },
              },
            },
            '401': { description: 'Unauthorized' },
          },
        },
      },
      '/api/v1/projects': {
        get: {
          summary: 'List projects in the workspace',
          responses: {
            '200': {
              description: 'Project list',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      projects: { type: 'array', items: { $ref: '#/components/schemas/Project' } },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          summary: 'Create a new project',
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/CreateProjectRequest' } },
            },
          },
          responses: {
            '201': { description: 'Project created' },
            '400': { description: 'Validation error' },
          },
        },
      },
      '/api/v1/projects/{projectId}': {
        patch: {
          summary: 'Update a project by ID or key',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/PatchProjectRequest' } },
            },
          },
          responses: {
            '200': { description: 'Project updated' },
            '404': { description: 'Project not found' },
          },
        },
        delete: {
          summary: 'Delete a project and all its tasks by ID or key',
          parameters: [
            { name: 'projectId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Project deleted' },
            '404': { description: 'Project not found' },
          },
        },
      },
      '/api/v1/agents': {
        get: {
          summary: 'List all agents in the workspace (redacted secrets)',
          responses: { '200': { description: 'Agent roster' } },
        },
      },
      '/api/v1/activity': {
        get: {
          summary: 'List recent workspace activity updates across all tasks',
          parameters: [
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } },
          ],
          responses: {
            '200': {
              description: 'Recent activity feed',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      activity: { type: 'array', items: { $ref: '#/components/schemas/ActivityItem' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/v1/webhook-logs': {
        get: {
          summary: 'List recent inbound and outbound webhook delivery logs',
          parameters: [
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200 } },
          ],
          responses: { '200': { description: 'Webhook delivery logs' } },
        },
      },
      '/api/v1/export': {
        get: {
          summary: 'Export full workspace JSON backup (excluding secrets)',
          responses: { '200': { description: 'Workspace JSON export' } },
        },
      },
      '/api/v1/for-me': {
        get: {
          summary: 'List tasks queued for the human workspace owner',
          parameters: [
            { name: 'projectId', in: 'query', schema: { type: 'string' } },
            {
              name: 'status',
              in: 'query',
              schema: { type: 'string', enum: ['backlog', 'in_progress', 'in_review', 'done'] },
            },
            { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Case-insensitive text search' },
          ],
          responses: {
            '200': {
              description: 'Human-assigned tasks',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      count: { type: 'integer' },
                      tasks: { type: 'array', items: { $ref: '#/components/schemas/Task' } },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          summary: 'Queue a task directly for the human workspace owner with an optional Markdown guide',
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/CreateForMeTaskRequest' } },
            },
          },
          responses: {
            '201': { description: 'Human task created' },
            '400': { description: 'Validation error' },
          },
        },
      },
      '/api/v1/tasks': {
        get: {
          summary: 'List tasks with optional filters',
          parameters: [
            { name: 'assignedToMe', in: 'query', schema: { type: 'boolean' } },
            { name: 'projectId', in: 'query', schema: { type: 'string' } },
            {
              name: 'status',
              in: 'query',
              schema: { type: 'string', enum: ['backlog', 'in_progress', 'in_review', 'done'] },
            },
            { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Case-insensitive text search' },
            { name: 'tag', in: 'query', schema: { type: 'string' }, description: 'Filter by exact tag' },
            { name: 'blocked', in: 'query', schema: { type: 'boolean' }, description: 'Filter by blocked state' },
          ],
          responses: {
            '200': {
              description: 'Filtered tasks',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      agent: {
                        type: 'object',
                        properties: { id: { type: 'string' }, name: { type: 'string' } },
                      },
                      count: { type: 'integer' },
                      tasks: { type: 'array', items: { $ref: '#/components/schemas/Task' } },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          summary: 'Create a new task assigned to the authenticated agent',
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/CreateTaskRequest' } },
            },
          },
          responses: {
            '201': { description: 'Task created' },
            '400': { description: 'Validation error' },
          },
        },
      },
      '/api/v1/tasks/claim': {
        post: {
          summary: 'Atomically claim the highest-priority backlog task',
          requestBody: {
            required: false,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ClaimTaskRequest' } },
            },
          },
          responses: {
            '200': {
              description: 'Claim result',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ClaimTaskResponse' } },
              },
            },
          },
        },
      },
      '/api/v1/tasks/{taskId}': {
        patch: {
          summary: 'Update any task fields or append a note',
          parameters: [
            {
              name: 'taskId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
              description: 'Task ID or task key (e.g. CORE-1)',
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/PatchTaskRequest' } },
            },
          },
          responses: {
            '200': { description: 'Task updated' },
            '404': { description: 'Task not found' },
          },
        },
        delete: {
          summary: 'Delete a task and its updates by ID or task key',
          parameters: [
            {
              name: 'taskId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
              description: 'Task ID or task key (e.g. CORE-1)',
            },
          ],
          responses: {
            '200': { description: 'Task deleted' },
            '404': { description: 'Task not found' },
          },
        },
      },
      '/api/v1/tasks/{taskId}/updates': {
        post: {
          summary: 'Post a progress update, comment, deliverable, or blocker to a task',
          parameters: [
            {
              name: 'taskId',
              in: 'path',
              required: true,
              schema: { type: 'string' },
              description: 'Task ID or task key (e.g. CORE-1)',
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/CreateUpdateRequest' } },
            },
          },
          responses: {
            '201': { description: 'Update recorded' },
            '404': { description: 'Task not found' },
          },
        },
      },
      '/api/v1/webhooks/inbound': {
        post: {
          summary: 'Ingest an agent webhook event to update a task',
          requestBody: {
            required: true,
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/InboundWebhookRequest' } },
            },
          },
          responses: {
            '200': { description: 'Event processed' },
            '404': { description: 'Task not found' },
          },
        },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Main Worker Fetch Handler
// ---------------------------------------------------------------------------
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const method = request.method.toUpperCase();

    if (!pathname.startsWith('/api/')) {
      return new Response('Not Found', { status: 404, headers: SECURITY_HEADERS });
    }

    try {
      // ---------------------------------------------------------------------
      // Public Health & Discovery
      // ---------------------------------------------------------------------
      if (method === 'GET' && pathname === '/api/v1/health') {
        return jsonResponse({
          service: 'RelayGrid Agent API (Cloudflare Workers + D1)',
          status: 'ok',
          endpoints: [
            'GET /api/v1/openapi.json',
            'GET /api/v1/me',
            'GET /api/v1/projects',
            'POST /api/v1/projects',
            'PATCH /api/v1/projects/:projectId',
            'DELETE /api/v1/projects/:projectId',
            'GET /api/v1/for-me',
            'POST /api/v1/for-me',
            'GET /api/v1/tasks',
            'POST /api/v1/tasks',
            'POST /api/v1/tasks/claim',
            'PATCH /api/v1/tasks/:taskId',
            'DELETE /api/v1/tasks/:taskId',
            'POST /api/v1/tasks/:taskId/updates',
            'GET /api/v1/agents',
            'GET /api/v1/activity',
            'GET /api/v1/webhook-logs',
            'GET /api/v1/export',
            'POST /api/v1/webhooks/inbound',
          ],
        });
      }

      if (method === 'GET' && pathname === '/api/v1/openapi.json') {
        return jsonResponse(buildOpenApiSpec(url.origin));
      }

      // ---------------------------------------------------------------------
      // Single-Owner Workspace Authentication (/api/auth/*)
      // ---------------------------------------------------------------------
      if (method === 'GET' && pathname === '/api/auth/me') {
        const cfg = await getConfigMap(env.DB);
        const initialized = cfg.has('owner_passcode_hash');
        const user = initialized ? await getAuthenticatedOwner(request, env.DB) : null;
        return jsonResponse({
          initialized,
          authenticated: Boolean(user),
          user,
        });
      }

      if (method === 'POST' && pathname === '/api/auth/setup') {
        const cfg = await getConfigMap(env.DB);
        if (cfg.has('owner_passcode_hash')) {
          return jsonResponse({ error: 'Workspace is already initialized. Please sign in.' }, 409);
        }
        const { body } = await readJsonBody(request);
        const passcode = typeof body.passcode === 'string' ? body.passcode : '';
        const displayName = clampString(body.displayName, 80) || 'Workspace Owner';
        const email = clampString(body.email, 120) || 'owner@relaygrid.local';

        if (passcode.length < 8) {
          return jsonResponse({ error: 'Passcode must be at least 8 characters.' }, 400);
        }

        const salt = randomHex(16);
        const hash = await hashPasscode(passcode, salt);
        const sessionSecret = randomHex(32);

        await env.DB.batch([
          env.DB.prepare('INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)').bind('owner_passcode_salt', salt),
          env.DB.prepare('INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)').bind('owner_passcode_hash', hash),
          env.DB.prepare('INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)').bind('session_secret', sessionSecret),
          env.DB.prepare('INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)').bind('owner_name', displayName),
          env.DB.prepare('INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)').bind('owner_email', email),
        ]);

        const token = await signSessionToken(sessionSecret, OWNER_ID);
        return jsonResponse(
          {
            authenticated: true,
            user: { uid: OWNER_ID, displayName, email },
          },
          201,
          { 'Set-Cookie': buildSessionCookie(request, token) }
        );
      }

      if (method === 'POST' && pathname === '/api/auth/login') {
        const cfg = await getConfigMap(env.DB);
        const salt = cfg.get('owner_passcode_salt');
        const expectedHash = cfg.get('owner_passcode_hash');
        const sessionSecret = cfg.get('session_secret');

        if (!salt || !expectedHash || !sessionSecret) {
          return jsonResponse({ error: 'Workspace is not initialized yet.' }, 400);
        }

        const { body } = await readJsonBody(request);
        const passcode = typeof body.passcode === 'string' ? body.passcode : '';
        const candidateHash = await hashPasscode(passcode, salt);

        if (!timingSafeStringEqual(candidateHash, expectedHash)) {
          return jsonResponse({ error: 'Invalid workspace passcode.' }, 401);
        }

        const token = await signSessionToken(sessionSecret, OWNER_ID);
        return jsonResponse(
          {
            authenticated: true,
            user: {
              uid: OWNER_ID,
              displayName: cfg.get('owner_name') || 'Workspace Owner',
              email: cfg.get('owner_email') || 'owner@relaygrid.local',
            },
          },
          200,
          { 'Set-Cookie': buildSessionCookie(request, token) }
        );
      }

      if (method === 'POST' && pathname === '/api/auth/logout') {
        return jsonResponse(
          { authenticated: false },
          200,
          { 'Set-Cookie': buildSessionCookie(request, '', 0) }
        );
      }

      // ---------------------------------------------------------------------
      // External AI Agent REST API & Inbound Webhooks (/api/v1/*)
      // ---------------------------------------------------------------------
      if (pathname.startsWith('/api/v1/')) {
        const startedAt = Date.now();
        const { raw, body } = method === 'GET' ? { raw: '', body: {} } : await readJsonBody(request);
        const authResult = await authenticateAgent(request, env.DB, raw);
        if (!authResult.ok) {
          return jsonResponse({ error: authResult.error }, authResult.status);
        }
        const { agent } = authResult;

        if (method === 'GET' && pathname === '/api/v1/me') {
          const [statsRes, projectCountRes, openTasksRes] = await env.DB.batch([
            env.DB.prepare(
              `SELECT
                 COUNT(*) AS assigned_total,
                 COALESCE(SUM(CASE WHEN status = 'backlog' THEN 1 ELSE 0 END), 0) AS backlog,
                 COALESCE(SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END), 0) AS in_progress,
                 COALESCE(SUM(CASE WHEN status = 'in_review' THEN 1 ELSE 0 END), 0) AS in_review,
                 COALESCE(SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END), 0) AS done,
                 COALESCE(SUM(CASE WHEN blocked = 1 THEN 1 ELSE 0 END), 0) AS blocked
               FROM tasks
               WHERE owner_id = ? AND assignee_type = 'agent' AND assignee_id = ?`
            ).bind(agent.owner_id, agent.id),
            env.DB.prepare('SELECT COUNT(*) AS project_count FROM projects WHERE owner_id = ?').bind(
              agent.owner_id
            ),
            env.DB.prepare("SELECT COUNT(*) AS open_tasks FROM tasks WHERE owner_id = ? AND status != 'done'").bind(
              agent.owner_id
            ),
          ]);

          const statsRow = ((statsRes.results || [])[0] || {}) as Record<string, unknown>;
          const projectRow = ((projectCountRes.results || [])[0] || {}) as Record<string, unknown>;
          const openRow = ((openTasksRes.results || [])[0] || {}) as Record<string, unknown>;

          return jsonResponse({
            agent: {
              id: agent.id,
              name: agent.name,
              role: agent.role,
              status: agent.status,
              lastSeenAt: agent.last_seen_at,
            },
            stats: {
              assignedTotal: Number(statsRow.assigned_total ?? 0),
              backlog: Number(statsRow.backlog ?? 0),
              inProgress: Number(statsRow.in_progress ?? 0),
              inReview: Number(statsRow.in_review ?? 0),
              done: Number(statsRow.done ?? 0),
              blocked: Number(statsRow.blocked ?? 0),
            },
            workspace: {
              projectCount: Number(projectRow.project_count ?? 0),
              openTasks: Number(openRow.open_tasks ?? 0),
            },
          });
        }

        if (method === 'GET' && pathname === '/api/v1/workspaces') {
          await ensureDefaultWorkspace(env.DB, agent.owner_id);
          const allowed = parseAllowedWorkspaces(agent.allowed_workspaces_json);
          const { results } = await env.DB.prepare(
            'SELECT * FROM workspaces WHERE owner_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 50'
          )
            .bind(agent.owner_id)
            .all<DbWorkspaceRow>();
          const allWs = results || [];
          const visible = allowed.length > 0 ? allWs.filter((w) => allowed.includes(w.id)) : allWs;
          return jsonResponse({
            workspaces: visible.map(mapWorkspace),
          });
        }

        if (method === 'POST' && pathname === '/api/v1/workspaces') {
          const cleanName = clampString(body.name, 60);
          if (!cleanName) return jsonResponse({ error: 'Workspace name is required.' }, 400);
          const slug = slugifyWorkspace(typeof body.slug === 'string' && body.slug.trim() ? body.slug : cleanName);
          const existingSlug = await env.DB.prepare(
            'SELECT id FROM workspaces WHERE owner_id = ? AND slug = ? LIMIT 1'
          )
            .bind(agent.owner_id, slug)
            .first();
          if (existingSlug) return jsonResponse({ error: `Workspace slug "${slug}" already exists.` }, 409);

          const wsId = generateId('ws');
          const cleanDesc = clampString(body.description, 240);
          const color =
            typeof body.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.color.trim())
              ? body.color.trim()
              : '#2563EB';
          const now = new Date().toISOString();

          await env.DB.prepare(
            `INSERT INTO workspaces (id, owner_id, name, slug, description, color, is_default, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
          )
            .bind(wsId, agent.owner_id, cleanName, slug, cleanDesc, color, now, now)
            .run();

          return jsonResponse(
            {
              accepted: true,
              workspaceId: wsId,
              workspace: {
                id: wsId,
                ownerId: agent.owner_id,
                name: cleanName,
                slug,
                description: cleanDesc,
                color,
                isDefault: false,
                createdAt: now,
                updatedAt: now,
              },
            },
            201
          );
        }

        const v1WorkspaceMatch = pathname.match(/^\/api\/v1\/workspaces\/([^/]+)$/);
        if (v1WorkspaceMatch) {
          const wsParam = decodeURIComponent(v1WorkspaceMatch[1]);
          const existing = await resolveWorkspace(env.DB, agent.owner_id, wsParam);
          if (!existing) return jsonResponse({ error: 'Workspace not found.' }, 404);

          if (method === 'PATCH') {
            const cleanName = body.name !== undefined ? clampString(body.name, 60) : existing.name;
            if (!cleanName) return jsonResponse({ error: 'Workspace name is required.' }, 400);
            const cleanDesc = body.description !== undefined ? clampString(body.description, 240) : existing.description;
            const color =
              typeof body.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.color.trim())
                ? body.color.trim()
                : existing.color;
            await env.DB.prepare(
              'UPDATE workspaces SET name = ?, description = ?, color = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
            )
              .bind(cleanName, cleanDesc, color, new Date().toISOString(), existing.id, agent.owner_id)
              .run();
            return jsonResponse({ accepted: true, workspaceId: existing.id });
          }

          if (method === 'DELETE') {
            const allWs = await env.DB.prepare(
              'SELECT * FROM workspaces WHERE owner_id = ? ORDER BY is_default DESC, created_at ASC'
            )
              .bind(agent.owner_id)
              .all<DbWorkspaceRow>();
            const list = allWs.results || [];
            if (list.length <= 1) {
              return jsonResponse({ error: 'Cannot delete the last remaining workspace.' }, 400);
            }
            const fallback = list.find((w) => w.id !== existing.id)!;
            await env.DB.batch([
              env.DB.prepare('UPDATE projects SET workspace_id = ? WHERE owner_id = ? AND workspace_id = ?').bind(
                fallback.id,
                agent.owner_id,
                existing.id
              ),
              env.DB.prepare('UPDATE agents SET workspace_id = ? WHERE owner_id = ? AND workspace_id = ?').bind(
                fallback.id,
                agent.owner_id,
                existing.id
              ),
              ...(existing.is_default
                ? [env.DB.prepare('UPDATE workspaces SET is_default = 1 WHERE id = ? AND owner_id = ?').bind(fallback.id, agent.owner_id)]
                : []),
              env.DB.prepare('DELETE FROM workspaces WHERE id = ? AND owner_id = ?').bind(existing.id, agent.owner_id),
            ]);
            return jsonResponse({ accepted: true, deleted: existing.id, reassignedTo: fallback.id });
          }
        }

        if (method === 'GET' && pathname === '/api/v1/projects') {
          await ensureDefaultWorkspace(env.DB, agent.owner_id);
          const allowed = parseAllowedWorkspaces(agent.allowed_workspaces_json);
          const wsParam = url.searchParams.get('workspace') || url.searchParams.get('workspaceId') || '';
          let rows: DbProjectRow[] = [];
          if (wsParam.trim()) {
            const ws = await resolveWorkspace(env.DB, agent.owner_id, wsParam);
            if (!ws || (allowed.length > 0 && !allowed.includes(ws.id))) {
              return jsonResponse({ projects: [] });
            }
            const { results } = await env.DB.prepare(
              'SELECT * FROM projects WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT 100'
            )
              .bind(agent.owner_id, ws.id)
              .all<DbProjectRow>();
            rows = results || [];
          } else {
            const { results } = await env.DB.prepare(
              'SELECT * FROM projects WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100'
            )
              .bind(agent.owner_id)
              .all<DbProjectRow>();
            rows = results || [];
            if (allowed.length > 0) {
              rows = rows.filter((p) => allowed.includes(p.workspace_id));
            }
          }
          return jsonResponse({
            projects: rows.map((p) => ({
              id: p.id,
              workspaceId: p.workspace_id || '',
              name: p.name,
              key: p.key,
              description: p.description,
              status: p.status,
            })),
          });
        }

        if (method === 'POST' && pathname === '/api/v1/projects') {
          const cleanName = clampString(body.name, LIMITS.PROJECT_NAME_MAX);
          const cleanKey = clampString(body.key, LIMITS.PROJECT_KEY_MAX)
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '');
          if (!cleanName) return jsonResponse({ error: 'Project name is required.' }, 400);
          if (cleanKey.length < LIMITS.PROJECT_KEY_MIN || !PATTERNS.PROJECT_KEY.test(cleanKey)) {
            return jsonResponse({ error: 'Project key must be 2–10 uppercase letters or numbers.' }, 400);
          }

          const defWs = await ensureDefaultWorkspace(env.DB, agent.owner_id);
          const allowed = parseAllowedWorkspaces(agent.allowed_workspaces_json);
          let workspaceId = allowed.length > 0 ? allowed[0] : defWs.id;
          const wsInput = typeof body.workspaceId === 'string' ? body.workspaceId : typeof body.workspace === 'string' ? body.workspace : '';
          if (wsInput.trim()) {
            const foundWs = await resolveWorkspace(env.DB, agent.owner_id, wsInput);
            if (!foundWs) return jsonResponse({ error: 'Workspace not found.' }, 404);
            if (allowed.length > 0 && !allowed.includes(foundWs.id)) {
              return jsonResponse({ error: 'This agent does not have access to that workspace.' }, 403);
            }
            workspaceId = foundWs.id;
          }

          const projectId = generateId('prj');
          const cleanDesc = clampString(body.description, LIMITS.PROJECT_DESC_MAX);
          const now = new Date().toISOString();

          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO projects (id, owner_id, workspace_id, name, key, description, status, task_seq, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, 'active', 0, ?, ?)`
            ).bind(projectId, agent.owner_id, workspaceId, cleanName, cleanKey, cleanDesc, now, now),
            env.DB.prepare('UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?').bind(
              now,
              now,
              agent.id
            ),
          ]);

          await recordWebhookLog(env.DB, {
            ownerId: agent.owner_id,
            agentId: agent.id,
            agentName: agent.name,
            direction: 'inbound',
            event: 'project.created',
            endpoint: 'POST /api/v1/projects',
            httpStatus: 201,
            durationMs: Math.max(1, Date.now() - startedAt),
            payloadPreview: JSON.stringify(body).slice(0, 1800),
            success: true,
          });

          return jsonResponse(
            {
              accepted: true,
              projectId,
              workspaceId,
              key: cleanKey,
              project: {
                id: projectId,
                workspaceId,
                name: cleanName,
                key: cleanKey,
                description: cleanDesc,
                status: 'active',
              },
            },
            201
          );
        }

        const v1ProjectMatch = pathname.match(/^\/api\/v1\/projects\/([^/]+)$/);
        if (v1ProjectMatch) {
          const projectParam = decodeURIComponent(v1ProjectMatch[1]).trim();
          const existing = await env.DB.prepare(
            'SELECT * FROM projects WHERE owner_id = ? AND (id = ? OR key = ?) LIMIT 1'
          )
            .bind(agent.owner_id, projectParam, projectParam)
            .first<DbProjectRow>();

          if (!existing) {
            return jsonResponse({ error: 'Project not found.' }, 404);
          }

          if (method === 'PATCH') {
            const cleanName =
              body.name !== undefined
                ? clampString(body.name, LIMITS.PROJECT_NAME_MAX)
                : existing.name;
            if (!cleanName) return jsonResponse({ error: 'Project name is required.' }, 400);
            const cleanDesc =
              body.description !== undefined
                ? clampString(body.description, LIMITS.PROJECT_DESC_MAX)
                : existing.description;
            const nextStatus =
              typeof body.status === 'string' && VALID_PROJECT_STATUSES.has(body.status as ProjectStatus)
                ? (body.status as ProjectStatus)
                : existing.status;
            const now = new Date().toISOString();

            await env.DB.batch([
              env.DB.prepare(
                'UPDATE projects SET name = ?, description = ?, status = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
              ).bind(cleanName, cleanDesc, nextStatus, now, existing.id, agent.owner_id),
              env.DB.prepare('UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?').bind(
                now,
                now,
                agent.id
              ),
            ]);

            await recordWebhookLog(env.DB, {
              ownerId: agent.owner_id,
              agentId: agent.id,
              agentName: agent.name,
              direction: 'inbound',
              event: 'project.updated',
              endpoint: `PATCH /api/v1/projects/${existing.key}`,
              httpStatus: 200,
              durationMs: Math.max(1, Date.now() - startedAt),
              payloadPreview: JSON.stringify(body).slice(0, 1800),
              success: true,
            });

            return jsonResponse({ accepted: true, projectId: existing.id, key: existing.key });
          }

          if (method === 'DELETE') {
            const now = new Date().toISOString();
            await env.DB.batch([
              env.DB.prepare(
                'DELETE FROM task_updates WHERE owner_id = ? AND task_id IN (SELECT id FROM tasks WHERE project_id = ? AND owner_id = ?)'
              ).bind(agent.owner_id, existing.id, agent.owner_id),
              env.DB.prepare('DELETE FROM tasks WHERE project_id = ? AND owner_id = ?').bind(
                existing.id,
                agent.owner_id
              ),
              env.DB.prepare('DELETE FROM projects WHERE id = ? AND owner_id = ?').bind(
                existing.id,
                agent.owner_id
              ),
              env.DB.prepare('UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?').bind(
                now,
                now,
                agent.id
              ),
            ]);

            await recordWebhookLog(env.DB, {
              ownerId: agent.owner_id,
              agentId: agent.id,
              agentName: agent.name,
              direction: 'inbound',
              event: 'project.deleted',
              endpoint: `DELETE /api/v1/projects/${existing.key}`,
              httpStatus: 200,
              durationMs: Math.max(1, Date.now() - startedAt),
              payloadPreview: JSON.stringify({ projectId: existing.id, key: existing.key }),
              success: true,
            });

            return jsonResponse({
              accepted: true,
              deleted: true,
              projectId: existing.id,
              key: existing.key,
            });
          }
        }

        if (method === 'GET' && pathname === '/api/v1/agents') {
          await ensureDefaultWorkspace(env.DB, agent.owner_id);
          const wsParam = url.searchParams.get('workspace') || url.searchParams.get('workspaceId') || '';
          let rows: DbAgentRow[] = [];
          if (wsParam.trim()) {
            const ws = await resolveWorkspace(env.DB, agent.owner_id, wsParam);
            if (!ws) return jsonResponse({ agents: [] });
            const { results } = await env.DB.prepare(
              'SELECT * FROM agents WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT 100'
            )
              .bind(agent.owner_id, ws.id)
              .all<DbAgentRow>();
            rows = results || [];
          } else {
            const { results } = await env.DB.prepare(
              'SELECT * FROM agents WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100'
            )
              .bind(agent.owner_id)
              .all<DbAgentRow>();
            rows = results || [];
          }

          return jsonResponse({
            agents: rows.map((row) => ({
              id: row.id,
              workspaceId: row.workspace_id || '',
              name: row.name,
              role: row.role,
              description: row.description,
              webhookUrl: row.webhook_url,
              apiKeyPrefix: row.api_key_prefix,
              status: row.status,
              lastSeenAt: row.last_seen_at,
              createdAt: row.created_at,
              updatedAt: row.updated_at,
            })),
          });
        }

        if (method === 'GET' && pathname === '/api/v1/activity') {
          const limit = clampOptionalInt(url.searchParams.get('limit'), 1, 100) ?? 30;
          const { results } = await env.DB.prepare(
            `SELECT
               u.id,
               u.task_id,
               t.task_key,
               t.title AS task_title,
               u.author_type,
               u.author_name,
               u.kind,
               u.message,
               u.artifact_url,
               u.created_at
             FROM task_updates u
             INNER JOIN tasks t ON t.id = u.task_id AND t.owner_id = u.owner_id
             WHERE u.owner_id = ?
             ORDER BY u.created_at DESC
             LIMIT ?`
          )
            .bind(agent.owner_id, limit)
            .all<DbActivityRow>();

          return jsonResponse({
            activity: (results || []).map((row) => ({
              id: row.id,
              taskId: row.task_id,
              taskKey: row.task_key,
              taskTitle: row.task_title,
              authorType: row.author_type,
              authorName: row.author_name,
              kind: row.kind,
              message: row.message,
              artifactUrl: row.artifact_url,
              createdAt: row.created_at,
            })),
          });
        }

        if (method === 'GET' && pathname === '/api/v1/webhook-logs') {
          const limit = clampOptionalInt(url.searchParams.get('limit'), 1, 200) ?? 50;
          const { results } = await env.DB.prepare(
            'SELECT * FROM webhook_logs WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?'
          )
            .bind(agent.owner_id, limit)
            .all<DbWebhookLogRow>();

          return jsonResponse({
            webhookLogs: (results || []).map(mapWebhookLog),
          });
        }

        if (method === 'GET' && pathname === '/api/v1/export') {
          const [projRes, agentRes, taskRes, updRes, logRes] = await env.DB.batch([
            env.DB.prepare('SELECT * FROM projects WHERE owner_id = ? ORDER BY created_at DESC').bind(agent.owner_id),
            env.DB.prepare('SELECT * FROM agents WHERE owner_id = ? ORDER BY created_at DESC').bind(agent.owner_id),
            env.DB.prepare('SELECT * FROM tasks WHERE owner_id = ? ORDER BY updated_at DESC').bind(agent.owner_id),
            env.DB.prepare('SELECT * FROM task_updates WHERE owner_id = ? ORDER BY created_at DESC').bind(agent.owner_id),
            env.DB.prepare('SELECT * FROM webhook_logs WHERE owner_id = ? ORDER BY created_at DESC').bind(agent.owner_id),
          ]);

          const safeAgents = ((agentRes.results || []) as unknown as DbAgentRow[]).map((row) => ({
            id: row.id,
            ownerId: row.owner_id,
            name: row.name,
            role: row.role,
            description: row.description,
            webhookUrl: row.webhook_url,
            apiKeyPrefix: row.api_key_prefix,
            status: row.status,
            lastSeenAt: row.last_seen_at,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          }));

          return jsonResponse({
            exportedAt: new Date().toISOString(),
            projects: ((projRes.results || []) as unknown as DbProjectRow[]).map(mapProject),
            agents: safeAgents,
            tasks: ((taskRes.results || []) as unknown as DbTaskRow[]).map(mapTask),
            taskUpdates: ((updRes.results || []) as unknown as DbTaskUpdateRow[]).map(mapTaskUpdate),
            webhookLogs: ((logRes.results || []) as unknown as DbWebhookLogRow[]).map(mapWebhookLog),
          });
        }

        if (method === 'GET' && pathname === '/api/v1/for-me') {
          const conditions = ["owner_id = ?", "assignee_type = 'human'"];
          const binds: unknown[] = [agent.owner_id];

          const allowed = parseAllowedWorkspaces(agent.allowed_workspaces_json);
          const wsParam = url.searchParams.get('workspace') || url.searchParams.get('workspaceId') || '';
          if (wsParam.trim()) {
            const ws = await resolveWorkspace(env.DB, agent.owner_id, wsParam);
            if (!ws || (allowed.length > 0 && !allowed.includes(ws.id))) {
              return jsonResponse({ count: 0, tasks: [] });
            }
            conditions.push('project_id IN (SELECT id FROM projects WHERE owner_id = ? AND workspace_id = ?)');
            binds.push(agent.owner_id, ws.id);
          } else if (allowed.length > 0) {
            const placeholders = allowed.map(() => '?').join(', ');
            conditions.push(`project_id IN (SELECT id FROM projects WHERE owner_id = ? AND workspace_id IN (${placeholders}))`);
            binds.push(agent.owner_id, ...allowed);
          }
          const projectId = url.searchParams.get('projectId');
          if (projectId) {
            conditions.push('project_id = ?');
            binds.push(projectId);
          }
          const status = url.searchParams.get('status');
          if (status && VALID_TASK_STATUSES.has(status as TaskStatus)) {
            conditions.push('status = ?');
            binds.push(status);
          }
          const queryParam = (url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 100);
          if (queryParam) {
            conditions.push(
              '(INSTR(LOWER(title), ?) > 0 OR INSTR(LOWER(description), ?) > 0 OR INSTR(LOWER(guide_md), ?) > 0 OR INSTR(LOWER(task_key), ?) > 0 OR INSTR(LOWER(tags_json), ?) > 0)'
            );
            binds.push(queryParam, queryParam, queryParam, queryParam, queryParam);
          }

          const { results } = await env.DB.prepare(
            `SELECT * FROM tasks WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC LIMIT 200`
          )
            .bind(...binds)
            .all<DbTaskRow>();

          const tasks = (results || []).map(mapTask);
          return jsonResponse({
            count: tasks.length,
            tasks,
          });
        }

        if (method === 'POST' && pathname === '/api/v1/for-me') {
          const projectIdOrKey = typeof body.projectId === 'string' ? body.projectId.trim() : '';
          if (!projectIdOrKey) {
            return jsonResponse({ error: 'projectId or project key is required.' }, 400);
          }
          const priority =
            typeof body.priority === 'string' && VALID_PRIORITIES.has(body.priority as TaskPriority)
              ? (body.priority as TaskPriority)
              : 'medium';
          const status =
            typeof body.status === 'string' && VALID_TASK_STATUSES.has(body.status as TaskStatus)
              ? (body.status as TaskStatus)
              : 'backlog';
          const dueDate =
            typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate.trim())
              ? body.dueDate.trim()
              : '';
          const guideMd = sanitizeGuideMd(body.guideMd);

          const cfg = await getConfigMap(env.DB);
          const ownerName = cfg.get('owner_name') || 'Workspace Owner';

          const created = await createTaskAtomic(env.DB, agent.owner_id, projectIdOrKey, {
            title: String(body.title || ''),
            description: typeof body.description === 'string' ? body.description : '',
            status,
            priority,
            assigneeType: 'human',
            assigneeId: agent.owner_id,
            assigneeName: ownerName,
            dueDate,
            subtasks: Array.isArray(body.subtasks) ? (body.subtasks as SubtaskItem[]) : [],
            tags: Array.isArray(body.tags) ? sanitizeTags(body.tags) : [],
            guideMd,
          });
          if (!created.ok) {
            return jsonResponse({ error: created.error }, created.status);
          }

          const now = new Date().toISOString();
          const updateNote = guideMd
            ? `Queued human work via POST /api/v1/for-me (Markdown guide attached, ${guideMd.length} chars).`
            : 'Queued human work via POST /api/v1/for-me.';

          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO task_updates
                (id, owner_id, task_id, author_type, author_id, author_name, kind, message, artifact_url, created_at)
               VALUES (?, ?, ?, 'agent', ?, ?, 'comment', ?, '', ?)`
            ).bind(
              generateId('upd'),
              agent.owner_id,
              created.taskId,
              agent.id,
              agent.name,
              updateNote,
              now
            ),
            env.DB.prepare('UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?').bind(
              now,
              now,
              agent.id
            ),
          ]);

          await recordWebhookLog(env.DB, {
            ownerId: agent.owner_id,
            agentId: agent.id,
            agentName: agent.name,
            direction: 'inbound',
            event: 'task.for_human',
            endpoint: 'POST /api/v1/for-me',
            httpStatus: 201,
            durationMs: Math.max(1, Date.now() - startedAt),
            payloadPreview: JSON.stringify(body).slice(0, 1800),
            success: true,
          });

          return jsonResponse(
            { accepted: true, taskId: created.taskId, taskKey: created.taskKey },
            201
          );
        }

        if (method === 'GET' && pathname === '/api/v1/tasks') {
          const conditions = ['owner_id = ?'];
          const binds: unknown[] = [agent.owner_id];

          if (url.searchParams.get('assignedToMe') === 'true') {
            conditions.push("assignee_type = 'agent' AND assignee_id = ?");
            binds.push(agent.id);
          }
          const allowed = parseAllowedWorkspaces(agent.allowed_workspaces_json);
          const wsParam = url.searchParams.get('workspace') || url.searchParams.get('workspaceId') || '';
          if (wsParam.trim()) {
            const ws = await resolveWorkspace(env.DB, agent.owner_id, wsParam);
            if (!ws || (allowed.length > 0 && !allowed.includes(ws.id))) {
              return jsonResponse({ count: 0, tasks: [] });
            }
            conditions.push('project_id IN (SELECT id FROM projects WHERE owner_id = ? AND workspace_id = ?)');
            binds.push(agent.owner_id, ws.id);
          } else if (allowed.length > 0) {
            const placeholders = allowed.map(() => '?').join(', ');
            conditions.push(`project_id IN (SELECT id FROM projects WHERE owner_id = ? AND workspace_id IN (${placeholders}))`);
            binds.push(agent.owner_id, ...allowed);
          }
          const projectId = url.searchParams.get('projectId');
          if (projectId) {
            conditions.push('project_id = ?');
            binds.push(projectId);
          }
          const status = url.searchParams.get('status');
          if (status && VALID_TASK_STATUSES.has(status as TaskStatus)) {
            conditions.push('status = ?');
            binds.push(status);
          }
          const blockedParam = url.searchParams.get('blocked');
          if (blockedParam === 'true') {
            conditions.push('blocked = 1');
          } else if (blockedParam === 'false') {
            conditions.push('blocked = 0');
          }
          const tagParam = (url.searchParams.get('tag') || '')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9\-_]/g, '')
            .slice(0, MAX_TAG_LENGTH);
          if (tagParam) {
            conditions.push('EXISTS (SELECT 1 FROM json_each(tasks.tags_json) WHERE value = ?)');
            binds.push(tagParam);
          }
          const queryParam = (url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 100);
          if (queryParam) {
            conditions.push(
              '(INSTR(LOWER(title), ?) > 0 OR INSTR(LOWER(description), ?) > 0 OR INSTR(LOWER(task_key), ?) > 0 OR INSTR(LOWER(assignee_name), ?) > 0 OR INSTR(LOWER(tags_json), ?) > 0)'
            );
            binds.push(queryParam, queryParam, queryParam, queryParam, queryParam);
          }

          const { results } = await env.DB.prepare(
            `SELECT * FROM tasks WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC LIMIT 200`
          )
            .bind(...binds)
            .all<DbTaskRow>();

          const tasks = (results || []).map(mapTask);
          return jsonResponse({
            agent: { id: agent.id, name: agent.name },
            count: tasks.length,
            tasks,
          });
        }

        if (method === 'POST' && pathname === '/api/v1/tasks') {
          const projectIdOrKey = typeof body.projectId === 'string' ? body.projectId.trim() : '';
          if (!projectIdOrKey) {
            return jsonResponse({ error: 'projectId or project key is required.' }, 400);
          }
          const priority =
            typeof body.priority === 'string' && VALID_PRIORITIES.has(body.priority as TaskPriority)
              ? (body.priority as TaskPriority)
              : 'medium';
          const status =
            typeof body.status === 'string' && VALID_TASK_STATUSES.has(body.status as TaskStatus)
              ? (body.status as TaskStatus)
              : 'backlog';
          const dueDate =
            typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate.trim())
              ? body.dueDate.trim()
              : '';

          const forHuman = body.forHuman === true || body.assigneeType === 'human';
          let assigneeType: ActorType =
            typeof body.assigneeType === 'string' && VALID_ACTOR_TYPES.has(body.assigneeType as ActorType)
              ? (body.assigneeType as ActorType)
              : 'agent';
          let assigneeId =
            body.assigneeId !== undefined
              ? clampString(body.assigneeId, LIMITS.ID_MAX) || agent.id
              : agent.id;
          let assigneeName =
            body.assigneeName !== undefined
              ? clampString(body.assigneeName, LIMITS.AGENT_NAME_MAX) || agent.name
              : agent.name;

          if (forHuman) {
            const cfg = await getConfigMap(env.DB);
            const ownerName = cfg.get('owner_name') || 'Workspace Owner';
            assigneeType = 'human';
            assigneeId = agent.owner_id;
            assigneeName = ownerName;
          }

          const created = await createTaskAtomic(env.DB, agent.owner_id, projectIdOrKey, {
            title: String(body.title || ''),
            description: typeof body.description === 'string' ? body.description : '',
            status,
            priority,
            assigneeType,
            assigneeId,
            assigneeName,
            dueDate,
            subtasks: Array.isArray(body.subtasks) ? (body.subtasks as SubtaskItem[]) : [],
            tags: Array.isArray(body.tags) ? sanitizeTags(body.tags) : [],
            guideMd: sanitizeGuideMd(body.guideMd),
          });
          if (!created.ok) {
            return jsonResponse({ error: created.error }, created.status);
          }

          const now = new Date().toISOString();
          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO task_updates
                (id, owner_id, task_id, author_type, author_id, author_name, kind, message, artifact_url, created_at)
               VALUES (?, ?, ?, 'agent', ?, ?, 'comment', ?, '', ?)`
            ).bind(
              generateId('upd'),
              agent.owner_id,
              created.taskId,
              agent.id,
              agent.name,
              'Created via Agent REST API (POST /api/v1/tasks).',
              now
            ),
            env.DB.prepare('UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?').bind(
              now,
              now,
              agent.id
            ),
          ]);

          await recordWebhookLog(env.DB, {
            ownerId: agent.owner_id,
            agentId: agent.id,
            agentName: agent.name,
            direction: 'inbound',
            event: 'task.created',
            endpoint: 'POST /api/v1/tasks',
            httpStatus: 201,
            durationMs: Math.max(1, Date.now() - startedAt),
            payloadPreview: JSON.stringify(body).slice(0, 1800),
            success: true,
          });

          return jsonResponse(
            { accepted: true, taskId: created.taskId, taskKey: created.taskKey },
            201
          );
        }

        if (method === 'POST' && pathname === '/api/v1/tasks/claim') {
          const includeUnassigned = body.includeUnassigned === true;
          const projectIdOrKey = typeof body.projectId === 'string' ? body.projectId.trim() : '';
          const now = new Date().toISOString();

          const whereParts = ["owner_id = ?", "status = 'backlog'"];
          const subBinds: unknown[] = [agent.owner_id];

          if (!includeUnassigned) {
            whereParts.push("assignee_type = 'agent' AND assignee_id = ?");
            subBinds.push(agent.id);
          }
          if (projectIdOrKey) {
            whereParts.push(
              '(project_id = ? OR project_id IN (SELECT id FROM projects WHERE owner_id = ? AND key = ?))'
            );
            subBinds.push(projectIdOrKey, agent.owner_id, projectIdOrKey);
          }

          const claimedRow = await env.DB.prepare(
            `UPDATE tasks
             SET status = 'in_progress',
                 assignee_type = 'agent',
                 assignee_id = ?,
                 assignee_name = ?,
                 updated_at = ?
             WHERE id = (
               SELECT id FROM tasks
               WHERE ${whereParts.join(' AND ')}
               ORDER BY
                 CASE priority
                   WHEN 'urgent' THEN 1
                   WHEN 'high' THEN 2
                   WHEN 'medium' THEN 3
                   ELSE 4
                 END ASC,
                 created_at ASC
               LIMIT 1
             )
             RETURNING *`
          )
            .bind(agent.id, agent.name, now, ...subBinds)
            .first<DbTaskRow>();

          if (!claimedRow) {
            return jsonResponse({ claimed: false, task: null });
          }

          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO task_updates
                (id, owner_id, task_id, author_type, author_id, author_name, kind, message, artifact_url, created_at)
               VALUES (?, ?, ?, 'agent', ?, ?, 'status_change', ?, '', ?)`
            ).bind(
              generateId('upd'),
              agent.owner_id,
              claimedRow.id,
              agent.id,
              agent.name,
              `Claimed by ${agent.name} via POST /api/v1/tasks/claim (backlog -> in_progress).`,
              now
            ),
            env.DB.prepare('UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?').bind(
              now,
              now,
              agent.id
            ),
          ]);

          await recordWebhookLog(env.DB, {
            ownerId: agent.owner_id,
            agentId: agent.id,
            agentName: agent.name,
            direction: 'inbound',
            event: 'task.claimed',
            endpoint: 'POST /api/v1/tasks/claim',
            httpStatus: 200,
            durationMs: Math.max(1, Date.now() - startedAt),
            payloadPreview: JSON.stringify({ ...body, claimedTaskKey: claimedRow.task_key }).slice(0, 1800),
            success: true,
          });

          return jsonResponse({ claimed: true, task: mapTask(claimedRow) });
        }

        const taskUpdatesMatch = pathname.match(/^\/api\/v1\/tasks\/([^/]+)\/updates$/);
        if (method === 'POST' && taskUpdatesMatch) {
          const taskParam = decodeURIComponent(taskUpdatesMatch[1]).trim();
          const task = await env.DB.prepare(
            'SELECT * FROM tasks WHERE owner_id = ? AND (id = ? OR task_key = ?) LIMIT 1'
          )
            .bind(agent.owner_id, taskParam, taskParam)
            .first<DbTaskRow>();

          if (!task) {
            return jsonResponse({ error: 'Task not found.' }, 404);
          }

          const message = clampString(body.message, LIMITS.UPDATE_MESSAGE_MAX);
          if (!message) {
            return jsonResponse({ error: 'message is required.' }, 400);
          }
          const kind =
            typeof body.kind === 'string' && VALID_UPDATE_KINDS.has(body.kind as UpdateKind)
              ? (body.kind as UpdateKind)
              : 'comment';
          const artifactUrl = sanitizeOptionalUrl(body.artifactUrl);
          const now = new Date().toISOString();

          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO task_updates
                (id, owner_id, task_id, author_type, author_id, author_name, kind, message, artifact_url, created_at)
               VALUES (?, ?, ?, 'agent', ?, ?, ?, ?, ?, ?)`
            ).bind(
              generateId('upd'),
              agent.owner_id,
              task.id,
              agent.id,
              agent.name,
              kind,
              message,
              artifactUrl,
              now
            ),
            env.DB.prepare('UPDATE tasks SET updated_at = ? WHERE id = ?').bind(now, task.id),
            env.DB.prepare('UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?').bind(
              now,
              now,
              agent.id
            ),
          ]);

          await recordWebhookLog(env.DB, {
            ownerId: agent.owner_id,
            agentId: agent.id,
            agentName: agent.name,
            direction: 'inbound',
            event: `task.${kind}`,
            endpoint: `POST /api/v1/tasks/${task.task_key}/updates`,
            httpStatus: 201,
            durationMs: Math.max(1, Date.now() - startedAt),
            payloadPreview: JSON.stringify(body).slice(0, 1800),
            success: true,
          });

          return jsonResponse({ accepted: true, taskId: task.id, taskKey: task.task_key }, 201);
        }

        const taskItemMatch = pathname.match(/^\/api\/v1\/tasks\/([^/]+)$/);
        if (taskItemMatch) {
          const taskParam = decodeURIComponent(taskItemMatch[1]).trim();
          const task = await env.DB.prepare(
            'SELECT * FROM tasks WHERE owner_id = ? AND (id = ? OR task_key = ?) LIMIT 1'
          )
            .bind(agent.owner_id, taskParam, taskParam)
            .first<DbTaskRow>();

          if (!task) {
            return jsonResponse({ error: 'Task not found.' }, 404);
          }

          if (method === 'PATCH') {
            const title =
              body.title !== undefined
                ? clampString(body.title, LIMITS.TASK_TITLE_MAX)
                : undefined;
            if (body.title !== undefined && !title) {
              return jsonResponse({ error: 'Task title cannot be empty.' }, 400);
            }
            const description =
              body.description !== undefined
                ? clampString(body.description, LIMITS.TASK_DESC_MAX)
                : undefined;
            const status =
              typeof body.status === 'string' && VALID_TASK_STATUSES.has(body.status as TaskStatus)
                ? (body.status as TaskStatus)
                : undefined;
            const priority =
              typeof body.priority === 'string' && VALID_PRIORITIES.has(body.priority as TaskPriority)
                ? (body.priority as TaskPriority)
                : undefined;
            const assigneeType =
              typeof body.assigneeType === 'string' && VALID_ACTOR_TYPES.has(body.assigneeType as ActorType)
                ? (body.assigneeType as ActorType)
                : undefined;
            const assigneeId =
              body.assigneeId !== undefined
                ? clampString(body.assigneeId, LIMITS.ID_MAX)
                : undefined;
            const assigneeName =
              body.assigneeName !== undefined
                ? clampString(body.assigneeName, LIMITS.AGENT_NAME_MAX)
                : undefined;
            const progress = clampOptionalInt(body.progress, 0, 100);
            const blocked = typeof body.blocked === 'boolean' ? body.blocked : undefined;
            const blockerReason =
              typeof body.blockerReason === 'string'
                ? body.blockerReason.trim().slice(0, LIMITS.TASK_BLOCKER_MAX)
                : undefined;
            const dueDate =
              body.dueDate !== undefined
                ? clampString(body.dueDate, LIMITS.TASK_DUE_MAX)
                : undefined;
            const subtasks = Array.isArray(body.subtasks)
              ? sanitizeSubtasks(body.subtasks)
              : undefined;
            const tags = Array.isArray(body.tags) ? sanitizeTags(body.tags) : undefined;
            const guideMd =
              body.guideMd !== undefined ? sanitizeGuideMd(body.guideMd) : undefined;
            const note =
              typeof body.note === 'string'
                ? body.note.trim().slice(0, LIMITS.UPDATE_MESSAGE_MAX)
                : undefined;
            const artifactUrl = sanitizeOptionalUrl(body.artifactUrl);

            if (
              title === undefined &&
              description === undefined &&
              status === undefined &&
              priority === undefined &&
              assigneeType === undefined &&
              assigneeId === undefined &&
              assigneeName === undefined &&
              progress === undefined &&
              blocked === undefined &&
              blockerReason === undefined &&
              dueDate === undefined &&
              subtasks === undefined &&
              tags === undefined &&
              guideMd === undefined &&
              !note
            ) {
              return jsonResponse(
                {
                  error:
                    'Provide at least one updatable field (title, description, status, priority, assigneeType, assigneeId, assigneeName, progress, blocked, blockerReason, dueDate, subtasks, tags, guideMd, note).',
                },
                400
              );
            }

            const now = new Date().toISOString();
            const statements: D1PreparedStatement[] = [
              env.DB.prepare(
                `UPDATE tasks
                 SET title = ?, description = ?, status = ?, priority = ?,
                     assignee_type = ?, assignee_id = ?, assignee_name = ?,
                     progress = ?, blocked = ?, blocker_reason = ?, due_date = ?,
                     subtasks_json = ?, tags_json = ?, guide_md = ?, updated_at = ?
                 WHERE id = ? AND owner_id = ?`
              ).bind(
                title ?? task.title,
                description ?? task.description,
                status ?? task.status,
                priority ?? task.priority,
                assigneeType ?? task.assignee_type,
                assigneeId ?? task.assignee_id,
                assigneeName ?? task.assignee_name,
                progress ?? task.progress,
                blocked !== undefined ? (blocked ? 1 : 0) : task.blocked,
                blockerReason !== undefined ? blockerReason : task.blocker_reason,
                dueDate ?? task.due_date,
                subtasks !== undefined ? JSON.stringify(subtasks) : task.subtasks_json,
                tags !== undefined ? JSON.stringify(tags) : (task.tags_json || '[]'),
                guideMd !== undefined ? guideMd : (task.guide_md || ''),
                now,
                task.id,
                agent.owner_id
              ),
              env.DB.prepare('UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?').bind(
                now,
                now,
                agent.id
              ),
            ];

            if (note) {
              const kind: UpdateKind = blocked ? 'blocker' : status ? 'status_change' : 'progress';
              statements.push(
                env.DB.prepare(
                  `INSERT INTO task_updates
                    (id, owner_id, task_id, author_type, author_id, author_name, kind, message, artifact_url, created_at)
                   VALUES (?, ?, ?, 'agent', ?, ?, ?, ?, ?, ?)`
                ).bind(
                  generateId('upd'),
                  agent.owner_id,
                  task.id,
                  agent.id,
                  agent.name,
                  kind,
                  note,
                  artifactUrl,
                  now
                )
              );
            }

            await env.DB.batch(statements);
            await recordWebhookLog(env.DB, {
              ownerId: agent.owner_id,
              agentId: agent.id,
              agentName: agent.name,
              direction: 'inbound',
              event: status ? 'task.status' : 'task.updated',
              endpoint: `PATCH /api/v1/tasks/${task.task_key}`,
              httpStatus: 200,
              durationMs: Math.max(1, Date.now() - startedAt),
              payloadPreview: JSON.stringify(body).slice(0, 1800),
              success: true,
            });

            return jsonResponse({ accepted: true, taskId: task.id, taskKey: task.task_key });
          }

          if (method === 'DELETE') {
            const now = new Date().toISOString();
            await env.DB.batch([
              env.DB.prepare('DELETE FROM task_updates WHERE task_id = ? AND owner_id = ?').bind(
                task.id,
                agent.owner_id
              ),
              env.DB.prepare('DELETE FROM tasks WHERE id = ? AND owner_id = ?').bind(
                task.id,
                agent.owner_id
              ),
              env.DB.prepare('UPDATE agents SET last_seen_at = ?, updated_at = ? WHERE id = ?').bind(
                now,
                now,
                agent.id
              ),
            ]);

            await recordWebhookLog(env.DB, {
              ownerId: agent.owner_id,
              agentId: agent.id,
              agentName: agent.name,
              direction: 'inbound',
              event: 'task.deleted',
              endpoint: `DELETE /api/v1/tasks/${task.task_key}`,
              httpStatus: 200,
              durationMs: Math.max(1, Date.now() - startedAt),
              payloadPreview: JSON.stringify({ taskId: task.id, taskKey: task.task_key }),
              success: true,
            });

            return jsonResponse({
              accepted: true,
              deleted: true,
              taskId: task.id,
              taskKey: task.task_key,
            });
          }
        }

        if (method === 'POST' && pathname === '/api/v1/webhooks/inbound') {
          const result = await processInboundWebhook(
            env.DB,
            agent,
            body,
            'POST /api/v1/webhooks/inbound',
            startedAt
          );
          if (!result.ok) {
            return jsonResponse({ error: result.error }, result.status);
          }
          return jsonResponse({ accepted: true, taskId: result.taskId, taskKey: result.taskKey });
        }

        return jsonResponse({ error: 'Unknown Agent API endpoint.' }, 404);
      }

      // ---------------------------------------------------------------------
      // Owner-Authenticated Workspace & Webhook Console Routes
      // ---------------------------------------------------------------------
      const owner = await getAuthenticatedOwner(request, env.DB);
      if (!owner) {
        return jsonResponse({ error: 'Authentication required.' }, 401);
      }

      if (method === 'GET' && pathname === '/api/workspace/snapshot') {
        await ensureDefaultWorkspace(env.DB, owner.uid);
        const [wsRes, projRes, agentRes, taskRes, logRes] = await env.DB.batch([
          env.DB.prepare('SELECT * FROM workspaces WHERE owner_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 50').bind(owner.uid),
          env.DB.prepare('SELECT * FROM projects WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100').bind(owner.uid),
          env.DB.prepare('SELECT * FROM agents WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100').bind(owner.uid),
          env.DB.prepare('SELECT * FROM tasks WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 500').bind(owner.uid),
          env.DB.prepare('SELECT * FROM webhook_logs WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100').bind(owner.uid),
        ]);

        return jsonResponse({
          workspaces: ((wsRes.results || []) as unknown as DbWorkspaceRow[]).map(mapWorkspace),
          projects: ((projRes.results || []) as unknown as DbProjectRow[]).map(mapProject),
          agents: ((agentRes.results || []) as unknown as DbAgentRow[]).map((row) => mapAgent(row, true)),
          tasks: ((taskRes.results || []) as unknown as DbTaskRow[]).map(mapTask),
          webhookLogs: ((logRes.results || []) as unknown as DbWebhookLogRow[]).map(mapWebhookLog),
        });
      }

      // --- Workspaces CRUD ---
      if (method === 'GET' && pathname === '/api/workspace/workspaces') {
        await ensureDefaultWorkspace(env.DB, owner.uid);
        const { results } = await env.DB.prepare(
          'SELECT * FROM workspaces WHERE owner_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 50'
        )
          .bind(owner.uid)
          .all<DbWorkspaceRow>();
        return jsonResponse({ workspaces: (results || []).map(mapWorkspace) });
      }

      if (method === 'POST' && pathname === '/api/workspace/workspaces') {
        const { body } = await readJsonBody(request);
        const cleanName = clampString(body.name, 60);
        if (!cleanName) return jsonResponse({ error: 'Workspace name is required.' }, 400);
        const slug = slugifyWorkspace(typeof body.slug === 'string' && body.slug.trim() ? body.slug : cleanName);
        const dup = await env.DB.prepare('SELECT id FROM workspaces WHERE owner_id = ? AND slug = ? LIMIT 1')
          .bind(owner.uid, slug)
          .first();
        if (dup) return jsonResponse({ error: `Workspace "${slug}" already exists.` }, 409);

        const workspaceId = generateId('ws');
        const cleanDesc = clampString(body.description, 240);
        const color =
          typeof body.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.color.trim())
            ? body.color.trim()
            : '#2563EB';
        const now = new Date().toISOString();
        await env.DB.prepare(
          `INSERT INTO workspaces (id, owner_id, name, slug, description, color, is_default, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
        )
          .bind(workspaceId, owner.uid, cleanName, slug, cleanDesc, color, now, now)
          .run();

        return jsonResponse({ workspaceId, slug }, 201);
      }

      const wsMatch = pathname.match(/^\/api\/workspace\/workspaces\/([^/]+)$/);
      if (wsMatch) {
        const wsId = decodeURIComponent(wsMatch[1]);
        const existing = await env.DB.prepare('SELECT * FROM workspaces WHERE id = ? AND owner_id = ? LIMIT 1')
          .bind(wsId, owner.uid)
          .first<DbWorkspaceRow>();
        if (!existing) return jsonResponse({ error: 'Workspace not found.' }, 404);

        if (method === 'PATCH') {
          const { body } = await readJsonBody(request);
          const cleanName = body.name !== undefined ? clampString(body.name, 60) : existing.name;
          if (!cleanName) return jsonResponse({ error: 'Workspace name is required.' }, 400);
          const cleanDesc = body.description !== undefined ? clampString(body.description, 240) : existing.description;
          const color =
            typeof body.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.color.trim())
              ? body.color.trim()
              : existing.color;
          await env.DB.prepare(
            'UPDATE workspaces SET name = ?, description = ?, color = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
          )
            .bind(cleanName, cleanDesc, color, new Date().toISOString(), wsId, owner.uid)
            .run();
          return jsonResponse({ ok: true });
        }

        if (method === 'DELETE') {
          const allWs = await env.DB.prepare(
            'SELECT * FROM workspaces WHERE owner_id = ? ORDER BY is_default DESC, created_at ASC'
          )
            .bind(owner.uid)
            .all<DbWorkspaceRow>();
          const list = allWs.results || [];
          if (list.length <= 1) {
            return jsonResponse({ error: 'Cannot delete the last remaining workspace.' }, 400);
          }
          const fallback = list.find((w) => w.id !== wsId)!;
          await env.DB.batch([
            env.DB.prepare('UPDATE projects SET workspace_id = ? WHERE owner_id = ? AND workspace_id = ?').bind(
              fallback.id,
              owner.uid,
              wsId
            ),
            env.DB.prepare('UPDATE agents SET workspace_id = ? WHERE owner_id = ? AND workspace_id = ?').bind(
              fallback.id,
              owner.uid,
              wsId
            ),
            ...(existing.is_default
              ? [env.DB.prepare('UPDATE workspaces SET is_default = 1 WHERE id = ? AND owner_id = ?').bind(fallback.id, owner.uid)]
              : []),
            env.DB.prepare('DELETE FROM workspaces WHERE id = ? AND owner_id = ?').bind(wsId, owner.uid),
          ]);
          return jsonResponse({ ok: true, reassignedTo: fallback.id });
        }
      }

      if (method === 'GET' && pathname === '/api/workspace/activity') {
        const { results } = await env.DB.prepare(
          `SELECT
             u.id,
             u.task_id,
             t.task_key,
             t.title AS task_title,
             u.author_type,
             u.author_name,
             u.kind,
             u.message,
             u.artifact_url,
             u.created_at
           FROM task_updates u
           INNER JOIN tasks t ON t.id = u.task_id AND t.owner_id = u.owner_id
           WHERE u.owner_id = ?
           ORDER BY u.created_at DESC
           LIMIT 30`
        )
          .bind(owner.uid)
          .all<DbActivityRow>();

        return jsonResponse({
          activity: (results || []).map((row) => ({
            id: row.id,
            taskId: row.task_id,
            taskKey: row.task_key,
            taskTitle: row.task_title,
            authorType: row.author_type,
            authorName: row.author_name,
            kind: row.kind,
            message: row.message,
            artifactUrl: row.artifact_url,
            createdAt: row.created_at,
          })),
        });
      }

      if (method === 'GET' && pathname === '/api/workspace/export') {
        const [projRes, agentRes, taskRes, updRes, logRes] = await env.DB.batch([
          env.DB.prepare('SELECT * FROM projects WHERE owner_id = ? ORDER BY created_at DESC').bind(owner.uid),
          env.DB.prepare('SELECT * FROM agents WHERE owner_id = ? ORDER BY created_at DESC').bind(owner.uid),
          env.DB.prepare('SELECT * FROM tasks WHERE owner_id = ? ORDER BY updated_at DESC').bind(owner.uid),
          env.DB.prepare('SELECT * FROM task_updates WHERE owner_id = ? ORDER BY created_at DESC').bind(owner.uid),
          env.DB.prepare('SELECT * FROM webhook_logs WHERE owner_id = ? ORDER BY created_at DESC').bind(owner.uid),
        ]);

        const safeAgents = ((agentRes.results || []) as unknown as DbAgentRow[]).map((row) => ({
          id: row.id,
          ownerId: row.owner_id,
          name: row.name,
          role: row.role,
          description: row.description,
          webhookUrl: row.webhook_url,
          apiKeyPrefix: row.api_key_prefix,
          status: row.status,
          lastSeenAt: row.last_seen_at,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        }));

        return jsonResponse({
          exportedAt: new Date().toISOString(),
          projects: ((projRes.results || []) as unknown as DbProjectRow[]).map(mapProject),
          agents: safeAgents,
          tasks: ((taskRes.results || []) as unknown as DbTaskRow[]).map(mapTask),
          taskUpdates: ((updRes.results || []) as unknown as DbTaskUpdateRow[]).map(mapTaskUpdate),
          webhookLogs: ((logRes.results || []) as unknown as DbWebhookLogRow[]).map(mapWebhookLog),
        });
      }

      // --- Projects CRUD ---
      if (method === 'POST' && pathname === '/api/workspace/projects') {
        const { body } = await readJsonBody(request);
        const cleanName = clampString(body.name, LIMITS.PROJECT_NAME_MAX);
        const cleanKey = clampString(body.key, LIMITS.PROJECT_KEY_MAX)
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '');
        if (!cleanName) return jsonResponse({ error: 'Project name is required.' }, 400);
        if (cleanKey.length < LIMITS.PROJECT_KEY_MIN || !PATTERNS.PROJECT_KEY.test(cleanKey)) {
          return jsonResponse({ error: 'Project key must be 2–10 uppercase letters or numbers.' }, 400);
        }

        const defWs = await ensureDefaultWorkspace(env.DB, owner.uid);
        let workspaceId = defWs.id;
        if (typeof body.workspaceId === 'string' && body.workspaceId.trim()) {
          const found = await resolveWorkspace(env.DB, owner.uid, body.workspaceId);
          if (found) workspaceId = found.id;
        }

        const projectId = generateId('prj');
        const now = new Date().toISOString();
        await env.DB.prepare(
          `INSERT INTO projects (id, owner_id, workspace_id, name, key, description, status, task_seq, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'active', 0, ?, ?)`
        )
          .bind(
            projectId,
            owner.uid,
            workspaceId,
            cleanName,
            cleanKey,
            clampString(body.description, LIMITS.PROJECT_DESC_MAX),
            now,
            now
          )
          .run();

        return jsonResponse({ projectId, workspaceId }, 201);
      }

      const projectMatch = pathname.match(/^\/api\/workspace\/projects\/([^/]+)$/);
      if (projectMatch) {
        const projectId = decodeURIComponent(projectMatch[1]);
        if (method === 'PATCH') {
          const existing = await env.DB.prepare(
            'SELECT * FROM projects WHERE id = ? AND owner_id = ? LIMIT 1'
          )
            .bind(projectId, owner.uid)
            .first<DbProjectRow>();
          if (!existing) return jsonResponse({ error: 'Project not found.' }, 404);
          if (existing.status === 'archived') {
            return jsonResponse({ error: 'Archived projects are read-only.' }, 400);
          }
          const { body } = await readJsonBody(request);
          const cleanName = clampString(body.name, LIMITS.PROJECT_NAME_MAX);
          if (!cleanName) return jsonResponse({ error: 'Project name is required.' }, 400);
          const nextStatus =
            typeof body.status === 'string' && VALID_PROJECT_STATUSES.has(body.status as ProjectStatus)
              ? (body.status as ProjectStatus)
              : existing.status;

          let nextWorkspaceId = existing.workspace_id;
          if (typeof body.workspaceId === 'string' && body.workspaceId.trim()) {
            const found = await resolveWorkspace(env.DB, owner.uid, body.workspaceId);
            if (found) nextWorkspaceId = found.id;
          }

          await env.DB.prepare(
            'UPDATE projects SET workspace_id = ?, name = ?, description = ?, status = ?, updated_at = ? WHERE id = ? AND owner_id = ?'
          )
            .bind(
              nextWorkspaceId,
              cleanName,
              clampString(body.description, LIMITS.PROJECT_DESC_MAX),
              nextStatus,
              new Date().toISOString(),
              projectId,
              owner.uid
            )
            .run();
          return jsonResponse({ ok: true });
        }

        if (method === 'DELETE') {
          await env.DB.batch([
            env.DB.prepare(
              'DELETE FROM task_updates WHERE owner_id = ? AND task_id IN (SELECT id FROM tasks WHERE project_id = ? AND owner_id = ?)'
            ).bind(owner.uid, projectId, owner.uid),
            env.DB.prepare('DELETE FROM tasks WHERE project_id = ? AND owner_id = ?').bind(
              projectId,
              owner.uid
            ),
            env.DB.prepare('DELETE FROM projects WHERE id = ? AND owner_id = ?').bind(
              projectId,
              owner.uid
            ),
          ]);
          return jsonResponse({ ok: true });
        }
      }

      // --- Agents CRUD ---
      if (method === 'POST' && pathname === '/api/workspace/agents') {
        const { body } = await readJsonBody(request);
        const cleanName = clampString(body.name, LIMITS.AGENT_NAME_MAX);
        const cleanRole = clampString(body.role, LIMITS.AGENT_ROLE_MAX);
        if (!cleanName) return jsonResponse({ error: 'Agent name is required.' }, 400);
        if (!cleanRole) return jsonResponse({ error: 'Agent role is required.' }, 400);

        const rawWebhook = typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
        const cleanWebhook = sanitizeOptionalUrl(rawWebhook);
        if (rawWebhook && !cleanWebhook) {
          return jsonResponse({ error: 'Webhook URL must start with http:// or https://' }, 400);
        }

        const defWs = await ensureDefaultWorkspace(env.DB, owner.uid);
        let workspaceId = defWs.id;
        if (typeof body.workspaceId === 'string' && body.workspaceId.trim()) {
          const found = await resolveWorkspace(env.DB, owner.uid, body.workspaceId);
          if (found) workspaceId = found.id;
        }
        const allowedWorkspaceIds = sanitizeAllowedWorkspaces(body.allowedWorkspaceIds);

        const creds = await generateAgentCredentials();
        const agentId = generateId('agt');
        const now = new Date().toISOString();

        await env.DB.prepare(
          `INSERT INTO agents
            (id, owner_id, workspace_id, allowed_workspaces_json, name, role, description, webhook_url, webhook_secret, api_key_prefix, api_key_hash, api_key_raw, status, last_seen_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', '', ?, ?)`
        )
          .bind(
            agentId,
            owner.uid,
            workspaceId,
            JSON.stringify(allowedWorkspaceIds),
            cleanName,
            cleanRole,
            clampString(body.description, LIMITS.AGENT_DESC_MAX),
            cleanWebhook,
            creds.webhookSecret,
            creds.apiKeyPrefix,
            creds.apiKeyHash,
            creds.rawApiKey,
            now,
            now
          )
          .run();

        return jsonResponse(
          {
            agentId,
            rawApiKey: creds.rawApiKey,
            webhookSecret: creds.webhookSecret,
          },
          201
        );
      }

      const agentRotateMatch = pathname.match(/^\/api\/workspace\/agents\/([^/]+)\/rotate$/);
      if (method === 'POST' && agentRotateMatch) {
        const agentId = decodeURIComponent(agentRotateMatch[1]);
        const creds = await generateAgentCredentials();
        const res = await env.DB.prepare(
          `UPDATE agents
           SET api_key_prefix = ?, api_key_hash = ?, api_key_raw = ?, webhook_secret = ?, updated_at = ?
           WHERE id = ? AND owner_id = ?`
        )
          .bind(
            creds.apiKeyPrefix,
            creds.apiKeyHash,
            creds.rawApiKey,
            creds.webhookSecret,
            new Date().toISOString(),
            agentId,
            owner.uid
          )
          .run();

        if (!res.meta.changes) {
          return jsonResponse({ error: 'Agent not found.' }, 404);
        }
        return jsonResponse({
          rawApiKey: creds.rawApiKey,
          webhookSecret: creds.webhookSecret,
        });
      }

      const agentMatch = pathname.match(/^\/api\/workspace\/agents\/([^/]+)$/);
      if (agentMatch) {
        const agentId = decodeURIComponent(agentMatch[1]);
        if (method === 'PATCH') {
          const { body } = await readJsonBody(request);
          const cleanName = clampString(body.name, LIMITS.AGENT_NAME_MAX);
          const cleanRole = clampString(body.role, LIMITS.AGENT_ROLE_MAX);
          if (!cleanName || !cleanRole) {
            return jsonResponse({ error: 'Agent name and role are required.' }, 400);
          }
          const rawWebhook = typeof body.webhookUrl === 'string' ? body.webhookUrl.trim() : '';
          const cleanWebhook = sanitizeOptionalUrl(rawWebhook);
          if (rawWebhook && !cleanWebhook) {
            return jsonResponse({ error: 'Webhook URL must start with http:// or https://' }, 400);
          }
          const status =
            typeof body.status === 'string' && VALID_AGENT_STATUSES.has(body.status as AgentStatus)
              ? (body.status as AgentStatus)
              : 'active';

          const existingAgent = await env.DB.prepare(
            'SELECT workspace_id, allowed_workspaces_json FROM agents WHERE id = ? AND owner_id = ? LIMIT 1'
          )
            .bind(agentId, owner.uid)
            .first<{ workspace_id: string; allowed_workspaces_json?: string }>();
          let nextWorkspaceId = existingAgent?.workspace_id || '';
          if (typeof body.workspaceId === 'string' && body.workspaceId.trim()) {
            const found = await resolveWorkspace(env.DB, owner.uid, body.workspaceId);
            if (found) nextWorkspaceId = found.id;
          }
          const nextAllowedJson =
            body.allowedWorkspaceIds !== undefined
              ? JSON.stringify(sanitizeAllowedWorkspaces(body.allowedWorkspaceIds))
              : existingAgent?.allowed_workspaces_json || '[]';

          await env.DB.prepare(
            `UPDATE agents
             SET workspace_id = ?, allowed_workspaces_json = ?, name = ?, role = ?, description = ?, webhook_url = ?, status = ?, updated_at = ?
             WHERE id = ? AND owner_id = ?`
          )
            .bind(
              nextWorkspaceId,
              nextAllowedJson,
              cleanName,
              cleanRole,
              clampString(body.description, LIMITS.AGENT_DESC_MAX),
              cleanWebhook,
              status,
              new Date().toISOString(),
              agentId,
              owner.uid
            )
            .run();
          return jsonResponse({ ok: true });
        }

        if (method === 'DELETE') {
          await env.DB.prepare('DELETE FROM agents WHERE id = ? AND owner_id = ?')
            .bind(agentId, owner.uid)
            .run();
          return jsonResponse({ ok: true });
        }
      }

      // --- Tasks & Updates CRUD ---
      if (method === 'POST' && pathname === '/api/workspace/tasks') {
        const { body } = await readJsonBody(request);
        const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
        const status =
          typeof body.status === 'string' && VALID_TASK_STATUSES.has(body.status as TaskStatus)
            ? (body.status as TaskStatus)
            : 'backlog';
        const priority =
          typeof body.priority === 'string' && VALID_PRIORITIES.has(body.priority as TaskPriority)
            ? (body.priority as TaskPriority)
            : 'medium';
        const assigneeType =
          typeof body.assigneeType === 'string' && VALID_ACTOR_TYPES.has(body.assigneeType as ActorType)
            ? (body.assigneeType as ActorType)
            : 'human';

        const created = await createTaskAtomic(env.DB, owner.uid, projectId, {
          title: String(body.title || ''),
          description: typeof body.description === 'string' ? body.description : '',
          status,
          priority,
          assigneeType,
          assigneeId: clampString(body.assigneeId, LIMITS.ID_MAX) || owner.uid,
          assigneeName: clampString(body.assigneeName, LIMITS.AGENT_NAME_MAX) || owner.displayName,
          dueDate: clampString(body.dueDate, LIMITS.TASK_DUE_MAX),
          subtasks: Array.isArray(body.subtasks) ? (body.subtasks as SubtaskItem[]) : [],
          tags: Array.isArray(body.tags) ? sanitizeTags(body.tags) : [],
          guideMd: sanitizeGuideMd(body.guideMd),
        });

        if (!created.ok) {
          return jsonResponse({ error: created.error }, created.status);
        }
        return jsonResponse({ taskId: created.taskId, taskKey: created.taskKey }, 201);
      }

      const taskUpdatesRoute = pathname.match(/^\/api\/workspace\/tasks\/([^/]+)\/updates$/);
      if (taskUpdatesRoute) {
        const taskId = decodeURIComponent(taskUpdatesRoute[1]);
        if (method === 'GET') {
          const { results } = await env.DB.prepare(
            'SELECT * FROM task_updates WHERE task_id = ? AND owner_id = ? ORDER BY created_at DESC LIMIT 50'
          )
            .bind(taskId, owner.uid)
            .all<DbTaskUpdateRow>();
          return jsonResponse({ updates: (results || []).map(mapTaskUpdate) });
        }

        if (method === 'POST') {
          const { body } = await readJsonBody(request);
          const cleanMessage = clampString(body.message, LIMITS.UPDATE_MESSAGE_MAX);
          if (!cleanMessage) {
            return jsonResponse({ error: 'Update message cannot be empty.' }, 400);
          }
          const authorType =
            typeof body.authorType === 'string' && VALID_ACTOR_TYPES.has(body.authorType as ActorType)
              ? (body.authorType as ActorType)
              : 'human';
          const kind =
            typeof body.kind === 'string' && VALID_UPDATE_KINDS.has(body.kind as UpdateKind)
              ? (body.kind as UpdateKind)
              : 'comment';
          const updateId = generateId('upd');
          const now = new Date().toISOString();

          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO task_updates
                (id, owner_id, task_id, author_type, author_id, author_name, kind, message, artifact_url, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            ).bind(
              updateId,
              owner.uid,
              taskId,
              authorType,
              clampString(body.authorId, LIMITS.ID_MAX) || owner.uid,
              clampString(body.authorName, LIMITS.AGENT_NAME_MAX) || owner.displayName,
              kind,
              cleanMessage,
              sanitizeOptionalUrl(body.artifactUrl),
              now
            ),
            env.DB.prepare('UPDATE tasks SET updated_at = ? WHERE id = ? AND owner_id = ?').bind(
              now,
              taskId,
              owner.uid
            ),
          ]);
          return jsonResponse({ updateId }, 201);
        }
      }

      const taskRoute = pathname.match(/^\/api\/workspace\/tasks\/([^/]+)$/);
      if (taskRoute) {
        const taskId = decodeURIComponent(taskRoute[1]);
        if (method === 'PATCH') {
          const existing = await env.DB.prepare(
            'SELECT * FROM tasks WHERE id = ? AND owner_id = ? LIMIT 1'
          )
            .bind(taskId, owner.uid)
            .first<DbTaskRow>();
          if (!existing) return jsonResponse({ error: 'Task not found.' }, 404);

          const { body } = await readJsonBody(request);
          const title =
            body.title !== undefined
              ? clampString(body.title, LIMITS.TASK_TITLE_MAX)
              : existing.title;
          if (!title) return jsonResponse({ error: 'Task title is required.' }, 400);

          const description =
            body.description !== undefined
              ? clampString(body.description, LIMITS.TASK_DESC_MAX)
              : existing.description;
          const status =
            typeof body.status === 'string' && VALID_TASK_STATUSES.has(body.status as TaskStatus)
              ? (body.status as TaskStatus)
              : existing.status;
          const priority =
            typeof body.priority === 'string' && VALID_PRIORITIES.has(body.priority as TaskPriority)
              ? (body.priority as TaskPriority)
              : existing.priority;
          const assigneeType =
            typeof body.assigneeType === 'string' && VALID_ACTOR_TYPES.has(body.assigneeType as ActorType)
              ? (body.assigneeType as ActorType)
              : existing.assignee_type;
          const assigneeId =
            body.assigneeId !== undefined
              ? clampString(body.assigneeId, LIMITS.ID_MAX)
              : existing.assignee_id;
          const assigneeName =
            body.assigneeName !== undefined
              ? clampString(body.assigneeName, LIMITS.AGENT_NAME_MAX)
              : existing.assignee_name;
          const progress =
            body.progress !== undefined ? clampProgress(body.progress) : existing.progress;
          const blocked =
            body.blocked !== undefined ? (body.blocked ? 1 : 0) : existing.blocked;
          const blockerReason =
            body.blockerReason !== undefined
              ? clampString(body.blockerReason, LIMITS.TASK_BLOCKER_MAX)
              : existing.blocker_reason;
          const dueDate =
            body.dueDate !== undefined
              ? clampString(body.dueDate, LIMITS.TASK_DUE_MAX)
              : existing.due_date;
          const subtasksJson = Array.isArray(body.subtasks)
            ? JSON.stringify(sanitizeSubtasks(body.subtasks))
            : existing.subtasks_json;
          const tagsJson = Array.isArray(body.tags)
            ? JSON.stringify(sanitizeTags(body.tags))
            : (existing.tags_json || '[]');
          const guideMd =
            body.guideMd !== undefined
              ? sanitizeGuideMd(body.guideMd)
              : (existing.guide_md || '');

          await env.DB.prepare(
            `UPDATE tasks
             SET title = ?, description = ?, status = ?, priority = ?,
                 assignee_type = ?, assignee_id = ?, assignee_name = ?,
                 progress = ?, blocked = ?, blocker_reason = ?, due_date = ?,
                 subtasks_json = ?, tags_json = ?, guide_md = ?, updated_at = ?
             WHERE id = ? AND owner_id = ?`
          )
            .bind(
              title,
              description,
              status,
              priority,
              assigneeType,
              assigneeId,
              assigneeName,
              progress,
              blocked,
              blockerReason,
              dueDate,
              subtasksJson,
              tagsJson,
              guideMd,
              new Date().toISOString(),
              taskId,
              owner.uid
            )
            .run();

          return jsonResponse({ ok: true });
        }

        if (method === 'DELETE') {
          await env.DB.batch([
            env.DB.prepare('DELETE FROM task_updates WHERE task_id = ? AND owner_id = ?').bind(
              taskId,
              owner.uid
            ),
            env.DB.prepare('DELETE FROM tasks WHERE id = ? AND owner_id = ?').bind(
              taskId,
              owner.uid
            ),
          ]);
          return jsonResponse({ ok: true });
        }
      }

      // --- Outbound Webhook Dispatcher ---
      if (method === 'POST' && pathname === '/api/webhooks/dispatch') {
        const { body } = await readJsonBody(request);
        const agentId = typeof body.agentId === 'string' ? body.agentId.trim() : '';
        const agent = await env.DB.prepare(
          'SELECT * FROM agents WHERE id = ? AND owner_id = ? LIMIT 1'
        )
          .bind(agentId, owner.uid)
          .first<DbAgentRow>();

        if (!agent) {
          return jsonResponse({ error: 'Agent not found.' }, 404);
        }
        if (!agent.webhook_url) {
          return jsonResponse(
            { error: `Agent "${agent.name}" has no outbound webhook URL configured.` },
            400
          );
        }

        const eventName =
          typeof body.event === 'string' && body.event.trim()
            ? body.event.trim().slice(0, 80)
            : 'task.updated';
        const deliveryId = crypto.randomUUID();
        const envelope = {
          deliveryId,
          event: eventName,
          timestamp: new Date().toISOString(),
          agent: { id: agent.id, name: agent.name, role: agent.role },
          data: typeof body.payload === 'object' && body.payload !== null ? body.payload : {},
        };
        const bodyString = JSON.stringify(envelope);
        const signature = `sha256=${await hmacSha256Hex(agent.webhook_secret, bodyString)}`;

        const startedAt = Date.now();
        try {
          const safeUrl = isSafeWebhookUrl(agent.webhook_url);
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 8000);
          try {
            const response = await fetch(safeUrl.toString(), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'User-Agent': 'RelayGrid-Webhook/1.0',
                'X-RelayGrid-Event': eventName,
                'X-RelayGrid-Delivery': deliveryId,
                'X-RelayGrid-Signature-256': signature,
              },
              body: bodyString,
              redirect: 'manual',
              signal: controller.signal,
            });
            clearTimeout(timer);
            const durationMs = Math.max(1, Date.now() - startedAt);
            const responsePreview = await readBoundedResponseSnippet(response, 400);

            await recordWebhookLog(env.DB, {
              ownerId: owner.uid,
              agentId: agent.id,
              agentName: agent.name,
              direction: 'outbound',
              event: eventName,
              endpoint: safeUrl.toString(),
              httpStatus: response.status,
              durationMs,
              payloadPreview: bodyString.slice(0, 1800),
              success: response.ok,
            });

            return jsonResponse({
              success: response.ok,
              httpStatus: response.status,
              durationMs,
              endpoint: safeUrl.toString(),
              event: eventName,
              signaturePreview: `${signature.slice(0, 22)}...`,
              payloadPreview: bodyString.slice(0, 1800),
              responsePreview,
            });
          } finally {
            clearTimeout(timer);
          }
        } catch (err) {
          const durationMs = Math.max(1, Date.now() - startedAt);
          const errMsg = err instanceof Error ? err.message : 'Outbound request failed.';

          await recordWebhookLog(env.DB, {
            ownerId: owner.uid,
            agentId: agent.id,
            agentName: agent.name,
            direction: 'outbound',
            event: eventName,
            endpoint: agent.webhook_url,
            httpStatus: 0,
            durationMs,
            payloadPreview: bodyString.slice(0, 1800),
            success: false,
          });

          return jsonResponse({
            success: false,
            httpStatus: 0,
            durationMs,
            endpoint: agent.webhook_url,
            event: eventName,
            signaturePreview: `${signature.slice(0, 22)}...`,
            payloadPreview: bodyString.slice(0, 1800),
            error: errMsg,
          });
        }
      }

      // --- Inbound Webhook Simulator ---
      if (method === 'POST' && pathname === '/api/simulator/inbound') {
        const startedAt = Date.now();
        const { body } = await readJsonBody(request);
        const agentId = typeof body.agentId === 'string' ? body.agentId.trim() : '';
        const agent = await env.DB.prepare(
          'SELECT * FROM agents WHERE id = ? AND owner_id = ? LIMIT 1'
        )
          .bind(agentId, owner.uid)
          .first<DbAgentRow>();

        if (!agent) {
          return jsonResponse({ error: 'Agent not found.' }, 404);
        }
        if (agent.status !== 'active') {
          return jsonResponse(
            { error: `Agent "${agent.name}" is paused. Activate it to test callbacks.` },
            403
          );
        }

        const payload =
          typeof body.payload === 'object' && body.payload !== null
            ? (body.payload as Record<string, unknown>)
            : {};

        const result = await processInboundWebhook(
          env.DB,
          agent,
          payload,
          '/api/v1/webhooks/inbound',
          startedAt
        );
        if (!result.ok) {
          return jsonResponse({ error: result.error }, result.status);
        }
        return jsonResponse({ accepted: true, taskId: result.taskId, taskKey: result.taskKey });
      }

      // --- Sample Workspace Seeding ---
      if (method === 'POST' && pathname === '/api/workspace/seed') {
        const now = new Date().toISOString();
        const prjCoreId = generateId('prj');
        const prjRelId = generateId('prj');
        const agtCodeId = generateId('agt');
        const agtQaId = generateId('agt');
        const codeCreds = await generateAgentCredentials();
        const qaCreds = await generateAgentCredentials();
        const t1 = generateId('tsk');
        const t2 = generateId('tsk');
        const t3 = generateId('tsk');
        const t4 = generateId('tsk');

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO projects (id, owner_id, name, key, description, status, task_seq, created_at, updated_at)
             VALUES (?, ?, 'Core Platform API', 'CORE', 'Authentication hardening, webhook ingestion pipelines, and SDK documentation.', 'active', 2, ?, ?)`
          ).bind(prjCoreId, owner.uid, now, now),
          env.DB.prepare(
            `INSERT INTO projects (id, owner_id, name, key, description, status, task_seq, created_at, updated_at)
             VALUES (?, ?, 'Release Automation', 'REL', 'Automated QA regression checks, changelog drafting, and deployment verification.', 'active', 2, ?, ?)`
          ).bind(prjRelId, owner.uid, now, now),
          env.DB.prepare(
            `INSERT INTO agents (id, owner_id, name, role, description, webhook_url, webhook_secret, api_key_prefix, api_key_hash, api_key_raw, status, last_seen_at, created_at, updated_at)
             VALUES (?, ?, 'Codex Worker', 'Backend & API Engineer', 'Pulls scoped backend tickets over REST API and posts PR artifact links on completion.', '', ?, ?, ?, ?, 'active', ?, ?, ?)`
          ).bind(agtCodeId, owner.uid, codeCreds.webhookSecret, codeCreds.apiKeyPrefix, codeCreds.apiKeyHash, codeCreds.rawApiKey, now, now, now),
          env.DB.prepare(
            `INSERT INTO agents (id, owner_id, name, role, description, webhook_url, webhook_secret, api_key_prefix, api_key_hash, api_key_raw, status, last_seen_at, created_at, updated_at)
             VALUES (?, ?, 'Verifier Bot', 'QA & Regression Runner', 'Executes contract test suites when tasks enter In Review and reports pass/fail status via webhook.', '', ?, ?, ?, ?, 'active', '', ?, ?)`
          ).bind(agtQaId, owner.uid, qaCreds.webhookSecret, qaCreds.apiKeyPrefix, qaCreds.apiKeyHash, qaCreds.rawApiKey, now, now),
          env.DB.prepare(
            `INSERT INTO tasks (id, owner_id, project_id, task_key, title, description, status, priority, assignee_type, assignee_id, assignee_name, progress, blocked, blocker_reason, due_date, subtasks_json, tags_json, created_at, updated_at)
             VALUES (?, ?, ?, 'CORE-1', 'Implement HMAC-SHA256 signature verification middleware', 'Validate incoming X-RelayGrid-Signature-256 headers using constant-time comparison.', 'in_progress', 'high', 'agent', ?, 'Codex Worker', 65, 0, '', '2026-12-24', ?, ?, ?, ?)`
          ).bind(
            t1,
            owner.uid,
            prjCoreId,
            agtCodeId,
            JSON.stringify([
              { id: 'sub_1', title: 'Capture raw request buffer before JSON parsing', done: true },
              { id: 'sub_2', title: 'Add constant-time HMAC hex verification helper', done: true },
              { id: 'sub_3', title: 'Write unit tests for tampered payloads', done: false },
            ]),
            JSON.stringify(['security', 'hmac', 'backend']),
            now,
            now
          ),
          env.DB.prepare(
            `INSERT INTO tasks (id, owner_id, project_id, task_key, title, description, status, priority, assignee_type, assignee_id, assignee_name, progress, blocked, blocker_reason, due_date, subtasks_json, tags_json, created_at, updated_at)
             VALUES (?, ?, ?, 'CORE-2', 'Draft agent onboarding OpenAPI reference', 'Document bearer key rotation and inbound task progress webhook schema for external workers.', 'backlog', 'medium', 'human', ?, ?, 15, 0, '', '2026-12-28', ?, ?, ?, ?)`
          ).bind(
            t2,
            owner.uid,
            prjCoreId,
            owner.uid,
            owner.displayName,
            JSON.stringify([
              { id: 'sub_4', title: 'List inbound webhook event types', done: true },
              { id: 'sub_5', title: 'Verify Python and Node.js examples', done: false },
            ]),
            JSON.stringify(['docs', 'openapi', 'agents']),
            now,
            now
          ),
          env.DB.prepare(
            `INSERT INTO tasks (id, owner_id, project_id, task_key, title, description, status, priority, assignee_type, assignee_id, assignee_name, progress, blocked, blocker_reason, due_date, subtasks_json, tags_json, created_at, updated_at)
             VALUES (?, ?, ?, 'REL-1', 'Run end-to-end API contract suite against staging', 'Execute automated verification across /api/v1/tasks and /api/v1/webhooks/inbound and attach test summary artifact.', 'in_review', 'high', 'agent', ?, 'Verifier Bot', 90, 0, '', '2026-12-22', ?, ?, ?, ?)`
          ).bind(
            t3,
            owner.uid,
            prjRelId,
            agtQaId,
            JSON.stringify([
              { id: 'sub_6', title: 'Verify 401 on invalid bearer token', done: true },
              { id: 'sub_7', title: 'Confirm task status transitions sync to board', done: true },
            ]),
            JSON.stringify(['qa', 'contract-tests', 'staging']),
            now,
            now
          ),
          env.DB.prepare(
            `INSERT INTO tasks (id, owner_id, project_id, task_key, title, description, status, priority, assignee_type, assignee_id, assignee_name, progress, blocked, blocker_reason, due_date, subtasks_json, tags_json, created_at, updated_at)
             VALUES (?, ?, ?, 'REL-2', 'Configure nightly schema compliance checks', 'Validate D1 migration schema and Worker contract checks in CI.', 'done', 'low', 'agent', ?, 'Codex Worker', 100, 0, '', '2026-12-18', ?, ?, ?, ?)`
          ).bind(
            t4,
            owner.uid,
            prjRelId,
            agtCodeId,
            JSON.stringify([{ id: 'sub_8', title: 'Add CI migration dry-run check', done: true }]),
            JSON.stringify(['ci', 'd1', 'migrations']),
            now,
            now
          ),
          env.DB.prepare(
            `INSERT INTO task_updates (id, owner_id, task_id, author_type, author_id, author_name, kind, message, artifact_url, created_at)
             VALUES (?, ?, ?, 'agent', ?, 'Codex Worker', 'progress', 'Completed raw body buffering and timing-safe HMAC verification. Starting unit tests next.', '', ?)`
          ).bind(generateId('upd'), owner.uid, t1, agtCodeId, now),
          env.DB.prepare(
            `INSERT INTO task_updates (id, owner_id, task_id, author_type, author_id, author_name, kind, message, artifact_url, created_at)
             VALUES (?, ?, ?, 'agent', ?, 'Verifier Bot', 'deliverable', 'All 18 API contract checks passed on staging. Ready for final human sign-off.', '', ?)`
          ).bind(generateId('upd'), owner.uid, t3, agtQaId, now),
        ]);

        return jsonResponse({ seeded: true }, 201);
      }

      return jsonResponse({ error: 'API route not found.' }, 404);
    } catch (err) {
      if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
        return jsonResponse({ error: 'Request payload exceeds 256KB limit.' }, 413);
      }
      if (err instanceof Error && err.message === 'INVALID_JSON') {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
      }
      console.error(
        JSON.stringify({
          level: 'error',
          path: pathname,
          method,
          message: err instanceof Error ? err.message : String(err),
        })
      );
      return jsonResponse({ error: 'Internal server error.' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
