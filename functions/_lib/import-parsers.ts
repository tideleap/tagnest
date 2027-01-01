import { canonicalUrl } from './urlkey';

export interface ParsedItem {
  url: string;
  title: string;
  folderPath: string[];
  addedAt: string | null;
  tagNames: string[];
  /**
   * Y4: snapshot references carried by a TagNest→TagNest migration package.
   * Absent for browser/CSV imports; present only when the source file is a
   * TagNest JSON export that embedded them.
   */
  snapshotKey?: string | null;
  snapshotKeys?: string[];
  /** FE-4: optional fields recognised from richer exports (Pocket/Raindrop/Omnivore). */
  description?: string | null;
  note?: string | null;
  /** Already-archived state from the source (Pocket `status=archive`, Omnivore ARCHIVED). */
  isArchived?: boolean;
}

export interface ParseOutcome {
  items: ParsedItem[];
  /** Rows that were present but unusable — bad URLs, empty lines, junk. */
  invalid: number;
}

/* ------------------------------------------------------------------ *
 * Shared helpers
 * ------------------------------------------------------------------ */

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X'
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      // A malformed or out-of-range code point (e.g. > 0x10FFFF or a lone
      // surrogate) would make String.fromCodePoint throw and take down the
      // whole import. Resist that: if it isn't a legal code point, emit the
      // original entity as-is rather than failing.
      if (
        Number.isFinite(code) &&
        code > 0 &&
        code <= 0x10ffff &&
        !(code >= 0xd800 && code <= 0xdfff)
      ) {
        return String.fromCodePoint(code);
      }
      return match;
    }
    return ENTITIES[body.toLowerCase()] ?? match;
  });
}

