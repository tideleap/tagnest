// tests/category-transfer.test.ts
//
// Scheme v2 transfer layer: exporting the category tree (JSON document + HTML),
// importing JSON / HTML / CSV back onto the user's own bookmarks, and the
// in-place normalisation of legacy (>2 level) placements.

import { describe, expect, it } from 'vitest';
import type { Env } from '../functions/_lib/env';
import {
  MAX_CATEGORY_IMPORT_CHARS,
  exportCategoryDocument,
  importCategoryContent,
  loadCategoryExportRows,
  normalizeCategoryPlacements,
} from '../functions/_lib/category-transfer';
import { deriveCategoryPath } from '../functions/_lib/ai/store';
import {
  buildCategoryExportDocument,
  serializeCategoryExportDocument,
  toNetscapeBookmarksHtml,
} from '../shared/categoryExport';
import { MAX_CATEGORY_DEPTH } from '../shared/categoryScheme';
import {
  createAiDb,
  type AiDbState,
  type BookmarkRow,
  type PrimaryCategoryRow,
  type TagRow,
} from './helpers/aiDb';

const USER = 'u1';

function makeEnv(seed?: Partial<AiDbState>): { env: Env; state: AiDbState } {
  const { db, state } = createAiDb(seed);
  return { env: { DB: db as never, LOG_LEVEL: 'error' } as unknown as Env, state };
}

function bookmark(id: string, url: string, over: Partial<BookmarkRow> = {}): BookmarkRow {
  return {
    id,
    user_id: USER,
    url,
    title: `Bookmark ${id}`,
    description: null,
    deleted_at: null,
    ai_summary: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...over,
  };
}

function tag(id: string, name: string, parentId: string | null = null): TagRow {
  return {
    id,
    user_id: USER,
    name,
    color_index: 0,
    parent_id: parentId,
    sort_order: 0,
    created_at: '2026-01-01T00:00:00Z',
  };
}

function placement(
  bookmarkId: string,
  tagId: string,
  over: Partial<PrimaryCategoryRow> = {},
): PrimaryCategoryRow {
  return {
    bookmark_id: bookmarkId,
    tag_id: tagId,
    confidence: 0.9,
    source: 'ai',
    job_id: 'j1',
    status: 'accepted',
    decided_at: '2026-02-01T00:00:00Z',
    updated_at: '2026-02-01T00:00:00Z',
    ...over,
  };
}

/** Seed with a canonical path, a legacy 3-level path, and an uncategorized row. */
function exportSeed(): Partial<AiDbState> {
  return {
    tags: [
      tag('dev', '开发技术'),
      tag('gh', 'GitHub', 'dev'),
      tag('legacyDev', '开发'),
      tag('fe', '前端开发', 'legacyDev'),
      tag('react', 'React', 'fe'),
    ],
    bookmarks: [
      bookmark('b1', 'https://github.com/foo/bar'),
      bookmark('b2', 'https://example.com/uncat'),
      bookmark('b3', 'https://react.dev/learn'),
      bookmark('b4', 'https://github.com/deleted', { deleted_at: '2026-03-01T00:00:00Z' }),
    ],
    bookmark_primary_category: [
      placement('b1', 'gh'),
      placement('b3', 'react'),
      placement('b4', 'gh'),
    ],
  };
}

/** Same bookmarks as {@link exportSeed}, without any categories yet. */
function libraryOnlySeed(): Partial<AiDbState> {
  return {
    bookmarks: exportSeed().bookmarks,
  };
}

describe('loadCategoryExportRows / exportCategoryDocument', () => {
  it('exports every live bookmark with its derived path and collapses legacy depth', async () => {
    const { env } = makeEnv(exportSeed());
    const rows = await loadCategoryExportRows(env, USER);
    expect(rows.map((r) => r.bookmarkId).sort()).toEqual(['b1', 'b2', 'b3']);

    const doc = await exportCategoryDocument(env, USER, 1_700_000_000);
    expect(doc.application).toBe('TagNest');
    expect(doc.format).toBe('tagnest-category-tree');
    expect(doc.version).toBe(2);
    expect(doc.exportedAt).toBe(new Date(1_700_000_000 * 1000).toISOString());
    expect(doc.scheme).toMatchObject({ maxDepth: MAX_CATEGORY_DEPTH, uncategorized: '未分类' });
    expect(doc.scheme.domains).toHaveLength(13);
    expect(doc.scheme.domains).toContain('开发技术');

    expect(doc.stats).toEqual({ total: 3, categorized: 2, uncategorized: 1, folders: 3 });

    const byId = new Map(doc.bookmarks.map((b) => [b.id, b]));
    expect(byId.get('b1')).toMatchObject({
      url: 'https://github.com/foo/bar',
      categoryPath: ['开发技术', 'GitHub'],
    });
    // Legacy 3-level path collapses to [canonical domain, deepest leaf] and
    // keeps the stored path for audit / lossless re-import.
    expect(byId.get('b3')).toMatchObject({
      categoryPath: ['开发技术', 'React'],
      originalPath: ['开发', '前端开发', 'React'],
    });
    expect(byId.get('b2')?.categoryPath).toBeNull();
    expect(byId.get('b2')?.originalPath).toBeUndefined();
    expect(byId.get('b1')?.createdAt).toBe(Math.floor(Date.parse('2026-01-01T00:00:00.000Z') / 1000));

    const dev = doc.folders.find((f) => f.name === '开发技术');
    expect(dev?.count).toBe(2);
    expect(dev?.path).toEqual(['开发技术']);
    expect(dev?.children.map((c) => c.name)).toEqual(['GitHub', 'React']);
    expect(dev?.children.map((c) => c.count)).toEqual([1, 1]);
  });

  it('returns an empty document for an empty library', async () => {
    const { env } = makeEnv({});
    const doc = await exportCategoryDocument(env, USER, 1_700_000_000);
    expect(doc.stats).toEqual({ total: 0, categorized: 0, uncategorized: 0, folders: 0 });
    expect(doc.folders).toEqual([]);
    expect(doc.bookmarks).toEqual([]);
  });
});

