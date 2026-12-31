import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildVocabulary } from '../functions/_lib/ai/taxonomy';
import {
  aggregateCategoryTopics,
  categorizeBookmarks,
  normalizePlacement,
} from '../functions/_lib/ai/engine';
import { buildFeedbackProfile } from '../functions/_lib/ai/feedback';
import type { AiConfig, Vocabulary } from '../functions/_lib/ai/types';
import { callProvider } from '../functions/_lib/ai/providers';
import type { CategoryCache, CategoryCacheEntry } from '../functions/_lib/ai/url-cache';

// Only intercept the network call; keep isFatal/isRetryable real.
vi.mock('../functions/_lib/ai/providers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../functions/_lib/ai/providers')>();
  return { ...actual, callProvider: vi.fn() };
});

const mockedCall = vi.mocked(callProvider);

const modelConfig: AiConfig = {
  provider: 'openai',
  baseUrl: null,
  model: 'gpt-4o-mini',
  apiKey: 'sk-test',
  autoTag: true,
  autoSummarize: false,
  autoApplyThreshold: 1,
  maxTags: 4,
  fetchContent: false,
  twoPass: false,
};

// A small tree: 开发技术 > {前端开发, 后端开发}, plus 在线工具.
const vocab: Vocabulary = buildVocabulary([
  { name: '开发技术', id: 'dev', aliases: [], count: 30 },
  { name: '前端开发', id: 'fe', aliases: [], count: 12, parentId: 'dev' },
  { name: '后端开发', id: 'be', aliases: [], count: 5, parentId: 'dev' },
  { name: '在线工具', id: 'tools', aliases: [], count: 8 },
]);

const emptyVocab: Vocabulary = buildVocabulary([]);

const MODEL_JSON = JSON.stringify({
  results: [
    {
      i: 1,
      domain: '开发技术',
      confidence: 0.9,
      reason: 'React 官方教程',
      needsReview: false,
    },
  ],
});

beforeEach(() => mockedCall.mockReset());
afterEach(() => mockedCall.mockReset());

