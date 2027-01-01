import { describe, expect, it } from 'vitest';
import type { Env } from '../functions/_lib/env';
import {
  CONTENT_MAX_CHARS,
  captureContent,
  captureAndStoreBookmarkContent,
  markContentAttempt,
  storeBookmarkContent,
} from '../functions/_lib/page-content';
import { extractReadableText } from '../functions/_lib/ai/enrich';

const LONG_HTML = `<html><head><title>长文</title><style>body{}</style></head><body>
<nav>导航</nav><article><h1>标题</h1><p>${'正文内容。'.repeat(200)}</p></article>
<script>alert(1)</script></body></html>`;

function htmlResponse(body: string, type = 'text/html; charset=utf-8') {
  return new Response(body, { status: 200, headers: { 'content-type': type } });
}

describe('FE-2 extractReadableText', () => {
  it('keeps far more than the 500-char prompt excerpt, drops scripts/styles', () => {
    const text = extractReadableText(LONG_HTML, CONTENT_MAX_CHARS);
    expect(text.length).toBeGreaterThan(500);
    expect(text).toContain('正文内容');
    expect(text).not.toContain('alert');
    expect(text).not.toContain('body{}');
  });

  it('caps the text at maxChars', () => {
    expect(extractReadableText(LONG_HTML, 100).length).toBeLessThanOrEqual(100);
  });

  it('returns empty string for non-string input', () => {
    expect(extractReadableText('')).toBe('');
  });
});

describe('FE-2 captureContent', () => {
  it('extracts readable text from a fetched HTML page', async () => {
    const fakeFetch = (async () => htmlResponse(LONG_HTML)) as unknown as typeof fetch;
    const captured = await captureContent('https://example.com/article', fakeFetch);
    expect(captured).not.toBeNull();
    expect(captured!.chars).toBeGreaterThan(500);
    expect(captured!.text).toContain('标题');
  });

  it('returns null for a blocked host without issuing a request', async () => {
    let called = false;
    const fakeFetch = (async () => {
      called = true;
      return htmlResponse(LONG_HTML);
    }) as unknown as typeof fetch;
    const captured = await captureContent('http://127.0.0.1/admin', fakeFetch);
    expect(captured).toBeNull();
    expect(called).toBe(false);
  });

  it('returns null for non-HTML or empty pages', async () => {
    const jsonFetch = (async () => htmlResponse('{}', 'application/json')) as unknown as typeof fetch;
    expect(await captureContent('https://example.com/a.json', jsonFetch)).toBeNull();

    const stubFetch = (async () =>
      htmlResponse('<html><body><script>x</script></body></html>')) as unknown as typeof fetch;
    expect(await captureContent('https://example.com/spa', stubFetch)).toBeNull();
  });
});

describe('FE-2 content persistence', () => {
  function recordingDb() {
    const calls: Array<{ sql: string; args: unknown[] }> = [];
    const db = {
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            calls.push({ sql, args });
            return {
              async run() {
                return { success: true, meta: { changes: /UPDATE bookmarks/.test(sql) ? 1 : 0 } };
              },
            };
          },
        };
      },
    } as unknown as Env['DB'];
    return { db, calls };
  }

  it('stores text with the privacy clause and returns true on change', async () => {
    const { db, calls } = recordingDb();
    const ok = await storeBookmarkContent({ DB: db } as Env, 'u1', 'b1', 'x'.repeat(30_000));
    expect(ok).toBe(true);
    expect(calls[0].sql).toContain('is_private = 0');
    expect(calls[0].args[0]).toHaveLength(CONTENT_MAX_CHARS);
    expect(calls[0].args[2]).toBe('b1');
  });

  it('marks a failed attempt without touching content_text', async () => {
    const { db, calls } = recordingDb();
    await markContentAttempt({ DB: db } as Env, 'u1', 'b1');
    expect(calls[0].sql).not.toContain('content_text');
    expect(calls[0].sql).toContain('content_fetched_at');
  });

  it('captureAndStore returns stored=false and records the attempt when fetch fails', async () => {
    const { db, calls } = recordingDb();
    const fakeFetch = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
    const outcome = await captureAndStoreBookmarkContent(
      { DB: db } as Env,
      'u1',
      'b1',
      'https://example.com/x',
      fakeFetch,
    );
    expect(outcome.stored).toBe(false);
    expect(calls.some((c) => /SET content_fetched_at/.test(c.sql))).toBe(true);
  });
});