describe('importCategoryContent — structured JSON export round-trip', () => {
  it('restores placements with source=import, bumps updated_at and is idempotent', async () => {
    const sourceEnv = makeEnv(exportSeed());
    const doc = await exportCategoryDocument(sourceEnv.env, USER, 1_700_000_000);
    const json = serializeCategoryExportDocument(doc);

    const { env, state } = makeEnv(libraryOnlySeed());
    const result = await importCategoryContent(
      env,
      USER,
      json,
      'tagnest-categories-2026-12-31.json',
      1_800_000_000,
    );
    expect(result).toMatchObject({
      source: 'tagnest-json',
      total: 3,
      invalid: 0,
      duplicates: 0,
      matched: 2,
      imported: 2,
      unchanged: 0,
      uncategorized: 1,
      unmatched: 0,
      foldersCreated: 3,
      reparented: 0,
    });
    expect(result.unmatchedSamples).toEqual([]);

    // Folders materialised on the canonical two-level scheme.
    const dev = state.tags.find((t) => t.name === '开发技术');
    const gh = state.tags.find((t) => t.name === 'GitHub');
    const react = state.tags.find((t) => t.name === 'React');
    expect(dev?.parent_id).toBeNull();
    expect(gh?.parent_id).toBe(dev?.id);
    expect(react?.parent_id).toBe(dev?.id);

    // Placements written as import-sourced, without confidence / job attribution.
    const p1 = state.bookmark_primary_category.find((p) => p.bookmark_id === 'b1');
    expect(p1).toMatchObject({
      tag_id: gh?.id,
      source: 'import',
      confidence: null,
      job_id: null,
      status: 'accepted',
    });
    expect(await deriveCategoryPath(env, USER, 'b1')).toEqual(['开发技术', 'GitHub']);
    expect(await deriveCategoryPath(env, USER, 'b3')).toEqual(['开发技术', 'React']);
    // Uncategorized entries never write a placement.
    expect(state.bookmark_primary_category.some((p) => p.bookmark_id === 'b2')).toBe(false);
    // Both written bookmarks enter the sync-pull stream.
    const ts = new Date(1_800_000_000 * 1000).toISOString();
    expect(state.bookmarks.find((b) => b.id === 'b1')?.updated_at).toBe(ts);
    expect(state.bookmarks.find((b) => b.id === 'b3')?.updated_at).toBe(ts);

    // Re-importing the same file changes nothing.
    const again = await importCategoryContent(
      env,
      USER,
      json,
      'tagnest-categories-2026-12-31.json',
      1_800_000_100,
    );
    expect(again).toMatchObject({
      matched: 2,
      imported: 0,
      unchanged: 2,
      foldersCreated: 0,
      reparented: 0,
    });
    expect(state.bookmark_primary_category).toHaveLength(2);
  });
});

describe('importCategoryContent — Netscape HTML round-trip', () => {
  it('recovers categories from the exported bookmarks.html', async () => {
    const sourceEnv = makeEnv(exportSeed());
    const rows = await loadCategoryExportRows(sourceEnv.env, USER);
    const html = toNetscapeBookmarksHtml(rows, {
      generatedAt: 1_700_000_000,
      normalizeTitles: false,
    });

    const { env, state } = makeEnv(libraryOnlySeed());
    const result = await importCategoryContent(
      env,
      USER,
      html,
      'tagnest-categories-2026-12-31.html',
      1_800_000_000,
    );
    expect(result).toMatchObject({
      source: 'html',
      total: 3,
      matched: 2,
      imported: 2,
      unchanged: 0,
      uncategorized: 1,
      unmatched: 0,
    });
    expect(await deriveCategoryPath(env, USER, 'b1')).toEqual(['开发技术', 'GitHub']);
    expect(await deriveCategoryPath(env, USER, 'b3')).toEqual(['开发技术', 'React']);
    expect(state.bookmark_primary_category).toHaveLength(2);
  });
});

