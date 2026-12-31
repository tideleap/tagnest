import { describe, it, expect, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { MobileTabBar } from './MobileTabBar';
import { useOverlay } from '@/stores/ui';

afterEach(() => {
  useOverlay.getState().closeAll();
});

function renderAt(path = '/dashboard') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <MobileTabBar />
    </MemoryRouter>,
  );
}

describe('MobileTabBar — IA redesign', () => {
  it('surfaces the four daily destinations: 概览 / 书签 / 整理 / 标签', () => {
    renderAt();
    const nav = screen.getByRole('navigation', { name: '快捷导航' });
    const links = Array.from(nav.querySelectorAll('a')).map((a) => ({
      href: a.getAttribute('href'),
      label: a.textContent?.trim(),
    }));
    expect(links).toEqual([
      { href: '/dashboard', label: '概览' },
      { href: '/library/all', label: '书签' },
      { href: '/organize', label: '整理' },
      { href: '/tags', label: '标签' },
    ]);
  });

  it('gives AI 整理 a mobile entry point (it had none before)', () => {
    renderAt();
    const organize = screen.getByRole('link', { name: '整理' });
    expect(organize).toHaveAttribute('href', '/organize');
  });

  it('marks the active tab for the current route', () => {
    renderAt('/organize');
    expect(screen.getByRole('link', { name: '整理' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '概览' })).not.toHaveAttribute('aria-current');
  });

  it('keeps 书签 lit for every library scope, not just /library/all', () => {
    renderAt('/library/inbox');
    expect(screen.getByRole('link', { name: '书签' })).toHaveAttribute('aria-current', 'page');
  });

  it('the center + button still opens quick add', async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByRole('button', { name: '添加书签' }));
    expect(useOverlay.getState().quickAddOpen).toBe(true);
  });
});
