-- RelayGrid D1 Schema Enhancements (0002)
ALTER TABLE tasks ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';

CREATE INDEX IF NOT EXISTS idx_task_updates_owner ON task_updates(owner_id, created_at DESC);
