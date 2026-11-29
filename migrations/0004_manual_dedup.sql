PRAGMA foreign_keys = ON;
CREATE UNIQUE INDEX artists_normalized_unique ON artists(normalized_name);
CREATE TABLE manual_track_keys (fingerprint TEXT PRIMARY KEY, track_id TEXT NOT NULL UNIQUE REFERENCES tracks(id) ON DELETE RESTRICT);
