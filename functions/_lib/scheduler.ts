/**
 * FE-1 — unified background scheduler.
 *
 * One entry point (POST /api/jobs/tick, guarded by SCHEDULER_SECRET) drives
 * every "when due" task the product has so far only ever run by hand:
 *
 *   feeds        → refreshDueFeeds (feeds.cadence + last_fetched_at)
 *   backup       → runBackupsForUser for each target whose frequency elapsed
 *   snapshots    → refresh one stale screenshot per user (oldest first)
 *   link_health  → probe the least-recently-checked bookmarks, persist results
 *   tag_governance → scan the user's tags for merge/cleanup candidates (P1)
 *
 * Due-ness is always derived from the source tables (the existing columns are
 * the single source of truth). `scheduled_jobs` is only a run ledger for
 * observability: when each (user, kind) last ran, its outcome and a summary.
 *
 * Every job is bounded (per-run caps) and isolated (one failure never stops
 * the rest) so a tick stays well inside the Functions execution budget.
 */
import type { Env } from './env';
import { newId, nowIso } from './ids';
import { refreshDueFeeds } from './feed-due';
import { runBackupsForUser } from './backup-run';
import { listProbeCandidates, probeBookmarks, recordProbeResults } from './healthcheck';
import { PRIVATE_BOOKMARK_CLAUSE, listBookmarksWithSnapshots, loadSnapshotRetentionLimit, parseTagAliases, updateBookmarkSnapshots } from './db';
import { normalizeKey } from './ai/taxonomy';
import {
  captureAndStoreBookmarkSnapshot,
  deleteSnapshots,
  snapshotTimestamp,
} from './snapshots';

export type ScheduledKind = 'feeds' | 'backup' | 'snapshots' | 'link_health' | 'tag_governance';
export const SCHEDULED_KINDS: ScheduledKind[] = [
  'feeds',
  'backup',
  'snapshots',
  'link_health',
  'tag_governance',
];

/** Advisory cadence shown in the ledger and used for next_run_at. */
const KIND_INTERVAL_MS: Record<ScheduledKind, number> = {
  feeds: 60 * 60 * 1000,
  backup: 24 * 60 * 60 * 1000,
  snapshots: 24 * 60 * 60 * 1000,
  link_health: 6 * 60 * 60 * 1000,
  tag_governance: 7 * 24 * 60 * 60 * 1000,
};

const BACKUP_WINDOW_MS: Record<string, number> = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};

/** Refresh screenshots older than this many ms (7 days). */
export const SNAPSHOT_REFRESH_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Per-user, per-tick caps. */
const SNAPSHOTS_PER_USER = 1;
const PROBES_PER_USER = 8;
const MAX_USERS_PER_KIND = 50;
/** Governance summary caps — the ledger detail is a digest, not a dump. */
const GOVERNANCE_MAX_CANDIDATES = 20;

export type JobStatus = 'ok' | 'partial' | 'failed' | 'skipped';

export interface JobRun {
  userId: string;
  kind: ScheduledKind;
  status: JobStatus;
  detail: Record<string, unknown>;
  error?: string;
}

export interface TickResult {
  ranAt: string;
  ran: JobRun[];
  counts: Record<JobStatus, number>;
}

/** True when a backup target with this frequency is due (or never ran). */
export function isBackupDue(frequency: string, lastRunAt: string | null, nowMs: number): boolean {
  const windowMs = BACKUP_WINDOW_MS[frequency];
  if (!windowMs) return false;
  if (!lastRunAt) return true;
  const ms = Date.parse(lastRunAt);
  if (Number.isNaN(ms)) return true;
  return nowMs - ms >= windowMs;
}

