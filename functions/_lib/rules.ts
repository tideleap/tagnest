import type { Env } from './env';
import { ensureTags, PRIVATE_BOOKMARK_CLAUSE } from './db';
import { newId, nowIso } from './ids';

/**
 * FE-8 — deterministic automation rules ("if … then …").
 *
 * Rules are the user's *intent*; the AI organise pass is a *guess*. They
 * therefore run before AI enrichment on every creation path (manual save /
 * extension / share target, import, sync push, RSS item) and are never
 * overwritten by it: AI tagging is additive (INSERT OR IGNORE on
 * bookmark_tags) and never archives, so the two layers compose.
 *
 * The engine is a pure function over a bookmark snapshot plus a thin IO layer.
 * Deliberately NO regex conditions: substring and host matching cover the
 * realistic cases and remove the ReDoS / CPU-abuse surface entirely.
 */

export const MAX_RULES_PER_USER = 50;
export const MAX_CONDITION_VALUE = 200;
export const MAX_ACTION_TAGS = 10;
export const MAX_DRY_RUN_SCAN = 200;
export const MAX_APPLY_PER_RUN = 2000;
export const MAX_UNDO_ROWS = 1000;

export type RuleConditionType = 'domain' | 'url_prefix' | 'title_contains' | 'has_tag' | 'source';

/** Where a bookmark entered the library. Evaluated only at creation triggers. */
export type RuleSource = 'manual' | 'extension' | 'import' | 'sync' | 'feed';

export const RULE_CONDITION_TYPES: RuleConditionType[] = [
  'domain',
  'url_prefix',
  'title_contains',
  'has_tag',
  'source',
];

export const RULE_SOURCES: RuleSource[] = ['manual', 'extension', 'import', 'sync', 'feed'];

export interface RuleCondition {
  type: RuleConditionType;
  value: string;
}

export interface RuleAction {
  addTags?: string[];
  collectionId?: string | null;
  archive?: boolean;
  favorite?: boolean;
}

export interface RuleRecord {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  condition: RuleCondition;
  action: RuleAction;
  createdAt: string;
  updatedAt: string;
}

export interface RuleSnapshot {
  id: string;
  url: string;
  title: string;
  tagNames: string[];
}

export interface RuleUndo {
  addedTagIds: string[];
  addedCollectionId: string | null;
  prevArchived: number | null;
  prevFavorite: number | null;
}

/* ------------------------------------------------------------------ *
 * Validation
 * ------------------------------------------------------------------ */

function cleanValue(input: unknown): string {
  return typeof input === 'string' ? input.trim().slice(0, MAX_CONDITION_VALUE) : '';
}

export function validateCondition(input: unknown): RuleCondition | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const type = raw.type as RuleConditionType;
  if (!RULE_CONDITION_TYPES.includes(type)) return null;
  const value = cleanValue(raw.value);
  if (!value) return null;
  if (type === 'source' && !RULE_SOURCES.includes(value as RuleSource)) return null;
  return { type, value };
}

export function validateAction(input: unknown): RuleAction | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Record<string, unknown>;
  const action: RuleAction = {};

  if (Array.isArray(raw.addTags)) {
    const tags = [
      ...new Map(
        raw.addTags
          .map((t) => (typeof t === 'string' ? t.trim().replace(/\s+/g, ' ') : ''))
          .filter((t) => t.length > 0 && t.length <= 60)
          .map((t) => [t.toLowerCase(), t] as const),
      ).values(),
    ].slice(0, MAX_ACTION_TAGS);
    if (tags.length > 0) action.addTags = tags;
  }
  if (typeof raw.collectionId === 'string' && raw.collectionId.trim()) {
    action.collectionId = raw.collectionId.trim();
  }
  if (raw.archive === true) action.archive = true;
  if (raw.favorite === true) action.favorite = true;

  const empty =
    (!action.addTags || action.addTags.length === 0) &&
    !action.collectionId &&
    action.archive !== true &&
    action.favorite !== true;
  return empty ? null : action;
}

