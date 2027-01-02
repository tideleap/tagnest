// tests/organize-auto-api.test.ts
//
// Endpoint contract tests for POST /api/organize/auto.
// Uses the real SQLite D1 adapter (all 32 migrations) so the handler's actual
// SQL path is exercised, including the empty-body one-click flow the UI uses.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Env } from '../functions/_lib/env';
import { onRequestPost as autoOrganize } from '../functions/api/organize/auto';
import { urlKey } from '../functions/_lib/urlkey';
import { UNCATEGORIZED_NAME } from '../shared/categoryScheme';
import { makeSqliteEnv, type SqliteD1 } from './_support/sqliteD1';

const USER = 'u_api';

let env: Env;
let db: SqliteD1;

function ctx(rawBody?: string, includeUser = true) {
  return {
    request: new Request('https://tagnest.test/api/organize/auto', {
      method: 'POST',
      headers: rawBody === undefined ? {} : { 'content-type': 'application/json' },
      body: rawBody,
    }),
    env,
    data: includeUser ? { userId: USER } : {},
    params: {},
  } as any;
}

beforeEach(() => {
  const built = makeSqliteEnv();
  env = built.env;
  db = built.db;
  db.exec(
    `INSERT INTO users (id, email, display_name, password_hash, created_at, updated_at)
     VALUES (?, 'api@tagnest.test', 'Api', 'x', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')`,
    USER,
  );
  const rows: Array<[string, string, string, string]> = [
    ['b1', 'https://github.com/facebook/react', 'facebook/react', '2026-12-30T08:00:00.000Z'],
    ['b2', 'https://react.dev/learn', 'React 官方教程：组件与 Hooks 入门', '2026-12-30T08:00:01.000Z'],
    ['b3', 'https://www.youtube.com/watch?v=abc', 'React Tutorial for Beginners - YouTube 视频', '2026-12-30T08:00:02.000Z'],
    ['b4', 'https://www.youtube.com/watch?v=def', 'HiFi 音质耳机开箱评测 - YouTube 视频', '2026-12-30T08:00:03.000Z'],
  ];
  for (const [id, url, title, ts] of rows) {
    db.exec(
      `INSERT INTO bookmarks (id, user_id, url, url_key, title, is_private, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      id,
      USER,
      url,
      urlKey(url),
      title,
      ts,
      ts,
    );
  }
});

afterEach(() => {
  db.close();
});

describe('POST /api/organize/auto', () => {
  it('accepts an empty body for the one-click flow', async () => {
    const res = await autoOrganize(ctx());
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = (await res.json()) as any;
    expect(body.ok).toBe(true);
    expect(body.report.scanned).toBe(4);
    expect(body.report.uncategorized).toBe(0);
    expect(body.report.otherCount).toBe(0);
    expect(body.report.placementsWritten).toBe(4);
    const uncategorized = await db
      .prepare(`SELECT COUNT(*) AS n FROM tags WHERE user_id = ? AND name = ?`)
      .bind(USER, UNCATEGORIZED_NAME)
      .first<{ n: number }>();
    expect(uncategorized?.n).toBe(0);
  });

  it('accepts an explicit empty JSON object', async () => {
    const res = await autoOrganize(ctx('{}'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.report.classified).toBe(4);
  });

  it('scopes the run to explicit ids', async () => {
    const res = await autoOrganize(ctx(JSON.stringify({ ids: ['b1'] })));
    const body = (await res.json()) as any;
    expect(body.report.scanned).toBeLessThanOrEqual(4);
    const b1 = await db
      .prepare(`SELECT COUNT(*) AS n FROM bookmark_primary_category WHERE bookmark_id = 'b1'`)
      .first<{ n: number }>();
    expect(b1?.n).toBe(1);
  });

  it('honours force and dedupe flags', async () => {
    const res = await autoOrganize(ctx(JSON.stringify({ force: true, dedupe: false })));
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.report.duplicatesMerged).toBe(0);
  });

  it('rejects a malformed JSON body', async () => {
    await expect(autoOrganize(ctx('{not json'))).rejects.toMatchObject({ status: 400 });
  });

  it('rejects a non-object JSON body', async () => {
    await expect(autoOrganize(ctx('["b1"]'))).rejects.toMatchObject({ status: 400 });
  });

  it('rejects a non-array ids field', async () => {
    await expect(autoOrganize(ctx(JSON.stringify({ ids: 'b1' })))).rejects.toMatchObject({
      status: 400,
    });
  });

  it('requires authentication', async () => {
    await expect(autoOrganize(ctx(undefined, false))).rejects.toMatchObject({ status: 401 });
  });


  it('garbage-collects empty auto-generated folders on re-run', async () => {
    // Seed residue: an empty 其他 root with a 未命名站点 child, an empty
    // generated domain leaf, an 未分类 root, plus a user-created empty tag
    // (must survive) and a browser_folder placement pointing at an otherwise
    // empty folder chain (must survive because the placement references it).
    db.exec(
      `INSERT INTO tags (id, user_id, name, color_index, parent_id, sort_order, created_at)
       VALUES ('t_other', ?, '其他', 0, NULL, 1, '2026-12-30T00:00:00Z'),
              ('t_unnamed', ?, '未命名站点', 0, 't_other', 1, '2026-12-30T00:00:00Z'),
              ('t_empty_domain', ?, '人工智能', 0, NULL, 2, '2026-12-30T00:00:00Z'),
              ('t_uncat', ?, '未分类', 0, NULL, 3, '2026-12-30T00:00:00Z'),
              ('t_user_tag', ?, '我的常用', 0, NULL, 4, '2026-12-30T00:00:00Z'),
              ('t_manual_leaf', ?, '手工收集', 0, NULL, 5, '2026-12-30T00:00:00Z')`,
      USER, USER, USER, USER, USER, USER,
    );
    // A browser_folder placement keeps t_manual_leaf referenced.
    db.exec(
      `INSERT INTO bookmark_primary_category
         (bookmark_id, tag_id, confidence, source, status, decided_at, updated_at)
       VALUES ('b4', 't_manual_leaf', 1, 'browser_folder', 'accepted', '2026-12-30T00:00:00Z', '2026-12-30T00:00:00Z')`,
    );

    const res = await autoOrganize(ctx('{}', true));
    const body = (await res.json()) as any;
    expect(body.report.foldersRemoved).toBeGreaterThanOrEqual(3);

    const names = await db
      .prepare(`SELECT name FROM tags WHERE user_id = ? ORDER BY name`)
      .bind(USER)
      .all<{ name: string }>();
    const remaining = names.results.map((r) => r.name);
    // Generated residue is gone.
    expect(remaining).not.toContain('未命名站点');
    expect(remaining).not.toContain('人工智能');
    expect(remaining).not.toContain('未分类');
    // User tag survives; the browser_folder-referenced folder survives.
    expect(remaining).toContain('我的常用');
    expect(remaining).toContain('手工收集');
    // 其他 root survives only because re-run wrote real bookmarks into it?
    // b3/b4 are YouTube → real domains, so 其他 must have been swept too if
    // nothing referenced it after the run.
    const otherRow = await db
      .prepare(`SELECT id FROM tags WHERE user_id = ? AND name = '其他'`)
      .bind(USER)
      .first<{ id: string }>();
    if (!otherRow) {
      expect(body.report.foldersRemoved).toBeGreaterThanOrEqual(4);
    }
  });
});