describe('importCategoryContent — CSV and generic JSON', () => {
  it('accepts a CSV with a category column, collapses folded paths and reports unmatched URLs', async () => {
    const { env, state } = makeEnv({
      bookmarks: [
        bookmark('b1', 'https://github.com/foo/bar'),
        bookmark('b2', 'https://react.dev/learn'),
      ],
    });
    const csv = [
      'url,title,category',
      'https://react.dev/learn,React 文档,开发技术 > 前端开发 > React',
      'https://github.com/foo/bar,GitHub 仓库,开发/代码托管/GitHub',
      'https://missing.example/x,Missing,开发技术 > GitHub',
    ].join('\n');

    const result = await importCategoryContent(env, USER, csv, 'categories.csv', 1_800_000_000);
    expect(result).toMatchObject({
      source: 'csv',
      total: 3,
      matched: 2,
      imported: 2,
      unchanged: 0,
      uncategorized: 0,
      unmatched: 1,
    });
    expect(result.unmatchedSamples).toEqual(['https://missing.example/x']);
    expect(await deriveCategoryPath(env, USER, 'b1')).toEqual(['开发技术', 'GitHub']);
    expect(await deriveCategoryPath(env, USER, 'b2')).toEqual(['开发技术', 'React']);
    // The unmatched URL is skipped, never invented as a bookmark.
    expect(state.bookmarks).toHaveLength(2);
  });

  it('accepts a generic JSON array with folder / categoryPath, dedupes URLs and counts invalid rows', async () => {
    const { env } = makeEnv({
      bookmarks: [bookmark('b1', 'https://github.com/foo/bar')],
    });
    const json = JSON.stringify([
      {
        url: 'https://github.com/foo/bar',
        folder: '书签栏 > ✨ AI 整理 2026/1/1 00:00:00 > 开发 > React',
      },
      // Same URL again — the later entry wins.
      { url: 'https://github.com/foo/bar', categoryPath: '开发技术 > 前端开发 > GitHub' },
      { title: '没有网址的行' },
    ]);
    const result = await importCategoryContent(env, USER, json, 'anything.json', 1_800_000_000);
    expect(result).toMatchObject({
      source: 'json',
      total: 2,
      invalid: 1,
      duplicates: 1,
      matched: 1,
      imported: 1,
      unmatched: 0,
    });
    expect(await deriveCategoryPath(env, USER, 'b1')).toEqual(['开发技术', 'GitHub']);
  });
});

describe('importCategoryContent — safety and re-homing', () => {
  it('leaves existing placements untouched for uncategorized / unmatched entries', async () => {
    const { env, state } = makeEnv({
      tags: [tag('dev', '开发技术'), tag('gh', 'GitHub', 'dev')],
      bookmarks: [bookmark('b1', 'https://github.com/foo/bar')],
      bookmark_primary_category: [
        placement('b1', 'gh', { source: 'manual', confidence: null, job_id: null }),
      ],
    });
    const content = JSON.stringify([
      { url: 'https://github.com/foo/bar', categoryPath: null },
      { url: 'https://unknown.example/y', categoryPath: ['开发技术', 'GitHub'] },
    ]);
    const result = await importCategoryContent(env, USER, content, 'partial.json', 1_800_000_000);
    expect(result).toMatchObject({
      matched: 0,
      imported: 0,
      unchanged: 0,
      uncategorized: 1,
      unmatched: 1,
    });
    expect(result.unmatchedSamples).toEqual(['https://unknown.example/y']);
    expect(state.bookmark_primary_category).toHaveLength(1);
    // The manual placement is never overwritten by an entry without a category.
    expect(state.bookmark_primary_category[0]).toMatchObject({ tag_id: 'gh', source: 'manual' });
  });

  it('re-homes an existing same-named node under its canonical parent on import', async () => {
    const { env, state } = makeEnv({
      tags: [tag('dev', '开发技术'), tag('gh', 'GitHub')],
      bookmarks: [bookmark('b1', 'https://github.com/foo/bar')],
    });
    const content = JSON.stringify([
      { url: 'https://github.com/foo/bar', categoryPath: ['开发技术', 'GitHub'] },
    ]);
    const result = await importCategoryContent(env, USER, content, 'c.json', 1_800_000_000);
    expect(result).toMatchObject({
      imported: 1,
      foldersCreated: 0,
      reparented: 1,
    });
    expect(state.tags.find((t) => t.id === 'gh')?.parent_id).toBe('dev');
    expect(state.tags.find((t) => t.name === 'GitHub')?.id).toBe('gh');
    expect(state.bookmark_primary_category[0]).toMatchObject({
      bookmark_id: 'b1',
      tag_id: 'gh',
      source: 'import',
    });
  });

  it('rejects invalid JSON, empty files, files without bookmarks and oversized payloads', async () => {
    const { env } = makeEnv({});
    await expect(importCategoryContent(env, USER, '{bad', 'x.json')).rejects.toThrow(
      'JSON 文件解析失败',
    );
    await expect(importCategoryContent(env, USER, '{"bookmarks":[]}', 'x.json')).rejects.toThrow(
      '文件中没有可导入的书签',
    );
    const huge = '{"bookmarks":[{"url":"https://a.example/","title":"' + 'x'.repeat(MAX_CATEGORY_IMPORT_CHARS) + '"}]}';
    await expect(importCategoryContent(env, USER, huge, 'huge.json')).rejects.toThrow('过大');
  });
});

