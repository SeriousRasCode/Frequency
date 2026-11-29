PRAGMA foreign_keys = ON;
CREATE TABLE song_letters (id TEXT PRIMARY KEY, sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE RESTRICT, message TEXT, signed INTEGER NOT NULL CHECK(signed IN (0,1)), token_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER, idempotency_key TEXT, request_hash TEXT, CHECK(expires_at>created_at), UNIQUE(sender_id,idempotency_key));
CREATE INDEX song_letters_sender ON song_letters(sender_id,created_at DESC,id DESC);
CREATE INDEX song_letters_expiry ON song_letters(expires_at);
CREATE TABLE letter_reports (id TEXT PRIMARY KEY, letter_id TEXT NOT NULL REFERENCES song_letters(id) ON DELETE CASCADE, reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL, reason TEXT NOT NULL CHECK(reason IN ('spam','harassment','hate','other')), status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed','dismissed')), created_at INTEGER NOT NULL, network_bucket TEXT NOT NULL, UNIQUE(letter_id,network_bucket));
CREATE INDEX letter_reports_queue ON letter_reports(status,created_at,id);
