import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../functions/_lib/env';
import { onRequestGet, onRequestPost } from '../functions/api/rules/index';
import { onRequestPatch, onRequestDelete } from '../functions/api/rules/[id]/index';
import { onRequestPost as onRequestAction } from '../functions/api/rules/[id]/[action]';
import {
  matchCondition,
  MAX_ACTION_TAGS,
  MAX_CONDITION_VALUE,
  MAX_RULES_PER_USER,
  validateAction,
  validateCondition,
  type RuleCondition,
  type RuleRecord,
} from '../functions/_lib/rules';

const USER = 'u1';

function ctxOf(url: string, init: RequestInit, db: unknown) {
  return {
    request: new Request(url, init),
    env: { DB: db } as unknown as Env,
    data: { userId: USER },
    params: {} as Record<string, string>,
    waitUntil: vi.fn(),
  } as any;
}

function makeCtx(db: unknown, body?: unknown, method = 'GET', params: Record<string, string> = {}) {
  const init: RequestInit = { method };
  if (body !== undefined) init.body = JSON.stringify(body);
  const ctx = ctxOf('https://tagnest.test/api/rules', init, db);
  ctx.params = params;
  return ctx;
}

/**
 * Minimal D1 mock routing on SQL shapes the rules endpoints issue. `first`
 * answers counts, `all` answers list queries, `run`/`batch` record writes.
 */
function makeDb(opts: { rules?: number; sample?: { id: string; url: string; title: string }[] } = {}) {
  const writes: string[] = [];
  const db = {
    prepare(sql: string) {
      const q = sql.replace(/\s+/g, ' ');
      return {
        bind(..._args: unknown[]) {
          return this;
        },
        async first<T>(): Promise<T | null> {
          if (/COUNT\(\*\) AS n FROM rules/.test(q)) return { n: opts.rules ?? 0 } as T;
          return null;
        },
        async all<T>(): Promise<{ results: T[] }> {
          if (/FROM rules/.test(q)) return { results: [] as T[] };
          if (/FROM bookmarks b/.test(q)) return { results: (opts.sample ?? []) as T[] };
          return { results: [] as T[] };
        },
        async run() {
          writes.push(q);
          return { meta: { changes: 1 } };
        },
        async batch(stmts: unknown[]) {
          writes.push(`batch:${stmts.length}`);
          return [];
        },
      };
    },
    async batch(stmts: unknown[]) {
      writes.push(`batch:${stmts.length}`);
      return [];
    },
  };
  return { db, writes };
}

const sample = [
  { id: 'b1', url: 'https://github.com/org/repo', title: 'A repo' },
  { id: 'b2', url: 'https://example.com/page', title: '招聘 前端工程师' },
];

