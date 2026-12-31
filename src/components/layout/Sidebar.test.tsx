import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { useView } from '@/stores/ui';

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
  }),
  useTags: () => ({ data: [], isLoading: false }),
}));

vi.mock('@/stores/vault', () => ({
  useVault: (selector: (s: { status: string; bootstrap: () => Promise<void> }) => unknown) =>
    selector({ status: 'locked', bootstrap: () => Promise.resolve() }),
}));

// Force the desktop rail (labels visible) — the md–lg band falls back to an
// icon-only flat list on purpose.
vi.mock('@/hooks/useMediaQuery', () => ({ useMediaQuery: () => true }));

afterEach(() => {
  useView.setState({ sidebarCollapsed: false, navGroups: {} });
  localStorage.clear();
});

function renderSidebar() {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <Sidebar />
    </MemoryRouter>,
  );
}

describe('Sidebar — IA redesign', () => {
  it('uses Chinese-only group titles and a distinct label for the tag tree', () => {
    renderSidebar();
    const nav = screen.getAllByRole('navigation', { name: '书签分区' })[0];
    for (const title of ['书签库', '按标签浏览', '整理', '洞察', '系统']) {
      expect(nav).toHaveTextContent(title);
    }
    expect(nav).not.toHaveTextContent('Library');
    expect(nav).not.toHaveTextContent('Tags');
  });

  it('badges the inbox with the exact inbox-scope count, not the untagged total', () => {
    renderSidebar();
    const inbox = screen.getAllByRole('link', { name: /收件箱/ })[0];
    // stats.inbox = 3, stats.untagged = 4.
    expect(inbox).toHaveTextContent('3');
    expect(inbox).not.toHaveTextContent('4');
  });

  it('tucks the low-frequency groups away by default, showing how many live inside', () => {
    renderSidebar();
    const nav = screen.getAllByRole('navigation', { name: '书签分区' })[0];
    expect(nav).not.toHaveTextContent('时间线');
    const insightsToggle = screen.getByRole('button', { name: /洞察/ });
    expect(insightsToggle).toHaveAttribute('aria-expanded', 'false');
    expect(insightsToggle).toHaveTextContent('3');
  });

  it('keeps all 16 destinations reachable with labels from PAGE_META', () => {
    useView.setState({ navGroups: { insights: false, system: false } });
    renderSidebar();
    const nav = screen.getAllByRole('navigation', { name: '书签分区' })[0];
    const labels = Array.from(nav.querySelectorAll('a')).map((a) => a.textContent?.replace(/\d+\+?$/, '').trim());
    expect(labels).toEqual([
      '概览',
      '全部书签',
      '收件箱',
      '收藏',
      '归档',
      '回收站',
      'AI 整理',
      '标签',
      '集合',
      '标签页组',
      '时间线',
      '报告',
      'RSS 订阅',
      '导入导出',
      '私密保险库',
      '设置',
    ]);
  });
});
