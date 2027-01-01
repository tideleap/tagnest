// TagNest extension — pure bookmark reconciliation helpers (B-12, Phase A).
//
// These helpers run in the extension's own JS context but must NOT touch
// `chrome.*` at module load, so Vitest can import them from the backend test
// suite and assert byte-for-byte parity with the server's `urlKey` in
// functions/_lib/urlkey.ts. All browser-tree reading and network calls live
// in reconcile.js; this file is deterministic and side-effect free.

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'utm_name',
  'gclid',
  'fbclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
  'referrer',
  'spm',
  'scm',
  'from',
  'source',
  '_hsenc',
  '_hsmi',
  'igshid',
  'yclid',
  'vero_id',
  'share_id',
  'share_token',
  'from_wx',
  'isappinstalled',
  '_ga',
  'ref_url',
]);

/**
 * Faithful port of functions/_lib/urlkey.ts `parseUrl`. Loose user input is
 * upgraded to https://, javascript:/data:/file: are rejected, and a bare
 * hostname without a dot (other than localhost) is rejected.
 */
function parseUrl(input) {
  const trimmed = String(input ?? '').trim();
  if (!trimmed) return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url;
  try {
    url = new URL(candidate);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
  return url;
}

/**
 * Duplicate-detection key — byte-for-byte equivalent to the backend's
 * `urlKey`. Host lower-cased and de-www'd, tracking params stripped, query
 * sorted, trailing slash dropped, scheme ignored. A non-parseable input falls
 * back to its trimmed lower-cased form (matching the server).
 */
export function urlKey(input) {
  const url = parseUrl(input);
  if (!url) return String(input ?? '').trim().toLowerCase();

  const host = url.hostname
    .toLowerCase()
    .replace(/^(www\.|m\.|mobile\.|amp\.)+/, '');

  const params = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    if (TRACKING_PARAMS.has(key.toLowerCase())) continue;
    params.append(key, value);
  }
  params.sort();

  const query = params.toString();
  const path = url.pathname
    .replace(/\/+$/, '')
    .replace(/\/(index\.(html?|php|aspx?)|amp)$/i, '');

  return `${host}${path}${query ? `?${query}` : ''}`;
}

/**
 * Flatten a chrome.bookmarks tree into a flat list of URL nodes. Folders
 * (nodes without `.url`) are descended; each leaf carries its id, url, title,
 * parent folder id, and creation time (epoch ms).
 *
 * When `managedFolderId` is given (C4-2), every leaf also carries
 * `folderPath`: for bookmarks INSIDE the managed folder's subtree, the array
 * of folder titles between the managed root and the bookmark (root children
 * get `[]`, deeper nesting accumulates, e.g. `['开发技术', '前端开发']`) —
 * directly comparable to the cloud's derived `categoryPath`. Bookmarks outside
 * the managed subtree get `folderPath: null`, which sync treats as "no
 * category information" rather than "uncategorised". The managed root's own
 * title is never part of the path (it mirrors the whole taxonomy, not a
 * category). Without `managedFolderId` every leaf reads `null`, keeping the
 * pre-P3 shape for callers that do not care about folders.
 */
export function flattenBrowserBookmarks(nodes, managedFolderId = null, ownedFolderIds = null) {
  const out = [];
  const walk = (node, pathInsideManaged, insideOwned) => {
    if (!node) return;
    const isManagedRoot = managedFolderId != null && node.id === managedFolderId;
    // When `ownedFolderIds` is null (TagNest mode) every node inside the
    // managed root counts as owned — original behaviour. In promote mode
    // (P6-A) only nodes within an owned category folder are attributed a
    // folderPath: a user's other top-level folders must never be pushed up as
    // categories (C4-2 safety).
    const nowOwned = ownedFolderIds == null ? true : insideOwned || ownedFolderIds.has(node.id);
    if (node.url) {
      const inManaged = pathInsideManaged !== null && nowOwned;
      out.push({
        id: node.id,
        url: node.url,
        title: node.title || '',
        parentId: node.parentId ?? null,
        dateAdded: node.dateAdded ?? null,
        folderPath: inManaged ? [...pathInsideManaged] : null,
      });
    }
    if (Array.isArray(node.children)) {
      for (const child of node.children) {
        let childPath;
        if (isManagedRoot) {
          // Children of the managed root start a managed path (depth 0).
          childPath = [];
        } else if (pathInsideManaged !== null && !node.url) {
          // A folder inside the managed subtree extends the path.
          childPath = [...pathInsideManaged, node.title || ''];
        } else {
          childPath = null;
        }
        walk(child, childPath, nowOwned);
      }
    }
  };
  (Array.isArray(nodes) ? nodes : [nodes]).forEach((n) => walk(n, null, false));
  return out;
}

/**
 * Reconcile the browser's bookmark set against TagNest's key set.
 *
 * @param {Array<{id:string,url:string,title?:string}>} browserList flat list
 *   of browser bookmark leaves (see flattenBrowserBookmarks).
 * @param {Array<{id:string,urlKey:string,title?:string}>} tnList TagNest keys
 *   returned by GET /api/bookmarks/sync-keys.
 * @returns {{ onlyInBrowser:Array, onlyInTagNest:Array, both:Array }}
 *   onlyInBrowser — in the browser but not in TagNest (candidates to push up).
 *   onlyInTagNest — in TagNest but not in the browser (candidates to pull down).
 *   both — present in both (already synced); carries the matched pair.
 */
export function diffByKey(browserList, tnList) {
  const tnByKey = new Map();
  for (const tn of tnList || []) {
    if (tn && tn.urlKey) tnByKey.set(tn.urlKey, tn);
  }

  const onlyInBrowser = [];
  const both = [];
  const seenTnKeys = new Set();

  for (const b of browserList || []) {
    const key = urlKey(b && b.url);
    if (!key) continue;
    const tn = tnByKey.get(key);
    if (tn) {
      both.push({ browser: b, tagNest: tn, urlKey: key });
      seenTnKeys.add(key);
    } else {
      onlyInBrowser.push({ id: b.id, url: b.url, title: b.title || '', urlKey: key });
    }
  }

  const onlyInTagNest = [];
  for (const [key, tn] of tnByKey) {
    if (!seenTnKeys.has(key)) {
      onlyInTagNest.push({ id: tn.id, urlKey: tn.urlKey, title: tn.title || '' });
    }
  }

  return { onlyInBrowser, onlyInTagNest, both };
}
