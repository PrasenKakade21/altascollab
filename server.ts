import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  Agent,
  AgentRelayMutation,
  Project,
  Task,
  TaskPriority,
  TaskStatus,
  UpdateKind,
} from './src/types/workspace.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Load Firebase projectId for ID token verification (requires zero IAM)
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8')) as {
  projectId: string;
};
const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

// ---------------------------------------------------------------------------
// Firebase ID Token Cryptographic Verification (Google Public x509 Certs)
// ---------------------------------------------------------------------------
const CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(CERTS_URL);
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google signing certs (${resp.status})`);
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
  return cachedCerts;
}

function base64UrlToBuffer(str: string): Buffer {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlToBuffer(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing kid');
  }

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = base64UrlToBuffer(sigB64);
  if (!verifier.verify(certPem, signature)) {
    throw new Error('Invalid token signature');
  }

  const payload = JSON.parse(base64UrlToBuffer(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Invalid audience');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Invalid issuer');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Invalid subject');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (payload.email_verified !== true) {
    throw new Error('Email must be verified');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    emailVerified: true,
  };
}

// ---------------------------------------------------------------------------
// SSRF Protection for Outbound Agent Webhooks
// ---------------------------------------------------------------------------
function isPrivateOrReservedIpv4(ip: string): boolean {
  const octets = ip.split('.').map(Number);
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast/reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true; // fe80::/10 link-local
  }
  if (normalized.startsWith('::ffff:')) {
    const mappedV4 = normalized.slice(7);
    if (net.isIPv4(mappedV4)) {
      return isPrivateOrReservedIpv4(mappedV4);
    }
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateOrReservedIpv4(ip);
  if (net.isIPv6(ip)) return isPrivateOrReservedIpv6(ip);
  return true;
}

async function assertSafeWebhookUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid webhook URL format.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Webhook URL must use http:// or https://.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal' ||
    hostname === 'metadata'
  ) {
    throw new Error('Webhook target host is restricted for security.');
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error('Private, loopback, or metadata IP targets are not permitted.');
    }
    return parsed;
  }

  const records = await dns.lookup(hostname, { all: true });
  if (!records.length) {
    throw new Error('Webhook hostname could not be resolved.');
  }
  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new Error('Webhook hostname resolves to a restricted private or loopback IP.');
    }
  }
  return parsed;
}

// ---------------------------------------------------------------------------
// In-Memory Workspace Relay Store (Synced from Authenticated Firestore Clients)
// ---------------------------------------------------------------------------
interface RelayAgentRecord {
  id: string;
  ownerId: string;
  name: string;
  role: string;
  status: 'active' | 'paused';
  webhookUrl: string;
  webhookSecret: string;
  apiKeyPrefix: string;
  apiKeyHash: string;
}

interface WorkspaceSnapshot {
  ownerId: string;
  projects: Project[];
  tasks: Task[];
  agents: RelayAgentRecord[];
  updatedAt: number;
}

const workspaceSnapshots = new Map<string, WorkspaceSnapshot>();
const pendingMutationsByOwner = new Map<string, AgentRelayMutation[]>();
const sseClientsByOwner = new Map<string, Set<Response>>();
const sseTickets = new Map<string, { uid: string; expiresAt: number }>();

const VALID_STATUSES = new Set<TaskStatus>(['backlog', 'in_progress', 'in_review', 'done']);
const VALID_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high', 'urgent']);
const VALID_UPDATE_KINDS = new Set<UpdateKind>([
  'comment',
  'progress',
  'status_change',
  'deliverable',
  'blocker',
]);

function timingSafeHexEquals(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function signWebhookPayload(secret: string, bodyString: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(bodyString, 'utf8').digest('hex')}`;
}

