// shared/categoryScheme.ts
//
// The single source of truth for TagNest's bookmark-folder style category
// scheme (scheme v2, 2026-12-31).
//
// ## Why this exists
//
// The first-generation AI categoriser let the model invent a free-form path of
// up to three levels ("领域 > 子类别 > 站点"). Across batches and parallel
// partitions that produced:
//
//   - **内容错乱**: the same site scattered across different branches, and
//     parent/child names that do not actually nest;
//   - **分类不精确**: dozens of overlapping top-level "domains" (开发技术 /
//     开发 / 编程 / 技术 …) invented independently by each batch;
//   - **层级过多**: three-level paths and long tails of one-bookmark sub
//     folders that nobody can find anything in.
//
// The browser bookmarks bar solves the same problem with a much simpler shape:
// a small, stable set of top-level folders, and inside each one a folder per
// site. So scheme v2 is:
//
//   - **Level 1 — 领域**: one of the fixed 13 domains in {@link CATEGORY_DOMAINS}
//     (plus the two special buckets 未分类 / 成人内容). The model only ever
//     picks a domain; it never invents new top-level folders.
//   - **Level 2 — 站点**: derived deterministically from the bookmark URL via
//     `canonicalSiteLabel` (github.com → GitHub, amap.com → 高德地图). Every
//     bookmark of one site on one domain lands in the same folder, no matter
//     which batch classified it.
//
// Depth is hard-capped at 2. Legacy paths with more levels are collapsed by
// {@link normalizeCategoryPath} (keep the top-level domain and the deepest,
// most specific segment) so no bookmark is dropped and no information is lost
// silently — the export format carries `originalPath` when a collapse happened.
//
// This module is intentionally framework-free so the Cloudflare Functions, the
// browser app and the Node test runners all share the same rules.

import { canonicalSiteLabel } from './siteLabel';

/** Hard cap on folder depth for the canonical scheme (领域 › 站点). */
export const MAX_CATEGORY_DEPTH = 2;

/** Catch-all domain used when the model's answer cannot be mapped. */
export const FALLBACK_DOMAIN = '其他';

/** Bucket for bookmarks without a usable category (never a real domain). */
export const UNCATEGORIZED_NAME = '未分类';

/** Deterministic quarantine bucket for adult content (never sent to the model). */
export const ADULT_DOMAIN = '成人内容';

/** Matches the tags.name / prompt length cap. */
export const MAX_FOLDER_NAME_LENGTH = 24;

/** Shown by `canonicalSiteLabel` when a URL has no usable host. */
const UNNAMED_SITE = '未命名站点';

export interface CategoryDomainSpec {
  /** Canonical domain name — the only spelling ever written to the tree. */
  name: string;
  /** One-line description shown to the model in the prompt. */
  description: string;
  /** Legacy / synonym spellings folded onto this domain. */
  aliases: string[];
}

/**
 * The controlled level-1 vocabulary. Order is meaningful: it is the order the
 * prompt presents and the order the UI docs list. Keep it short (13 items incl.
 * 其他) — the whole point is that a user can recognise every folder at a glance.
 */
