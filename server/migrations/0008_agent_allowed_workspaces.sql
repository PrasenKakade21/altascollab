-- 0008_agent_allowed_workspaces.sql: Multi-workspace access control per agent ([] = all workspaces)

ALTER TABLE agents ADD COLUMN allowed_workspaces_json TEXT NOT NULL DEFAULT '[]';
