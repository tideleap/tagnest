import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { badRequest, json, readJson } from '../../_lib/http';
import { newId, nowIso } from '../../_lib/ids';
import {
  countRules,
  loadRules,
  MAX_RULES_PER_USER,
  serializeRule,
  validateAction,
  validateCondition,
  type RuleRecord,
} from '../../_lib/rules';

/**
 * FE-8 — rule CRUD. GET lists, POST creates. The condition/action JSON is
 * validated and re-serialized server-side so a malformed payload can never
 * reach the engine.
 */
export const onRequestGet: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const rules = await loadRules(ctx.env, userId);
  return json({ rules });
};

export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const body = await readJson<{
    name?: unknown;
    enabled?: unknown;
    priority?: unknown;
    condition?: unknown;
    action?: unknown;
  }>(ctx.request);

  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  if (!name) throw badRequest('请填写规则名称', { name: '规则名称不能为空' });

  const condition = validateCondition(body.condition);
  if (!condition) throw badRequest('触发条件无效', { condition: '条件类型或取值不正确' });

  const action = validateAction(body.action);
  if (!action) throw badRequest('执行动作无效', { action: '至少需要一个动作（加标签 / 入集合 / 归档 / 收藏）' });

  const total = await countRules(ctx.env, userId);
  if (total >= MAX_RULES_PER_USER) {
    throw badRequest(`规则数量已达上限（${MAX_RULES_PER_USER} 条），请先删除或合并旧规则`);
  }

  const priorityRaw = Number(body.priority);
  const priority = Number.isFinite(priorityRaw)
    ? Math.min(Math.max(Math.round(priorityRaw), 1), 1000)
    : 100;
  const enabled = body.enabled === false ? 0 : 1;
  const ts = nowIso();
  const id = newId();
  const { conditionJson, actionJson } = serializeRule({ name, enabled: enabled === 1, priority, condition, action });

  await ctx.env.DB.prepare(
    `INSERT INTO rules (id, user_id, name, enabled, priority, condition_json, action_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, userId, name, enabled, priority, conditionJson, actionJson, ts, ts)
    .run();

  const record: RuleRecord = {
    id,
    name,
    enabled: enabled === 1,
    priority,
    condition,
    action,
    createdAt: ts,
    updatedAt: ts,
  };
  return json({ rule: record }, { status: 201 });
};
