import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Bookmark, Tag } from '@shared/types';

// CategoryView streams primary-category placements via an infinite query.
// Stub it so tests can inject placements without a network.
const { mockCategoryWriteback } = vi.hoisted(() => ({
  mockCategoryWriteback: vi.fn(),
}));

vi.mock('@/hooks/queries/category', () => ({
  useCategoryWriteback: () => mockCategoryWriteback(),
}));

vi.mock('@/hooks/queries', async () => {
  const actual = await vi.importActual<typeof import('@/hooks/queries')>('@/hooks/queries');
  return {
    ...actual,
    useRecordVisit: () => ({ mutate: vi.fn() }),
    useToggleFavorite: () => ({ mutate: vi.fn() }),
  };
});

import { CategoryView } from './CategoryView';

const EMPTY_WRITEBACK = {
  data: {
    pages: [
      {
        items: [] as { bookmarkId: string; url: string; title: string; categoryPath: string[] | null }[],
        nextCursor: null,
        total: 0,
      },
    ],
  },
  hasNextPage: false,
  isFetchingNextPage: false,
  fetchNextPage: vi.fn(),
};

function tag(partial: Partial<Tag> & Pick<Tag, 'id' | 'name'>): Tag {
  return {
    parentId: null,
    colorIndex: 0,
    count: 0,
    sortOrder: 0,
    isPrivate: false,
    createdAt: '2026-01-01T00:00:00Z',
    ...partial,
  };
}

const CATEGORY_TAGS: Tag[] = [
  tag({ id: 't-tech', name: '技术', colorIndex: 0 }),
  tag({ id: 't-gh', name: 'GitHub', parentId: 't-tech', colorIndex: 1 }),
  tag({ id: 't-design', name: '设计', colorIndex: 2 }),
  tag({ id: 't-figma', name: 'Figma', parentId: 't-design', colorIndex: 3 }),
];

function bookmark(partial: Partial<Bookmark> & Pick<Bookmark, 'id' | 'url'>): Bookmark {
  return {
    title: '',
    description: null,
    faviconUrl: null,
    coverUrl: null,
    snapshotKey: null,
    snapshotKeys: [],
    note: null,
    aiSummary: null,
    isFavorite: false,
    isArchived: false,
    visitCount: 0,
    lastVisitedAt: null,
    manualOrder: 0,
    tags: [],
    createdAt: '2026-08-01T10:00:00Z',
    updatedAt: '2026-08-01T10:00:00Z',
    deletedAt: null,
    ...partial,
  };
}

const CATEGORIZED_BOOKMARKS: Bookmark[] = [
  bookmark({ id: 'b1', url: 'https://github.com', title: 'GitHub', visitCount: 5 }),
  bookmark({ id: 'b2', url: 'https://example.com', title: 'Example Site', visitCount: 2 }),
  bookmark({ id: 'b3', url: 'https://www.bbc.com/news', title: '英国广播公司', visitCount: 1 }),
  bookmark({ id: 'b4', url: 'https://figma.com', title: 'Figma', visitCount: 3 }),
];

const CATEGORIZED_PATHS: Record<string, string[]> = {
  b1: ['技术', 'GitHub'],
  b2: ['技术', 'GitHub'],
  b3: ['技术'],
  b4: ['设计', 'Figma'],
};

function setPlacements(paths: Record<string, string[]> = CATEGORIZED_PATHS, bookmarks = CATEGORIZED_BOOKMARKS) {
  const items = Object.entries(paths).map(([bookmarkId, categoryPath]) => {
    const b = bookmarks.find((x) => x.id === bookmarkId)!;
    return { bookmarkId, url: b.url, title: b.title ?? '', categoryPath };
  });
  mockCategoryWriteback.mockReturnValue({
    data: { pages: [{ items, nextCursor: null, total: items.length }] },
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
  });
}

