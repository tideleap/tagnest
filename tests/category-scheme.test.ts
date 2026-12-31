// tests/category-scheme.test.ts
//
// Scheme v2 pure rules: controlled level-1 domains, deterministic level-2 site
// folders, the two-level normaliser that collapses legacy paths, wrapper
// stripping for HTML imports, and a Netscape export → parse round-trip.

import { describe, expect, it } from 'vitest';
import {
  ADULT_DOMAIN,
  CATEGORY_DOMAINS,
  CATEGORY_DOMAIN_NAMES,
  FALLBACK_DOMAIN,
  MAX_CATEGORY_DEPTH,
  UNCATEGORIZED_NAME,
  buildCategoryPath,
  canonicalDomain,
  resolveModelDomain,
  cleanFolderName,
  isKnownDomain,
  normalizeCategoryPath,
  siteFolderName,
  stripFolderWrappers,
} from '../shared/categoryScheme';
import { toNetscapeBookmarksHtml } from '../shared/categoryExport';
import { parseNetscapeHtml } from '../functions/_lib/import-parsers';

describe('scheme v2 constants', () => {
  it('caps folder depth at two levels', () => {
    expect(MAX_CATEGORY_DEPTH).toBe(2);
  });

  it('defines a small, closed, unique level-1 vocabulary (13 domains)', () => {
    expect(CATEGORY_DOMAINS).toHaveLength(13);
    expect(CATEGORY_DOMAIN_NAMES).toHaveLength(13);
    expect(new Set(CATEGORY_DOMAIN_NAMES).size).toBe(13);
    expect(CATEGORY_DOMAIN_NAMES).toContain(FALLBACK_DOMAIN);
    expect(CATEGORY_DOMAIN_NAMES).toContain('开发技术');
    expect(CATEGORY_DOMAIN_NAMES).toContain('出行地图');
    expect(CATEGORY_DOMAIN_NAMES).not.toContain(UNCATEGORIZED_NAME);
    expect(CATEGORY_DOMAIN_NAMES).not.toContain(ADULT_DOMAIN);
    for (const domain of CATEGORY_DOMAINS) {
      expect(domain.description.length).toBeGreaterThan(4);
    }
  });

  it('maps every canonical domain name and alias back onto its domain', () => {
    for (const domain of CATEGORY_DOMAINS) {
      expect(canonicalDomain(domain.name)).toBe(domain.name);
      for (const alias of domain.aliases) {
        expect(canonicalDomain(alias)).toBe(domain.name);
      }
    }
  });

  it('matches aliases case-insensitively and ignores separators / spacing', () => {
    expect(canonicalDomain('开发')).toBe('开发技术');
    expect(canonicalDomain(' 开发技术 ')).toBe('开发技术');
    expect(canonicalDomain('ai')).toBe('人工智能');
    expect(canonicalDomain('AI')).toBe('人工智能');
    expect(canonicalDomain('在线工具')).toBe('效率办公');
    expect(canonicalDomain('云服务')).toBe('云服务与运维');
    expect(canonicalDomain('设计')).toBe('设计创意');
    expect(canonicalDomain('量子计算')).toBeNull();
    expect(canonicalDomain('')).toBeNull();
    expect(canonicalDomain(null)).toBeNull();
    expect(isKnownDomain('开发')).toBe(true);
    expect(isKnownDomain('量子计算')).toBe(false);
  });

  it('resolveModelDomain tolerates annotated and unlisted model spellings', () => {
    expect(resolveModelDomain('开发技术（编程）')).toBe('开发技术');
    expect(resolveModelDomain('领域：设计创意')).toBe('设计创意');
    expect(resolveModelDomain('AI工具')).toBe('人工智能');
    expect(resolveModelDomain('开发工具')).toBe('开发技术');
    expect(resolveModelDomain('新闻资讯')).toBe('阅读资讯');
    expect(resolveModelDomain('生活服务')).toBe('生活消费');
    expect(resolveModelDomain('影音娱乐')).toBe('影音娱乐');
    expect(resolveModelDomain('其他')).toBe('其他');
    // Genuinely unmappable strings still return null (engine → 其他 fallback).
    expect(resolveModelDomain('量子计算')).toBeNull();
    expect(resolveModelDomain('')).toBeNull();
    expect(resolveModelDomain(null)).toBeNull();
    // Strict canonicalDomain keeps its export/import contract (unknown → null).
    expect(canonicalDomain('量子计算')).toBeNull();
  });
});

