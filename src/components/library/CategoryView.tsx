import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, FolderTree, Layers, Search, Sparkles, Wand2 } from 'lucide-react';
import type { Bookmark, Tag } from '@shared/types';
import {
  buildPrimaryCategoryGroups,
  UNTAGGED_GROUP_ID,
  type CategoryGroup,
} from '@/lib/categoryGroups';
import { tagColorVars, Button } from '@/components/ui';
import { cx } from '@/lib/cx';
import { useCategoryWriteback } from '@/hooks/queries/category';
import { useAutoOrganize } from '@/hooks/queries/autoOrganize';
import { displayHost } from '@/lib/url';
import { siteFolderName } from '@shared/categoryScheme';
import { NavigationTile } from './NavigationTile';

/**
 * 「分类」视图 —— 浏览器书签文件夹式的两级目录（领域 › 站点）。
 *
 * 结构只有三块，避免门户式的多层堆叠：
 *
 *   1. 左侧（移动端为顶部横条）「分类目录」：全部 + 各主分类，一行一个，
 *      带数量；选中项是唯一的当前位置指示。
 *   2. 顶部工具条：当前范围标题（分类总览 / 分类名）+ 数量 + 搜索框。
 *      搜索在「全部」下跨分类过滤，在单个分类下只过滤当前分类。
 *   3. 内容区：全部视图按分类分段（序号、色点、名称、数量、进入分类），
 *      单个分类按二级站点分段；每段是紧凑的站点磁贴网格。
 *
 * 书签按唯一主分类分组（写回接口的 categoryPath），因此不会与书签栏 /
 * 浏览器扩展看到的结果不一致；未分类单独成组并给出「立即整理」入口。
 * 所有视觉都走 TagNest 语义令牌与 Editorial Ink 的细线、编号排版。
 */

const ALL_KEY = '__all__';
/** Cap on tiles per section before an expand control appears. */
const PER_SECTION_LIMIT = 18;

/** Case-insensitive match of a bookmark against a search needle. */
function matchesQuery(b: Bookmark, needle: string): boolean {
  const hay = [b.title, b.url, displayHost(b.url)].join(' ').toLowerCase();
  return hay.includes(needle);
}

/** Filter bookmarks by needle; empty needle returns the list untouched. */
function filterItems(items: Bookmark[], needle: string): Bookmark[] {
  if (!needle) return items;
  return items.filter((b) => matchesQuery(b, needle));
}

/** Every bookmark inside a group (direct + all child sub-buckets). */
function groupItems(g: CategoryGroup): Bookmark[] {
  return [...g.directItems, ...g.children.flatMap((c) => c.items)];
}

/** Number of bookmarks in a group (direct + all child sub-buckets). */
function groupCount(g: CategoryGroup): number {
  return g.directItems.length + g.children.reduce((n, c) => n + c.items.length, 0);
}

/**
 * Client-side site folders for untagged bookmarks. The server never assigns a
 * category path to them, so we derive the same deterministic site label the
 * v2 scheme uses — the inbox reads as 未分类 › 站点 instead of a flat wall.
 */
function bucketBySite(items: Bookmark[]): { name: string; items: Bookmark[] }[] {
  const buckets = new Map<string, Bookmark[]>();
  for (const b of items) {
    const site = siteFolderName(b.url) ?? '其他站点';
    const list = buckets.get(site);
    if (list) list.push(b);
    else buckets.set(site, [b]);
  }
  return [...buckets.entries()]
    .map(([name, list]) => ({ name, items: list }))
    .sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name, 'zh-CN'));
}