function renderView(bookmarks: Bookmark[], tags: Tag[]) {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<CategoryView bookmarks={bookmarks} tags={tags} />} />
          <Route path="/organize" element={<div>ORGANIZE_PAGE</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function rail() {
  return screen.getByRole('navigation', { name: '分类目录' });
}

beforeEach(() => {
  localStorage.clear();
  mockCategoryWriteback.mockReturnValue(EMPTY_WRITEBACK);
});

describe('CategoryView · 目录结构与计数', () => {
  it('左侧分类目录列出全部与各分类的计数', () => {
    setPlacements();
    renderView(CATEGORIZED_BOOKMARKS, CATEGORY_TAGS);

    const nav = rail();
    const all = within(nav).getByRole('button', { name: /^全部/ });
    expect(all).toHaveTextContent('4');

    const tech = within(nav).getByRole('button', { name: /技术/ });
    expect(tech).toHaveTextContent('3');

    const design = within(nav).getByRole('button', { name: /设计/ });
    expect(design).toHaveTextContent('1');

    // The old portal chrome (greeting hero / hot ranking / quick access) is gone.
    expect(screen.queryByText(/^(早上好|中午好|下午好|晚上好|深夜好)$/)).not.toBeInTheDocument();
    expect(screen.queryByText('全网热搜榜')).not.toBeInTheDocument();
    expect(screen.queryByText('常用 / 最近访问')).not.toBeInTheDocument();
  });

  it('「全部」视图按分类分段，并显示编号、名称与书签网格', () => {
    setPlacements();
    renderView(CATEGORIZED_BOOKMARKS, CATEGORY_TAGS);

    expect(screen.getByRole('heading', { level: 2, name: '分类总览' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '技术' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '设计' })).toBeInTheDocument();
    // 4 bookmarks → 4 tiles, each an anchor.
    expect(screen.getAllByRole('link')).toHaveLength(4);
  });
});

describe('CategoryView · 分类切换与站点分组', () => {
  it('点击分类目录切换到单分类视图，并按二级站点分段', async () => {
    const user = userEvent.setup();
    setPlacements();
    renderView(CATEGORIZED_BOOKMARKS, CATEGORY_TAGS);

    await user.click(within(rail()).getByRole('button', { name: /技术/ }));

    expect(screen.getByRole('heading', { level: 2, name: '技术' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'GitHub' })).toBeInTheDocument();
    // Direct (flattened) bookmarks are labelled by their site — never 其他.
    expect(screen.getByRole('heading', { level: 3, name: 'Bbc' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3, name: '其他' })).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText('在「技术」中搜索')).toBeInTheDocument();
    // 2 GitHub items + 1 direct item.
    expect(screen.getAllByRole('link')).toHaveLength(3);
  });

  it('「全部」视图中的「查看」按钮可进入对应分类', async () => {
    const user = userEvent.setup();
    setPlacements();
    renderView(CATEGORIZED_BOOKMARKS, CATEGORY_TAGS);

    await user.click(screen.getByRole('button', { name: '查看「设计」分类' }));

    expect(screen.getByRole('heading', { level: 2, name: '设计' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Figma' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('在「设计」中搜索')).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});

describe('CategoryView · 分类内搜索', () => {
  async function openTechTab() {
    setPlacements();
    const user = userEvent.setup();
    renderView(CATEGORIZED_BOOKMARKS, CATEGORY_TAGS);
    await user.click(within(rail()).getByRole('button', { name: /技术/ }));
    return user;
  }

  it('按标题 / 网址 / 域名过滤且不区分大小写', async () => {
    const user = await openTechTab();
    const search = screen.getByPlaceholderText('在「技术」中搜索');

    await user.type(search, 'github');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link')).toHaveTextContent('GitHub');

    await user.clear(search);
    await user.type(search, 'EXAMPLE');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link')).toHaveTextContent('Example Site');

    // host/url «bbc» is searchable even though the title is Chinese.
    await user.clear(search);
    await user.type(search, 'bbc');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link')).toHaveTextContent('英国广播公司');
  });

  it('无匹配时显示空状态文案，清空后恢复全部', async () => {
    const user = await openTechTab();
    const search = screen.getByPlaceholderText('在「技术」中搜索');

    await user.type(search, 'zzzzz');
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByText('没有匹配「zzzzz」的书签，换个关键词试试。')).toBeInTheDocument();

    await user.clear(search);
    expect(screen.getAllByRole('link')).toHaveLength(3);
  });
});

describe('CategoryView · 全部视图搜索', () => {
  it('跨分类过滤并隐藏无命中的分类', async () => {
    const user = userEvent.setup();
    setPlacements();
    renderView(CATEGORIZED_BOOKMARKS, CATEGORY_TAGS);

    await user.type(screen.getByPlaceholderText('搜索全部书签'), 'github');

    expect(screen.getByRole('status')).toHaveTextContent('找到 1 条匹配书签');
    expect(screen.getByRole('heading', { level: 2, name: '技术' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2, name: '设计' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);

    await user.clear(screen.getByPlaceholderText('搜索全部书签'));
    expect(screen.getByRole('heading', { level: 2, name: '设计' })).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(4);
  });

  it('无匹配时显示提示', async () => {
    const user = userEvent.setup();
    setPlacements();
    renderView(CATEGORIZED_BOOKMARKS, CATEGORY_TAGS);

    await user.type(screen.getByPlaceholderText('搜索全部书签'), 'nomatch');
    expect(screen.getByText('没有匹配「nomatch」的书签，换个关键词试试。')).toBeInTheDocument();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });
});

describe('CategoryView · 未分类与整理入口', () => {
  it('「其他」分组有书签时提供就地重新整理入口', () => {
    const tags = [...CATEGORY_TAGS, tag({ id: 't-other', name: '其他', colorIndex: 4 })];
    setPlacements({ ...CATEGORIZED_PATHS, b4: ['其他'] }, CATEGORIZED_BOOKMARKS);
    renderView(CATEGORIZED_BOOKMARKS, tags);

    expect(screen.getByText(/「其他」中还有 1 条书签/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /重新整理其他/ })).toBeInTheDocument();
  });

  it('未分类分组展示整理引导，点击「立即整理」进入分类整理', async () => {
    const user = userEvent.setup();
    // No writeback placements → every bookmark lands in 未分类.
    renderView(CATEGORIZED_BOOKMARKS, CATEGORY_TAGS);

    expect(screen.getByRole('heading', { level: 2, name: '未分类' })).toBeInTheDocument();
    expect(within(rail()).getByRole('button', { name: /未分类/ })).toHaveTextContent('4');

    await user.click(screen.getByRole('button', { name: '立即整理' }));
    expect(screen.getByText('ORGANIZE_PAGE')).toBeInTheDocument();
  });

  it('打开未分类分类时显示引导说明，并按站点自动分桶', async () => {
    const user = userEvent.setup();
    renderView(CATEGORIZED_BOOKMARKS, CATEGORY_TAGS);

    await user.click(within(rail()).getByRole('button', { name: /未分类/ }));

    expect(
      screen.getByText(/这些书签还没有主分类。运行一次「精确分类」/),
    ).toBeInTheDocument();
    // Untagged bookmarks derive the same deterministic site folder label.
    expect(screen.getByRole('heading', { level: 3, name: 'GitHub' })).toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(4);
  });

  it('同一站点的未分类书签归入同一个站点分组', async () => {
    const user = userEvent.setup();
    const bookmarks = [
      bookmark({ id: 'g1', url: 'https://github.com/a', title: 'Repo A' }),
      bookmark({ id: 'g2', url: 'https://github.com/b', title: 'Repo B' }),
      bookmark({ id: 'x1', url: 'https://example.com', title: 'Example' }),
    ];
    renderView(bookmarks, []);
    await user.click(within(rail()).getByRole('button', { name: /未分类/ }));

    const ghSection = screen.getByRole('heading', { level: 3, name: 'GitHub' }).closest('section')!;
    expect(within(ghSection).getAllByRole('link')).toHaveLength(2);
  });

  it('没有任何书签时显示空状态', async () => {
    const user = userEvent.setup();
    renderView([], []);

    expect(screen.getByRole('heading', { level: 2, name: '还没有可浏览的分类' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '立即整理' }));
    expect(screen.getByText('ORGANIZE_PAGE')).toBeInTheDocument();
  });
});

describe('CategoryView · 分段展开', () => {
  it('每段最多展示 18 个磁贴，可展开其余并收起', async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 20 }, (_, i) =>
      bookmark({ id: `b-${i}`, url: `https://site-${i}.example.com`, title: `Site ${i}` }),
    );
    renderView(many, []);

    expect(screen.getAllByRole('link')).toHaveLength(18);
    const more = screen.getByRole('button', { name: '展开其余 2 个' });
    await user.click(more);
    expect(screen.getAllByRole('link')).toHaveLength(20);

    await user.click(screen.getByRole('button', { name: '收起' }));
    expect(screen.getAllByRole('link')).toHaveLength(18);
  });
});
