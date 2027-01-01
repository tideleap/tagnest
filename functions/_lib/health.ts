import type { Env } from './env';
import { APP_VERSION, BUILD_VERSION as SHARED_BUILD_VERSION } from '../../shared/build';

/**
 * Build/version marker surfaced by `/api/health` so the live deployment can be
 * identified directly — i.e. to confirm a given fix actually reached production
 * instead of inferring it from CI status. Bumped on each deploy that must be
 * distinguishable. Because it is committed ON TOP of the change under test, a
 * live marker proves that change (and everything before it) is live.
 *
 * The value itself lives in `shared/build.ts` so the frontend bundle can bake
 * the same marker (`__APP_BUILD__`) and the About panel can tell whether the
 * page you are looking at matches the deployment that is actually live.
 */
export const BUILD_VERSION = SHARED_BUILD_VERSION;

export interface HealthReport {
  status: 'ok' | 'degraded';
  /** Per-component readiness: 'ok' | 'missing' | 'error: <detail>'. */
  checks: Record<string, string>;
  timestamp: string;
  /** Semantic app version (see shared/build.ts APP_VERSION). */
  version: string;
  /** Build marker identifying the deployed code (see BUILD_VERSION). */
  build: string;
  /** Git commit of the live deployment (Cloudflare Pages runtime var), if known. */
  commit: string | null;
  /** Branch of the live deployment, if known. */
  branch: string | null;
  /**
   * Whether the FE-1 scheduler endpoint is armed (`SCHEDULER_SECRET` set).
   * Informational only — it does not degrade the readiness status, so an
   * instance that runs everything by hand stays `ok`.
   */
  scheduler: 'configured' | 'unconfigured';
}

/**
 * Readiness probe used by the public `/api/health` endpoint and unit-tested
 * without touching real bindings. A component that is merely absent (KV not
 * bound, JWT secret not set) reports `missing` rather than throwing, so the
 * endpoint stays informative instead of 500-ing.
 */
export async function probeHealth(env: Env): Promise<HealthReport> {
  const checks: Record<string, string> = {};

  if (env.DB) {
    try {
      await env.DB.prepare('SELECT 1').first();
      checks.database = 'ok';
    } catch (e) {
      checks.database = e instanceof Error ? `error: ${e.message}` : 'error';
    }
  } else {
    checks.database = 'missing';
  }

  checks.shareCache = env.SHARE_CACHE ? 'ok' : 'missing';
  checks.auth = env.JWT_SECRET ? 'ok' : 'missing';

  const degraded = Object.values(checks).some((v) => v !== 'ok');
  const commit = env.CF_PAGES_COMMIT_SHA?.trim() || null;
  const branch = env.CF_PAGES_BRANCH?.trim() || null;
  return {
    status: degraded ? 'degraded' : 'ok',
    checks,
    timestamp: new Date().toISOString(),
    version: APP_VERSION,
    build: BUILD_VERSION,
    commit,
    branch,
    scheduler: env.SCHEDULER_SECRET ? 'configured' : 'unconfigured',
  };
}
