import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  CalendarClock,
  Download,
  Folder,
  FolderOpen,
  FolderTree,
  Inbox,
  Lock,
  Plus,
  Rss,
  Sparkles,
  Stethoscope,
  Upload,
} from 'lucide-react';
import { useStats, useBookmarks, useTags, useHealthReport } from '@/hooks/queries';
import { Button, Skeleton, TagChip } from '@/components/ui';
import { RemoteImage } from '@/components/ui';
import { CartoonMascot } from '@/components/decor/CartoonMascot';
import { KineticText, Magnetic, Reveal, Stagger, TiltCard } from '@/components/atelier';
import { useOverlay } from '@/stores/ui';
import { displayHost, faviconFor, relativeTime } from '@/lib/url';
import { cx } from '@/lib/cx';

/** Shared paper-card surface: hairline border, lit top edge, one soft lift. */
const CARD_BASE =
  'rounded-2xl border surface-paper shadow-raised transition-all duration-200 ease-out-soft hover:-translate-y-0.5 hover:shadow-float';
const CARD_SURFACE = `${CARD_BASE} border-line bg-surface hover:border-brand-line`;
/** Brand-tinted variant reserved for the AI action card (the one loud tile). */
const CARD_BRAND = `${CARD_BASE} border-brand-line bg-brand-wash hover:border-brand`;

/**
 * The dashboard is the product's "home" — it answers one question first:
 * **what needs me right now?** Everything else (health, recent, composition,
 * tags, secondary tools) is reference material stacked underneath in that
 * order.
 *
 * Hierarchy (top → bottom):
 *   01 待处理      收件箱 · 待分类 · AI 整理 — the only section with numbers
 *                  that imply an action; empty queues read as "已清空".
 *   02 书签体检     health score + one CTA.
 *   03 最近添加     what just landed (main column).
 *   04 书签库构成   the four library states (全部 / 收藏 / 归档 / 回收站).
 *   05 热门标签     quick filter entry points.
 *   06 更多工具     the low-frequency destinations that the sidebar tucks
 *                  into collapsed groups — a discoverability shelf, not a
 *                  second copy of the whole navigation.
 */