/** Netscape exports store ADD_DATE as Unix seconds; some tools use milliseconds. */
function timestampToIso(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  const ms = n > 1e12 ? n : n * 1000;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function attr(tag: string, name: string): string | null {
  const re = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = re.exec(tag);
  if (!m) return null;
  return decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
}

/* ------------------------------------------------------------------ *
 * Netscape bookmark HTML
 * ------------------------------------------------------------------ */

/**
 * Parses the Netscape bookmark format exported by Chrome, Firefox, Edge,
 * Safari and every bookmark service worth importing from.
 *
 * The format is not valid HTML — <DT> and <p> are routinely left unclosed —
 * so a DOM parser is the wrong tool. A token scanner over <DL>/<H3>/<A>
 * reconstructs the folder tree reliably, which is what actually matters:
 * folders are the only structure the file carries, and they become tags.
 */
export function parseNetscapeHtml(source: string): ParseOutcome {
  const items: ParsedItem[] = [];
  let invalid = 0;

  const token = /<dl[^>]*>|<\/dl\s*>|<h3[^>]*>([\s\S]*?)<\/h3>|<a\s([^>]*)>([\s\S]*?)<\/a>/gi;

  const stack: string[] = [];
  let pendingFolder: string | null = null;

  let match: RegExpExecArray | null;
  while ((match = token.exec(source)) !== null) {
    const raw = match[0].toLowerCase();

    if (raw.startsWith('<dl')) {
      // A <DL> always opens the body of the folder named by the preceding
      // <H3>; the root list has no heading, hence the empty push.
      stack.push(pendingFolder ?? '');
      pendingFolder = null;
      continue;
    }

    if (raw.startsWith('</dl')) {
      stack.pop();
      continue;
    }

    if (raw.startsWith('<h3')) {
      pendingFolder = decodeEntities(match[1] ?? '')
        .replace(/<[^>]*>/g, '')
        .trim();
      continue;
    }

    // <A ...>
    const attrs = match[2] ?? '';
    const href = attr(attrs, 'href');
    const url = href ? canonicalUrl(href) : null;

    if (!url) {
      // Chrome writes place:// entries for smart folders; they are noise.
      invalid += 1;
      continue;
    }

    let title = '';
    try {
      title = decodeEntities(match[3] ?? '')
        .replace(/<[^>]*>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    } catch {
      // A pathological title (e.g. a broken character entity) must never take
      // down the whole import — fall back to the raw fragment.
      title = (match[3] ?? '').replace(/<[^>]*>/g, '').trim();
    }

    // Some exporters (Pocket, Raindrop) already carry tags in an attribute.
    let tagNames: string[] = [];
    try {
      const tagAttr = attr(attrs, 'tags');
      tagNames = tagAttr
        ? tagAttr
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        : [];
    } catch {
      tagNames = [];
    }

    items.push({
      url,
      title,
      folderPath: stack.filter(Boolean),
      addedAt: timestampToIso(attr(attrs, 'add_date')),
      tagNames,
    });
  }

  return { items, invalid };
}

/* ------------------------------------------------------------------ *
 * JSON
 * ------------------------------------------------------------------ */

/** Accepts a TagNest export, a bare array, or the common `{ bookmarks: [] }` shape. */
export function parseJson(source: string): ParseOutcome {
  let data: unknown;
  try {
    data = JSON.parse(source);
  } catch {
    return { items: [], invalid: 0 };
  }

  const list = Array.isArray(data)
    ? data
    : Array.isArray((data as { bookmarks?: unknown }).bookmarks)
      ? (data as { bookmarks: unknown[] }).bookmarks
      : Array.isArray((data as { items?: unknown }).items)
        ? (data as { items: unknown[] }).items
        : [];

  const items: ParsedItem[] = [];
  let invalid = 0;

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') {
      invalid += 1;
      continue;
    }
    const rec = entry as Record<string, unknown>;
    const url = canonicalUrl(String(rec.url ?? rec.uri ?? rec.href ?? ''));
    if (!url) {
      invalid += 1;
      continue;
    }

    const rawTags = rec.tags ?? rec.tagNames ?? rec.labels;
    const tagNames = Array.isArray(rawTags)
      ? rawTags
          .map((t) =>
            typeof t === 'string' ? t : t && typeof t === 'object' ? String((t as { name?: unknown }).name ?? '') : '',
          )
          .map((t) => t.trim())
          .filter(Boolean)
      : typeof rawTags === 'string'
        ? rawTags.split(',').map((t) => t.trim()).filter(Boolean)
        : [];

    // Scheme v2 category exports carry `categoryPath` (array) / `category`;
    // generic bookmark exports carry `folder` / `folderPath` / `collection`.
    // All of them are the folder path for our purposes. String paths may be
    // separated by `>` (TagNest), `/` (folders) or `|`.
    const folder =
      rec.categoryPath ?? rec.category ?? rec.folder ?? rec.folderPath ?? rec.collection;
    const folderPath = Array.isArray(folder)
      ? folder.map(String).map((s) => s.trim()).filter(Boolean)
      : typeof folder === 'string' && folder.trim()
        ? folder.split(/[>/|]/).map((s) => s.trim()).filter(Boolean)
        : [];

    // Y4: preserve snapshot references from a TagNest export so they survive a
    // TagNest→TagNest migration. Other formats leave these undefined and the
    // commit handler writes NULL/empty for them.
    const snapKeyRaw = rec.snapshotKey ?? rec.snapshot_key;
    const snapshotKey = typeof snapKeyRaw === 'string' ? snapKeyRaw : null;
    const snapKeysRaw = rec.snapshotKeys ?? rec.snapshot_keys;
    let snapshotKeys: string[] = [];
    if (Array.isArray(snapKeysRaw)) {
      snapshotKeys = snapKeysRaw.filter((k): k is string => typeof k === 'string');
    } else if (typeof snapKeysRaw === 'string') {
      try {
        const arr = JSON.parse(snapKeysRaw);
        if (Array.isArray(arr)) snapshotKeys = arr.filter((k): k is string => typeof k === 'string');
      } catch {
        snapshotKeys = [];
      }
    }

    items.push({
      url,
      title: String(rec.title ?? rec.name ?? '').replace(/\s+/g, ' ').trim(),
      folderPath,
      addedAt: normaliseDate(rec.createdAt ?? rec.created ?? rec.addedAt ?? rec.date),
      tagNames,
      snapshotKey,
      snapshotKeys,
      description: stringOrNull(rec.description ?? rec.excerpt ?? rec.summary),
      note: stringOrNull(rec.note ?? rec.notes),
      isArchived: boolish(rec.isArchived ?? rec.archived ?? rec.state),
    });
  }

  return { items, invalid };
}

function stringOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  return s ? s : null;
}

/** Interprets common archived representations across exports. */
function boolish(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (!v) return undefined;
    if (['archive', 'archived', 'true', '1', 'yes'].includes(v)) return true;
    if (['unread', 'inbox', 'active', 'false', '0', 'no'].includes(v)) return false;
  }
  return undefined;
}

function normaliseDate(value: unknown): string | null {
  if (typeof value === 'number') return timestampToIso(String(value));
  if (typeof value !== 'string' || !value.trim()) return null;
  if (/^\d+$/.test(value.trim())) return timestampToIso(value.trim());
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/* ------------------------------------------------------------------ *
 * CSV
 * ------------------------------------------------------------------ */

/** RFC 4180 field splitter: handles quoted fields, escaped quotes and CRLF. */
export function parseCsvRows(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];

    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }

  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);

  return rows;
}

const URL_HEADERS = ['url', 'uri', 'href', 'link', 'given_url', '网址', '链接', '地址'];
const TITLE_HEADERS = ['title', 'name', 'given_title', 'description', '标题', '名称'];
const TAG_HEADERS = ['tags', 'tag', 'labels', 'keywords', '标签'];
const FOLDER_HEADERS = ['folder', 'folders', 'collection', 'category', '文件夹', '分类'];
const DATE_HEADERS = [
  'created',
  'created_at',
  'createdat',
  'date',
  'added',
  'added_at',
  'add_date',
  'time',
  'time_added',
  'saved_at',
];
/** FE-4: richer columns recognised on Pocket / Raindrop / Omnivore exports. */
const DESCRIPTION_HEADERS = ['description', 'excerpt', 'summary', '摘要', '描述'];
const NOTE_HEADERS = ['note', 'notes', '备注', '笔记'];
const ARCHIVED_HEADERS = ['status', 'archived', 'state', 'is_archived'];

function columnIndex(header: string[], candidates: string[]): number {
  return header.findIndex((h) => candidates.includes(h.trim().toLowerCase().replace(/^\ufeff/, '')));
}

export function parseCsv(source: string): ParseOutcome {
  const rows = parseCsvRows(source);
  if (rows.length === 0) return { items: [], invalid: 0 };

  const header = rows[0];
  let urlCol = columnIndex(header, URL_HEADERS);
  let titleCol = columnIndex(header, TITLE_HEADERS);
  let tagCol = columnIndex(header, TAG_HEADERS);
  let folderCol = columnIndex(header, FOLDER_HEADERS);
  let dateCol = columnIndex(header, DATE_HEADERS);
  let descriptionCol = columnIndex(header, DESCRIPTION_HEADERS);
  let noteCol = columnIndex(header, NOTE_HEADERS);
  const archivedCol = columnIndex(header, ARCHIVED_HEADERS);

  let body = rows.slice(1);

  // Headerless file: fall back to positional columns and keep row 0 as data.
  if (urlCol === -1) {
    const firstUrlCol = header.findIndex((cell) => canonicalUrl(cell) !== null);
    if (firstUrlCol === -1) return { items: [], invalid: rows.length };
    urlCol = firstUrlCol;
    titleCol = firstUrlCol === 0 ? 1 : 0;
    tagCol = -1;
    folderCol = -1;
    dateCol = -1;
    descriptionCol = -1;
    noteCol = -1;
    body = rows;
  }

  const items: ParsedItem[] = [];
  let invalid = 0;

  for (const cells of body) {
    const url = canonicalUrl(cells[urlCol] ?? '');
    if (!url) {
      invalid += 1;
      continue;
    }
    const rawTags = tagCol >= 0 ? (cells[tagCol] ?? '') : '';
    const rawFolder = folderCol >= 0 ? (cells[folderCol] ?? '') : '';
    // Description: explicit column first; legacy files used `description` as
    // the title when no title column existed, so do not dupe it into both.
    const rawDescription = descriptionCol >= 0 ? (cells[descriptionCol] ?? '').trim() : '';
    const rawNote = noteCol >= 0 ? (cells[noteCol] ?? '').trim() : '';
    const archived = archivedCol >= 0 ? boolish(cells[archivedCol]) : undefined;

    items.push({
      url,
      title: (titleCol >= 0 ? (cells[titleCol] ?? '') : '').replace(/\s+/g, ' ').trim(),
      folderPath: rawFolder ? rawFolder.split(/[/>|]/).map((s) => s.trim()).filter(Boolean) : [],
      addedAt: dateCol >= 0 ? normaliseDate(cells[dateCol]) : null,
      tagNames: rawTags
        ? rawTags.split(/[,;|]/).map((t) => t.trim()).filter(Boolean)
        : [],
      ...(rawDescription && descriptionCol !== titleCol ? { description: rawDescription } : {}),
      ...(rawNote ? { note: rawNote } : {}),
      ...(archived !== undefined ? { isArchived: archived } : {}),
    });
  }

  return { items, invalid };
}

