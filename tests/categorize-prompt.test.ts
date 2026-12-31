import { describe, expect, it } from 'vitest';
import {
  buildCategorizePrompt,
  CATEGORIZE_PROMPT_VERSION,
  parseCategorizeResponse,
} from '../functions/_lib/ai/prompt';
import { buildVocabulary } from '../functions/_lib/ai/taxonomy';
import type { EnrichInput, Vocabulary } from '../functions/_lib/ai/types';
import { CATEGORY_DOMAINS } from '../shared/categoryScheme';

const vocab: Vocabulary = buildVocabulary([
  { name: '开发技术', id: 'dev', aliases: [], count: 30 },
  { name: '前端开发', id: 'fe', aliases: [], count: 12, parentId: 'dev' },
  { name: '在线工具', id: 'tools', aliases: [], count: 8 },
]);

const inputs: EnrichInput[] = [
  {
    url: 'https://react.dev/learn',
    title: 'React 官方文档',
    description: 'Thinking in React 教程',
    pageExcerpt: 'React lets you build user interfaces out of individual pieces called components.',
  },
  {
    url: 'https://www.figma.com/',
    title: 'Figma',
  },
];

describe('buildCategorizePrompt — single-placement semantics (C1-1/C1-2)', () => {
  it('demands exactly one level-1 domain per bookmark, not a tag list', () => {
    const prompt = buildCategorizePrompt(inputs, vocab);
    expect(prompt).toContain('有且只有一个归属');
    expect(prompt).toContain('这不是打标签');
    // Scheme v2 schema: the model picks one domain, never a path or tag list.
    expect(prompt).toContain(
      '"results":[{"i":1,"domain":"开发技术","confidence":0.9,"reason":"不超过24字的理由","needsReview":false}]',
    );
    expect(prompt).not.toContain('"path":[');
    expect(prompt).not.toContain('"isNew"');
    expect(prompt).not.toContain('"tags":[');
  });

  it('anchors the decision on page content, not existing tags (C1-2)', () => {
    const prompt = buildCategorizePrompt(inputs, vocab);
    expect(prompt).toContain('依据页面内容');
    expect(prompt).toContain('正文摘要');
    expect(prompt).toContain('而不是依据书签上已有的标签');
    // The fetched excerpt is rendered for content-based classification.
    expect(prompt).toContain('components');
  });

  it('uses the fixed scheme v2 domain vocabulary and never injects the user tag tree', () => {
    const prompt = buildCategorizePrompt(inputs, vocab);
    expect(prompt).toContain('可选领域');
    // Every canonical domain is listed with its description.
    for (const domain of CATEGORY_DOMAINS) {
      expect(prompt).toContain(`- ${domain.name}：${domain.description}`);
    }
    expect(prompt).toContain('domain 必须是「可选领域」里的原文');
    // The user's old tag tree (前端开发 / 在线工具) must not leak into the prompt.
    expect(prompt).not.toContain('已有分类树');
    expect(prompt).not.toContain('前端开发');
    expect(prompt).not.toContain('- 在线工具');
  });

  it('delegates the level-2 site folder to the engine (URL-derived)', () => {
    const prompt = buildCategorizePrompt(inputs, vocab);
    expect(prompt).toContain('第二级【站点】');
    expect(prompt).toContain('系统会按网址自动生成站点文件夹');
    expect(prompt).toContain('不要输出站点');
  });

  it('treats 其他 as an explicit last resort instead of the default for uncertainty', () => {
    const prompt = buildCategorizePrompt(inputs, vocab);
    expect(prompt).toContain('「其他」是最后选择，不是默认项');
    expect(prompt).toContain('只有标题、网址、描述都完全看不出所属领域');
    expect(prompt).not.toContain('拿不准时选「其他」');
  });

  it('keeps the content-safety and data-boundary framing', () => {
    const prompt = buildCategorizePrompt(inputs, vocab);
    expect(prompt).toContain('内容安全框架');
    expect(prompt).toContain('数据边界');
    expect(prompt).toContain('「<<<」与「>>>」之间');
  });

  it('includes few-shot examples with the domain (not path) shape', () => {
    const prompt = buildCategorizePrompt(inputs, vocab);
    expect(prompt).toContain('参考示例');
    expect(prompt).toContain('领域：开发技术（React 官方教程）');
    expect(prompt).toContain('领域：出行地图（地图与路线规划）');
  });

  it('accepts custom few-shot examples', () => {
    const prompt = buildCategorizePrompt(inputs, vocab, {
      examples: [
        {
          title: '示例',
          url: 'https://example.com/',
          domain: '自定义领域',
          reason: '测试',
        },
      ],
    });
    expect(prompt).toContain('领域：自定义领域（测试）');
    expect(prompt).not.toContain('React 官方文档：Thinking in React');
  });
});

