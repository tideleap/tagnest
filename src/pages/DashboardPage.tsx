import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Archive,
  ArrowUpRight,
  FolderOpen,
  Inbox,
  Plus,
  Sparkles,
  Star,
  Stethoscope,
  Tag as TagIcon,
  Trash2,
  Upload,
} from 'lucide-react';
import { useStats, useBookmarks, useTags, useHealthReport } from '@/hooks/queries';
import { Button, Skeleton, TagChip } from '@/components/ui';
import { RemoteImage } from '@/components/ui';
import { CartoonMascot } from '@/components/decor/CartoonMascot';
import { KineticText, Magnetic, Reveal, Stagger, TiltCard } from '@/components/atelier';
import { displayHost, faviconFor, relativeTime } from '@/lib/url';
import { cx } from '@/lib/cx';

/** Shared paper-card surface: hairline border, lit top edge, one soft lift. */
const CARD_SURFACE =
  'rounded-2xl border border-line bg-surface surface-paper shadow-raised transition-all duration-200 ease-out-soft hover:-translate-y-0.5 hover:border-brand-line hover:shadow-float';

function Hero({
  total,
  added,
  loading,
  failed,
}: {
  total?: number;
  added?: number;
  loading?: boolean;
  failed?: boolean;
}) {
  const navigate = useNavigate();

  return (
    <section className="atelier-edge relative overflow-hidden rounded-2xl border border-line bg-surface surface-paper p-6 shadow-float sm:p-9">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -right-24 -top-28 h-80 w-80 rounded-full bg-brand-wash blur-[90px]" />
        <div className="absolute -bottom-28 left-1/3 h-64 w-64 rounded-full bg-brand-tint blur-[80px]" />
      </div>

      <Reveal className="relative flex flex-col items-start gap-8 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 max-w-2xl">
          <p className="atelier-eyebrow">
            <Sparkles size={13} aria-hidden /> 我的书签小天地
          </p>
          <h1 className="atelier-display atelier-display--1 mt-4 text-ink">
            你的书签，<span className="atelier-serif atelier-gradient-text">自有秩序</span>。
          </h1>

          <p className="mt-6 max-w-md text-base leading-relaxed text-ink-soft">
            {failed ? (
              '没能读取到统计数据，你的书签都还在。稍后重试即可。'
            ) : (
              <>
                当前共收藏
                <span className="mx-1.5 font-display text-xl font-bold tabular-nums text-brand-ink">
                  {loading ? '…' : (total ?? 0).toLocaleString()}
                </span>
                条；最近 7 天新增
                <span className="mx-1.5 font-display text-xl font-bold tabular-nums text-brand-accent">
                  {loading ? '…' : added ?? 0}
                </span>
                条。
              </>
            )}
          </p>

          <div className="mt-7 flex flex-wrap gap-3">
            <Magnetic strength={0.3}>
              <Button
                variant="primary"
                size="lg"
                iconLeft={<Plus size={16} aria-hidden />}
                onClick={() => navigate('/library/inbox')}
              >
                添加书签
              </Button>
            </Magnetic>
            <Magnetic strength={0.3}>
              <Button
                variant="secondary"
                size="lg"
                iconLeft={<Upload size={16} aria-hidden />}
                onClick={() => navigate('/import')}
              >
                导入书签
              </Button>
            </Magnetic>
          </div>
        </div>

        <div className="relative shrink-0 text-center">
          <div className="relative inline-flex">
            <span
              aria-hidden
              className="absolute -inset-3 rounded-full border border-dashed border-line-strong"
            />
            <CartoonMascot size={112} />
          </div>
          <p className="mt-4 text-center text-2xs text-ink-muted">Nesty 陪你看书签</p>
        </div>
      </Reveal>
    </section>
  );
}