export const CATEGORY_DOMAINS: readonly CategoryDomainSpec[] = [
  {
    name: '开发技术',
    description: '编程、框架、代码托管、技术文档、开发者社区',
    aliases: ['编程开发', '编程', '开发', '开发与运维', '软件开发', '技术', '研发', '技术开发', '代码', '开发者', '前端', '后端', '移动开发', '运维开发', '开发工具', '编程工具', '代码托管', '技术文档', '开发者社区', '计算机', '软件'],
  },
  {
    name: '人工智能',
    description: 'AI 产品、机器学习、深度学习、大模型、论文与数据集',
    aliases: ['AI', '机器学习', '深度学习', '大模型', '数据科学', 'LLM', '人工智能与数据', 'AI工具', '人工智能工具', '生成式AI', 'AIGC', '大语言模型'],
  },
  {
    name: '设计创意',
    description: 'UI/UX、平面、品牌、素材与灵感',
    aliases: ['设计', '创意', 'UI设计', 'UX设计', '平面设计', '视觉设计', '设计工具', '素材', '设计灵感', '设计资源', 'UI/UX', '交互设计', '品牌设计', '图片素材'],
  },
  {
    name: '云服务与运维',
    description: '云厂商、服务器、DevOps、网络与基础设施',
    aliases: ['云服务', '云计算', '运维', '服务器', '云原生', '基础设施', 'DevOps', '网络', '托管平台', '域名', '云平台', '云服务器', '服务器运维', '容器', 'Kubernetes', 'Linux'],
  },
  {
    name: '效率办公',
    description: '文档、笔记、协作、办公与通用在线工具',
    aliases: ['效率', '办公', '办公工具', '效率工具', '在线工具', '工具', '笔记', '文档', '协作', '生产力', '在线文档', '办公软件', '效率软件', '在线协作', '待办', '日历', '邮箱', '网盘', '云盘', '通用工具'],
  },
  {
    name: '学习成长',
    description: '课程、教程、学术论文、考试与知识库',
    aliases: ['学习', '教育', '课程', '教程', '学术', '论文', '考试', '知识', '百科', '学习资源', '在线课程', '在线教育', '学术论文', '知识库', '语言学习'],
  },
  {
    name: '阅读资讯',
    description: '新闻、博客、社区、专栏与内容媒体',
    aliases: ['阅读', '资讯', '新闻', '博客', '社区', '媒体', '内容', '论坛', '新闻资讯', '资讯媒体', '博客文章', '社区论坛', '内容社区', '自媒体', '阅读材料'],
  },
  {
    name: '影音娱乐',
    description: '视频、音乐、电影、游戏、动漫与体育',
    aliases: ['影音', '娱乐', '音乐', '视频', '电影', '游戏', '动漫', '体育', '影视', '视频网站', '音乐平台', '游戏平台', '动漫番剧', '直播', '娱乐休闲'],
  },
  {
    name: '生活消费',
    description: '购物、美食、健康、家居与日常服务',
    aliases: ['生活', '购物', '消费', '美食', '健康', '家居', '时尚', '母婴', '医疗', '生活服务', '购物网站', '电商', '美食菜谱', '健康医疗', '家居装修'],
  },
  {
    name: '出行地图',
    description: '地图、导航、旅行、酒店与交通',
    aliases: ['出行', '旅行', '旅游', '地图', '导航', '地理', '交通', '酒店', '机票', '地图导航', '旅行攻略', '酒店预订', '交通出行', '机票火车'],
  },
  {
    name: '金融理财',
    description: '银行、证券、基金、保险与支付',
    aliases: ['金融', '理财', '投资', '财经', '股票', '基金', '保险', '支付', '证券', '金融资讯', '投资理财', '银行', '股票基金', '支付工具', '加密货币'],
  },
  {
    name: '工作职业',
    description: '求职、招聘、职场、简历与副业',
    aliases: ['工作', '职业', '求职', '招聘', '简历', '职场', '人脉', '副业', '求职招聘', '职场成长', '简历模板', '远程工作', '自由职业'],
  },
  {
    name: '其他',
    description: '确实无法归入以上任何领域的书签（最后选择，不要作为默认项）',
    aliases: ['综合', '杂项', '未归类', '其它'],
  },
] as const;

/** Domain names in prompt / docs order. */
export const CATEGORY_DOMAIN_NAMES: readonly string[] = CATEGORY_DOMAINS.map((d) => d.name);

