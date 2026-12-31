import { TAG_COLOR_COUNT } from '../../../shared/types';
import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { badRequest, conflict, json, readJson } from '../../_lib/http';
import { newId, nowIso } from '../../_lib/ids';
import { colorForName, mapTag, validateTagParent } from '../../_lib/db';

export const onRequestGet: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);

  // LEFT JOIN keeps zero-use tags in the list; the tags page needs them in
  // order to offer cleanup of unused entries.
  // The count must match what the tag's bookmark list actually shows: a
  // bookmark hidden by a private tag is excluded from that list by
  // PRIVATE_BOOKMARK_CLAUSE, so it must not be counted here either.
  const rows = await ctx.env.DB.prepare(
    `SELECT t.id, t.name, t.color_index, t.parent_id, t.sort_order, t.is_private,
            t.status, t.created_at, COUNT(b.id) AS count
       FROM tags t
       LEFT JOIN bookmark_tags bt ON bt.tag_id = t.id
       LEFT JOIN bookmarks b ON b.id = bt.bookmark_id AND b.deleted_at IS NULL
            AND b.is_private = 0
            AND NOT EXISTS (
              SELECT 1 FROM bookmark_tags bt_pv
                JOIN tags t_pv ON t_pv.id = bt_pv.tag_id
               WHERE bt_pv.bookmark_id = b.id AND t_pv.user_id = b.user_id AND t_pv.is_private = 1
            )
      WHERE t.user_id = ?
      GROUP BY t.id
      ORDER BY t.sort_order, t.name COLLATE NOCASE`,
  )
    .bind(userId)
    .all<Record<string, unknown>>();

  return json(rows.results.map(mapTag));
};

export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const body = await readJson<{ name?: string; colorIndex?: number; parentId?: string | null }>(
    ctx.request,
  );

  const name = String(body.name ?? '').trim().replace(/\s+/g, ' ');
  if (!name) throw badRequest('请输入标签名', { name: '请输入标签名' });
  if (name.length > 60) throw badRequest('标签名过长', { name: '标签名不能超过 60 个字符' });

  const existing = await ctx.env.DB.prepare(
    `SELECT id FROM tags WHERE user_id = ? AND name COLLATE NOCASE = ? LIMIT 1`,
  )
    .bind(userId, name)
    .first<{ id: string }>();
  if (existing) throw conflict('标签已存在', { name: '标签已存在' });

  const colorIndex =
    Number.isInteger(body.colorIndex) && (body.colorIndex as number) >= 0
      ? (body.colorIndex as number) % TAG_COLOR_COUNT
      : colorForName(name);

  const id = newId();
  const ts = nowIso();

  // The parent must exist, belong to this user, and not create a cycle.
  // (A brand-new id can never be part of an existing cycle, so the walk-up
  // check only guards against grafting onto a corrupt subtree.)
  const parentId = await validateTagParent(ctx.env, userId, id, body.parentId ?? null);

  // The pre-check above is the fast path; the unique index on
  // (user_id, name COLLATE NOCASE) from migration 0001 is the backstop.
  // `INSERT OR IGNORE` + `RETURNING id` means the loser of two concurrent
  // creates for the same name gets no row back, and we surface a 409 exactly
  // like the pre-check instead of a raw constraint error.
  const inserted = await ctx.env.DB.prepare(
    `INSERT OR IGNORE INTO tags (id, user_id, name, color_index, parent_id, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)
     RETURNING id`,
  )
    .bind(id, userId, name, colorIndex, parentId, ts)
    .first<{ id: string }>();

  if (!inserted) throw conflict('标签已存在', { name: '标签已存在' });

  return json(
    mapTag({
      id,
      name,
      color_index: colorIndex,
      parent_id: parentId,
      sort_order: 0,
      count: 0,
      created_at: ts,
    }),
    { status: 201 },
  );
};
