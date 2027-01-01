import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { json } from '../../_lib/http';

/**
 * GET /api/scheduled — the current user's scheduler ledger (FE-1).
 *
 * Read-only observability: when each background job family last ran, its
 * outcome and summary. Useful for debugging a missed backup or feed refresh
 * without exposing other users' rows.
 */
export const onRequestGet: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const rows = await ctx.env.DB.prepare(
    `SELECT kind, last_run_at, last_status, last_error, detail, next_run_at
       FROM scheduled_jobs
      WHERE user_id = ?
      ORDER BY kind ASC`,
  )
    .bind(userId)
    .all<{
      kind: string;
      last_run_at: string | null;
      last_status: string | null;
      last_error: string | null;
      detail: string | null;
      next_run_at: string | null;
    }>();

  const jobs = rows.results.map((r) => {
    let detail: unknown = null;
    if (r.detail) {
      try {
        detail = JSON.parse(r.detail);
      } catch {
        detail = null;
      }
    }
    return {
      kind: r.kind,
      lastRunAt: r.last_run_at,
      lastStatus: r.last_status,
      lastError: r.last_error,
      detail,
      nextRunAt: r.next_run_at,
    };
  });

  return json({ jobs });
};
