import type { Env, RequestData } from '../../../_lib/env';
import { requireUserId } from '../../../_lib/auth';
import { json } from '../../../_lib/http';
import { captureAndStoreBookmarkContent } from '../../../_lib/page-content';
import { PRIVATE_BOOKMARK_CLAUSE } from '../../../_lib/db';

const DEFAULT_LIMIT = 8;
const MAX_LIMIT = 20;
const CONCURRENCY = 3;

/**
 * POST /api/bookmarks/content/backfill — FE-2 batch capture.
 *
 * Picks up to `limit` live, visible bookmarks that have never been attempted
 * (content_fetched_at IS NULL) and captures their page text with bounded
 * concurrency. Clients call this repeatedly: `remaining` tells them when to
 * stop. Failed attempts are stamped too, so an unreachable page is not retried
 * in a tight loop (the per-bookmark POST remains the explicit retry).
 */
export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const body = (await ctx.request.json().catch(() => ({}))) as { limit?: unknown };
  const raw = Number(body.limit);
  const limit = Number.isFinite(raw) && raw > 0 ? Math.min(Math.floor(raw), MAX_LIMIT) : DEFAULT_LIMIT;

  const rows = await ctx.env.DB.prepare(
    `SELECT b.id, b.url FROM bookmarks b
      WHERE b.user_id = ? AND b.deleted_at IS NULL
        AND b.content_text IS NULL AND b.content_fetched_at IS NULL
        AND ${PRIVATE_BOOKMARK_CLAUSE}
      ORDER BY b.created_at DESC, b.id DESC
      LIMIT ?`,
  )
    .bind(userId, limit)
    .all<{ id: string; url: string }>();

  const targets = rows.results;
  let stored = 0;
  let failed = 0;
  let cursor = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const index = cursor;
      cursor += 1;
      const target = targets[index];
      if (!target) return;
      try {
        const outcome = await captureAndStoreBookmarkContent(ctx.env, userId, target.id, target.url);
        if (outcome.stored) stored += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker()),
  );

  const remainingRow = await ctx.env.DB.prepare(
    `SELECT COUNT(*) AS c FROM bookmarks b
      WHERE b.user_id = ? AND b.deleted_at IS NULL
        AND b.content_text IS NULL AND b.content_fetched_at IS NULL
        AND ${PRIVATE_BOOKMARK_CLAUSE}`,
  )
    .bind(userId)
    .first<{ c: number }>();

  return json({
    processed: targets.length,
    stored,
    failed,
    remaining: Number(remainingRow?.c ?? 0),
  });
};
