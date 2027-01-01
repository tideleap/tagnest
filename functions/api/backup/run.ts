import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { json, ApiException } from '../../_lib/http';
import { runBackupsForUser } from '../../_lib/backup-run';

/**
 * POST /api/backup/run — push the JSON export to every enabled target (or one
 * explicitly named `targetId`). The push itself lives in `_lib/backup-run.ts`
 * so the FE-1 scheduler drives exactly the same code path.
 */
export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const body = (await ctx.request.json().catch(() => ({}))) as { targetId?: string };

  if (body.targetId) {
    const owned = await ctx.env.DB.prepare(
      `SELECT id FROM backup_targets WHERE id = ? AND user_id = ?`,
    )
      .bind(body.targetId, userId)
      .first();
    if (!owned) throw new ApiException(404, 'target_not_found', '备份目标不存在');
  }

  const results = await runBackupsForUser(ctx.env, userId, body.targetId);
  const allOk = results.every((r) => r.status === 'ok');
  return json({ results }, { status: allOk ? 200 : 207 });
};
