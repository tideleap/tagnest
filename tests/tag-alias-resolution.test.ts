import { describe, expect, it } from 'vitest';
import type { Env } from '../functions/_lib/env';
import { runTick } from '../functions/_lib/scheduler';
import { ensureTags, parseTagAliases } from '../functions/_lib/db';

/**
 * FE-14 (P1) — import-time alias folding + scheduled governance sweep.
 *
 *  1. **Import-time alias folding** — `ensureTags` is the single choke point
 *     every write path (manual create, import commit, sync-push, feed) uses to
 *     map spellings to tag rows. An unmatched name is now also checked against
 *     `tags.aliases` with the taxonomy normaliser, so importing bookmarks
 *     tagged "frontend" lands on the user's existing "前端" tag instead of
 *     minting a near-duplicate.
 *
 *  2. **Scheduled governance sweep** — a weekly `tag_governance` job scans the
 *     library for merge candidates (two tags sharing a normalised name/alias
 *     key) and cleanup candidates (zero live bookmarks), writing the digest to
 *     the `scheduled_jobs` ledger for observability.
 */

interface TagRow {
  id: string;
  user_id: string;
  name: string;
  aliases: string | null;
}

/** Minimal D1 mock implementing exactly what ensureTags needs. */
function makeTagDb(tags: TagRow[]) {
  const state = { tags, inserted: [] as Array<{ id: string; name: string }> };

  const norm = (sql: string) => sql.replace(/\s+/g, ' ').trim().toUpperCase();

  function makeStatement(sql: string, bound: unknown[] = []) {
    const u = norm(sql);
    return {
      sql: u,
      bound,
      bind(...params: unknown[]) {
        return makeStatement(sql, params);
      },
      async all() {
        if (u.startsWith('SELECT ID, NAME FROM TAGS WHERE USER_ID = ? AND NAME COLLATE NOCASE IN')) {
          const userId = String(bound[0]);
          const names = bound.slice(1).map((n) => String(n).toLowerCase());
          return {
            results: state.tags.filter(
              (t) => t.user_id === userId && names.includes(t.name.toLowerCase()),
            ),
          };
        }
        if (
          u.startsWith(
            'SELECT ID, NAME, ALIASES FROM TAGS WHERE USER_ID = ? AND ALIASES IS NOT NULL',
          )
        ) {
          return {
            results: state.tags
              .filter((t) => t.user_id === String(bound[0]) && t.aliases != null)
              .map((t) => ({ id: t.id, name: t.name, aliases: t.aliases })),
          };
        }
        return { results: [] };
      },
      async first() {
        return { c: 0 };
      },
      async run() {
        return { success: true, meta: { changes: 1 } };
      },
    };
  }

  return {
    state,
    prepare(sql: string) {
      return makeStatement(sql);
    },
    async batch(stmts: Array<{ sql: string }>) {
      for (const stmt of stmts) {
        const u = norm(stmt.sql);
        if (u.startsWith('INSERT INTO TAGS')) {
          const params = (stmt as unknown as { bound?: unknown[] }).bound ?? [];
          if (params.length >= 3) {
            state.inserted.push({ id: String(params[0]), name: String(params[2]) });
          }
        }
      }
      return [];
    },
  } as unknown as Env['DB'];
}

describe('parseTagAliases', () => {
  it('parses a JSON array of strings and trims entries', () => {
    expect(parseTagAliases('["frontend", " fe ", "前端"]')).toEqual(['frontend', 'fe', '前端']);
  });

  it('returns nothing for corrupt or non-array values', () => {
    expect(parseTagAliases(null)).toEqual([]);
    expect(parseTagAliases(undefined)).toEqual([]);
    expect(parseTagAliases('')).toEqual([]);
    expect(parseTagAliases('not json')).toEqual([]);
    expect(parseTagAliases('{"a":1}')).toEqual([]);
    expect(parseTagAliases('[1, null, "ok"]')).toEqual(['ok']);
  });
});

describe('ensureTags — alias-aware resolution', () => {
  it('folds an imported spelling onto the existing tag that owns it as an alias', async () => {
    const db = makeTagDb([
      { id: 't_qd', user_id: 'u1', name: '前端', aliases: '["frontend","front-end"]' },
    ]);
    const env = { DB: db } as unknown as Env;

    const { ids, created } = await ensureTags(env, 'u1', ['frontend']);
    expect(ids).toEqual(['t_qd']);
    expect(created).toBe(0);
    expect(db.state.inserted).toHaveLength(0);
  });

  it('still mints a genuinely new tag when nothing matches', async () => {
    const db = makeTagDb([{ id: 't_qd', user_id: 'u1', name: '前端', aliases: '["frontend"]' }]);
    const env = { DB: db } as unknown as Env;

    const { ids, created } = await ensureTags(env, 'u1', ['frontend', 'Rust']);
    expect(ids).toEqual(['t_qd', ids[1]]);
    expect(ids[1]).not.toBe('t_qd');
    expect(created).toBe(1);
    expect(db.state.inserted).toEqual([{ id: ids[1], name: 'Rust' }]);
  });

  it('prefers a direct name match over alias folding', async () => {
    // Two tags: one literally named "frontend", another claiming it as alias.
    const db = makeTagDb([
      { id: 't_fe', user_id: 'u1', name: 'frontend', aliases: null },
      { id: 't_qd', user_id: 'u1', name: '前端', aliases: '["frontend"]' },
    ]);
    const env = { DB: db } as unknown as Env;

    const { ids, created } = await ensureTags(env, 'u1', ['Frontend']);
    expect(ids).toEqual(['t_fe']);
    expect(created).toBe(0);
  });

  it('degrades to name-only matching when the alias lookup fails', async () => {
    const db = {
      prepare(sql: string) {
        const u = sql.replace(/\s+/g, ' ').trim().toUpperCase();
        if (
          u.startsWith('SELECT ID, NAME FROM TAGS WHERE USER_ID = ? AND NAME COLLATE NOCASE IN')
        ) {
          return {
            bind: () => ({
              all: async () => ({ results: [{ id: 't_a', name: 'Alpha' }] }),
            }),
          };
        }
        if (u.startsWith('SELECT ID, NAME, ALIASES FROM TAGS')) {
          // Alias lookup: blow up — must be swallowed.
          throw new Error('mock outage');
        }
        // Everything else (INSERT INTO TAGS, …) answers generically.
        return {
          bind: () => ({
            all: async () => ({ results: [] }),
          }),
        };
      },
      async batch() {
        return [];
      },
    } as unknown as Env['DB'];
    const env = { DB: db } as unknown as Env;

    const { ids, created } = await ensureTags(env, 'u1', ['Alpha', 'Beta']);
    expect(ids[0]).toBe('t_a');
    expect(created).toBe(1);
  });
});

