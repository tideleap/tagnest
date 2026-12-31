// functions/_lib/category-transfer.ts
//
// Transfer layer for the scheme v2 category tree (领域 › 站点, max depth 2):
//
//   - `loadCategoryExportRows` / `exportCategoryDocument` — read every live,
//     non-private bookmark with its derived category path (never stored) so
//     the export endpoints can serialize either the structured JSON document
//     or the Netscape HTML without the two formats drifting apart;
//   - `importCategoryContent` — parses a TagNest JSON export, a generic JSON /
//     Netscape HTML / CSV file, matches entries to the user's own live
//     bookmarks by URL key, normalizes each folder path onto the two-level
//     scheme, and writes `bookmark_primary_category` rows with
//     `source = 'import'`. Entries that do not match (or carry no usable
//     category) are counted and left untouched — nothing is ever deleted;
//   - `normalizeCategoryPlacements` — one-shot repair for libraries that still
//     hold pre-v2 placements: collapses legacy 3-level paths onto
//     `[领域, 最深层]`, re-homes the nodes under canonical parents and
//     re-points the placement to the canonical leaf.
//
// All three paths keep the invariant that the category path is derived from
// `tags.parent_id`, never stored — see `docs/CATEGORY-SCHEME.md`.

import type { Env } from './env';
import type { CategoryImportResult, CategoryNormalizeResult } from '../../shared/types';
import {
  MAX_FOLDER_NAME_LENGTH,
  normalizeCategoryPath,
  stripFolderWrappers,
} from '../../shared/categoryScheme';
import {
  buildCategoryExportDocument,
  type CategoryExportDocument,
  type ExportRow,
} from '../../shared/categoryExport';
import { badRequest, tooLarge } from './http';
import { PRIVATE_BOOKMARK_CLAUSE } from './db';
import { nowIso } from './ids';
import {
  bumpBookmarksUpdatedAt,
  categoryPathKey,
  deriveCategoryPathFromNodes,
  ensureCategoryPaths,
  loadTagNodes,
} from './ai/store';
import {
  detectSource,
  parseBySource,
  type ImportSource,
  type ParseOutcome,
} from './import-parsers';
import { urlKey } from './urlkey';

/** Bookmarks read per keyset page while exporting / normalizing. */
export const CATEGORY_TRANSFER_PAGE_SIZE = 500;

/** Upper bound on one import payload (characters; ~8 MB for ASCII files). */
export const MAX_CATEGORY_IMPORT_CHARS = 8 * 1024 * 1024;

/** Statements per D1 batch. D1 caps a batch at 100 statements. */
const WRITE_BATCH = 90;

/** Unmatched URLs echoed back so the UI can tell the user what was skipped. */
const UNMATCHED_SAMPLE_LIMIT = 20;

/** A file that is recognisably a TagNest category export, or one of the
 *  generic bookmark formats the shared import parsers already understand. */
export type CategoryImportSource = 'tagnest-json' | ImportSource;

/* ------------------------------------------------------------------ *
 * Shared queries
 * ------------------------------------------------------------------ */

/** Accepted placement tag ids for a set of bookmarks (chunked for D1). */
async function loadPlacementTagIds(
  env: Env,
  bookmarkIds: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const unique = [...new Set(bookmarkIds)];
  for (let i = 0; i < unique.length; i += WRITE_BATCH) {
    const slice = unique.slice(i, i + WRITE_BATCH);
    const placeholders = slice.map(() => '?').join(',');
    const res = await env.DB.prepare(
      `SELECT bookmark_id, tag_id FROM bookmark_primary_category
        WHERE status = 'accepted' AND bookmark_id IN (${placeholders})`,
    )
      .bind(...slice)
      .all<{ bookmark_id: string; tag_id: string }>();
    for (const row of res.results) map.set(row.bookmark_id, row.tag_id);
  }
  return map;
}

/** Converts the stored ISO timestamp (or numeric epoch) to unix seconds. */
function isoToUnixSeconds(value: string | number | null | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.floor(value > 1e12 ? value / 1000 : value);
  }
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const ms = Date.parse(value);
  if (Number.isFinite(ms)) return Math.floor(ms / 1000);
  const n = Number(value);
  if (Number.isFinite(n) && n > 0) return Math.floor(n > 1e12 ? n / 1000 : n);
  return undefined;
}

/* ------------------------------------------------------------------ *
 * Export
 * ------------------------------------------------------------------ */

interface ExportBookmarkRow {
  id: string;
  url: string;
  title: string | null;
  created_at: string | null;
}

