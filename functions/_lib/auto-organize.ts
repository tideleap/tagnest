import type { Env } from './env';
import type { AutoOrganizeOptions, AutoOrganizeReport } from '../../shared/types';
export type { AutoOrganizeOptions, AutoOrganizeReport };
import { nowIso } from './ids';
import {
  attachTags,
  PRIVATE_BOOKMARK_CLAUSE,
  queryInChunks,
  setBookmarkTags,
  ensureTags,
} from './db';
import { deriveCategoryPaths, deriveCategoryPathFromNodes, ensureCategoryPath, loadTagNodes } from './ai/store';
import { ADULT_TAG_NAME, looksAdult } from './ai/adult';
import { foldHost, urlKey } from './urlkey';
import { siteFolderName } from '../../shared/categoryScheme';
import {
  classifyBookmarkDeterministic,
  planHierarchy,
  registrableDomain,
  type DeterministicClassification,
} from '../../shared/classificationRules';
import { canonicalDomain, isKnownDomain, UNCATEGORIZED_NAME } from '../../shared/categoryScheme';

/**
 * Auto-Organize v3 — deterministic-first bookmark cleanup + browser sync feed.
 *
 * Pipeline (runs with zero model dependency, so coverage never collapses when
 * AI is unconfigured or a provider is down):
 *   1. Deduplicate by canonical `urlKey` and near-duplicate (host + title),
 *      merging tags/placements onto the oldest live bookmark and soft-deleting
 *      the extra row (so browser sync removes it too).
 *   2. Classify every bookmark via `classifyBookmarkDeterministic` (site rules
 *      → keyword rules → import folder → 其他; never 未分类).
 *   3. Plan a shallow browser-folder hierarchy via `planHierarchy` (depth ≤2,
 *      site subfolders only when ≥2 bookmarks share the site).
 *   4. Materialise the folder tree and write accepted `bookmark_primary_category`
 *      placements (`source='auto'`) plus controlled topic tags.
 *   5. Bump `bookmarks.updated_at` on every change so `/api/bookmarks/sync-pull`
 *      and `/api/category/tree?format=writeback` stay in lockstep with the
 *      browser managed folder.
 *
 * Idempotent: re-running produces no duplicate rows, folders, tags, or moves.
 * Bookmarks manually placed in the browser (`source='browser_folder'`) are
 * protected unless `force: true` is passed.
 */

interface BookmarkRow {
  id: string;
  url: string;
  url_key: string;
  title: string | null;
  description: string | null;
  note: string | null;
  created_at: string;
}

interface PlacementRow {
  bookmark_id: string;
  tag_id: string;
  source: string | null;
}

const PLACEMENT_BATCH = 90;

function normalizeTitle(title: string | null | undefined): string {
  return (title ?? '')
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\s\-_.·・/\\|,，、+&()（）[\]{}<>!！?？:：;；"'“”‘’]+/g, '')
    .trim();
}

/** Same host + identical substantial title ⇒ near-duplicate page variant. */
function nearDuplicateKey(url: string, title: string | null | undefined): string | null {
  let host: string;
  try {
    host = foldHost(new URL(url).hostname);
  } catch {
    return null;
  }
  const t = normalizeTitle(title);
  if (!host || t.length < 6) return null;
  return `${host}|${t}`;
}

