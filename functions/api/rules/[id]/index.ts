import type { Env, RequestData } from '../../../_lib/env';
import { requireUserId } from '../../../_lib/auth';
import { badRequest, json, notFound, readJson } from '../../../_lib/http';
import { nowIso } from '../../../_lib/ids';
import {
  loadSingleRule,
  serializeRule,
  validateAction,
  validateCondition,
  type RuleRecord,
} from '../../../_lib/rules';

/**
 * FE-8 — single rule update / delete.
 *
 *   PATCH  /api/rules/:id   update name / enabled / priority / condition / action
 *   DELETE /api/rules/:id   delete rule and its run history
 */
async function loadOwnedRule(env: Env, userId: string, id: string): Promise<RuleRecord> {
  const rule = await loadSingleRule(env, userId, id);
  if (!rule) throw notFound('规则不存在');
  return rule;
}

export const onRequestPatch: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const rule = await loadOwnedRule(ctx.env, userId, String(ctx.params.id));
  const body = await readJson<{
    name?: unknown;
    enabled?: unknown;
    priority?: unknown;
    condition?: unknown;
    action?: unknown;
  }>(ctx.request);

  const name =
    typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : rule.name;
  const condition = body.condition === undefined ? rule.condition : validateCondition(body.condition);
  if (!condition) throw badRequest('触发条件无效', { condition: '条件类型或取值不正确' });
  const action = body.action === undefined ? rule.action : validateAction(body.action);
  if (!action) throw badRequest('执行动作无效', { action: '至少需要一个动作（加标签 / 入集合 / 归档 / 收藏）' });
  const priorityRaw = body.priority === undefined ? rule.priority : Number(body.priority);
  const priority =
    Number.isFinite(priorityRaw) ? Math.min(Math.max(Math.round(priorityRaw), 1), 1000) : rule.priority;
  const enabled = body.enabled === undefined ? rule.enabled : body.enabled !== false;

  const ts = nowIso();
  const { conditionJson, actionJson } = serializeRule({ name, enabled, priority, condition, action });
  await ctx.env.DB.prepare(
    `UPDATE rules SET name = ?, enabled = ?, priority = ?, condition_json = ?, action_json = ?, updated_at = ?
      WHERE id = ? AND user_id = ?`,
  )
    .bind(name, enabled ? 1 : 0, priority, conditionJson, actionJson, ts, rule.id, userId)
    .run();

  const updated: RuleRecord = { ...rule, name, enabled, priority, condition, action, updatedAt: ts };
  return json({ rule: updated });
};

export const onRequestDelete: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const rule = await loadOwnedRule(ctx.env, userId, String(ctx.params.id));
  await ctx.env.DB.prepare(`DELETE FROM rule_runs WHERE rule_id = ? AND user_id = ?`)
    .bind(rule.id, userId)
    .run();
  await ctx.env.DB.prepare(`DELETE FROM rules WHERE id = ? AND user_id = ?`)
    .bind(rule.id, userId)
    .run();
  return json({ deleted: true });
};
