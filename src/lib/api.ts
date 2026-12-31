import type { ApiError } from '@shared/types';

const BASE = '/api';

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, string> | undefined;
  /** True when retrying as-is may succeed (429 / 5xx / network blip). */
  readonly retriable: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, string>,
    retriable = status >= 500 || status === 408 || status === 425 || status === 429,
  ) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.retriable = retriable;
  }

  get isAuthError() {
    return this.status === 401;
  }
}

/** Set by the auth store; kept in memory only. */
let accessToken: string | null = null;
let onUnauthorized: (() => void) | null = null;
/**
 * Optional personal access key. When set, it is sent as `X-API-Key` so the
 * backend's key-auth path (scopes + non-session buckets) is usable from the
 * browser. The session bearer still wins when both are present, which is the
 * case on the management screens — there the key is irrelevant.
 */
let apiKey: string | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function setApiKey(token: string | null) {
  apiKey = token;
}

export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

/**
 * Single-flight session refresh.
 *
 * Access tokens live 15 minutes; the refresh cookie lives much longer. Any
 * 401 on a normal request therefore means "the access token expired", not
 * "the user signed out" — so the request layer asks `/auth/refresh` for a new
 * token and retries once before declaring the session dead. Concurrent 401s
 * share the same in-flight refresh so a burst of queries triggers one call
 * (and one rotation of the refresh cookie) rather than N.
 */
let refreshPromise: Promise<boolean> | null = null;

async function performRefresh(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { accessToken?: string } | null;
    if (!data?.accessToken) return false;
    setAccessToken(data.accessToken);
    return true;
  } catch {
    return false;
  }
}

export function refreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = performRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/**
 * Default request deadline.
 *
 * Without one, a stalled connection leaves the promise pending forever: React
 * Query never sees a failure, so it never retries and the spinner never stops.
 * A bounded wait turns "hung" into "failed", which the UI already knows how to
 * render.
 */
export const DEFAULT_TIMEOUT_MS = 15_000;
/** Exports stream the whole library; they get a longer leash. */
export const DOWNLOAD_TIMEOUT_MS = 60_000;

/**
 * Distinguishes an expired deadline from a genuine network fault.
 *
 * `AbortSignal.timeout()` rejects with a `TimeoutError` DOMException, while a
 * caller-initiated abort raises `AbortError`. Both surface here as exceptions
 * from `fetch`, and the user-facing wording should not be the same.
 */
export function classifyFetchFailure(error: unknown): HttpError {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'TimeoutError') {
    return new HttpError(0, 'timeout', '请求超时，请稍后重试', undefined, true);
  }
  if (name === 'AbortError') {
    return new HttpError(0, 'aborted', '请求已取消', undefined, false);
  }
  return new HttpError(0, 'network_error', '网络连接失败，请检查网络后重试', undefined, true);
}

/**
 * Merges the caller's abort signal (if any) with the deadline.
 *
 * `AbortSignal.any` is the modern spelling; older engines fall back to the
 * timeout alone rather than losing the deadline entirely.
 */
function withDeadline(signal: AbortSignal | null | undefined, ms: number): AbortSignal {
  const deadline = AbortSignal.timeout(ms);
  if (!signal) return deadline;
  const any = (AbortSignal as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  return any ? any([signal, deadline]) : deadline;
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** Bypass the 401 -> logout hook, used by the refresh call itself. */
  skipAuthRedirect?: boolean;
  /** Override the request deadline; defaults to `DEFAULT_TIMEOUT_MS`. */
  timeoutMs?: number;
  /** Internal: set after a 401-triggered refresh so the retry happens only once. */
  retried?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, skipAuthRedirect, headers, timeoutMs, signal, retried, ...rest } = options;

  const isFormData = body instanceof FormData;
  const finalHeaders = new Headers(headers);

  if (!isFormData && body !== undefined) {
    finalHeaders.set('Content-Type', 'application/json');
  }
  if (accessToken) {
    finalHeaders.set('Authorization', `Bearer ${accessToken}`);
  } else if (apiKey) {
    finalHeaders.set('X-API-Key', apiKey);
  }

  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...rest,
      headers: finalHeaders,
      credentials: 'include',
      signal: withDeadline(signal, timeoutMs ?? DEFAULT_TIMEOUT_MS),
      body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    throw classifyFetchFailure(error);
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const err = payload as ApiError | null;
    if (response.status === 401 && !skipAuthRedirect) {
      // Expired access token: refresh silently and replay the request once.
      if (!retried && (await refreshSession())) {
        return request<T>(path, { ...options, retried: true });
      }
      onUnauthorized?.();
    }
    throw new HttpError(
      response.status,
      err?.error?.code ?? 'unknown',
      err?.error?.message ?? `请求失败（${response.status}）`,
      err?.error?.details,
      err?.error?.retriable,
    );
  }

  return payload as T;
}

/** Live progress pushed by a NDJSON stream (e.g. the import commit). */
export interface ImportProgress {
  done: number;
  total: number;
  skipped: number;
  failed: number;
}