/* ------------------------------------------------------------------ *
 * Matching (pure)
 * ------------------------------------------------------------------ */

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function matchCondition(
  condition: RuleCondition,
  snapshot: { url: string; title: string; tagNames: string[]; source?: RuleSource | null },
): boolean {
  const { type, value } = condition;
  const needle = value.toLowerCase();
  switch (type) {
    case 'domain': {
      const host = hostOf(snapshot.url);
      if (!host) return false;
      return host === needle || host.endsWith(`.${needle}`);
    }
    case 'url_prefix':
      return snapshot.url.toLowerCase().startsWith(needle);
    case 'title_contains':
      return snapshot.title.toLowerCase().includes(needle);
    case 'has_tag':
      return snapshot.tagNames.some((t) => t.toLowerCase() === needle);
    case 'source':
      return snapshot.source != null && snapshot.source === (value as RuleSource);
    default:
      return false;
  }
}

export function ruleMatches(rule: RuleRecord, snapshot: RuleSnapshot & { source?: RuleSource | null }): boolean {
  if (!rule.enabled) return false;
  return matchCondition(rule.condition, snapshot);
}

/* ------------------------------------------------------------------ *
 * Persistence helpers
 * ------------------------------------------------------------------ */

interface RuleRow {
  id: string;
  name: string;
  enabled: number;
  priority: number;
  condition_json: string;
  action_json: string;
  created_at: string;
  updated_at: string;
}

