// shared/categoryExport.ts
//
// Serialisers for the categorization results. Shared by the browser app and
// the Cloudflare Functions so the two export endpoints
// (`GET /api/category/export?format=json|html`) and the client-side helpers
// always produce byte-identical structures.
//
// Two output formats, one source of truth (`ExportRow`):
//
//   1. **Structured JSON** (`buildCategoryExportDocument`) — the canonical
//      machine-readable representation: a folder tree plus a flat bookmark
//      list, each bookmark carrying its canonical two-level `categoryPath`.
//      This is what `POST /api/category/import` consumes to restore
//      categories, and what external tools can read directly.
//
//   2. **Netscape Bookmark File Format HTML** (`toNetscapeBookmarksHtml`) —
//      the lowest common denominator every browser (Chrome, Edge, Firefox,
//      Safari) imports since the 2000s. Layout:
//
//        书签栏 (PERSONAL_TOOLBAR_FOLDER="true")   ← browser import target
//          └─ ✨ AI 整理 <timestamp>               ← one folder per export
//               ├─ <领域>                          ← level 1 (fixed domain set)
//               │    └─ <站点 / 主题>              ← level 2
//               │         └─ <A HREF=…>书签</A>
//               └─ 未分类                          ← uncategorised bucket
//
// Scheme v2 (see `shared/categoryScheme.ts`): folder depth is hard-capped at
// two category levels. Deeper legacy paths are collapsed by
// `normalizeCategoryPath` (level 1 + deepest segment) so no bookmark is ever
// dropped. Folders are ordered by bookmark count (desc) then pinyin; bookmarks
// inside a folder by title pinyin. Titles that are empty / generic / a bare
// host become "首页 | 友好品牌名" via the shared `canonicalSiteLabel`.
//
// Format reference: <https://learn.microsoft.com/en-us/openspecs/ie_standards/ms-netscape/>

import { canonicalSiteLabel, isGenericTitle } from './siteLabel';
import {
  CATEGORY_DOMAIN_NAMES,
  MAX_CATEGORY_DEPTH,
  UNCATEGORIZED_NAME,
  normalizeCategoryPath,
} from './categoryScheme';

/** The browser's bookmark bar label used as the outermost import folder.
 *  Matches the Netscape export convention (Chrome imports under "书签栏"). */
export const BOOKMARKS_BAR_TITLE = '书签栏';

/** Prefix for the per-export session folder. Appended with a timestamp so
 *  every run is an independent, deletable unit
 *  (e.g. "✨ AI 整理 2026/8/23 13:35:35"). */
export const AI_SESSION_PREFIX = '✨ AI 整理 ';

/** Category depth the export enforces: 领域 › 站点 (2 levels).
 *  Mirrors `MAX_CATEGORY_DEPTH` from the shared scheme. */
const MAX_EXPORT_CATEGORY_DEPTH = MAX_CATEGORY_DEPTH;

/** What we feed in. Mostly a `CategoryWritebackItem` with an optional
 *  `createdAt` so the Netscape `ADD_DATE` reflects the real bookmark age
 *  instead of today. Falsy = use `generatedAt` (matches the bookmark is
 *  new in the cloud). */
export interface ExportRow {
  bookmarkId: string;
  url: string;
  title: string;
  categoryPath: string[] | null;
  createdAt?: number;
}

/** Options to `toNetscapeBookmarksHtml`. */
export interface ExportOptions {
  /** Unix seconds used as the file's own `ADD_DATE`. */
  generatedAt: number;
  /** Session folder name (e.g. "✨ AI 整理 2026/8/23 13:35:35"). Auto-generated
   *  from `generatedAt` when omitted. */
  sessionTitle?: string;
  /** Wrap the whole tree in a "书签栏" root folder (browser import target).
   *  Default true. */
  bookmarksBar?: boolean;
  /** Normalise bookmark titles: turn empty / generic (首页, Home) / bare-host
   *  titles into a "首页 | 站点" label and strip redundant whitespace.
   *  Default true. */
  normalizeTitles?: boolean;
}

/** A node in the export folder tree; counts are subtree totals. */
interface FolderNode {
  name: string;
  count: number;
  children: Map<string, FolderNode>;
  bookmarks: ExportRow[];
}

