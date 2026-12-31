import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { badRequest, json, readJson, tooLarge } from '../../_lib/http';
import {
  MAX_CATEGORY_IMPORT_CHARS,
  importCategoryContent,
} from '../../_lib/category-transfer';

/**
 * Imports categories from an exported file (scheme v2 transfer).
 *
 *   POST /api/category/import  { content: string, filename?: string }
 *
 * Accepts the structured JSON document produced by
 * `GET /api/category/export?format=json`, the Netscape HTML export, or any
 * generic JSON / Netscape HTML / CSV bookmark file that carries folder paths.
 * Entries are matched to the caller's live bookmarks by URL key; matched
 * placements are written with `source = 'import'`. Unmatched URLs and entries
 * without a usable category are reported in the summary and never modify or
 * delete anything — a repeated import is a no-op (`imported: 0`).
 */
export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const body = await readJson<{ content?: unknown; filename?: unknown }>(ctx.request);

  const content = typeof body.content === 'string' ? body.content : '';
  if (content.trim() === '') throw badRequest('请提供要导入的分类文件内容');
  if (content.length > MAX_CATEGORY_IMPORT_CHARS) {
    throw tooLarge('分类文件过大，请控制在 8MB 以内');
  }
  const filename = typeof body.filename === 'string' ? body.filename.slice(0, 200) : '';

  const result = await importCategoryContent(ctx.env, userId, content, filename);
  return json(result);
};
