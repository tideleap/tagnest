import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { SettingsPage } from './SettingsPage';

// Each pane pulls its own queries/stores; the test is about navigation, so
// every pane is replaced with a labelled stub.
vi.mock('./settings/AccountSection', () => ({ AccountSection: () => <div>ACCOUNT_PANE</div> }));
vi.mock('./settings/ApiKeysSection', () => ({ ApiKeysSection: () => <div>KEYS_PANE</div> }));
vi.mock('./settings/SharesSection', () => ({ SharesSection: () => <div>SHARES_PANE</div> }));
vi.mock('./settings/AppearanceSection', () => ({ AppearanceSection: () => <div>APPEARANCE_PANE</div> }));
vi.mock('./settings/AiSection', () => ({ AiSection: () => <div>AI_PANE</div> }));
vi.mock('./settings/AutoClearSection', () => ({ AutoClearSection: () => <div>AUTOCLEAR_PANE</div> }));
vi.mock('./settings/SnapshotsSection', () => ({ SnapshotsSection: () => <div>SNAPSHOTS_PANE</div> }));
vi.mock('./settings/StorageSection', () => ({ StorageSection: () => <div>STORAGE_PANE</div> }));
vi.mock('./settings/JobsSection', () => ({ JobsSection: () => <div>JOBS_PANE</div> }));
vi.mock('./settings/ShortcutsSection', () => ({ ShortcutsSection: () => <div>SHORTCUTS_PANE</div> }));
vi.mock('./settings/AboutSection', () => ({ AboutSection: () => <div>ABOUT_PANE</div> }));
vi.mock('./settings/BackupSection', () => ({ BackupSection: () => <div>BACKUP_PANE</div> }));
vi.mock('./settings/BillingSection', () => ({ BillingSection: () => <div>BILLING_PANE</div> }));

function renderAt(entry = '/settings/account') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/:section" element={<SettingsPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SettingsPage — grouped navigation (IA redesign)', () => {
  it('groups the 14 panes under four scannable headings', () => {
    renderAt();
    const nav = screen.getByRole('navigation', { name: '设置分区' });
    for (const heading of ['账户与安全', '体验与 AI', '数据与存储', '其他']) {
      expect(nav).toHaveTextContent(heading);
    }
    // 13 original panes + 自动规则 (FE-8 rules engine).
    expect(nav.querySelectorAll('a')).toHaveLength(14);
  });

  it('renders the requested pane and marks its link as current', () => {
    renderAt('/settings/ai');
    expect(screen.getByText('AI_PANE')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'AI 助手' });
    expect(link).toHaveAttribute('aria-current', 'page');
  });

  it('clicking another pane in the nav swaps the content', async () => {
    const user = userEvent.setup();
    renderAt();
    expect(screen.getByText('ACCOUNT_PANE')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: '密钥' }));
    expect(screen.getByText('KEYS_PANE')).toBeInTheDocument();
  });

  it('offers a single picker on phones instead of a 14-item scroller', async () => {
    const user = userEvent.setup();
    renderAt();
    const picker = screen.getByRole('combobox', { name: '设置分区' });
    await user.selectOptions(picker, 'backup');
    expect(screen.getByText('BACKUP_PANE')).toBeInTheDocument();
  });

  it('falls back to 账户 for an unknown section id', () => {
    renderAt('/settings/does-not-exist');
    expect(screen.getByText('ACCOUNT_PANE')).toBeInTheDocument();
  });
});
