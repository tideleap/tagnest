import type { Env, RequestData } from '../../../_lib/env';
import { requireUserId } from '../../../_lib/auth';
import { badRequest, json, notFound, readJson } from '../../../_lib/http';
import { dryRunRule, loadSingleRule, runRuleOnLibrary, undoRuleRun, type RuleRecord } from '../../../_lib/rules';

/**
 * FE-8 — rule operations over the existing library.
 *
 *   POST /api/rules/:id/dry-run  preview which recent live bookmarks match (no writes)
 *   POST /api/rules/:id/apply    sweep the live library, record undoable runs
 *   POST /api/rules/:id/undo     revert the latest run, or a specific `{ runId }`
 *
 * Rules with a `source` condition never match here: the entry channel is only
 * known at creation time, and a library sweep must stay source-agnostic.
 */
async function loadOwnedRule(env: Env, userId: string, id: string): Promise<RuleRecord> {
  const rule = await loadSingleRule(env, userId, id);
  if (!rule) throw notFound('规则不存在');
  return rule;
}

export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const rule = await loadOwnedRule(ctx.env, userId, String(ctx.params.id));
  const action = ctx.params.action;

  if (action === 'dry-run') {
    const body = await readJson<{ limit?: unknown }>(ctx.request).catch(() => ({}) as { limit?: unknown });
    const raw = Number(body.limit);
    const limit = Number.isFinite(raw) ? Math.min(Math.max(Math.round(raw), 1), 50) : 20;
    return json(await dryRunRule(ctx.env, userId, rule, limit));
  }

  if (action === 'apply') {
    const body = await readJson<{ limit?: unknown }>(ctx.request).catch(() => ({}) as { limit?: unknown });
    const raw = Number(body.limit);
    const result = await runRuleOnLibrary(ctx.env, userId, rule, Number.isFinite(raw) ? raw : undefined);
    return json(result);
  }

  if (action === 'undo') {
    const body = await readJson<{ runId?: unknown }>(ctx.request).catch(() => ({}) as { runId?: unknown });
    const runId = typeof body.runId === 'string' && body.runId ? body.runId : undefined;
    return json(await undoRuleRun(ctx.env, userId, rule.id, runId));
  }

  throw badRequest('不支持的操作');
};
