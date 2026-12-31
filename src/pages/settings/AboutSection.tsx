import { ExternalLink, RefreshCw } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { useAppHealth } from '@/hooks/queries';
import { Card } from './Card';

const REPO_URL = 'https://github.com/tideleap/tagnest';
const COMMIT_RE = /^[0-9a-f]{7,40}$/i;

function shortCommit(sha: string): string {
  return sha.slice(0, 7);
}

/**
 * How the bundle this page was loaded from relates to the live deployment.
 *  - same      build marker (and commit, when both sides know it) match
 *  - different the loaded bundle is not what the server is running — usually a
 *              stale cached asset, occasionally a deploy that is still rolling
 *  - loading / unknown — health has not answered yet / cannot be reached
 */
type SyncState = 'loading' | 'unknown' | 'same' | 'different';

export function AboutSection() {
  const health = useAppHealth();
  const live = health.data;

  // Identity baked into THIS bundle — what the browser is actually running.
  const localVersion = typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '0.0.0';
  const localBuild = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__.trim() : '';
  const bakedCommit = typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__.trim() : '';

  // Identity reported by the live deployment (`/api/health`).
  const liveVersion = (live?.version ?? '').trim();
  const liveBuild = live?.build ?? (health.isError ? '暂时无法获取' : '检查中…');
  // Prefer the server-reported commit (what the Functions runtime is actually
  // running); fall back to the SHA baked into this bundle at build.
  const commit = (live?.commit ?? '').trim() || bakedCommit;
  const commitHref = COMMIT_RE.test(commit) ? `${REPO_URL}/commit/${commit}` : null;
  const branch = live?.branch ?? null;

  const sync: SyncState = health.isError
    ? 'unknown'
    : !live
      ? 'loading'
      : !localBuild
        ? 'unknown'
        : live.build === localBuild && (!live.commit || !bakedCommit || live.commit === bakedCommit)
          ? 'same'
          : 'different';

  return (
    <Card title="关于 TagNest">
      <div className="flex flex-col gap-3 text-sm leading-relaxed text-ink-soft">
        <p>
          TagNest 是一个键盘优先的书签管理器，跑在 Cloudflare 上。数据属于你，随时可以完整导出。
        </p>
        <dl className="flex flex-col gap-2 border-t border-line pt-3 text-xs">
          <div className="flex items-start justify-between gap-4">
            <dt className="shrink-0">应用版本</dt>
            <dd className="text-right font-mono tabular-nums text-ink">v{localVersion}</dd>
          </div>

          <div className="flex items-start justify-between gap-4">
            <dt className="shrink-0">线上版本</dt>
            <dd
              className="min-w-0 break-all text-right text-ink"
              title="线上部署当前运行的版本（来自 /api/health）"
            >
              {liveVersion && <span className="text-ink-muted">v{liveVersion} · </span>}
              <span className="font-mono tabular-nums">{liveBuild}</span>
            </dd>
          </div>

          <div className="flex items-start justify-between gap-4">
            <dt className="shrink-0">本地版本</dt>
            <dd className="min-w-0 break-all text-right text-ink" title="当前页面加载的前端资源版本">
              <span className="text-ink-muted">v{localVersion} · </span>
              <span className="font-mono tabular-nums">{localBuild || '未知'}</span>
              {bakedCommit && (
                <span className="ml-1.5 font-mono text-ink-muted">{shortCommit(bakedCommit)}</span>
              )}
            </dd>
          </div>

          <div className="flex items-start justify-between gap-4">
            <dt className="shrink-0">版本状态</dt>
            <dd className="flex min-w-0 flex-col items-end gap-1.5 text-right">
              {sync === 'same' && (
                <Badge tone="positive" dot>
                  与线上一致
                </Badge>
              )}
              {sync === 'loading' && <Badge tone="neutral">检查中</Badge>}
              {sync === 'unknown' && <Badge tone="neutral">无法确认</Badge>}
              {sync === 'different' && (
                <>
                  <Badge tone="caution" dot>
                    与线上不一致
                  </Badge>
                  <p className="max-w-xs text-2xs leading-relaxed text-ink-muted">
                    当前页面加载的版本和线上部署不同：刷新页面即可加载最新版本；若刷新后仍不一致，说明线上尚未部署本地版本。
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    iconLeft={<RefreshCw size={13} aria-hidden />}
                    onClick={() => window.location.reload()}
                  >
                    刷新页面
                  </Button>
                </>
              )}
              {sync === 'unknown' && health.isError && (
                <p className="max-w-xs text-2xs leading-relaxed text-ink-muted">
                  未能连接线上健康检查，无法确认线上版本。
                </p>
              )}
              {(sync === 'different' || sync === 'unknown') && (
                <Button
                  size="sm"
                  variant="ghost"
                  iconLeft={<RefreshCw size={13} aria-hidden />}
                  onClick={() => void health.refetch()}
                  loading={health.isFetching}
                >
                  重新检查
                </Button>
              )}
            </dd>
          </div>

          <div className="flex justify-between gap-4">
            <dt>GitHub 提交</dt>
            <dd className="min-w-0 text-right text-ink">
              {commitHref ? (
                <a
                  href={commitHref}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="focus-ring inline-flex items-center gap-1 rounded-xs font-mono underline-offset-2 hover:underline"
                >
                  {shortCommit(commit)}
                  <ExternalLink size={12} aria-hidden />
                </a>
              ) : commit ? (
                <span className="font-mono">{shortCommit(commit)}</span>
              ) : (
                <span className="text-ink-muted">未知</span>
              )}
            </dd>
          </div>
          {branch && (
            <div className="flex justify-between gap-4">
              <dt>部署分支</dt>
              <dd className="font-mono text-ink">{branch}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt>GitHub 仓库</dt>
            <dd>
              <a
                href={REPO_URL}
                target="_blank"
                rel="noreferrer noopener"
                className="focus-ring inline-flex items-center gap-1 rounded-xs text-ink underline-offset-2 hover:underline"
              >
                tideleap/tagnest
                <ExternalLink size={12} aria-hidden />
              </a>
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>许可证</dt>
            <dd>
              <Badge tone="positive">MIT</Badge>
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>运行环境</dt>
            <dd className="text-ink">Cloudflare Pages + D1</dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}
