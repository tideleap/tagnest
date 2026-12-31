import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { NavLink, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Archive,
  BarChart3,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Folder,
  FolderOpen,
  Inbox,
  LayoutDashboard,
  Layers,
  Lock,
  Rss,
  Settings,
  Sparkles,
  Star,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Tag } from '@shared/types';
import { buildTagTree, subtreeIds, type TreeNode } from '@/components/tags/buildTagTree';
import { cx } from '@/lib/cx';
import { IconButton, Skeleton } from '@/components/ui';
import { isNavGroupCollapsed, useOverlay, useView } from '@/stores/ui';
import { PAGE_META } from '@/lib/pageMeta';
import { useStats, useTags } from '@/hooks/queries';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useVault } from '@/stores/vault';
import { Logo } from '@/components/decor/Logo';

type LabelMode = 'always' | 'never' | 'lg';

const ROW_LAYOUT: Record<LabelMode, string> = {
  always: 'px-2.5',
  never: 'w-9 justify-center',
  lg: 'w-9 justify-center lg:w-auto lg:justify-start lg:px-2.5',
};

const LABEL_VISIBILITY: Record<LabelMode, string> = {
  always: 'flex',
  never: 'hidden',
  lg: 'hidden lg:flex',
};

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  countKey?: 'bookmarks' | 'favorites' | 'archived' | 'trashed' | 'inbox';
  vaultState?: boolean;
}

/** Standalone home link, always pinned above the groups. */
const OVERVIEW: NavItem = { to: '/dashboard', label: PAGE_META.dashboard.label, icon: LayoutDashboard };

/**
 * Semantic grouping of the 16 functional destinations (IA redesign).
 * Each group is collapsible; open/closed state persists in `tagnest.view`.
 * The dynamic tag tree renders as its own group (`tags`) between Library and
 * Organize, since tags are how you browse the library.
 *
 * Labels come from `PAGE_META` so the rail, the document title and the page
 * header eyebrow can never drift apart. Group titles are Chinese-only — the
 * old bilingual `书签库 / Library` doubled the rail's visual noise without
 * adding a wayfinding cue.
 */
interface NavGroupDef {
  id: string;
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroupDef[] = [
  {
    id: 'library',
    title: '书签库',
    items: [
      { to: '/library/all', label: PAGE_META.libraryAll.label, icon: Layers, countKey: 'bookmarks' },
      { to: '/library/inbox', label: PAGE_META.libraryInbox.label, icon: Inbox, countKey: 'inbox' },
      { to: '/library/favorites', label: PAGE_META.libraryFavorites.label, icon: Star, countKey: 'favorites' },
      { to: '/library/archive', label: PAGE_META.libraryArchive.label, icon: Archive, countKey: 'archived' },
      { to: '/library/trash', label: PAGE_META.libraryTrash.label, icon: Trash2, countKey: 'trashed' },
    ],
  },
  {
    id: 'organize',
    title: '整理',
    items: [
      { to: '/organize', label: PAGE_META.organize.label, icon: Sparkles },
      { to: '/tags', label: PAGE_META.tags.label, icon: TagIcon },
      { to: '/collections', label: PAGE_META.collections.label, icon: Folder },
      { to: '/tab-groups', label: PAGE_META.tabGroups.label, icon: FolderOpen },
    ],
  },
  {
    id: 'insights',
    title: '洞察',
    items: [
      { to: '/timeline', label: PAGE_META.timeline.label, icon: CalendarClock },
      { to: '/report', label: PAGE_META.report.label, icon: BarChart3 },
      { to: '/feeds', label: PAGE_META.feeds.label, icon: Rss },
    ],
  },
  {
    id: 'system',
    title: '系统',
    items: [
      { to: '/import', label: PAGE_META.import.label, icon: Download },
      { to: '/private', label: PAGE_META.private.label, icon: Lock, vaultState: true },
      { to: '/settings', label: PAGE_META.settings.label, icon: Settings },
    ],
  },
];

/** Flat list of every destination — used by the icon-only collapsed rail. */
const ALL_ITEMS: NavItem[] = [OVERVIEW, ...NAV_GROUPS.flatMap((g) => g.items)];

function NavRow({
  item,
  count,
  trailing,
  mode,
  tall,
  onNavigate,
}: {
  item: NavItem;
  count?: number;
  trailing?: ReactNode;
  mode: LabelMode;
  /** Drawer mode: bump the row to a 44px touch target (Apple HIG minimum). */
  tall?: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.to === '/tags'}
      onClick={onNavigate}
      title={item.label}
      className={({ isActive }) => cx('nav-row', ROW_LAYOUT[mode], tall && 'h-11', isActive && 'is-active')}
    >
      <span className="nav-row__bar" aria-hidden />
      <Icon size={17} className="nav-row__icon shrink-0" aria-hidden />
      <span className={cx('min-w-0 flex-1 items-center truncate', LABEL_VISIBILITY[mode])}>
        {item.label}
      </span>
      {count !== undefined && count > 0 && (
        <span className={cx('shrink-0 items-center text-xs tabular-nums text-ink-soft', LABEL_VISIBILITY[mode])}>
          {count > 999 ? '999+' : count}
        </span>
      )}
      {trailing && <span className={cx('shrink-0 items-center', LABEL_VISIBILITY[mode])}>{trailing}</span>}
    </NavLink>
  );
}

