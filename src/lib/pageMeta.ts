import type { BookmarkScope } from '@shared/types';

/**
 * Page metadata — the single source of truth for the information architecture.
 *
 * Every destination in the sidebar maps to exactly one entry here:
 *  - `section`  the sidebar group it belongs to; page headers use it as the
 *               eyebrow so a page always says which part of the IA you are in.
 *  - `index`    its position in the global page order (`NN / 16`), rendered
 *               top-right on the header and mirrored by the sidebar order.
 *  - `label`    the human name shown in navigation and document titles.
 *
 * Keeping the order, the section label and the header copy in one table is
 * what makes the nav and the pages agree; previously each page hard-coded its
 * own eyebrow (`整理分类`, `数据进出`, `自动收集`…) and a hand-maintained
 * `NN / 16` that had gaps (01, 08, 16 were missing).
 */
export type PageSection = '概览' | '书签库' | '整理' | '洞察' | '系统';

export interface PageMeta {
  section: PageSection;
  /** Zero-padded ordinal + total, e.g. `"03 / 16"`. */
  index: string;
  label: string;
}

/** Number of navigable destinations — mirrored in the `NN / 16` index. */
export const PAGE_TOTAL = 16;

function meta(section: PageSection, position: number, label: string): PageMeta {
  return { section, index: `${String(position).padStart(2, '0')} / ${PAGE_TOTAL}`, label };
}

export const PAGE_META = {
  dashboard: meta('概览', 1, '概览'),
  libraryAll: meta('书签库', 2, '全部书签'),
  libraryInbox: meta('书签库', 3, '收件箱'),
  libraryFavorites: meta('书签库', 4, '收藏'),
  libraryArchive: meta('书签库', 5, '归档'),
  libraryTrash: meta('书签库', 6, '回收站'),
  organize: meta('整理', 7, 'AI 整理'),
  tags: meta('整理', 8, '标签'),
  collections: meta('整理', 9, '集合'),
  tabGroups: meta('整理', 10, '标签页组'),
  timeline: meta('洞察', 11, '时间线'),
  report: meta('洞察', 12, '报告'),
  feeds: meta('洞察', 13, 'RSS 订阅'),
  private: meta('系统', 14, '私密保险库'),
  import: meta('系统', 15, '导入导出'),
  settings: meta('系统', 16, '设置'),
} as const satisfies Record<string, PageMeta>;

export type PageKey = keyof typeof PAGE_META;

/** Library scopes map 1:1 onto the five 书签库 destinations. */
export const SCOPE_PAGE_KEY: Record<BookmarkScope, PageKey> = {
  all: 'libraryAll',
  inbox: 'libraryInbox',
  favorites: 'libraryFavorites',
  archive: 'libraryArchive',
  trash: 'libraryTrash',
};
