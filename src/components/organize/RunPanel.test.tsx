import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { AiJob, AiOverview } from '@shared/types';
import type { RunState } from '@/hooks/queries/organize';
import { RunPanel } from './RunPanel';

vi.mock('@/hooks/queries/organize', () => ({
  useAiEstimate: () => ({ data: undefined }),
  useBackfillContent: () => ({ mutateAsync: vi.fn(async () => ({ processed: 0, stored: 0, failed: 0, remaining: 0 })) }),
}));

function overview(overrides: Partial<AiOverview> = {}): AiOverview {
  return {
    modelReady: true,
    pendingSuggestions: 0,
    untaggedBookmarks: 10,
    uncategorizedBookmarks: 3,
    totalBookmarks: 50,
    aiTagLinks: 0,
    userTagLinks: 0,
    recentJobs: [],
    feedback: {
      total: 0,
      accepted: 0,
      rejected: 0,
      modified: 0,
      acceptanceRate: 0,
      proposalTotal: 0,
      proposalAccepted: 0,
      hitRate: 0,
    },
    feedbackTrend: [],
    promptVersion: 'test',
    usage: {
      adoptionRate: 0,
      touchedBookmarks: 0,
      totalBookmarks: 0,
      byScope: [],
      byEngine: [],
      runsLast30Days: 0,
      avgRunSize: 0,
      suggestionOutcome: { accepted: 0, rejected: 0, pending: 0, autoApplied: 0 },
    },
    contribution: {
      weightedRate: 0,
      directAi: 0,
      assistedAi: 0,
      fallbackAi: 0,
      userOnly: 0,
      raw: { aiAccepted: 0, modified: 0, rejected: 0, fallbackAccepted: 0, userCreated: 0 },
      hitRate: 0,
      acceptanceRate: 0,
    },
    ...overrides,
  };
}

function runState(overrides: Partial<RunState> = {}): RunState & {
  start: () => Promise<unknown>;
  stop: () => void;
} {
  return {
    job: null,
    running: false,
    engine: null,
    modelError: null,
    autoApplied: 0,
    uncovered: 0,
    uncategorized: 0,
    adultQuarantined: 0,
    error: null,
    topics: [],
    autoGrouped: null,
    rebalanceWarning: false,
    applying: false,
    pass: 0,
    passBase: 0,
    start: async () => null,
    stop: () => undefined,
    ...overrides,
  };
}

function job(overrides: Partial<AiJob> = {}): AiJob {
  return {
    id: 'j1',
    kind: 'categorize',
    status: 'done',
    total: 5,
    processed: 5,
    suggested: 5,
    failed: 0,
    engine: 'model',
    error: null,
    createdAt: '2026-12-31T00:00:00Z',
    updatedAt: '2026-12-31T00:00:00Z',
    ...overrides,
  } as AiJob;
}

describe('RunPanel', () => {
  it('uses the category backlog (uncategorizedBookmarks) on the categorize track', () => {
    render(
      <RunPanel
        overview={overview()}
        run={runState()}
        target="untagged"
        onTargetChange={() => undefined}
        kind="categorize"
      />,
    );
    expect(screen.getByRole('radio', { name: '未分类（3）' })).toBeInTheDocument();
    expect(screen.getByText(/当前共 3 条/)).toBeInTheDocument();
  });

  it('uses the tag backlog (untaggedBookmarks) on the tagging track', () => {
    render(
      <RunPanel
        overview={overview()}
        run={runState()}
        target="untagged"
        onTargetChange={() => undefined}
        kind="tagging"
      />,
    );
    expect(screen.getByRole('radio', { name: '未打标签（10）' })).toBeInTheDocument();
  });

  it('guides the user to the confirm queue when a run finished with nothing auto-applied', () => {
    render(
      <RunPanel
        overview={overview()}
        run={runState({ job: job(), autoApplied: 0 })}
        target="untagged"
        onTargetChange={() => undefined}
        kind="categorize"
      />,
    );
    expect(screen.getByText(/已生成 5 条分类建议，等待确认/)).toBeInTheDocument();
    expect(screen.getByText(/点击「全部应用」写入主分类/)).toBeInTheDocument();
  });

  it('explains categorize fallback in v2 terms (未分类 › 站点), not "域名兜底标签"', () => {
    render(
      <RunPanel
        overview={overview()}
        run={runState({ uncovered: 2, uncategorized: 2 })}
        target="untagged"
        onTargetChange={() => undefined}
        kind="categorize"
      />,
    );
    expect(screen.getByText(/已生成「未分类 › 站点」建议/)).toBeInTheDocument();
    // uncovered and uncategorized describe the same fallback set — no second notice.
    expect(screen.queryByText(/另有/)).not.toBeInTheDocument();
  });
});
