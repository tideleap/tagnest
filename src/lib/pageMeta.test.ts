import { describe, it, expect } from 'vitest';
import { PAGE_META, PAGE_TOTAL, SCOPE_PAGE_KEY, type PageKey } from './pageMeta';

describe('pageMeta — single source of truth for the IA', () => {
  const entries = Object.entries(PAGE_META) as [PageKey, (typeof PAGE_META)[PageKey]][];

  it('covers exactly PAGE_TOTAL destinations with unique, gapless indices', () => {
    expect(entries).toHaveLength(PAGE_TOTAL);
    const numbers = entries.map(([, m]) => Number(m.index.split(' / ')[0])).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: PAGE_TOTAL }, (_, i) => i + 1));
    for (const [, m] of entries) {
      expect(m.index).toMatch(new RegExp(`^\\d{2} / ${PAGE_TOTAL}$`));
    }
  });

  it('uses unique labels and keeps every section inside the five sidebar groups', () => {
    const labels = entries.map(([, m]) => m.label);
    expect(new Set(labels).size).toBe(labels.length);
    const sections = new Set(entries.map(([, m]) => m.section));
    expect([...sections].sort()).toEqual(['书签库', '洞察', '整理', '系统', '概览'].sort());
  });

  it('maps all five library scopes onto their own page key', () => {
    const keys = Object.values(SCOPE_PAGE_KEY);
    expect(new Set(keys).size).toBe(5);
    expect(keys.every((k) => PAGE_META[k].section === '书签库')).toBe(true);
    expect(PAGE_META[SCOPE_PAGE_KEY.all].label).toBe('全部书签');
    expect(PAGE_META[SCOPE_PAGE_KEY.inbox].label).toBe('收件箱');
  });
});
