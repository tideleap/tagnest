import { describe, expect, it } from 'vitest';
import type { Env } from '../functions/_lib/env';
import { onRequestGet as healthGet } from '../functions/api/bookmarks/health';
import { onRequestPost as probePost } from '../functions/api/bookmarks/health/probe';
import {
  classifyStatus,
  listProbeCandidates,
  recordProbeResults,
  type ProbeResult,
} from '../functions/_lib/healthcheck';

const USER = 'u1';

/**
 * Small, honest D1 mock for the health report. It pattern-matches the handful
 * of statements buildHealthReport issues and returns canned rows, so the test
 * exercises the real grouping/shaping/scoring logic without a SQL engine.
 */
function makeHealthDb(opts: {
  total: number;
  dupKeys?: { k: string; c: number }[];
  members?: { k: string; id: string; title: string; url: string; created_at: string }[];
  orphans?: { id: string; name: string }[];
  checkedCount?: number;
  issues?: {
    id: string;
    url: string;
    title: string;
    health_status: string;
    health_http: number | null;
    health_checked_at: string | null;
  }[];
}) {
  return {
    prepare(sql: string) {
      return {
        bind(..._args: unknown[]) {
          return this;
        },
        async first() {
          if (/health_checked_at IS NOT NULL/.test(sql)) return { c: opts.checkedCount ?? 0 };
          if (/COUNT\(\*\) AS c/.test(sql)) return { c: opts.total };
          return null;
        },
        async all() {
          if (/GROUP BY b\.url_key HAVING/.test(sql)) {
            return { results: opts.dupKeys ?? [] };
          }
          if (/b\.url_key IN/.test(sql)) {
            return { results: opts.members ?? [] };
          }
          if (/b\.health_status IN/.test(sql)) {
            return { results: opts.issues ?? [] };
          }
          // Must come after health_status: PRIVATE_BOOKMARK_CLAUSE itself
          // contains `NOT EXISTS (SELECT 1 FROM bookmark_tags ...)`.
          if (/FROM tags t/.test(sql)) {
            return { results: opts.orphans ?? [] };
          }
          return { results: [] };
        },
      };
    },
  };
}

/** Captures UPDATE statements handed to D1 batch() by recordProbeResults. */
function makeBatchDb() {
  const calls: { sql: string; args: unknown[] }[] = [];
  const batches: number[] = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          calls.push({ sql, args });
          return this;
        },
      };
    },
    async batch(statements: unknown[]) {
      batches.push(statements.length);
      return [];
    },
  };
  return { db, calls, batches };
}

function makeCtx(env: Env, body?: unknown) {
  const init: RequestInit = { method: body === undefined ? 'GET' : 'POST' };
  if (body !== undefined) init.body = JSON.stringify(body);
  return {
    request: new Request('https://tagnest.test/api/bookmarks/health', init),
    env,
    data: { userId: USER },
    params: {},
  } as any;
}

function makeEnv(db: unknown): Env {
  return { DB: db } as unknown as Env;
}

describe('classifyStatus', () => {
  it('maps 404/410 to dead', () => {
    expect(classifyStatus(404)).toBe('dead');
    expect(classifyStatus(410)).toBe('dead');
  });
  it('maps 401/403 to auth (login wall, not dead)', () => {
    expect(classifyStatus(401)).toBe('auth');
    expect(classifyStatus(403)).toBe('auth');
  });
  it('maps 2xx/3xx to ok', () => {
    expect(classifyStatus(200)).toBe('ok');
    expect(classifyStatus(301)).toBe('ok');
  });
  it('maps other 4xx/5xx to suspicious, never dead', () => {
    expect(classifyStatus(429)).toBe('suspicious');
    expect(classifyStatus(500)).toBe('suspicious');
    expect(classifyStatus(503)).toBe('suspicious');
  });
});

