-- Short links (D135): the D1 database behind /s/<id>. Create it once and load this file:
--   npx wrangler d1 create patchboard-links          (copy the database_id it prints into worker/wrangler.toml)
--   npx wrangler d1 execute patchboard-links --remote --file worker/schema.sql --config worker/wrangler.toml
-- Every statement is safe to run twice. The tests load this same file into SQLite (npm run test:short).

-- one row per board. The id is made from the board's own hash, so the same board always gets the same link. A removed link keeps its row (data emptied, gone = 1):
-- that keeps the id taken and remembers the hash, so the same board cannot be put back by making the link again.
CREATE TABLE IF NOT EXISTS links (
  id TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  data TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  created INTEGER NOT NULL,
  opened INTEGER NOT NULL DEFAULT 0,
  last_opened INTEGER,
  alias TEXT UNIQUE,
  gone INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS links_created ON links (created);
CREATE INDEX IF NOT EXISTS links_hash ON links (hash);

-- how many links one person (a salted hash of the address, never the address) made in an hour (kind h) and a day (kind d)
CREATE TABLE IF NOT EXISTS rate (
  who TEXT NOT NULL,
  kind TEXT NOT NULL,
  win INTEGER NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (who, kind, win)
);

-- the salt for those hashes, made on first use
CREATE TABLE IF NOT EXISTS meta (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
