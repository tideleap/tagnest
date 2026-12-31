import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { keys } from '@/hooks/queries/keys';

/**
 * Live deployment identity from the public `/api/health` probe.
 *
 * `build` is the hand-bumped marker committed on top of each deploy; `commit`
 * / `branch` come from the Cloudflare Pages runtime env and may be null when
 * the deployment did not carry git metadata. The About panel falls back to the
 * commit baked into the bundle (`__APP_COMMIT__`) in that case.
 */
export interface AppHealth {
  status: 'ok' | 'degraded';
  checks: Record<string, string>;
  timestamp: string;
  /** Semantic app version reported by the live deployment (absent on older builds). */
  version?: string;
  build: string;
  commit: string | null;
  branch: string | null;
}

export function useAppHealth() {
  return useQuery({
    queryKey: keys.appHealth,
    queryFn: () => api.get<AppHealth>('/health'),
    // Short freshness window: the About panel compares this against the build
    // baked into the loaded bundle, so a stale cache would hide a mismatch.
    staleTime: 60_000,
    retry: false,
  });
}