/**
 * Collapsible semantic group. The header doubles as the toggle; when folded
 * it shows how many destinations live inside so nothing feels lost.
 * `aria-expanded` + `aria-controls` keep screen readers in the loop.
 */
function CollapsibleGroup({
  id,
  title,
  count,
  collapsed,
  onToggle,
  tall,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  collapsed: boolean;
  onToggle: () => void;
  tall?: boolean;
  children: ReactNode;
}) {
  const bodyId = `nav-group-${id}`;
  return (
    <section>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-controls={bodyId}
        className={cx(
          'focus-ring flex w-full items-center gap-1.5 rounded-md px-2.5 text-left transition-colors hover:bg-surface-hover',
          tall ? 'h-9' : 'h-7',
        )}
      >
        <ChevronRight
          size={12}
          className={cx('shrink-0 text-ink-faint transition-transform duration-200', !collapsed && 'rotate-90')}
          aria-hidden
        />
        <span className="nav-section min-w-0 flex-1 truncate">{title}</span>
        {collapsed && count !== undefined && count > 0 && (
          <span className="shrink-0 text-xs tabular-nums text-ink-soft">{count}</span>
        )}
      </button>
      {!collapsed && (
        <ul id={bodyId} className="mt-1 flex flex-col gap-1">
          {children}
        </ul>
      )}
    </section>
  );
}