/**
 * Loads every live, non-private bookmark of the user with its derived
 * category path. Private bookmarks (and bookmarks carrying a private tag) are
 * excluded by `PRIVATE_BOOKMARK_CLAUSE` — they must never leak into an export
 * file. Keyset-paged over `bookmarks.id` so a large library streams.
 */
export async function loadCategoryExportRows(env: Env, userId: string): Promise<ExportRow[]> {
  const nodeById = await loadTagNodes(env, userId);
  const rows: ExportRow[] = [];
  let cursor = '';

  for (;;) {
    const page = await env.DB.prepare(
      `SELECT b.id AS id, b.url AS url, b.title AS title, b.created_at AS created_at
         FROM bookmarks b
        WHERE b.user_id = ? AND b.deleted_at IS NULL AND ${PRIVATE_BOOKMARK_CLAUSE}
          AND b.id > ?
        ORDER BY b.id
        LIMIT ?`,
    )
      .bind(userId, cursor, CATEGORY_TRANSFER_PAGE_SIZE)
      .all<ExportBookmarkRow>();

    const batch = page.results;
    if (batch.length === 0) break;

    const placements = await loadPlacementTagIds(env, batch.map((r) => r.id));
    for (const row of batch) {
      const tagId = placements.get(row.id);
      const path = tagId ? deriveCategoryPathFromNodes(nodeById, tagId) : null;
      const createdAt = isoToUnixSeconds(row.created_at);
      rows.push({
        bookmarkId: row.id,
        url: row.url,
        title: row.title ?? '',
        categoryPath: path,
        ...(createdAt !== undefined ? { createdAt } : {}),
      });
    }

    cursor = batch[batch.length - 1].id;
    if (batch.length < CATEGORY_TRANSFER_PAGE_SIZE) break;
  }

  return rows;
}

/** Full structured export document for `GET /api/category/export?format=json`. */
export async function exportCategoryDocument(
  env: Env,
  userId: string,
  generatedAt: number = Math.floor(Date.now() / 1000),
): Promise<CategoryExportDocument> {
  const rows = await loadCategoryExportRows(env, userId);
  return buildCategoryExportDocument(rows, { generatedAt });
}

/* ------------------------------------------------------------------ *
 * Import
 * ------------------------------------------------------------------ */

interface DesiredPlacement {
  url: string;
  /** Normalized two-level path, or null when the entry is uncategorized. */
  path: string[] | null;
}

/** Rejects obviously malformed paths before they reach D1. */
function isUsablePath(path: string[] | null): path is string[] {
  return Boolean(path && path.length > 0 && path[0].length <= MAX_FOLDER_NAME_LENGTH);
}

/**
 * Imports a category file into the caller's library.
 *
 * Pipeline:
 *   1. detect + parse (TagNest JSON / generic JSON / Netscape HTML / CSV);
 *   2. per entry: strip browser/session wrappers (`书签栏`, `✨ AI 整理 …`) and
 *      normalize onto the two-level scheme; entries without a usable category
 *      are counted as `uncategorized` and never modify existing placements;
 *   3. match categorized entries to the user's live non-private bookmarks by
 *      `urlKey` (scheme-, fragment- and tracking-parameter-insensitive);
 *   4. skip entries whose bookmark already sits on the same path
 *      (`unchanged`, so repeated imports are idempotent);
 *   5. materialise the missing folders / re-home same-named nodes under their
 *      canonical parent via `ensureCategoryPaths`, then upsert the placement
 *      with `source = 'import'` and bump `bookmarks.updated_at` so the change
 *      reaches the user's other browsers through sync-pull.
 */
