import type { Env } from './env';
import type { FeedCadence, FeedRefreshResult } from '../../shared/types';
import { refreshFeed } from './feed';

const CADENCE_WINDOW_MS: Record<Exclude<FeedCadence, 'off'>, number> = {
  hourly: 60 * 60 * 1000,
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
};

/** A feed is "due" when it has never been fetched or its last fetch is older
 *  than the window implied by its cadence. */
export function isFeedDue(cadence: string, lastFetchedAt: string | null, nowMs: number = Date.now()): boolean {
  if (cadence === 'off') return false;
  const windowMs = CADENCE_WINDOW_MS[cadence as Exclude<FeedCadence, 'off'>];
  if (windowMs === undefined) return false;
  if (!lastFetchedAt) return true;
  const ms = Date.parse(lastFetchedAt);
  if (Number.isNaN(ms)) return true;
  return nowMs - ms >= windowMs;
}

export interface DueFeedRefresh {
  results: FeedRefreshResult[];
  refreshed: number;
  added: number;
}

/**
 * Refreshes every feed whose cadence window has elapsed. Shared by the manual
 * "refresh all" endpoint and the FE-1 scheduler tick so both drive the exact
 * same rules. One feed failing never aborts the rest.
 */
export async function refreshDueFeeds(env: Env, userId: string, nowMs: number = Date.now()): Promise<DueFeedRefresh> {
  const rows = await env.DB.prepare(
    `SELECT id, user_id, url, tag_names, cadence, last_fetched_at
       FROM feeds WHERE user_id = ? AND cadence <> 'off'`,
  )
    .bind(userId)
    .all<{
      id: string;
      user_id: string;
      url: string;
      tag_names: string;
      cadence: string;
      last_fetched_at: string | null;
    }>();

  const results: FeedRefreshResult[] = [];
  for (const row of rows.results) {
    if (!isFeedDue(row.cadence, row.last_fetched_at, nowMs)) continue;

    let tagNames: string[] = [];
    try {
      const v = JSON.parse(row.tag_names);
      if (Array.isArray(v)) tagNames = v.filter((x) => typeof x === 'string');
    } catch {
      tagNames = [];
    }

    try {
      const outcome = await refreshFeed(env, userId, { id: row.id, url: row.url, tagNames });
      results.push({ feedId: row.id, ...outcome });
    } catch {
      // refreshFeed already recorded the failure status on the feed row.
      results.push({ feedId: row.id, added: 0, skipped: 0, failed: 0 });
    }
  }

  const added = results.reduce((n, r) => n + r.added, 0);
  return { results, refreshed: results.length, added };
}
