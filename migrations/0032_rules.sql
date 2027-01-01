-- FE-8 (P1): deterministic automation rules ("if … then …") that run BEFORE
-- the AI organise pass and are never overridden by it, plus a per-run audit
-- trail so a mis-configured rule can be undone.
--
-- rules: one row per user rule. Conditions and actions are stored as JSON so
-- the engine can evolve without further migrations; the shapes are validated
-- server-side on every write (functions/_lib/rules.ts).
-- rule_runs: one row per (rule, bookmark) a rule actually touched, carrying a
-- compact undo payload (added tag ids, collection membership, previous flags).

CREATE TABLE IF NOT EXISTS rules (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  name          TEXT NOT NULL,
  enabled       INTEGER NOT NULL DEFAULT 1,
  priority      INTEGER NOT NULL DEFAULT 100,
  condition_json TEXT NOT NULL,
  action_json   TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rules_user ON rules(user_id, enabled, priority);

CREATE TABLE IF NOT EXISTS rule_runs (
  id          TEXT PRIMARY KEY,
  rule_id     TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  bookmark_id TEXT NOT NULL,
  applied_at  TEXT NOT NULL,
  undo_json   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rule_runs_rule ON rule_runs(rule_id, applied_at);
CREATE INDEX IF NOT EXISTS idx_rule_runs_user ON rule_runs(user_id, applied_at);
