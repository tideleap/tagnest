import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { json } from '../../_lib/http';
import { refreshDueFeeds } from '../../_lib/feed-due';

/**
 * POST /api/feeds/refresh-all — refresh every feed whose cadence window has
 * elapsed. The manual "刷新全部" button hits this; the FE-1 scheduler tick
 * calls the same shared helper on a schedule.
 */
export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const outcome = await refreshDueFeeds(ctx.env, userId);
  return json(outcome, { status: 200 });
};
