import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AboutSection } from './AboutSection';

const healthMock = vi.fn();
vi.mock('@/hooks/queries', () => ({
  useAppHealth: () => healthMock(),
}));

describe('AboutSection', () => {
  beforeEach(() => {
    healthMock.mockReset();
  });

  it('shows the live build marker and links the deployed commit to GitHub', () => {
    healthMock.mockReturnValue({
      data: {
        status: 'ok',
        checks: {},
        timestamp: '',
        build: '2026-12-31-about-version',
        commit: '5b1b0d80d104605a5f1066d878c3c2b2e0f8c6ba',
        branch: 'main',
      },
      isError: false,
    });
    render(<AboutSection />);

    expect(screen.getByText('1.0.0')).toBeInTheDocument();
    expect(screen.getByText('2026-12-31-about-version')).toBeInTheDocument();
    expect(screen.getByText('main')).toBeInTheDocument();

    const commitLink = screen.getByRole('link', { name: /5b1b0d8/ });
    expect(commitLink).toHaveAttribute(
      'href',
      'https://github.com/tideleap/tagnest/commit/5b1b0d80d104605a5f1066d878c3c2b2e0f8c6ba',
    );
    expect(screen.getByRole('link', { name: /tideleap\/tagnest/ })).toHaveAttribute(
      'href',
      'https://github.com/tideleap/tagnest',
    );
  });

  it('falls back to the commit baked into the bundle when health is unavailable', () => {
    healthMock.mockReturnValue({ data: undefined, isError: true });
    render(<AboutSection />);

    expect(screen.getByText('暂时无法获取')).toBeInTheDocument();
    // __APP_COMMIT__ is injected by vite.config.ts for tests as well.
    const baked = __APP_COMMIT__;
    const link = screen.getByRole('link', { name: new RegExp(baked.slice(0, 7)) });
    expect(link).toHaveAttribute('href', `https://github.com/tideleap/tagnest/commit/${baked}`);
  });

  it('shows a loading placeholder before health resolves', () => {
    healthMock.mockReturnValue({ data: undefined, isError: false });
    render(<AboutSection />);
    expect(screen.getByText('检查中…')).toBeInTheDocument();
  });
});