export function DashboardPage() {
  const stats = useStats();
  const s = stats.data;
  const loading = stats.isLoading;
  const failed = stats.isError;
  const setQuickAddOpen = useOverlay((st) => st.setQuickAddOpen);

  const inboxCount = s?.inbox ?? s?.untagged ?? 0;
  const uncategorized = s?.uncategorized ?? 0;

  const queues = [
    {
      icon: <Inbox size={19} aria-hidden />,
      label: '收件箱',
      hint: inboxCount > 0 ? '还没打标签，先整理它们' : '收件箱已经清空了',
      count: inboxCount,
      to: '/library/inbox',
    },
    {
      icon: <FolderTree size={19} aria-hidden />,
      label: '待分类',
      hint: uncategorized > 0 ? '还没指定主分类，去分类' : '每条书签都有主分类了',
      count: uncategorized,
      to: '/organize?mode=category',
    },
  ];

  const quickLinks = [
    { to: '/collections', icon: <Folder size={17} aria-hidden />, label: '集合' },
    { to: '/tab-groups', icon: <FolderOpen size={17} aria-hidden />, label: '标签页组' },
    { to: '/timeline', icon: <CalendarClock size={17} aria-hidden />, label: '时间线' },
    { to: '/feeds', icon: <Rss size={17} aria-hidden />, label: 'RSS 订阅' },
    { to: '/private', icon: <Lock size={17} aria-hidden />, label: '私密保险库' },
    { to: '/import', icon: <Download size={17} aria-hidden />, label: '导入导出' },
  ];

  return (
    <div className="flex flex-col gap-7">
      <Hero
        total={s?.bookmarks}
        added={s?.addedLast7Days}
        loading={loading}
        failed={failed}
        onAdd={() => setQuickAddOpen(true)}
      />

      {!loading && !failed && s?.bookmarks === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line-soft bg-brand-wash p-5 text-sm text-ink-soft">
          <p className="min-w-0">收藏夹还是空的——添加第一条书签，开始搭建你的秩序。</p>
          <Button size="sm" variant="primary" iconLeft={<Plus size={15} aria-hidden />} onClick={() => setQuickAddOpen(true)}>
            添加第一条
          </Button>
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

      <section aria-label="待处理">
        <SectionHead index="01" title="待处理" note="需要你决定的书签" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {queues.map((q, i) => (
            <QueueCard key={q.to} index={i} {...q} loading={loading} failed={failed} />
          ))}
          <ActionCard
            index={2}
            icon={<Sparkles size={19} aria-hidden />}
            label="AI 整理"
            hint={inboxCount > 0 ? '让 AI 为待整理书签生成标签或分类建议' : '全库标签与分类健康检查'}
            cta="打开工作台"
            to="/organize"
          />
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
          <section aria-label="最近添加">
            <SectionHead index="03" title="最近添加" note="最新的收藏，点开看全部" />
            <RecentBookmarks />
          </section>

          <section aria-label="书签库构成">
            <SectionHead index="04" title="书签库构成" note="你的收藏形状" />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatCard index={0} label="全部书签" value={s?.bookmarks} loading={loading} failed={failed} to="/library/all" />
              <StatCard index={1} label="收藏" value={s?.favorites} loading={loading} failed={failed} to="/library/favorites" />
              <StatCard index={2} label="已归档" value={s?.archived} loading={loading} failed={failed} to="/library/archive" />
              <StatCard index={3} label="回收站" value={s?.trashed} loading={loading} failed={failed} to="/library/trash" />
            </div>
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <section aria-label="热门标签">
            <SectionHead index="05" title="热门标签" note={s ? `${s.tags} 个标签` : '用得最多的标签'} />
            <TagCloud />
          </section>

          <section aria-label="更多工具">
            <SectionHead index="06" title="更多工具" note="不常用但找得到" />
            {/* Hairline index grid — 1px separators instead of six floating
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

function Hero({
  total,
  added,
  loading,
  failed,
  onAdd,
}: {
  total?: number;
  added?: number;
  loading?: boolean;
  failed?: boolean;
  onAdd: () => void;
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
                onClick={onAdd}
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

/** A pending queue: number first, label second, hint third. Empty queues
 *  step back visually (neutral tile) so the eye lands on the backlog. */
function QueueCard({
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
  const active = (count ?? 0) > 0;
  return (
    <Reveal delay={index * 60}>
      <TiltCard className="h-full" max={6}>
        <Link
          to={to}
          aria-label={label}
          className={cx('spotlight group flex h-full flex-col gap-4 p-4', CARD_SURFACE)}
        >
          <span className="flex items-center justify-between gap-2">
            <span
              className={cx(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors duration-200',
                active
                  ? 'bg-brand-soft text-brand-ink group-hover:bg-brand group-hover:text-on-brand'
                  : 'bg-sunken text-ink-muted',
              )}
            >
              {icon}
            </span>
            <ArrowUpRight
              size={16}
              className="shrink-0 text-ink-faint transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand-ink"
              aria-hidden
            />
          </span>
          <span className="block min-w-0">
            <span className="flex items-baseline gap-2">
              <span className="font-display text-3xl font-bold tabular-nums leading-none text-ink">
                {loading ? <Skeleton className="h-8 w-10" /> : failed ? '—' : (count ?? 0)}
              </span>
              <span className="truncate text-sm font-semibold text-ink">{label}</span>
            </span>
            <span className="mt-1.5 block truncate text-2xs text-ink-muted">
              {failed ? '数据暂不可用' : hint}
            </span>
          </span>
        </Link>
      </TiltCard>
    </Reveal>
  );
}

/** A one-tap action that has no backlog number of its own (AI 整理). */
function ActionCard({
  icon,
  label,
  hint,
  cta,
  to,
  index,
}: {
  icon: ReactNode;
  label: string;
  hint: string;
  cta: string;
  to: string;
  index: number;
}) {
  return (
    <Reveal delay={index * 60}>
      <TiltCard className="h-full" max={6}>
        <Link
          to={to}
          aria-label={label}
          className={cx('spotlight group flex h-full flex-col gap-4 p-4', CARD_BRAND)}
        >
          <span className="flex items-center justify-between gap-2">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand text-on-brand transition-transform duration-200 ease-out-soft group-hover:scale-105">
              {icon}
            </span>
            <ArrowUpRight
              size={16}
              className="shrink-0 text-brand-ink transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
              aria-hidden
            />
          </span>
          <span className="block min-w-0">
            <span className="block text-sm font-semibold text-ink">{label}</span>
            <span className="mt-1.5 block text-2xs leading-relaxed text-ink-soft">{hint}</span>
            <span className="mt-2 inline-flex items-center gap-1 text-2xs font-semibold text-brand-ink">
              {cta}
            </span>
          </span>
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