/* ------------------------------------------------------------------ *
 * Scheduled tag_governance sweep
 * ------------------------------------------------------------------ */

const NOW = Date.parse('2027-01-01T12:00:00.000Z');

/** D1 mock covering the governance discovery + scan SQL and the ledger write. */
function makeGovernanceDb(
  tags: Array<{ id: string; user_id: string; name: string; aliases: string | null; usage: number }>,
  opts: { discoveryUsers?: string[] } = {},
) {
  const ledger: Array<string> = [];
  const norm = (sql: string) => sql.replace(/\s+/g, ' ').trim().toUpperCase();
  let bound: unknown[] = [];

  function makeStatement(sql: string) {
    const u = norm(sql);
    return {
      sql: u,
      bound,
      bind(...params: unknown[]) {
        bound = params;
        return makeStatement(sql);
      },
      async all() {
        if (u.startsWith('SELECT DISTINCT USER_ID FROM TAGS')) {
          return {
            results: (
              opts.discoveryUsers ??
              [...new Set(tags.map((t) => t.user_id))]
            ).map((user_id) => ({ user_id })),
          };
        }
        if (u.includes('FROM TAGS T') && u.includes('USAGE_COUNT') && u.includes('BOOKMARK_TAGS')) {
          const userId = String(bound[0] ?? 'u1');
          return {
            results: tags
              .filter((t) => t.user_id === userId)
              .map((t) => ({
                id: t.id,
                name: t.name,
                aliases: t.aliases,
                usage_count: t.usage,
              })),
          };
        }
        return { results: [] };
      },
      async first() {
        return { c: 0 };
      },
      async run() {
        ledger.push(u);
        return { success: true, meta: { changes: 1 } };
      },
    };
  }

  return {
    ledger,
    prepare(sql: string) {
      return makeStatement(sql);
    },
    async batch() {
      return [];
    },
  } as unknown as Env['DB'];
}

describe('scheduled tag_governance sweep', () => {
  it('reports merge candidates for alias/name key collisions and unused tags', async () => {
    const db = makeGovernanceDb([
      { id: 't1', user_id: 'u1', name: '前端', aliases: '["frontend"]', usage: 3 },
      { id: 't2', user_id: 'u1', name: 'frontend', aliases: null, usage: 1 },
      { id: 't3', user_id: 'u1', name: '过期标签', aliases: null, usage: 0 },
      { id: 't4', user_id: 'u2', name: '别人的', aliases: null, usage: 2 },
    ]);
    const env = { DB: db } as unknown as Env;

    const result = await runTick(env, { kinds: ['tag_governance'], nowMs: NOW });
    // Both users own tags, so both get an (independent) sweep run.
    expect(result.counts.ok).toBe(2);
    const run = result.ran.find((r) => r.userId === 'u1')!;
    expect(run.kind).toBe('tag_governance');
    expect(run.status).toBe('ok');
    const detail = run.detail as {
      totalTags: number;
      mergeCount: number;
      merges: Array<{ ids: string[]; names: string[] }>;
      unusedCount: number;
      unused: Array<{ id: string; name: string }>;
    };
    expect(detail.totalTags).toBe(3);
    expect(detail.mergeCount).toBe(1);
    expect(detail.merges[0].ids.sort()).toEqual(['t1', 't2']);
    expect(detail.unusedCount).toBe(1);
    expect(detail.unused).toEqual([{ id: 't3', name: '过期标签' }]);
    // The ledger write happened (observability).
    expect(db.ledger.some((l) => l.includes('SCHEDULED_JOBS'))).toBe(true);
  });

  it('skips a discovered user whose tag scan comes back empty', async () => {
    // Discovery can race a delete: a user is listed but owns no rows by the
    // time the sweep runs. The job must report skipped, not fail.
    const db = makeGovernanceDb([], { discoveryUsers: ['u1'] });
    const env = { DB: db } as unknown as Env;

    const result = await runTick(env, { kinds: ['tag_governance'], nowMs: NOW });
    expect(result.counts.skipped).toBe(1);
    expect(result.ran[0].detail).toEqual({ reason: 'no-tags' });
  });
});