/** Lightweight key: NFKC, case-folded, separators and decoration stripped. */
function folderKey(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_.·・/\\|,，、+&]+/g, '')
    .replace(/["'`“”‘’()（）[\]{}<>!！?？:：;；]+/g, '');
}

const DOMAIN_BY_KEY = new Map<string, string>();
for (const domain of CATEGORY_DOMAINS) {
  DOMAIN_BY_KEY.set(folderKey(domain.name), domain.name);
  for (const alias of domain.aliases) {
    const key = folderKey(alias);
    if (key) DOMAIN_BY_KEY.set(key, domain.name);
  }
}

/**
 * Maps any spelling/alias of a level-1 domain onto the canonical domain name,
 * or null when the input is not a known domain (e.g. a legacy free-form
 * category such as 「量子计算」). Unknown inputs are the caller's call: the AI
 * engine routes them to {@link FALLBACK_DOMAIN}, while export/import keeps
 * them verbatim so existing user categories are never silently merged away.
 */
export function canonicalDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const key = folderKey(raw);
  if (!key) return null;
  return DOMAIN_BY_KEY.get(key) ?? null;
}

/** True when `name` is a canonical domain name or one of its aliases. */
export function isKnownDomain(name: string): boolean {
  return canonicalDomain(name) !== null;
}

/**
 * Alias keys used for loose model-output matching, longest first so the most
 * specific spelling wins (e.g. 「开发工具」 beats 「工具」). Keys shorter than
 * two characters are skipped to avoid single-letter false hits.
 */
const LOOSE_DOMAIN_KEYS: ReadonlyArray<{ key: string; domain: string }> = (() => {
  const pairs: Array<{ key: string; domain: string }> = [];
  for (const domain of CATEGORY_DOMAINS) {
    for (const alias of [domain.name, ...domain.aliases]) {
      const key = folderKey(alias);
      if (key.length >= 2) pairs.push({ key, domain: domain.name });
    }
  }
  return pairs.sort((a, b) => b.key.length - a.key.length);
})();

/**
 * Resolves a *model-reported* domain onto the canonical vocabulary, tolerating
 * the loose spellings LLMs produce: annotated names（「开发技术（编程）」）,
 * unlisted synonyms（「AI工具」「开发工具」「新闻资讯」）or a domain prefix
 * wrapped in extra words（「领域：开发技术」）.
 *
 * Unlike {@link canonicalDomain} (strict — used by export/import so user
 * categories are never silently merged), this is deliberately forgiving and
 * only used by the AI engine. The exact `其他` answer stays `其他`; a genuinely
 * unmappable string still returns null so the caller can fall back.
 */
export function resolveModelDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const exact = canonicalDomain(raw);
  if (exact) return exact;

  // Drop bracketed annotations: 「开发技术（编程）」「设计/创意[UI]」.
  const stripped = raw.replace(/[（(【[][^）)】\]]*[）)】\]]/g, ' ');
  const key = folderKey(stripped);
  if (!key) return null;
  const afterStrip = DOMAIN_BY_KEY.get(key);
  if (afterStrip) return afterStrip;

  for (const entry of LOOSE_DOMAIN_KEYS) {
    if (key.startsWith(entry.key)) return entry.domain;
  }
  for (const entry of LOOSE_DOMAIN_KEYS) {
    if (key.includes(entry.key)) return entry.domain;
  }
  return null;
}

/** Trims, collapses whitespace and clamps one folder name to MAX_FOLDER_NAME_LENGTH. */
export function cleanFolderName(raw: string | null | undefined): string {
  const value = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!value) return '';
  return value.length > MAX_FOLDER_NAME_LENGTH ? value.slice(0, MAX_FOLDER_NAME_LENGTH) : value;
}

/** The deterministic level-2 folder name for a URL, or null when hostless. */
export function siteFolderName(url: string): string | null {
  const label = canonicalSiteLabel(url);
  if (!label || label === UNNAMED_SITE) return null;
  return cleanFolderName(label) || null;
}

/**
 * Builds the canonical two-level path for a bookmark: `[领域, 站点]`.
 *
 * - Unknown / missing domain → {@link FALLBACK_DOMAIN}.
 * - Hostless URL → single level `[领域]`.
 * - Site label identical to the domain → single level (no `X > X` folder).
 */