describe('categorizeBookmarks — basics', () => {
  it('returns an empty none outcome for no input', async () => {
    const out = await categorizeBookmarks([], { vocab: emptyVocab, config: null });
    expect(out.engine).toBe('none');
    expect(out.results).toEqual([]);
    expect(out.fatal).toBe(false);
    expect(out.uncovered).toBe(0);
    expect(out.uncategorized).toBe(0);
  });

  it('uses the domain fallback when no model is configured', async () => {
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://github.com/foo/bar', title: 'A repo' }],
      { vocab: emptyVocab, config: null },
    );
    expect(out.engine).toBe('fallback');
    expect(out.uncovered).toBe(1);
    expect(out.modelError).toContain('未分类 › 站点');
    expect(out.results[0].category?.path).toEqual(['未分类', 'GitHub']);
    // C1-5: fallback results are forced into the review queue.
    expect(out.results[0].category?.needsReview).toBe(true);
    expect(out.results[0].category?.source).toBe('fallback');
  });

  it('counts the catch-all 未分类 placement as uncategorized (C1-7)', async () => {
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: '::not a url::', title: 'x' }],
      { vocab: emptyVocab, config: null },
    );
    expect(out.results[0].category?.path).toEqual(['未分类']);
    expect(out.uncategorized).toBe(1);
  });

  it('derives the level-2 site folder from the URL (领域 › 站点)', async () => {
    mockedCall.mockResolvedValue({ ok: true, text: MODEL_JSON });
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://react.dev/learn', title: 'React 文档' }],
      { vocab, config: modelConfig },
    );
    expect(out.engine).toBe('model');
    expect(out.uncovered).toBe(0);
    expect(out.uncategorized).toBe(0);
    const cat = out.results[0].category;
    expect(cat?.path).toEqual(['开发技术', 'React']);
    // React is not an existing node yet → new site folder, but new site
    // folders are normal in the browser-folder scheme (no forced review).
    expect(cat?.tagId).toBeNull();
    expect(cat?.isNew).toBe(true);
    expect(cat?.needsReview).toBe(false);
    expect(cat?.source).toBe('model');
    expect(cat?.reason).toBe('React 官方教程');
  });

  it('runs the model even when autoTag is off (explicit batch path bypasses per-save toggles)', async () => {
    mockedCall.mockResolvedValue({ ok: true, text: MODEL_JSON });
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://react.dev/learn', title: 'React 文档' }],
      { vocab, config: { ...modelConfig, autoTag: false, autoSummarize: false } },
    );
    expect(mockedCall).toHaveBeenCalled();
    expect(out.engine).toBe('model');
    expect(out.results[0].category?.path).toEqual(['开发技术', 'React']);
    expect(out.uncovered).toBe(0);
  });

  it('reuses an existing site node when the vocabulary already has it', async () => {
    const withReact = buildVocabulary([
      { name: '开发技术', id: 'dev', aliases: [], count: 30 },
      { name: 'React', id: 'react', aliases: [], count: 12, parentId: 'dev' },
    ]);
    mockedCall.mockResolvedValue({ ok: true, text: MODEL_JSON });
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://react.dev/learn', title: 'React 文档' }],
      { vocab: withReact, config: modelConfig },
    );
    const cat = out.results[0].category;
    expect(cat?.path).toEqual(['开发技术', 'React']);
    expect(cat?.tagId).toBe('react');
    expect(cat?.isNew).toBe(false);
  });

  it('maps an unknown domain onto 其他 and derives the site folder', async () => {
    const json = JSON.stringify({
      results: [{ i: 1, domain: '量子计算', confidence: 0.85, reason: '量子主题' }],
    });
    mockedCall.mockResolvedValue({ ok: true, text: json });
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://example.com/q', title: 'Quantum' }],
      { vocab, config: modelConfig },
    );
    const cat = out.results[0].category;
    expect(cat?.path).toEqual(['其他', 'Example']);
    expect(cat?.tagId).toBeNull();
    expect(cat?.isNew).toBe(true);
    expect(cat?.needsReview).toBe(false);
  });

  it('loosely maps annotated / synonym model domains instead of dumping them into 其他', async () => {
    const json = JSON.stringify({
      results: [{ i: 1, domain: '开发技术（编程）', confidence: 0.88, reason: 'React 文档' }],
    });
    mockedCall.mockResolvedValue({ ok: true, text: json });
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://react.dev/learn', title: 'React 文档' }],
      { vocab, config: modelConfig },
    );
    expect(out.results[0].category?.path).toEqual(['开发技术', 'React']);

    mockedCall.mockResolvedValue({
      ok: true,
      text: JSON.stringify({
        results: [{ i: 1, domain: 'AI工具', confidence: 0.8, reason: 'AI 产品' }],
      }),
    });
    const out2 = await categorizeBookmarks(
      [{ id: 'b2', url: 'https://chat.example.com/', title: 'AI 助手' }],
      { vocab, config: modelConfig },
    );
    expect(out2.results[0].category?.path).toEqual(['人工智能', 'Example']);
  });

  it('routes a model-flagged uncertain placement to review', async () => {
    const json = JSON.stringify({
      results: [
        { i: 1, domain: '开发技术', confidence: 0.55, reason: '不太确定', needsReview: true },
      ],
    });
    mockedCall.mockResolvedValue({ ok: true, text: json });
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://react.dev/learn', title: 'React 文档' }],
      { vocab, config: modelConfig },
    );
    const cat = out.results[0].category;
    expect(cat?.path).toEqual(['开发技术', 'React']);
    expect(cat?.needsReview).toBe(true);
  });
});