function AttentionCard({
  icon,
  label,
  hint,
  count,
  loading,
  failed,
  to,
  index,
}: {
  icon: ReactNode;
  label: string;
  hint: string;
  count?: number;
  loading?: boolean;
  failed?: boolean;
  to: string;
  index: number;
}) {
  return (
    <Reveal delay={index * 60}>
      <TiltCard className="h-full" max={6}>
        <Link to={to} className={cx('spotlight group flex h-full items-center gap-4 p-4', CARD_SURFACE)}>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-ink transition-colors duration-200 group-hover:bg-brand group-hover:text-on-brand">
            {icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-2">
              <span className="truncate text-sm font-semibold text-ink">{label}</span>
              {count !== undefined && (
                <span className="font-display text-2xl font-bold tabular-nums leading-none text-ink">
                  {loading ? <Skeleton className="h-7 w-8" /> : count}
                </span>
              )}
            </span>
            <span className="mt-1 block truncate text-2xs text-ink-muted">
              {failed ? '数据暂不可用' : hint}
            </span>
          </span>
          <ArrowUpRight
            size={16}
            className="shrink-0 text-ink-faint transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand-ink"
            aria-hidden
          />
        </Link>
      </TiltCard>
    </Reveal>
  );
}

function StatCard({
  label,
  value,
  loading,
  failed,
  to,
  index,
}: {
  label: string;
  value?: number;
  loading?: boolean;
  failed?: boolean;
  to: string;
  index: number;
}) {
  return (
    <Reveal delay={index * 60}>
      <TiltCard className="h-full" max={6}>
        <Link to={to} className={cx('spotlight group block h-full p-5', CARD_SURFACE)}>
          {/* A hairline tick that extends and turns brand on hover — the only
              ornament a stat needs; the number stays the hero. */}
          <span aria-hidden className="mb-5 flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-accent" />
            <span className="h-px w-6 bg-line-strong transition-all duration-300 ease-out-soft group-hover:w-12 group-hover:bg-brand" />
          </span>
          <p className="font-display text-3xl font-bold tabular-nums leading-none text-ink">
            {loading ? <Skeleton className="h-8 w-14" /> : failed ? '—' : (value ?? 0).toLocaleString()}
          </p>
          <p className="mt-2 text-xs font-medium text-ink-soft">{label}</p>
        </Link>
      </TiltCard>
    </Reveal>
  );
}

function SectionHead({ index, title, note }: { index: string; title: string; note: string }) {
  return (
    <Reveal>
      <div className="mb-4 flex items-center gap-3">
        <h2 className="flex shrink-0 items-baseline gap-3 font-display text-panel font-bold tracking-tight text-ink">
          <span className="atelier-index text-brand-ink">{index}</span>
          <span className="relative">
            {title}
            <span className="absolute -bottom-1 left-0 h-px w-7 bg-brand-accent" aria-hidden />
          </span>
        </h2>
        <span aria-hidden className="hidden h-px flex-1 bg-line-soft sm:block" />
        <span className="hidden shrink-0 text-2xs text-ink-muted sm:block">{note}</span>
      </div>
    </Reveal>
  );
}

/** Compact list of the most recently added bookmarks — gives the dashboard
 *  immediate substance instead of floating in whitespace. */
function RecentBookmarks() {
  const { data, isLoading, isError } = useBookmarks({ scope: 'all', sort: 'created_desc' });
  const items = (data?.pages[0]?.items ?? []).slice(0, 6);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-[4.25rem] w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (isError || items.length === 0) {
    return (
      <p className="rounded-xl border border-line bg-surface px-4 py-6 text-center text-sm text-ink-muted">
        还没有书签，添加第一条开始搭建秩序。
      </p>
    );
  }

  return (
    <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      {items.map((b) => (
        <li key={b.id}>
          <Link
            to={`/library/all?focus=${b.id}`}
            className="spotlight group flex items-center gap-3 rounded-xl border border-line bg-surface surface-paper px-3 py-2.5 shadow-raised transition-all duration-200 ease-out-soft hover:-translate-y-0.5 hover:border-brand-line hover:shadow-float"
          >
            <span className="favicon-badge h-9 w-9 shrink-0 p-1.5">
              <RemoteImage src={faviconFor(b.url)} alt="" className="h-full w-full rounded-xs" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-ink">{b.title || b.url}</span>
              <span className="mt-0.5 block truncate text-2xs text-ink-muted">
                {displayHost(b.url)} · {b.createdAt ? relativeTime(b.createdAt) : ''}
              </span>
            </span>
            <ArrowUpRight
              size={15}
              className="shrink-0 text-ink-faint transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand-ink"
              aria-hidden
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** A wrap of the most-used tags, sized as a cloud — quick entry into the
 *  library and a second source of "what's in here" context. */
function TagCloud() {
  const { data: tags, isLoading } = useTags();
  const top = [...(tags ?? [])].sort((a, b) => b.count - a.count).slice(0, 14);

  if (isLoading) {
    return (
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-7 w-16 rounded-full" />
        ))}
      </div>
    );
  }
  if (top.length === 0) {
    return <p className="text-sm text-ink-muted">还没有标签。给书签打上标签后会出现在这里。</p>;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {top.map((t) => (
        <Link key={t.id} to={`/library/all?tagIds=${t.id}`} className="transition-transform hover:-translate-y-0.5">
          <TagChip name={t.name} colorIndex={t.colorIndex} size="sm" count={t.count} />
        </Link>
      ))}
    </div>
  );
}

/**
 * First-screen library health check. Surfaces the existing /bookmarks/health
 * report so users see redundancy / orphan-tag issues the moment they land,
 * instead of only discovering them on /organize or /report. This is the entry
 * point of the "free scan → clean up" funnel (auto-patrol later becomes a
 * Pro perk once the plan/upgrade surface exists).
 */
function HealthCard() {
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch, isFetching } = useHealthReport();
  const issues = (data?.duplicateExtra ?? 0) + (data?.orphanTags.length ?? 0);
  const score = data?.score ?? 0;
  // Semantic soft/ink pairs — contrast-gated by scripts/check-contrast.mjs,
  // unlike the old inline saturated tile colour.
  const tone =
    score >= 90
      ? { tile: 'bg-positive-soft text-positive-ink', label: 'text-positive-ink', text: '很健康' }
      : score >= 70
        ? { tile: 'bg-caution-soft text-caution-ink', label: 'text-caution-ink', text: '有小问题' }
        : { tile: 'bg-critical-soft text-critical-ink', label: 'text-critical-ink', text: '需要清理' };

  return (
    <Reveal>
      <TiltCard className="h-full" max={5}>
        <section
          aria-label="书签体检"
          className={cx('flex h-full flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between', CARD_SURFACE)}
        >
          <div className="flex min-w-0 items-center gap-4">
            <span className={cx('flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl', tone.tile)}>
              <Stethoscope size={22} aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="flex items-baseline gap-2 text-sm font-bold text-ink">
                书签体检
                {!isLoading && !isError && (
                  <span className={cx('text-2xs font-medium', tone.label)}>
                    {tone.text} · {score} 分
                  </span>
                )}
              </p>
              {isLoading ? (
                <Skeleton className="mt-1 h-4 w-40" />
              ) : isError ? (
                <p className="mt-1 text-2xs text-ink-muted">体检暂不可用，稍后重试</p>
              ) : issues > 0 ? (
                <p className="mt-0.5 truncate text-2xs text-ink-soft">
                  发现 {issues} 处可优化：{data?.duplicateExtra ?? 0} 条冗余书签 ·{' '}
                  {data?.orphanTags.length ?? 0} 个孤儿标签
                </p>
              ) : (
                <p className="mt-0.5 text-2xs text-ink-soft">你的书签库很整洁，继续保持</p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isError && (
              <Button size="sm" variant="secondary" onClick={() => void refetch()} loading={isFetching}>
                重试
              </Button>
            )}
            <Button
              size="sm"
              variant={issues > 0 ? 'primary' : 'secondary'}
              iconLeft={<ArrowUpRight size={15} aria-hidden />}
              onClick={() => navigate('/organize')}
            >
              {issues > 0 ? '去清理' : '查看详情'}
            </Button>
          </div>
        </section>
      </TiltCard>
    </Reveal>
  );
}

export function DashboardPage() {
  const stats = useStats();
  const s = stats.data;
  const loading = stats.isLoading;
  const failed = stats.isError;

  const attention = [
    {
      icon: <Inbox size={20} aria-hidden />,
      label: '收件箱',
      hint: s && s.untagged > 0 ? '先收进收件箱整理' : '收件箱已经清空了',
      count: s?.untagged,
      to: '/library/inbox',
    },
    {
      icon: <Trash2 size={20} aria-hidden />,
      label: '回收站',
      hint: s && s.trashed > 0 ? '删除的书签保留 30 天' : '回收站是空的',
      count: s?.trashed,
      to: '/library/trash',
    },
    {
      icon: <Archive size={20} aria-hidden />,
      label: '归档',
      hint: '暂时用不到，先移出主视图',
      count: s?.archived,
      to: '/library/archive',
    },
    {
      icon: <Sparkles size={20} aria-hidden />,
      label: 'AI 整理',
      hint: s && s.untagged > 0 ? '让 AI 帮未打标书签生成标签' : '全库标签健康检查',
      count: undefined,
      to: '/organize',
    },
  ];

  const quickLinks = [
    { to: '/library/inbox', icon: <Inbox size={17} aria-hidden />, label: '收件箱' },
    { to: '/library/favorites', icon: <Star size={17} aria-hidden />, label: '收藏' },
    { to: '/library/archive', icon: <Archive size={17} aria-hidden />, label: '归档' },
    { to: '/tags', icon: <TagIcon size={17} aria-hidden />, label: '管理标签' },
    { to: '/tab-groups', icon: <FolderOpen size={17} aria-hidden />, label: '标签页组' },
    { to: '/library/trash', icon: <Trash2 size={17} aria-hidden />, label: '回收站' },
    { to: '/import', icon: <Upload size={17} aria-hidden />, label: '导入导出' },
    { to: '/settings', icon: <Sparkles size={17} aria-hidden />, label: '设置' },
  ];

  return (
    <div className="flex flex-col gap-7">
      <Hero total={s?.bookmarks} added={s?.addedLast7Days} loading={loading} failed={failed} />

      {!loading && !failed && s?.bookmarks === 0 && (
        <div className="rounded-2xl border border-line-soft bg-brand-wash p-5 text-sm text-ink-soft">
          收藏夹还是空的——添加第一条书签，开始搭建你的秩序。
        </div>
      )}

      {failed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-caution bg-caution-soft px-4 py-3">
          <p className="min-w-0 flex-1 text-sm text-ink-soft">统计数据加载失败，下面的数字暂时无法显示。这不影响你的书签数据。</p>
          <Button size="sm" variant="secondary" onClick={() => void stats.refetch()} loading={stats.isFetching}>
            重试
          </Button>
        </div>
      )}

      <section aria-label="需要处理">
        <SectionHead index="01" title="需要你处理" note="点一下就直奔那个分区" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {attention.map((a, i) => (
            <AttentionCard key={a.to} index={i} {...a} loading={loading} failed={failed} />
          ))}
        </div>
      </section>

      <section aria-label="书签体检">
        <SectionHead index="02" title="书签体检" note="一键看清库里的冗余与孤儿" />
        <HealthCard />
      </section>

      {/* Responsive composition: a wide main column + a slim right rail on
          desktop; both stack on phones and tablets. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <section aria-label="书签库构成">
            <SectionHead index="03" title="书签库构成" note="你的收藏形状" />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatCard index={0} label="全部书签" value={s?.bookmarks} loading={loading} failed={failed} to="/library/all" />
              <StatCard index={1} label="收藏" value={s?.favorites} loading={loading} failed={failed} to="/library/favorites" />
              <StatCard index={2} label="已归档" value={s?.archived} loading={loading} failed={failed} to="/library/archive" />
              <StatCard index={3} label="标签" value={s?.tags} loading={loading} failed={failed} to="/tags" />
            </div>
          </section>

          <section aria-label="最近添加">
            <SectionHead index="04" title="最近添加" note="最新的收藏，点开看全部" />
            <RecentBookmarks />
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <section aria-label="热门标签">
            <SectionHead index="05" title="热门标签" note="用得最多的标签" />
            <TagCloud />
          </section>

          <section aria-label="快捷入口">
            <SectionHead index="06" title="快捷入口" note="像翻杂志一样点着玩" />
            {/* Hairline index grid — 1px separators instead of eight floating
                cards, so the block reads as a printed contents list. */}
            <Stagger className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line-soft shadow-raised">
              {quickLinks.map((a) => (
                <Link
                  key={a.to}
                  to={a.to}
                  className="group flex items-center gap-2.5 bg-surface px-3 py-3 text-sm font-medium text-ink transition-colors hover:bg-surface-hover hover:text-brand-ink"
                >
                  <span className="shrink-0 text-brand-ink transition-transform duration-200 ease-out-soft group-hover:-translate-y-0.5">
                    {a.icon}
                  </span>
                  <span className="truncate">{a.label}</span>
                </Link>
              ))}
            </Stagger>
          </section>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line-soft bg-surface surface-paper py-4 shadow-raised">
        <KineticText duration={30} separator={<Sparkles size={14} className="text-brand-accent" aria-hidden />}>
          {['书签', '标签', 'AI 整理', '网页快照', '时间线', '集合', '检索', '归档'].map((w) => (
            <span key={w} className="flex items-center gap-2.5 text-sm font-medium tracking-wide text-ink-soft">
              {w}
              <span className="text-brand-accent">/</span>
            </span>
          ))}
        </KineticText>
      </div>
    </div>
  );
}
