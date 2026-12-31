import { ExternalLink } from 'lucide-react';
import { Badge } from '@/components/ui';
import { useAppHealth } from '@/hooks/queries';
import { Card } from './Card';

const REPO_URL = 'https://github.com/tideleap/tagnest';
const COMMIT_RE = /^[0-9a-f]{7,40}$/i;

function shortCommit(sha: string): string {
  return sha.slice(0, 7);
}

export function AboutSection() {
  const health = useAppHealth();
  const version = typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '1.0.0';
  const bakedCommit = typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__.trim() : '';

  const liveBuild = health.data?.build ?? (health.isError ? '暂时无法获取' : '检查中…');
  // Prefer the server-reported commit (what the deployed Functions runtime is
  // actually running); fall back to the SHA baked into this bundle at build.
  const commit = (health.data?.commit ?? '').trim() || bakedCommit;
  const commitHref = COMMIT_RE.test(commit) ? `${REPO_URL}/commit/${commit}` : null;
  const branch = health.data?.branch ?? null;

  return (
    <Card title="关于 TagNest">
      <div className="flex flex-col gap-3 text-sm leading-relaxed text-ink-soft">
        <p>
          TagNest 是一个键盘优先的书签管理器，跑在 Cloudflare 上。数据属于你，随时可以完整导出。
        </p>
        <dl className="flex flex-col gap-2 border-t border-line pt-3 text-xs">
          <div className="flex justify-between gap-4">
            <dt>版本</dt>
            <dd className="tabular-nums text-ink">{version}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>线上构建</dt>
            <dd
              className="min-w-0 break-all text-right font-mono tabular-nums text-ink"
              title={health.data?.build}
            >
              {liveBuild}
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
