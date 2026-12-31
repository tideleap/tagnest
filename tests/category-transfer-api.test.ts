// tests/category-transfer-api.test.ts
//
// Endpoint contract for the scheme v2 category transfer surface:
//   GET  /api/category/export?format=json|html
//   POST /api/category/import   { content, filename? }
//   POST /api/category/normalize

import { describe, expect, it } from 'vitest';
import type { Env } from '../functions/_lib/env';
import { onRequestGet as exportHandler } from '../functions/api/category/export';
import { onRequestPost as importHandler } from '../functions/api/category/import';
import { onRequestPost as normalizeHandler } from '../functions/api/category/normalize';
import { createAiDb, type AiDbState, type BookmarkRow, type TagRow } from './helpers/aiDb';

const USER = 'u1';

function makeEnv(seed?: Partial<AiDbState>): { env: Env; state: AiDbState } {
  const { db, state } = createAiDb(seed);
  return { env: { DB: db as never, LOG_LEVEL: 'error' } as unknown as Env, state };
}

function bookmark(id: string, url: string): BookmarkRow {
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

function getCtx(env: Env, query = '') {
  return {
    request: new Request(`https://tagnest.test/api/category/export${query}`),
    env,
    data: { userId: USER },
    params: {},
  } as any;
}

function postCtx(env: Env, path: string, body: Record<string, unknown>) {
  return {
    request: new Request(`https://tagnest.test${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    env,
    data: { userId: USER },
    params: {},
  } as any;
}

describe('GET /api/category/export', () => {
  it('returns the structured JSON document as an attachment', async () => {
    const { env } = makeEnv({
      tags: [tag('dev', '开发技术'), tag('gh', 'GitHub', 'dev')],
      bookmarks: [bookmark('b1', 'https://github.com/foo'), bookmark('b2', 'https://example.com/x')],
      bookmark_primary_category: [
        {
          bookmark_id: 'b1',
          tag_id: 'gh',
          confidence: 0.9,
          source: 'ai',
          job_id: 'j1',
          status: 'accepted',
          decided_at: '2026-02-01T00:00:00Z',
          updated_at: '2026-02-01T00:00:00Z',
        },
      ],
    });

    const res = await exportHandler(getCtx(env, '?format=json'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('application/json');
    expect(res.headers.get('Content-Disposition')).toMatch(
      /^attachment; filename="tagnest-categories-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(res.headers.get('Cache-Control')).toBe('no-store');

    const doc = (await res.json()) as any;
    expect(doc).toMatchObject({
      application: 'TagNest',
      format: 'tagnest-category-tree',
      version: 2,
      stats: { total: 2, categorized: 1, uncategorized: 1, folders: 2 },
    });
    const b1 = doc.bookmarks.find((b: any) => b.id === 'b1');
    expect(b1.categoryPath).toEqual(['开发技术', 'GitHub']);
    const b2 = doc.bookmarks.find((b: any) => b.id === 'b2');
    expect(b2.categoryPath).toBeNull();
  });

  it('defaults to JSON and returns Netscape HTML for format=html', async () => {
    const { env } = makeEnv({
      tags: [tag('dev', '开发技术'), tag('gh', 'GitHub', 'dev')],
      bookmarks: [bookmark('b1', 'https://github.com/foo')],
      bookmark_primary_category: [
        {
          bookmark_id: 'b1',
          tag_id: 'gh',
          confidence: null,
          source: 'manual',
          job_id: null,
          status: 'accepted',
          decided_at: '2026-02-01T00:00:00Z',
          updated_at: '2026-02-01T00:00:00Z',
        },
      ],
    });

    const def = await exportHandler(getCtx(env));
    expect(def.headers.get('Content-Type')).toContain('application/json');
    expect(((await def.json()) as any).format).toBe('tagnest-category-tree');

    const htmlRes = await exportHandler(getCtx(env, '?format=html'));
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('Content-Type')).toContain('text/html');
    expect(htmlRes.headers.get('Content-Disposition')).toContain('.html"');
    const html = await htmlRes.text();
    expect(html).toContain('<!DOCTYPE NETSCAPE-Bookmark-file-1>');
    expect(html).toContain('>GitHub</H3>');
    expect(html).toContain('HREF="https://github.com/foo"');
  });

  it('rejects an unknown format with 400', async () => {
    const { env } = makeEnv({});
    await expect(exportHandler(getCtx(env, '?format=xml'))).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe('POST /api/category/import', () => {
  it('applies a JSON export to the caller library and returns the summary', async () => {
    const { env, state } = makeEnv({
      bookmarks: [bookmark('b1', 'https://github.com/foo')],
    });
    const content = JSON.stringify({
      application: 'TagNest',
      format: 'tagnest-category-tree',
      version: 2,
      bookmarks: [
        { id: 'other', url: 'https://github.com/foo', title: 'x', categoryPath: ['开发技术', 'GitHub'] },
      ],
    });
    const res = await importHandler(
      postCtx(env, '/api/category/import', { content, filename: 'tagnest-categories.json' }),
    );
    expect(res.status).toBe(200);
    const summary = (await res.json()) as any;
    expect(summary).toMatchObject({
      source: 'tagnest-json',
      matched: 1,
      imported: 1,
      unchanged: 0,
      unmatched: 0,
    });
    expect(state.bookmark_primary_category[0]).toMatchObject({
      bookmark_id: 'b1',
      source: 'import',
    });
    expect(state.tags.map((t) => t.name).sort()).toEqual(['GitHub', '开发技术'].sort());
  });

  it('rejects empty content, malformed JSON and invalid file bodies', async () => {
    const { env } = makeEnv({});
    await expect(
      importHandler(postCtx(env, '/api/category/import', { content: '   ' })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      importHandler(postCtx(env, '/api/category/import', { content: '{oops', filename: 'a.json' })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      importHandler(
        postCtx(env, '/api/category/import', {
          content: JSON.stringify({ bookmarks: [] }),
          filename: 'a.json',
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
    // Non-string content is rejected as empty.
    await expect(
      importHandler(postCtx(env, '/api/category/import', { content: 42 })),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('POST /api/category/normalize', () => {
  it('repairs legacy placements and reports counts', async () => {
    const { env, state } = makeEnv({
      tags: [
        tag('legacyDev', '开发'),
        tag('fe', '前端开发', 'legacyDev'),
        tag('react', 'React', 'fe'),
        tag('dev', '开发技术'),
      ],
      bookmarks: [bookmark('b1', 'https://react.dev/learn')],
      bookmark_primary_category: [
        {
          bookmark_id: 'b1',
          tag_id: 'react',
          confidence: 0.9,
          source: 'ai',
          job_id: 'j1',
          status: 'accepted',
          decided_at: '2026-02-01T00:00:00Z',
          updated_at: '2026-02-01T00:00:00Z',
        },
      ],
    });
    const res = await normalizeHandler(postCtx(env, '/api/category/normalize', {}));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ scanned: 1, updated: 1, reparented: 1 });
    expect(state.tags.find((t) => t.id === 'react')?.parent_id).toBe('dev');
  });
});