function parseRule(row: RuleRow): RuleRecord | null {
  let condition: unknown;
  let action: unknown;
  try {
    condition = JSON.parse(row.condition_json);
    action = JSON.parse(row.action_json);
  } catch {
    return null;
  }
  const cond = validateCondition(condition);
  const act = validateAction(action);
  if (!cond || !act) return null;
  return {
    id: row.id,
    name: row.name,
    enabled: Number(row.enabled) === 1,
    priority: Number(row.priority ?? 100),
    condition: cond,
    action: act,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function serializeRule(record: {
  name: string;
  enabled: boolean;
  priority: number;
  condition: RuleCondition;
  action: RuleAction;
}): { conditionJson: string; actionJson: string } {
  return {
    conditionJson: JSON.stringify(record.condition),
    actionJson: JSON.stringify(record.action),
  };
}

export async function loadRules(env: Env, userId: string, opts?: { enabledOnly?: boolean }): Promise<RuleRecord[]> {
  const where = opts?.enabledOnly ? 'AND enabled = 1' : '';
  const rows = await env.DB.prepare(
    `SELECT id, name, enabled, priority, condition_json, action_json, created_at, updated_at
       FROM rules
      WHERE user_id = ? ${where}
      ORDER BY priority ASC, created_at ASC`,
  )
    .bind(userId)
    .all<RuleRow>();
  return rows.results.map(parseRule).filter((r): r is RuleRecord => r !== null);
}

export async function loadSingleRule(env: Env, userId: string, id: string): Promise<RuleRecord | null> {
  const row = await env.DB.prepare(
    `SELECT id, name, enabled, priority, condition_json, action_json, created_at, updated_at
       FROM rules
      WHERE id = ? AND user_id = ? LIMIT 1`,
  )
    .bind(id, userId)
    .first<RuleRow>();
  return row ? parseRule(row) : null;
}

export async function countRules(env: Env, userId: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM rules WHERE user_id = ?`)
    .bind(userId)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

/* ------------------------------------------------------------------ *
 * Application
 * ------------------------------------------------------------------ */

async function loadSnapshots(
  env: Env,
  userId: string,
  bookmarkIds: string[],
): Promise<Map<string, RuleSnapshot>> {
  const out = new Map<string, RuleSnapshot>();
  if (bookmarkIds.length === 0) return out;
  const ids = [...new Set(bookmarkIds)].slice(0, 100);
  const ph = ids.map(() => '?').join(',');
  const rows = await env.DB.prepare(
    `SELECT b.id, b.url, b.title FROM bookmarks b
      WHERE b.user_id = ? AND b.deleted_at IS NULL AND b.id IN (${ph})`,
  )
    .bind(userId, ...ids)
    .all<{ id: string; url: string; title: string }>();
  for (const r of rows.results) {
    out.set(r.id, { id: r.id, url: r.url, title: r.title, tagNames: [] });
  }
  if (out.size === 0) return out;
  const linkRows = await env.DB.prepare(
    `SELECT bt.bookmark_id, t.name FROM bookmark_tags bt
       JOIN tags t ON t.id = bt.tag_id
      WHERE t.user_id = ? AND bt.bookmark_id IN (${ph})`,
  )
    .bind(userId, ...ids)
    .all<{ bookmark_id: string; name: string }>();
  for (const r of linkRows.results) {
    out.get(r.bookmark_id)?.tagNames.push(r.name);
  }
  return out;
}

/** Applies one rule's action set to one bookmark; returns the undo payload or null. */
export async function applyRuleAction(
  env: Env,
  userId: string,
  rule: RuleRecord,
  snapshot: RuleSnapshot,
): Promise<RuleUndo | null> {
  const ts = nowIso();
  const undo: RuleUndo = {
    addedTagIds: [],
    addedCollectionId: null,
    prevArchived: null,
    prevFavorite: null,
  };

  // Tags: resolve names (reusing existing tags), then link the missing ones.
  if (rule.action.addTags && rule.action.addTags.length > 0) {
    const { ids } = await ensureTags(env, userId, rule.action.addTags);
    const existing = new Set(
      (
        await env.DB.prepare(`SELECT tag_id FROM bookmark_tags WHERE bookmark_id = ?`)
          .bind(snapshot.id)
          .all<{ tag_id: string }>()
      ).results.map((r) => r.tag_id),
    );
    const missing = ids.filter((id) => !existing.has(id));
    for (const tagId of missing) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id, source, confidence, created_at)
         VALUES (?, ?, 'rule', 1, ?)`,
      )
        .bind(snapshot.id, tagId, ts)
        .run();
      undo.addedTagIds.push(tagId);
    }
  }

  // Collection: membership only; the collection must belong to the user.
  if (rule.action.collectionId) {
    const owned = await env.DB.prepare(
      `SELECT 1 FROM collections WHERE id = ? AND user_id = ? LIMIT 1`,
    )
      .bind(rule.action.collectionId, userId)
      .first<{ 1: number }>();
    if (owned) {
      const res = await env.DB.prepare(
        `INSERT OR IGNORE INTO collection_bookmarks
           (collection_id, bookmark_id, position, created_at)
         VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM collection_bookmarks WHERE collection_id = ?), ?)`,
      )
        .bind(rule.action.collectionId, snapshot.id, rule.action.collectionId, ts)
        .run();
      const changes = Number((res as { meta?: { changes?: number } }).meta?.changes ?? 0);
      if (changes > 0) undo.addedCollectionId = rule.action.collectionId;
    }
  }

  // Flags: only when the value would actually change (keeps undo rows honest).
  if (rule.action.archive || rule.action.favorite) {
    const row = await env.DB.prepare(
      `SELECT is_archived, is_favorite FROM bookmarks WHERE id = ? AND user_id = ? LIMIT 1`,
    )
      .bind(snapshot.id, userId)
      .first<{ is_archived: number; is_favorite: number }>();
    if (!row) return undo.addedTagIds.length > 0 || undo.addedCollectionId ? undo : null;
    const nextArchived = rule.action.archive ? 1 : row.is_archived;
    const nextFavorite = rule.action.favorite ? 1 : row.is_favorite;
    if (nextArchived !== row.is_archived || nextFavorite !== row.is_favorite) {
      await env.DB.prepare(
        `UPDATE bookmarks SET is_archived = ?, is_favorite = ?, updated_at = ?
          WHERE id = ? AND user_id = ?`,
      )
        .bind(nextArchived, nextFavorite, ts, snapshot.id, userId)
        .run();
      undo.prevArchived = row.is_archived;
      undo.prevFavorite = row.is_favorite;
    }
  }

  if (undo.addedTagIds.length === 0 && !undo.addedCollectionId && undo.prevArchived === null) {
    return null;
  }
  return undo;
}

/**
 * Runs every enabled rule against the given bookmarks (creation trigger).
 * Best-effort by design: a rule failure must never fail the save/import.
 */