/* ------------------------------------------------------------------ *
 * Dispatch
 * ------------------------------------------------------------------ */

export type ImportSource = 'html' | 'json' | 'csv';

export function detectSource(filename: string, content: string): ImportSource {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.csv') || lower.endsWith('.tsv')) return 'csv';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';

  // Extension missing or wrong — sniff the content instead of guessing.
  const head = content.slice(0, 500).trimStart();
  if (head.startsWith('[') || head.startsWith('{')) return 'json';
  if (/<a\s[^>]*href=/i.test(content.slice(0, 4000))) return 'html';
  return 'csv';
}

export function parseBySource(source: ImportSource, content: string): ParseOutcome {
  switch (source) {
    case 'json':
      return parseJson(content);
    case 'csv':
      return parseCsv(content);
    case 'html':
    default:
      return parseNetscapeHtml(content);
  }
}

/* ------------------------------------------------------------------ *
 * FE-4 — source profile detection + field mapping summary
 * ------------------------------------------------------------------ */

export type ImportProfileId =
  | 'tagnest-json'
  | 'pocket-csv'
  | 'pocket-html'
  | 'raindrop-csv'
  | 'omnivore-json'
  | 'csv'
  | 'json'
  | 'html';

export interface ImportProfileInfo {
  id: ImportProfileId;
  label: string;
}

export interface ImportFieldMapping {
  field: string;
  label: string;
  from: string | null;
}

const PROFILE_LABEL: Record<ImportProfileId, string> = {
  'tagnest-json': 'TagNest JSON 备份',
  'pocket-csv': 'Pocket CSV 导出',
  'pocket-html': 'Pocket HTML 导出',
  'raindrop-csv': 'Raindrop CSV 导出',
  'omnivore-json': 'Omnivore JSON 导出',
  csv: 'CSV 表格',
  json: 'JSON 数据',
  html: '浏览器书签 HTML（Netscape）',
};

function hasCol(header: string[], name: string): boolean {
  return header.some((h) => h.trim().toLowerCase().replace(/^\ufeff/, '') === name);
}

function mapping(field: string, label: string, from: string | null): ImportFieldMapping {
  return { field, label, from };
}