function SidebarContent({
  mode,
  variant = 'rail',
  onNavigate,
}: {
  mode: LabelMode;
  /**
   * `rail`  — desktop: fixed primary + secondary blocks, only the tag tree
   *           scrolls (the classic three-zone rail).
   * `drawer` — phone: ONE scrollable column (primary → tags → secondary).
   *           The rail layout collapses on small screens — the two fixed
   *           zones eat all the height and the middle scroll region gets
   *           squeezed to 0px, leaving nothing scrollable. A single scroll
   *           container is the only layout that always works.
   */
  variant?: 'rail' | 'drawer';
  onNavigate?: () => void;
}) {
  const { data: stats } = useStats();
  const { data: tags, isLoading: tagsLoading } = useTags();
  const vaultStatus = useVault((s) => s.status);
  const bootstrapVault = useVault((s) => s.bootstrap);
  useEffect(() => {
    void bootstrapVault();
  }, [bootstrapVault]);

  const counts: Record<string, number | undefined> = {
    // `inbox` is the exact inbox-scope count (live, unarchived, untagged);
    // `untagged` is only a fallback for older cached stats payloads.
    inbox: stats?.inbox ?? stats?.untagged,
    bookmarks: stats?.bookmarks,
    favorites: stats?.favorites,
    archived: stats?.archived,
    trashed: stats?.trashed,
  };

  const navigate = useNavigate();
  const [params] = useSearchParams();
  const activeTagIds = useMemo(
    () =>
      (params.get('tagIds') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [params],
  );

  const toggleTag = (id: string) => {
    const sub = subtreeIds(tags ?? [], id);
    const allActive = sub.every((sid) => activeTagIds.includes(sid));
    const nextTagIds = allActive
      ? activeTagIds.filter((t) => !sub.includes(t))
      : Array.from(new Set([...activeTagIds, ...sub]));
    const next = new URLSearchParams(params);
    if (nextTagIds.length > 0) next.set('tagIds', nextTagIds.join(','));
    else next.delete('tagIds');
    navigate(`/library/all?${next.toString()}`, { replace: true });
    onNavigate?.();
  };

  const isDrawer = variant === 'drawer';
  const tall = isDrawer;

  // `mode='lg'` hides row labels below the lg breakpoint (the rail narrows to
  // 64px there). Group headers are text, so they must go too — fall back to
  // the flat icon list in that band.
  const isLg = useMediaQuery('(min-width: 1024px)');

  const navGroups = useView((s) => s.navGroups);
  const toggleNavGroup = useView((s) => s.toggleNavGroup);

  const renderRow = (item: NavItem) => (
    <li key={item.to}>
      <NavRow
        item={item}
        count={item.countKey ? counts[item.countKey] : undefined}
        trailing={
          item.vaultState && vaultStatus === 'unlocked' ? (
            <span title="保险库已解锁" aria-label="保险库已解锁" className="block h-1.5 w-1.5 rounded-full bg-brand-accent" />
          ) : undefined
        }
        mode={mode}
        tall={tall}
        onNavigate={onNavigate}
      />
    </li>
  );

  // Icon-only rail: a flat list, no group headers (they would not fit in
  // 64px). Applies to the collapsed rail (`never`) and the md–lg band where
  // labels are hidden. Tooltips carry the labels.
  if (mode === 'never' || (mode === 'lg' && !isLg)) {
    return (
      <nav aria-label="书签分区" className="flex h-full flex-col gap-1 overflow-y-auto px-2.5 py-3 scrollbar-slim">
        {ALL_ITEMS.map(renderRow)}
      </nav>
    );
  }

  const tagsCollapsed = isNavGroupCollapsed(navGroups, 'tags');
  const tagCount = (tags ?? []).length;

  const tagsGroup = (
    <CollapsibleGroup
      id="tags"
      title="按标签浏览"
      count={tagCount}
      collapsed={tagsCollapsed}
      onToggle={() => toggleNavGroup('tags')}
      tall={tall}
    >
      {tagsLoading ? (
        <li className="flex flex-col gap-1.5 px-2.5 py-1">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-5 w-16" />
          <Skeleton className="h-5 w-20" />
        </li>
      ) : tagCount === 0 ? (
        <li className="px-2.5 text-xs leading-relaxed text-ink-muted">还没有标签。给书签打上标签后会出现在这里。</li>
      ) : (
        <li>
          <TagTree tags={tags ?? []} activeTagIds={activeTagIds} onToggle={toggleTag} tall={tall} />
        </li>
      )}
    </CollapsibleGroup>
  );

  // Interleave: library → tags → organize → insights → system.
  const libraryGroup = NAV_GROUPS[0];
  const restGroups = NAV_GROUPS.slice(1);

  const renderNavGroup = (group: NavGroupDef) => (
    <CollapsibleGroup
      key={group.id}
      id={group.id}
      title={group.title}
      count={group.items.length}
      collapsed={isNavGroupCollapsed(navGroups, group.id)}
      onToggle={() => toggleNavGroup(group.id)}
      tall={tall}
    >
      {group.items.map(renderRow)}
    </CollapsibleGroup>
  );

  const overviewRow = (
    <div className="mb-3">
      <ul className="flex flex-col gap-1">{renderRow(OVERVIEW)}</ul>
    </div>
  );

  if (isDrawer) {
    // Phone drawer: the <nav> itself is the single scroll container, so the
    // whole column always scrolls — no zone can be squeezed out.
    // overscroll-contain stops the scroll chaining into the page behind the
    // scrim.
    return (
      <nav
        aria-label="书签分区"
        className="flex h-full flex-col overflow-y-auto overscroll-contain px-2.5 py-3 scrollbar-slim"
      >
        {overviewRow}
        {renderNavGroup(libraryGroup)}
        <div className="mt-4">{tagsGroup}</div>
        {restGroups.map((group, i) => (
          <div key={group.id} className={cx('mt-4', i === 0 && 'border-t border-line-soft pt-3')}>
            {renderNavGroup(group)}
          </div>
        ))}
      </nav>
    );
  }

  // Desktop rail: overview pinned on top, groups below. The whole column
  // scrolls when it overflows (the rail is narrow enough that a nested
  // scroll zone would feel cramped).
  return (
    <nav aria-label="书签分区" className="flex h-full flex-col overflow-y-auto px-2.5 py-3 scrollbar-slim">
      {overviewRow}
      {renderNavGroup(libraryGroup)}
      <div className="mt-4">{tagsGroup}</div>
      {restGroups.map((group, i) => (
        <Fragment key={group.id}>
          <div className={cx('mt-4', i === 0 && 'border-t border-line-soft pt-3')}>
            {renderNavGroup(group)}
          </div>
        </Fragment>
      ))}
    </nav>
  );
}

function TagTree({
  tags,
  activeTagIds,
  onToggle,
  tall,
}: {
  tags: Tag[];
  activeTagIds: string[];
  onToggle: (id: string) => void;
  /** Drawer mode: roomier rows for touch. */
  tall?: boolean;
}) {
  const tree = useMemo(() => buildTagTree(tags), [tags]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || tree.length === 0) return;
    seeded.current = true;
    setExpanded(new Set(tree.slice(0, 5).map((t) => t.id)));
  }, [tree]);

  if (tree.length === 0) return <p className="px-2.5 text-xs leading-relaxed text-ink-muted">还没有可归类的标签。</p>;

  return (
    <ul className="flex flex-col gap-0.5 px-1">
      {tree.map((top) => (
        <TreeNodeRow
          key={top.id}
          node={top}
          depth={0}
          expanded={expanded}
          tall={tall}
          onToggleExpand={(id) =>
            setExpanded((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            })
          }
          activeTagIds={activeTagIds}
          onToggleTag={onToggle}
        />
      ))}
    </ul>
  );
}

