/**
 * RelayGrid Local Agent Bridge
 * Receives signed RelayGrid webhooks and wakes a local AI agent.
 * Zero dependencies: Bun / Node 20+ built-ins only.
 *
 *   RELAYGRID_WEBHOOK_SECRET=whsec_... bun run bridge
 *   cloudflared tunnel --url http://localhost:4100
 */
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.BRIDGE_PORT || 4100);
const SECRET = process.env.RELAYGRID_WEBHOOK_SECRET || '';
const API_URL = process.env.RELAYGRID_API_URL || 'https://altascollab.relaygrid.workers.dev';
const BRIDGE_MODE = (process.env.BRIDGE_MODE || 'auto').toLowerCase(); // 'queue' | 'antigravity' | 'auto'
const MAX_BODY = 1024 * 1024;

type QueuedPing = {
  deliveryId: string;
  event: string;
  timestamp: string;
  title: string;
  text: string;
  data: Record<string, unknown>;
};

const pingQueue: QueuedPing[] = [];
const pingWaiters: Array<(ping: QueuedPing) => void> = [];

function enqueuePing(ping: QueuedPing): { delivered: boolean; queued: number } {
  const waiter = pingWaiters.shift();
  if (waiter) {
    waiter(ping);
    return { delivered: true, queued: pingQueue.length };
  }
  pingQueue.push(ping);
  if (pingQueue.length > 100) pingQueue.shift();
  return { delivered: false, queued: pingQueue.length };
}

function isLocalAuthorized(req: import('node:http').IncomingMessage): boolean {
  if (req.headers['x-forwarded-for'] || req.headers['tailscale-funnel-request']) return false;
  if (!SECRET) return true;
  const given = req.headers['x-bridge-secret'];
  const token = Array.isArray(given) ? given[0] : given || '';
  const a = Buffer.from(SECRET);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Envelope = {
  deliveryId?: string;
  event?: string;
  timestamp?: string;
  agent?: { id?: string; name?: string } | string;
  data?: Record<string, unknown>;
};

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function verifySignature(raw: string, header: string | undefined): boolean {
  if (!SECRET) return true;
  if (!header) return false;
  const expected = Buffer.from(
    'sha256=' + createHmac('sha256', SECRET).update(raw).digest('hex')
  );
  const given = Buffer.from(header.trim());
  return expected.length === given.length && timingSafeEqual(expected, given);
}

function buildPrompt(env: Envelope): { title: string; text: string } {
  const d = env.data || {};
  const key = str(d.taskKey);
  const title = str(d.title);
  const lines = [
    `RelayGrid event: ${env.event}`,
    d.message ? `Instruction: ${str(d.message)}` : '',
    key ? `Task: ${key}${title ? ` - ${title}` : ''}` : title ? `Task: ${title}` : '',
    str(d.projectName) ? `Project: ${str(d.projectName)}` : '',
    str(d.status) ? `Status: ${str(d.status)}` : '',
    str(d.description) ? `Description: ${str(d.description)}` : '',
    '',
    `Report progress to RelayGrid at ${API_URL}` +
      (process.env.RELAYGRID_API_KEY
        ? ` (Authorization: Bearer ${process.env.RELAYGRID_API_KEY}).`
        : ' using your agent API key.') +
      (key ? ` Use PATCH /api/v1/tasks/${key} to update status/progress.` : ''),
  ].filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== ''));
  return { title: `RelayGrid: ${key || env.event || 'ping'}`, text: lines.join('\n') };
}

async function runAntigravity(title: string, text: string): Promise<string> {
  const res = await fetch(
    `http://${process.env.ANTIGRAVITY_LS_ADDRESS}/product.v1.ConversationService/CreateConversation`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'x-antigravity-csrf-token': process.env.ANTIGRAVITY_CSRF_TOKEN || '',
      },
      body: JSON.stringify({
        title,
        model: process.env.ANTIGRAVITY_MODEL || 'gemini-helium-medium',
        tags: ['relaygrid'],
        ...(process.env.ANTIGRAVITY_PROJECT_ID ? { projectId: process.env.ANTIGRAVITY_PROJECT_ID } : {}),
        prompt: [{ text }],
      }),
    }
  );
  const body = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) throw new Error(`Antigravity API HTTP ${res.status}: ${JSON.stringify(body)}`);
  return String(body.conversationId || body.conversation?.id || body.id || '');
}

