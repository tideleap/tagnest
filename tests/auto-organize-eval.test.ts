// tests/auto-organize-eval.test.ts
//
// End-to-end acceptance suite for Auto-Organize v3 (docs/AUTO-ORGANIZE-V3.md §4).
// Runs the real pipeline against a real SQLite D1 instance seeded with all 32
// migrations, then checks every quantified acceptance metric across:
//   organizeBookmarks → bookmark_primary_category → sync-pull / writeback feed
//   → extension planCategoryBuild (browser managed folder plan).
//
// The suite deliberately uses real SQL rather than a statement-pattern mock so
// failures reflect production behaviour, not mock drift.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Env } from '../functions/_lib/env';
import { organizeBookmarks } from '../functions/_lib/auto-organize';
import { onRequestGet as writebackFeed } from '../functions/api/category/tree';
import { onRequestGet as syncPull } from '../functions/api/bookmarks/sync-pull';
import { onRequestPost as importCommit } from '../functions/api/import/commit';
import { urlKey } from '../functions/_lib/urlkey';
import { ADULT_TAG_NAME } from '../functions/_lib/ai/adult';
import { ADULT_DOMAIN, CATEGORY_DOMAINS, UNCATEGORIZED_NAME } from '../shared/categoryScheme';
import { TOPIC_TAG_RULES, MIN_SITE_FOLDER_SIZE } from '../shared/classificationRules';
import { planCategoryBuild } from '../extension/bg/category-tree.js';
import { makeSqliteEnv, type SqliteD1 } from './_support/sqliteD1';
import { messyBookmarks } from './_support/autoOrganizeFixture';

const USER = 'u_eval';
const TOPIC_TAG_SET = new Set(TOPIC_TAG_RULES.map((r) => r.tag.toLowerCase()));

let env: Env;
let db: SqliteD1;

