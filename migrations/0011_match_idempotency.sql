PRAGMA foreign_keys = ON;
ALTER TABLE matches ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX matches_creator_idempotency ON matches(creator_id,idempotency_key) WHERE idempotency_key IS NOT NULL;