export async function importCategoryContent(
  env: Env,
  userId: string,
  content: string,
  filename = '',
  now: number = Math.floor(Date.now() / 1000),
): Promise<CategoryImportResult> {
  if (content.length > MAX_CATEGORY_IMPORT_CHARS) {
    throw tooLarge('分类文件过大，请控制在 8MB 以内');
  }

  // ---- 1. Detect + parse ------------------------------------------------
  const rawSource = detectSource(filename, content);
  let source: CategoryImportSource = rawSource;
  let parsed: ParseOutcome;
  if (rawSource === 'json') {
    let probe: unknown;
    try {
      probe = JSON.parse(content);
    } catch {
      throw badRequest('JSON 文件解析失败，请检查文件是否完整');
    }
    if (
      probe &&
      typeof probe === 'object' &&
      (probe as { format?: unknown }).format === 'tagnest-category-tree'
    ) {
      source = 'tagnest-json';
    }
    parsed = parseBySource('json', content);
  } else {
    parsed = parseBySource(rawSource, content);
  }
  if (parsed.items.length === 0) throw badRequest('文件中没有可导入的书签');

  // ---- 2. Normalize paths, dedupe by URL key (last entry wins) ----------
  const desired = new Map<string, DesiredPlacement>();
  for (const item of parsed.items) {
    const key = urlKey(item.url);
    if (!key) continue;
    const stripped = stripFolderWrappers(item.folderPath);
    const normalizedRaw = normalizeCategoryPath(stripped);
    const normalized = isUsablePath(normalizedRaw) ? normalizedRaw : null;
    desired.set(key, { url: item.url, path: normalized });
  }
  const duplicates = Math.max(0, parsed.items.length - desired.size);

  // ---- 3. Match against the user's own live, non-private bookmarks ------
  const liveRows = await env.DB.prepare(
    `SELECT b.id AS id, b.url AS url
       FROM bookmarks b
      WHERE b.user_id = ? AND b.deleted_at IS NULL AND ${PRIVATE_BOOKMARK_CLAUSE}`,
  )
    .bind(userId)
    .all<{ id: string; url: string }>();

  const bookmarkByUrlKey = new Map<string, string>();
  for (const row of liveRows.results) {
    const key = urlKey(row.url);
    if (key && !bookmarkByUrlKey.has(key)) bookmarkByUrlKey.set(key, row.id);
  }

  const targets = new Map<string, { path: string[]; key: string }>();
  let matched = 0;
  let uncategorized = 0;
  let unmatched = 0;
  const unmatchedSamples: string[] = [];

  for (const [key, entry] of desired) {
    if (!entry.path) {
      uncategorized += 1;
      continue;
    }
    const bookmarkId = bookmarkByUrlKey.get(key);
    if (!bookmarkId) {
      unmatched += 1;
      if (unmatchedSamples.length < UNMATCHED_SAMPLE_LIMIT) unmatchedSamples.push(entry.url);
      continue;
    }
    matched += 1;
    targets.set(bookmarkId, { path: entry.path, key: categoryPathKey(entry.path) });
  }

  // ---- 4. Diff against current placements --------------------------------
  const baseResult: CategoryImportResult = {
    source,
    total: parsed.items.length,
    invalid: parsed.invalid,
    duplicates,
    matched,
    imported: 0,
    unchanged: matched,
    uncategorized,
    unmatched,
    unmatchedSamples,
    foldersCreated: 0,
    reparented: 0,
  };
  if (targets.size === 0) return baseResult;

  const existingTagByBookmark = await loadPlacementTagIds(env, [...targets.keys()]);
  const nodeById = await loadTagNodes(env, userId);

  const uniquePaths = new Map<string, string[]>();
  const pendingWrites: Array<{ bookmarkId: string; pathKey: string }> = [];
  let unchanged = 0;

  for (const [bookmarkId, target] of targets) {
    const currentTagId = existingTagByBookmark.get(bookmarkId);
    const currentPath = currentTagId ? deriveCategoryPathFromNodes(nodeById, currentTagId) : null;
    const currentKey = currentPath ? categoryPathKey(currentPath) : '';
    if (currentKey === target.key) {
      unchanged += 1;
      continue;
    }
    if (!uniquePaths.has(target.key)) uniquePaths.set(target.key, target.path);
    pendingWrites.push({ bookmarkId, pathKey: target.key });
  }

  if (pendingWrites.length === 0) {
    return { ...baseResult, unchanged };
  }

  // ---- 5. Materialise folders + write placements -------------------------
  const ensured = await ensureCategoryPaths(env, userId, [...uniquePaths.values()]);
  const ns = new Date(now * 1000).toISOString();
  const statements: D1PreparedStatement[] = [];
  const writtenIds: string[] = [];

  for (const write of pendingWrites) {
    const tagId = ensured.leafIds.get(write.pathKey);
    if (!tagId) continue;
    writtenIds.push(write.bookmarkId);
    statements.push(
      env.DB.prepare(
        `INSERT INTO bookmark_primary_category
           (bookmark_id, tag_id, confidence, source, job_id, status, decided_at, updated_at)
         VALUES (?, ?, NULL, 'import', NULL, 'accepted', ?, ?)
         ON CONFLICT (bookmark_id) DO UPDATE SET
           tag_id = excluded.tag_id,
           confidence = excluded.confidence,
           source = excluded.source,
           job_id = excluded.job_id,
           status = excluded.status,
           decided_at = excluded.decided_at,
           updated_at = excluded.updated_at`,
      ).bind(write.bookmarkId, tagId, ns, ns),
    );
  }

  for (let i = 0; i < statements.length; i += WRITE_BATCH) {
    await env.DB.batch(statements.slice(i, i + WRITE_BATCH));
  }
  await bumpBookmarksUpdatedAt(env, userId, writtenIds, ns);

  return {
    ...baseResult,
    imported: writtenIds.length,
    unchanged,
    foldersCreated: ensured.created,
    reparented: ensured.reparented,
  };
}

