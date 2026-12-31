import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AboutSection } from './AboutSection';

const healthMock = vi.fn();
vi.mock('@/hooks/queries', () => ({
  useAppHealth: () => healthMock(),
}));

const LIVE_COMMIT = '5b1b0d80d104605a5f1066d878c3c2b2e0f8c6ba';

function healthState(overrides: Record<string, unknown> = {}) {
  return {
    data: {
      status: 'ok',
      checks: {},
      timestamp: '',
      version: __APP_VERSION__,
      build: __APP_BUILD__,
      // Default to the bundle's own commit so the fixture represents "same".
      commit: __APP_COMMIT__ || null,
      branch: 'main',
      ...overrides,
    },
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  };
}

describe('AboutSection — version identity', () => {
  beforeEach(() => {
    healthMock.mockReset();
  });

  it('shows app version, live version and local version, and reports 与线上一致 when they match', () => {
    healthMock.mockReturnValue(healthState());
    render(<AboutSection />);

    // 应用版本 (v1.1.0) is distinct from the "v1.1.0 · " prefixes on the two rows.
    expect(screen.getByText(`v${__APP_VERSION__}`)).toBeInTheDocument();
    // Both 线上版本 and 本地版本 carry the same build marker when in sync.
    expect(screen.getAllByText(__APP_BUILD__)).toHaveLength(2);
    expect(screen.getByText('与线上一致')).toBeInTheDocument();
    expect(screen.getByText('main')).toBeInTheDocument();

    if (__APP_COMMIT__) {
      const commitLink = screen.getByRole('link', { name: new RegExp(__APP_COMMIT__.slice(0, 7)) });
      expect(commitLink).toHaveAttribute(
        'href',
        `https://github.com/tideleap/tagnest/commit/${__APP_COMMIT__}`,
      );
    }
    expect(screen.getByRole('link', { name: /tideleap\/tagnest/ })).toHaveAttribute(
      'href',
      'https://github.com/tideleap/tagnest',
    );
  });

  it('flags a mismatch between the loaded bundle and the live deployment, with a refresh action', () => {
    healthMock.mockReturnValue(
      healthState({ version: '1.0.0', build: '2026-12-31-ui-ia-redesign', commit: LIVE_COMMIT }),
    );
    render(<AboutSection />);

    expect(screen.getByText('2026-12-31-ui-ia-redesign')).toBeInTheDocument();
    expect(screen.getByText(__APP_BUILD__)).toBeInTheDocument();
    expect(screen.getByText('与线上不一致')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /刷新页面/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /重新检查/ })).toBeInTheDocument();
    // The commit link follows the server-reported (live) commit.
    expect(screen.getByRole('link', { name: /5b1b0d8/ })).toHaveAttribute(
      'href',
      `https://github.com/tideleap/tagnest/commit/${LIVE_COMMIT}`,
    );
  });

  it('falls back to the baked commit and reports 无法确认 when health is unavailable', () => {
    healthMock.mockReturnValue({ data: undefined, isError: true, isFetching: false, refetch: vi.fn() });
    render(<AboutSection />);

    expect(screen.getByText('暂时无法获取')).toBeInTheDocument();
    expect(screen.getByText('无法确认')).toBeInTheDocument();
    // Local identity is still visible even when the server cannot be reached.
    expect(screen.getByText(__APP_BUILD__)).toBeInTheDocument();
    if (__APP_COMMIT__) {
      const link = screen.getByRole('link', { name: new RegExp(__APP_COMMIT__.slice(0, 7)) });
      expect(link).toHaveAttribute('href', `https://github.com/tideleap/tagnest/commit/${__APP_COMMIT__}`);
    }
  });

  it('shows loading placeholders before health resolves', () => {
    healthMock.mockReturnValue({ data: undefined, isError: false, isFetching: true, refetch: vi.fn() });
    render(<AboutSection />);

    expect(screen.getByText('检查中…')).toBeInTheDocument();
    expect(screen.getByText('检查中')).toBeInTheDocument();
    expect(screen.getByText(__APP_BUILD__)).toBeInTheDocument();
  });
});
