import type { Env, RequestData } from '../../_lib/env';
import { ApiException, json } from '../../_lib/http';
import { runTick, SCHEDULED_KINDS, type ScheduledKind } from '../../_lib/scheduler';

/**
 * POST /api/jobs/tick — FE-1 internal scheduler entry point.
 *
 * Guarded by a shared secret (`x-scheduler-key` == env.SCHEDULER_SECRET,
 * compared in constant time). Callers:
 *   - an external cron / scheduled Worker hitting this URL every N minutes, or
 *   - a manual operator curl during verification.
 * When SCHEDULER_SECRET is unset the endpoint refuses with 503 so an
 * unconfigured instance can never be triggered by the public.
 *
 * Optional JSON body: `{ "kinds": ["feeds","backup","snapshots","link_health"] }`
 * to run a subset. Returns the TickResult (per-user outcomes + counts).
 */
export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const secret = ctx.env.SCHEDULER_SECRET;
  if (!secret) {
    throw new ApiException(503, 'scheduler_unconfigured', '未配置调度密钥（SCHEDULER_SECRET），定时任务未启用');
  }
  const provided = ctx.request.headers.get('x-scheduler-key') ?? '';
  if (!timingSafeEqual(provided, secret)) {
    throw new ApiException(401, 'scheduler_unauthorized', '调度密钥不正确');
  }

  const body = (await ctx.request.json().catch(() => ({}))) as { kinds?: unknown };
  let kinds: ScheduledKind[] | undefined;
  if (Array.isArray(body.kinds)) {
    const requested = body.kinds.map(String).filter((k): k is ScheduledKind =>
      (SCHEDULED_KINDS as string[]).includes(k),
    );
    if (requested.length > 0) kinds = requested;
  }

  const result = await runTick(ctx.env, { kinds });
  return json(result);
};

/** Length-independent constant-time string comparison (UTF-8 bytes). */
function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length, 1);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}