/* ------------------------------------------------------------------ *
 * Normalize existing placements
 * ------------------------------------------------------------------ */

/**
 * Repairs pre-v2 placements in place: every accepted placement whose derived
 * path still has more than two levels (or an uncanonical domain spelling /
 * legacy parent chain) is re-pointed to the canonical `[领域, 最深层]` node.
 * Nodes are re-homed under the canonical parent by `ensureCategoryPaths`.
 *
 * `未分类…` and `成人内容` placements are already canonical and left alone;
 * private bookmarks are out of scope (same privacy clause as the export).
 * Old intermediate tags are never deleted here — they may still be used as
 * ordinary tags — so the caller can clean them up separately if desired.
 */
export async function normalizeCategoryPlacements(
  env: Env,
  userId: string,
): Promise<CategoryNormalizeResult> {
  const nodeById = await loadTagNodes(env, userId);

  const rows: Array<{ bookmark_id: string; tag_id: string }> = [];
  let cursor = '';
  for (;;) {
    const page = await env.DB.prepare(
      `SELECT bpc.bookmark_id AS bookmark_id, bpc.tag_id AS tag_id
         FROM bookmark_primary_category bpc
         JOIN bookmarks b ON b.id = bpc.bookmark_id
        WHERE b.user_id = ? AND b.deleted_at IS NULL AND ${PRIVATE_BOOKMARK_CLAUSE}
          AND bpc.status = 'accepted' AND bpc.bookmark_id > ?
        ORDER BY bpc.bookmark_id
        LIMIT ?`,
    )
      .bind(userId, cursor, CATEGORY_TRANSFER_PAGE_SIZE)
      .all<{ bookmark_id: string; tag_id: string }>();

    const batch = page.results;
    if (batch.length === 0) break;
    rows.push(...batch);
    cursor = batch[batch.length - 1].bookmark_id;
    if (batch.length < CATEGORY_TRANSFER_PAGE_SIZE) break;
  }

  const plans: Array<{ bookmarkId: string; path: string[]; key: string }> = [];
  for (const row of rows) {
    const current = deriveCategoryPathFromNodes(nodeById, row.tag_id);
    if (!current) continue; // orphan placement: tag no longer exists
    const normalized = normalizeCategoryPath(current);
    // `未分类…` collapses to null and is already the canonical bucket.
    if (!normalized) continue;
    if (categoryPathKey(current) === categoryPathKey(normalized)) continue;
    plans.push({ bookmarkId: row.bookmark_id, path: normalized, key: categoryPathKey(normalized) });
  }

  const result: CategoryNormalizeResult = {
    scanned: rows.length,
    updated: 0,
    unchanged: rows.length,
    foldersCreated: 0,
    reparented: 0,
  };
  if (plans.length === 0) return result;

  const uniquePaths = new Map<string, string[]>();
  for (const plan of plans) {
    if (!uniquePaths.has(plan.key)) uniquePaths.set(plan.key, plan.path);
  }
  const ensured = await ensureCategoryPaths(env, userId, [...uniquePaths.values()]);

  const ts = nowIso();
  const statements: D1PreparedStatement[] = [];
  const updatedIds: string[] = [];
  for (const plan of plans) {
    const tagId = ensured.leafIds.get(plan.key);
    if (!tagId) continue;
    updatedIds.push(plan.bookmarkId);
    statements.push(
      env.DB.prepare(
        `UPDATE bookmark_primary_category SET tag_id = ?, updated_at = ? WHERE bookmark_id = ?`,
      ).bind(tagId, ts, plan.bookmarkId),
    );
  }
  for (let i = 0; i < statements.length; i += WRITE_BATCH) {
    await env.DB.batch(statements.slice(i, i + WRITE_BATCH));
  }
  await bumpBookmarksUpdatedAt(env, userId, updatedIds, ts);

  return {
    scanned: rows.length,
    updated: updatedIds.length,
    unchanged: rows.length - updatedIds.length,
    foldersCreated: ensured.created,
    reparented: ensured.reparented,
  };
}
