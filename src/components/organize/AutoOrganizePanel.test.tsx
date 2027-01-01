import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AutoOrganizePanel } from './AutoOrganizePanel';
import type { AutoOrganizeReport } from '@shared/types';

const mutate = vi.fn();
let data: { ok: boolean; report: AutoOrganizeReport } | undefined;

vi.mock('@/hooks/queries/autoOrganize', () => ({
  useAutoOrganize: () => ({ mutate, isPending: false, data }),
}));

const report: AutoOrganizeReport = {
  scanned: 129,
  classified: 123,
  uncategorized: 0,
  otherCount: 6,
  duplicatesMerged: 16,
  foldersCreated: 16,
  tagsAdded: 309,
  placementsWritten: 129,
  siteConsistencyViolations: 0,
  syncReady: 129,
  skippedProtected: 0,
  keptExisting: 0,
  inheritedCount: 0,
  byDomain: { 开发技术: 16, 其他: 6 },
};

describe('AutoOrganizePanel (v3)', () => {
  beforeEach(() => {
    mutate.mockReset();
    data = undefined;
  });

  it('triggers auto-organize with the force option', () => {
    render(<AutoOrganizePanel />);
    fireEvent.click(screen.getByLabelText('覆盖手工浏览器分类'));
    fireEvent.click(screen.getByRole('button', { name: /立即整理并同步/ }));
    expect(mutate).toHaveBeenCalledWith({ force: true });
  });

  it('explains kept-existing, inherited and protected counts when non-zero', () => {
    data = { ok: true, report: { ...report, keptExisting: 12, skippedProtected: 3, inheritedCount: 7 } };
    render(<AutoOrganizePanel />);
    expect(screen.getByText(/7 条通过同域站点继承脱离「其他」/)).toBeInTheDocument();
    expect(screen.getByText(/12 条沿用原有分类/)).toBeInTheDocument();
    expect(screen.getByText(/3 条位于手工浏览器文件夹/)).toBeInTheDocument();
  });

  it('renders the returned report metrics and domain chips', () => {
    data = { ok: true, report };
    render(<AutoOrganizePanel />);
    expect(screen.getByText('已分类')).toBeInTheDocument();
    expect(screen.getByText('123')).toBeInTheDocument();
    expect(screen.getAllByText('16').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('开发技术 16')).toBeInTheDocument();
    expect(screen.getByText('其他 6')).toBeInTheDocument();
  });
});
