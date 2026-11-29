PRAGMA foreign_keys = ON;
ALTER TABLE users ADD COLUMN restricted_until INTEGER;
CREATE TABLE audit_logs (id TEXT PRIMARY KEY, actor_id TEXT REFERENCES users(id) ON DELETE SET NULL, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX audit_logs_recent ON audit_logs(created_at DESC,id DESC);
CREATE INDEX tracks_review ON tracks(status,created_at DESC,id DESC);
CREATE INDEX frequencies_pulse ON frequencies(status,created_at,id) WHERE visibility IN ('public','anonymous');