export function buildCategoryPath(domain: string | null | undefined, url: string): string[] {
  const resolved = canonicalDomain(domain) ?? FALLBACK_DOMAIN;
  const site = siteFolderName(url);
  if (!site || site === resolved) return [resolved];
  return [resolved, site];
}

export interface NormalizeCategoryPathOptions {
  /**
   * When true (default), raw paths starting with 未分类 collapse to null (the
   * bookmark is uncategorized). Set false to keep the 未分类 bucket as a path.
   */
  collapseUncategorized?: boolean;
}

/**
 * Normalises any (legacy or freshly generated) category path onto the v2
 * two-level scheme:
 *
 *   - trims / clamps every segment, drops empties;
 *   - `未分类` → null (uncategorized bucket, not a category);
 *   - `成人内容` stays a single special bucket;
 *   - level 1 is folded onto its canonical domain when it is a known alias,
 *     otherwise kept verbatim (legacy user categories stay recognisable);
 *   - paths deeper than 2 collapse to `[domain, deepestSegment]` — the leaf is
 *     the most specific thing the old path said, so no meaningful info is
 *     dropped;
 *   - returns null for an empty path.
 *
 * NOTE: this is the *deterministic* normaliser for stored/exported/imported
 * paths. The AI engine uses {@link buildCategoryPath} instead, which derives
 * level 2 from the URL and forces unknown domains to 其他.
 */
export function normalizeCategoryPath(
  path: readonly string[] | null | undefined,
  options: NormalizeCategoryPathOptions = {},
): string[] | null {
  if (!path || path.length === 0) return null;
  const cleaned = path.map((p) => cleanFolderName(typeof p === 'string' ? p : '')).filter(Boolean);
  if (cleaned.length === 0) return null;

  const top = cleaned[0];
  if (top === UNCATEGORIZED_NAME) {
    return options.collapseUncategorized === false ? [UNCATEGORIZED_NAME] : null;
  }
  if (top === ADULT_DOMAIN) return [ADULT_DOMAIN];

  const domain = canonicalDomain(top) ?? top;
  const leaf = cleaned.length >= 2 ? cleaned[cleaned.length - 1] : null;
  if (leaf && leaf !== domain) return [domain, leaf];
  return [domain];
}

/** Wrapper folder names browsers put around an exported bookmark tree. */
const WRAPPER_FOLDER_KEYS = new Set(
  [
    '书签栏',
    '书签',
    '收藏夹',
    '收藏夹栏',
    '书签菜单',
    '其他书签',
    '其它书签',
    '导入的书签',
    'Bookmarks',
    'Bookmarks bar',
    'Bookmarks Toolbar',
    'Bookmarks toolbar',
    'Bookmarks Menu',
    'Other bookmarks',
    'Favorites',
    'Favorites bar',
    'Favourites bar',
    'Imported',
  ].map((s) => s.toLowerCase()),
);

/** Per-export session folder prefix (mirrors category-export's AI_SESSION_PREFIX). */
const SESSION_FOLDER_PREFIX = '✨ AI 整理';

/**
 * Strips the bookmarks-bar / other-bookmarks wrappers and per-export session
 * folders from a folder path, so a Netscape HTML import or our own HTML export
 * round-trips to the real category segments. Only leading wrapper folders are
 * removed (a user category literally named 「收藏夹」 deeper in the tree stays).
 */
export function stripFolderWrappers(path: readonly string[]): string[] {
  let start = 0;
  while (
    start < path.length &&
    WRAPPER_FOLDER_KEYS.has((path[start] ?? '').trim().toLowerCase())
  ) {
    start += 1;
  }
  return path
    .slice(start)
    .map((s) => (s ?? '').trim())
    .filter((s) => s.length > 0 && !s.startsWith(SESSION_FOLDER_PREFIX));
}
