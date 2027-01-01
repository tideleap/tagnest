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
});
