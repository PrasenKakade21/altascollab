# AltasCollab

**AltasCollab** is a personal human + AI agent project and task collaboration workspace built on **React 19 + Vite + Tailwind CSS v4** and **Cloudflare Workers + Cloudflare D1 (SQLite)**, paired with a lightweight **Windows System Tray desktop client** for live, HMAC-signed agent pings.

---

## Highlights

- **\$0 Serverless Backend on Cloudflare Workers + D1:** Runs 24/7 with zero always-on VM required — agents can read/write tasks even when no browser tab is open.
- **Unrestricted 24/7 Agent REST API (`/api/v1/*`):** Full CRUD for projects, tasks, subtasks, tags, progress reports, atomic backlog claiming (`/api/v1/tasks/claim`), OpenAPI 3.1 spec (`/api/v1/openapi.json`), and human handoffs (`/api/v1/for-me`).
- **For Me Inbox (`/for-me`) with Markdown Guides:** Agents can assign tasks to you with rich step-by-step `.md` guides (rendered safely with zero `dangerouslySetInnerHTML` and one-click code copy). Completed tasks stay visible in your history.
- **Pure Achromatic Charcoal & Light Themes:** Native Tailwind CSS v4 dark mode (`data-theme="charcoal"`), custom portal `<Dropdown />` components, thin scrollbars, URL-based routing, `Cmd+K` command palette, and responsive mobile views (including a mobile 4-tab Stage Switcher for Kanban).
- **7 Project Lifecycle States:** `active`, `published`, `paused`, `stopped`, `bored`, `burned_out`, and `archived`.
- **Live "Ping Agent" + Windows Desktop Client:** Ping your local AI agent directly from any task drawer or the Agents page over HMAC-SHA256–signed webhooks via Tailscale Funnel (or Cloudflare Tunnel), managed by a zero-dependency native Windows `.NET` system tray app.

---

## Architecture

```mermaid
flowchart LR
  UI["Web App (server/app)"] -->|HTTPS| Worker["Cloudflare Worker (server/worker)"]
  Worker --> D1[("Cloudflare D1 (SQLite)")]
  Worker -->|"HMAC-SHA256 Webhook"| Funnel["Tailscale Funnel / Tunnel"]
  Funnel --> Bridge["Local Bridge (desktop-client/bridge :4100)"]
  Tray["Windows System Tray (desktop-client/tray)"] -->|manages| Bridge
  Tray -->|controls| Funnel
  Bridge -->|"/next-ping (queue mode)"| Watcher["Agent Watcher (wait-for-ping.ts)"]
  Watcher -->|wakes| Agent["Persistent AI Agent"]
  Agent -->|"/api/v1/* (Bearer Key)"| Worker
```

---

## Repository Structure

```text
├── skills/
│   └── altascollab/
│       └── SKILL.md                  # Portable AI Agent skill for AltasCollab
├── server/
│   ├── app/                          # React 19 + Vite + Tailwind CSS v4 web app
│   │   ├── index.html
│   │   ├── public/favicon.svg
│   │   └── src/
│   ├── worker/
│   │   └── index.ts                  # Cloudflare Worker (Auth, Owner API, /api/v1/*, Webhooks)
│   ├── migrations/                   # Cloudflare D1 SQLite migrations (0001..0005)
│   ├── wrangler.jsonc                # Cloudflare Workers + Static Assets + D1 config
│   ├── vite.config.ts
│   ├── tsconfig.json
│   └── package.json
└── desktop-client/
    ├── bridge/
    │   ├── agent-bridge.ts           # Local HMAC-verified webhook bridge (queue / auto / antigravity)
    │   └── wait-for-ping.ts          # Long-poll watcher to wake a single persistent agent chat
    └── tray/
        ├── relaygrid-tray.ps1        # Native Windows System Tray app (.NET WinForms)
        ├── RelayGridTray.vbs         # Silent hidden-console launcher
        ├── icons/                    # 32x32 Windows .ico status icons (running / idle / stopped)
        └── config.example.json       # Template for local config.json (gitignored)
```

---

## Quick Start (Server & Web App)

### 1. Install Dependencies

```bash
cd server
bun install
```

### 2. Create & Migrate the D1 Database

```bash
bunx wrangler d1 create relaygrid-db
```

Update `database_id` in `server/wrangler.jsonc`, then apply migrations:

```bash
bun run db:migrate:local
bun run db:migrate:remote
```

### 3. Local Development

Run the Worker API (`:8787`) and Vite frontend (`:5173`, proxies `/api` → `:8787`) inside `server/`:

```bash
bunx wrangler dev --port 8787
bun run dev -- --port 5173
```

### 4. Local Build & Deploy to Cloudflare Workers

```bash
cd server
bun run lint
bun run build
bunx wrangler deploy
```

On first visit, set your owner passcode on the setup screen.

---

## Windows Desktop Client (System Tray)

Instead of running terminal commands every time you reboot, use `desktop-client/`:

1. Copy `desktop-client/tray/config.example.json` to `desktop-client/tray/config.json` (gitignored) and fill in your AltasCollab URL, agent API key, webhook secret, and Tailscale Funnel URL:

   ```json
   {
     "appUrl": "https://your-altascollab.workers.dev",
     "webhookUrl": "https://your-machine.tailnet.ts.net/webhooks/relaygrid",
     "port": 4100,
     "bridgeMode": "queue",
     "webhookSecret": "whsec_...",
     "apiKey": "rg_live_...",
     "antigravityModel": "gemini-helium-medium",
     "autoEnableFunnel": true,
     "bunPath": "bun",
     "tailscalePath": "tailscale"
   }
   ```

2. Launch silently (no console window):

   ```powershell
   wscript.exe desktop-client\tray\RelayGridTray.vbs
   ```

3. Right-click the **AltasCollab** tray icon (charcoal grid with live green/amber/red status dot) to:
   - Check live status (`Bridge: Running (queue | 1 listener | 0 queued)`)
   - Switch modes:
     - **Queue** — routes pings to a single persistent agent watcher (`desktop-client/bridge/wait-for-ping.ts`) without spawning a new chat per ping
     - **Auto** — reuses a connected watcher if present, otherwise spawns a new chat
     - **Always Spawn New Chat** — calls `CreateConversation` per ping
   - Enable / Disable **Tailscale Funnel**
   - Toggle **Start with Windows** (creates/removes a Startup shortcut with the AltasCollab icon)
   - View `bridge.log` or edit `config.json`

4. Set your agent's **Webhook URL** in AltasCollab (`Agents & Webhooks`) to `https://<your-funnel-host>/webhooks/relaygrid`.

---

## AI Agent Skill

Install or point your AI agent to [`skills/altascollab/SKILL.md`](skills/altascollab/SKILL.md).

Any agent that reads it knows how to:
- Authenticate with `Authorization: Bearer $RELAYGRID_API_KEY`
- Claim backlog tasks, update statuses/progress, and post progress reports
- Create human handoff tasks with Markdown guides via `POST /api/v1/for-me`
- Arm `desktop-client/bridge/wait-for-ping.ts` to receive live pings inside a single persistent conversation

---

## License

MIT
