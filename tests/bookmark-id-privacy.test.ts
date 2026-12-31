/**
 * Privacy boundary of the public single-bookmark route (PATCH/DELETE
 * /api/bookmarks/:id).
 *
 * A vaulted row (is_private = 1) or a row hidden by a private tag must look
 * like a 404 to the generic CRUD path: a field write would corrupt the vault
 * ciphertext, and attaching tags would pull the row back into the tag graph.
 * The isPrivate toggle is the only escape hatch and it keeps its own checks.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { Env } from '../functions/_lib/env';
import { onRequestPatch as patchBookmark, onRequestDelete as deleteBookmark } from '../functions/api/bookmarks/[id]';
import { MockDb, makeEnv } from './_support/dbMock';

const USER = 'u-bm';
const OTHER = 'u-other';

function seedBookmark(db: MockDb, id: string, over: Record<string, unknown> = {}) {
  db.bookmarks.push({
    id,
    user_id: USER,
    url: `https://example.com/${id}`,
    url_key: `example.com/${id}`,
    title: `Bookmark ${id}`,
    favicon_url: null,
    description: null,
    note: null,
    cover_url: null,
    snapshot_key: null,
    snapshot_keys: null,
    is_favorite: 0,
    is_archived: 0,
    is_private: 0,
    encrypted_blob: null,
    deleted_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...over,
  });
}

function ctx(env: Env, method: string, id: string, body?: unknown, userId = USER) {
  const init: RequestInit = { method };
  if (body !== undefined) init.body = JSON.stringify(body);
  return {
    request: new Request(`https://tagnest.test/api/bookmarks/${id}`, init),
    env,
    data: { userId },
    params: { id },
  } as any;
}

let env: Env;
let db: MockDb;

beforeEach(() => {
  env = makeEnv();
  db = env.DB as MockDb;
});

describe('PATCH /api/bookmarks/:id — privacy boundary', () => {
  it('404s a vaulted bookmark instead of writing plaintext onto it', async () => {
    seedBookmark(db, 'p1', { is_private: 1, title: 'Secret', encrypted_blob: 'cipher' });

    await expect(patchBookmark(ctx(env, 'PATCH', 'p1', { title: 'Leaked' }))).rejects.toMatchObject({
      status: 404,
    });
    const row = db.bookmarks.find((b) => b.id === 'p1')!;
    expect(row.title).toBe('Secret');
    expect(row.updated_at).toBe('2026-01-01T00:00:00Z');
  });

  it('404s a bookmark hidden by a private tag and keeps its tag links', async () => {
    seedBookmark(db, 'h1', { title: 'Hidden' });
    db.tags.push({ id: 't_priv', user_id: USER, name: 'secret', is_private: 1 });
    db.bookmark_tags.push({ bookmark_id: 'h1', tag_id: 't_priv' });

    await expect(patchBookmark(ctx(env, 'PATCH', 'h1', { title: 'Exposed' }))).rejects.toMatchObject({
      status: 404,
    });
    const row = db.bookmarks.find((b) => b.id === 'h1')!;
    expect(row.title).toBe('Hidden');
    expect(db.bookmark_tags.filter((bt) => bt.bookmark_id === 'h1').map((bt) => bt.tag_id)).toEqual(['t_priv']);
  });

  it('still 404s a bookmark owned by someone else', async () => {
    seedBookmark(db, 'b1');
    await expect(
      patchBookmark(ctx(env, 'PATCH', 'b1', { title: 'Mine now' }, OTHER)),
    ).rejects.toMatchObject({ status: 404 });
    expect(db.bookmarks.find((b) => b.id === 'b1')!.title).toBe('Bookmark b1');
  });
});

describe('DELETE /api/bookmarks/:id — privacy boundary', () => {
  it('404s a vaulted bookmark and leaves it untouched', async () => {
    seedBookmark(db, 'p1', { is_private: 1 });

    await expect(deleteBookmark(ctx(env, 'DELETE', 'p1'))).rejects.toMatchObject({ status: 404 });
    const row = db.bookmarks.find((b) => b.id === 'p1')!;
    expect(row.deleted_at).toBeNull();
  });

  it('404s a bookmark hidden by a private tag and leaves it untouched', async () => {
    seedBookmark(db, 'h1');
    db.tags.push({ id: 't_priv', user_id: USER, name: 'secret', is_private: 1 });
    db.bookmark_tags.push({ bookmark_id: 'h1', tag_id: 't_priv' });

    await expect(deleteBookmark(ctx(env, 'DELETE', 'h1'))).rejects.toMatchObject({ status: 404 });
    expect(db.bookmarks.find((b) => b.id === 'h1')!.deleted_at).toBeNull();
  });
});