describe('normalizeCategoryPlacements — legacy path repair in place', () => {
  it('collapses legacy 3-level placements, re-homes the leaf and is idempotent', async () => {
    const seed: Partial<AiDbState> = {
      tags: [
        tag('legacyDev', '开发'),
        tag('fe', '前端开发', 'legacyDev'),
        tag('react', 'React', 'fe'),
        tag('dev', '开发技术'),
        tag('eff', '效率办公'),
        tag('figma', 'Figma', 'eff'),
        tag('uncat', '未分类'),
        tag('zh', '知乎', 'uncat'),
      ],
      bookmarks: [
        bookmark('b1', 'https://react.dev/learn'),
        bookmark('b2', 'https://figma.com/file'),
        bookmark('b3', 'https://zhihu.com/question/1'),
      ],
      bookmark_primary_category: [
        placement('b1', 'react'),
        placement('b2', 'figma'),
        placement('b3', 'zh'),
      ],
    };
    const { env, state } = makeEnv(seed);

    const first = await normalizeCategoryPlacements(env, USER);
    expect(first).toMatchObject({
      scanned: 3,
      updated: 1,
      unchanged: 2,
      foldersCreated: 0,
      reparented: 1,
    });
    // React was sitting under 前端开发; it is moved under 开发技术.
    expect(state.tags.find((t) => t.id === 'react')?.parent_id).toBe('dev');
    expect(await deriveCategoryPath(env, USER, 'b1')).toEqual(['开发技术', 'React']);
    // Already-canonical and 未分类 placements are left alone.
    expect(await deriveCategoryPath(env, USER, 'b2')).toEqual(['效率办公', 'Figma']);
    expect(await deriveCategoryPath(env, USER, 'b3')).toEqual(['未分类', '知乎']);
    // The touched bookmark enters the sync-pull stream.
    expect(state.bookmarks.find((b) => b.id === 'b1')?.updated_at).not.toBe(
      '2026-01-01T00:00:00.000Z',
    );

    const second = await normalizeCategoryPlacements(env, USER);
    expect(second).toMatchObject({ scanned: 3, updated: 0, unchanged: 3, foldersCreated: 0, reparented: 0 });
  });

  it('re-points a legacy placement onto a newly created canonical leaf', async () => {
    const longLeaf = 'React 官方文档与生态总览与教程合集大全集锦收藏夹2026年版'; // > 24 chars
    const { env, state } = makeEnv({
      tags: [
        tag('dev', '开发技术'),
        tag('fe', '前端开发', 'dev'),
        tag('long', longLeaf, 'fe'),
      ],
      bookmarks: [bookmark('b1', 'https://react.dev/learn')],
      bookmark_primary_category: [placement('b1', 'long')],
    });
    const result = await normalizeCategoryPlacements(env, USER);
    expect(result).toMatchObject({ scanned: 1, updated: 1, foldersCreated: 1 });
    const placementRow = state.bookmark_primary_category[0];
    expect(placementRow.tag_id).not.toBe('long');
    const leaf = state.tags.find((t) => t.id === placementRow.tag_id);
    expect(leaf?.parent_id).toBe('dev');
    expect(leaf?.name).toHaveLength(24);
    expect(await deriveCategoryPath(env, USER, 'b1')).toEqual(['开发技术', leaf?.name]);
  });
});

describe('legacy export HTML remains structurally valid', () => {
  it('builds a structured document with the scheme metadata', async () => {
    const { env } = makeEnv(exportSeed());
    const rows = await loadCategoryExportRows(env, USER);
    const doc = buildCategoryExportDocument(rows, { generatedAt: 1_700_000_000 });
    expect(doc.scheme.maxDepth).toBe(2);
    expect(doc.version).toBe(2);
  });
});