function ruleRecord(overrides: Partial<RuleRecord> = {}): RuleRecord {
  return {
    id: 'r1',
    name: 'GitHub → dev',
    enabled: true,
    priority: 100,
    condition: { type: 'domain', value: 'github.com' },
    action: { addTags: ['dev'] },
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** A DB that returns one stored rule row for loadRules / loadSingleRule. */
function makeDbWithRule(record: RuleRecord) {
  const row = {
    id: record.id,
    name: record.name,
    enabled: record.enabled ? 1 : 0,
    priority: record.priority,
    condition_json: JSON.stringify(record.condition),
    action_json: JSON.stringify(record.action),
    created_at: record.createdAt,
    updated_at: record.updatedAt,
  };
  return {
    db: {
      prepare(sql: string) {
        const q = sql.replace(/\s+/g, ' ');
        return {
          bind(..._args: unknown[]) {
            return this;
          },
          async first<T>(): Promise<T | null> {
            if (/FROM rules/.test(q) && /LIMIT 1/.test(q)) return row as T;
            return null;
          },
          async all<T>(): Promise<{ results: T[] }> {
            if (/FROM rules/.test(q)) return { results: [row] as T[] };
            if (/FROM bookmarks b/.test(q)) return { results: sample as T[] };
            return { results: [] as T[] };
          },
          async run() {
            return { meta: { changes: 1 } };
          },
          async batch() {
            return [];
          },
        };
      },
      async batch() {
        return [];
      },
    },
  };
}

describe('rules — condition/action validation', () => {
  it('accepts valid conditions and normalises the value', () => {
    const c = validateCondition({ type: 'domain', value: '  github.com  ' });
    expect(c).toEqual({ type: 'domain', value: 'github.com' });
    expect(validateCondition({ type: 'source', value: 'import' })).toEqual({
      type: 'source',
      value: 'import',
    });
  });

  it('rejects unknown types, empty values and unknown sources', () => {
    expect(validateCondition({ type: 'regex', value: '.*' })).toBeNull();
    expect(validateCondition({ type: 'domain', value: '' })).toBeNull();
    expect(validateCondition({ type: 'source', value: 'carrier-pigeon' })).toBeNull();
    expect(validateCondition(null)).toBeNull();
  });

  it('caps condition values at the maximum length', () => {
    const c = validateCondition({ type: 'title_contains', value: 'x'.repeat(500) });
    expect(c?.value.length).toBe(MAX_CONDITION_VALUE);
  });

  it('dedupes and caps action tags', () => {
    const a = validateAction({
      addTags: ['dev', 'DEV', ' dev ', ...Array.from({ length: 20 }, (_, i) => `t${i}`)],
    });
    expect(a?.addTags).toHaveLength(MAX_ACTION_TAGS);
    expect(a?.addTags?.every((t) => t !== 'DEV')).toBe(true);
  });

  it('returns null for an action with no effect', () => {
    expect(validateAction({})).toBeNull();
    expect(validateAction({ addTags: [], archive: false })).toBeNull();
    expect(validateAction({ archive: true })).toEqual({ archive: true });
  });
});

describe('rules — matching', () => {
  const cond = (type: RuleCondition['type'], value: string): RuleCondition => ({ type, value });
  const snap = {
    url: 'https://GitHub.com/org/repo',
    title: 'My Repo Page',
    tagNames: ['Dev'],
    source: 'manual' as const,
  };

  it('matches a domain exactly or as a subdomain, case-insensitively', () => {
    expect(matchCondition(cond('domain', 'github.com'), snap)).toBe(true);
    expect(matchCondition(cond('domain', 'gitHub.COM'), snap)).toBe(true);
    expect(matchCondition(cond('domain', 'my.github.com'), { ...snap, url: 'https://my.github.com/x' })).toBe(true);
    expect(matchCondition(cond('domain', 'notgithub.com'), snap)).toBe(false);
    expect(matchCondition(cond('domain', 'github.com'), { ...snap, url: 'not a url' })).toBe(false);
  });

  it('matches url prefixes case-insensitively', () => {
    expect(matchCondition(cond('url_prefix', 'https://github.com/org'), snap)).toBe(true);
    expect(matchCondition(cond('url_prefix', 'HTTPS://GITHUB.COM/ORg'), snap)).toBe(true);
    expect(matchCondition(cond('url_prefix', 'https://gitlab.com'), snap)).toBe(false);
  });

  it('matches titles and existing tags case-insensitively', () => {
    expect(matchCondition(cond('title_contains', 'repo'), snap)).toBe(true);
    expect(matchCondition(cond('title_contains', 'missing'), snap)).toBe(false);
    expect(matchCondition(cond('has_tag', 'dev'), snap)).toBe(true);
    expect(matchCondition(cond('has_tag', 'other'), snap)).toBe(false);
  });

  it('matches the creation source only when one is provided', () => {
    expect(matchCondition(cond('source', 'manual'), snap)).toBe(true);
    expect(matchCondition(cond('source', 'import'), snap)).toBe(false);
    expect(matchCondition(cond('source', 'import'), { ...snap, source: null })).toBe(false);
  });
});

describe('rules — endpoints', () => {
  it('lists rules', async () => {
    const { db } = makeDb();
    const res = await onRequestGet(makeCtx(db));
    expect(res.status).toBe(200);
  });

  it('rejects a rule without a name or with an invalid condition', async () => {
    const { db } = makeDb();
    await expect(
      onRequestPost(makeCtx(db, { name: '  ', condition: { type: 'domain', value: 'x' }, action: { archive: true } }, 'POST')),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      onRequestPost(makeCtx(db, { name: 'r', condition: { type: 'nope', value: 'x' }, action: { archive: true } }, 'POST')),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      onRequestPost(makeCtx(db, { name: 'r', condition: { type: 'domain', value: 'x' }, action: {} }, 'POST')),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('enforces the per-user rule cap', async () => {
    const { db } = makeDb({ rules: MAX_RULES_PER_USER });
    await expect(
      onRequestPost(
        makeCtx(db, { name: 'r', condition: { type: 'domain', value: 'x' }, action: { archive: true } }, 'POST'),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('creates a rule with a serialised condition/action', async () => {
    const { db, writes } = makeDb();
    const res = await onRequestPost(
      makeCtx(
        db,
        {
          name: 'GitHub → dev',
          condition: { type: 'domain', value: 'github.com' },
          action: { addTags: ['dev'], archive: true },
        },
        'POST',
      ),
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { rule: RuleRecord };
    expect(body.rule.enabled).toBe(true);
    expect(body.rule.action.addTags).toEqual(['dev']);
    expect(writes.some((w) => w.startsWith('INSERT INTO rules'))).toBe(true);
  });

  it('updates a rule partially and reports 404 for a foreign rule', async () => {
    const { db } = makeDbWithRule(ruleRecord());
    const ctx = makeCtx(db, { enabled: false }, 'PATCH', { id: 'r1' });
    const res = await onRequestPatch(ctx);
    const body = (await res.json()) as { rule: RuleRecord };
    expect(body.rule.enabled).toBe(false);
    expect(body.rule.condition).toEqual({ type: 'domain', value: 'github.com' });

    const empty = makeDb();
    await expect(
      onRequestPatch(makeCtx(empty.db, { enabled: false }, 'PATCH', { id: 'nope' })),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      onRequestDelete(makeCtx(empty.db, undefined, 'DELETE', { id: 'nope' })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('dry-runs a rule over recent bookmarks without writing', async () => {
    const { db } = makeDbWithRule(ruleRecord());
    const res = await onRequestAction(makeCtx(db, { limit: 5 }, 'POST', { id: 'r1', action: 'dry-run' }));
    const body = (await res.json()) as { scanned: number; matched: { id: string }[] };
    expect(body.scanned).toBe(2);
    expect(body.matched).toHaveLength(1);
    expect(body.matched[0].id).toBe('b1');
  });

  it('applies a rule across the library and reports counters', async () => {
    const { db } = makeDbWithRule(ruleRecord({ action: { addTags: ['dev'] } }));
    const res = await onRequestAction(makeCtx(db, {}, 'POST', { id: 'r1', action: 'apply' }));
    const body = (await res.json()) as { scanned: number; matched: number };
    expect(body.scanned).toBe(2);
    expect(body.matched).toBe(1);
  });

  it('rejects an unknown action name', async () => {
    const { db } = makeDbWithRule(ruleRecord());
    await expect(
      onRequestAction(makeCtx(db, {}, 'POST', { id: 'r1', action: 'explode' })),
    ).rejects.toMatchObject({ status: 400 });
  });
});
