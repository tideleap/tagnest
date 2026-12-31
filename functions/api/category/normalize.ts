import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { json } from '../../_lib/http';
import { normalizeCategoryPlacements } from '../../_lib/category-transfer';

/**
 * Repairs pre-v2 category placements in place.
 *
 *   POST /api/category/normalize
 *
 * Collapses legacy deeper-than-two-level paths onto `[领域, 最深层]`, re-homes
 * same-named nodes under their canonical parent and re-points each placement
 * to the canonical leaf. Idempotent: a second call reports `updated: 0`.
 */
export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const result = await normalizeCategoryPlacements(ctx.env, userId);
  return json(result);
};
