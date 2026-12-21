-- 0007_agent_workspaces.sql: Scope agents per workspace

ALTER TABLE agents ADD COLUMN workspace_id TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_agents_workspace ON agents(owner_id, workspace_id);