describe('GET /api/bookmarks/health', () => {
  it('reports a clean library with score 100', async () => {
    const env = makeEnv(makeHealthDb({ total: 5 }));
    const res = await healthGet(makeCtx(env));
    const body = (await res.json()) as any;
    expect(body.liveTotal).toBe(5);
    expect(body.duplicateGroups).toEqual([]);
    expect(body.orphanTags).toEqual([]);
    expect(body.score).toBe(100);
  });

  it('groups duplicates and counts the redundant extras', async () => {
    const env = makeEnv(
      makeHealthDb({
        total: 4,
        dupKeys: [{ k: 'example.com/a', c: 3 }],
        members: [
          { k: 'example.com/a', id: 'b1', title: 'A1', url: 'https://example.com/a', created_at: '2026-01-01' },
          { k: 'example.com/a', id: 'b2', title: 'A2', url: 'https://example.com/a?x=1', created_at: '2026-01-02' },
          { k: 'example.com/a', id: 'b3', title: 'A3', url: 'http://example.com/a', created_at: '2026-01-03' },
        ],
      }),
    );
    const res = await healthGet(makeCtx(env));
    const body = (await res.json()) as any;
    expect(body.duplicateGroups).toHaveLength(1);
    expect(body.duplicateGroups[0].count).toBe(3);
    expect(body.duplicateGroups[0].bookmarks).toHaveLength(3);
    expect(body.duplicateExtra).toBe(2); // 3 copies → 2 redundant
  });

  it('drops a duplicate group whose members raced away (<2 rows)', async () => {
    const env = makeEnv(
      makeHealthDb({
        total: 2,
        dupKeys: [{ k: 'gone.com', c: 2 }],
        members: [{ k: 'gone.com', id: 'only', title: 'X', url: 'https://gone.com', created_at: '2026-01-01' }],
      }),
    );
    const res = await healthGet(makeCtx(env));
    const body = (await res.json()) as any;
    expect(body.duplicateGroups).toEqual([]);
    expect(body.duplicateExtra).toBe(0);
  });

  it('lists orphan tags and lowers the score', async () => {
    const env = makeEnv(
      makeHealthDb({
        total: 10,
        orphans: [
          { id: 't1', name: 'unused' },
          { id: 't2', name: 'stale' },
        ],
      }),
    );
    const res = await healthGet(makeCtx(env));
    const body = (await res.json()) as any;
    expect(body.orphanTags).toHaveLength(2);
    // 2 issues / 10 live → 100 * (1 - 0.2) = 80
    expect(body.score).toBe(80);
  });

  it('scores an empty library as 100 (no division by zero)', async () => {
    const env = makeEnv(makeHealthDb({ total: 0 }));
    const res = await healthGet(makeCtx(env));
    const body = (await res.json()) as any;
    expect(body.score).toBe(100);
  });

  it('lists persisted dead and suspect links separately without affecting the score', async () => {
    const env = makeEnv(
      makeHealthDb({
        total: 5,
        checkedCount: 3,
        issues: [
          {
            id: 'd1',
            url: 'https://gone.example/404',
            title: 'Gone',
            health_status: 'dead',
            health_http: 404,
            health_checked_at: '2027-01-01T00:00:00.000Z',
          },
          {
            id: 'a1',
            url: 'https://wall.example/login',
            title: 'Login wall',
            health_status: 'auth',
            health_http: 401,
            health_checked_at: '2027-01-01T00:00:01.000Z',
          },
          {
            id: 's1',
            url: 'https://flaky.example/500',
            title: 'Flaky',
            health_status: 'suspicious',
            health_http: 500,
            health_checked_at: '2027-01-01T00:00:02.000Z',
          },
        ],
      }),
    );
    const res = await healthGet(makeCtx(env));
    const body = (await res.json()) as any;
    expect(body.deadLinks).toHaveLength(1);
    expect(body.deadLinks[0]).toMatchObject({
      id: 'd1',
      status: 'dead',
      httpStatus: 404,
      checkedAt: '2027-01-01T00:00:00.000Z',
    });
    expect(body.suspectLinks).toHaveLength(2);
    expect(body.suspectLinks.map((l: { status: string }) => l.status)).toEqual(['auth', 'suspicious']);
    expect(body.checkedCount).toBe(3);
    // Link rot is informational: structural score stays at 100.
    expect(body.score).toBe(100);
  });
});

describe('POST /api/bookmarks/health/probe', () => {
  it('rejects an empty id list with 400', async () => {
    const env = makeEnv(makeHealthDb({ total: 0 }));
    await expect(probePost(makeCtx(env, { ids: [] }))).rejects.toMatchObject({ status: 400 });
    await expect(probePost(makeCtx(env, {}))).rejects.toMatchObject({ status: 400 });
  });
});

describe('FE-3 probe persistence', () => {
  it('recordProbeResults writes health_* under the privacy clause, batched by 50', async () => {
    const { db, calls, batches } = makeBatchDb();
    const results: ProbeResult[] = Array.from({ length: 60 }, (_, i) => ({
      id: `id-${i}`,
      url: `https://example.com/${i}`,
      status: i === 0 ? 'dead' : 'ok',
      httpStatus: i === 0 ? 404 : 200,
    }));
    await recordProbeResults(makeEnv(db), USER, results);
    expect(calls).toHaveLength(60);
    expect(batches).toEqual([50, 10]);
    expect(calls[0].sql).toContain('SET health_status = ?, health_http = ?, health_checked_at = ?');
    expect(calls[0].sql).toContain('b.is_private = 0');
    expect(calls[0].args.slice(0, 5)).toEqual(['dead', 404, expect.any(String), 'id-0', USER]);
  });

  it('recordProbeResults is a no-op for an empty result list', async () => {
    const { db, calls, batches } = makeBatchDb();
    await recordProbeResults(makeEnv(db), USER, []);
    expect(calls).toHaveLength(0);
    expect(batches).toEqual([]);
  });

  it('listProbeCandidates returns ids, never-checked first, limited and privacy-scoped', async () => {
    let seenSql = '';
    const db = {
      prepare(sql: string) {
        seenSql = sql;
        return {
          bind() {
            return this;
          },
          async all() {
            return { results: [{ id: 'fresh' }, { id: 'stale' }] };
          },
        };
      },
    };
    const ids = await listProbeCandidates(makeEnv(db), USER, 8);
    expect(ids).toEqual(['fresh', 'stale']);
    expect(seenSql).toContain('health_checked_at IS NULL');
    expect(seenSql).toContain('b.is_private = 0');
    expect(seenSql).toContain('LIMIT ?');
  });
});