function TreeNodeRow({
  node,
  depth,
  expanded,
  onToggleExpand,
  activeTagIds,
  onToggleTag,
  tall,
}: {
  node: TreeNode;
  depth: number;
  expanded: Set<string>;
  onToggleExpand: (id: string) => void;
  activeTagIds: string[];
  onToggleTag: (id: string) => void;
  tall?: boolean;
}) {
  const hasChildren = node.children.length > 0;
  const isOpen = expanded.has(node.id);
  const active = activeTagIds.includes(node.id);
  const indent = depth * 12;

  return (
    <li className="flex flex-col">
      <div
        className={cx(
          'group flex w-full items-center gap-1 rounded-md pr-1.5 text-left transition-colors',
          tall ? 'py-2 text-xs' : 'py-1 text-2xs',
          active ? 'bg-brand-soft text-brand-ink' : 'text-ink-soft hover:bg-surface-hover hover:text-ink',
        )}
        style={{ paddingLeft: `${8 + indent}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggleExpand(node.id)}
            className={cx(
              'focus-ring shrink-0 rounded-xs text-ink-faint transition-colors hover:bg-surface-hover hover:text-ink',
              tall ? 'p-1.5' : 'p-0.5',
            )}
            aria-label={isOpen ? '收起' : '展开'}
          >
            {isOpen ? <ChevronDown size={tall ? 14 : 12} /> : <ChevronRight size={tall ? 14 : 12} />}
          </button>
        ) : (
          <span className={tall ? 'w-6' : 'w-5'} />
        )}
        <button
          type="button"
          onClick={() => onToggleTag(node.id)}
          className={cx('focus-ring min-w-0 flex-1 truncate text-left', active ? 'text-brand-ink' : 'text-ink-soft group-hover:text-ink')}
        >
          {node.name}
        </button>
        <button
          type="button"
          onClick={() => onToggleTag(node.id)}
          className={cx('focus-ring shrink-0 tabular-nums', active ? 'text-brand-ink' : 'text-ink-muted group-hover:text-ink-soft')}
        >
          {node.count}
        </button>
      </div>
      {hasChildren && isOpen && (
        <ul className="flex flex-col gap-0.5">
          {node.children.map((child) => (
            <TreeNodeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              onToggleExpand={onToggleExpand}
              activeTagIds={activeTagIds}
              onToggleTag={onToggleTag}
              tall={tall}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

function BrandMark({ mode }: { mode: LabelMode }) {
  const size = mode === 'lg' ? 44 : 32;
  return (
    <span className="flex items-center gap-2.5 overflow-hidden">
      <span className="logo-breathe grow-0">
        <Logo size={size} />
      </span>
      <span className={cx('truncate text-xl atelier-wordmark text-ink', LABEL_VISIBILITY[mode])}>TagNest</span>
    </span>
  );
}

export function Sidebar() {
  const collapsed = useView((s) => s.sidebarCollapsed);
  const toggle = useView((s) => s.toggleSidebar);
  const mobileOpen = useOverlay((s) => s.mobileNavOpen);
  const setMobileOpen = useOverlay((s) => s.setMobileNavOpen);
  const location = useLocation();

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname, setMobileOpen]);

  // While the drawer is open: lock body scroll (the page behind must not
  // scroll) and close on Escape.
  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [mobileOpen, setMobileOpen]);

  const desktopMode: LabelMode = collapsed ? 'never' : 'lg';

  return (
    <>
      <aside
        className={cx(
          'glass fixed inset-y-0 left-0 z-30 hidden flex-col md:flex',
          'm-3 mb-3 rounded-xl shadow-float',
          'transition-[width] duration-200',
          collapsed ? 'w-16' : 'w-16 lg:w-64',
        )}
      >
        <div className="flex h-16 shrink-0 items-center px-3">
          <BrandMark mode={desktopMode} />
        </div>

        <div className="min-h-0 flex-1 pb-1">
          <SidebarContent mode={desktopMode} />
        </div>

        <div className="hidden shrink-0 p-2.5 pt-1 lg:block">
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
            className="chrome-btn focus-ring-round w-full"
          >
            {collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
          </button>
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="导航菜单">
          <div className="anim-fade absolute inset-0 bg-scrim-soft backdrop-blur-[2px]" onClick={() => setMobileOpen(false)} aria-hidden />
          <aside className="anim-drawer-in absolute inset-y-0 left-0 flex w-[18rem] max-w-[85vw] flex-col bg-surface shadow-modal">
            <div className="flex h-16 shrink-0 items-center justify-between border-b border-line-soft px-3">
              <BrandMark mode="always" />
              <IconButton label="关闭导航" icon={<X size={16} />} onClick={() => setMobileOpen(false)} />
            </div>
            {/* The drawer body is ONE scroll container — see SidebarContent
                `variant="drawer"`. min-h-0 lets the nav shrink below its
                content height so overflow-y-auto actually scrolls. */}
            <div className="min-h-0 flex-1">
              <SidebarContent mode="always" variant="drawer" onNavigate={() => setMobileOpen(false)} />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