export function CategoryView({
  bookmarks,
  tags,
}: {
  bookmarks: Bookmark[];
  tags: Tag[];
}) {
  const navigate = useNavigate();

  // Primary placements come from the writeback feed. It is keyset-paged, so
  // pull every page before grouping — a partial map would misfile bookmarks
  // whose placement lives on a later page as 未分类.
  const { data: writeback, hasNextPage, isFetchingNextPage, fetchNextPage } = useCategoryWriteback();

  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage) {
      void fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const primaryCategoryByBookmark = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const page of writeback?.pages ?? []) {
      for (const item of page.items) {
        if (item.categoryPath && item.categoryPath.length > 0) {
          map.set(item.bookmarkId, item.categoryPath);
        }
      }
    }
    return map;
  }, [writeback]);

  const groups = useMemo(
    () => buildPrimaryCategoryGroups(tags, bookmarks, primaryCategoryByBookmark),
    [tags, bookmarks, primaryCategoryByBookmark],
  );

  const [activeKey, setActiveKey] = useState<string>(ALL_KEY);
  const [searchQuery, setSearchQuery] = useState('');

  // Drop the selection if the data refresh retires the open category.
  useEffect(() => {
    if (activeKey !== ALL_KEY && !groups.some((g) => g.id === activeKey)) {
      setActiveKey(ALL_KEY);
      setSearchQuery('');
    }
  }, [groups, activeKey]);

  const selectKey = (key: string) => {
    setActiveKey(key);
    setSearchQuery('');
  };

  const activeGroup = activeKey === ALL_KEY ? null : (groups.find((g) => g.id === activeKey) ?? null);
  const needle = searchQuery.trim().toLowerCase();
  const goOrganize = () => navigate('/organize?mode=category');
  const auto = useAutoOrganize();
  // Show a direct re-organise affordance where the user actually sees 其他.
  const otherGroup = groups.find((g) => g.name === '其他' && g.id !== UNTAGGED_GROUP_ID);
  const otherCount = otherGroup ? groupCount(otherGroup) : 0;

  if (groups.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-soft text-brand-accent">
          <FolderTree size={20} aria-hidden />
        </span>
        <h2 className="font-display text-panel font-semibold tracking-tight text-ink">
          还没有可浏览的分类
        </h2>
        <p className="max-w-sm text-sm leading-relaxed text-ink-soft">
          运行一次「精确分类」，书签会按唯一主分类整理在这里。
        </p>
        <Button variant="primary" iconLeft={<Wand2 size={15} />} onClick={goOrganize}>
          立即整理
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-6">
      <CategoryRail
        groups={groups}
        total={bookmarks.length}
        activeKey={activeGroup ? activeGroup.id : ALL_KEY}
        onSelect={selectKey}
      />

      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {otherCount > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-line bg-sunken-wash px-3 py-2">
            <p className="min-w-0 flex-1 text-xs leading-relaxed text-ink-soft">
              「其他」中还有 {otherCount} 条书签。一键重新整理会按站点与关键词规则重新归类，
              已有的正确分类不会被降级为其他。
            </p>
            <Button
              size="sm"
              variant="secondary"
              iconLeft={<Sparkles size={13} />}
              loading={auto.isPending}
              onClick={() => auto.mutate({})}
            >
              重新整理其他
            </Button>
          </div>
        )}
        {/* Toolbar: scope title + count + search */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-2">
            {activeGroup ? (
              <GroupMarker group={activeGroup} size={15} />
            ) : (
              <Layers size={15} className="shrink-0 text-ink-muted" aria-hidden />
            )}
            <h2 className="truncate font-display text-panel font-semibold tracking-tight text-ink">
              {activeGroup ? activeGroup.name : '分类总览'}
            </h2>
            <span className="shrink-0 text-xs tabular-nums text-ink-muted">
              {activeGroup
                ? `${groupCount(activeGroup)} 个书签`
                : `${bookmarks.length} 个书签 · ${groups.length} 个分类`}
            </span>
          </div>
          <CategorySearch
            value={searchQuery}
            onChange={setSearchQuery}
            scopeName={activeGroup ? activeGroup.name : null}
          />
        </div>

        <div key={activeGroup ? activeGroup.id : ALL_KEY} className="anim-fade">
          {activeGroup ? (
            <GroupDetail
              group={activeGroup}
              needle={needle}
              query={searchQuery.trim()}
              onOrganize={goOrganize}
            />
          ) : (
            <AllGroups
              groups={groups}
              needle={needle}
              query={searchQuery.trim()}
              onOpen={selectKey}
              onOrganize={goOrganize}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Category index rail (desktop: sticky left column; mobile: chip strip)
 * ------------------------------------------------------------------ */

function CategoryRail({
  groups,
  total,
  activeKey,
  onSelect,
}: {
  groups: CategoryGroup[];
  total: number;
  activeKey: string;
  onSelect: (key: string) => void;
}) {
  return (
    <nav aria-label="分类目录" className="lg:sticky lg:top-0 lg:w-56 lg:shrink-0">
      <div className="flex gap-1.5 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:rounded-xl lg:border lg:border-line lg:bg-surface lg:p-2 lg:pb-2">
        <p className="atelier-index hidden px-2.5 pb-1 pt-1.5 lg:block">分类目录</p>
        <RailItem
          active={activeKey === ALL_KEY}
          label="全部"
          count={total}
          icon={<Layers size={14} aria-hidden />}
          onClick={() => onSelect(ALL_KEY)}
        />
        {groups.map((g) => (
          <RailItem
            key={g.id}
            active={activeKey === g.id}
            label={g.name}
            count={groupCount(g)}
            icon={<GroupMarker group={g} size={14} />}
            onClick={() => onSelect(g.id)}
          />
        ))}
      </div>
    </nav>
  );
}

function RailItem({
  active,
  label,
  count,
  icon,
  onClick,
}: {
  active: boolean;
  label: string;
  count: number;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'true' : undefined}
      title={label}
      className={cx(
        'focus-ring flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors duration-150 lg:w-full lg:rounded-lg lg:border-transparent lg:px-2.5 lg:py-2 lg:text-left',
        active
          ? 'border-brand-line bg-brand-soft font-semibold text-brand-ink'
          : 'border-line bg-surface text-ink-soft hover:bg-surface-hover hover:text-ink lg:border-transparent',
      )}
    >
      <span className={cx('flex shrink-0 items-center', active ? 'text-brand-ink' : 'text-ink-muted')}>
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span
        className={cx(
          'shrink-0 text-2xs tabular-nums',
          active ? 'text-brand-ink' : 'text-ink-muted',
        )}
      >
        {count}
      </span>
    </button>
  );
}

/**
 * Category marker: a tag colour dot for real categories, a violet spark for the
 * untagged bucket. No emoji — icons stay Lucide throughout.
 */
function GroupMarker({ group, size = 14 }: { group: CategoryGroup; size?: number }) {
  if (group.id === UNTAGGED_GROUP_ID) {
    return <Sparkles size={size} className="shrink-0 text-brand-accent" aria-hidden />;
  }
  return (
    <span
      className="shrink-0 rounded-full"
      style={{
        ...tagColorVars(group.colorIndex),
        background: 'var(--tag-dot)',
        width: Math.round(size * 0.45),
        height: Math.round(size * 0.45),
      }}
      aria-hidden
    />
  );
}

/* ------------------------------------------------------------------ *
 * Toolbar search
 * ------------------------------------------------------------------ */

function CategorySearch({
  value,
  onChange,
  scopeName,
}: {
  value: string;
  onChange: (v: string) => void;
  scopeName: string | null;
}) {
  const placeholder = scopeName ? `在「${scopeName}」中搜索` : '搜索全部书签';
  return (
    <div className="relative w-full sm:w-64 sm:shrink-0">
      <Search
        size={14}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
        aria-hidden
      />
      <label htmlFor="category-search" className="sr-only">
        {placeholder}
      </label>
      <input
        id="category-search"
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="focus-ring h-9 w-full rounded-full border border-line bg-surface pl-9 pr-3 text-sm text-ink transition-colors duration-150 placeholder:text-ink-faint hover:border-line-strong"
      />
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * 全部 view — every category as a numbered section
 * ------------------------------------------------------------------ */

function AllGroups({
  groups,
  needle,
  query,
  onOpen,
  onOrganize,
}: {
  groups: CategoryGroup[];
  needle: string;
  query: string;
  onOpen: (key: string) => void;
  onOrganize: () => void;
}) {
  const sections = groups
    .map((group, index) => ({ group, index, items: filterItems(groupItems(group), needle) }))
    .filter((s) => !needle || s.items.length > 0);

  const matched = sections.reduce((n, s) => n + s.items.length, 0);

  if (needle && sections.length === 0) {
    return <NoMatches query={query} />;
  }

  return (
    <div className="flex flex-col">
      {needle && (
        <p className="pb-3 text-xs tabular-nums text-ink-muted" role="status">
          找到 {matched} 条匹配书签
        </p>
      )}
      {sections.map(({ group, index, items }, i) => {
        const isUntagged = group.id === UNTAGGED_GROUP_ID;
        const count = groupCount(group);
        return (
          <section
            key={group.id}
            className={cx(
              'flex flex-col gap-2.5 border-line-soft pb-5',
              i === 0 ? '' : 'border-t pt-5',
            )}
          >
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <span className="atelier-index w-5 shrink-0 tabular-nums">
                {String(index + 1).padStart(2, '0')}
              </span>
              <GroupMarker group={group} size={15} />
              <h2 className="font-display text-panel font-semibold tracking-tight text-ink">
                {group.name}
              </h2>
              <span className="text-2xs tabular-nums text-ink-muted">
                {needle ? `${items.length} / ${count} 个书签` : `${count} 个书签`}
              </span>
              {isUntagged && (
                <Button
                  size="sm"
                  variant="ghost"
                  iconLeft={<Wand2 size={13} />}
                  onClick={onOrganize}
                >
                  立即整理
                </Button>
              )}
              <button
                type="button"
                onClick={() => onOpen(group.id)}
                aria-label={`查看「${group.name}」分类`}
                className="focus-ring ml-auto inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-2xs text-ink-muted transition-colors duration-150 hover:bg-surface-hover hover:text-ink"
              >
                查看
                <ChevronRight size={12} aria-hidden />
              </button>
            </div>
            {items.length > 0 ? (
              <SiteGrid items={items} />
            ) : (
              <p className="text-xs text-ink-muted">该分类下暂无书签。</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Single category — sub-sections by site (L2)
 * ------------------------------------------------------------------ */

function GroupDetail({
  group,
  needle,
  query,
  onOrganize,
}: {
  group: CategoryGroup;
  needle: string;
  query: string;
  onOrganize: () => void;
}) {
  const isUntagged = group.id === UNTAGGED_GROUP_ID;
  const children = group.children
    .map((child) => ({ ...child, items: filterItems(child.items, needle) }))
    .filter((child) => child.items.length > 0);
  const directItems = filterItems(group.directItems, needle);
  // Bookmarks placed directly at the domain root (flattened single-bookmark
  // sites) are still grouped by their site label — never dumped into a
  // catch-all 「其他」 heading, which read like a classification failure.
  const directSites = bucketBySite(directItems);
  const hasResults =
    children.length > 0 || directItems.length > 0 || directSites.length > 0;

  return (
    <div className="flex flex-col gap-5">
      {isUntagged && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-line bg-sunken-wash px-4 py-3">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-ink-soft">
            这些书签还没有主分类。运行一次「精确分类」，AI 会为每条书签指定唯一归属，确认后即写入。
          </p>
          <Button size="sm" variant="secondary" iconLeft={<Wand2 size={14} />} onClick={onOrganize}>
            立即整理
          </Button>
        </div>
      )}

      {needle && !hasResults ? (
        <NoMatches query={query} />
      ) : (
        <>
          {children.map((child) => (
            <SubSection
              key={child.id}
              title={child.name}
              count={child.items.length}
              colorIndex={child.colorIndex}
              items={child.items}
            />
          ))}
          {directSites.map((site) => (
            <SubSection key={site.name} title={site.name} count={site.items.length} items={site.items} />
          ))}
        </>
      )}
    </div>
  );
}

function SubSection({
  title,
  count,
  items,
  colorIndex,
}: {
  title: string;
  count: number;
  items: Bookmark[];
  colorIndex?: number;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        {colorIndex !== undefined && (
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ ...tagColorVars(colorIndex), background: 'var(--tag-dot)' }}
            aria-hidden
          />
        )}
        <h3 className="font-display text-panel font-semibold tracking-tight text-ink">{title}</h3>
        <span className="text-2xs tabular-nums text-ink-muted">{count}</span>
      </div>
      <SiteGrid items={items} />
    </section>
  );
}

function NoMatches({ query }: { query: string }) {
  return (
    <p className="text-xs text-ink-muted" role="status">
      没有匹配「{query}」的书签，换个关键词试试。
    </p>
  );
}

/* ------------------------------------------------------------------ *
 * Shared: dense favicon-tile grid with a "load more" cap
 * ------------------------------------------------------------------ */

function SiteGrid({ items }: { items: Bookmark[] }) {
  const [expanded, setExpanded] = useState(false);
  const hasMore = items.length > PER_SECTION_LIMIT;
  const visible = expanded ? items : items.slice(0, PER_SECTION_LIMIT);

  if (items.length === 0) return <p className="text-xs text-ink-muted">该分类下暂无书签。</p>;

  return (
    <div>
      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
        {visible.map((b) => (
          <li key={b.id}>
            <NavigationTile bookmark={b} />
          </li>
        ))}
      </ul>

      {hasMore && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="focus-ring inline-flex items-center gap-1 rounded-full border border-line px-3 py-1 text-2xs text-ink-soft transition-colors duration-150 hover:border-line-strong hover:text-ink"
          >
            {expanded ? '收起' : `展开其余 ${items.length - PER_SECTION_LIMIT} 个`}
          </button>
        </div>
      )}
    </div>
  );
}
