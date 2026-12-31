import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Command, LogOut, Menu as MenuIcon, Moon, Plus, Search, Settings, Sun, X } from 'lucide-react';
import { Avatar, Button, ConfirmDialog, IconButton, Kbd, Menu } from '@/components/ui';
import { Magnetic } from '@/components/atelier';
import { useAuth } from '@/stores/auth';
import { useOverlay, useTheme, THEMES } from '@/stores/ui';
import { useDebounced } from '@/hooks/useDebounced';
import { isImeComposing } from '@/lib/ime';

export function TopBar() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [params, setParams] = useSearchParams();
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const themeMode = useTheme((s) => s.mode);
  const setThemeMode = useTheme((s) => s.setMode);
  const setMobileNavOpen = useOverlay((s) => s.setMobileNavOpen);
  const setQuickAddOpen = useOverlay((s) => s.setQuickAddOpen);
  const setCommandOpen = useOverlay((s) => s.setCommandOpen);

  const urlQuery = params.get('q') ?? '';
  const [draft, setDraft] = useState(urlQuery);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const debounced = useDebounced(draft, 250);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    if (debounced === urlQuery) return;
    // Only the library route consumes `?q=`. Typing here on any other page
    // (tags, dashboard, settings…) used to write a dead query param onto that
    // URL and show nothing; instead jump to the library with the search
    // applied so the global search box is genuinely global.
    if (debounced && !pathname.startsWith('/library/')) {
      navigate(`/library/all?q=${encodeURIComponent(debounced)}`);
      return;
    }
    const next = new URLSearchParams(params);
    if (debounced) next.set('q', debounced);
    else next.delete('q');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react only to the debounced query
  }, [debounced]);

  const currentFamily = THEMES.find((t) => t.value === themeMode)?.family ?? 'system';
  const resolvedDark =
    currentFamily === 'dark'
      ? true
      : currentFamily === 'light'
        ? false
        : window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = resolvedDark;
  const toggleTheme = () => setThemeMode(isDark ? 'light' : 'dark');

  return (
    <header className="glass sticky top-0 z-20 flex h-16 shrink-0 items-center gap-3 border-b border-line-soft px-3 sm:px-4 xl:px-6">
      <IconButton
        label="打开导航"
        icon={<MenuIcon size={19} />}
        onClick={() => setMobileNavOpen(true)}
        className="chrome-btn md:hidden focus-ring-round"
      />

      <div className="min-w-0 flex-1 sm:max-w-md">
        <div className="atelier-search">
          <Search size={16} className="shrink-0 text-ink-faint" aria-hidden />
          {/* eslint-disable-next-line tagnest/require-focus-ring -- focus ring supplied by .atelier-search (T02) */}
          <input
            ref={inputRef}
            id="global-search"
            type="search"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (isImeComposing(e)) return;
              if (e.key === 'Escape' && draft) {
                e.preventDefault();
                setDraft('');
              }
            }}
            placeholder="搜索书签、标签或网址"
            title="多词用空格分隔（同时满足）；支持 tag:标签 与 domain:域名"
            aria-label="搜索书签"
          />
          {draft ? (
            <IconButton
              size="sm"
              variant="ghost"
              label="清除搜索"
              icon={<X size={14} />}
              onClick={() => {
                setDraft('');
                inputRef.current?.focus();
              }}
            />
          ) : (
            <span className="hidden shrink-0 pr-1 sm:flex">
              <Kbd>/</Kbd>
            </span>
          )}
        </div>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {/* The command palette was keyboard-only (⌘/Ctrl+K); a visible trigger
            makes it discoverable for pointer users too. */}
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          aria-label="打开命令面板"
          title="命令面板（Ctrl / ⌘ + K）"
          className="chrome-btn focus-ring-round hidden sm:inline-flex"
        >
          <Command size={16} />
        </button>

        <Magnetic strength={0.4} className="hidden sm:inline-flex">
          <Button
            variant="primary"
            iconLeft={<Plus size={15} aria-hidden />}
            onClick={() => setQuickAddOpen(true)}
          >
            添加
          </Button>
        </Magnetic>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? '切换到浅色' : '切换到深色'}
          className="chrome-btn focus-ring-round"
        >
          {isDark ? <Sun size={16} /> : <Moon size={16} />}
        </button>

        <Menu
          align="end"
          width={210}
          trigger={(props) => (
            <button {...props} className="chrome-btn focus-ring-round" aria-label="账户菜单">
              <Avatar name={user?.displayName ?? user?.email ?? '?'} src={user?.avatarUrl} />
            </button>
          )}
          items={[
            { id: 'settings', label: '设置', icon: <Settings size={15} />, onSelect: () => navigate('/settings') },
            {
              id: 'theme',
              label: themeMode === 'system' ? '主题：跟随系统' : `主题：${themeMode === 'dark' ? '深色' : '浅色'}`,
              icon: isDark ? <Moon size={15} /> : <Sun size={15} />,
              onSelect: () =>
                setThemeMode(themeMode === 'system' ? 'light' : themeMode === 'light' ? 'dark' : 'system'),
            },
            {
              id: 'logout',
              label: '退出登录',
              icon: <LogOut size={15} />,
              tone: 'danger',
              separatorBefore: true,
              onSelect: () => setConfirmLogout(true),
            },
          ]}
        />
      </div>

      <ConfirmDialog
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={() => {
          setLoggingOut(true);
          void logout()
            .then(() => {
              setConfirmLogout(false);
              navigate('/signin', { replace: true });
            })
            .finally(() => setLoggingOut(false));
        }}
        title="退出登录"
        message="退出后需要重新输入邮箱和密码才能继续使用。未保存的编辑内容会丢失。"
        confirmLabel="退出登录"
        tone="danger"
        loading={loggingOut}
      />
    </header>
  );
}