describe('cleanFolderName', () => {
  it('trims, collapses whitespace and clamps to 24 characters', () => {
    expect(cleanFolderName('  GitHub  ')).toBe('GitHub');
    expect(cleanFolderName('a   b\n c')).toBe('a b c');
    expect(cleanFolderName('x'.repeat(80))).toHaveLength(24);
    expect(cleanFolderName('   ')).toBe('');
    expect(cleanFolderName(null)).toBe('');
  });
});

describe('siteFolderName / buildCategoryPath — deterministic level 2', () => {
  it('resolves known brands and Chinese services', () => {
    expect(siteFolderName('https://github.com/foo/bar')).toBe('GitHub');
    expect(siteFolderName('https://react.dev/learn')).toBe('React');
    expect(siteFolderName('https://ditu.amap.com/')).toBe('高德地图');
    expect(siteFolderName('https://mp.weixin.qq.com/s/abc')).toBe('微信公众号');
    expect(siteFolderName('https://weread.qq.com/')).toBe('微信读书');
    expect(siteFolderName('https://www.qq.com/')).toBe('QQ');
    expect(siteFolderName('https://docs.qq.com/')).toBe('腾讯文档');
    expect(siteFolderName('https://www.xiaohongshu.com/')).toBe('小红书');
  });

  it('falls back to the Title-cased registrable label for unknown hosts', () => {
    expect(siteFolderName('https://example.com/q')).toBe('Example');
    expect(siteFolderName('https://news.unknownblog.com/')).toBe('Unknownblog');
    expect(siteFolderName('https://bbc.co.uk/news')).toBe('Bbc');
  });

  it('returns null for hostless URLs', () => {
    expect(siteFolderName('::not a url::')).toBeNull();
    expect(siteFolderName('')).toBeNull();
  });

  it('builds [领域, 站点] and folds aliases / unknown domains', () => {
    expect(buildCategoryPath('开发技术', 'https://github.com/')).toEqual(['开发技术', 'GitHub']);
    expect(buildCategoryPath('开发', 'https://react.dev/learn')).toEqual(['开发技术', 'React']);
    expect(buildCategoryPath('量子计算', 'https://example.com/')).toEqual(['其他', 'Example']);
    expect(buildCategoryPath(null, 'https://example.com/')).toEqual(['其他', 'Example']);
  });

  it('drops level 2 when the URL has no host', () => {
    expect(buildCategoryPath('开发技术', '::not a url::')).toEqual(['开发技术']);
  });
});

describe('normalizeCategoryPath — legacy → two levels, nothing dropped silently', () => {
  it('keeps an already canonical path untouched', () => {
    expect(normalizeCategoryPath(['开发技术', 'GitHub'])).toEqual(['开发技术', 'GitHub']);
    expect(normalizeCategoryPath(['阅读资讯'])).toEqual(['阅读资讯']);
  });

  it('folds a legacy domain alias and keeps the leaf', () => {
    expect(normalizeCategoryPath(['开发', 'React'])).toEqual(['开发技术', 'React']);
    expect(normalizeCategoryPath(['AI', 'arXiv'])).toEqual(['人工智能', 'arXiv']);
  });

  it('collapses paths deeper than two levels to [领域, 最深层]', () => {
    expect(normalizeCategoryPath(['开发技术', '前端开发', 'React'])).toEqual(['开发技术', 'React']);
    expect(normalizeCategoryPath(['A', 'B', 'C', 'D'])).toEqual(['A', 'D']);
  });

  it('collapses a duplicate leaf equal to the domain', () => {
    expect(normalizeCategoryPath(['开发技术', '开发技术'])).toEqual(['开发技术']);
  });

  it('keeps an unknown legacy domain verbatim (never merges user categories away)', () => {
    expect(normalizeCategoryPath(['量子计算', '论文'])).toEqual(['量子计算', '论文']);
    expect(normalizeCategoryPath(['量子计算'])).toEqual(['量子计算']);
  });

  it('treats 未分类 as the uncategorized bucket (null by default)', () => {
    expect(normalizeCategoryPath([UNCATEGORIZED_NAME])).toBeNull();
    expect(normalizeCategoryPath([UNCATEGORIZED_NAME, 'GitHub'])).toBeNull();
    expect(normalizeCategoryPath([UNCATEGORIZED_NAME, 'GitHub'], { collapseUncategorized: false })).toEqual([
      UNCATEGORIZED_NAME,
    ]);
  });

  it('keeps 成人内容 as a single special bucket', () => {
    expect(normalizeCategoryPath([ADULT_DOMAIN])).toEqual([ADULT_DOMAIN]);
    expect(normalizeCategoryPath([ADULT_DOMAIN, '某站点'])).toEqual([ADULT_DOMAIN]);
  });

  it('returns null for empty / blank input and clamps over-long segments', () => {
    expect(normalizeCategoryPath([])).toBeNull();
    expect(normalizeCategoryPath(null)).toBeNull();
    expect(normalizeCategoryPath(['  ', ''])).toBeNull();
    const out = normalizeCategoryPath(['开发技术', 'y'.repeat(80)]);
    expect(out).toEqual(['开发技术', 'y'.repeat(24)]);
  });
});