function findAgentByApiKey(rawBearer: string): { ownerId: string; agent: RelayAgentRecord } | null {
  const keyHash = sha256Hex(rawBearer);
  for (const [ownerId, snap] of workspaceSnapshots.entries()) {
    for (const agent of snap.agents) {
      if (timingSafeHexEquals(agent.apiKeyHash, keyHash)) {
        return { ownerId, agent };
      }
    }
  }
  return null;
}

function findAgentById(agentId: string): { ownerId: string; agent: RelayAgentRecord } | null {
  for (const [ownerId, snap] of workspaceSnapshots.entries()) {
    const agent = snap.agents.find((a) => a.id === agentId);
    if (agent) {
      return { ownerId, agent };
    }
  }
  return null;
}

function enqueueAndBroadcastMutation(ownerId: string, mutation: AgentRelayMutation) {
  const existingQueue = pendingMutationsByOwner.get(ownerId) || [];
  existingQueue.push(mutation);
  if (existingQueue.length > 200) {
    existingQueue.splice(0, existingQueue.length - 200);
  }
  pendingMutationsByOwner.set(ownerId, existingQueue);

  // Optimistically apply to relay snapshot so immediate subsequent GET /api/v1/tasks reflects updates
  const snap = workspaceSnapshots.get(ownerId);
  const action = mutation.action;
  if (snap && action.type === 'update_task') {
    const target = snap.tasks.find((t) => t.id === action.taskId);
    if (target) {
      if (action.status) target.status = action.status;
      if (typeof action.progress === 'number') target.progress = action.progress;
      if (typeof action.blocked === 'boolean') target.blocked = action.blocked;
      if (typeof action.blockerReason === 'string') {
        target.blockerReason = action.blockerReason;
      }
    }
  }

  const clients = sseClientsByOwner.get(ownerId);
  if (clients && clients.size > 0) {
    const payload = `event: agent_mutation\ndata: ${JSON.stringify(mutation)}\n\n`;
    for (const res of clients) {
      try {
        res.write(payload);
      } catch {
        clients.delete(res);
      }
    }
  }
}

function sanitizeSafeUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim().slice(0, 500);
  if (!trimmed) return '';
  return /^https?:\/\/.+/.test(trimmed) ? trimmed : '';
}

function clampInt(val: unknown, min: number, max: number): number | undefined {
  if (val === undefined || val === null) return undefined;
  const n = Number(val);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(min, Math.min(max, Math.round(n)));
}

// ---------------------------------------------------------------------------
// Express App & Middlewares
// ---------------------------------------------------------------------------
interface AuthenticatedRequest extends Request {
  firebaseUser?: VerifiedFirebaseUser;
  relayAgent?: { ownerId: string; agent: RelayAgentRecord };
  rawBody?: string;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization Bearer token.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Empty Authorization token.' });
    return;
  }
  try {
    req.firebaseUser = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid Firebase ID token.',
    });
  }
}

function requireAgentAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const apiKey = authHeader.slice(7).trim();
    const match = findAgentByApiKey(apiKey);
    if (!match) {
      res.status(401).json({
        error:
          'Invalid Agent API key or workspace session is not synced yet. Open RelayGrid while signed in to sync active agents.',
      });
      return;
    }
    if (match.agent.status !== 'active') {
      res.status(403).json({ error: `Agent "${match.agent.name}" is currently paused.` });
      return;
    }
    req.relayAgent = match;
    next();
    return;
  }

  // Alternative inbound webhook HMAC signature auth: X-RelayGrid-Agent-Id + X-RelayGrid-Signature-256
  const agentIdHeader = String(req.headers['x-relaygrid-agent-id'] || '').trim();
  const sigHeader = String(req.headers['x-relaygrid-signature-256'] || '').trim();
  if (agentIdHeader && sigHeader) {
    const match = findAgentById(agentIdHeader);
    if (!match) {
      res.status(401).json({ error: 'Unknown agent ID.' });
      return;
    }
    if (match.agent.status !== 'active') {
      res.status(403).json({ error: `Agent "${match.agent.name}" is currently paused.` });
      return;
    }
    const expectedSig = signWebhookPayload(match.agent.webhookSecret, req.rawBody || '');
    if (!timingSafeHexEquals(expectedSig, sigHeader)) {
      res.status(401).json({ error: 'Invalid HMAC-SHA256 webhook signature.' });
      return;
    }
    req.relayAgent = match;
    next();
    return;
  }

  res.status(401).json({
    error:
      'Provide Authorization: Bearer <agent_api_key> or X-RelayGrid-Agent-Id + X-RelayGrid-Signature-256 headers.',
  });
}

