import type { ImportPreview, ImportPreviewItem } from '../../../shared/types';
import type { Env, RequestData } from '../../_lib/env';
import { requireUserId } from '../../_lib/auth';
import { ApiException, badRequestCode, json, tooLarge } from '../../_lib/http';
import { isoFromNow, nowIso, randomToken } from '../../_lib/ids';
import { detectImportProfile, detectSource, parseBySource } from '../../_lib/import-parsers';
import { decodeUploadBytes } from '../../_lib/encoding';
import { urlKey } from '../../_lib/urlkey';
import { createLogger } from '../../_lib/logger';
import { queryInChunks } from '../../_lib/db';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_ITEMS = 20_000;
/** Safety cap on the staged payload — comfortably under D1's row size limit. */
const MAX_STAGED_BYTES = 8 * 1024 * 1024;
const SAMPLE_SIZE = 50;
const STAGING_TTL_MS = 15 * 60 * 1000;

/** Returns true when the error is a user-facing ApiException (let it bubble). */
function isUserError(e: unknown): boolean {
  return e instanceof ApiException;
}

/**
 * Tells a D1 failure apart from a file/decode problem so we can message it.
 *
 * Three distinct outcomes, because three very different things can go wrong
 * and each deserves its own user message:
 *   - 'db'       a genuine D1/SQL failure → 503, "请稍后重试，无需修改文件"
 *                (retriable server-side, never the user's file).
 *   - 'network'  a transport blip (D1 cross-region fetch / cold start) → a
 *                retriable message that does NOT claim "数据库不可用", because
 *                the database itself is likely fine.
 *   - 'unknown'  everything else → 400, "文件无法处理" so the user re-exports.
 *
 * The `/fetch|network|Connection|ECONN|socket/` class was previously folded
 * into 'db', which mislabelled plain network hiccups as a database outage and
 * sent users into "服务器暂时不可用" loops. Splitting it keeps the honest
 * "please retry" while no longer blaming the database.
 */
function classifyUnexpected(e: unknown): 'db' | 'network' | 'unknown' {
  const msg = (e as { message?: string })?.message ?? '';
  // A real D1 / SQL error (this is the only thing that should say the
  // database is unavailable). "constraint" here is a SQLite constraint
  // violation; do NOT broaden this — a stray "Connection" must not land here.
  if (/D1_ERROR|D1 database|no such (table|column)|D1_|SQLITE|UNIQUE constraint|FOREIGN KEY constraint/i.test(msg)) {
    return 'db';
  }
  // Transport-level blip, not a database fault.
  if (/fetch failed|failed to fetch|ECONNREFUSED|ECONNRESET|network error|socket hang up|ETIMEDOUT|timed out|connection (reset|refused|closed|terminated)/i.test(msg)) {
    return 'network';
  }
  return 'unknown';
}

/**
 * Parses an uploaded file and stages the result.
 *
 * Preview and commit are separate calls so the user sees exactly what will be
 * written before anything touches the library.
 *
 * Robustness: this endpoint must never surface a raw 500 on user input. Any
 * unexpected exception is logged with full context (name/message/stack) and
 * converted to a 4xx with a specific, user-addressable message. Crucially, a
 * server-side database problem is reported as "请稍后重试" — NOT as a broken
 * file — so a transient D1 failure stops being mistaken for a bad export and
 * the user stops re-exporting a perfectly good file over and over.
 */
