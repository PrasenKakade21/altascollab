CREATE TABLE IF NOT EXISTS tasks_bak AS SELECT * FROM tasks;
CREATE TABLE IF NOT EXISTS task_updates_bak AS SELECT * FROM task_updates;

CREATE TABLE projects_new (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  key TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'published', 'paused', 'stopped', 'bored', 'burned_out', 'archived')),
  task_seq INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO projects_new SELECT * FROM projects;
DROP TABLE projects;
ALTER TABLE projects_new RENAME TO projects;
CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id, created_at DESC);

INSERT OR IGNORE INTO tasks SELECT * FROM tasks_bak;
INSERT OR IGNORE INTO task_updates SELECT * FROM task_updates_bak;
DROP TABLE tasks_bak;
DROP TABLE task_updates_bak;