function processInboundWebhookBody(
  ownerId: string,
  agent: RelayAgentRecord,
  body: Record<string, unknown>,
  endpoint: string,
  startedAt: number
): { ok: true; mutation: AgentRelayMutation } | { ok: false; status: number; error: string } {
  const snap = workspaceSnapshots.get(ownerId);
  if (!snap) {
    return { ok: false, status: 404, error: 'Workspace snapshot unavailable.' };
  }

  const event = typeof body.event === 'string' ? body.event.trim().slice(0, 80) : 'task.progress';
  const taskIdOrKey = typeof body.taskId === 'string'
    ? body.taskId.trim()
    : typeof body.taskKey === 'string'
      ? body.taskKey.trim()
      : '';

  const task = snap.tasks.find((t) => t.id === taskIdOrKey || t.taskKey === taskIdOrKey);
  if (!task) {
    return { ok: false, status: 404, error: 'Task not found in workspace. Pass a valid taskId or taskKey.' };
  }

  const message =
    typeof body.message === 'string' && body.message.trim().length > 0
      ? body.message.trim().slice(0, 2000)
      : '';
  const artifactUrl = sanitizeSafeUrl(body.artifactUrl);
  const progress = clampInt(body.progress, 0, 100);
  const rawStatus = typeof body.status === 'string' ? (body.status.trim() as TaskStatus) : undefined;
  let nextStatus = rawStatus && VALID_STATUSES.has(rawStatus) ? rawStatus : undefined;
  let nextProgress = progress;
  let blocked = typeof body.blocked === 'boolean' ? body.blocked : undefined;
  let blockerReason =
    typeof body.blockerReason === 'string' ? body.blockerReason.trim().slice(0, 400) : undefined;
  let kind: UpdateKind = 'progress';

  if (event === 'task.completed') {
    nextStatus = 'done';
    nextProgress = 100;
    blocked = false;
    blockerReason = '';
    kind = 'deliverable';
  } else if (event === 'task.blocked') {
    blocked = true;
    blockerReason = blockerReason || message.slice(0, 400) || 'Blocked reported by agent.';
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

  const durationMs = Math.max(1, Date.now() - startedAt);
  const mutation: AgentRelayMutation = {
    mutationId: crypto.randomUUID(),
    receivedAt: new Date().toISOString(),
    agentId: agent.id,
    agentName: agent.name,
    endpoint,
    event,
    httpStatus: 200,
    durationMs,
    payloadPreview: JSON.stringify(body).slice(0, 1800),
    action:
      event === 'task.comment' && nextStatus === undefined && nextProgress === undefined && blocked === undefined
        ? {
            type: 'add_update',
            taskId: task.id,
            kind: 'comment',
            message: message || 'Agent posted an update.',
            artifactUrl,
          }
        : {
            type: 'update_task',
            taskId: task.id,
            status: nextStatus,
            progress: nextProgress,
            blocked,
            blockerReason,
            note: message || `Received ${event} event from ${agent.name}.`,
            kind,
            artifactUrl,
          },
  };

  enqueueAndBroadcastMutation(ownerId, mutation);
  return { ok: true, mutation };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Capture rawBody for HMAC-SHA256 verification on inbound webhooks
  app.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        (req as AuthenticatedRequest).rawBody = buf.toString('utf8');
      },
    })
  );

  // -------------------------------------------------------------------------
  // Public Health & API Discovery
  // -------------------------------------------------------------------------
  app.get('/api/v1/health', (_req, res) => {
    res.json({
      service: 'RelayGrid Agent API',
      status: 'ok',
      endpoints: [
        'GET /api/v1/projects',
        'GET /api/v1/tasks',
        'POST /api/v1/tasks',
        'PATCH /api/v1/tasks/:taskId',
        'POST /api/v1/tasks/:taskId/updates',
        'POST /api/v1/webhooks/inbound',
      ],
    });
  });

  // -------------------------------------------------------------------------
  // Authenticated Browser Client Sync & Outbound Webhook Routes
  // -------------------------------------------------------------------------
  app.post('/api/sync/state', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const uid = req.firebaseUser!.uid;
    const body = (req.body || {}) as {
      projects?: Project[];
      tasks?: Task[];
      agents?: Agent[];
    };

    const projects = Array.isArray(body.projects)
      ? body.projects.filter((p) => p && p.ownerId === uid).slice(0, 100)
      : [];
    const tasks = Array.isArray(body.tasks)
      ? body.tasks.filter((t) => t && t.ownerId === uid).slice(0, 500)
      : [];
    const agents: RelayAgentRecord[] = Array.isArray(body.agents)
      ? body.agents
          .filter((a) => a && a.ownerId === uid)
          .slice(0, 100)
          .map((a) => ({
            id: String(a.id),
            ownerId: uid,
            name: String(a.name).slice(0, 80),
            role: String(a.role).slice(0, 80),
            status: a.status === 'paused' ? 'paused' : 'active',
            webhookUrl: sanitizeSafeUrl(a.webhookUrl),
            webhookSecret: String(a.webhookSecret || '').slice(0, 128),
            apiKeyPrefix: String(a.apiKeyPrefix || '').slice(0, 20),
            apiKeyHash: String(a.apiKeyHash || '').slice(0, 64),
          }))
      : [];

    workspaceSnapshots.set(uid, {
      ownerId: uid,
      projects,
      tasks,
      agents,
      updatedAt: Date.now(),
    });

    const pending = pendingMutationsByOwner.get(uid) || [];
    res.json({
      synced: true,
      counts: { projects: projects.length, tasks: tasks.length, agents: agents.length },
      pendingCount: pending.length,
    });
  });

  app.get('/api/sync/pending', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const uid = req.firebaseUser!.uid;
    const pending = pendingMutationsByOwner.get(uid) || [];
    res.json({ mutations: pending });
  });

  app.post('/api/sync/ack', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const uid = req.firebaseUser!.uid;
    const ids = Array.isArray(req.body?.mutationIds) ? new Set(req.body.mutationIds.map(String)) : new Set<string>();
    const current = pendingMutationsByOwner.get(uid) || [];
    const remaining = current.filter((m) => !ids.has(m.mutationId));
    pendingMutationsByOwner.set(uid, remaining);
    res.json({ remaining: remaining.length });
  });

  app.post('/api/sync/ticket', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const uid = req.firebaseUser!.uid;
    const ticket = crypto.randomBytes(24).toString('hex');
    const expiresAt = Date.now() + 30_000;
    sseTickets.set(ticket, { uid, expiresAt });
    // Prune expired tickets
    const now = Date.now();
    for (const [k, v] of sseTickets.entries()) {
      if (v.expiresAt < now) sseTickets.delete(k);
    }
    res.json({ ticket });
  });

  app.get('/api/sync/events', (req, res) => {
    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : '';
    const record = sseTickets.get(ticket);
    if (!record || record.expiresAt < Date.now()) {
      sseTickets.delete(ticket);
      res.status(401).json({ error: 'Invalid or expired SSE ticket.' });
      return;
    }
    sseTickets.delete(ticket);

    const uid = record.uid;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let set = sseClientsByOwner.get(uid);
    if (!set) {
      set = new Set();
      sseClientsByOwner.set(uid, set);
    }
    set.add(res);

    res.write(`event: connected\ndata: ${JSON.stringify({ connected: true })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      set?.delete(res);
    });
  });

  // Outbound Signed Webhook Dispatcher (SSRF Protected)
  app.post('/api/webhooks/dispatch', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const uid = req.firebaseUser!.uid;
    const { agentId, event, payload } = (req.body || {}) as {
      agentId?: string;
      event?: string;
      payload?: Record<string, unknown>;
    };

    const snap = workspaceSnapshots.get(uid);
    const agent = snap?.agents.find((a) => a.id === agentId);
    if (!agent) {
      res.status(404).json({ error: 'Agent not found in synced workspace.' });
      return;
    }
    if (!agent.webhookUrl) {
      res.status(400).json({ error: `Agent "${agent.name}" has no outbound webhook URL configured.` });
      return;
    }

    const eventName = typeof event === 'string' && event.trim() ? event.trim().slice(0, 80) : 'task.updated';
    const deliveryId = crypto.randomUUID();
    const envelope = {
      deliveryId,
      event: eventName,
      timestamp: new Date().toISOString(),
      agent: { id: agent.id, name: agent.name, role: agent.role },
      data: payload || {},
    };
    const bodyString = JSON.stringify(envelope);
    const signature = signWebhookPayload(agent.webhookSecret, bodyString);

    const startedAt = Date.now();
    try {
      const safeUrl = await assertSafeWebhookUrl(agent.webhookUrl);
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
          redirect: 'error',
          signal: controller.signal,
        });
        clearTimeout(timer);
        const durationMs = Math.max(1, Date.now() - startedAt);
        const responseText = (await response.text()).slice(0, 400);
        res.json({
          success: response.ok,
          httpStatus: response.status,
          durationMs,
          endpoint: safeUrl.toString(),
          event: eventName,
          signaturePreview: `${signature.slice(0, 22)}...`,
          payloadPreview: bodyString.slice(0, 1800),
          responsePreview: responseText,
        });
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      const durationMs = Math.max(1, Date.now() - startedAt);
      const errMsg = err instanceof Error ? err.message : 'Outbound request failed.';
      res.status(200).json({
        success: false,
        httpStatus: 0,
        durationMs,
        endpoint: agent.webhookUrl,
        event: eventName,
        signaturePreview: `${signature.slice(0, 22)}...`,
        payloadPreview: bodyString.slice(0, 1800),
        error: errMsg,
      });
    }
  });

  // Authenticated Simulator for Testing Real Inbound Agent Webhooks from the Console
  app.post('/api/simulator/inbound', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    const startedAt = Date.now();
    const uid = req.firebaseUser!.uid;
    const { agentId, payload } = (req.body || {}) as {
      agentId?: string;
      payload?: Record<string, unknown>;
    };
    const snap = workspaceSnapshots.get(uid);
    const agent = snap?.agents.find((a) => a.id === agentId);
    if (!agent) {
      res.status(404).json({ error: 'Agent not found in synced workspace.' });
      return;
    }
    if (agent.status !== 'active') {
      res.status(403).json({ error: `Agent "${agent.name}" is paused. Activate it to test callbacks.` });
      return;
    }

    const result = processInboundWebhookBody(
      uid,
      agent,
      payload || {},
      '/api/v1/webhooks/inbound',
      startedAt
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ accepted: true, mutation: result.mutation });
  });

  // -------------------------------------------------------------------------
  // External AI Agent REST API & Inbound Webhook Endpoints (/api/v1/*)
  // -------------------------------------------------------------------------
  app.get('/api/v1/projects', requireAgentAuth, (req: AuthenticatedRequest, res) => {
    const { ownerId } = req.relayAgent!;
    const snap = workspaceSnapshots.get(ownerId);
    const projects = (snap?.projects || []).map((p) => ({
      id: p.id,
      name: p.name,
      key: p.key,
      description: p.description,
      status: p.status,
    }));
    res.json({ projects });
  });

  app.get('/api/v1/tasks', requireAgentAuth, (req: AuthenticatedRequest, res) => {
    const { ownerId, agent } = req.relayAgent!;
    const snap = workspaceSnapshots.get(ownerId);
    let tasks = snap?.tasks || [];

    if (req.query.assignedToMe === 'true') {
      tasks = tasks.filter((t) => t.assigneeType === 'agent' && t.assigneeId === agent.id);
    }
    if (typeof req.query.projectId === 'string' && req.query.projectId) {
      tasks = tasks.filter((t) => t.projectId === req.query.projectId);
    }
    if (typeof req.query.status === 'string' && VALID_STATUSES.has(req.query.status as TaskStatus)) {
      tasks = tasks.filter((t) => t.status === req.query.status);
    }

    res.json({
      agent: { id: agent.id, name: agent.name },
      count: tasks.length,
      tasks: tasks.map((t) => ({
        id: t.id,
        projectId: t.projectId,
        taskKey: t.taskKey,
        title: t.title,
        description: t.description,
        status: t.status,
        priority: t.priority,
        assigneeType: t.assigneeType,
        assigneeId: t.assigneeId,
        assigneeName: t.assigneeName,
        progress: t.progress,
        blocked: t.blocked,
        blockerReason: t.blockerReason,
        dueDate: t.dueDate,
        subtasks: t.subtasks,
      })),
    });
  });

  app.post('/api/v1/tasks', requireAgentAuth, (req: AuthenticatedRequest, res) => {
    const startedAt = Date.now();
    const { ownerId, agent } = req.relayAgent!;
    const snap = workspaceSnapshots.get(ownerId);
    const body = (req.body || {}) as Record<string, unknown>;

    const projectId = typeof body.projectId === 'string' ? body.projectId.trim() : '';
    const project = snap?.projects.find((p) => p.id === projectId || p.key === projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found. Pass a valid projectId or project key.' });
      return;
    }

    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
    if (!title) {
      res.status(400).json({ error: 'title is required.' });
      return;
    }

    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 4000) : '';
    const priority =
      typeof body.priority === 'string' && VALID_PRIORITIES.has(body.priority as TaskPriority)
        ? (body.priority as TaskPriority)
        : 'medium';
    const status =
      typeof body.status === 'string' && VALID_STATUSES.has(body.status as TaskStatus)
        ? (body.status as TaskStatus)
        : 'backlog';
    const dueDate =
      typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate.trim())
        ? body.dueDate.trim()
        : '';

    const mutation: AgentRelayMutation = {
      mutationId: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      agentId: agent.id,
      agentName: agent.name,
      endpoint: 'POST /api/v1/tasks',
      event: 'task.created',
      httpStatus: 201,
      durationMs: Math.max(1, Date.now() - startedAt),
      payloadPreview: JSON.stringify(body).slice(0, 1800),
      action: {
        type: 'create_task',
        projectId: project.id,
        title,
        description,
        priority,
        status,
        dueDate,
      },
    };

    enqueueAndBroadcastMutation(ownerId, mutation);
    res.status(201).json({ accepted: true, mutationId: mutation.mutationId });
  });

  app.patch('/api/v1/tasks/:taskId', requireAgentAuth, (req: AuthenticatedRequest, res) => {
    const startedAt = Date.now();
    const { ownerId, agent } = req.relayAgent!;
    const snap = workspaceSnapshots.get(ownerId);
    const taskParam = String(req.params.taskId || '').trim();
    const task = snap?.tasks.find((t) => t.id === taskParam || t.taskKey === taskParam);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const status =
      typeof body.status === 'string' && VALID_STATUSES.has(body.status as TaskStatus)
        ? (body.status as TaskStatus)
        : undefined;
    const progress = clampInt(body.progress, 0, 100);
    const blocked = typeof body.blocked === 'boolean' ? body.blocked : undefined;
    const blockerReason =
      typeof body.blockerReason === 'string' ? body.blockerReason.trim().slice(0, 400) : undefined;
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 2000) : undefined;
    const artifactUrl = sanitizeSafeUrl(body.artifactUrl);

    if (
      status === undefined &&
      progress === undefined &&
      blocked === undefined &&
      blockerReason === undefined &&
      !note
    ) {
      res.status(400).json({ error: 'Provide at least one updatable field (status, progress, blocked, note).' });
      return;
    }

    const mutation: AgentRelayMutation = {
      mutationId: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      agentId: agent.id,
      agentName: agent.name,
      endpoint: `PATCH /api/v1/tasks/${task.taskKey}`,
      event: status ? 'task.status' : 'task.progress',
      httpStatus: 200,
      durationMs: Math.max(1, Date.now() - startedAt),
      payloadPreview: JSON.stringify(body).slice(0, 1800),
      action: {
        type: 'update_task',
        taskId: task.id,
        status,
        progress,
        blocked,
        blockerReason,
        note,
        kind: blocked ? 'blocker' : status ? 'status_change' : 'progress',
        artifactUrl,
      },
    };

    enqueueAndBroadcastMutation(ownerId, mutation);
    res.json({ accepted: true, taskId: task.id, taskKey: task.taskKey, mutationId: mutation.mutationId });
  });

  app.post('/api/v1/tasks/:taskId/updates', requireAgentAuth, (req: AuthenticatedRequest, res) => {
    const startedAt = Date.now();
    const { ownerId, agent } = req.relayAgent!;
    const snap = workspaceSnapshots.get(ownerId);
    const taskParam = String(req.params.taskId || '').trim();
    const task = snap?.tasks.find((t) => t.id === taskParam || t.taskKey === taskParam);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const message = typeof body.message === 'string' ? body.message.trim().slice(0, 2000) : '';
    if (!message) {
      res.status(400).json({ error: 'message is required.' });
      return;
    }
    const kind =
      typeof body.kind === 'string' && VALID_UPDATE_KINDS.has(body.kind as UpdateKind)
        ? (body.kind as UpdateKind)
        : 'comment';
    const artifactUrl = sanitizeSafeUrl(body.artifactUrl);

    const mutation: AgentRelayMutation = {
      mutationId: crypto.randomUUID(),
      receivedAt: new Date().toISOString(),
      agentId: agent.id,
      agentName: agent.name,
      endpoint: `POST /api/v1/tasks/${task.taskKey}/updates`,
      event: `task.${kind}`,
      httpStatus: 201,
      durationMs: Math.max(1, Date.now() - startedAt),
      payloadPreview: JSON.stringify(body).slice(0, 1800),
      action: {
        type: 'add_update',
        taskId: task.id,
        kind,
        message,
        artifactUrl,
      },
    };

    enqueueAndBroadcastMutation(ownerId, mutation);
    res.status(201).json({ accepted: true, taskId: task.id, mutationId: mutation.mutationId });
  });

  app.post('/api/v1/webhooks/inbound', requireAgentAuth, (req: AuthenticatedRequest, res) => {
    const startedAt = Date.now();
    const { ownerId, agent } = req.relayAgent!;
    const result = processInboundWebhookBody(
      ownerId,
      agent,
      (req.body || {}) as Record<string, unknown>,
      'POST /api/v1/webhooks/inbound',
      startedAt
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ accepted: true, mutationId: result.mutation.mutationId });
  });

  // -------------------------------------------------------------------------
  // Vite Dev Middleware or Static Production Build
  // -------------------------------------------------------------------------
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RelayGrid server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RelayGrid server:', err);
  process.exit(1);
});
