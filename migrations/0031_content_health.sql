-- FE-2 + FE-3 (P0): persisted page content + link-health state.
--
-- content_text: readable page text captured for in-page full-text search
--   (indexed by the rebuilt bookmarks_fts below). Private bookmarks are never
--   captured or indexed here — PRIVATE_BOOKMARK_CLAUSE hides them everywhere.
-- content_fetched_at: when the extraction last succeeded (NULL = never).
-- health_*: last liveness probe result persisted so the health panel and the
--   scheduled link-health job share one source of truth.
ALTER TABLE bookmarks ADD COLUMN content_text TEXT;
ALTER TABLE bookmarks ADD COLUMN content_fetched_at TEXT;
ALTER TABLE bookmarks ADD COLUMN health_status TEXT;
ALTER TABLE bookmarks ADD COLUMN health_http INTEGER;
ALTER TABLE bookmarks ADD COLUMN health_checked_at TEXT;

-- Rebuild the FTS index with content_text included. The old triggers wrote
-- only four columns, so they must be dropped and recreated with the new one.
DROP TRIGGER IF EXISTS bookmarks_fts_ai;
DROP TRIGGER IF EXISTS bookmarks_fts_ad;
DROP TRIGGER IF EXISTS bookmarks_fts_au;
DROP TABLE IF EXISTS bookmarks_fts;

CREATE VIRTUAL TABLE bookmarks_fts USING fts5 (
  title,
  description,
  note,
  url,
  content_text,
  content = 'bookmarks',
  content_rowid = 'rowid',
  tokenize = 'trigram'
);

CREATE TRIGGER bookmarks_fts_ai AFTER INSERT ON bookmarks BEGIN
  INSERT INTO bookmarks_fts (rowid, title, description, note, url, content_text)
  VALUES (
    new.rowid,
    new.title,
    COALESCE(new.description, ''),
    COALESCE(new.note, ''),
    new.url,
    COALESCE(new.content_text, '')
  );
END;

CREATE TRIGGER bookmarks_fts_ad AFTER DELETE ON bookmarks BEGIN
  INSERT INTO bookmarks_fts (bookmarks_fts, rowid, title, description, note, url, content_text)
  VALUES (
    'delete',
    old.rowid,
    old.title,
    COALESCE(old.description, ''),
    COALESCE(old.note, ''),
    old.url,
    COALESCE(old.content_text, '')
  );
END;

-- Only re-index when an indexed column actually changed. Every bookmark update
-- (favourite, visit count, health probe) used to delete + reinsert the whole
-- row; with content_text carrying up to 20k characters that would turn a
-- health probe into a heavy FTS write for no benefit.
CREATE TRIGGER bookmarks_fts_au AFTER UPDATE ON bookmarks
WHEN new.title IS NOT old.title
  OR COALESCE(new.description, '') IS NOT COALESCE(old.description, '')
  OR COALESCE(new.note, '') IS NOT COALESCE(old.note, '')
  OR new.url IS NOT old.url
  OR COALESCE(new.content_text, '') IS NOT COALESCE(old.content_text, '')
BEGIN
  INSERT INTO bookmarks_fts (bookmarks_fts, rowid, title, description, note, url, content_text)
  VALUES (
    'delete',
    old.rowid,
    old.title,
    COALESCE(old.description, ''),
    COALESCE(old.note, ''),
    old.url,
    COALESCE(old.content_text, '')
  );
  INSERT INTO bookmarks_fts (rowid, title, description, note, url, content_text)
  VALUES (
    new.rowid,
    new.title,
    COALESCE(new.description, ''),
    COALESCE(new.note, ''),
    new.url,
    COALESCE(new.content_text, '')
  );
END;

-- Populate the rebuilt index from the content table (no-op on empty tables).
INSERT INTO bookmarks_fts (bookmarks_fts) VALUES ('rebuild');
