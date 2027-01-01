import { useMemo, useState } from 'react';
import { Activity, Link2Off, Tag as TagIcon, Trash2, Zap } from 'lucide-react';
import type { HealthDuplicateGroup, ProbeResult } from '@shared/types';
import { Badge, Button, Skeleton } from '@/components/ui';
import { useHealthReport, useProbeBookmarks } from '@/hooks/queries/health';
import { useTrashBookmarks, useDeleteTag, useBookmarks } from '@/hooks/queries';
import { displayHost } from '@/lib/url';
import { cx } from '@/lib/cx';
import { toast } from '@/components/ui/Toast';

/**
 * O1 — Library health panel.
 *
 * Three sections, each with its own safety posture:
 *   1. Score + structural summary (read-only, instant).
 *   2. Duplicate groups — "keep oldest, trash the rest" per group. Trashing
 *      (not purging) keeps the recycle bin as the undo path.
 *   3. Orphan tags — delete one by one; a tag with no bookmarks is safe to
 *      remove, but the action is still explicit per tag.
 *   4. Dead-link probe — runs against the currently visible library page in
 *      bounded batches; results are advisory (only 404/410 counts as dead).
 */
export function HealthPanel() {
  const { data: report, isLoading, isError, refetch } = useHealthReport();
  const trash = useTrashBookmarks();
  const deleteTag = useDeleteTag();
  const probe = useProbeBookmarks();

  const [probeResults, setProbeResults] = useState<ProbeResult[]>([]);
  const [probing, setProbing] = useState(false);

  // Probe targets come from the live library (first page); the endpoint caps
  // the batch server-side, so we just hand over what we have.
  const { data: library } = useBookmarks({ scope: 'all', limit: 20 }, true);
  const probeTargets = useMemo(
    () => (library?.pages ?? []).flatMap((p) => p.items).map((b) => b.id),
    [library],
  );

  const runProbe = async () => {
    if (probeTargets.length === 0) return;
    setProbing(true);
    setProbeResults([]);
    try {
      // Probe in batches of 20 (the server cap) so a page of results accrues.
      const acc: ProbeResult[] = [];
      for (let i = 0; i < probeTargets.length; i += 20) {
        const res = await probe.mutateAsync(probeTargets.slice(i, i + 20));
        acc.push(...res.results);
        setProbeResults([...acc]);
      }
    } catch {
      // Keep whatever batches already landed; report the failure and stop.
      toast.error('死链探测中断', '网络或服务异常，已保留已完成部分');
    } finally {
      setProbing(false);
    }
  };

  const trashDuplicates = (group: HealthDuplicateGroup) => {
    // Keep the oldest copy (first in the ascending-created list), trash the rest.
    const extras = group.bookmarks.slice(1).map((b) => b.id);
    if (extras.length > 0) trash.mutate(extras);
  };

  if (isLoading) {
    return (
      <section className="glass-raised flex flex-col gap-3 rounded-xl border border-line p-5 shadow-raised">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-10 w-full" />
      </section>
    );
  }

  if (isError || !report) {
    return (
      <section className="glass-raised flex flex-col gap-2 rounded-xl border border-line p-5 shadow-raised">
        <p className="text-sm text-ink-soft">健康报告加载失败。</p>
        <Button size="sm" variant="secondary" onClick={() => void refetch()}>
          重试
        </Button>
      </section>
    );
  }

  const deadCount = probeResults.filter((r) => r.status === 'dead').length;
  const suspiciousCount = probeResults.filter((r) => r.status === 'suspicious').length;
  const deadLinks = report.deadLinks ?? [];
  const suspectLinks = report.suspectLinks ?? [];

  return (
    <section className="spotlight glass-raised flex flex-col gap-4 rounded-xl border border-line p-5 shadow-raised">
      {/* Score header */}
      <div className="flex items-center gap-3">
        <Activity size={15} className="text-brand-accent" aria-hidden />
        <h3 className="font-display text-panel font-semibold tracking-tight text-ink">书签库健康</h3>
        <span className="ml-auto flex items-center gap-2">
          <span
            className={cx(
              'text-lg font-bold tabular-nums',
              report.score >= 90
                ? 'text-positive-ink'
                : report.score >= 70
                  ? 'text-caution-ink'
                  : 'text-critical-ink',
            )}
          >
            {report.score}
          </span>
          <span className="text-2xs text-ink-muted">/ 100</span>
        </span>
      </div>
      <p className="text-2xs leading-relaxed text-ink-muted">
        共 {report.liveTotal} 条有效书签。分数只反映结构性问题（重复与孤儿标签）；失效链接需单独探测。
      </p>

      {/* Duplicates */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Link2Off size={14} className="text-ink-faint" aria-hidden />
          <span className="text-xs font-medium text-ink">重复书签</span>
          {report.duplicateExtra > 0 && (
            <Badge tone="caution">{report.duplicateExtra} 条冗余</Badge>
          )}        </div>
        {report.duplicateGroups.length === 0 ? (
          <p className="text-2xs text-ink-muted">没有发现重复。</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {report.duplicateGroups.slice(0, 8).map((g) => (
              <li
                key={g.urlKey}
                className="flex items-center gap-2 rounded-md border border-line-soft bg-sunken-wash px-2.5 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-2xs text-ink-soft" title={g.urlKey}>
                  {displayHost(g.bookmarks[0]?.url ?? g.urlKey)} · {g.count} 份
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  iconLeft={<Trash2 size={13} />}
                  loading={trash.isPending}
                  onClick={() => trashDuplicates(g)}
                >
                  保留最早，清理其余
                </Button>
              </li>
            ))}
            {report.duplicateGroups.length > 8 && (
              <li className="text-2xs text-ink-muted">
                还有 {report.duplicateGroups.length - 8} 组…
              </li>
            )}
          </ul>
        )}
      </div>

      {/* Orphan tags */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <TagIcon size={14} className="text-ink-faint" aria-hidden />
          <span className="text-xs font-medium text-ink">孤儿标签</span>
          {report.orphanTags.length > 0 && <Badge tone="caution">{report.orphanTags.length}</Badge>}
        </div>
        {report.orphanTags.length === 0 ? (
          <p className="text-2xs text-ink-muted">每个标签都至少有一条书签。</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {report.orphanTags.slice(0, 20).map((t) => (
              <button
                key={t.id}
                type="button"
                disabled={deleteTag.isPending}
                onClick={() => deleteTag.mutate(t.id)}
                className="group flex items-center gap-1 rounded-full border border-line bg-sunken-wash px-2 py-0.5 text-2xs text-ink-soft transition-colors duration-150 ease-out-soft hover:border-critical hover:text-critical-ink focus-ring-round"
                title={`删除空标签「${t.name}」`}
              >
                {t.name}
                <Trash2 size={11} className="opacity-0 transition-opacity duration-150 ease-out-soft group-hover:opacity-100" aria-hidden />
              </button>
            ))}
            {report.orphanTags.length > 20 && (
              <span className="text-2xs text-ink-muted">+{report.orphanTags.length - 20}</span>
            )}
          </div>
        )}
      </div>

      {/* Persisted link issues (FE-3) */}
      {(deadLinks.length > 0 || suspectLinks.length > 0) && (
        <div className="flex flex-col gap-2 divider-soft pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-ink">已记录的问题链接</span>
            {deadLinks.length > 0 && <Badge tone="critical">{deadLinks.length} 条失效</Badge>}
            {suspectLinks.length > 0 && <Badge tone="caution">{suspectLinks.length} 条存疑</Badge>}
            {(report.checkedCount ?? 0) > 0 && (
              <span className="text-2xs tabular-nums text-ink-muted">已检查 {report.checkedCount} 条</span>
            )}
          </div>
          {deadLinks.length > 0 ? (
            <ul className="scrollbar-slim flex max-h-48 flex-col gap-1 overflow-y-auto">
              {deadLinks.slice(0, 20).map((r) => (
                <li
                  key={r.id}
                  className="flex items-center gap-2 rounded-md border border-line-soft bg-sunken-wash px-2.5 py-1.5"
                >
                  <Badge tone="critical">失效</Badge>
                  <span className="min-w-0 flex-1 truncate text-2xs text-ink-soft" title={r.url}>
                    {r.title || displayHost(r.url)}
                    {r.httpStatus !== null && ` · HTTP ${r.httpStatus}`}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    iconLeft={<Trash2 size={13} />}
                    loading={trash.isPending}
                    onClick={() => trash.mutate([r.id])}
                  >
                    移入回收站
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-2xs text-positive-ink">没有已确认失效的链接。</p>
          )}
          {suspectLinks.length > 0 && (
            <p className="text-2xs leading-relaxed text-ink-muted">
              另有 {suspectLinks.length} 条存疑（需登录、临时故障或限制抓取），不会自动处理；可稍后重新探测。
            </p>
          )}
        </div>
      )}

      {/* Dead-link probe */}
      <div className="flex flex-col gap-2 divider-soft pt-3">
        <div className="flex items-center gap-2">
          <Zap size={14} className="text-ink-faint" aria-hidden />
          <span className="text-xs font-medium text-ink">失效链接探测</span>
          {probeResults.length > 0 && (
            <span className="text-2xs tabular-nums text-ink-muted">
              已查 {probeResults.length} 条
              {deadCount > 0 && <span className="text-critical-ink"> · {deadCount} 失效</span>}
              {suspiciousCount > 0 && <span className="text-caution-ink"> · {suspiciousCount} 存疑</span>}
            </span>
          )}
        </div>
        <p className="text-2xs leading-relaxed text-ink-muted">
          对当前书签逐批发起访问请求，仅 404/410 判定为失效；需要登录或临时故障的页面只标记为存疑，不会误删。探测结果会保存在书签上，并可由后台定时任务持续巡检。
        </p>
        <div>
          <Button
            size="sm"
            variant="secondary"
            iconLeft={<Zap size={13} />}
            onClick={() => void runProbe()}
            loading={probing}
            disabled={probeTargets.length === 0}
          >
            {probing ? '探测中…' : '探测前 20 条书签'}
          </Button>
        </div>
        {probeResults.length > 0 && (
          <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto">
            {probeResults
              .filter((r) => r.status !== 'ok')
              .map((r) => (
                <li key={r.id} className="flex items-center gap-2 text-2xs">
                  <Badge tone={r.status === 'dead' ? 'critical' : 'caution'}>
                    {r.status === 'dead' ? '失效' : r.status === 'auth' ? '需登录' : '存疑'}
                  </Badge>
                  <span className="min-w-0 flex-1 truncate text-ink-soft" title={r.url}>
                    {displayHost(r.url)}
                    {r.httpStatus !== null && ` · HTTP ${r.httpStatus}`}
                  </span>
                </li>
              ))}
            {probeResults.every((r) => r.status === 'ok') && (
              <li className="text-2xs text-positive-ink">这批书签都能正常访问。</li>
            )}
          </ul>
        )}
      </div>
    </section>
  );
}