function csvMapping(header: string[]): ImportFieldMapping[] {
  const pick = (...names: string[]) => names.find((n) => hasCol(header, n)) ?? null;
  return [
    mapping('url', '网址', pick('url', 'uri', 'href', 'link', 'given_url')),
    mapping('title', '标题', pick('title', 'name', 'given_title')),
    mapping('description', '描述/摘录', pick('description', 'excerpt', 'summary')),
    mapping('note', '笔记', pick('note', 'notes')),
    mapping('tags', '标签', pick('tags', 'tag', 'labels')),
    mapping('folder', '文件夹 → 集合/标签', pick('folder', 'collection', 'category')),
    mapping('addedAt', '收藏时间', pick('time_added', 'created', 'created_at', 'added', 'added_at', 'date', 'time')),
    mapping('isArchived', '归档状态', pick('status', 'archived', 'state', 'is_archived')),
  ].filter((m) => m.from !== null || m.field === 'url');
}

/**
 * Detects which product a file came from and reports how each supported field
 * is sourced. Pure: takes the decoded text so the caller can surface the
 * mapping in the preview before anything is written.
 */
export function detectImportProfile(
  _filename: string,
  content: string,
  source: ImportSource,
): { profile: ImportProfileInfo; mapping: ImportFieldMapping[] } {
  const profileOf = (id: ImportProfileId): ImportProfileInfo => ({ id, label: PROFILE_LABEL[id] });

  if (source === 'csv') {
    const header = parseCsvRows(content)[0] ?? [];
    let id: ImportProfileId = 'csv';
    if (hasCol(header, 'time_added') || (hasCol(header, 'status') && hasCol(header, 'url'))) {
      id = 'pocket-csv';
    } else if (
      hasCol(header, 'excerpt') ||
      hasCol(header, 'highlights') ||
      (hasCol(header, 'folder') && hasCol(header, 'cover'))
    ) {
      id = 'raindrop-csv';
    }
    return { profile: profileOf(id), mapping: csvMapping(header) };
  }

  if (source === 'html') {
    const head = content.slice(0, 4000).toLowerCase();
    const isPocket = head.includes('time_added=') || (head.includes('tags=') && !head.includes('add_date='));
    return {
      profile: profileOf(isPocket ? 'pocket-html' : 'html'),
      mapping: [
        mapping('url', '网址', 'A href'),
        mapping('title', '标题', 'A 文本'),
        mapping('tags', '标签', 'TAGS 属性'),
        mapping('folder', '文件夹 → 标签', 'H3 目录'),
        mapping('addedAt', '收藏时间', isPocket ? 'TIME_ADDED 属性' : 'ADD_DATE 属性'),
      ],
    };
  }

  let data: unknown = null;
  try {
    data = JSON.parse(content);
  } catch {
    data = null;
  }
  const lists = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)
      ? (data as { items: unknown[] }).items
      : data && typeof data === 'object' && Array.isArray((data as { bookmarks?: unknown }).bookmarks)
        ? (data as { bookmarks: unknown[] }).bookmarks
        : [];

  const isTagNest =
    data && typeof data === 'object' && (data as { application?: unknown }).application === 'TagNest';
  const sample = (lists[0] ?? {}) as Record<string, unknown>;
  const isOmnivore =
    !isTagNest &&
    (['given_url', 'saved_at', 'state', 'labels'].some((k) => k in sample) ||
      (data && typeof data === 'object' && 'items' in (data as object) && 'labels' in sample));

  let id: ImportProfileId = 'json';
  if (isTagNest) id = 'tagnest-json';
  else if (isOmnivore) id = 'omnivore-json';

  return {
    profile: profileOf(id),
    mapping: [
      mapping('url', '网址', 'url / uri'),
      mapping('title', '标题', 'title / name'),
      mapping('description', '描述', 'description / excerpt'),
      mapping('note', '笔记', 'note'),
      mapping('tags', '标签', 'tags / labels'),
      mapping('folder', '文件夹 → 标签', 'categoryPath / folder'),
      mapping('addedAt', '收藏时间', 'createdAt / created'),
      ...(id === 'tagnest-json'
        ? [mapping('snapshotKey', '快照引用', 'snapshotKey / snapshotKeys')]
        : []),
      ...(id === 'omnivore-json' ? [mapping('isArchived', '归档状态', 'state')] : []),
    ],
  };
}