/**
 * POSTs to a NDJSON-streaming endpoint and parses it line by line.
 *
 * The import commit spills progress as batches land; buffering to `.text()`
 * would hide that entirely. This reads the body incrementally, fires
 * `onProgress` for each `{"type":"progress",...}` line, and resolves with the
 * final `{"type":"result",...}` object. Auth and the deadline mirror `request()`.
 */
export async function requestNdjson<T>(
  path: string,
  body: unknown,
  onProgress: (p: ImportProgress) => void,
  options: { timeoutMs?: number; signal?: AbortSignal; retried?: boolean } = {},
): Promise<T> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  else if (apiKey) headers.set('X-API-Key', apiKey);

  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers,
      credentials: 'include',
      signal: withDeadline(options.signal, options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      body: JSON.stringify(body),
    });
  } catch (error) {
    throw classifyFetchFailure(error);
  }

  if (!response.ok) {
    // Error bodies are plain JSON; surface the `error.message` when present.
    let message = `请求失败（${response.status}）`;
    try {
      const text = await response.text();
      const parsed: { error?: { message?: string } } | null = JSON.parse(text);
      if (parsed?.error?.message) message = parsed.error.message;
    } catch {
      /* keep the fallback message */
    }
    if (response.status === 401) {
      if (!options.retried && (await refreshSession())) {
        return requestNdjson<T>(path, body, onProgress, { ...options, retried: true });
      }
      onUnauthorized?.();
    }
    throw new HttpError(response.status, 'import_failed', message);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new HttpError(0, 'network_error', '流式读取出错');

  const decoder = new TextDecoder();
  let buffer = '';
  let result: T | null = null;

  // Parse one NDJSON element from the start of `buffer`. Splits on `\n`; a
  // line that isn't valid JSON (or is a transport progress frame) is skipped.
  const consume = (s: string) => {
    const line = s.trim();
    if (!line) return;
    let msg: { type?: string } & Record<string, unknown>;
    try {
      msg = JSON.parse(line);
    } catch {
      return; // partial / non-JSON chip — ignore
    }
    if (msg.type === 'progress' && typeof msg.done === 'number') {
      onProgress({
        done: msg.done,
        total: typeof msg.total === 'number' ? msg.total : 0,
        skipped: typeof msg.skipped === 'number' ? msg.skipped : 0,
        failed: typeof msg.failed === 'number' ? msg.failed : 0,
      });
    } else if (msg.type === 'result') {
      // Drop our transport-only `type` field so the resolved value matches
      // the declared result shape exactly.
      const { type: _omit, ...payload } = msg;
      result = payload as T;
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (value) buffer += decoder.decode(value, { stream: true });

      let nl: number;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        consume(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
      }

      if (done) break;
    }
    // Flush any multi-byte sequence the incremental decoder still holds, and
    // then the trailing chunk (a result line may arrive without a trailing
    // newline after a proxy finalises/truncates the stream).
    buffer += decoder.decode();
    if (buffer.trim()) consume(buffer);
  } catch (error) {
    throw classifyFetchFailure(error);
  } finally {
    reader.releaseLock();
  }

  if (result === null) throw new HttpError(0, 'import_failed', '导入未返回结果');
  return result;
}

export const api = {
  get: <T>(path: string, init?: RequestOptions) => request<T>(path, { ...init, method: 'GET' }),
  post: <T>(path: string, body?: unknown, init?: RequestOptions) =>
    request<T>(path, { ...init, method: 'POST', body }),
  patch: <T>(path: string, body?: unknown, init?: RequestOptions) =>
    request<T>(path, { ...init, method: 'PATCH', body }),
  put: <T>(path: string, body?: unknown, init?: RequestOptions) =>
    request<T>(path, { ...init, method: 'PUT', body }),
  delete: <T>(path: string, init?: RequestOptions) =>
    request<T>(path, { ...init, method: 'DELETE' }),
};

/**
 * Fetches a file response as a Blob.
 *
 * Downloads cannot go through `request()` — the payload is not JSON — but they
 * still need the bearer token, so a bare `fetch` would 401. The access token
 * lives in memory only; there is no cookie the browser could fall back on.
 */
export async function downloadBlob(
  path: string,
  retried = false,
): Promise<{ blob: Blob; filename: string | null }> {
  const headers = new Headers();
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  else if (apiKey) headers.set('X-API-Key', apiKey);

  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      headers,
      credentials: 'include',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
  } catch (error) {
    throw classifyFetchFailure(error);
  }

  if (!response.ok) {
    if (response.status === 401) {
      if (!retried && (await refreshSession())) return downloadBlob(path, true);
      onUnauthorized?.();
    }
    throw new HttpError(response.status, 'download_failed', `导出失败（${response.status}）`);
  }

  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = /filename="?([^"';]+)"?/i.exec(disposition);

  return { blob: await response.blob(), filename: match?.[1] ?? null };
}

/** Builds a query string, dropping empty values so URLs stay readable. */
export function qs(params: Record<string, string | number | boolean | string[] | null | undefined>) {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length > 0) sp.set(key, value.join(','));
    } else {
      sp.set(key, String(value));
    }
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}
