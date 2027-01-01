import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { badRequest, conflict, notFound, readJson } from '../../_lib/http';
import { createLogger } from '../../_lib/logger';
import { newId, nowIso } from '../../_lib/ids';
import { ensureTags, queryInChunks } from '../../_lib/db';
import { applyRulesForBookmarks } from '../../_lib/rules';
import { organizeBookmarks, type AutoOrganizeReport } from '../../_lib/auto-organize';
import type { ParsedItem } from '../../_lib/import-parsers';
import { planImportRow } from '../../_lib/import-plan';
import { faviconFor, titleFallback, urlKey } from '../../_lib/urlkey';

/**
 * Writes a staged import.
 *
 * Rows go in batches rather than one statement per bookmark: a 10k-item import
 * as 10k round trips would exceed the request budget several times over.
 */
const WRITE_BATCH = 50;

/**
 * D1 rejects a batch holding more than 100 statements. A full write batch is
 * 50 bookmarks plus their tag links, which passes 100 as soon as items carry
 * more than one tag, so every batch is sliced before it reaches the wire.
 */
const BATCH_STATEMENT_LIMIT = 100;

export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const log = createLogger(ctx.env);
  const body = await readJson<{
    token?: string;
    foldersAsTags?: boolean;
    skipDuplicates?: boolean;
    extraTagNames?: string[];
    /** Auto-Organize v3: dedupe, classify and write browser-ready folders (default true). */
    autoOrganize?: boolean;
  }>(ctx.request);

  const token = String(body.token ?? '');
  if (!token) throw badRequest('缺少导入令牌');

  const staged = await ctx.env.DB.prepare(
    `SELECT payload FROM import_staging WHERE token = ? AND user_id = ? AND expires_at > ? LIMIT 1`,
  )
    .bind(token, userId, nowIso())
    .first<{ payload: string }>();

  if (!staged) throw notFound('导入会话已过期，请重新上传文件');

  let items: ParsedItem[];
  try {
    items = JSON.parse(staged.payload) as ParsedItem[];
  } catch {
    throw badRequest('导入数据已损坏，请重新上传');
  }

  // Atomically consume the staging row before any write starts. A retried or
  // double-clicked commit therefore cannot replay the whole file: the data
  // itself is protected by INSERT OR IGNORE, but a replay would still inflate
  // the imported/skipped counters and re-run every batch for nothing. The
  // loser of the race gets a clear 409 instead of a duplicate stream.
  const claimed = await ctx.env.DB.prepare(
    `DELETE FROM import_staging WHERE token = ? AND user_id = ?`,
  )
    .bind(token, userId)
    .run();
  if (Number((claimed as { meta?: { changes?: number } }).meta?.changes ?? 0) === 0) {
    throw conflict('导入会话已处理或已过期，请重新上传文件');
  }

  const foldersAsTags = body.foldersAsTags !== false;
  const skipDuplicates = body.skipDuplicates !== false;
  const extraNames = Array.isArray(body.extraTagNames)
    ? body.extraTagNames.map(String).slice(0, 10)
    : [];

  /* ---- Resolve every tag up front ------------------------------- */

  const wanted = new Set<string>(extraNames);
  for (const item of items) {
    for (const t of item.tagNames) wanted.add(t);
    if (foldersAsTags) {
      // Only the leaf folder becomes a tag. Turning every ancestor into one
      // produces a wall of near-useless chips like "Bookmarks bar".
      const leaf = item.folderPath[item.folderPath.length - 1];
      if (leaf) wanted.add(leaf);
    }
  }

  const before = await countTags(ctx.env, userId);
  const { ids: resolvedIds } = await ensureTags(ctx.env, userId, [...wanted]);
  const after = await countTags(ctx.env, userId);

  const tagIdByLower = new Map<string, string>();
  if (resolvedIds.length > 0) {
    const rows = await queryInChunks<{ id: string; name: string }, { id: string; name: string }>(
      ctx.env.DB,
      resolvedIds,
      [userId],
      (ph) => `SELECT id, name FROM tags WHERE user_id = ? AND id IN (${ph})`,
      (r) => r,
    );
    for (const r of rows) tagIdByLower.set(r.name.toLowerCase(), r.id);
  }

  const extraIds = extraNames
    .map((n) => tagIdByLower.get(n.trim().toLowerCase()))
    .filter((v): v is string => Boolean(v));

  /* ---- Existing URLs -------------------------------------------- */

  // key → id of the bookmark that already holds that URL. The id matters:
  // without it the writer cannot attach tags to a URL it is not allowed to
  // insert again (see `planImportRow`).
  const existing = await loadExistingIdsByKey(ctx.env, userId, items.map((i) => urlKey(i.url)));

  /* ---- Write (streams progress as batches commit) --------------- */

  const total = items.length;
  const ts = nowIso();
  const encoder = new TextEncoder();
  const progress = (done: number, skipped: number, failed: number) =>
    `${JSON.stringify({ type: 'progress', done, total, skipped, failed })}\n`;

  // Build the NDJSON body as a stream so a large import reports live progress
  // instead of holding the client questioningly at 0% until the last batch.
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let imported = 0;
      let skipped = 0;
      let failed = 0;
      const importedIds: string[] = [];

      const tagLink = (bookmarkId: string, tagId: string) =>
        ctx.env.DB.prepare(
          `INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)`,
        ).bind(bookmarkId, tagId);

      for (let i = 0; i < items.length; i += WRITE_BATCH) {
        const chunk = items.slice(i, i + WRITE_BATCH);
        // Grouped per row, not one flat list: when a batch is rejected the
        // writer replays it row by row, and that only works if it knows which
        // statements belong together.
        const rows: { statements: D1PreparedStatement[]; isNew: boolean; bookmarkId: string }[] = [];

        for (const item of chunk) {
          const key = urlKey(item.url);
          const plan = planImportRow(item, key, {
            existing,
            tagIdByLower,
            extraIds,
            foldersAsTags,
            skipDuplicates,
            newId,
          });

          if (plan.kind === 'skip') {
            skipped += 1;
            continue;
          }

          if (plan.kind === 'merge') {
            // The URL is already live and the schema forbids a second row, so
            // the honest outcome is "merge this file's tags onto the bookmark
            // that is already there" — counted as skipped because no new
            // bookmark was created.
            rows.push({
              statements: plan.tagIds.map((t) => tagLink(plan.bookmarkId, t)),
              isNew: false,
              bookmarkId: plan.bookmarkId,
            });
            skipped += 1;
            continue;
          }

          rows.push({
            statements: [
              ctx.env.DB.prepare(
                `INSERT OR IGNORE INTO bookmarks
                   (id, user_id, url, url_key, title, description, favicon_url, cover_url, note,
                    ai_summary, is_favorite, is_archived, visit_count, last_visited_at,
                    snapshot_key, snapshot_keys, created_at, updated_at, deleted_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, 0, ?, 0, NULL, ?, ?, ?, ?, NULL)`,
              ).bind(
                plan.bookmarkId,
                userId,
                item.url,
                key,
                (item.title || titleFallback(item.url)).slice(0, 300),
                item.description ? String(item.description).slice(0, 2000) : null,
                faviconFor(item.url),
                item.note ? String(item.note).slice(0, 20000) : null,
                item.isArchived ? 1 : 0,
                // Y4: carry snapshot references from a TagNest→TagNest migration
                // package. `merge`/`skip` paths leave the existing bookmark's
                // snapshots untouched on purpose (see docs/EXPORT-SCHEMA.md).
                item.snapshotKey ?? null,
                JSON.stringify(item.snapshotKeys ?? []),
                item.addedAt ?? ts,
                ts,
              ),
              ...plan.tagIds.map((t) => tagLink(plan.bookmarkId, t)),
            ],
            isNew: true,
            bookmarkId: plan.bookmarkId,
          });
        }

        const statements = rows.flatMap((r) => r.statements);
        if (statements.length > 0) {
          try {
            await runBatched(ctx.env.DB, statements);
            // Only count rows whose statements actually committed; the old
            // code incremented `imported` at plan time, so a failed batch (or
            // a replay) reported rows that were never written.
            imported += rows.reduce((n, r) => n + (r.isNew ? 1 : 0), 0);
            importedIds.push(...rows.filter((r) => r.isNew).map((r) => r.bookmarkId));
          } catch (e) {
            // A batch can still be rejected by something outside our control —
            // most plausibly a URL saved from the extension while the import
            // was running. Replaying row by row bounds the damage to the one
            // row that is actually bad instead of the surrounding 49.
            log.error('import.batch_failed', {
              userId,
              error: e instanceof Error ? e.message : String(e),
            });
            for (const row of rows) {
              try {
                await runBatched(ctx.env.DB, row.statements);
                if (row.isNew) {
                  imported += 1;
                  importedIds.push(row.bookmarkId);
                }
              } catch (rowError) {
                log.error('import.row_failed', {
                  userId,
                  error: rowError instanceof Error ? rowError.message : String(rowError),
                });
                failed += 1;
                // A merge row was pre-counted as skipped before its tag links
                // were attempted; when those fail it is a failure, not a skip.
                if (!row.isNew) skipped = Math.max(0, skipped - 1);
              }
            }
          }
        }

        // FE-8: deterministic rules run over the freshly stored rows (before
        // any AI pass). Best-effort: rule failures must not fail the import.
        const ruleIds = rows.filter((r) => r.isNew).map((r) => r.bookmarkId);
        if (ruleIds.length > 0) {
          try {
            await applyRulesForBookmarks(ctx.env, userId, ruleIds, 'import');
          } catch (ruleError) {
            log.error('import.rules_failed', {
              userId,
              error: ruleError instanceof Error ? ruleError.message : String(ruleError),
            });
          }
        }

        const done = Math.min(i + chunk.length, total);
        controller.enqueue(encoder.encode(progress(done, skipped, failed)));
      }

      // Auto-Organize v3: classify, dedupe and materialise browser-ready
      // folders right after import. Best-effort: a cleanup failure must never
      // fail the import itself — the user can always trigger /api/organize/auto.
      let autoOrganize: AutoOrganizeReport | null = null;
      if (body.autoOrganize !== false && importedIds.length > 0) {
        try {
          autoOrganize = await organizeBookmarks(ctx.env, userId, { ids: importedIds });
        } catch (e) {
          log.error('import.auto_organize_failed', {
            userId,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      }

      const result = {
        type: 'result',
        imported: Math.max(imported, 0),
        skipped,
        failed: Math.max(failed, 0),
        tagsCreated: Math.max(after - before, 0),
        ...(autoOrganize ? { autoOrganize } : {}),
      };
      controller.enqueue(encoder.encode(`${JSON.stringify(result)}\n`));
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
};

async function countTags(env: Env, userId: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS c FROM tags WHERE user_id = ?`)
    .bind(userId)
    .first<{ c: number }>();
  return Number(row?.c ?? 0);
}

/** Splits a statement list so no single `batch()` exceeds D1's 100-statement cap. */
async function runBatched(db: Env['DB'], statements: D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < statements.length; i += BATCH_STATEMENT_LIMIT) {
    await db.batch(statements.slice(i, i + BATCH_STATEMENT_LIMIT));
  }
}

/** Maps every already-stored `url_key` to the id of the live bookmark holding it. */
async function loadExistingIdsByKey(
  env: Env,
  userId: string,
  keys: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(keys)];
  const rows = await queryInChunks<
    { id: string; url_key: string },
    { id: string; url_key: string }
  >(
    env.DB,
    unique,
    [userId],
    (ph) =>
      `SELECT id, url_key FROM bookmarks WHERE user_id = ? AND deleted_at IS NULL AND url_key IN (${ph})`,
    (r) => r,
  );
  return new Map(rows.map((r) => [r.url_key, r.id]));
}
