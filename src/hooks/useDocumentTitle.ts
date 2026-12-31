import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/** Brand suffix used across every page title. */
export const APP_TITLE = 'TagNest';

/** Library scope slugs → human title (matches LibraryPage's SCOPE_META). */
const SCOPE_TITLES: Record<string, string> = {
  inbox: '收件箱',
  all: '全部书签',
  favorites: '收藏',
  archive: '归档',
  trash: '回收站',
};

/** Top-level app sections inside AppLayout. */
const SECTION_TITLES: Record<string, string> = {
  dashboard: '概览',
  organize: 'AI 整理',
  tags: '标签',
  import: '导入书签',
  feeds: 'RSS 订阅',
  'tab-groups': '标签组',
  collections: '集合',
  timeline: '时间线',
  report: '统计报告',
  private: '私密保险库',
  settings: '设置',
};

/** Search terms in the title are clipped so tabs stay readable. */
const MAX_QUERY_IN_TITLE = 24;

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Pure route → document-title mapping (exported for tests).
 *
 * Returns `null` for routes whose title is owned by the page itself — public
 * share pages (`/s/:slug`) only know their real title after the share loads,
 * so they set it through `useDocumentTitle` instead of being overwritten here.
 */
export function titleForLocation(pathname: string, search: string): string | null {
  const segments = pathname.split('/').filter(Boolean);
  const root = segments[0] ?? '';
  if (root === 's') return null;
  if (!root) return APP_TITLE;
  if (root === 'signin') return `登录 · ${APP_TITLE}`;
  if (root === 'signup') return `注册 · ${APP_TITLE}`;
  if (root === 'share-target') return `分享到 ${APP_TITLE}`;

  if (root === 'library') {
    const scope = SCOPE_TITLES[segments[1] ?? 'all'] ?? '书签';
    const params = new URLSearchParams(search);
    const q = (params.get('q') ?? '').trim();
    if (q) return `搜索「${clip(q, MAX_QUERY_IN_TITLE)}」 · ${APP_TITLE}`;
    if ((params.get('tagIds') ?? '').trim()) return `标签筛选 · ${scope} · ${APP_TITLE}`;
    return `${scope} · ${APP_TITLE}`;
  }

  const section = SECTION_TITLES[root];
  if (section) return `${section} · ${APP_TITLE}`;
  return APP_TITLE;
}

/**
 * Keeps `document.title` in step with the current route.
 *
 * Mount once inside the router (App does). Without this every tab in a
 * multi-tab window reads "TagNest", which makes a bookmark manager's own tabs
 * impossible to tell apart.
 */
export function useRouteDocumentTitle(): void {
  const { pathname, search } = useLocation();
  useEffect(() => {
    const title = titleForLocation(pathname, search);
    if (title !== null) document.title = title;
  }, [pathname, search]);
}

/**
 * Page-owned title (e.g. a public share page once its share loads). Passing
 * null/undefined leaves the current title untouched.
 */
export function useDocumentTitle(title: string | null | undefined): void {
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}