/**
 * Serialise the writeback rows into a Netscape-format HTML document.
 *
 * Layout (with the default `bookmarksBar: true`):
 *   <DL>                                       ← outermost envelope
 *     <H3 PERSONAL_TOOLBAR_FOLDER="true">书签栏</H3>   ← browser import target
 *     <DL>
 *       <H3>✨ AI 整理 2026/8/23 13:35:35</H3>  ← one folder per export
 *       <DL>
 *         <H3>开发技术</H3>                      ← level 1 (领域)
 *         <DL>
 *           <H3>GitHub</H3>                    ← level 2 (站点)
 *           <DL>
 *             <A HREF=…>…</A>
 *           </DL>
 *         </DL>
 *         <H3>未分类</H3>                        ← uncategorised siblings
 *         <DL> … </DL>
 *       </DL>
 *     </DL>
 *   </DL>
 *
 * Every row goes through `normalizeCategoryPath`, so legacy 3-level paths
 * collapse to the canonical two levels instead of being truncated silently.
 * Bookmarks with `categoryPath === null` (or a legacy 「未分类」 placement) are
 * gathered under a single "未分类" sibling so they are not dropped.
 */
export function toNetscapeBookmarksHtml(
  rows: ReadonlyArray<ExportRow>,
  options: ExportOptions,
): string {
  const gen = Math.max(0, Math.floor(options.generatedAt));
  const useBar = options.bookmarksBar ?? true;
  const normalize = options.normalizeTitles ?? true;
  const sessionTitle =
    options.sessionTitle && options.sessionTitle.trim().length > 0
      ? options.sessionTitle.trim()
      : AI_SESSION_PREFIX + formatSessionStamp(gen);
  const topTitle = useBar ? BOOKMARKS_BAR_TITLE : sessionTitle;

  const out: string[] = [];
  out.push('<!DOCTYPE NETSCAPE-Bookmark-file-1>');
  out.push('<!-- This is an automatically generated file. It will be read and overwritten. -->');
  out.push('<!-- DO NOT EDIT! -->');
  out.push('<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">');
  out.push('<TITLE>' + escapeHtml(topTitle) + '</TITLE>');
  out.push('<H1>' + escapeHtml(topTitle) + '</H1>');
  out.push('<DL><p>');

  // Outer "书签栏" folder — the browser's import landing target.
  // Per the reference template it must carry PERSONAL_TOOLBAR_FOLDER="true".
  const barIndent = '    ';
  if (useBar) {
    out.push(
      barIndent + '<DT><H3 ADD_DATE="' + gen + '" LAST_MODIFIED="' + gen
        + '" PERSONAL_TOOLBAR_FOLDER="true">'
        + escapeHtml(BOOKMARKS_BAR_TITLE) + '</H3>',
    );
    out.push(barIndent + '<DL><p>');
  }

  // Per-export "✨ AI 整理 …" session folder. Every run is an independent,
  // fully deletable unit, so re-imports never accumulate duplicate trees.
  const sessionIndent = useBar ? '        ' : '    ';
  out.push(
    sessionIndent + '<DT><H3 ADD_DATE="' + gen + '" LAST_MODIFIED="' + gen + '">'
      + escapeHtml(sessionTitle) + '</H3>',
  );
  out.push(sessionIndent + '<DL><p>');

  // --- Build the folder tree -------------------------------------------
  // Counts are subtree totals so siblings sort by their *whole* bucket, not
  // just their direct bookmarks. The tree is then emitted depth-first with
  // deterministic ordering (count desc, pinyin tiebreak).
  const root: FolderNode = { name: '', count: 0, children: new Map(), bookmarks: [] };
  const uncategorised: ExportRow[] = [];

  for (const row of rows) {
    const normalizedPath = normalizeCategoryPath(row.categoryPath);
    const path = normalizedPath ? normalizedPath.slice(0, MAX_EXPORT_CATEGORY_DEPTH) : null;
    if (!path) {
      uncategorised.push(row);
      continue;
    }
    root.count += 1;
    let node = root;
    for (const seg of path) {
      let child = node.children.get(seg);
      if (!child) {
        child = { name: seg, count: 0, children: new Map(), bookmarks: [] };
        node.children.set(seg, child);
      }
      child.count += 1;
      node = child;
    }
    node.bookmarks.push(row);
  }

  if (uncategorised.length > 0) {
    root.children.set(UNCATEGORIZED_NAME, {
      name: UNCATEGORIZED_NAME,
      count: uncategorised.length,
      children: new Map(),
      bookmarks: uncategorised,
    });
  }

  emitNode(out, root, sessionIndent, gen, normalize);

  // Close the session <DL>, the 书签栏 <DL> (if used) and the outer <DL>.
  // Every folder <DL> opened by `emitNode` is closed there, so the output is
  // a balanced tree that both browsers and our own `parseNetscapeHtml` can
  // re-read for a lossless export → import round-trip.
  out.push(sessionIndent + '</DL><p>');
  if (useBar) out.push(barIndent + '</DL><p>');
  out.push('</DL><p>');
  out.push('');
  return out.join('\r\n');
}

