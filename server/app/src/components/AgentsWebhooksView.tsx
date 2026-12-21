import { useMemo, useState, type FormEvent } from 'react';
import { Dropdown, MultiDropdown } from './Dropdown';
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import {
  createAgent,
  deleteAgent,
  dispatchAgentWebhook,
  rotateAgentCredentials,
  simulateInboundAgentWebhook,
  updateAgent,
} from '../services/workspaceService';
import {
  formatTimestamp,
  LIMITS,
  TASK_STATUS_COLUMNS,
  type Agent,
  type Task,
  type TaskStatus,
  type WebhookLog,
  type Workspace,
  type WorkspaceUser,
} from '../types/workspace';

interface AgentsWebhooksViewProps {
  user: WorkspaceUser;
  agents: Agent[];
  tasks: Task[];
  webhookLogs: WebhookLog[];
  workspaces?: Workspace[];
  defaultWorkspaceId?: string;
  relayConnected: boolean;
  activeTab?: ConsoleTab;
  onTabChange?: (tab: ConsoleTab) => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'error') => void;
  onRefresh: () => void;
}

type ConsoleTab = 'roster' | 'integration' | 'logs';

export function AgentsWebhooksView({
  user,
  agents,
  tasks,
  webhookLogs,
  workspaces = [],
  defaultWorkspaceId,
  relayConnected,
  activeTab: controlledTab,
  onTabChange,
  onNotify,
  onRefresh,
}: AgentsWebhooksViewProps) {
  const [internalTab, setInternalTab] = useState<ConsoleTab>('roster');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (tab: ConsoleTab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      setInternalTab(tab);
    }
  };

  // Agent Modal State
  const [showAgentForm, setShowAgentForm] = useState(false);
  const [editingAgent, setEditingAgent] = useState<Agent | null>(null);
  const [formName, setFormName] = useState('');
  const [formRole, setFormRole] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formWebhookUrl, setFormWebhookUrl] = useState('');
  const [formAllowedWorkspaces, setFormAllowedWorkspaces] = useState<string[]>([]);
  const [savingAgent, setSavingAgent] = useState(false);
  const [updatingAccessId, setUpdatingAccessId] = useState<string | null>(null);

  // One-time visible credentials after create/rotate
  const [freshCredential, setFreshCredential] = useState<{
    agentName: string;
    rawApiKey: string;
    webhookSecret: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [testingAgentId, setTestingAgentId] = useState<string | null>(null);

  // Ping Agent modal state
  const [pingAgent, setPingAgent] = useState<Agent | null>(null);
  const [pingTaskId, setPingTaskId] = useState('__none__');
  const [pingMessage, setPingMessage] = useState('');
  const [sendingPing, setSendingPing] = useState(false);

  const toggleRevealSecret = (key: string) => {
    setRevealedSecrets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Inbound Simulator State
  const [simAgentId, setSimAgentId] = useState('');
  const [simTaskId, setSimTaskId] = useState('');
  const [simEvent, setSimEvent] = useState('task.progress');
  const [simStatus, setSimStatus] = useState<TaskStatus>('in_progress');
  const [simProgress, setSimProgress] = useState(75);
  const [simMessage, setSimMessage] = useState(
    'Completed API endpoint integration and verified response schema.'
  );
  const [simArtifactUrl, setSimArtifactUrl] = useState('');
  const [runningSim, setRunningSim] = useState(false);

  // Delivery Log Filter & Expand State
  const [logDirectionFilter, setLogDirectionFilter] = useState<'all' | 'inbound' | 'outbound'>('all');
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [logSearch, setLogSearch] = useState('');
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-app-url';

  const effectiveSimAgentId =
    agents.some((a) => a.id === simAgentId) ? simAgentId : agents[0]?.id || '';
  const effectiveSimTaskId =
    tasks.some((t) => t.id === simTaskId) ? simTaskId : tasks[0]?.id || '';
  const selectedDocAgent = agents.find((a) => a.id === effectiveSimAgentId);
  const selectedDocTask = tasks.find((t) => t.id === effectiveSimTaskId);

  const filteredLogs = useMemo(() => {
    const query = logSearch.trim().toLowerCase();
    return webhookLogs.filter((l) => {
      if (logDirectionFilter !== 'all' && l.direction !== logDirectionFilter) {
        return false;
      }
      if (logStatusFilter === 'success' && !l.success) {
        return false;
      }
      if (logStatusFilter === 'failed' && l.success) {
        return false;
      }
      if (query) {
        const haystack = [l.agentName, l.event, l.endpoint, l.payloadPreview]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }
      return true;
    });
  }, [webhookLogs, logDirectionFilter, logStatusFilter, logSearch]);

  const copyText = async (label: string, text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      window.setTimeout(() => setCopiedKey(null), 1800);
      return true;
    } catch {
      onNotify('Clipboard access blocked by browser.', 'error');
      return false;
    }
  };

  const buildAgentSystemPrompt = (agent?: Agent) => {
    const agentName = agent?.name || 'YOUR_AGENT_NAME';
    const agentId = agent?.id || 'YOUR_AGENT_ID';
    const apiKeyValue = agent?.apiKey || 'YOUR_AGENT_API_KEY';
    const webhookSecretValue = agent?.webhookSecret || '';
    const sampleTaskKey = selectedDocTask?.taskKey || 'CORE-1';

    return [
      `# AltasCollab AI Agent Integration Instructions`,
      ``,
      `You are connected to **AltasCollab** with **full unrestricted workspace access** via \`/api/v1/*\`.`,
      ``,
      `## Connection & Auth`,
      `- **Base URL:** \`${originUrl}\``,
      `- **Agent Name:** \`${agentName}\``,
      `- **Agent ID:** \`${agentId}\``,
      `- **Auth Header:** \`Authorization: Bearer ${apiKeyValue}\``,
      ...(webhookSecretValue ? [`- **Webhook Signing Secret (HMAC-SHA256):** \`${webhookSecretValue}\``] : []),
      `- **OpenAPI 3.1 Spec:** \`GET ${originUrl}/api/v1/openapi.json\``,
      `- **Health Check:** \`GET ${originUrl}/api/v1/health\``,
      ``,
      `## Core Endpoints (Full Workspace Access)`,
      `### Identity & Workspace Telemetry`,
      `- \`GET ${originUrl}/api/v1/me\` — Verify credentials, check queue stats, and inspect workspace summary.`,
      `- \`GET ${originUrl}/api/v1/agents\` — List all registered agents in the workspace.`,
      `- \`GET ${originUrl}/api/v1/activity\` — Read recent human & agent task updates across all projects.`,
      `- \`GET ${originUrl}/api/v1/webhook-logs\` — Inspect inbound/outbound API & webhook delivery logs.`,
      `- \`GET ${originUrl}/api/v1/export\` — Export a full JSON snapshot of the workspace.`,
      `- \`GET ${originUrl}/api/v1/openapi.json\` — Fetch the complete machine-readable OpenAPI 3.1.0 schema.`,
      ``,
      `### Projects (Full CRUD)`,
      `- \`GET ${originUrl}/api/v1/projects\` — List all projects.`,
      `- \`POST ${originUrl}/api/v1/projects\` — Create a project (\`name\`, \`key\`, \`description\`, \`status\`).`,
      `- \`PATCH ${originUrl}/api/v1/projects/{projectId}\` — Update a project.`,
      `- \`DELETE ${originUrl}/api/v1/projects/{projectId}\` — Delete a project and its tasks.`,
      ``,
      `### Tasks (Full CRUD + Atomic Claim)`,
      `- \`GET ${originUrl}/api/v1/tasks?assignedToMe=true\` — List tasks (supports \`?assignedToMe=true\`, \`?status=\`, \`?projectId=\`, \`?q=\`, \`?tag=\`, \`?blocked=true|false\`).`,
      `- \`POST ${originUrl}/api/v1/tasks\` — Create a new task in any project.`,
      `- \`POST ${originUrl}/api/v1/tasks/claim\` — Atomically claim the next highest-priority \`backlog\` task and move it to \`in_progress\` (optional body: \`{"includeUnassigned": true, "projectId": "..."}\`).`,
      `- \`PATCH ${originUrl}/api/v1/tasks/{taskKey}\` — Full-field task editing by ID or \`taskKey\` (e.g. \`${sampleTaskKey}\`): \`title\`, \`description\`, \`guideMd\`, \`forHuman\`, \`priority\`, \`status\`, \`progress\`, \`assigneeType\`, \`assigneeId\`, \`assigneeName\`, \`dueDate\`, \`subtasks\`, \`tags\`, \`blocked\`, \`blockerReason\`, \`note\`.`,
      `- \`DELETE ${originUrl}/api/v1/tasks/{taskKey}\` — Permanently delete a task by ID or \`taskKey\`.`,
      `- \`POST ${originUrl}/api/v1/tasks/{taskKey}/updates\` — Post a structured update (\`kind\`: \`comment\` | \`progress\` | \`status_change\` | \`deliverable\` | \`blocker\`, \`message\`, optional \`artifactUrl\`).`,
      `- \`POST ${originUrl}/api/v1/webhooks/inbound\` — Push a lifecycle event (\`task.progress\`, \`task.deliverable\`, \`task.completed\`, \`task.blocked\`, \`task.comment\`) with \`taskKey\`, \`status\`, \`progress\`, \`message\`, and optional \`artifactUrl\`.`,
      ``,
      `### Assign Work to Human ("For Me" Queue + Markdown Guide)`,
      `- \`GET ${originUrl}/api/v1/for-me\` — List tasks assigned to the human owner (supports \`?status=\`, \`?projectId=\`).`,
      `- \`POST ${originUrl}/api/v1/for-me\` — Create a task assigned directly to the human owner with optional Markdown instructions (\`guideMd\`, up to 20,000 chars): \`{ projectId, title, description?, guideMd?, priority?, status?, dueDate?, tags?, subtasks? }\`.`,
      `- You can also pass \`"forHuman": true\` and \`"guideMd": "# Steps\\n..."\` on \`POST /api/v1/tasks\` or \`PATCH /api/v1/tasks/{taskKey}\`.`,
      ``,
      `## Recommended Execution Loop`,
      `1. Call \`GET /api/v1/me\` to confirm auth and inspect your queue.`,
      `2. Call \`POST /api/v1/tasks/claim\` (or \`GET /api/v1/tasks?assignedToMe=true\`) to pick up work.`,
      `3. Edit specs, subtasks, tags, or progress via \`PATCH /api/v1/tasks/{taskKey}\` and post milestones via \`POST /api/v1/tasks/{taskKey}/updates\`.`,
      `4. When blocked, set \`"blocked": true\` and \`"blockerReason"\`. When finished, report \`"status": "done"\` and \`"progress": 100\` with a deliverable URL via \`PATCH /api/v1/tasks/{taskKey}\` or \`POST /api/v1/webhooks/inbound\`.`,
    ].join('\n');
  };

  const handleCopySystemPrompt = async (agent: Agent | undefined, copyId: string) => {
    const ok = await copyText(copyId, buildAgentSystemPrompt(agent));
    if (ok) {
      onNotify(
        agent
          ? `Copied AI Agent System Prompt for ${agent.name}`
          : 'Copied AI Agent System Prompt',
        'success'
      );
    }
  };

  const openCreateForm = () => {
    setEditingAgent(null);
    setFormName('');
    setFormRole('');
    setFormDesc('');
    setFormWebhookUrl('');
    setFormAllowedWorkspaces(defaultWorkspaceId ? [defaultWorkspaceId] : []);
    setShowAgentForm(true);
  };

  const openEditForm = (agent: Agent) => {
    setEditingAgent(agent);
    setFormName(agent.name);
    setFormRole(agent.role);
    setFormDesc(agent.description);
    setFormWebhookUrl(agent.webhookUrl);
    setFormAllowedWorkspaces(Array.isArray(agent.allowedWorkspaceIds) ? agent.allowedWorkspaceIds : []);
    setShowAgentForm(true);
  };

  const handleUpdateAgentWorkspaces = async (agent: Agent, next: string[]) => {
    setUpdatingAccessId(agent.id);
    try {
      await updateAgent(agent.id, {
        name: agent.name,
        role: agent.role,
        description: agent.description,
        webhookUrl: agent.webhookUrl,
        status: agent.status,
        allowedWorkspaceIds: next,
      });
      onRefresh();
      onNotify(
        next.length === 0
          ? `${agent.name} now has access to all workspaces`
          : `Updated workspace access for ${agent.name}`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update workspace access.', 'error');
    } finally {
      setUpdatingAccessId(null);
    }
  };

  const handleSaveAgent = async (e: FormEvent) => {
    e.preventDefault();
    setSavingAgent(true);
    try {
      if (editingAgent) {
        await updateAgent(editingAgent.id, {
          name: formName,
          role: formRole,
          description: formDesc,
          webhookUrl: formWebhookUrl,
          status: editingAgent.status,
          allowedWorkspaceIds: formAllowedWorkspaces,
        });
        onNotify(`Updated ${formName}`, 'success');
      } else {
        const res = await createAgent(user.uid, {
          name: formName,
          role: formRole,
          description: formDesc,
          webhookUrl: formWebhookUrl,
          allowedWorkspaceIds: formAllowedWorkspaces,
        });
        setFreshCredential({
          agentName: formName.trim(),
          rawApiKey: res.rawApiKey,
          webhookSecret: res.webhookSecret,
        });
        onNotify(`Registered agent "${formName.trim()}" and issued API key`, 'success');
      }
      setShowAgentForm(false);
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save agent.', 'error');
    } finally {
      setSavingAgent(false);
    }
  };

  const handleToggleAgentStatus = async (agent: Agent) => {
    const nextStatus = agent.status === 'active' ? 'paused' : 'active';
    try {
      await updateAgent(agent.id, {
        name: agent.name,
        role: agent.role,
        description: agent.description,
        webhookUrl: agent.webhookUrl,
        status: nextStatus,
      });
      onRefresh();
      onNotify(
        `${agent.name} is now ${nextStatus === 'active' ? 'active' : 'paused'}`,
        'info'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update agent status.', 'error');
    }
  };

  const handleRotateKey = async (agent: Agent) => {
    try {
      const creds = await rotateAgentCredentials(agent.id);
      setFreshCredential({
        agentName: agent.name,
        rawApiKey: creds.rawApiKey,
        webhookSecret: creds.webhookSecret,
      });
      onRefresh();
      onNotify(`Rotated API key and signing secret for ${agent.name}`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Key rotation failed.', 'error');
    }
  };

  const handleDeleteAgent = async (agent: Agent) => {
    try {
      await deleteAgent(agent.id);
      setConfirmDeleteId(null);
      onRefresh();
      onNotify(`Removed ${agent.name}`, 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to remove agent.', 'error');
    }
  };

  const handleTestOutbound = async (agent: Agent) => {
    setTestingAgentId(agent.id);
    try {
      const res = await dispatchAgentWebhook(user, agent, 'webhook.ping', {
        message: 'AltasCollab connectivity verification ping',
        agentId: agent.id,
        workspaceTasksCount: tasks.length,
      });
      if (res.success) {
        onNotify(`Outbound ping succeeded (HTTP ${res.httpStatus} · ${res.durationMs}ms)`, 'success');
      } else {
        onNotify(res.error || `Outbound ping returned HTTP ${res.httpStatus}`, 'error');
      }
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Outbound ping failed.', 'error');
    } finally {
      setTestingAgentId(null);
    }
  };

  const openPing = (agent: Agent) => {
    if (!agent.webhookUrl) {
      onNotify(`${agent.name} has no Outbound Webhook URL. Add one to enable pings.`, 'info');
      openEditForm(agent);
      return;
    }
    setPingAgent(agent);
    setPingTaskId('__none__');
    setPingMessage('');
  };

  const handleSendPing = async (e: FormEvent) => {
    e.preventDefault();
    if (!pingAgent) return;
    const selectedTask = tasks.find((t) => t.id === pingTaskId);
    setSendingPing(true);
    try {
      const res = await dispatchAgentWebhook(user, pingAgent, 'agent.ping', {
        message: pingMessage.trim() || (selectedTask ? `Please work on ${selectedTask.taskKey}` : 'Ping from AltasCollab'),
        ...(selectedTask
          ? {
              taskId: selectedTask.id,
              taskKey: selectedTask.taskKey,
              title: selectedTask.title,
              description: selectedTask.description,
              status: selectedTask.status,
            }
          : {}),
      });
      if (res.success) {
        onNotify(`Pinged ${pingAgent.name} (HTTP ${res.httpStatus} · ${res.durationMs}ms)`, 'success');
        setPingAgent(null);
      } else {
        onNotify(res.error || `Ping returned HTTP ${res.httpStatus}`, 'error');
      }
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ping failed.', 'error');
    } finally {
      setSendingPing(false);
    }
  };

  const handleSimulateInbound = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveSimAgentId || !effectiveSimTaskId) {
      onNotify('Register an active agent and create at least one task first.', 'error');
      return;
    }
    setRunningSim(true);
    try {
      await simulateInboundAgentWebhook(user, effectiveSimAgentId, {
        event: simEvent,
        taskId: effectiveSimTaskId,
        status: simEvent === 'task.completed' ? 'done' : simStatus,
        progress: simEvent === 'task.completed' ? 100 : simProgress,
        blocked: simEvent === 'task.blocked',
        blockerReason: simEvent === 'task.blocked' ? simMessage : '',
        message: simMessage,
        artifactUrl: simArtifactUrl.trim(),
      });
      onRefresh();
      onNotify('Inbound webhook accepted and saved to Cloudflare D1', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Simulation failed.', 'error');
    } finally {
      setRunningSim(false);
    }
  };

  const docApiKey = selectedDocAgent?.apiKey || 'YOUR_AGENT_API_KEY';

  const bridgeSteps = [
    {
      id: 'bridge1',
      label: '1. Start the local bridge',
      cmd: `RELAYGRID_WEBHOOK_SECRET="${selectedDocAgent?.webhookSecret || '<webhookSecret>'}" bun run bridge`,
    },
    {
      id: 'bridge2',
      label: '2. Expose it with a tunnel',
      cmd: 'cloudflared tunnel --url http://localhost:4100',
    },
  ];

  const curlGetMe = `curl -s "${originUrl}/api/v1/me" \\
  -H "Authorization: Bearer ${docApiKey}"`;

  const curlGetTasks = `curl -s "${originUrl}/api/v1/tasks?assignedToMe=true" \\
  -H "Authorization: Bearer ${docApiKey}"`;

  const curlClaimTask = `curl -X POST "${originUrl}/api/v1/tasks/claim" \\
  -H "Authorization: Bearer ${docApiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "includeUnassigned": false
  }'`;

  const curlInboundWebhook = `curl -X POST "${originUrl}/api/v1/webhooks/inbound" \\
  -H "Authorization: Bearer ${docApiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "event": "task.progress",
    "taskKey": "${selectedDocTask?.taskKey || 'CORE-1'}",
    "status": "in_review",
    "progress": 85,
    "message": "Implemented handler and pushed tests.",
    "artifactUrl": "https://github.com/org/repo/pull/14"
  }'`;

  const curlPatchTask = `curl -X PATCH "${originUrl}/api/v1/tasks/${selectedDocTask?.taskKey || 'CORE-1'}" \\
  -H "Authorization: Bearer ${docApiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "status": "in_progress",
    "progress": 50,
    "note": "Started implementation phase."
  }'`;

  const curlForMe = `curl -X POST "${originUrl}/api/v1/for-me" \\
  -H "Authorization: Bearer ${docApiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "projectId": "${selectedDocTask?.projectId || 'YOUR_PROJECT_ID'}",
    "title": "Verify production API key rotation",
    "priority": "high",
    "guideMd": "# Steps\\n\\n1. Open the dashboard\\n2. Run:\\n\`\`\`bash\\nwrangler secret list\\n\`\`\`\\n- [ ] Confirm webhook returns 200"
  }'`;

  return (
    <div className="space-y-6 min-w-0">
      {/* Sub-navigation & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-neutral-800 rounded-md overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setActiveTab('roster')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'roster'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-900 dark:text-neutral-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'
            }`}
          >
            Agent Roster ({agents.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('integration')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'integration'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-900 dark:text-neutral-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'
            }`}
          >
            API Reference & Simulator
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'logs'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-900 dark:text-neutral-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'
            }`}
          >
            Delivery Logs ({webhookLogs.length})
          </button>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-4">
          <span className="text-xs text-slate-500 dark:text-neutral-400">
            Worker API:{' '}
            <span
              className={
                relayConnected
                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                  : 'text-amber-700 dark:text-amber-400 font-medium'
              }
            >
              {relayConnected ? 'Connected (D1)' : 'Reconnecting'}
            </span>
          </span>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Register Agent
          </button>
        </div>
      </div>

      {/* One-time Credential Reveal Banner */}
      {freshCredential && (
        <div className="bg-white dark:bg-neutral-900 border border-blue-300 dark:border-blue-500/40 rounded-lg p-5 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-neutral-100">
                Credentials Issued for {freshCredential.agentName}
              </h3>
              <p className="text-xs text-slate-600 dark:text-neutral-400">
                Your new API key and webhook signing secret are saved in your private workspace and
                can be viewed or copied anytime from the Agent Roster below.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFreshCredential(null)}
              aria-label="Dismiss credentials banner"
              className="p-1 text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded-md p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-500 dark:text-neutral-400">
                  Inbound REST API Bearer Key
                </div>
                <div className="font-mono text-xs text-slate-900 dark:text-neutral-100 truncate">
                  {freshCredential.rawApiKey}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void copyText('rawApiKey', freshCredential.rawApiKey)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-900 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded shrink-0 cursor-pointer"
              >
                {copiedKey === 'rawApiKey' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded-md p-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-500 dark:text-neutral-400">
                  HMAC-SHA256 Webhook Signing Secret
                </div>
                <div className="font-mono text-xs text-slate-900 dark:text-neutral-100 truncate">
                  {freshCredential.webhookSecret}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void copyText('webhookSecret', freshCredential.webhookSecret)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-900 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded shrink-0 cursor-pointer"
              >
                {copiedKey === 'webhookSecret' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: AGENT ROSTER */}
      {activeTab === 'roster' && (
        <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden">
          {agents.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
                No AI agents registered yet
              </h3>
              <p className="text-sm text-slate-600 dark:text-neutral-400 max-w-md mx-auto">
                Register your external AI agents to generate scoped REST API keys and configure
                outbound signed webhooks.
              </p>
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Register First Agent
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-neutral-800">
              {agents.map((agent) => {
                const assignedCount = tasks.filter(
                  (t) => t.assigneeType === 'agent' && t.assigneeId === agent.id
                ).length;
                return (
                  <div
                    key={agent.id}
                    className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-neutral-100">
                          {agent.name}
                        </h3>
                        <span className="text-xs text-slate-400 dark:text-neutral-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-slate-600 dark:text-neutral-400">{agent.role}</span>
                        <span className="text-xs text-slate-400 dark:text-neutral-600" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            agent.status === 'active'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {agent.status === 'active' ? 'Active' : 'Paused'}
                        </span>
                      </div>

                      {agent.description && (
                        <p className="text-xs text-slate-600 dark:text-neutral-400 max-w-2xl">{agent.description}</p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-neutral-400">
                        <span className="font-mono break-all">
                          Webhook: {agent.webhookUrl || 'Inbound API only'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {assignedCount} assigned {assignedCount === 1 ? 'task' : 'tasks'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {agent.lastSeenAt
                            ? `Last seen ${formatTimestamp(agent.lastSeenAt)}`
                            : 'Never seen'}
                        </span>
                      </div>

                      {/* Always-accessible API Key & Webhook Secret */}
                      <div className="pt-1.5 grid grid-cols-1 md:grid-cols-2 gap-2 max-w-2xl">
                        <div className="bg-slate-50 dark:bg-neutral-800/70 border border-slate-200 dark:border-neutral-700/80 rounded-md px-2.5 py-1.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400 dark:text-neutral-500">
                              API Key
                            </div>
                            {agent.apiKey ? (
                              <div className="font-mono text-[11px] text-slate-800 dark:text-neutral-200 truncate">
                                {revealedSecrets[`key-${agent.id}`]
                                  ? agent.apiKey
                                  : `${agent.apiKeyPrefix}${'•'.repeat(20)}`}
                              </div>
                            ) : (
                              <div className="font-mono text-[11px] text-slate-500 dark:text-neutral-400 truncate">
                                Key: {agent.apiKeyPrefix}... (click Rotate Key once to save viewable key)
                              </div>
                            )}
                          </div>
                          {agent.apiKey && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleRevealSecret(`key-${agent.id}`)}
                                aria-label={
                                  revealedSecrets[`key-${agent.id}`] ? 'Hide API key' : 'Show API key'
                                }
                                title={
                                  revealedSecrets[`key-${agent.id}`] ? 'Hide API key' : 'Show API key'
                                }
                                className="p-1 text-slate-500 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 rounded cursor-pointer"
                              >
                                {revealedSecrets[`key-${agent.id}`] ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  void copyText(`apikey-${agent.id}`, agent.apiKey!);
                                }}
                                aria-label="Copy API key"
                                title="Copy API key"
                                className="p-1 text-slate-500 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 rounded cursor-pointer"
                              >
                                {copiedKey === `apikey-${agent.id}` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="bg-slate-50 dark:bg-neutral-800/70 border border-slate-200 dark:border-neutral-700/80 rounded-md px-2.5 py-1.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400 dark:text-neutral-500">
                              Webhook Secret
                            </div>
                            {agent.webhookSecret ? (
                              <div className="font-mono text-[11px] text-slate-800 dark:text-neutral-200 truncate">
                                {revealedSecrets[`sec-${agent.id}`]
                                  ? agent.webhookSecret
                                  : `whsec_${'•'.repeat(20)}`}
                              </div>
                            ) : (
                              <div className="font-mono text-[11px] text-slate-500 dark:text-neutral-400 truncate">
                                Not set
                              </div>
                            )}
                          </div>
                          {agent.webhookSecret && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleRevealSecret(`sec-${agent.id}`)}
                                aria-label={
                                  revealedSecrets[`sec-${agent.id}`]
                                    ? 'Hide webhook secret'
                                    : 'Show webhook secret'
                                }
                                title={
                                  revealedSecrets[`sec-${agent.id}`]
                                    ? 'Hide webhook secret'
                                    : 'Show webhook secret'
                                }
                                className="p-1 text-slate-500 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 rounded cursor-pointer"
                              >
                                {revealedSecrets[`sec-${agent.id}`] ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  void copyText(`secret-${agent.id}`, agent.webhookSecret);
                                }}
                                aria-label="Copy webhook secret"
                                title="Copy webhook secret"
                                className="p-1 text-slate-500 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 rounded cursor-pointer"
                              >
                                {copiedKey === `secret-${agent.id}` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {workspaces.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-neutral-800/80 flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-neutral-400">
                            Workspace Access:
                          </span>
                          <MultiDropdown
                            values={agent.allowedWorkspaceIds || []}
                            onChange={(next) => void handleUpdateAgentWorkspaces(agent, next)}
                            disabled={updatingAccessId === agent.id}
                            allLabel="All Workspaces"
                            ariaLabel={`Workspace access for ${agent.name}`}
                            size="xs"
                            className="min-w-[180px]"
                            options={workspaces.map((ws) => ({
                              value: ws.id,
                              label: ws.name,
                              dotColor: ws.color,
                            }))}
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopySystemPrompt(agent, `prompt-${agent.id}`)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md cursor-pointer"
                      >
                        {copiedKey === `prompt-${agent.id}` ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            Copied Prompt
                          </>
                        ) : (
                          <>
                            <Bot className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                            Copy AI Agent System Prompt
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => openPing(agent)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Ping Agent
                      </button>

                      {agent.webhookUrl && (
                        <button
                          type="button"
                          onClick={() => void handleTestOutbound(agent)}
                          disabled={testingAgentId === agent.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 dark:text-blue-300 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 dark:border-blue-500/30 rounded-md cursor-pointer disabled:opacity-60"
                        >
                          <Webhook className="w-3.5 h-3.5" />
                          {testingAgentId === agent.id ? 'Pinging...' : 'Test Webhook'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleToggleAgentStatus(agent)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md cursor-pointer"
                      >
                        {agent.status === 'active' ? (
                          <>
                            <Pause className="w-3 h-3" />
                            Pause
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3" />
                            Activate
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleRotateKey(agent)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Rotate Key
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditForm(agent)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md cursor-pointer"
                      >
                        Edit
                      </button>

                      {confirmDeleteId === agent.id ? (
                        <div className="flex items-center gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() => void handleDeleteAgent(agent)}
                            className="px-2.5 py-1.5 text-white bg-red-600 hover:bg-red-700 rounded-md cursor-pointer"
                          >
                            Remove
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(agent.id)}
                          aria-label={`Remove ${agent.name}`}
                          className="p-1.5 text-slate-400 hover:text-red-600 dark:text-neutral-500 dark:hover:text-red-400 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: API REFERENCE & LIVE INBOUND SIMULATOR */}
      {activeTab === 'integration' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Endpoint Reference & Copyable Snippets */}
          <div className="xl:col-span-7 min-w-0 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-neutral-800 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
                  Agent REST API & Webhook Endpoints
                </h3>
                <p className="text-xs text-slate-500 dark:text-neutral-400">
                  Authenticate external workers with{' '}
                  <span className="font-mono text-slate-700 dark:text-neutral-300">Authorization: Bearer &lt;key&gt;</span>{' '}
                  or HMAC-SHA256 headers
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href="/api/v1/openapi.json"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 dark:text-blue-300 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 dark:border-blue-500/30 rounded-md transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  OpenAPI 3.1 Spec
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopySystemPrompt(selectedDocAgent, 'integration-prompt')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md cursor-pointer"
                >
                  {copiedKey === 'integration-prompt' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      Copied Prompt
                    </>
                  ) : (
                    <>
                      <Bot className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      Copy AI Agent System Prompt
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="p-5 space-y-5">
              <div className="bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 rounded-md p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-neutral-400">Workspace API Base URL</div>
                  <div className="font-mono text-xs text-slate-900 dark:text-neutral-100 truncate">{originUrl}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText('baseUrl', originUrl)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-200 dark:bg-neutral-900 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded shrink-0 cursor-pointer"
                >
                  {copiedKey === 'baseUrl' ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'baseUrl' ? 'Copied' : 'Copy'}
                </button>
              </div>

              {/* Snippet 1: GET /api/v1/me */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-neutral-200">
                    1. Verify Agent Identity & Queue Stats
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('curlMe', curlGetMe)}
                    className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-medium cursor-pointer"
                  >
                    {copiedKey === 'curlMe' ? 'Copied' : 'Copy curl'}
                  </button>
                </div>
                <pre className="text-xs font-mono text-slate-800 dark:text-neutral-200 bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-md p-3.5 overflow-x-auto max-w-full leading-relaxed">
                  {curlGetMe}
                </pre>
              </div>

              {/* Snippet 2: GET /api/v1/tasks */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-neutral-200">
                    2. Poll Assigned Task Queue
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('curlGet', curlGetTasks)}
                    className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-medium cursor-pointer"
                  >
                    {copiedKey === 'curlGet' ? 'Copied' : 'Copy curl'}
                  </button>
                </div>
                <pre className="text-xs font-mono text-slate-800 dark:text-neutral-200 bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-md p-3.5 overflow-x-auto max-w-full leading-relaxed">
                  {curlGetTasks}
                </pre>
              </div>

              {/* Snippet 3: POST /api/v1/tasks/claim */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-neutral-200">
                    3. Atomically Claim Next Backlog Task
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('curlClaim', curlClaimTask)}
                    className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-medium cursor-pointer"
                  >
                    {copiedKey === 'curlClaim' ? 'Copied' : 'Copy curl'}
                  </button>
                </div>
                <pre className="text-xs font-mono text-slate-800 dark:text-neutral-200 bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-md p-3.5 overflow-x-auto max-w-full leading-relaxed">
                  {curlClaimTask}
                </pre>
              </div>

              {/* Snippet 4: POST /api/v1/webhooks/inbound */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-neutral-200">
                    4. Send Inbound Webhook Event
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('curlWebhook', curlInboundWebhook)}
                    className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-medium cursor-pointer"
                  >
                    {copiedKey === 'curlWebhook' ? 'Copied' : 'Copy curl'}
                  </button>
                </div>
                <pre className="text-xs font-mono text-slate-800 dark:text-neutral-200 bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-md p-3.5 overflow-x-auto max-w-full leading-relaxed">
                  {curlInboundWebhook}
                </pre>
              </div>

              {/* Snippet 5: PATCH /api/v1/tasks/:taskKey */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-neutral-200">
                    5. Update Task Progress via REST PATCH
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('curlPatch', curlPatchTask)}
                    className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-medium cursor-pointer"
                  >
                    {copiedKey === 'curlPatch' ? 'Copied' : 'Copy curl'}
                  </button>
                </div>
                <pre className="text-xs font-mono text-slate-800 dark:text-neutral-200 bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-md p-3.5 overflow-x-auto max-w-full leading-relaxed">
                  {curlPatchTask}
                </pre>
              </div>

              {/* Snippet 6: POST /api/v1/for-me */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800 dark:text-neutral-200">
                    6. Assign Work to Human with Markdown Guide
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText('curlForMe', curlForMe)}
                    className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-medium cursor-pointer"
                  >
                    {copiedKey === 'curlForMe' ? 'Copied' : 'Copy curl'}
                  </button>
                </div>
                <pre className="text-xs font-mono text-slate-800 dark:text-neutral-200 bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-md p-3.5 overflow-x-auto max-w-full leading-relaxed">
                  {curlForMe}
                </pre>
              </div>

              {/* Local Agent Bridge */}
              <div className="space-y-2.5 bg-slate-50 dark:bg-neutral-800/50 border border-slate-200 dark:border-neutral-700 rounded-md p-4">
                <div className="text-xs font-semibold text-slate-800 dark:text-neutral-200">
                  Local Agent Bridge (Cloudflare Tunnel)
                </div>
                {bridgeSteps.map((s) => (
                  <div key={s.id} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-slate-500 dark:text-neutral-400">{s.label}</span>
                      <button
                        type="button"
                        onClick={() => void copyText(s.id, s.cmd)}
                        className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-medium cursor-pointer"
                      >
                        {copiedKey === s.id ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <pre className="text-xs font-mono text-slate-800 dark:text-neutral-200 bg-white dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-md p-2.5 overflow-x-auto">
                      {s.cmd}
                    </pre>
                  </div>
                ))}
                <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                  3. Paste the{' '}
                  <span className="font-mono">https://&lt;random&gt;.trycloudflare.com/webhooks/relaygrid</span>{' '}
                  URL into the agent&apos;s Outbound Webhook URL, then click Ping Agent.
                </p>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-neutral-800 text-xs text-slate-600 dark:text-neutral-400 space-y-1">
                <div className="font-semibold text-slate-800 dark:text-neutral-200">Outbound Webhook Verification</div>
                <p>
                  Every outbound dispatch includes{' '}
                  <span className="font-mono text-slate-800 dark:text-neutral-200">X-RelayGrid-Signature-256</span>{' '}
                  computed as <span className="font-mono">sha256=HMAC(secret, rawBody)</span>, plus{' '}
                  <span className="font-mono">X-RelayGrid-Event</span> and{' '}
                  <span className="font-mono">X-RelayGrid-Delivery</span>.
                </p>
              </div>
            </div>
          </div>

          {/* Right: Live Inbound Webhook Simulator */}
          <div className="xl:col-span-5 min-w-0 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-neutral-800">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
                Test Inbound Agent Callback
              </h3>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Simulate an external agent pushing a live update through the Cloudflare Worker webhook relay
              </p>
            </div>

            <form onSubmit={handleSimulateInbound} className="p-5 space-y-4">
              <div>
                <label htmlFor="sim-agent" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1">
                  Acting Agent
                </label>
                <Dropdown
                  value={effectiveSimAgentId}
                  onChange={setSimAgentId}
                  ariaLabel="Acting Agent"
                  className="w-full py-2"
                  placeholder="No agents registered"
                  disabled={agents.length === 0}
                  options={agents.map((a) => ({
                    value: a.id,
                    label: a.name,
                    meta: a.status,
                  }))}
                />
              </div>

              <div>
                <label htmlFor="sim-task" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1">
                  Target Task
                </label>
                <Dropdown
                  value={effectiveSimTaskId}
                  onChange={setSimTaskId}
                  ariaLabel="Target Task"
                  className="w-full py-2"
                  placeholder="No tasks available"
                  disabled={tasks.length === 0}
                  options={tasks.map((t) => ({
                    value: t.id,
                    label: t.title,
                    meta: t.taskKey,
                  }))}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sim-event" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1">
                    Event Type
                  </label>
                  <Dropdown
                    value={simEvent}
                    onChange={setSimEvent}
                    ariaLabel="Event Type"
                    className="w-full py-2"
                    options={[
                      { value: 'task.progress', label: 'task.progress' },
                      { value: 'task.deliverable', label: 'task.deliverable' },
                      { value: 'task.completed', label: 'task.completed' },
                      { value: 'task.blocked', label: 'task.blocked' },
                      { value: 'task.comment', label: 'task.comment' },
                    ]}
                  />
                </div>

                <div>
                  <label htmlFor="sim-status" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1">
                    Next Stage
                  </label>
                  <Dropdown
                    value={simStatus}
                    disabled={simEvent === 'task.completed'}
                    onChange={(v) => setSimStatus(v as TaskStatus)}
                    ariaLabel="Next Stage"
                    className="w-full py-2"
                    options={TASK_STATUS_COLUMNS.map((c) => ({
                      value: c.id,
                      label: c.label,
                    }))}
                  />
                </div>
              </div>

              {simEvent !== 'task.completed' && simEvent !== 'task.comment' && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="sim-progress" className="font-medium text-slate-700 dark:text-neutral-300">
                      Reported Progress
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-neutral-100">{simProgress}%</span>
                  </div>
                  <input
                    id="sim-progress"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={simProgress}
                    onChange={(e) => setSimProgress(Number(e.target.value))}
                    className="w-full accent-blue-600 dark:accent-blue-500 cursor-pointer"
                  />
                </div>
              )}

              <div>
                <label htmlFor="sim-message" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1">
                  Agent Update Message
                </label>
                <textarea
                  id="sim-message"
                  rows={2}
                  value={simMessage}
                  onChange={(e) => setSimMessage(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label htmlFor="sim-url" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1">
                  Artifact URL (optional)
                </label>
                <input
                  id="sim-url"
                  type="url"
                  value={simArtifactUrl}
                  onChange={(e) => setSimArtifactUrl(e.target.value)}
                  placeholder="https://github.com/org/repo/pull/42"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={
                  runningSim ||
                  !effectiveSimAgentId ||
                  !effectiveSimTaskId ||
                  selectedDocAgent?.status === 'paused'
                }
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {runningSim ? 'Sending Callback...' : 'Send Live Inbound Callback'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 3: DELIVERY LOGS */}
      {activeTab === 'logs' && (
        <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-neutral-100">
                API & Webhook Audit Trail
              </h3>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Click any row to inspect the recorded JSON payload preview
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-auto min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Filter agent, event, endpoint, payload..."
                  aria-label="Search delivery logs"
                  className="w-full sm:w-64 pl-8 pr-7 py-1.5 text-xs bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                />
                {logSearch && (
                  <button
                    type="button"
                    onClick={() => setLogSearch('')}
                    aria-label="Clear log search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-neutral-800 rounded-md">
                {(['all', 'success', 'failed'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setLogStatusFilter(status)}
                    className={`px-2.5 py-1 text-xs font-medium rounded capitalize cursor-pointer ${
                      logStatusFilter === status
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-900 dark:text-neutral-100'
                        : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-neutral-800 rounded-md">
                {(['all', 'inbound', 'outbound'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => setLogDirectionFilter(dir)}
                    className={`px-2.5 py-1 text-xs font-medium rounded capitalize cursor-pointer ${
                      logDirectionFilter === dir
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-neutral-900 dark:text-neutral-100'
                        : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-neutral-100'
                    }`}
                  >
                    {dir}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="text-sm text-slate-500 dark:text-neutral-400">
                No delivery logs recorded for this filter yet.
              </div>
              {(logSearch || logDirectionFilter !== 'all' || logStatusFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setLogSearch('');
                    setLogDirectionFilter('all');
                    setLogStatusFilter('all');
                  }}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile Log Cards (< md) */}
              <ul className="md:hidden divide-y divide-slate-100 dark:divide-neutral-800/80 text-xs">
                {filteredLogs.map((log) => {
                  const isExpanded = expandedLogId === log.id;
                  return (
                    <li
                      key={log.id}
                      onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                      className="p-3.5 space-y-1.5 hover:bg-slate-50 dark:hover:bg-neutral-800/50 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900 dark:text-neutral-100 truncate">{log.agentName}</span>
                        <span
                          className={`font-mono tabular-nums font-medium shrink-0 ${
                            log.success ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {log.httpStatus > 0 ? `HTTP ${log.httpStatus}` : 'Error'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-500 dark:text-neutral-400">
                        <span className="capitalize font-medium text-slate-700 dark:text-neutral-300">{log.direction}</span>
                        <span className="font-mono text-slate-700 dark:text-neutral-300">{log.event}</span>
                        <span className="font-mono tabular-nums">{log.durationMs}ms</span>
                        <span className="font-mono tabular-nums">{formatTimestamp(log.createdAt)}</span>
                      </div>
                      <div className="font-mono text-slate-500 dark:text-neutral-400 truncate">{log.endpoint}</div>
                      {isExpanded && log.payloadPreview && (
                        <pre className="mt-2 p-2.5 bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded text-[11px] text-slate-800 dark:text-neutral-200 whitespace-pre-wrap break-all">
                          {log.payloadPreview}
                        </pre>
                      )}
                    </li>
                  );
                })}
              </ul>

              {/* Desktop Table (>= md) */}
              <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-800/50 text-xs font-medium text-slate-500 dark:text-neutral-400">
                    <th className="py-2.5 px-4">Time</th>
                    <th className="py-2.5 px-4">Direction</th>
                    <th className="py-2.5 px-4">Agent</th>
                    <th className="py-2.5 px-4">Event</th>
                    <th className="py-2.5 px-4">Endpoint</th>
                    <th className="py-2.5 px-4 text-right">Result</th>
                    <th className="py-2.5 px-4 text-right">Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-neutral-800/80 text-xs">
                  {filteredLogs.map((log) => {
                    const isExpanded = expandedLogId === log.id;
                    return (
                      <tr
                        key={log.id}
                        onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                        className="hover:bg-slate-50 dark:hover:bg-neutral-800/50 cursor-pointer align-top"
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-neutral-400 whitespace-nowrap">
                          {formatTimestamp(log.createdAt)}
                        </td>
                        <td className="py-3 px-4 capitalize font-medium text-slate-700 dark:text-neutral-300 whitespace-nowrap">
                          {log.direction}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-neutral-100 whitespace-nowrap">
                          {log.agentName}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 dark:text-neutral-300 whitespace-nowrap">
                          {log.event}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-500 dark:text-neutral-400 max-w-xs">
                          <div className="truncate">{log.endpoint}</div>
                          {isExpanded && log.payloadPreview && (
                            <pre className="mt-2 p-2.5 bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded text-[11px] text-slate-800 dark:text-neutral-200 whitespace-pre-wrap break-all">
                              {log.payloadPreview}
                            </pre>
                          )}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap font-medium ${
                            log.success ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {log.httpStatus > 0 ? `HTTP ${log.httpStatus}` : 'Error'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-neutral-400 whitespace-nowrap">
                          {log.durationMs}ms
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Ping Agent Modal */}
      {pingAgent && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ping-modal-title"
        >
          <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
              <h2 id="ping-modal-title" className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
                Ping {pingAgent.name}
              </h2>
              <button
                type="button"
                onClick={() => setPingAgent(null)}
                aria-label="Close modal"
                className="p-1 text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSendPing} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                  Target Task (optional)
                </label>
                <Dropdown
                  value={pingTaskId}
                  onChange={setPingTaskId}
                  ariaLabel="Target Task"
                  className="w-full py-2"
                  options={[
                    { value: '__none__', label: 'None' },
                    ...tasks.map((t) => ({ value: t.id, label: t.title, meta: t.taskKey })),
                  ]}
                />
              </div>
              <div>
                <label htmlFor="ping-message" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                  Message / Instruction
                </label>
                <textarea
                  id="ping-message"
                  rows={4}
                  maxLength={LIMITS.UPDATE_MESSAGE_MAX}
                  value={pingMessage}
                  onChange={(e) => setPingMessage(e.target.value)}
                  placeholder="Check LITEBASE-5 and implement the fix"
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="pt-1 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setPingAgent(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-300 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingPing}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingPing ? 'Sending...' : 'Send Ping'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Agent Create / Edit Modal */}
      {showAgentForm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 dark:bg-black/70 flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="agent-modal-title"
        >
          <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg max-w-lg w-full max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 id="agent-modal-title" className="font-display text-base font-semibold text-slate-900 dark:text-neutral-100">
                  {editingAgent ? 'Edit AI Agent' : 'Register External AI Agent'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowAgentForm(false)}
                aria-label="Close modal"
                className="p-1 text-slate-400 hover:text-slate-700 dark:text-neutral-500 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAgent} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="agent-name" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                    Agent Name
                  </label>
                  <input
                    id="agent-name"
                    type="text"
                    required
                    maxLength={LIMITS.AGENT_NAME_MAX}
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Research Agent"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label htmlFor="agent-role" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                    Specialty / Role
                  </label>
                  <input
                    id="agent-role"
                    type="text"
                    required
                    maxLength={LIMITS.AGENT_ROLE_MAX}
                    value={formRole}
                    onChange={(e) => setFormRole(e.target.value)}
                    placeholder="e.g. Code Reviewer"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {workspaces.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                    Workspace Access
                  </label>
                  <MultiDropdown
                    values={formAllowedWorkspaces}
                    onChange={setFormAllowedWorkspaces}
                    allLabel="All Workspaces"
                    ariaLabel="Agent Workspace Access"
                    size="sm"
                    className="w-full"
                    options={workspaces.map((ws) => ({
                      value: ws.id,
                      label: ws.name,
                      dotColor: ws.color,
                    }))}
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400">
                    Leave on &ldquo;All Workspaces&rdquo; for full access, or check specific workspaces.
                  </p>
                </div>
              )}

              <div>
                <label htmlFor="agent-webhook" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                  Outbound Webhook URL (optional)
                </label>
                <input
                  id="agent-webhook"
                  type="url"
                  maxLength={LIMITS.URL_MAX}
                  value={formWebhookUrl}
                  onChange={(e) => setFormWebhookUrl(e.target.value)}
                  placeholder="https://your-agent-host.example.com/webhooks/relaygrid"
                  className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400">
                  Leave empty if this agent only polls the REST API or sends inbound callbacks.
                </p>
              </div>

              <div>
                <label htmlFor="agent-desc" className="block text-xs font-medium text-slate-700 dark:text-neutral-300 mb-1.5">
                  Notes & Capabilities
                </label>
                <textarea
                  id="agent-desc"
                  rows={3}
                  maxLength={LIMITS.AGENT_DESC_MAX}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="Describe what tasks this agent handles and what deliverables it produces..."
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-md text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowAgentForm(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 dark:text-neutral-300 dark:bg-neutral-800 dark:border-neutral-700 dark:hover:bg-neutral-700 rounded-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAgent}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md cursor-pointer"
                >
                  {savingAgent
                    ? 'Saving...'
                    : editingAgent
                      ? 'Save Agent'
                      : 'Register & Issue Key'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