describe('normalizePlacement — tree anchoring (C1-3)', () => {
  it('lifts a nested node named as top level onto its ancestor chain', () => {
    const n = normalizePlacement({ path: ['前端开发'] }, vocab);
    expect(n?.path).toEqual(['开发技术', '前端开发']);
    expect(n?.leafTagId).toBe('fe');
    expect(n?.isNew).toBe(false);
  });

  it('keeps a resolved subcategory only under its real parent', () => {
    // 前端开发 lives under 开发技术, not under 在线工具 → dropped, not re-homed.
    const n = normalizePlacement({ path: ['在线工具', '前端开发'] }, vocab);
    expect(n?.path).toEqual(['在线工具']);
    expect(n?.leafTagId).toBe('tools');
  });

  it('allows a new subcategory under an existing top level and flags isNew', () => {
    const n = normalizePlacement({ path: ['开发技术', '移动开发'] }, vocab);
    expect(n?.path).toEqual(['开发技术', '移动开发']);
    expect(n?.leafTagId).toBeNull();
    expect(n?.isNew).toBe(true);
  });

  it('normalises spelling variants onto existing nodes', () => {
    const n = normalizePlacement({ path: ['frontend'] }, vocab);
    // No alias registered for 'frontend' → treated as new, canonical spelling kept.
    expect(n?.isNew).toBe(true);
    const exact = normalizePlacement({ path: ['开发技术'] }, vocab);
    expect(exact?.leafTagId).toBe('dev');
  });

  it('accepts a full three-level path over an existing two-level chain', () => {
    const n = normalizePlacement({ path: ['开发技术', '前端开发'] }, vocab);
    expect(n?.path).toEqual(['开发技术', '前端开发']);
    expect(n?.leafTagId).toBe('fe');
  });

  it('drops levels after a created node (new-node cut-off)', () => {
    // 前端开发 exists but under 开发技术, not under a brand-new top level —
    // the deep existing node may not be claimed by a created subtree.
    const n = normalizePlacement({ path: ['生活', '前端开发'] }, vocab);
    expect(n?.path).toEqual(['生活']);
    expect(n?.leafTagId).toBeNull();
    expect(n?.isNew).toBe(true);
  });

  it('caps a legacy chain at two levels (MAX_CATEGORY_DEPTH = 2)', () => {
    // Scheme v2: depth is hard-capped at 领域 › 站点; deeper segments are dropped.
    const n = normalizePlacement({ path: ['开发技术', '前端开发', 'React'] }, vocab);
    expect(n?.path).toEqual(['开发技术', '前端开发']);
    expect(n?.leafTagId).toBe('fe');
    expect(n?.isNew).toBe(false);
  });

  it('caps the path at two levels (MAX_CATEGORY_DEPTH)', () => {
    const n = normalizePlacement({ path: ['开发技术', '前端开发', 'React', 'Hooks'] }, vocab);
    expect(n?.path).toHaveLength(2);
  });
});

