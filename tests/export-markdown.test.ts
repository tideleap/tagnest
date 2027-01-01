import { describe, expect, it } from 'vitest';
import type { Env } from '../functions/_lib/env';
import {
  bookmarkMarkdown,
  collectMarkdownEntries,
  markdownSlug,
  renderMarkdownZip,
  type ExportRow,
} from '../functions/api/export';
import { buildZip, crc32 } from '../functions/_lib/zip';

function row(extra: Partial<ExportRow> = {}): ExportRow {
  return {
    id: 'abcdef1234567890',
    url: 'https://example.com/post',
    title: '中文标题: 测试/样例',
    description: '描述',
    note: '我的笔记',
    ai_summary: null,
    is_favorite: 1,
    is_archived: 0,
    visit_count: 2,
    last_visited_at: null,
    manual_order: 0,
    snapshot_key: null,
    snapshot_keys: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-02T00:00:00.000Z',
    deleted_at: null,
    tags: 'tech' + String.fromCharCode(31) + 'reading',
    content_text: '正文全文内容',
    ...extra,
  };
}

function makeDb(rows: ExportRow[]) {
  let served = false;
  return {
    prepare(sql: string) {
      return {
        bind() {
          return this;
        },
        async all() {
          if (/FROM collections/.test(sql)) return { results: [] };
          if (/collection_bookmarks/.test(sql)) return { results: [] };
          if (served) return { results: [] };
          served = true;
          return { results: rows };
        },
      };
    },
  } as unknown as Env['DB'];
}

describe('FE-5 markdownSlug', () => {
  it('keeps CJK, drops unsafe filesystem characters, appends a short id', () => {
    const slug = markdownSlug('中文标题: 测试/样例', 'abcdef1234567890');
    expect(slug).toBe('中文标题-测试-样例-abcdef12');
    expect(/[\\/:*?"<>|]/.test(slug)).toBe(false);
  });

  it('falls back to bookmark when the title is empty', () => {
    expect(markdownSlug('', 'id1234567890')).toBe('bookmark-id123456');
  });
});

describe('FE-5 bookmarkMarkdown', () => {
  it('emits YAML frontmatter with tags, collections and flags', () => {
    const md = bookmarkMarkdown(row(), ['Design'], false);
    expect(md.startsWith('---\n')).toBe(true);
    expect(md).toContain('tags: ["tech", "reading"]');
    expect(md).toContain('collections: ["Design"]');
    expect(md).toContain('favorite: true');
    expect(md).toContain('archived: false');
    expect(md).toContain('## 笔记');
    expect(md).toContain('我的笔记');
    expect(md).not.toContain('## 正文');
  });

  it('includes page content only when asked', () => {
    const md = bookmarkMarkdown(row(), [], true);
    expect(md).toContain('## 正文');
    expect(md).toContain('正文全文内容');
  });
});

describe('FE-5 Markdown bundle', () => {
  it('collects index.md plus one note per bookmark with content by default', async () => {
    const db = makeDb([row()]);
    const bundle = await collectMarkdownEntries(
      { env: { DB: db } as Env, userId: 'u1', includeTrash: false, includeContent: true },
      { includeTags: true, includeMetadata: true, includeVisits: true, pretty: false, includeContent: true },
      '2027-01-01T00:00:00.000Z',
    );
    expect(bundle.bookmarks).toBe(1);
    const names = bundle.entries.map((e) => e.name);
    expect(names[0]).toBe('index.md');
    expect(names[1]).toBe('bookmarks/中文标题-测试-样例-abcdef12.md');
    const index = new TextDecoder().decode(bundle.entries[0].data);
    expect(index).toContain('TagNest 书签库');
    expect(index).toContain('bookmarks/中文标题-测试-样例-abcdef12.md');
  });

  it('produces a zip archive whose local header and entry names are present', async () => {
    const db = makeDb([row()]);
    const bytes = await renderMarkdownZip(
      { env: { DB: db } as Env, userId: 'u1', includeTrash: false, includeContent: false },
      { includeTags: true, includeMetadata: true, includeVisits: true, pretty: false, includeContent: false },
      '2027-01-01T00:00:00.000Z',
    );
    // Local file header signature PK\x03\x04 and EOCD signature PK\x05\x06.
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
    const latin = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
    expect(latin).toContain('index.md');
    const tail = new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 22)));
    expect(tail.startsWith('PK\u0005\u0006')).toBe(true);
  });
});

describe('FE-5 zip primitives', () => {
  it('computes the standard CRC-32 check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('stores entries uncompressed with sizes recorded', () => {
    const data = new TextEncoder().encode('hello');
    const zip = buildZip([{ name: 'a.txt', data }]);
    const view = new DataView(zip.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0); // STORE
    expect(view.getUint32(18, true)).toBe(5);
    expect(view.getUint32(22, true)).toBe(5);
  });
});
