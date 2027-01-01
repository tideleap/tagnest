import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { badRequest, json, readJson } from '../../_lib/http';
import { organizeBookmarks, type AutoOrganizeReport } from '../../_lib/auto-organize';

/**
 * POST /api/organize/auto — one-click deterministic auto-organize.
 *
 * Runs dedupe + site/keyword classification + shallow folder planning +
 * topic tagging + accepted primary-category writes in one shot, with zero
 * model dependency. Every placement write bumps `bookmarks.updated_at`, so
 * browser sync-pull and the category writeback feed immediately reflect it.
 *
 * Body (all optional):
 *   `{ ids?: string[], force?: boolean, dedupe?: boolean }`
 */
export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const body = await readJson<{
    ids?: unknown;
    force?: unknown;
    dedupe?: unknown;
  }>(ctx.request);

  if (body.ids !== undefined && !Array.isArray(body.ids)) {
    throw badRequest('ids 必须是数组');
  }
  const ids = Array.isArray(body.ids) ? body.ids.map(String).slice(0, 5000) : undefined;

  const report: AutoOrganizeReport = await organizeBookmarks(ctx.env, userId, {
    ids,
    force: body.force === true,
    dedupe: body.dedupe !== false,
  });
  return json({ ok: true, report });
};
