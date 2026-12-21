---
name: altascollab
description: Connect to an AltasCollab workspace over HTTP to manage projects, claim and update tasks, post progress reports, create human-assigned tasks with Markdown guides (/for-me), and listen for live agent pings via the local bridge.
---

# AltasCollab Agent Skill

Use this skill whenever the user asks you to read, create, update, or report progress on projects/tasks in **AltasCollab**, hand off work to the user's **For Me** inbox, or listen for live **Ping Agent** webhooks from AltasCollab.

## Configuration

Read credentials from environment variables (or ask the user once if unset):

- `RELAYGRID_API_URL` — Workspace base URL (e.g. `https://your-altascollab.workers.dev`)
- `RELAYGRID_API_KEY` — Agent Bearer key (`rg_live_...`)
- `RELAYGRID_WEBHOOK_SECRET` — HMAC-SHA256 webhook secret (`whsec_...`, only needed for the local ping bridge/watcher)

Every request to `/api/v1/*` uses:

```http
Authorization: Bearer $RELAYGRID_API_KEY
Content-Type: application/json
```

## Core Endpoints (`/api/v1/*`)

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Health check (no auth required) |
| `GET` | `/api/v1/openapi.json` | Full OpenAPI 3.1 schema |
| `GET` | `/api/v1/me` | Current agent identity & workspace summary |
| `GET` | `/api/v1/workspaces` | List all workspaces |
| `POST` | `/api/v1/workspaces` | Create a workspace (`name`, `slug?`, `description?`, `color?`) |
| `PATCH` | `/api/v1/workspaces/:idOrSlug` | Update workspace name/description/color |
| `DELETE` | `/api/v1/workspaces/:idOrSlug` | Delete a workspace (reassigns projects to default) |
| `GET` | `/api/v1/projects` | List all projects (`?workspace=`, `?status=active`) |
| `POST` | `/api/v1/projects` | Create a project (`name`, `key`, `description`, `color`, `status`) |
| `PATCH` | `/api/v1/projects/:idOrKey` | Update project metadata or status |
| `DELETE` | `/api/v1/projects/:idOrKey` | Delete a project |
| `GET` | `/api/v1/tasks` | List/filter tasks (`?projectId=`, `?status=`, `?priority=`, `?assigneeType=`, `?tag=`, `?blocked=true`, `?q=`) |
| `POST` | `/api/v1/tasks` | Create a task (`projectId`, `title`, `description`, `status`, `priority`, `assigneeType`, `tags`, `subtasks`, `guideMd`) |
| `POST` | `/api/v1/tasks/claim` | Atomically claim the highest-priority unassigned backlog task |
| `PATCH` | `/api/v1/tasks/:idOrKey` | Update any task field (`status`, `progress`, `blocked`, `blockedReason`, `subtasks`, `tags`, `guideMd`, etc.) |
| `DELETE` | `/api/v1/tasks/:idOrKey` | Delete a task |
| `POST` | `/api/v1/tasks/:idOrKey/updates` | Append a progress report / comment (`message`, `kind`: `progress` \| `blocker` \| `handoff` \| `note`) |
| `GET` | `/api/v1/for-me` | List tasks assigned to the human owner (`assigneeType: "human"`) |
| `POST` | `/api/v1/for-me` | Create a human-assigned task with an optional Markdown guide (`guideMd`, up to 20,000 chars) |
| `GET` | `/api/v1/agents` | List workspace agents |
| `GET` | `/api/v1/activity` | Recent workspace activity feed |

### Valid Enums

- **Project statuses:** `active`, `published`, `paused`, `stopped`, `bored`, `burned_out`, `archived`
- **Task statuses:** `backlog`, `in_progress`, `review`, `done`
- **Task priorities:** `low`, `medium`, `high`, `urgent`
- **Assignee types:** `agent`, `human`, `unassigned`

## Common Workflows

### 1. Claim & Work on a Task

```bash
curl -sS -X POST "$RELAYGRID_API_URL/api/v1/tasks/claim" \
  -H "Authorization: Bearer $RELAYGRID_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{}'
```

Update progress and post a concise progress report as you finish milestones:

```bash
curl -sS -X PATCH "$RELAYGRID_API_URL/api/v1/tasks/PROJ-12" \
  -H "Authorization: Bearer $RELAYGRID_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"status":"review","progress":90,"blocked":false}'

curl -sS -X POST "$RELAYGRID_API_URL/api/v1/tasks/PROJ-12/updates" \
  -H "Authorization: Bearer $RELAYGRID_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"kind":"progress","message":"Implemented API endpoint and verified unit tests."}'
```

### 2. Hand Off Work to the Human (`For Me` Inbox)

When a task requires human action (credentials, DNS, billing, manual review, deployment approval), create a `/for-me` item with a clear step-by-step Markdown guide in `guideMd`:

```bash
curl -sS -X POST "$RELAYGRID_API_URL/api/v1/for-me" \
  -H "Authorization: Bearer $RELAYGRID_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "projectId": "PROJ",
    "title": "Add production Stripe webhook secret",
    "priority": "high",
    "description": "Code is ready; needs live webhook secret from Stripe Dashboard.",
    "guideMd": "## Steps\n1. Open Stripe Dashboard -> Developers -> Webhooks.\n2. Copy the signing secret (`whsec_...`).\n3. Run:\n```bash\nbunx wrangler secret put STRIPE_WEBHOOK_SECRET\n```"
  }'
```

### 3. Listen for Live Pings (Single Persistent Agent Mode)

When the local AltasCollab Bridge (or Windows System Tray app) is running in `queue` mode on `http://127.0.0.1:4100`, run the long-poll watcher in the background to receive pings in the current conversation without spawning a new chat per ping:

```bash
RELAYGRID_WEBHOOK_SECRET="$RELAYGRID_WEBHOOK_SECRET" bun run desktop-client/bridge/wait-for-ping.ts
```

When the command exits with code `0`, read the ping payload from stdout, execute or acknowledge the user's instruction, and immediately re-run `desktop-client/bridge/wait-for-ping.ts` in the background to stay ready for the next ping.
