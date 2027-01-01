import { describe, expect, it } from 'vitest';
import type { BookmarkScope, BookmarkSort } from '../shared/types';
import { buildSearchSnippet, buildWhere, parseSearchQuery, type ListParams } from '../functions/_lib/db';

const base: ListParams = {
  userId: 'u1',
  scope: 'all' as BookmarkScope,
  q: null,
  tagIds: [],
  matchAllTags: false,
  sort: 'created_desc' as BookmarkSort,
  cursor: null,
  limit: 10,
};

describe('FE-2 search operators', () => {
  it('keeps the original three-key shape when no filter is used', () => {
    const parsed = parseSearchQuery('react hooks');
    expect(parsed).toEqual({ tokens: ['react', 'hooks'], tags: [], domains: [] });
    expect('filters' in parsed).toBe(false);
  });

  it('parses is:favorite / is:archived / is:inbox / is:untagged', () => {
    const parsed = parseSearchQuery('is:favorite is:archived react');
    expect(parsed.tokens).toEqual(['react']);
    expect(parsed.filters?.states).toEqual(['favorite', 'archived']);
  });

  it('parses after:YYYY-MM-DD and has:snapshot / has:content', () => {
    const parsed = parseSearchQuery('after:2026-12-01 has:content has:snapshot');
    expect(parsed.filters?.after).toBe('2026-12-01');
    expect(parsed.filters?.has).toEqual(['content', 'snapshot']);
  });

  it('ignores malformed filter values instead of dropping the token', () => {
    const parsed = parseSearchQuery('after:yesterday is:weird has:video');
    expect(parsed.filters).toBeUndefined();
    expect(parsed.tokens).toContain('after:yesterday');
    expect(parsed.tokens).toContain('has:video');
  });

  it('builds SQL predicates for the new filters', () => {
    const favorite = buildWhere({ ...base, q: 'is:favorite' }, false);
    expect(favorite.sql).toContain('b.is_favorite = 1');

    const untagged = buildWhere({ ...base, q: 'is:untagged' }, false);
    expect(untagged.sql).toContain('NOT EXISTS (SELECT 1 FROM bookmark_tags');

    const after = buildWhere({ ...base, q: 'after:2026-12-01' }, false);
    expect(after.sql).toContain('b.created_at >= ?');
    expect(after.params).toContain('2026-12-01T00:00:00.000Z');

    const has = buildWhere({ ...base, q: 'has:content has:snapshot' }, false);
    expect(has.sql).toContain("COALESCE(b.content_text, '') <> ''");
    expect(has.sql).toContain('b.snapshot_key IS NOT NULL');
  });
});

describe('FE-2 buildSearchSnippet', () => {
  it('returns a window around the first matching token with ellipses', () => {
    const text = `${'前'.repeat(40)}目标关键词${'后'.repeat(40)}`;
    const snippet = buildSearchSnippet(text, ['目标关键词']);
    expect(snippet).toContain('目标关键词');
    expect(snippet!.startsWith('…')).toBe(true);
    expect(snippet!.endsWith('…')).toBe(true);
  });

  it('is case-insensitive and collapses whitespace', () => {
    const snippet = buildSearchSnippet('Hello\n\n  REACT hooks here', ['react']);
    expect(snippet).toBe('Hello REACT hooks here');
  });

  it('returns null when nothing matches or input is empty', () => {
    expect(buildSearchSnippet('nothing here', ['react'])).toBeNull();
    expect(buildSearchSnippet(null, ['react'])).toBeNull();
    expect(buildSearchSnippet('text', [])).toBeNull();
  });
});