export const onRequestPost: PagesFunction<Env, string, RequestData> = async (ctx) => {
  const userId = requireUserId(ctx);
  const log = createLogger(ctx.env);

  try {
    return await handle(ctx, userId, log);
  } catch (e) {
    if (isUserError(e)) throw e;

    // Preserve the real cause in telemetry — name/message/stack — so a truly
    // unexpected failure can be diagnosed from the logs instead of guessing.
    // NOTE: log.error(event, err, props) — the Error must be the SECOND arg so
    // createLogger can flatten `error`/`stack`; passing an object here produced
    // `[object Object]` and buried the actual message (observed in prod logs).
    const cause = (e as Error) ?? new Error(String(e));
    log.error('import.preview_failed', cause, { userId });

    const kind = classifyUnexpected(e);
    if (kind === 'db') {
      // Server-side, transient, retriable — nothing to do with the user's file.
      throw new ApiException(
        503,
        'import_db_unavailable',
        '服务器数据处理暂时不可用，请稍等片刻后重试，无需修改文件',
      );
    }
    if (kind === 'network') {
      // A transport blip, not a database fault. Retriable, but don't tell the
      // user the database is down (it isn't).
      throw new ApiException(
        503,
        'import_network',
        '网络波动导致数据处理暂未完成，请稍等片刻后重试',
      );
    }

    // Not a recognised parse error, not a validation error — we report it as an
    // unreadable file so the user knows to re-export / re-check, and the log
    // above carries the real cause.
    throw new ApiException(400, 'import_unreadable', '服务器未能处理该文件，请确认文件未损坏或重新导出后再试');
  }
};

