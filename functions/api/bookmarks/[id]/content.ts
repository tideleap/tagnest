import type { Env, RequestData } from '../../../_lib/env';
import { requireUserId } from '../../../_lib/auth';
import { ApiException, json, notFound } from '../../../_lib/http';
import { PRIVATE_BOOKMARK_CLAUSE } from '../../../_lib/db';
import { captureAndStoreBookmarkContent } from '../../../_lib/page-content';

/**
 * FE-2 — persisted page content for one bookmark.
 *
 * GET  returns the stored readable text (for reading views / future MCP fetch).
 * POST (re)captures the page now and stores it. Private (vaulted) bookmarks and
 * rows hidden by a private tag are invisible here — the same PRIVATE_BOOKMARK_CLAUSE
 * that guards every other read path applies to both the lookup and the update.
 */
export const onRequestGet: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const id = String(ctx.params.id);
  const row = await ctx.env.DB.prepare(
    `SELECT b.id, b.content_text, b.content_fetched_at
       FROM bookmarks b
      WHERE b.id = ? AND b.user_id = ? AND b.deleted_at IS NULL AND ${PRIVATE_BOOKMARK_CLAUSE}
      LIMIT 1`,
  )
    .bind(id, userId)
    .first<{ id: string; content_text: string | null; content_fetched_at: string | null }>();
  if (!row) throw notFound('书签不存在');
  const contentText = row.content_text ?? null;
  return json({
    id: row.id,
    contentText,
    chars: contentText ? contentText.length : 0,
    contentFetchedAt: row.content_fetched_at ?? null,
  });
};

export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const id = String(ctx.params.id);
  const row = await ctx.env.DB.prepare(
    `SELECT b.id, b.url FROM bookmarks b
      WHERE b.id = ? AND b.user_id = ? AND b.deleted_at IS NULL AND ${PRIVATE_BOOKMARK_CLAUSE}
      LIMIT 1`,
  )
    .bind(id, userId)
    .first<{ id: string; url: string }>();
  if (!row) throw notFound('书签不存在');

  const outcome = await captureAndStoreBookmarkContent(ctx.env, userId, row.id, row.url);
  if (!outcome.stored) {
    throw new ApiException(
      422,
      'content_unavailable',
      '未能抓取到可读正文：页面可能拒绝抓取、需要登录或不是 HTML 页面',
    );
  }
  return json({ id: row.id, stored: true, chars: outcome.chars });
};
