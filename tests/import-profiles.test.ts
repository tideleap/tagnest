import { describe, expect, it } from 'vitest';
import { detectImportProfile, parseBySource, parseCsv, parseJson } from '../functions/_lib/import-parsers';

describe('FE-4 Pocket CSV export', () => {
  const pocket = [
    'title,url,time_added,tags,status',
    'Example,https://example.com/a,1620000001,"tech,reading",unread',
    'Old,https://example.com/b,1600000000,archive-it,archive',
  ].join('\n');

  it('parses url/title/tags/time_added/status', () => {
    const out = parseCsv(pocket);
    expect(out.items).toHaveLength(2);
    expect(out.items[0].url).toBe('https://example.com/a');
    expect(out.items[0].tagNames).toEqual(['tech', 'reading']);
    expect(out.items[0].addedAt).toBe('2021-05-03T00:00:01.000Z');
    expect(out.items[0].isArchived).toBe(false);
    expect(out.items[1].isArchived).toBe(true);
  });

  it('detects the profile and reports the column mapping', () => {
    const { profile, mapping } = detectImportProfile('pocket-export.csv', pocket, 'csv');
    expect(profile).toEqual({ id: 'pocket-csv', label: 'Pocket CSV 导出' });
    const fields = Object.fromEntries(mapping.map((m) => [m.field, m.from]));
    expect(fields.url).toBe('url');
    expect(fields.tags).toBe('tags');
    expect(fields.addedAt).toBe('time_added');
    expect(fields.isArchived).toBe('status');
  });
});

describe('FE-4 Raindrop CSV export', () => {
  const raindrop = [
    'id,title,note,excerpt,url,folder,tags,created,cover,highlights',
    '1,设计系统,我的笔记,一段摘录,https://example.com/d,Design,"ux,inspiration",2024-01-02T03:04:05.000Z,,',
  ].join('\n');

  it('maps excerpt→description, note, folder and tags', () => {
    const out = parseCsv(raindrop);
    expect(out.items[0].description).toBe('一段摘录');
    expect(out.items[0].note).toBe('我的笔记');
    expect(out.items[0].folderPath).toEqual(['Design']);
    expect(out.items[0].tagNames).toEqual(['ux', 'inspiration']);
    expect(out.items[0].title).toBe('设计系统');
  });

  it('detects the Raindrop profile with its mapping', () => {
    const { profile, mapping } = detectImportProfile('raindrop.csv', raindrop, 'csv');
    expect(profile.id).toBe('raindrop-csv');
    expect(mapping.find((m) => m.field === 'description')?.from).toBe('excerpt');
    expect(mapping.find((m) => m.field === 'folder')?.from).toBe('folder');
  });
});

describe('FE-4 Omnivore JSON export', () => {
  const omnivore = JSON.stringify({
    items: [
      {
        title: '长文',
        url: 'https://example.com/long',
        description: '描述文本',
        note: '笔记',
        labels: [{ name: 'read' }],
        state: 'ARCHIVED',
        savedAt: '2025-01-01T00:00:00.000Z',
      },
    ],
  });

  it('extracts labels as tags, state as archived, description and note', () => {
    const out = parseBySource('json', omnivore);
    expect(out.items).toHaveLength(1);
    expect(out.items[0].tagNames).toEqual(['read']);
    expect(out.items[0].isArchived).toBe(true);
    expect(out.items[0].description).toBe('描述文本');
    expect(out.items[0].note).toBe('笔记');
  });

  it('is detected as omnivore-json', () => {
    const { profile, mapping } = detectImportProfile('omnivore.json', omnivore, 'json');
    expect(profile.id).toBe('omnivore-json');
    expect(mapping.find((m) => m.field === 'isArchived')?.from).toBe('state');
  });

  it('still detects TagNest JSON and plain JSON', () => {
    const tagNest = JSON.stringify({ application: 'TagNest', version: 1, bookmarks: [] });
    expect(detectImportProfile('x.json', tagNest, 'json').profile.id).toBe('tagnest-json');

    const plain = JSON.stringify([{ url: 'https://a.example', title: 'A' }]);
    expect(detectImportProfile('x.json', plain, 'json').profile.id).toBe('json');
  });
});

describe('FE-4 HTML profile detection', () => {
  it('recognises a Pocket HTML export by its time_added attribute', () => {
    const pocketHtml = '<DL><DT><A HREF="https://a.example" TIME_ADDED="1620000001" TAGS="t">A</A></DL>';
    expect(detectImportProfile('pocket.html', pocketHtml, 'html').profile.id).toBe('pocket-html');
  });

  it('treats a plain Netscape file as html', () => {
    const html = '<DL><DT><A HREF="https://a.example" ADD_DATE="1620000001">A</A></DL>';
    const { profile, mapping } = detectImportProfile('bookmarks.html', html, 'html');
    expect(profile.id).toBe('html');
    expect(mapping.find((m) => m.field === 'addedAt')?.from).toBe('ADD_DATE 属性');
  });
});

describe('FE-4 parseJson description / archived tolerance', () => {
  it('ignores missing or non-string description/note', () => {
    const out = parseJson(JSON.stringify([{ url: 'https://a.example', description: 12, archived: 'nope' }]));
    expect(out.items[0].description).toBeNull();
    expect(out.items[0].isArchived).toBeUndefined();
  });
});
