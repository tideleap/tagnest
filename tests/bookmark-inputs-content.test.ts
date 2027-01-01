import { describe, expect, it } from 'vitest';
import { loadBookmarkInputs } from '../functions/_lib/ai/store';
import { createAiDb, type AiDb } from '../tests/helpers/aiDb';

const USER = 'u1';

function seedDb(): AiDb {
  return createAiDb({
    bookmarks: [
      {
        id: 'b1',
        user_id: USER,
        url: 'https://example.com/a',
        title: 'With content',
        description: null,
        deleted_at: null,
        ai_summary: null,
        created_at: '2027-01-01T00:00:00.000Z',
        content_text: '  quantum   computing\n  explained   for beginners  ',
      },
      {
        id: 'b2',
        user_id: USER,
        url: 'https://example.com/b',
        title: 'Without content',
        description: 'plain description',
        deleted_at: null,
        ai_summary: null,
        created_at: '2027-01-01T00:00:01.000Z',
      },
      {
        id: 'b3',
        user_id: USER,
        url: 'https://example.com/c',
        title: 'Blank content',
        description: null,
        deleted_at: null,
        ai_summary: null,
        created_at: '2027-01-01T00:00:02.000Z',
        content_text: '   ',
      },
    ],
  });
}

describe('loadBookmarkInputs — persisted content as the classify excerpt (FE-2 bridge)', () => {
  it('attaches pageExcerpt from content_text, whitespace-collapsed and capped', async () => {
    const db = seedDb();
    const inputs = await loadBookmarkInputs({ DB: db.db } as never, USER, ['b1']);
    expect(inputs).toHaveLength(1);
    const first = inputs[0] as { pageExcerpt?: string };
    expect(first.pageExcerpt).toBe('quantum computing explained for beginners');
  });

  it('omits pageExcerpt when content_text is missing or blank', async () => {
    const db = seedDb();
    const inputs = await loadBookmarkInputs({ DB: db.db } as never, USER, ['b2', 'b3']);
    expect(inputs).toHaveLength(2);
    for (const input of inputs) {
      expect('pageExcerpt' in input).toBe(false);
    }
  });

  it('caps the excerpt at the prompt budget (500 chars)', async () => {
    const db = createAiDb({
      bookmarks: [
        {
          id: 'b1',
          user_id: USER,
          url: 'https://example.com/long',
          title: 'Long',
          description: null,
          deleted_at: null,
          ai_summary: null,
          created_at: '2027-01-01T00:00:00.000Z',
          content_text: 'x'.repeat(1200),
        },
      ],
    });
    const inputs = await loadBookmarkInputs({ DB: db.db } as never, USER, ['b1']);
    const first = inputs[0] as { pageExcerpt?: string };
    expect(first.pageExcerpt?.length).toBe(500);
  });
});