export async function applyRulesForBookmarks(
  env: Env,
  userId: string,
  bookmarkIds: string[],
  source: RuleSource,
): Promise<number> {
  if (bookmarkIds.length === 0) return 0;
  let rules: RuleRecord[];
  try {
    rules = await loadRules(env, userId, { enabledOnly: true });
  } catch {
    return 0;
  }
  if (rules.length === 0) return 0;

  const snapshots = await loadSnapshots(env, userId, bookmarkIds);
  let touched = 0;
  for (const snapshot of snapshots.values()) {
    for (const rule of rules) {
      if (!ruleMatches(rule, { ...snapshot, source })) continue;
      try {
        const undo = await applyRuleAction(env, userId, rule, snapshot);
        if (undo) {
          await env.DB.prepare(
            `INSERT INTO rule_runs (id, rule_id, user_id, bookmark_id, applied_at, undo_json)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
            .bind(newId(), rule.id, userId, snapshot.id, nowIso(), JSON.stringify(undo))
            .run();
          if (undo.addedTagIds.length > 0) snapshot.tagNames.push(...(rule.action.addTags ?? []));
          touched += 1;
        }
      } catch {
        // one bad rule must not block the rest
      }
    }
  }
  return touched;
}

/* ------------------------------------------------------------------ *
 * Dry run / apply-to-library / undo
 * ------------------------------------------------------------------ */

export interface DryRunResult {
  scanned: number;
  matched: { id: string; title: string; url: string }[];
}

/** Previews which recent live bookmarks a rule would touch. No writes. */
export async function dryRunRule(
  env: Env,
  userId: string,
  rule: RuleRecord,
  limit = 20,
): Promise<DryRunResult> {
  const rows = await env.DB.prepare(
    `SELECT b.id, b.url, b.title FROM bookmarks b
      WHERE b.user_id = ? AND b.deleted_at IS NULL AND ${PRIVATE_BOOKMARK_CLAUSE}
      ORDER BY b.created_at DESC LIMIT ?`,
  )
    .bind(userId, MAX_DRY_RUN_SCAN)
    .all<{ id: string; url: string; title: string }>();

  const ids = rows.results.map((r) => r.id);
  const tags = new Map<string, string[]>();
  if (ids.length > 0) {
    const ph = ids.map(() => '?').join(',');
    const linkRows = await env.DB.prepare(
      `SELECT bt.bookmark_id, t.name FROM bookmark_tags bt
         JOIN tags t ON t.id = bt.tag_id
        WHERE t.user_id = ? AND bt.bookmark_id IN (${ph})`,
    )
      .bind(userId, ...ids)
      .all<{ bookmark_id: string; name: string }>();
    for (const r of linkRows.results) {
      const list = tags.get(r.bookmark_id) ?? [];
      list.push(r.name);
      tags.set(r.bookmark_id, list);
    }
  }

  const matched = rows.results
    .filter((r) =>
      ruleMatches(rule, {
        id: r.id,
        url: r.url,
        title: r.title,
        tagNames: tags.get(r.id) ?? [],
      }),
    )
    .slice(0, Math.max(1, Math.min(limit, 50)))
    .map((r) => ({ id: r.id, title: r.title, url: r.url }));
  return { scanned: rows.results.length, matched };
}

export interface RuleApplyResult {
  scanned: number;
  matched: number;
  changed: number;
}

/** Applies one rule across the live library (most recent first). */
export async function runRuleOnLibrary(
  env: Env,
  userId: string,
  rule: RuleRecord,
  limit = MAX_APPLY_PER_RUN,
): Promise<RuleApplyResult> {
  const cap = Math.max(1, Math.min(limit, MAX_APPLY_PER_RUN));
  const rows = await env.DB.prepare(
    `SELECT b.id, b.url, b.title FROM bookmarks b
      WHERE b.user_id = ? AND b.deleted_at IS NULL AND ${PRIVATE_BOOKMARK_CLAUSE}
      ORDER BY b.created_at DESC LIMIT ?`,
  )
    .bind(userId, cap)
    .all<{ id: string; url: string; title: string }>();

  const ids = rows.results.map((r) => r.id);
  const tags = new Map<string, string[]>();
  if (ids.length > 0) {
    const ph = ids.map(() => '?').join(',');
    const linkRows = await env.DB.prepare(
      `SELECT bt.bookmark_id, t.name FROM bookmark_tags bt
         JOIN tags t ON t.id = bt.tag_id
        WHERE t.user_id = ? AND bt.bookmark_id IN (${ph})`,
    )
      .bind(userId, ...ids)
      .all<{ bookmark_id: string; name: string }>();
    for (const r of linkRows.results) {
      const list = tags.get(r.bookmark_id) ?? [];
      list.push(r.name);
      tags.set(r.bookmark_id, list);
    }
  }

  let matched = 0;
  let changed = 0;
  for (const r of rows.results) {
    const snapshot: RuleSnapshot = { id: r.id, url: r.url, title: r.title, tagNames: tags.get(r.id) ?? [] };
    if (!ruleMatches(rule, snapshot)) continue;
    matched += 1;
    try {
      const undo = await applyRuleAction(env, userId, rule, snapshot);
      if (undo) {
        await env.DB.prepare(
          `INSERT INTO rule_runs (id, rule_id, user_id, bookmark_id, applied_at, undo_json)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
          .bind(newId(), rule.id, userId, snapshot.id, nowIso(), JSON.stringify(undo))
          .run();
        changed += 1;
      }
    } catch {
      // keep sweeping even if one row fails
    }
  }
  return { scanned: rows.results.length, matched, changed };
}

export interface RuleUndoResult {
  reverted: number;
}

/** Reverts one run (the latest when runId is omitted) for a rule. */
export async function undoRuleRun(
  env: Env,
  userId: string,
  ruleId: string,
  runId?: string,
): Promise<RuleUndoResult> {
  const runRows = runId
    ? await env.DB.prepare(
        `SELECT id, bookmark_id, undo_json FROM rule_runs
          WHERE id = ? AND rule_id = ? AND user_id = ? LIMIT ?`,
      )
        .bind(runId, ruleId, userId, 1)
        .all<{ id: string; bookmark_id: string; undo_json: string }>()
    : await env.DB.prepare(
        `SELECT id, bookmark_id, undo_json FROM rule_runs
          WHERE rule_id = ? AND user_id = ?
          ORDER BY applied_at DESC, id DESC LIMIT ?`,
      )
        .bind(ruleId, userId, MAX_UNDO_ROWS)
        .all<{ id: string; bookmark_id: string; undo_json: string }>();

  const ts = nowIso();
  let reverted = 0;
  const touchedBookmarks = new Set<string>();
  const runIds: string[] = [];

  for (const run of runRows.results) {
    let undo: RuleUndo;
    try {
      undo = JSON.parse(run.undo_json) as RuleUndo;
    } catch {
      continue;
    }
    runIds.push(run.id);
    if (undo.addedTagIds.length > 0) {
      const ph = undo.addedTagIds.map(() => '?').join(',');
      await env.DB.prepare(
        `DELETE FROM bookmark_tags WHERE bookmark_id = ? AND tag_id IN (${ph})`,
      )
        .bind(run.bookmark_id, ...undo.addedTagIds)
        .run();
    }
    if (undo.addedCollectionId) {
      await env.DB.prepare(
        `DELETE FROM collection_bookmarks WHERE collection_id = ? AND bookmark_id = ?`,
      )
        .bind(undo.addedCollectionId, run.bookmark_id)
        .run();
    }
    if (undo.prevArchived !== null || undo.prevFavorite !== null) {
      await env.DB.prepare(
        `UPDATE bookmarks
            SET is_archived = COALESCE(?, is_archived),
                is_favorite = COALESCE(?, is_favorite),
                updated_at = ?
          WHERE id = ? AND user_id = ?`,
      )
        .bind(
          undo.prevArchived,
          undo.prevFavorite,
          ts,
          run.bookmark_id,
          userId,
        )
        .run();
      touchedBookmarks.add(run.bookmark_id);
    }
    reverted += 1;
  }

  if (runIds.length > 0) {
    const ph = runIds.map(() => '?').join(',');
    await env.DB.prepare(`DELETE FROM rule_runs WHERE id IN (${ph})`)
      .bind(...runIds)
      .run();
  }
  if (touchedBookmarks.size > 0) {
    await env.DB.prepare(
      `UPDATE bookmarks SET updated_at = ? WHERE user_id = ? AND id IN (${[...touchedBookmarks]
        .map(() => '?')
        .join(',')})`,
    )
      .bind(ts, userId, ...touchedBookmarks)
      .run();
  }
  return { reverted };
}
