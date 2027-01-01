import { describe, expect, it } from 'vitest';
import type { Env } from '../functions/_lib/env';
import { onRequestPost as tickPost } from '../functions/api/jobs/tick';
import { isBackupDue } from '../functions/_lib/scheduler';
import { isFeedDue } from '../functions/_lib/feed-due';

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2027-01-01T12:00:00.000Z');

/** D1 mock that answers every query with an empty result set. */
function emptyDb() {
  return {
    prepare() {
      return {
        bind() {
          return this;
        },
        async all() {
          return { results: [] };
        },
        async first() {
          return { c: 0 };
        },
        async run() {
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
    async batch() {
      return [];
    },
  } as unknown as Env['DB'];
}

function ctxFor(env: Env, headers: Record<string, string> = {}, body?: unknown) {
  return {
    request: new Request('https://tagnest.test/api/jobs/tick', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    data: {},
    params: {},
  } as any;
}

describe('FE-1 scheduler tick auth', () => {
  it('refuses with 503 when SCHEDULER_SECRET is not configured', async () => {
    const env = { DB: emptyDb() } as Env;
    await expect(tickPost(ctxFor(env, { 'x-scheduler-key': 'anything' }))).rejects.toMatchObject({
      status: 503,
    });
  });

  it('rejects a wrong or missing key with 401', async () => {
    const env = { DB: emptyDb(), SCHEDULER_SECRET: 's3cret' } as Env;
    await expect(tickPost(ctxFor(env, {}))).rejects.toMatchObject({ status: 401 });
    await expect(tickPost(ctxFor(env, { 'x-scheduler-key': 'nope' }))).rejects.toMatchObject({
      status: 401,
    });
  });

  it('runs with the right key and reports zero counts for an empty instance', async () => {
    const env = { DB: emptyDb(), SCHEDULER_SECRET: 's3cret' } as Env;
    const res = await tickPost(ctxFor(env, { 'x-scheduler-key': 's3cret' }, { kinds: ['feeds', 'link_health'] }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.counts).toEqual({ ok: 0, partial: 0, failed: 0, skipped: 0 });
    expect(body.ran).toEqual([]);
    expect(typeof body.ranAt).toBe('string');
  });
});

describe('FE-1 due windows', () => {
  it('isBackupDue honours daily / weekly windows and never-ran state', () => {
    expect(isBackupDue('off', null, NOW)).toBe(false);
    expect(isBackupDue('daily', null, NOW)).toBe(true);
    expect(isBackupDue('daily', new Date(NOW - 23 * HOUR).toISOString(), NOW)).toBe(false);
    expect(isBackupDue('daily', new Date(NOW - 25 * HOUR).toISOString(), NOW)).toBe(true);
    expect(isBackupDue('weekly', new Date(NOW - 6 * 24 * HOUR).toISOString(), NOW)).toBe(false);
    expect(isBackupDue('weekly', new Date(NOW - 8 * 24 * HOUR).toISOString(), NOW)).toBe(true);
  });

  it('isFeedDue honours hourly cadence and unparseable timestamps', () => {
    expect(isFeedDue('off', null, NOW)).toBe(false);
    expect(isFeedDue('hourly', null, NOW)).toBe(true);
    expect(isFeedDue('hourly', new Date(NOW - 30 * 60 * 1000).toISOString(), NOW)).toBe(false);
    expect(isFeedDue('hourly', new Date(NOW - 61 * 60 * 1000).toISOString(), NOW)).toBe(true);
    expect(isFeedDue('daily', 'not-a-date', NOW)).toBe(true);
  });
});
