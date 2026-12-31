import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { badRequest } from '../../_lib/http';
import { loadCategoryExportRows } from '../../_lib/category-transfer';
import {
  buildCategoryExportDocument,
  buildCategoryExportFilename,
  serializeCategoryExportDocument,
  toNetscapeBookmarksHtml,
} from '../../../shared/categoryExport';

/**
 * Exports the whole category scheme (scheme v2, 领域 › 站点) for the caller.
 *
 *   GET /api/category/export?format=json   → structured CategoryExportDocument
 *   GET /api/category/export?format=html   → Netscape Bookmark File HTML
 *
 * Both formats are built from the same rows (`loadCategoryExportRows`) and the
 * same shared serialisers the browser uses, so a round-trip through the file
 * loses nothing: every live, non-private bookmark is included — uncategorized
 * ones land in `bookmarks[].categoryPath = null` / the 「未分类」 folder — and
 * legacy paths deeper than two levels collapse to `[领域, 最深层]` with the
 * original preserved in `originalPath`.
 *
 * Private bookmarks (and bookmarks tagged private) never enter the export.
 */
export const onRequestGet: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const format = (new URL(ctx.request.url).searchParams.get('format') ?? 'json').toLowerCase();
  if (format !== 'json' && format !== 'html') {
    throw badRequest('format 参数无效，仅支持 json 或 html');
  }

  const now = new Date();
  const generatedAt = Math.floor(now.getTime() / 1000);
  const rows = await loadCategoryExportRows(ctx.env, userId);

  const body =
    format === 'json'
      ? serializeCategoryExportDocument(buildCategoryExportDocument(rows, { generatedAt }))
      : toNetscapeBookmarksHtml(rows, { generatedAt, normalizeTitles: true });

  return new Response(body, {
    headers: {
      'Content-Type':
        format === 'json' ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8',
      'Content-Disposition': `attachment; filename="${buildCategoryExportFilename(format, now)}"`,
      'Cache-Control': 'no-store',
    },
  });
};