describe('categorizeBookmarks — robustness (mirrors the tagging track)', () => {
  it('stops the job on a fatal provider error but still covers bookmarks', async () => {
    mockedCall.mockResolvedValue({ ok: false, error: { status: 401, message: 'API Key 无效' } });
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://github.com/foo/bar', title: 'A repo' }],
      { vocab: emptyVocab, config: modelConfig },
    );
    expect(out.fatal).toBe(true);
    expect(out.modelError).toContain('API Key');
    expect(out.engine).toBe('fallback');
    expect(out.results[0].category?.path).toEqual(['未分类', 'GitHub']);
  });

  it('re-sends only the missing bookmarks (precise compensation)', async () => {
    const onlyB1 = JSON.stringify({
      results: [{ i: 1, domain: '开发技术', confidence: 0.9, reason: 'r' }],
    });
    const b2 = JSON.stringify({
      results: [{ i: 1, domain: '效率办公', confidence: 0.9, reason: 'r' }],
    });
    mockedCall
      .mockResolvedValueOnce({ ok: true, text: onlyB1 })
      .mockResolvedValueOnce({ ok: true, text: b2 });

    const out = await categorizeBookmarks(
      [
        { id: 'b1', url: 'https://react.dev', title: 'React' },
        { id: 'b2', url: 'https://figma.com', title: 'Figma' },
      ],
      { vocab, config: modelConfig },
    );

    expect(mockedCall.mock.calls.length).toBe(2);
    expect(out.uncovered).toBe(0);
    expect(out.results[0].category?.path).toEqual(['开发技术', 'React']);
    expect(out.results[1].category?.path).toEqual(['效率办公', 'Figma']);
  });

  it('recovers a malformed response via the repair turn', async () => {
    const repaired = JSON.stringify({
      results: [{ i: 1, domain: '设计创意', confidence: 0.9, reason: 'r' }],
    });
    mockedCall
      .mockResolvedValueOnce({ ok: true, text: '好的，这是分类结果：' })
      .mockResolvedValueOnce({ ok: true, text: repaired });

    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://figma.com', title: 'Figma' }],
      { vocab, config: modelConfig },
    );

    expect(mockedCall.mock.calls.length).toBe(2);
    expect(out.results[0].category?.path).toEqual(['设计创意', 'Figma']);
  });

  it('degrades to the domain fallback on a permanently unparseable response', async () => {
    mockedCall.mockResolvedValue({ ok: true, text: 'not json at all' });
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://github.com/foo', title: 'A repo' }],
      { vocab: emptyVocab, config: modelConfig },
    );
    expect(out.engine).toBe('fallback');
    expect(out.uncovered).toBe(1);
    expect(out.results[0].category?.path).toEqual(['未分类', 'GitHub']);
  });
});

describe('categorizeBookmarks — category cache', () => {
  function makeCache(hit: CategoryCacheEntry | null): CategoryCache & {
    puts: Array<{ key: string; entry: CategoryCacheEntry }>;
  } {
    const store = new Map<string, CategoryCacheEntry>();
    const puts: Array<{ key: string; entry: CategoryCacheEntry }> = [];
    return {
      puts,
      async get(key) {
        return store.get(key) ?? hit;
      },
      async put(key, entry) {
        store.set(key, entry);
        puts.push({ key, entry });
      },
    };
  }

  it('serves a cached placement without calling the model', async () => {
    const entry: CategoryCacheEntry = {
      path: ['设计创意'],
      category: '设计创意',
      subcategory: null,
      confidence: 0.9,
      reason: '缓存',
      isNew: false,
      needsReview: false,
      source: 'model',
    };
    const cache = makeCache(entry);
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://figma.com', title: 'Figma' }],
      { vocab, config: modelConfig, categoryCache: cache },
    );
    expect(mockedCall).not.toHaveBeenCalled();
    expect(out.engine).toBe('model');
    expect(out.results[0].category?.path).toEqual(['设计创意', 'Figma']);
  });

  it('derives a path from a legacy two-field cache entry', async () => {
    // Entries written before the 2026-08-29 prompt carry no `path` field.
    const legacy = {
      category: '在线工具',
      subcategory: null,
      confidence: 0.9,
      reason: '缓存',
      isNew: false,
      needsReview: false,
      source: 'model' as const,
    };
    const cache = makeCache(legacy);
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://figma.com', title: 'Figma' }],
      { vocab, config: modelConfig, categoryCache: cache },
    );
    expect(mockedCall).not.toHaveBeenCalled();
    // Legacy alias 「在线工具」 folds onto its canonical domain 效率办公.
    expect(out.results[0].category?.path).toEqual(['效率办公', 'Figma']);
  });

  it('writes fresh placements back under the ai:cat namespace', async () => {
    mockedCall.mockResolvedValue({ ok: true, text: MODEL_JSON });
    const cache = makeCache(null);
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://react.dev/learn', title: 'React 文档' }],
      { vocab, config: modelConfig, categoryCache: cache },
    );
    expect(out.results[0].category?.path).toEqual(['开发技术', 'React']);
    expect(cache.puts).toHaveLength(1);
    expect(cache.puts[0].key).toMatch(/^ai:cat:/);
    // The cache stores the model's raw answer (the domain), not the derived path.
    expect(cache.puts[0].entry.category).toBe('开发技术');
    expect(cache.puts[0].entry.path).toEqual(['开发技术']);
  });
});