describe('parseCategorizeResponse — documented schema', () => {
  it('parses a full single-placement row', () => {
    const raw = JSON.stringify({
      results: [
        {
          i: 1,
          domain: '开发技术',
          confidence: 0.92,
          reason: 'React 官方教程',
          needsReview: false,
        },
        { i: 2, domain: '设计创意', confidence: 0.8, reason: '设计工具', needsReview: true },
      ],
    });
    const parsed = parseCategorizeResponse(raw, 2);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      index: 0,
      category: {
        path: ['开发技术'],
        category: '开发技术',
        subcategory: null,
        confidence: 0.92,
        reason: 'React 官方教程',
        isNew: false,
        needsReview: false,
      },
    });
    expect(parsed[1].category?.path).toEqual(['设计创意']);
    expect(parsed[1].category?.needsReview).toBe(true);
  });

  it('clamps confidence into [0,1] and defaults reason', () => {
    const raw = JSON.stringify({
      results: [{ i: 1, category: '开发技术', confidence: 3.5 }],
    });
    const parsed = parseCategorizeResponse(raw, 1);
    expect(parsed[0].category?.confidence).toBe(1);
    expect(parsed[0].category?.reason).toBe('模型分类');
  });

  it('truncates over-long category names to MAX_TAG_LENGTH (24)', () => {
    const raw = JSON.stringify({
      results: [{ i: 1, category: 'x'.repeat(80), confidence: 0.7 }],
    });
    const parsed = parseCategorizeResponse(raw, 1);
    expect(parsed[0].category?.category).toHaveLength(24);
  });
});

describe('parseCategorizeResponse — shape variants', () => {
  it('accepts a path array and splits it into category/subcategory', () => {
    const raw = JSON.stringify({
      results: [{ i: 1, path: ['开发技术', '前端开发'], confidence: 0.9 }],
    });
    const parsed = parseCategorizeResponse(raw, 1);
    expect(parsed[0].category).toMatchObject({
      category: '开发技术',
      subcategory: '前端开发',
    });
  });

  it('truncates a legacy deeper-than-two path to the first two levels', () => {
    const raw = JSON.stringify({
      results: [{ i: 1, path: ['开发技术', '前端开发', 'React'], confidence: 0.9 }],
    });
    const parsed = parseCategorizeResponse(raw, 1);
    expect(parsed[0].category?.path).toEqual(['开发技术', '前端开发']);
    expect(parsed[0].category?.category).toBe('开发技术');
    expect(parsed[0].category?.subcategory).toBe('前端开发');
  });

  it('tolerates the legacy {category, subcategory} shape', () => {
    const raw = JSON.stringify({
      results: [{ i: 1, category: '开发技术', subcategory: '前端开发', confidence: 0.9 }],
    });
    const parsed = parseCategorizeResponse(raw, 1);
    expect(parsed[0].category?.path).toEqual(['开发技术', '前端开发']);
  });

  it('splits a folded "A > B" category string', () => {
    const raw = JSON.stringify({
      results: [{ i: 1, category: '开发技术 > 前端开发', confidence: 0.88 }],
    });
    const parsed = parseCategorizeResponse(raw, 1);
    expect(parsed[0].category).toMatchObject({
      category: '开发技术',
      subcategory: '前端开发',
    });
  });

  it('tolerates code fences, prose and array-root responses', () => {
    const fenced =
      '好的：\n```json\n{"results":[{"i":1,"domain":"效率办公","confidence":0.8}]}\n```';
    expect(parseCategorizeResponse(fenced, 1)[0].category?.category).toBe('效率办公');

    const arrayRoot = '[{"i":1,"domain":"效率办公","confidence":0.8}]';
    expect(parseCategorizeResponse(arrayRoot, 1)[0].category?.category).toBe('效率办公');
  });
});

describe('parseCategorizeResponse — degradation (C1-7)', () => {
  it('never throws on malformed output', () => {
    expect(parseCategorizeResponse(null, 3)).toEqual([]);
    expect(parseCategorizeResponse('not json', 3)).toEqual([]);
    expect(parseCategorizeResponse('{"results":[{"i":99,"category":"x"}]}', 3)).toEqual([]);
  });

  it('yields category:null for rows without a usable name', () => {
    const raw = JSON.stringify({
      results: [
        { i: 1, domain: '', confidence: 0.9 },
        { i: 2, domain: '效率办公', confidence: 0.7 },
      ],
    });
    const parsed = parseCategorizeResponse(raw, 2);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].category).toBeNull();
    expect(parsed[1].category?.category).toBe('效率办公');
  });
});

describe('CATEGORIZE_PROMPT_VERSION', () => {
  it('is a date tag distinct from the tagging prompt version', () => {
    expect(CATEGORIZE_PROMPT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}(\.\d+)?$/);
  });
});
