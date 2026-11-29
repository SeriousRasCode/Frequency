PRAGMA foreign_keys = ON;
CREATE TABLE collections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 100),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility='private'),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX collections_owner ON collections(user_id,created_at DESC,id DESC);
CREATE TABLE collection_tracks (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE RESTRICT,
  position INTEGER NOT NULL CHECK(position>=0),
  added_at INTEGER NOT NULL,
  PRIMARY KEY(collection_id,track_id),
  UNIQUE(collection_id,position)
);
CREATE INDEX collection_tracks_order ON collection_tracks(collection_id,position);
CREATE TABLE collection_write_guard (value INTEGER NOT NULL CHECK(value=1));