describe('categorizeBookmarks — feedback memory (C1-6)', () => {
  it('drops a placement the user repeatedly rejected on that path', async () => {
    const feedback = buildFeedbackProfile([
      { tagName: '开发技术 > React', action: 'rejected', domain: 'react.dev' },
      { tagName: '开发技术 > React', action: 'rejected', domain: 'react.dev' },
      { tagName: '开发技术 > React', action: 'rejected', domain: 'react.dev' },
    ]);
    mockedCall.mockResolvedValue({ ok: true, text: MODEL_JSON });
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://react.dev/learn', title: 'React 文档' }],
      { vocab, config: modelConfig, feedback },
    );
    // The rejected path is dropped; the domain fallback covers the bookmark.
    expect(out.results[0].category?.source).toBe('fallback');
    expect(out.results[0].category?.path).toEqual(['未分类', 'React']);
  });

  it('boosts a placement the user repeatedly accepted', async () => {
    const feedback = buildFeedbackProfile([
      { tagName: '开发技术 > React', action: 'accepted', domain: 'react.dev' },
      { tagName: '开发技术 > React', action: 'accepted', domain: 'react.dev' },
      { tagName: '开发技术 > React', action: 'accepted', domain: 'react.dev' },
    ]);
    mockedCall.mockResolvedValue({ ok: true, text: MODEL_JSON });
    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://react.dev/learn', title: 'React 文档' }],
      { vocab, config: modelConfig, feedback },
    );
    const cat = out.results[0].category;
    expect(cat?.path).toEqual(['开发技术', 'React']);
    expect(cat?.feedbackBoosted).toBe(true);
  });
});

describe('categorizeBookmarks — EMPTYTAG-3 zero usable placements (no silent empty category)', () => {
  // Parseable JSON, yet every category is null — the exact shape that used to
  // slip past the `items.length === 0` guard and silently degrade. The fix must
  // fire a repair turn and surface the error. (2026-08-31 fix.)
  it('fires a repair turn when the response parses but every placement is null, then surfaces the error', async () => {
    const emptyJson = JSON.stringify({ results: [{ i: 1, category: null }] });
    mockedCall.mockResolvedValue({ ok: true, text: emptyJson });

    const out = await categorizeBookmarks(
      [{ id: 'b1', url: 'https://react.dev', title: 'React' }],
      { vocab, config: modelConfig },
    );

    // The repair turn was triggered (original call + at least one repair call).
    expect(mockedCall.mock.calls.length).toBeGreaterThanOrEqual(2);
    const repairPrompt = mockedCall.mock.calls[1][1] as string;
    expect(repairPrompt).toContain('空分类');
    // The specific error bubbles up (no longer swallowed by the group layer).
    expect(out.modelError).not.toBeNull();
    expect(out.modelError).toContain('空分类');
    // The bookmark still gets the coverage guarantee (domain fallback), not a
    // null placement that would silently degrade.
    expect(out.uncovered).toBeGreaterThanOrEqual(1);
    expect(out.results[0].category?.source).toBe('fallback');
  });
});

describe('aggregateCategoryTopics', () => {
  it('counts bookmarks by top-level category', () => {
    const topics = aggregateCategoryTopics([
      { bookmarkId: '1', category: { path: ['开发技术', '前端开发'] } as never },
      { bookmarkId: '2', category: { path: ['开发技术', '后端开发'] } as never },
      { bookmarkId: '3', category: { path: ['在线工具'] } as never },
      { bookmarkId: '4', category: null },
    ]);
    expect(topics).toEqual([
      { topic: '开发技术', count: 2 },
      { topic: '在线工具', count: 1 },
    ]);
  });
});