async function recordLedger(
  env: Env,
  run: JobRun,
  nowMs: number,
): Promise<void> {
  const nextRunAt = new Date(nowMs + KIND_INTERVAL_MS[run.kind]).toISOString();
  const ts = nowIso();
  try {
    await env.DB.prepare(
      `INSERT INTO scheduled_jobs
         (id, user_id, kind, last_run_at, last_status, last_error, detail, next_run_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, kind) DO UPDATE SET
         last_run_at = excluded.last_run_at,
         last_status = excluded.last_status,
         last_error = excluded.last_error,
         detail = excluded.detail,
         next_run_at = excluded.next_run_at,
         updated_at = excluded.updated_at`,
    )
      .bind(
        newId(),
        run.userId,
        run.kind,
        ts,
        run.status,
        run.error ?? null,
        JSON.stringify(run.detail),
        nextRunAt,
        ts,
        ts,
      )
      .run();
  } catch (e) {
    // The ledger is observability only — never let it fail a tick.
    console.warn('[tagnest] scheduled_jobs ledger write failed', e);
  }
}

async function distinctUsers(env: Env, sql: string, ...params: unknown[]): Promise<string[]> {
  const res = await env.DB.prepare(sql).bind(...params).all<{ user_id: string }>();
  return res.results.map((r) => r.user_id).slice(0, MAX_USERS_PER_KIND);
}

/* ------------------------------------------------------------------ *
 * Handlers — one per kind, each returns a JobRun without throwing.
 * ------------------------------------------------------------------ */

async function runFeedsJob(env: Env, userId: string, nowMs: number): Promise<JobRun> {
  try {
    const outcome = await refreshDueFeeds(env, userId, nowMs);
    if (outcome.refreshed === 0) {
      return { userId, kind: 'feeds', status: 'skipped', detail: { reason: 'no-due-feed' } };
    }
    const failed = outcome.results.reduce((n, r) => n + r.failed, 0);
    return {
      userId,
      kind: 'feeds',
      status: failed > 0 && outcome.added === 0 && failed >= outcome.refreshed ? 'failed' : 'ok',
      detail: { refreshed: outcome.refreshed, added: outcome.added },
    };
  } catch (e) {
    return { userId, kind: 'feeds', status: 'failed', detail: {}, error: errText(e) };
  }
}

async function runBackupJob(env: Env, userId: string, nowMs: number): Promise<JobRun> {
  try {
    const targets = await env.DB.prepare(
      `SELECT id, frequency, last_run_at FROM backup_targets
        WHERE user_id = ? AND enabled = 1 AND frequency <> 'off'`,
    )
      .bind(userId)
      .all<{ id: string; frequency: string; last_run_at: string | null }>();
    const due = targets.results.filter((t) => isBackupDue(t.frequency, t.last_run_at, nowMs));
    if (due.length === 0) {
      return { userId, kind: 'backup', status: 'skipped', detail: { reason: 'no-due-target' } };
    }
    const outcomes: Array<{ targetId: string; status: string }> = [];
    for (const t of due) {
      outcomes.push(...(await runBackupsForUser(env, userId, t.id)));
    }
    const failed = outcomes.filter((o) => o.status !== 'ok').length;
    return {
      userId,
      kind: 'backup',
      status: failed === 0 ? 'ok' : failed === outcomes.length ? 'failed' : 'partial',
      detail: { targets: outcomes.length, failed },
    };
  } catch (e) {
    return { userId, kind: 'backup', status: 'failed', detail: {}, error: errText(e) };
  }
}

