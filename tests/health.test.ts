import { describe, expect, it } from 'vitest';
import { BUILD_VERSION, probeHealth } from '../functions/_lib/health';
import { APP_VERSION } from '../shared/build';
import type { Env } from '../functions/_lib/env';

function makeDb(ok: boolean) {
  return {
    prepare: () => ({
      first: async () => {
        if (!ok) throw new Error('connection refused');
        return {};
      },
    }),
  } as unknown as Env['DB'];
}

describe('probeHealth', () => {
  it('reports ok when every component is wired', async () => {
    const env = {
      DB: makeDb(true),
      SHARE_CACHE: {} as Env['SHARE_CACHE'],
      JWT_SECRET: 'x',
    } as Env;

    const r = await probeHealth(env);
    expect(r.status).toBe('ok');
    expect(r.checks.database).toBe('ok');
    expect(r.checks.shareCache).toBe('ok');
    expect(r.checks.auth).toBe('ok');
    expect(typeof r.timestamp).toBe('string');
  });

  it('reports degraded with an error detail when DB fails', async () => {
    const env = {
      DB: makeDb(false),
      SHARE_CACHE: {} as Env['SHARE_CACHE'],
      JWT_SECRET: 'x',
    } as Env;

    const r = await probeHealth(env);
    expect(r.status).toBe('degraded');
    expect(r.checks.database).toMatch(/^error:/);
  });

  it('reports missing for unbound KV and absent secret', async () => {
    const env = { DB: makeDb(true) } as Env;

    const r = await probeHealth(env);
    expect(r.status).toBe('degraded');
    expect(r.checks.shareCache).toBe('missing');
    expect(r.checks.auth).toBe('missing');
  });

  it('surfaces the deployed commit and branch from the Pages runtime env', async () => {
    const env = {
      DB: makeDb(true),
      SHARE_CACHE: {} as Env['SHARE_CACHE'],
      JWT_SECRET: 'x',
      CF_PAGES_COMMIT_SHA: '5b1b0d80d104605a5f1066d878c3c2b2e0f8c6ba',
      CF_PAGES_BRANCH: 'main',
    } as Env;

    const r = await probeHealth(env);
    expect(r.version).toBe(APP_VERSION);
    expect(r.build).toBe(BUILD_VERSION);
    expect(r.commit).toBe('5b1b0d80d104605a5f1066d878c3c2b2e0f8c6ba');
    expect(r.branch).toBe('main');
  });

  it('reports null commit/branch when the runtime vars are absent', async () => {
    const env = { DB: makeDb(true) } as Env;

    const r = await probeHealth(env);
    expect(r.commit).toBeNull();
    expect(r.branch).toBeNull();
  });
});
