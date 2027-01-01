-- FE-1 (P0): background scheduler ledger.
--
-- One row per (user, kind) recording the last execution of a scheduled job
-- driven by POST /api/jobs/tick. Due-ness is still derived from the source
-- tables (feeds.cadence + last_fetched_at, backup_targets.frequency +
-- last_run_at, snapshot staleness, bookmarks.health_checked_at) so this table
-- is a run ledger / observability surface, never a second source of truth.
--
-- kind: 'feeds' | 'backup' | 'snapshots' | 'link_health'
CREATE TABLE IF NOT EXISTS scheduled_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  last_run_at TEXT,
  last_status TEXT,                 -- 'ok' | 'partial' | 'failed' | NULL
  last_error TEXT,
  detail TEXT,                      -- JSON summary of the last run
  next_run_at TEXT,                 -- advisory: when the job is next expected to run
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_scheduled_jobs_user_kind
  ON scheduled_jobs(user_id, kind);
CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_next
  ON scheduled_jobs(next_run_at);