function runCommand(text: string) {
  const child = spawn(process.env.BRIDGE_CMD as string, {
    shell: true,
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  child.on('error', (e) => console.error('[bridge] command error:', e.message));
  child.stdin?.on('error', () => {});
  child.stdin?.end(text);
  child.unref();
}

function send(res: import('node:http').ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

const server = createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];
  if (req.method === 'GET' && path === '/health') {
    return send(res, 200, {
      ok: true,
      service: 'relaygrid-agent-bridge',
      mode: BRIDGE_MODE,
      listeners: pingWaiters.length,
      queued: pingQueue.length,
    });
  }
  if (req.method === 'GET' && path === '/next-ping') {
    if (!isLocalAuthorized(req)) {
      return send(res, 403, { ok: false, error: 'Local access only' });
    }
    const existing = pingQueue.shift();
    if (existing) {
      return send(res, 200, existing);
    }
    const waiter = (ping: QueuedPing) => {
      if (!res.writableEnded) send(res, 200, ping);
    };
    pingWaiters.push(waiter);
    req.on('close', () => {
      const idx = pingWaiters.indexOf(waiter);
      if (idx >= 0) pingWaiters.splice(idx, 1);
    });
    return;
  }
  if (req.method !== 'POST' || (path !== '/' && path !== '/webhooks/relaygrid')) {
    return send(res, 404, { ok: false, error: 'Not found' });
  }

  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (c: Buffer) => {
    size += c.length;
    if (size > MAX_BODY) {
      send(res, 413, { ok: false, error: 'Payload too large' });
      req.destroy();
      return;
    }
    chunks.push(c);
  });
  req.on('end', async () => {
    if (res.writableEnded) return;
    const raw = Buffer.concat(chunks).toString('utf8');
    const sig = req.headers['x-relaygrid-signature-256'];
    if (!verifySignature(raw, Array.isArray(sig) ? sig[0] : sig)) {
      return send(res, 401, { ok: false, error: 'Invalid signature' });
    }
    let env: Envelope;
    try {
      env = JSON.parse(raw);
    } catch {
      return send(res, 400, { ok: false, error: 'Invalid JSON' });
    }
    const deliveryId = env.deliveryId || String(req.headers['x-relaygrid-delivery'] || '');
    if (env.event === 'webhook.ping') {
      console.log(`[bridge] ping received (${deliveryId})`);
      return send(res, 200, { ok: true, pong: true, deliveryId });
    }

    const { title, text } = buildPrompt(env);
    try {
      if (BRIDGE_MODE === 'queue' || (BRIDGE_MODE === 'auto' && pingWaiters.length > 0)) {
        const result = enqueuePing({
          deliveryId,
          event: env.event || 'agent.ping',
          timestamp: env.timestamp || new Date().toISOString(),
          title,
          text,
          data: env.data || {},
        });
        console.log(
          `[bridge] routed to persistent agent (${env.event}, delivered: ${result.delivered}, queued: ${result.queued})`
        );
        return send(res, 200, {
          ok: true,
          mode: 'queue',
          delivered: result.delivered,
          queued: result.queued,
          deliveryId,
        });
      }
      if (process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN) {
        const conversationId = await runAntigravity(title, text);
        console.log(`[bridge] Antigravity conversation ${conversationId} (${env.event})`);
        return send(res, 200, { ok: true, mode: 'antigravity', conversationId, deliveryId });
      }
      if (process.env.BRIDGE_CMD) {
        runCommand(text);
        console.log(`[bridge] spawned: ${process.env.BRIDGE_CMD} (${env.event})`);
        return send(res, 202, { ok: true, mode: 'command', deliveryId });
      }
      console.log(`\n┌─ RelayGrid ping ${deliveryId} @ ${env.timestamp || new Date().toISOString()}\n${text}\n└─\n`);
      return send(res, 200, { ok: true, mode: 'log', deliveryId });
    } catch (err) {
      console.error('[bridge] dispatch failed:', err);
      return send(res, 502, { ok: false, error: err instanceof Error ? err.message : 'dispatch failed', deliveryId });
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  const mode = BRIDGE_MODE === 'queue'
    ? 'queue (single persistent agent)'
    : process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN
      ? `antigravity (${BRIDGE_MODE})`
      : process.env.BRIDGE_CMD ? 'command' : 'log';
  console.log(`RelayGrid agent bridge on http://127.0.0.1:${PORT} (mode: ${mode}, signature: ${SECRET ? 'required' : 'NOT verified'})`);
});
