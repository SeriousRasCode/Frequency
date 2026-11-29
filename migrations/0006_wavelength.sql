PRAGMA foreign_keys = ON;
CREATE TABLE resonances (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, frequency_id TEXT NOT NULL REFERENCES frequencies(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, PRIMARY KEY(user_id,frequency_id));
CREATE INDEX resonances_frequency ON resonances(frequency_id);
CREATE TABLE saved_tracks (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE RESTRICT, created_at INTEGER NOT NULL, PRIMARY KEY(user_id,track_id));
CREATE TABLE blocks (blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, PRIMARY KEY(blocker_id,blocked_id), CHECK(blocker_id<>blocked_id));
CREATE INDEX blocks_blocked ON blocks(blocked_id,blocker_id);
CREATE TABLE reports (id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, target_type TEXT NOT NULL CHECK(target_type IN ('frequency')), target_id TEXT NOT NULL REFERENCES frequencies(id) ON DELETE CASCADE, reason TEXT NOT NULL CHECK(reason IN ('spam','harassment','hate','other')), status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed','dismissed')), created_at INTEGER NOT NULL, UNIQUE(reporter_id,target_type,target_id));
CREATE INDEX reports_queue ON reports(status,created_at,id);
CREATE INDEX frequencies_discovery ON frequencies(status,created_at DESC,id DESC) WHERE visibility IN ('public','anonymous');