describe('stripFolderWrappers — browser shells and export session folders', () => {
  it('strips 书签栏 and the ✨ AI 整理 session folder', () => {
    expect(
      stripFolderWrappers(['书签栏', '✨ AI 整理 2026/12/31 10:00:00', '开发技术', 'GitHub']),
    ).toEqual(['开发技术', 'GitHub']);
  });

  it('handles other browser export roots and imported folders', () => {
    expect(stripFolderWrappers(['Bookmarks bar', '开发技术'])).toEqual(['开发技术']);
    expect(stripFolderWrappers(['Bookmarks Toolbar', 'Bookmarks Menu', '设计创意'])).toEqual([
      '设计创意',
    ]);
    expect(stripFolderWrappers(['收藏夹栏', '阅读资讯'])).toEqual(['阅读资讯']);
    expect(stripFolderWrappers(['导入的书签', '开发技术', 'GitHub'])).toEqual(['开发技术', 'GitHub']);
  });

  it('removes session folders anywhere but only leading wrappers', () => {
    expect(stripFolderWrappers(['我的分类', '✨ AI 整理 2026/1/1 00:00:00', '技术'])).toEqual([
      '我的分类',
      '技术',
    ]);
    // A user folder literally named 收藏夹 deeper in the tree survives.
    expect(stripFolderWrappers(['开发技术', '收藏夹'])).toEqual(['开发技术', '收藏夹']);
  });
});

describe('Netscape HTML export → parse round-trip', () => {
  it('recovers the canonical two-level path from the exported HTML', () => {
    const html = toNetscapeBookmarksHtml(
      [
        {
          bookmarkId: 'a',
          url: 'https://github.com/foo',
          title: 'GitHub 仓库',
          categoryPath: ['开发技术', '前端开发', 'GitHub'],
        },
        {
          bookmarkId: 'b',
          url: 'https://example.com/x',
          title: 'X',
          categoryPath: null,
        },
        {
          bookmarkId: 'c',
          url: 'https://figma.com/file',
          title: 'Figma 文件',
          categoryPath: ['设计创意', 'Figma'],
        },
      ],
      { generatedAt: 1_700_000_000, normalizeTitles: false },
    );

    const parsed = parseNetscapeHtml(html);
    expect(parsed.invalid).toBe(0);
    expect(parsed.items).toHaveLength(3);

    const recovered = parsed.items.map((item) => ({
      url: item.url,
      path: normalizeCategoryPath(stripFolderWrappers(item.folderPath)),
    }));

    expect(recovered).toContainEqual({ url: 'https://github.com/foo', path: ['开发技术', 'GitHub'] });
    expect(recovered).toContainEqual({ url: 'https://figma.com/file', path: ['设计创意', 'Figma'] });
    expect(recovered).toContainEqual({ url: 'https://example.com/x', path: null });
  });
});
