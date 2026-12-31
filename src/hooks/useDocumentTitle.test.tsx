import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { titleForLocation, useRouteDocumentTitle } from './useDocumentTitle';

describe('titleForLocation', () => {
  it.each([
    ['/', 'TagNest'],
    ['/signin', '登录 · TagNest'],
    ['/signup', '注册 · TagNest'],
    ['/dashboard', '概览 · TagNest'],
    ['/library/inbox', '收件箱 · TagNest'],
    ['/library/all', '全部书签 · TagNest'],
    ['/library/favorites', '收藏 · TagNest'],
    ['/library/archive', '归档 · TagNest'],
    ['/library/trash', '回收站 · TagNest'],
    ['/organize', 'AI 整理 · TagNest'],
    ['/tags', '标签 · TagNest'],
    ['/collections', '集合 · TagNest'],
    ['/settings/ai', '设置 · TagNest'],
    ['/share-target', '分享到 TagNest'],
    ['/unknown-route', 'TagNest'],
  ])('maps %s to %s', (pathname, expected) => {
    expect(titleForLocation(pathname, '')).toBe(expected);
  });

  it('reflects an active library search query', () => {
    expect(titleForLocation('/library/all', '?q=react')).toBe('搜索「react」 · TagNest');
  });

  it('reflects an active tag filter', () => {
    expect(titleForLocation('/library/all', '?tagIds=a,b')).toBe('标签筛选 · 全部书签 · TagNest');
  });

  it('clips over-long search terms so the tab stays readable', () => {
    const long = 'a'.repeat(40);
    expect(titleForLocation('/library/all', `?q=${long}`)).toBe(`搜索「${'a'.repeat(24)}…」 · TagNest`);
  });

  it('leaves public share pages to set their own title', () => {
    expect(titleForLocation('/s/abc123', '')).toBeNull();
  });
});

describe('useRouteDocumentTitle', () => {
  it('writes the route title to document.title on mount', () => {
    function Probe() {
      useRouteDocumentTitle();
      return null;
    }
    document.title = 'stale';
    render(
      <MemoryRouter initialEntries={['/library/all?q=%E4%B8%AD%E6%96%87']}>
        <Probe />
      </MemoryRouter>,
    );
    expect(document.title).toBe('搜索「中文」 · TagNest');
  });
});
