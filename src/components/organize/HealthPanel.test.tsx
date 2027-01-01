import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HealthPanel } from './HealthPanel';
import type { HealthReport } from '@shared/types';

const trashMutate = vi.fn();

let reportMock: HealthReport;

vi.mock('@/hooks/queries/health', () => ({
  useHealthReport: () => ({ data: reportMock, isLoading: false, isError: false, refetch: vi.fn() }),
  useProbeBookmarks: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/queries', () => ({
  useTrashBookmarks: () => ({ mutate: trashMutate, isPending: false }),
  useDeleteTag: () => ({ mutate: vi.fn(), isPending: false }),
  useBookmarks: () => ({ data: { pages: [{ items: [] }] } }),
}));

function baseReport(overrides: Partial<HealthReport> = {}): HealthReport {
  return {
    liveTotal: 5,
    duplicateGroups: [],
    duplicateExtra: 0,
    orphanTags: [],
    score: 100,
    deadLinks: [],
    suspectLinks: [],
    checkedCount: 0,
    ...overrides,
  };
}

describe('HealthPanel — persisted link health (FE-3)', () => {
  beforeEach(() => {
    trashMutate.mockReset();
    reportMock = baseReport();
  });

  it('lists persisted dead links with a trash action and reports checked count', () => {
    reportMock = baseReport({
      score: 90,
      checkedCount: 4,
      deadLinks: [
        {
          id: 'd1',
          url: 'https://gone.example/page',
          title: 'Gone page',
          status: 'dead',
          httpStatus: 404,
          checkedAt: '2027-01-01T00:00:00.000Z',
        },
      ],
      suspectLinks: [
        {
          id: 's1',
          url: 'https://wall.example/',
          title: 'Login wall',
          status: 'auth',
          httpStatus: 401,
          checkedAt: '2027-01-01T00:00:01.000Z',
        },
      ],
    });

    render(<HealthPanel />);

    expect(screen.getByText('已记录的问题链接')).toBeInTheDocument();
    expect(screen.getByText('1 条失效')).toBeInTheDocument();
    expect(screen.getByText('1 条存疑')).toBeInTheDocument();
    expect(screen.getByText('已检查 4 条')).toBeInTheDocument();
    expect(screen.getByText(/Gone page/)).toBeInTheDocument();
    expect(screen.getByText(/不会自动处理/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /移入回收站/ }));
    expect(trashMutate).toHaveBeenCalledWith(['d1']);
  });

  it('shows no trash action when only suspect links are recorded', () => {
    reportMock = baseReport({
      checkedCount: 2,
      suspectLinks: [
        {
          id: 's1',
          url: 'https://wall.example/',
          title: 'Login wall',
          status: 'suspicious',
          httpStatus: 503,
          checkedAt: '2027-01-01T00:00:01.000Z',
        },
      ],
    });
    render(<HealthPanel />);

    expect(screen.getByText('没有已确认失效的链接。')).toBeInTheDocument();
    expect(screen.getByText(/不会自动处理/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /移入回收站/ })).not.toBeInTheDocument();
  });
});