/** Recursively emit one folder node's children (sorted) then its own bookmarks
 *  (sorted). `indent` is the indentation already applied to this node's own
 *  `<H3>`; children get two extra spaces. */
function emitNode(
  out: string[],
  node: FolderNode,
  indent: string,
  gen: number,
  normalize: boolean,
): void {
  const children = [...node.children.values()].sort(byCountThenPinyin);
  for (const child of children) {
    const childIndent = indent + '  ';
    out.push(
      childIndent + '<DT><H3 ADD_DATE="' + gen + '" LAST_MODIFIED="' + gen + '">'
        + escapeHtml(child.name) + '</H3>',
    );
    out.push(childIndent + '<DL><p>');
    emitNode(out, child, childIndent, gen, normalize);
    out.push(childIndent + '</DL><p>');
  }

  const sortedBookmarks = node.bookmarks
    .slice()
    .sort((a, b) =>
      pinyinCompare(bookmarkSortKey(a, normalize), bookmarkSortKey(b, normalize)),
    );
  for (const row of sortedBookmarks) {
    const bIndent = indent + '  ';
    out.push(bIndent + formatBookmarkLine(row, gen, normalize));
  }
}

/** Sibling folders: most bookmarks first, pinyin as deterministic tiebreak. */
function byCountThenPinyin(a: { name: string; count: number }, b: { name: string; count: number }): number {
  return b.count - a.count || pinyinCompare(a.name, b.name);
}

/** Pinyin-aware comparison that approximates Chinese reading order (zh-Hans-CN). */
function pinyinCompare(a: string, b: string): number {
  return a.localeCompare(b, 'zh-Hans-CN');
}

/** Display key used to order a bookmark within its folder. */
function bookmarkSortKey(row: ExportRow, normalize: boolean): string {
  return normalize
    ? normalizeBookmarkTitle(row.title, row.url)
    : ((row.title ?? '').replace(/\s+/g, ' ').trim() || row.url || '');
}

/** Format a unix-second timestamp as `YYYY/M/D HH:mm:ss` (no zero-padding on
 *  month/day), matching the reference export's session-stamp style. */
function formatSessionStamp(sec: number): string {
  const d = new Date(sec * 1000);
  const n = (x: number) => String(x);
  return `${d.getFullYear()}/${n(d.getMonth() + 1)}/${n(d.getDate())} `
    + `${n(d.getHours())}:${n(d.getMinutes())}:${n(d.getSeconds())}`;
}

