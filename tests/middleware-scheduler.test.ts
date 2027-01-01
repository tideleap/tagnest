import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../functions/_lib/env';
import { onRequest } from '../functions/api/_middleware';

/**
 * The scheduler tick is called by an external cron with no user session, so it
 * MUST be reachable without a bearer token (the handler enforces its own
 * shared-secret check). Everything else must stay fail-closed.
 */
function ctxFor(url: string, init: RequestInit = {}) {
  const next = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
  const ctx = {
    request: new Request(url, init),
    env: { DB: {} } as unknown as Env,
    data: {},
    next,
    waitUntil: vi.fn(),
  } as any;
  return { ctx, next };
}

describe('API middleware auth allowlist', () => {
  it('lets POST /api/jobs/tick reach its handler without a session', async () => {
    const { ctx, next } = ctxFor('https://tagnest.test/api/jobs/tick', {
      method: 'POST',
      headers: { 'x-scheduler-key': 'secret', 'content-type': 'application/json' },
      body: '{}',
    });
    const res = await onRequest(ctx);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(200);
  });

  it('still rejects an unauthenticated request to /api/scheduled with 401', async () => {
    const { ctx, next } = ctxFor('https://tagnest.test/api/scheduled', { method: 'GET' });
    const res = await onRequest(ctx);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toBe(401);
  });
});