export async function organizeBookmarks(
  env: Env,
  userId: string,
  opts: AutoOrganizeOptions = {},
): Promise<AutoOrganizeReport> {
  const ts = nowIso();
  const scopeSet = opts.ids && opts.ids.length > 0 ? new Set(opts.ids) : null;
  const dedupe = opts.dedupe !== false;

  // 1. Load the live, non-private library (oldest first so the canonical copy
  //    of a duplicate is always the one the user saved earliest).
  const bookmarkRows = await env.DB.prepare(
    `SELECT b.id, b.url, b.url_key, b.title, b.description, b.note, b.created_at
       FROM bookmarks b
      WHERE b.user_id = ? AND b.deleted_at IS NULL AND ${PRIVATE_BOOKMARK_CLAUSE}
      ORDER BY b.created_at ASC, b.id ASC`,
  )
    .bind(userId)
    .all<BookmarkRow>();

  const live = new Map<string, BookmarkRow>();
  for (const row of bookmarkRows.results) live.set(row.id, row);

  const placementRows = await env.DB.prepare(
    `SELECT bookmark_id, tag_id, source FROM bookmark_primary_category`,
  ).all<PlacementRow>();
  const placementByBookmark = new Map<string, PlacementRow>();
  for (const p of placementRows.results) placementByBookmark.set(p.bookmark_id, p);

  // Current placement paths — used to tell a meaningful manual browser folder
  // apart from a catch-all 其他/未分类 bucket that must stay re-organisable.
  const tagNodes = await loadTagNodes(env, userId);
  const currentRootOf = (placement: PlacementRow | undefined): string | null => {
    if (!placement) return null;
    const path = deriveCategoryPathFromNodes(tagNodes, placement.tag_id);
    return path?.[0] ?? null;
  };
  /** True when a placement points nowhere useful (其他 / 未分类 / missing tag). */
  const isCatchAllRoot = (root: string | null): boolean =>
    !root || root === '其他' || root === UNCATEGORIZED_NAME || root === ADULT_TAG_NAME;

  // 2. Deduplicate (exact urlKey + near-duplicate host|title).
  //    Single ordered pass over the library (oldest first): every row is
  //    compared ONLY against previously seen canonical rows, so a bookmark
  //    never collides with itself. When `ids` is given, out-of-scope rows still
  //    populate the index (so a newly imported duplicate merges onto the
  //    earliest existing bookmark), but only in-scope duplicates are removed.
  let duplicatesMerged = 0;
  if (dedupe) {
    const byKey = new Map<string, string>();
    const byNear = new Map<string, string>();
    for (const row of bookmarkRows.results) {
      const key = row.url_key || urlKey(row.url);
      const near = nearDuplicateKey(row.url, row.title);
      const canonicalId = byKey.get(key) ?? (near ? byNear.get(near) : undefined);
      if (canonicalId && canonicalId !== row.id && live.has(canonicalId)) {
        if (scopeSet && !scopeSet.has(row.id)) continue;
        // Merge the duplicate's tags onto the canonical bookmark.
        const [existingTags, dupTags] = await Promise.all([
          attachTags(env, userId, [canonicalId]),
          attachTags(env, userId, [row.id]),
        ]);
        const mergedIds = [
          ...new Set([
            ...(existingTags.get(canonicalId) ?? []).map((t) => t.id),
            ...(dupTags.get(row.id) ?? []).map((t) => t.id),
          ]),
        ];
        await setBookmarkTags(env, canonicalId, mergedIds);

        // Transfer an accepted placement if the canonical one has none yet.
        const dupPlacement = placementByBookmark.get(row.id);
        if (
          !placementByBookmark.has(canonicalId) &&
          dupPlacement &&
          dupPlacement.source !== 'browser_folder'
        ) {
          await env.DB.prepare(
            `INSERT INTO bookmark_primary_category
               (bookmark_id, tag_id, confidence, source, job_id, status, decided_at, updated_at)
             VALUES (?, ?, NULL, 'auto', NULL, 'accepted', ?, ?)`,
          )
            .bind(canonicalId, dupPlacement.tag_id, ts, ts)
            .run();
          placementByBookmark.set(canonicalId, { ...dupPlacement, bookmark_id: canonicalId });
        }

        // Soft-delete the duplicate: sync-pull propagates the removal to the browser.
        await env.DB.prepare(
          `UPDATE bookmarks SET deleted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
        )
          .bind(ts, ts, row.id, userId)
          .run();
        live.delete(row.id);
        duplicatesMerged += 1;
        // Point subsequent variants at the surviving canonical row.
        byKey.set(key, canonicalId);
        if (near) byNear.set(near, canonicalId);
        continue;
      }
      byKey.set(key, row.id);
      if (near) byNear.set(near, row.id);
    }
  }

  const allLive = [...live.values()];
  const inScope = allLive.filter((b) => !scopeSet || scopeSet.has(b.id));

  // 3. Deterministic classification + shallow hierarchy plan.
  //    Full-library runs classify every row. Incremental import runs classify
  //    the imported rows plus any existing rows sharing their site label, so
  //    site folder counts and site consistency stay exact without re-scoring
  //    an unrelated 10k-bookmark library.
  const classified = new Map<string, DeterministicClassification>();
  const adultIds = new Set<string>();
  const planned: Array<{ id: string; domain: string; site: string | null }> = [];
  const classifyRow = (row: BookmarkRow) => {
    classified.set(
      row.id,
      classifyBookmarkDeterministic({
        id: row.id,
        url: row.url,
        title: row.title,
        description: row.description,
        note: row.note,
      }),
    );
  };
  for (const row of inScope) classifyRow(row);
  if (scopeSet) {
    const relevantSites = new Set(
      inScope.map((b) => siteFolderName(b.url)).filter((s): s is string => Boolean(s)),
    );
    for (const row of allLive) {
      if (classified.has(row.id)) continue;
      const site = siteFolderName(row.url);
      if (site && relevantSites.has(site)) classifyRow(row);
    }
  }

  // 3b. Same-host / registrable-domain inheritance. Long-tail sibling hosts
  //     with no title or keyword signal inherit the domain established by
  //     other bookmarks on the same site (e.g. docs.example.com → example.com).
  //     Only catch-all / unplaced bookmarks are eligible, so a meaningful
  //     manual or AI placement is never overwritten.
  const SOURCE_RANK: Record<string, number> = {
    site: 6, keyword: 5, host: 4, folder: 3, tld: 2, inherited: 1, default: 0,
  };
  type DomainHint = { domain: string; confidence: number; source: string };
  const byFoldHost = new Map<string, DomainHint>();
  const byRegDomain = new Map<string, DomainHint>();
  const offer = (key: string | null, table: Map<string, DomainHint>, c: DeterministicClassification) => {
    if (!key || c.source === 'default' || c.domain === '其他') return;
    const prev = table.get(key);
    if (!prev || (SOURCE_RANK[c.source] ?? 0) > (SOURCE_RANK[prev.source] ?? 0)) {
      table.set(key, { domain: c.domain, confidence: c.confidence, source: c.source });
    }
  };
  const hostOf = (url: string): string | null => {
    try { return new URL(url).hostname; } catch { return null; }
  };
  for (const row of allLive) {
    const c = classified.get(row.id);
    const host = hostOf(row.url);
    if (!c || !host) continue;
    offer(foldHost(host), byFoldHost, c);
    offer(registrableDomain(host), byRegDomain, c);
  }
  let inheritedCount = 0;
  for (const row of inScope) {
    const c = classified.get(row.id);
    if (!c || c.source !== 'default') continue;
    if (!isCatchAllRoot(currentRootOf(placementByBookmark.get(row.id)))) continue;
    const host = hostOf(row.url);
    if (!host) continue;
    const reg = registrableDomain(host);
    const hint = byFoldHost.get(foldHost(host)) ?? (reg ? byRegDomain.get(reg) : undefined);
    if (!hint) continue;
    classified.set(row.id, {
      ...c,
      domain: hint.domain,
      confidence: hint.confidence,
      source: 'inherited',
      reason: `同域继承：${hint.domain}`,
    });
    inheritedCount += 1;
  }

  let skippedProtected = 0;
  let keptExisting = 0;
  for (const row of inScope) {
    const placement = placementByBookmark.get(row.id);
    const currentRoot = currentRootOf(placement);
    // Only a *meaningful* manual browser folder is protected. A browser_folder
    // placement sitting in the catch-all 其他 bucket (written back by earlier
    // AI runs / old exports) must stay re-organisable, otherwise the user is
    // stuck with 其他 forever unless they tick "覆盖".
    if (placement?.source === 'browser_folder' && !isCatchAllRoot(currentRoot) && !opts.force) {
      skippedProtected += 1;
      continue;
    }
    if (looksAdult({ url: row.url, title: row.title ?? '', description: row.description })) {
      adultIds.add(row.id);
      continue;
    }
    const c = classified.get(row.id);
    if (!c) continue;
    // Never downgrade a good existing classification to 其他: when the
    // deterministic pass has no signal (source='default') and the bookmark
    // already sits in a real domain (e.g. an earlier AI/manual placement),
    // leave that placement alone so auto-organize cannot increase 其他.
    if (c.source === 'default' && !opts.force && !isCatchAllRoot(currentRoot)) {
      keptExisting += 1;
      continue;
    }
    planned.push({ id: row.id, domain: c.domain, site: c.site });
  }

  const hierarchy = planHierarchy(planned);
  const pathById = new Map<string, string[]>();
  for (const [id, path] of hierarchy.paths) pathById.set(id, path);
  for (const id of adultIds) pathById.set(id, [ADULT_TAG_NAME]);

  // 4. Materialise folders once per unique path (parents first).
  const leafByPath = new Map<string, string>();
  const uniquePaths = new Map<string, string[]>();
  for (const [, path] of pathById) {
    const label = path.join(' > ');
    if (!uniquePaths.has(label)) uniquePaths.set(label, path);
  }
  const sortedPaths = [...uniquePaths.values()].sort((a, b) => a.length - b.length);
  let foldersCreated = 0;
  for (const path of sortedPaths) {
    const label = path.join(' > ');
    const { leafTagId, created } = await ensureCategoryPath(env, userId, path);
    leafByPath.set(label, leafTagId);
    foldersCreated += created;
  }

  // 5. Write accepted placements where needed, and bump updated_at for sync-pull.
  const statements: Array<ReturnType<Env['DB']['prepare']>> = [];
  const bumpIds: string[] = [];
  let placementsWritten = 0;

  for (const [id, path] of pathById) {
    const leaf = leafByPath.get(path.join(' > '));
    if (!leaf) continue;
    const current = placementByBookmark.get(id);
    if (current?.tag_id === leaf && current?.source !== 'browser_folder') continue;
    statements.push(
      env.DB.prepare(
        `INSERT INTO bookmark_primary_category
           (bookmark_id, tag_id, confidence, source, job_id, status, decided_at, updated_at)
         VALUES (?, ?, ?, 'auto', NULL, 'accepted', ?, ?)
         ON CONFLICT (bookmark_id) DO UPDATE SET
           tag_id = excluded.tag_id,
           confidence = excluded.confidence,
           source = excluded.source,
           job_id = NULL,
           status = excluded.status,
           decided_at = excluded.decided_at,
           updated_at = excluded.updated_at`,
      )
        .bind(id, leaf, classified.get(id)?.confidence ?? 0.8, ts, ts),
    );
    bumpIds.push(id);
    placementsWritten += 1;
  }

  for (let i = 0; i < statements.length; i += PLACEMENT_BATCH) {
    await env.DB.batch(statements.slice(i, i + PLACEMENT_BATCH));
  }
  for (let i = 0; i < bumpIds.length; i += PLACEMENT_BATCH) {
    const slice = bumpIds.slice(i, i + PLACEMENT_BATCH);
    const placeholders = slice.map(() => '?').join(',');
    await env.DB.prepare(
      `UPDATE bookmarks SET updated_at = ? WHERE id IN (${placeholders}) AND user_id = ?`,
    )
      .bind(ts, ...slice, userId)
      .run();
  }

  // 6. Controlled topic tags (≤3/bookmark), unioned with existing tags.
  const topicNames = [
    ...new Set(
      inScope
        .filter((b) => !adultIds.has(b.id))
        .flatMap((b) => classified.get(b.id)?.topicTags ?? [])
        .filter((t) => t.length > 0),
    ),
  ];
  // Bookmarks whose site was flattened into the domain folder keep their site
  // as a tag, so no site information is lost.
  const siteTagNames = [
    ...new Set(
      inScope
        .filter((b) => !adultIds.has(b.id) && hierarchy.paths.get(b.id)?.length === 1)
        .map((b) => classified.get(b.id)?.site)
        .filter((s): s is string => Boolean(s))
        .map((s) => `站点:${s}`),
    ),
  ];
  const allTagNames = [...new Set([...topicNames, ...siteTagNames])];
  const tagIdByName = new Map<string, string>();
  if (allTagNames.length > 0) {
    const { ids } = await ensureTags(env, userId, allTagNames);
    if (ids.length > 0) {
      const rows = await queryInChunks<{ id: string; name: string }, { id: string; name: string }>(
        env.DB,
        ids,
        [userId],
        (ph) => `SELECT id, name FROM tags WHERE user_id = ? AND id IN (${ph})`,
        (r) => r,
      );
      for (const r of rows) tagIdByName.set(r.name.toLowerCase(), r.id);
    }
  }

  const existingTagMap = await attachTags(env, userId, inScope.map((b) => b.id));
  let tagsAdded = 0;
  for (const row of inScope) {
    if (adultIds.has(row.id)) continue;
    const c = classified.get(row.id);
    if (!c) continue;
    const wanted = [...c.topicTags];
    if (hierarchy.paths.get(row.id)?.length === 1 && c.site) wanted.push(`站点:${c.site}`);
    if (wanted.length === 0) continue;
    const existing = (existingTagMap.get(row.id) ?? []).map((t) => t.id);
    const existingSet = new Set(existing);
    const additions = wanted
      .map((name) => tagIdByName.get(name.toLowerCase()))
      .filter((id): id is string => Boolean(id) && !existingSet.has(id as string));
    if (additions.length === 0) continue;
    await setBookmarkTags(env, row.id, [...existing, ...additions]);
    tagsAdded += additions.length;
  }

  // 6b. Garbage-collect empty auto-generated category folders. Earlier runs
  //     (and pre-pipeline AI passes) can leave 0-bookmark folders behind —
  //     e.g. a 其他 root whose only child was a 未命名站点 bucket that later
  //     emptied. Every re-run sweeps them so the category view and the browser
  //     writeback stay clean. Conservative rules: only names this pipeline
  //     itself generates (known domains, catch-alls, 未命名站点, 站点:* tags)
  //     are eligible, and only when nothing references them — no placement
  //     row, no bookmark_tags row, no surviving child folder. User-created
  //     tags never match the name whitelist, so they are never touched.
  let foldersRemoved = 0;
  {
    const survivors = new Map(await loadTagNodes(env, userId));
    const placementRefs = await env.DB.prepare(
      `SELECT DISTINCT bpc.tag_id AS tag_id
         FROM bookmark_primary_category bpc
         JOIN bookmarks b ON b.id = bpc.bookmark_id
        WHERE b.user_id = ? AND b.deleted_at IS NULL`,
    )
      .bind(userId)
      .all<{ tag_id: string }>();
    const tagRefs = await env.DB.prepare(
      `SELECT DISTINCT bt.tag_id AS tag_id
         FROM bookmark_tags bt
         JOIN bookmarks b ON b.id = bt.bookmark_id
        WHERE b.user_id = ? AND b.deleted_at IS NULL`,
    )
      .bind(userId)
      .all<{ tag_id: string }>();
    const referenced = new Set<string>([
      ...placementRefs.results.map((r) => r.tag_id),
      ...tagRefs.results.map((r) => r.tag_id),
    ]);
    const isGeneratedName = (name: string): boolean =>
      isKnownDomain(name) ||
      name === UNCATEGORIZED_NAME ||
      name === ADULT_TAG_NAME ||
      name === '未命名站点' ||
      name.startsWith('站点:');
    // Bottom-up: deleting leaves can empty their parent, so repeat until a
    // full pass removes nothing (bounded — real trees are depth ≤ 2).
    for (let round = 0; round < 8; round += 1) {
      const hasChild = new Set<string>();
      for (const n of survivors.values()) if (n.parentId) hasChild.add(n.parentId);
      const doomed: string[] = [];
      for (const [id, node] of survivors) {
        if (hasChild.has(id)) continue;
        if (referenced.has(id)) continue;
        if (!isGeneratedName(node.name)) continue;
        doomed.push(id);
      }
      if (doomed.length === 0) break;
      for (const id of doomed) survivors.delete(id);
      foldersRemoved += doomed.length;
      for (let i = 0; i < doomed.length; i += 90) {
        const slice = doomed.slice(i, i + 90);
        const ph = slice.map(() => '?').join(',');
        await env.DB.prepare(
          `DELETE FROM tags WHERE user_id = ? AND id IN (${ph})`,
        )
          .bind(userId, ...slice)
          .run();
      }
    }
  }

  // 7. Report metrics (coverage, site consistency, sync readiness), derived
  //    from the actual materialised tag tree — never from in-memory guesses.
  const actualPaths = await deriveCategoryPaths(
    env,
    userId,
    allLive.map((b) => b.id),
  );
  const byDomain: Record<string, number> = {};
  let otherCount = 0;
  let uncategorized = 0;
  let syncReady = 0;
  let classifiedCount = 0;
  for (const row of inScope) {
    const path = actualPaths.get(row.id);
    if (path && path[0] !== UNCATEGORIZED_NAME) syncReady += 1;
    else uncategorized += 1;
    const domain = path?.[0] ?? UNCATEGORIZED_NAME;
    byDomain[domain] = (byDomain[domain] ?? 0) + 1;
    if (domain === '其他') otherCount += 1;
    if (domain !== '其他' && domain !== UNCATEGORIZED_NAME) classifiedCount += 1;
  }

  // Site consistency is a host invariant (same host → one canonical domain),
  // not a site-label invariant: generic labels like "Example" legitimately
  // cover many distinct hosts and were flattened precisely to avoid a tag-name
  // collision across domains.
  const hostDomains = new Map<string, Set<string>>();
  for (const bookmark of allLive) {
    let host: string;
    try {
      host = foldHost(new URL(bookmark.url).hostname);
    } catch {
      continue;
    }
    const c = classified.get(bookmark.id);
    const path = actualPaths.get(bookmark.id);
    const domain = path?.[0] ?? canonicalDomain(c?.domain ?? '') ?? c?.domain;
    if (!domain) continue;
    const set = hostDomains.get(host) ?? new Set<string>();
    set.add(domain);
    hostDomains.set(host, set);
  }
  let siteConsistencyViolations = 0;
  for (const domains of hostDomains.values()) if (domains.size > 1) siteConsistencyViolations += 1;

  return {
    scanned: inScope.length,
    classified: classifiedCount,
    uncategorized,
    otherCount,
    duplicatesMerged,
    foldersCreated,
    tagsAdded,
    placementsWritten,
    siteConsistencyViolations,
    syncReady,
    skippedProtected,
    keptExisting,
    inheritedCount,
    foldersRemoved,
    byDomain,
  };
}