/** Best-effort registrable host of a URL (lowercased, www. stripped). */
function safeHost(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Registrable second-level label of a host
 *  (e.g. `amap.com` → `amap`, `sub.foo.example.co.uk` → `example`). */
function hostLabelOf(url: string): string {
  const host = safeHost(url);
  if (!host) return '';
  const parts = host.split('.');
  return parts.length >= 2 ? parts[parts.length - 2] : host;
}

/**
 * Normalise a bookmark's display title for export.
 *
 * The goal is consistency, not invention: keep meaningful titles verbatim,
 * but rescue the ones that would be useless in a bookmarks bar — empty
 * strings, bare "首页/Home" placeholders, and titles that are just the host —
 * by turning them into a "首页 | 友好品牌名" label (mirroring the reference
 * template's "首页 | 高德地图" style). The friendly brand name comes from the
 * shared `canonicalSiteLabel` resolver, so it is identical to what the AI
 * engine uses as the level-2 site folder.
 */
export function normalizeBookmarkTitle(title: string, url: string): string {
  const raw = (title ?? '').replace(/\s+/g, ' ').trim();
  const lc = raw.toLowerCase();

  // Empty or generic placeholder → "首页 | 友好品牌名" (or the URL if hostless).
  if (raw === '' || isGenericTitle(lc)) {
    const brand = canonicalSiteLabel(url);
    if (brand && brand !== '未命名站点') return `首页 | ${brand}`;
    return url && url.trim() ? url.trim() : '未命名书签';
  }

  const host = safeHost(url);
  if (host) {
    const label = hostLabelOf(url);
    // Title is literally the host (with or without www) → treat as generic.
    if (lc === host || lc === label) {
      return `首页 | ${canonicalSiteLabel(url)}`;
    }
    // Already contains the site label → don't double up.
    if (label && lc.includes(label)) return raw;
  }

  return raw;
}

/** Render one `<DT><A HREF=…>…</A>` line. The browser importer only needs
 *  HREF and the inner text, but ADD_DATE / ICON help keep parity with the
 *  cloud timestamps where we have them. When `normalize` is set, the title
 *  is run through {@link normalizeBookmarkTitle}. */
function formatBookmarkLine(row: ExportRow, fallbackGen: number, normalize: boolean): string {
  const addDate = Number.isFinite(row.createdAt) && row.createdAt
    ? Math.max(0, Math.floor(row.createdAt))
    : fallbackGen;
  const title = normalize
    ? normalizeBookmarkTitle(row.title, row.url)
    : (row.title ?? '').replace(/\s+/g, ' ').trim() || row.url;
  return (
    '<DT><A HREF="' + escapeAttr(row.url) + '" ADD_DATE="' + addDate + '">'
      + escapeHtml(title) + '</A>'
  );
}

/** HTML-escape an attribute value: `&`, `"`, the URL-significant chars. */
function escapeAttr(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;');
}

/** HTML-escape element text. */
function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/* ------------------------------------------------------------------ *
 * Structured category export (scheme v2, JSON)
 * ------------------------------------------------------------------ */

/** One bookmark in the structured export. `title` is the stored title,
 *  verbatim — no display normalisation, so round-trips lose nothing. */
export interface CategoryExportBookmark {
  id: string;
  url: string;
  title: string;
  /** Canonical two-level path `[领域, 站点/主题]`; null = 未分类. */
  categoryPath: string[] | null;
  /** The stored placement path when it differed from `categoryPath` (e.g. a
   *  legacy 3-level path collapsed to 2). Kept for audit / lossless import. */
  originalPath?: string[];
  /** Unix seconds, when known. */
  createdAt?: number;
}

/** One folder node in the structured export tree with its subtree count. */
export interface CategoryFolderNode {
  name: string;
  /** Full path from the root, e.g. `["开发技术", "GitHub"]`. */
  path: string[];
  /** Number of bookmarks anywhere in this subtree. */
  count: number;
  children: CategoryFolderNode[];
}

export interface CategoryExportStats {
  total: number;
  categorized: number;
  uncategorized: number;
  /** Number of folder nodes (domains + level-2 folders). */
  folders: number;
}

/** The payload of `GET /api/category/export?format=json` and the accepted
 *  input of `POST /api/category/import` (JSON form). */
export interface CategoryExportDocument {
  application: 'TagNest';
  format: 'tagnest-category-tree';
  /** Scheme version (2 = 领域 › 站点, max depth 2). */
  version: 2;
  /** ISO timestamp of the export. */
  exportedAt: string;
  scheme: {
    maxDepth: number;
    domains: string[];
    uncategorized: string;
  };
  stats: CategoryExportStats;
  /** Folder tree built from the normalized paths, count desc then pinyin. */
  folders: CategoryFolderNode[];
  /** Flat list, one entry per live non-private bookmark (nothing dropped). */
  bookmarks: CategoryExportBookmark[];
}

export interface BuildCategoryExportOptions {
  /** Unix seconds — drives the default `exportedAt` and folder timestamps. */
  generatedAt?: number;
  /** ISO timestamp; defaults to `generatedAt` (or now). */
  exportedAt?: string;
}

interface MutableFolderNode {
  name: string;
  path: string[];
  count: number;
  children: Map<string, MutableFolderNode>;
}

function finalizeFolders(nodes: Map<string, MutableFolderNode>): CategoryFolderNode[] {
  return [...nodes.values()]
    .sort((a, b) => b.count - a.count || pinyinCompare(a.name, b.name))
    .map((node) => ({
      name: node.name,
      path: node.path,
      count: node.count,
      children: finalizeFolders(node.children),
    }));
}

/**
 * Builds the structured category document from bookmark rows.
 *
 * Every row is kept — rows without a usable path stay in `bookmarks` with
 * `categoryPath: null` and are counted in `stats.uncategorized`. Paths go
 * through `normalizeCategoryPath`, so legacy deeper paths collapse to two
 * levels and the original is preserved in `originalPath`.
 */
export function buildCategoryExportDocument(
  rows: ReadonlyArray<ExportRow>,
  options: BuildCategoryExportOptions = {},
): CategoryExportDocument {
  const generatedAt =
    typeof options.generatedAt === 'number' && Number.isFinite(options.generatedAt)
      ? Math.floor(options.generatedAt)
      : Math.floor(Date.now() / 1000);
  const exportedAt = options.exportedAt ?? new Date(generatedAt * 1000).toISOString();

  const roots = new Map<string, MutableFolderNode>();
  const bookmarks: CategoryExportBookmark[] = [];
  let categorized = 0;

  for (const row of rows) {
    const rawPath =
      row.categoryPath && row.categoryPath.length > 0 ? row.categoryPath.slice() : null;
    const normalized = normalizeCategoryPath(rawPath);
    const entry: CategoryExportBookmark = {
      id: row.bookmarkId,
      url: row.url,
      title: row.title ?? '',
      categoryPath: normalized,
    };
    if (
      rawPath &&
      normalized &&
      (rawPath.length !== normalized.length || rawPath.some((seg, i) => seg !== normalized[i]))
    ) {
      entry.originalPath = rawPath;
    }
    if (typeof row.createdAt === 'number' && Number.isFinite(row.createdAt)) {
      entry.createdAt = Math.floor(row.createdAt);
    }
    bookmarks.push(entry);

    if (!normalized) continue;
    categorized += 1;

    let level = roots;
    let prefix: string[] = [];
    for (const seg of normalized.slice(0, MAX_EXPORT_CATEGORY_DEPTH)) {
      prefix = [...prefix, seg];
      let node = level.get(seg);
      if (!node) {
        node = { name: seg, path: prefix, count: 0, children: new Map() };
        level.set(seg, node);
      }
      node.count += 1;
      level = node.children;
    }
  }

  // Deterministic order: by category path (uncategorized last), then title.
  bookmarks.sort((a, b) => {
    const pa = a.categoryPath ? a.categoryPath.join(' > ') : '\uffff';
    const pb = b.categoryPath ? b.categoryPath.join(' > ') : '\uffff';
    return (
      pinyinCompare(pa, pb) ||
      pinyinCompare(a.title, b.title) ||
      pinyinCompare(a.url, b.url)
    );
  });

  const folders = finalizeFolders(roots);
  const countFolders = (nodes: CategoryFolderNode[]): number =>
    nodes.reduce((sum, node) => sum + 1 + countFolders(node.children), 0);

  return {
    application: 'TagNest',
    format: 'tagnest-category-tree',
    version: 2,
    exportedAt,
    scheme: {
      maxDepth: MAX_CATEGORY_DEPTH,
      domains: [...CATEGORY_DOMAIN_NAMES],
      uncategorized: UNCATEGORIZED_NAME,
    },
    stats: {
      total: bookmarks.length,
      categorized,
      uncategorized: bookmarks.length - categorized,
      folders: countFolders(folders),
    },
    folders,
    bookmarks,
  };
}

/** Pretty JSON for the structured export (stable key order, trailing newline). */
export function serializeCategoryExportDocument(doc: CategoryExportDocument): string {
  return JSON.stringify(doc, null, 2) + '\n';
}

/** File name for the server-side category export endpoint. */
export function buildCategoryExportFilename(
  format: 'json' | 'html',
  now: Date = new Date(),
): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `tagnest-categories-${stamp}.${format}`;
}

/** Build a stable filename like `tagnest-categories-2026-08-23-1830.html`. */
export function buildExportFilename(now: Date = new Date()): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-`
    + `${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `tagnest-categories-${stamp}.html`;
}
