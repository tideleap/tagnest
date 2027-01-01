import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { badRequest, json } from '../../_lib/http';
import { organizeBookmarks, type AutoOrganizeReport } from '../../_lib/auto-organize';

interface AutoOrganizeBody {
  ids?: unknown;
  force?: unknown;
  dedupe?: unknown;
}

/**
 * Parses an optional JSON object body. An empty body (the common case for the
 * one-click button) is treated as `{}` so callers never have to send a payload.
 */
async function readOptionalJson(request: Request): Promise<AutoOrganizeBody> {
  const raw = (await request.text()).trim();
  if (raw.length === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw badRequest('请求体不是合法的 JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw badRequest('请求体必须是 JSON 对象');
  }
  return parsed as AutoOrganizeBody;
}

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
  const body = await readOptionalJson(ctx.request);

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