async function runSnapshotsJob(env: Env, userId: string, nowMs: number): Promise<JobRun> {
  if (!env.SNAPSHOT_BUCKET || (!env.BROWSER && !env.SNAPSHOT_API_URL)) {
    return { userId, kind: 'snapshots', status: 'skipped', detail: { reason: 'no-provider' } };
  }
  try {
    const rows = await listBookmarksWithSnapshots(env, userId, 50);
    const stale = rows
      .map((r) => ({ row: r, ts: r.snapshotKey ? snapshotTimestamp(r.snapshotKey) : 0 }))
      .filter((x) => x.ts > 0 && nowMs - x.ts >= SNAPSHOT_REFRESH_AGE_MS)
      .sort((a, b) => a.ts - b.ts)
      .slice(0, SNAPSHOTS_PER_USER);
    if (stale.length === 0) {
      return { userId, kind: 'snapshots', status: 'skipped', detail: { reason: 'fresh' } };
    }
    const retentionLimit = await loadSnapshotRetentionLimit(env, userId);
    let refreshed = 0;
    let failed = 0;
    for (const { row } of stale) {
      try {
        const stored = await captureAndStoreBookmarkSnapshot(env, {
          userId,
          bookmarkId: row.id,
          url: row.url,
          existingKeys:
            row.snapshotKeys && row.snapshotKeys.length > 0
              ? row.snapshotKeys
              : row.snapshotKey
                ? [row.snapshotKey]
                : [],
          retentionLimit,
        });
        await updateBookmarkSnapshots(env, userId, row.id, stored.key, stored.keep);
        if (stored.drop.length > 0) await deleteSnapshots(env, stored.drop);
        refreshed += 1;
      } catch {
        failed += 1;
      }
    }
    return {
      userId,
      kind: 'snapshots',
      status: refreshed > 0 ? (failed > 0 ? 'partial' : 'ok') : 'failed',
      detail: { refreshed, failed },
    };
  } catch (e) {
    return { userId, kind: 'snapshots', status: 'failed', detail: {}, error: errText(e) };
  }
}

async function runLinkHealthJob(env: Env, userId: string, nowMs: number): Promise<JobRun> {
  try {
    const ids = await listProbeCandidates(env, userId, PROBES_PER_USER);
    if (ids.length === 0) {
      return { userId, kind: 'link_health', status: 'skipped', detail: { reason: 'no-bookmarks' } };
    }
    const results = await probeBookmarks(env, userId, ids);
    await recordProbeResults(env, userId, results);
    const dead = results.filter((r) => r.status === 'dead').length;
    const suspicious = results.filter((r) => r.status === 'suspicious' || r.status === 'auth').length;
    return {
      userId,
      kind: 'link_health',
      status: 'ok',
      detail: { probed: results.length, dead, suspicious, at: new Date(nowMs).toISOString() },
    };
  } catch (e) {
    return { userId, kind: 'link_health', status: 'failed', detail: {}, error: errText(e) };
  }
}

