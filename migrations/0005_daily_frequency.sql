PRAGMA foreign_keys = ON;
CREATE TABLE frequencies (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE RESTRICT,
  thought TEXT,
  private_note TEXT,
  visibility TEXT NOT NULL CHECK(visibility IN ('public','anonymous','private')),
  status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','archived','removed')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
  idempotency_key TEXT,
  request_hash TEXT,
  UNIQUE(user_id,id),
  UNIQUE(user_id,idempotency_key),
  CHECK(expires_at=created_at+86400000)
);
CREATE INDEX frequencies_public ON frequencies(status,visibility,expires_at,id);
CREATE INDEX frequencies_owner ON frequencies(user_id,created_at DESC,id DESC);
CREATE TABLE frequency_moods (
  frequency_id TEXT NOT NULL REFERENCES frequencies(id) ON DELETE CASCADE,
  mood_id TEXT NOT NULL REFERENCES moods(id) ON DELETE RESTRICT,
  PRIMARY KEY(frequency_id,mood_id)
);
CREATE INDEX frequency_moods_mood ON frequency_moods(mood_id,frequency_id);
CREATE TABLE active_frequencies (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  frequency_id TEXT NOT NULL UNIQUE,
  FOREIGN KEY(user_id,frequency_id) REFERENCES frequencies(user_id,id) ON DELETE CASCADE
);
CREATE TABLE frequency_write_guard (value INTEGER NOT NULL CHECK(value=1));