async function handle(
  ctx: { request: Request; env: Env },
  userId: string,
  log: ReturnType<typeof createLogger>,
): Promise<Response> {
  // Cloudflare Pages Functions rejects `multipart/form-data` uploads at the
  // *edge* (HTTP 503, before the function runs) once the body passes ~16 KB —
  // `request.formData()` has to buffer the whole body and the edge gateway
  // refuses it. So the browser sends the file as a JSON body ({fileName,
  // content}) instead, which streams through normally. We still accept
  // multipart for tiny files / legacy callers.
  const contentType = ctx.request.headers.get('content-type') ?? '';
  let fileName = '';
  let bytes: Uint8Array;

  if (contentType.includes('multipart/form-data')) {
    let form: FormData;
    try {
      form = await ctx.request.formData();
    } catch {
      throw badRequestCode('import_form', '请求不是合法的表单上传');
    }
    const entry = form.get('file');
    if (!entry || typeof entry === 'string') throw badRequestCode('import_no_file', '未收到文件');
    const file = entry as unknown as {
      size: number;
      name: string;
      arrayBuffer(): Promise<ArrayBuffer>;
    };
    if (typeof file.arrayBuffer !== 'function') throw badRequestCode('import_no_file', '未收到文件');
    if (file.size === 0) throw badRequestCode('import_empty', '文件为空');
    if (file.size > MAX_FILE_BYTES) throw tooLarge('文件超过 20 MB 上限，请先拆分或压缩后再导入');
    fileName = typeof file.name === 'string' ? file.name : '';
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch (e) {
      log.error('import.read_failed', e instanceof Error ? e : new Error(String(e)), { userId });
      throw badRequestCode('import_read', '读取文件失败，请重试');
    }
  } else {
    // JSON body: { fileName, content, encoding? } where `content` is base64 of
    // the *raw* file bytes. base64 (not text) preserves GBK / UTF-16 so the
    // server-side decoder still gets the original bytes. This path streams
    // through Cloudflare normally — no multipart edge 503.
    let payload: { fileName?: string; content?: unknown; encoding?: unknown };
    try {
      payload = await ctx.request.json();
    } catch {
      throw badRequestCode('import_form', '请求体必须是 JSON 或小于 16KB 的表单上传');
    }
    if (typeof payload.content !== 'string' || !payload.content) {
      throw badRequestCode('import_no_file', '未收到文件内容');
    }
    if (payload.encoding === 'base64') {
      const bin = atob(payload.content.replace(/\s+/g, ''));
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else {
      // Plain-text fallback (UTF-8 only — loses GBK/UTF-16).
      const enc = new TextEncoder().encode(payload.content);
      bytes = enc;
    }
    if (bytes.length === 0) throw badRequestCode('import_empty', '文件为空');
    if (bytes.length > MAX_FILE_BYTES) throw tooLarge('文件超过 20 MB 上限，请先拆分或压缩后再导入');
    fileName = typeof payload.fileName === 'string' ? payload.fileName : '';
  }

  // Encoding-aware decode. The old `file.text()` was always UTF-8 and mangled
  // GBK / UTF-16 Chinese exports into U+FFFD garbage.
  const { text, encoding } = decodeUploadBytes(bytes);
  log.info('import.parsing', { userId, bytes: bytes.length, encoding, fileName });

  const source = detectSource(fileName, text);
  let parsed;
  try {
    parsed = parseBySource(source, text);
  } catch (e) {
    log.error('import.parse_error', e instanceof Error ? e : new Error(String(e)), {
      userId,
      source,
      encoding,
    });
    throw badRequestCode(
      'import_parse',
      source === 'html'
        ? '未能解析该 HTML 书签文件，请确认它是浏览器（Chrome / Edge / Firefox / Safari）导出的书签'
        : '未能解析该文件，请确认文件格式正确（书签 HTML、JSON 或 CSV）',
    );
  }

  if (parsed.items.length === 0) {
    throw badRequestCode(
      'import_empty_parse',
      source === 'html'
        ? '未能从该文件解析出书签，请确认是浏览器导出的 HTML 书签文件'
        : '未能从该文件解析出书签，请检查文件格式',
    );
  }

  if (parsed.items.length > MAX_ITEMS) {
    throw tooLarge(`单次最多导入 ${MAX_ITEMS} 条，当前文件包含 ${parsed.items.length} 条`);
  }

  // Collapse within-file duplicates so preview and commit counts agree.
  const seen = new Set<string>();
  const unique: typeof parsed.items = [];
  let selfDuplicates = 0;

  for (const item of parsed.items) {
    const key = urlKey(item.url);
    if (seen.has(key)) {
      selfDuplicates += 1;
      continue;
    }
    seen.add(key);
    unique.push(item);
  }

  const existingKeys = await loadExistingKeys(ctx.env, userId, [...seen]);

  const previewItems: ImportPreviewItem[] = unique.map((item) => ({
    url: item.url,
    title: item.title,
    folderPath: item.folderPath,
    addedAt: item.addedAt,
    duplicate: existingKeys.has(urlKey(item.url)),
  }));

  const duplicates = previewItems.filter((i) => i.duplicate).length + selfDuplicates;
  const duplicateInUnique = previewItems.filter((i) => i.duplicate).length;
  const { profile, mapping } = detectImportProfile(fileName, text, source);
  const folders = [
    ...new Set(unique.flatMap((i) => i.folderPath).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));

  const token = randomToken(24);
  const payload = JSON.stringify(unique);
  if (payload.length > MAX_STAGED_BYTES) {
    throw tooLarge(`解析出的数据量过大（约 ${(payload.length / 1024).toFixed(0)} KB），请分多次导入`);
  }

  await ctx.env.DB.prepare(
    `INSERT INTO import_staging (token, user_id, source, payload, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  )
    .bind(token, userId, source, payload, nowIso(), isoFromNow(STAGING_TTL_MS))
    .run();

  // Opportunistic sweep of abandoned previews.
  await ctx.env.DB.prepare(`DELETE FROM import_staging WHERE expires_at < ?`)
    .bind(nowIso())
    .run();

  return json<ImportPreview>({
    token,
    source,
    total: unique.length,
    duplicates,
    invalid: parsed.invalid,
    folders: folders.slice(0, 200),
    sample: previewItems.slice(0, SAMPLE_SIZE),
    detected: profile,
    mapping,
    newCount: Math.max(0, unique.length - duplicateInUnique),
  });
}

/**
 * Duplicate lookup, D1-parameter-limit-safe (see queryInChunks / D1_IN_CHUNK).
 * A 20k-bookmark export previously blew past D1's 100-param cap and every large
 * import returned HTTP 503 "服务器暂时不可用".
 */
async function loadExistingKeys(
  env: Env,
  userId: string,
  keys: string[],
): Promise<Set<string>> {
  const unique = [...new Set(keys)];
  const rows = await queryInChunks<{ url_key: string }, string>(
    env.DB,
    unique,
    [userId],
    (ph) =>
      `SELECT url_key FROM bookmarks WHERE user_id = ? AND deleted_at IS NULL AND url_key IN (${ph})`,
    (r) => r.url_key,
  );
  return new Set(rows);
}
