import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { DashboardPage } from './DashboardPage';
import { queryClient } from '@/lib/queryClient';
import { useOverlay } from '@/stores/ui';

// Atelier motion wrappers rely on IntersectionObserver / pointer tracking that
// happy-dom does not fully implement. They are pure presentation, so render
// their children directly — the navigation behaviour under test is unchanged.
vi.mock('@/components/atelier', () => ({
  KineticText: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Magnetic: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Reveal: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Stagger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TiltCard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/components/decor/CartoonMascot', () => ({
  CartoonMascot: () => null,
}));

vi.mock('@/hooks/queries', () => ({
  useStats: () => ({
    data: {
      bookmarks: 12,
      tags: 5,
      favorites: 3,
      archived: 2,
      trashed: 1,
      untagged: 4,
      inbox: 3,
      addedLast7Days: 6,
      categorized: 8,
      uncategorized: 4,
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useBookmarks: () => ({ data: { pages: [{ items: [] }] }, isLoading: false, isError: false }),
  useTags: () => ({ data: [], isLoading: false }),
  useHealthReport: () => ({
    data: {
      liveTotal: 12,
      duplicateGroups: [],
      duplicateExtra: 2,
      orphanTags: [{ id: 't1', name: '孤儿' }],
      score: 72,
    },
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
}));

function renderAt(entry = '/dashboard') {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/dashboard" element={<DashboardPage />} />
          {/* Landing targets — reaching them proves the click navigates. */}
          <Route path="/library/inbox" element={<div>INBOX_LANDED</div>} />
          <Route path="/library/trash" element={<div>TRASH_LANDED</div>} />
          <Route path="/library/archive" element={<div>ARCHIVE_LANDED</div>} />
          <Route path="/organize" element={<div>ORGANIZE_LANDED</div>} />
          <Route path="/import" element={<div>IMPORT_LANDED</div>} />
          <Route path="/collections" element={<div>COLLECTIONS_LANDED</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DashboardPage — IA redesign (priority + navigation)', () => {
  beforeEach(() => {
    queryClient.clear();
    useOverlay.getState().closeAll();
  });

  it('orders the six sections by task priority', () => {
    renderAt();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent ?? '');
    const titles = ['待处理', '书签体检', '最近添加', '书签库构成', '热门标签', '更多工具'];
    const positions = titles.map((t) => headings.findIndex((text) => text.includes(t)));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('shows the inbox queue with the exact inbox-scope count, not the untagged total', () => {
    renderAt();
    // stats.inbox = 3 (archived untagged excluded) while stats.untagged = 4.
    const card = screen.getByRole('link', { name: '收件箱' });
    expect(card).toHaveTextContent('3');
    expect(card).not.toHaveTextContent('4');
  });

  it('clicking the 收件箱 queue card navigates to the inbox', async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByRole('link', { name: '收件箱' }));
    expect(screen.getByText('INBOX_LANDED')).toBeInTheDocument();
  });

  it('clicking the 待分类 queue card deep-links to the categorize track', async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByRole('link', { name: '待分类' }));
    expect(screen.getByText('ORGANIZE_LANDED')).toBeInTheDocument();
  });

  it('clicking the AI 整理 action card opens the organiser', async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByRole('link', { name: 'AI 整理' }));
    expect(screen.getByText('ORGANIZE_LANDED')).toBeInTheDocument();
  });

  it('clicking the 书签体检 action button navigates to organize', async () => {
    const user = userEvent.setup();
    renderAt();
    // issues > 0 in the mock → the button reads 去清理.
    await user.click(screen.getByRole('button', { name: /去清理/ }));
    expect(screen.getByText('ORGANIZE_LANDED')).toBeInTheDocument();
  });

  it('clicking the hero 添加书签 button opens the quick-add dialog instead of navigating', async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByRole('button', { name: /添加书签/ }));
    expect(useOverlay.getState().quickAddOpen).toBe(true);
    expect(screen.queryByText('INBOX_LANDED')).not.toBeInTheDocument();
  });

  it('clicking the hero 导入书签 button navigates to import', async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByRole('button', { name: /导入书签/ }));
    expect(screen.getByText('IMPORT_LANDED')).toBeInTheDocument();
  });

  it('keeps 归档 / 回收站 as library-state stats rather than attention cards', async () => {
    const user = userEvent.setup();
    renderAt();
    // Both are still reachable, now from the 书签库构成 stat cards.
    const trash = screen.getByRole('link', { name: /回收站/ });
    await user.click(trash);
    expect(screen.getByText('TRASH_LANDED')).toBeInTheDocument();
  });

  it('更多工具 lists the secondary destinations that the sidebar tucks away', async () => {
    const user = userEvent.setup();
    renderAt();
    const tools = screen.getByRole('region', { name: '更多工具' });
    expect(tools).toHaveTextContent('集合');
    expect(tools).toHaveTextContent('标签页组');
    expect(tools).toHaveTextContent('时间线');
    expect(tools).toHaveTextContent('RSS 订阅');
    expect(tools).toHaveTextContent('私密保险库');
    expect(tools).toHaveTextContent('导入导出');
    await user.click(screen.getByRole('link', { name: '集合' }));
    expect(screen.getByText('COLLECTIONS_LANDED')).toBeInTheDocument();
  });
});
