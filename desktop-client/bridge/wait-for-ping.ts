/**
 * Long-polls the local RelayGrid Agent Bridge for the next incoming ping,
 * prints it cleanly to stdout, and exits 0 so the hosting Antigravity
 * conversation wakes up automatically without spawning a new agent.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

let cfg: { port?: number; webhookSecret?: string } = {};
try {
  const raw = readFileSync(resolve(import.meta.dirname, '../tray/config.json'), 'utf8');
  cfg = JSON.parse(raw.replace(/^\uFEFF/, '')); // tolerate a BOM left by Windows editors
} catch {}

const PORT = Number(process.env.BRIDGE_PORT || cfg.port || 4100);
const SECRET = process.env.RELAYGRID_WEBHOOK_SECRET || cfg.webhookSecret || '';
const URL = `http://127.0.0.1:${PORT}/next-ping`;

async function main() {
  for (;;) {
    try {
      const res = await fetch(URL, {
        headers: SECRET ? { 'X-Bridge-Secret': SECRET } : {},
      });
      if (res.ok) {
        const ping = (await res.json()) as {
          deliveryId?: string;
          event?: string;
          timestamp?: string;
          title?: string;
          text?: string;
        };
        console.log(`=== RELAYGRID PING RECEIVED (${ping.deliveryId || 'unknown'}) ===`);
        console.log(`Event: ${ping.event || 'agent.ping'}`);
        if (ping.timestamp) console.log(`Time: ${ping.timestamp}`);
        console.log('');
        console.log(ping.text || '');
        process.exit(0);
      }
      if (res.status === 401 || res.status === 403) {
        console.error(`[wait-for-ping] Unauthorized (${res.status}) — check RELAYGRID_WEBHOOK_SECRET`);
        process.exit(1);
      }
    } catch {
      // Bridge might be restarting; wait briefly and retry
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}

main();
