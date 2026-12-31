import { Link, useLocation } from 'react-router-dom';
import { Layers, LayoutDashboard, Plus, Sparkles, Tag as TagIcon } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cx } from '@/lib/cx';
import { useOverlay } from '@/stores/ui';

/**
 * The four destinations a phone user reaches for daily: home (the task
 * queue), the library, AI organise, and tags. The old bar spent two of its
 * four slots on 收件箱 + 收藏 — both are one tap away from the library page's
 * scope switcher and the home queue — while AI 整理, the core value of the
 * product, had no mobile entry point at all.
 *
 * `matchPrefix` keeps a tab lit for its whole section (e.g. 书签 stays active
 * on `/library/inbox`), which plain NavLink path matching would not do.
 */
const TABS: { to: string; label: string; icon: LucideIcon; matchPrefix?: string }[] = [
  { to: '/dashboard', label: '概览', icon: LayoutDashboard },
  { to: '/library/all', label: '书签', icon: Layers, matchPrefix: '/library/' },
  { to: '/organize', label: '整理', icon: Sparkles, matchPrefix: '/organize' },
  { to: '/tags', label: '标签', icon: TagIcon },
];

/**
 * Phone-only bottom navigation.
 *
 * The add button sits in the middle because that is where a thumb naturally
 * rests, and adding is the action people repeat most.
 *
 * Rendering notes (scroll artifacts on phones):
 *  - Solid bg-surface + shadow-overlay instead of .glass: backdrop-filter
 *    forces the compositor to resample the scrolling background every frame,
 *    which smears/flickers the icons on mobile Chrome and Safari mid-scroll.
 *    The opaque surface is deliberate (audit §6 decision 13, option b) and the
 *    element is a floating bar, not a card — so no glass token applies here.
 *  - min-h-14 instead of h-14: the iPhone home-indicator safe area is added
 *    INSIDE the bar by pad-safe-b, and a fixed height would crush the
 *    icon+label stack on devices with a 34px inset.
 *  - transform-gpu: own compositor layer so the bar never repaints together
 *    with the scrolling page (no tearing while fling-scrolling).
 */
export function MobileTabBar() {
  const setQuickAddOpen = useOverlay((s) => s.setQuickAddOpen);

  return (
    <nav
      aria-label="快捷导航"
      className="pad-safe-b fixed inset-x-3 bottom-3 z-30 flex min-h-14 items-stretch rounded-2xl bg-surface shadow-overlay transform-gpu md:hidden"
    >
      {TABS.slice(0, 2).map((tab) => (
        <TabLink key={tab.to} {...tab} />
      ))}

      <div className="flex shrink-0 items-center justify-center px-1">
        <button
          type="button"
          onClick={() => setQuickAddOpen(true)}
          aria-label="添加书签"
          className="brand-grad focus-ring-round flex h-11 w-11 items-center justify-center rounded-full text-on-brand shadow-glow transition-transform duration-150 ease-out-soft active:scale-95"
        >
          <Plus size={20} />
        </button>
      </div>

      {TABS.slice(2).map((tab) => (
        <TabLink key={tab.to} {...tab} />
      ))}
    </nav>
  );
}

function TabLink({
  to,
  label,
  icon: Icon,
  matchPrefix,
}: {
  to: string;
  label: string;
  icon: LucideIcon;
  matchPrefix?: string;
}) {
  const { pathname } = useLocation();
  const active = pathname === to || (matchPrefix ? pathname.startsWith(matchPrefix) : false);
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'flex flex-1 flex-col items-center justify-center gap-0.5 text-2xs font-medium transition-colors',
        active ? 'text-brand-ink' : 'text-ink-muted',
      )}
    >
      <Icon size={19} strokeWidth={active ? 2.3 : 1.9} aria-hidden />
      <span>{label}</span>
    </Link>
  );
}