function ctx(url: string, body?: unknown) {
  return {
    request: new Request(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    data: { userId: USER },
    params: {},
  } as any;
}

function seedMessageBookmarks() {
  const fixture = messyBookmarks();
  const base = '2026-12-30T08:00:00.000Z';
  fixture.forEach((item, i) => {
    const id = `bm_${String(i + 1).padStart(4, '0')}`;
    const ts = new Date(Date.parse(base) + i * 1000).toISOString();
    db.exec(
      `INSERT INTO bookmarks
         (id, user_id, url, url_key, title, description, is_private, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      id,
      USER,
      item.url,
      urlKey(item.url),
      item.title,
      item.description ?? null,
      ts,
      ts,
    );
  });
  return fixture;
}

async function fetchSyncPull() {
  const items: any[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 20; page += 1) {
    const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const res = await syncPull(ctx(`https://tagnest.test/api/bookmarks/sync-pull${qs}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    items.push(...body.items);
    if (!body.hasMore) break;
    cursor = body.cursor;
  }
  return items;
}

async function fetchWriteback() {
  const items: any[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 20; page += 1) {
    const qs = cursor ? `&cursor=${encodeURIComponent(cursor)}&limit=50` : '&limit=50';
    const res = await writebackFeed(ctx(`https://tagnest.test/api/category/tree?format=writeback${qs}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    items.push(...body.items);
    if (!body.nextCursor) break;
    cursor = body.nextCursor;
  }
  return items;
}

function pathOf(item: any): string[] | null {
  return Array.isArray(item.categoryPath) && item.categoryPath.length > 0
    ? item.categoryPath
    : null;
}

/** Build a managed chrome.bookmarks subtree from the writeback feed paths. */
function managedTreeFromFeed(items: any[], rootId = 'managed') {
  const root: any = { id: rootId, title: 'TagNest', children: [] };
  const folders = new Map<string, any>();
  for (const item of items) {
    const path = pathOf(item);
    if (!path) continue;
    let parent = root;
    for (let d = 0; d < path.length; d += 1) {
      const label = path.slice(0, d + 1).join(' > ');
      let folder = folders.get(label);
      if (!folder) {
        folder = { id: `f_${folders.size}`, title: path[d], parentId: parent.id, children: [] };
        parent.children.push(folder);
        folders.set(label, folder);
      }
      parent = folder;
    }
    parent.children.push({
      id: `b_${item.bookmarkId}`,
      title: item.title,
      url: item.url,
      parentId: parent.id,
    });
  }
  return root;
}

beforeEach(() => {
  const created = makeSqliteEnv();
  env = created.env;
  db = created.db;
  db.exec(
    `INSERT INTO users (id, email, display_name, password_hash, created_at, updated_at)
     VALUES (?, 'eval@tagnest.test', 'Eval', 'x', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')`,
    USER,
  );
});

afterEach(() => {
  db.close();
});

describe('Auto-Organize v3 — end-to-end acceptance (≥100 messy bookmarks)', () => {
  it('meets all eight quantified acceptance metrics from docs/AUTO-ORGANIZE-V3.md', async () => {
    const fixture = seedMessageBookmarks();
    expect(fixture.length).toBeGreaterThanOrEqual(100);
    expect(fixture.filter((f) => f.duplicate).length).toBeGreaterThanOrEqual(10);

    // First pass: full deterministic clean-up.
    const report = await organizeBookmarks(env, USER);
    expect(report.duplicatesMerged).toBe(fixture.filter((f) => f.duplicate).length);

    // Collect live bookmarks from the real DB.
    const liveResults = await db
      .prepare(
        `SELECT id, url, url_key, title FROM bookmarks
          WHERE user_id = ? AND deleted_at IS NULL AND is_private = 0`,
      )
      .bind(USER)
      .all<{ id: string; url: string; url_key: string; title: string }>();
    const live = liveResults.results;
    const liveIds = new Set(live.map((b) => b.id));

    const pull = (await fetchSyncPull()).filter((i) => i.deletedAt === null && liveIds.has(i.id));
    const writeback = await fetchWriteback();
    const wbById = new Map(writeback.map((i) => [i.bookmarkId, i]));

    // --- Metric 1: 覆盖率 ≥ 98%，未分类 = 0 ----------------------------
    const categorized = pull.filter((i) => pathOf(i) && pathOf(i)![0] !== UNCATEGORIZED_NAME);
    const coverage = categorized.length / pull.length;
    expect(coverage).toBeGreaterThanOrEqual(0.98);
    expect(report.uncategorized).toBe(0);
    expect(pull.filter((i) => pathOf(i)?.[0] === UNCATEGORIZED_NAME)).toHaveLength(0);

    // --- Metric 2: 其他占比 ≤ 10%（排除成人隔离桶） ---------------------
    const nonAdult = categorized.filter((i) => pathOf(i)![0] !== ADULT_TAG_NAME);
    const otherCount = nonAdult.filter((i) => pathOf(i)![0] === '其他').length;
    expect(otherCount / nonAdult.length).toBeLessThanOrEqual(0.1);

    // --- Metric 3: 站点一致性 100%（同 site → 同 domain） --------------
    const placementRows = (
      await db
        .prepare(
          `SELECT bpc.bookmark_id, t.name AS leaf, p.name AS parent
             FROM bookmark_primary_category bpc
             JOIN tags t ON t.id = bpc.tag_id
             LEFT JOIN tags p ON p.id = t.parent_id`,
        )
        .all<{ bookmark_id: string; leaf: string | null; parent: string | null }>()
    ).results;
    const domainById = new Map<string, string>();
    for (const r of placementRows) domainById.set(r.bookmark_id, r.parent ?? r.leaf ?? '');
    const siteDomains = new Map<string, Set<string>>();
    for (const b of live) {
      let host: string;
      try {
        host = new URL(b.url).hostname.toLowerCase().replace(/^(www\.|m\.|mobile\.|amp\.)+/, '');
      } catch {
        continue;
      }
      const d = domainById.get(b.id);
      if (!d) continue;
      const set = siteDomains.get(host) ?? new Set<string>();
      set.add(d);
      siteDomains.set(host, set);
    }
    const violations = [...siteDomains.values()].filter((s) => s.size > 1);
    expect(violations).toHaveLength(0);
    expect(report.siteConsistencyViolations).toBe(0);

    // --- Metric 4: 重复率 0%（同 urlKey / 近重复） --------------------
    const keys = live.map((b) => b.url_key);
    expect(new Set(keys).size).toBe(keys.length);
    const nearKeys = live
      .map((b) => {
        const host = new URL(b.url).hostname.toLowerCase().replace(/^(www\.|m\.|mobile\.|amp\.)+/, '');
        const title = b.title.toLowerCase().replace(/[\s\-_.·・/\\|,，、+&()（）[\]{}<>!！?？:：;；"'“”‘’]+/g, '');
        return title.length >= 6 ? `${host}|${title}` : null;
      })
      .filter((k): k is string => Boolean(k));
    expect(new Set(nearKeys).size).toBe(nearKeys.length);

    // --- Metric 5: 层级深度 ≤ 2 / 单书签站点文件夹 0 -----------------
    for (const i of pull) {
      const path = pathOf(i);
      if (!path) continue;
      expect(path.length).toBeLessThanOrEqual(2);
      expect(path[0]).not.toBe(UNCATEGORIZED_NAME);
      expect([...CATEGORY_DOMAINS.map((d) => d.name), ADULT_DOMAIN]).toContain(path[0]);
    }
    const folderCounts = new Map<string, number>();
    for (const i of pull) {
      const path = pathOf(i);
      if (path && path.length === 2) {
        const label = path.join(' > ');
        folderCounts.set(label, (folderCounts.get(label) ?? 0) + 1);
      }
    }
    for (const count of folderCounts.values()) {
      expect(count).toBeGreaterThanOrEqual(MIN_SITE_FOLDER_SIZE);
    }

    // --- Metric 6: 主题标签覆盖率 ≥ 70% -------------------------------
    const topicLinkRows = (
      await db
        .prepare(
          `SELECT DISTINCT bt.bookmark_id, lower(t.name) AS name
             FROM bookmark_tags bt JOIN tags t ON t.id = bt.tag_id`,
        )
        .all<{ bookmark_id: string; name: string }>()
    ).results;
    const topicTagsByBookmark = new Map<string, string[]>();
    for (const r of topicLinkRows) {
      if (!TOPIC_TAG_SET.has(r.name)) continue;
      const list = topicTagsByBookmark.get(r.bookmark_id) ?? [];
      list.push(r.name);
      topicTagsByBookmark.set(r.bookmark_id, list);
    }
    const withTopic = nonAdult.filter((i) => (topicTagsByBookmark.get(i.id) ?? []).length > 0).length;
    expect(withTopic / nonAdult.length).toBeGreaterThanOrEqual(0.7);

    // --- Metric 7: 同步一致性 100%（writeback 与 sync-pull 同路径） ----
    expect(writeback.length).toBe(categorized.length);
    expect(writeback.length).toBe(pull.length);
    for (const item of pull) {
      const wb = wbById.get(item.id);
      expect(wb, `writeback missing ${item.id}`).toBeTruthy();
      expect(pathOf(wb)).toEqual(pathOf(item));
    }
    // Soft-deleted duplicates are emitted by sync-pull so the browser removes them.
    const deletedPull = (await fetchSyncPull()).filter((i) => i.deletedAt !== null);
    expect(deletedPull.length).toBe(fixture.filter((f) => f.duplicate).length);
    for (const d of deletedPull) expect(pathOf(d)).toBeNull();

    // --- Metric 8: 幂等性 100%（二次整理 / 二次浏览器计划零变更） ------
    const second = await organizeBookmarks(env, USER);
    expect(second.duplicatesMerged).toBe(0);
    expect(second.foldersCreated).toBe(0);
    expect(second.placementsWritten).toBe(0);
    expect(second.tagsAdded).toBe(0);

    const plan1 = planCategoryBuild({
      feedItems: writeback,
      managedTree: { id: 'managed', title: 'TagNest', children: [] },
      manifest: null,
    });
    expect(plan1.stats.foldersToCreate).toBeGreaterThan(0);
    expect(plan1.stats.bookmarksToCreate).toBe(writeback.length);

    const tree = managedTreeFromFeed(writeback);
    const plan2 = planCategoryBuild({
      feedItems: writeback,
      managedTree: tree,
      manifest: plan1.nextManifest,
    });
    expect(plan2.stats.foldersToCreate).toBe(0);
    expect(plan2.stats.bookmarksToCreate).toBe(0);
    expect(plan2.stats.bookmarksToMove).toBe(0);
    expect(plan2.stats.titlesToUpdate).toBe(0);
    expect(plan2.stats.nodesToRemove).toBe(0);
    expect(plan2.stats.unchanged).toBe(writeback.length);
  });

  it('import/commit auto-organizes messy rows on arrival and protects manual browser folders', async () => {
    const fixture = messyBookmarks().slice(0, 30);
    const token = 'tok_eval_import';
    const expires = new Date(Date.now() + 3600_000).toISOString();
    db.exec(
      `INSERT INTO import_staging (token, user_id, source, payload, created_at, expires_at)
       VALUES (?, ?, 'browser', ?, '2026-12-30T00:00:00Z', ?)`,
      token,
      USER,
      JSON.stringify(
        fixture.map((f) => ({
          url: f.url,
          title: f.title,
          tagNames: [],
          folderPath: f.folderPath,
        })),
      ),
      expires,
    );

    const res = await importCommit(ctx('https://tagnest.test/api/import/commit', { token }));
    expect(res.status).toBe(200);
    const text = await res.text();
    const resultLine = text.trim().split('\n').map((l) => JSON.parse(l)).find((o: any) => o.type === 'result');
    expect(resultLine).toBeTruthy();
    expect(resultLine.autoOrganize).toBeTruthy();
    expect(resultLine.autoOrganize.uncategorized).toBe(0);
    expect(resultLine.autoOrganize.duplicatesMerged).toBeGreaterThanOrEqual(0);

    // A protected browser_folder placement survives a normal auto-organize run.
    const first = await db
      .prepare(`SELECT id FROM bookmarks WHERE user_id = ? LIMIT 1`)
      .bind(USER)
      .first<{ id: string }>();
    expect(first).toBeTruthy();
    const current = await db
      .prepare(
        `SELECT t.name AS domain FROM bookmark_primary_category bpc
           JOIN tags t ON t.id = bpc.tag_id
          WHERE bpc.bookmark_id = ?`,
      )
      .bind(first!.id)
      .first<{ domain: string }>();
    expect(current).toBeTruthy();
    const tag = await db
      .prepare(`SELECT id FROM tags WHERE user_id = ? AND name <> ? LIMIT 1`)
      .bind(USER, current!.domain)
      .first<{ id: string }>();
    expect(tag).toBeTruthy();
    db.exec(
      `INSERT INTO bookmark_primary_category
         (bookmark_id, tag_id, source, status, decided_at, updated_at)
       VALUES (?, ?, 'browser_folder', 'accepted', '2026-12-30T09:00:00Z', '2026-12-30T09:00:00Z')
       ON CONFLICT (bookmark_id) DO UPDATE SET
         tag_id = excluded.tag_id, source = excluded.source, status = excluded.status`,
      first!.id,
      tag!.id,
    );
    const protectedReport = await organizeBookmarks(env, USER);
    expect(protectedReport.skippedProtected).toBe(1);
    const placement = await db
      .prepare(`SELECT source, tag_id FROM bookmark_primary_category WHERE bookmark_id = ?`)
      .bind(first!.id)
      .first<{ source: string; tag_id: string }>();
    expect(placement?.source).toBe('browser_folder');
    expect(placement?.tag_id).toBe(tag!.id);

    // force:true overrides it and heals the classification.
    const forced = await organizeBookmarks(env, USER, { force: true });
    expect(forced.skippedProtected).toBe(0);
    const healed = await db
      .prepare(`SELECT source, tag_id FROM bookmark_primary_category WHERE bookmark_id = ?`)
      .bind(first!.id)
      .first<{ source: string; tag_id: string }>();
    expect(healed?.source).toBe('auto');
    expect(healed?.tag_id).not.toBe(tag!.id);
  });

  it('heals browser_folder placements parked in 其他 without force, while protecting real manual folders', async () => {
    // Two bookmarks: bm1 has a deterministic site rule (GitHub), bm2 is plain unknown.
    db.exec(
      `INSERT INTO bookmarks (id, user_id, url, url_key, title, is_private, created_at, updated_at)
       VALUES ('bm1', ?, 'https://github.com/facebook/react', ?, 'facebook/react', 0, '2026-12-30T08:00:00Z', '2026-12-30T08:00:00Z')`,
      USER,
      urlKey('https://github.com/facebook/react'),
    );
    db.exec(
      `INSERT INTO bookmarks (id, user_id, url, url_key, title, is_private, created_at, updated_at)
       VALUES ('bm2', ?, 'https://a4x9.example/page', ?, 'x9q', 0, '2026-12-30T08:00:01Z', '2026-12-30T08:00:01Z')`,
      USER,
      urlKey('https://a4x9.example/page'),
    );
    // Old AI/writeback leftovers: bm1 frozen in 其他, bm2 frozen in a real manual folder.
    db.exec(
      `INSERT INTO tags (id, user_id, name, parent_id, created_at) VALUES ('t_other', ?, '其他', NULL, '2026-12-30T08:00:00Z')`,
      USER,
    );
    db.exec(
      `INSERT INTO tags (id, user_id, name, parent_id, created_at) VALUES ('t_manual', ?, '我的收藏', NULL, '2026-12-30T08:00:00Z')`,
      USER,
    );
    db.exec(
      `INSERT INTO bookmark_primary_category (bookmark_id, tag_id, source, status, decided_at, updated_at)
       VALUES ('bm1', 't_other', 'browser_folder', 'accepted', '2026-12-30T09:00:00Z', '2026-12-30T09:00:00Z')`,
    );
    db.exec(
      `INSERT INTO bookmark_primary_category (bookmark_id, tag_id, source, status, decided_at, updated_at)
       VALUES ('bm2', 't_manual', 'browser_folder', 'accepted', '2026-12-30T09:00:00Z', '2026-12-30T09:00:00Z')`,
    );

    const report = await organizeBookmarks(env, USER);

    // bm1 was healed out of 其他 even though it was browser_folder-sourced.
    const bm1 = await db
      .prepare(
        `SELECT p.name AS root, bpc.source AS source
           FROM bookmark_primary_category bpc
           JOIN tags t ON t.id = bpc.tag_id
           LEFT JOIN tags p ON p.id = t.parent_id
          WHERE bpc.bookmark_id = 'bm1'`,
      )
      .first<{ root: string | null; source: string }>();
    expect(bm1?.source).toBe('auto');
    expect(bm1?.root ?? '').not.toBe('其他');

    // bm2 stayed protected in its manual folder.
    expect(report.skippedProtected).toBe(1);
    const bm2 = await db
      .prepare(`SELECT tag_id, source FROM bookmark_primary_category WHERE bookmark_id = 'bm2'`)
      .first<{ tag_id: string; source: string }>();
    expect(bm2?.tag_id).toBe('t_manual');
    expect(bm2?.source).toBe('browser_folder');

    // Auto never downgrades a good existing category to 其他: give bm2 a real
    // domain placement, then re-run where rules have no signal for it.
    const techRoot = await db
      .prepare(`SELECT id FROM tags WHERE user_id = ? AND name = '开发技术' AND parent_id IS NULL LIMIT 1`)
      .bind(USER)
      .first<{ id: string }>();
    if (techRoot) {
      db.exec(`UPDATE bookmark_primary_category SET tag_id = ?, source = 'ai' WHERE bookmark_id = 'bm2'`, techRoot.id);
    } else {
      db.exec(
        `INSERT INTO tags (id, user_id, name, parent_id, created_at) VALUES ('t_tech', ?, '开发技术', NULL, '2026-12-30T08:00:00Z')`,
        USER,
      );
      db.exec(`UPDATE bookmark_primary_category SET tag_id = 't_tech', source = 'ai' WHERE bookmark_id = 'bm2'`);
    }
    const techTargetId = techRoot?.id ?? 't_tech';
    const second = await organizeBookmarks(env, USER);
    expect(second.keptExisting).toBeGreaterThanOrEqual(1);
    const kept = await db
      .prepare(`SELECT tag_id FROM bookmark_primary_category WHERE bookmark_id = 'bm2'`)
      .first<{ tag_id: string }>();
    expect(kept?.tag_id).toBe(techTargetId);
  });

  it('normalizeBrowserCategoryPath rejects junk browser folders before they can poison the tree', async () => {
    const { normalizeBrowserCategoryPath } = await import('../shared/classificationRules');
    expect(normalizeBrowserCategoryPath(['Bookmarks bar', '临时', '未命名'])).toBeNull();
    expect(normalizeBrowserCategoryPath(['未分类'])).toBeNull();
    // 其他 / 其他书签 are catch-all buckets, never protected categories.
    expect(normalizeBrowserCategoryPath(['其他'])).toBeNull();
    expect(normalizeBrowserCategoryPath(['其他书签'])).toBeNull();
    expect(normalizeBrowserCategoryPath(['收藏夹栏', '✨ AI 整理 2026-12-30', '开发技术', 'React'])).toEqual([
      '开发技术',
      'React',
    ]);
    expect(normalizeBrowserCategoryPath(['前端', '开发技术'])).toEqual(['开发技术']);
  });

  it('rescues unclassified sibling hosts by inheriting the registrable domain', async () => {
    const rows = [
      ['inh_base', 'https://mytool.example/', 'Python 教程'],
      ['inh_docs', 'https://a.mytool.example/', 'mytool'],
      ['inh_blog', 'https://b.mytool.example/', 'mytool'],
    ] as const;
    for (const [id, url, title] of rows) {
      db.exec(
        `INSERT INTO bookmarks (id, user_id, url, url_key, title, is_private, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, '2026-12-30T08:00:00Z', '2026-12-30T08:00:00Z')`,
        id, USER, url, urlKey(url), title,
      );
    }
    const report = await organizeBookmarks(env, USER);
    expect(report.inheritedCount).toBeGreaterThanOrEqual(2);
    const roots = await db
      .prepare(
        `SELECT bpc.bookmark_id, COALESCE(p.name, t.name) AS root
           FROM bookmark_primary_category bpc
           JOIN tags t ON t.id = bpc.tag_id
           LEFT JOIN tags p ON p.id = t.parent_id
          WHERE bpc.bookmark_id IN ('inh_base', 'inh_docs', 'inh_blog')`,
      )
      .all<{ bookmark_id: string; root: string }>();
    const byId = new Map(roots.results.map((r) => [r.bookmark_id, r.root]));
    expect(byId.get('inh_base')).toBe('开发技术');
    expect(byId.get('inh_docs')).toBe('开发技术');
    expect(byId.get('inh_blog')).toBe('开发技术');
  });
});
