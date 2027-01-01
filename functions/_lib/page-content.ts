/**
 * FE-2 — persisted page content.
 *
 * Captures the readable text of a bookmark's page and stores it on the row so
 * it can be searched (bookmarks_fts), read (later reading views) and exported.
 * Reuses the SSRF-safe fetcher and HTML-to-text extractor from the AI
 * enrichment pipeline — the only difference is the length cap (20k chars vs
 * the 500-char prompt excerpt).
 *
 * Privacy: callers must only pass visible, non-private bookmarks. The UPDATE
 * statements repeat PRIVATE_BOOKMARK_CLAUSE so a vaulted row can never be
 * written even if a caller gets it wrong.
 */
import type { Env } from './env';
import { PRIVATE_BOOKMARK_CLAUSE } from './db';
import { extractReadableText, fetchPageHtml } from './ai/enrich';
import { isBlockedHost } from './ssrf';
import { parseUrl } from './urlkey';
import { nowIso } from './ids';

/** Hard cap on stored page text (characters). Keeps D1 rows and FTS lean. */
export const CONTENT_MAX_CHARS = 20_000;
/** Bytes of HTML read per capture (enough for an article page). */
export const CONTENT_FETCH_MAX_BYTES = 600_000;

export interface CapturedContent {
  text: string;
  chars: number;
}

/**
 * Fetches and extracts readable text for one URL. Returns null when the page
 * is unreachable, blocked (private/internal host), not HTML, or yields no
 * usable text (e.g. a JS-only shell).
 */
export async function captureContent(
  url: string,
  fetchImpl?: typeof fetch,
): Promise<CapturedContent | null> {
  const parsed = parseUrl(url);
  if (!parsed || isBlockedHost(parsed.hostname)) return null;
  const html = await fetchPageHtml(url, {
    maxBytes: CONTENT_FETCH_MAX_BYTES,
    fetchImpl,
  });
  if (!html) return null;
  const text = extractReadableText(html, CONTENT_MAX_CHARS).trim();
  if (text.length < 20) return null;
  return { text, chars: text.length };
}

/** Stores extracted text and stamps the attempt time. False when the row is hidden/gone. */
export async function storeBookmarkContent(
  env: Env,
  userId: string,
  bookmarkId: string,
  text: string,
): Promise<boolean> {
  const ts = nowIso();
  const res = await env.DB.prepare(
    `UPDATE bookmarks AS b
        SET content_text = ?, content_fetched_at = ?
      WHERE b.id = ? AND b.user_id = ? AND b.deleted_at IS NULL AND ${PRIVATE_BOOKMARK_CLAUSE}`,
  )
    .bind(text.slice(0, CONTENT_MAX_CHARS), ts, bookmarkId, userId)
    .run();
  return Number((res as { meta?: { changes?: number } }).meta?.changes ?? 0) > 0;
}

/**
 * Records a failed attempt without touching any previously stored text, so
 * backfill does not retry a permanently unreachable page in a tight loop.
 */
export async function markContentAttempt(
  env: Env,
  userId: string,
  bookmarkId: string,
): Promise<void> {
  await env.DB.prepare(
    `UPDATE bookmarks AS b
        SET content_fetched_at = ?
      WHERE b.id = ? AND b.user_id = ? AND b.deleted_at IS NULL AND ${PRIVATE_BOOKMARK_CLAUSE}`,
  )
    .bind(nowIso(), bookmarkId, userId)
    .run();
}

export interface ContentCaptureOutcome {
  stored: boolean;
  chars: number;
}

/** Fetch + store for one bookmark; never throws (callers map null → message). */
export async function captureAndStoreBookmarkContent(
  env: Env,
  userId: string,
  bookmarkId: string,
  url: string,
  fetchImpl?: typeof fetch,
): Promise<ContentCaptureOutcome> {
  const captured = await captureContent(url, fetchImpl);
  if (!captured) {
    await markContentAttempt(env, userId, bookmarkId);
    return { stored: false, chars: 0 };
  }
  const ok = await storeBookmarkContent(env, userId, bookmarkId, captured.text);
  return { stored: ok, chars: ok ? captured.chars : 0 };
}