async function runTagGovernanceJob(env: Env, userId: string, nowMs: number): Promise<JobRun> {
  try {
    const rows = await env.DB.prepare(
      `SELECT t.id, t.name, t.aliases,
              (SELECT COUNT(*) FROM bookmark_tags bt
                 JOIN bookmarks b ON b.id = bt.bookmark_id AND b.deleted_at IS NULL
                WHERE bt.tag_id = t.id) AS usage_count
         FROM tags t
        WHERE t.user_id = ?`,
    )
      .bind(userId)
      .all<{ id: string; name: string; aliases: string | null; usage_count: number }>();
    if (rows.results.length === 0) {
      return { userId, kind: 'tag_governance', status: 'skipped', detail: { reason: 'no-tags' } };
    }

    const byId = new Map(rows.results.map((r) => [r.id, r]));

    // Merge candidates: two distinct tags whose name/alias sets share a
    // normalized key ("frontend" alias on 前端 vs a literal "frontend" tag).
    // Groups are keyed off the first colliding tag so chains collapse into one
    // candidate instead of n² pairs.
    const seen = new Map<string, string>();
    const merges: Array<{ ids: string[]; names: string[] }> = [];
    const mergeIndex = new Map<string, number>();
    for (const row of rows.results) {
      const keys = [
        ...new Set([row.name, ...parseTagAliases(row.aliases)].map(normalizeKey).filter(Boolean)),
      ];
      for (const key of keys) {
        const first = seen.get(key);
        if (first == null) {
          seen.set(key, row.id);
          continue;
        }
        if (first === row.id) continue;
        const known = mergeIndex.get(first);
        if (known != null) {
          if (!merges[known].ids.includes(row.id)) {
            merges[known].ids.push(row.id);
            merges[known].names.push(row.name);
          }
          mergeIndex.set(row.id, known);
        } else {
          const idx = merges.length;
          merges.push({
            ids: [first, row.id],
            names: [byId.get(first)?.name ?? first, row.name],
          });
          mergeIndex.set(first, idx);
          mergeIndex.set(row.id, idx);
        }
        break;
      }
    }

    // Cleanup candidates: tags with zero live bookmark associations.
    const unused = rows.results.filter((r) => r.usage_count === 0);

    return {
      userId,
      kind: 'tag_governance',
      status: 'ok',
      detail: {
        totalTags: rows.results.length,
        mergeCount: merges.length,
        merges: merges.slice(0, GOVERNANCE_MAX_CANDIDATES),
        unusedCount: unused.length,
        unused: unused
          .slice(0, GOVERNANCE_MAX_CANDIDATES)
          .map((r) => ({ id: r.id, name: r.name })),
        at: new Date(nowMs).toISOString(),
      },
    };
  } catch (e) {
    return { userId, kind: 'tag_governance', status: 'failed', detail: {}, error: errText(e) };
  }
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/* ------------------------------------------------------------------ *
 * Tick
 * ------------------------------------------------------------------ */

async function usersForKind(env: Env, kind: ScheduledKind): Promise<string[]> {
  switch (kind) {
    case 'feeds':
      return distinctUsers(env, `SELECT DISTINCT user_id FROM feeds WHERE cadence <> 'off' ORDER BY user_id`);
    case 'backup':
      return distinctUsers(
        env,
        `SELECT DISTINCT user_id FROM backup_targets WHERE enabled = 1 AND frequency <> 'off' ORDER BY user_id`,
      );
    case 'snapshots':
      return distinctUsers(
        env,
        `SELECT DISTINCT b.user_id FROM bookmarks b
          WHERE b.deleted_at IS NULL AND b.snapshot_key IS NOT NULL AND ${PRIVATE_BOOKMARK_CLAUSE}
          ORDER BY b.user_id`,
      );
    case 'link_health':
      return distinctUsers(
        env,
        `SELECT DISTINCT b.user_id FROM bookmarks b
          WHERE b.deleted_at IS NULL AND b.is_archived = 0 AND ${PRIVATE_BOOKMARK_CLAUSE}
          ORDER BY b.user_id`,
      );
    case 'tag_governance':
      return distinctUsers(env, `SELECT DISTINCT user_id FROM tags ORDER BY user_id`);
  }
}

/**
 * Runs every due job once. `kinds` narrows which families run (useful for
 * manual tests / individual crons); by default all five run.
 */
export async function runTick(
  env: Env,
  opts: { kinds?: ScheduledKind[]; nowMs?: number } = {},
): Promise<TickResult> {
  const nowMs = opts.nowMs ?? Date.now();
  const kinds = (opts.kinds && opts.kinds.length > 0 ? opts.kinds : SCHEDULED_KINDS).filter((k) =>
    SCHEDULED_KINDS.includes(k),
  );

  const ran: JobRun[] = [];
  for (const kind of kinds) {
    let users: string[];
    try {
      users = await usersForKind(env, kind);
    } catch (e) {
      console.warn(`[tagnest] scheduler discovery failed for ${kind}`, e);
      continue;
    }
    for (const userId of users) {
      let run: JobRun;
      if (kind === 'feeds') run = await runFeedsJob(env, userId, nowMs);
      else if (kind === 'backup') run = await runBackupJob(env, userId, nowMs);
      else if (kind === 'snapshots') run = await runSnapshotsJob(env, userId, nowMs);
      else if (kind === 'tag_governance') run = await runTagGovernanceJob(env, userId, nowMs);
      else run = await runLinkHealthJob(env, userId, nowMs);
      await recordLedger(env, run, nowMs);
      ran.push(run);
    }
  }

  const counts: Record<JobStatus, number> = { ok: 0, partial: 0, failed: 0, skipped: 0 };
  for (const r of ran) counts[r.status] += 1;

  return { ranAt: new Date(nowMs).toISOString(), ran, counts };
}
