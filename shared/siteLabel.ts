// shared/siteLabel.ts
//
// Canonical, shared site-label resolution used by BOTH the Cloudflare Functions
// backend (AI categorisation → stable L2 site names) and the browser export
// path (friendly "首页 | 站点" title fallback). Keeping a single source of
// truth here means the model, the exporter and the rename track all agree on
// the same friendly brand name for a given host — e.g. every amap.com variant
// collapses to 「高德地图」, and github.com is always 「GitHub」.
//
// This module is intentionally framework-free (only `URL` + string ops) so it
// can be imported from a Worker, the browser and Node test runners alike.

/**
 * Known brands → friendly tag name.
 *
 * First exact (or sub-domain) match wins. Anything not listed falls through to
 * `brandFromHost`, which Title-cases the registrable second-level label. The
 * list is intentionally small and uncontroversial: it is a last-resort safety
 * net, not a tagging strategy, so it must never surprise the user with a wrong
 * category the way a full rule engine could.
 */
export const KNOWN_BRANDS: Record<string, string> = {
  'github.com': 'GitHub',
  'gitlab.com': 'GitLab',
  'gitee.com': 'Gitee',
  'stackoverflow.com': 'StackOverflow',
  'npmjs.com': 'npm',
  'pypi.org': 'PyPI',
  'crates.io': 'Rust',
  'developer.mozilla.org': 'MDN',
  'react.dev': 'React',
  'vuejs.org': 'Vue',
  'svelte.dev': 'Svelte',
  'tailwindcss.com': 'Tailwind',
  'docs.python.org': 'Python文档',
  'go.dev': 'Go',
  'rust-lang.org': 'Rust',
  'kubernetes.io': 'Kubernetes',
  'docker.com': 'Docker',
  'cloudflare.com': 'Cloudflare',
  'aws.amazon.com': 'AWS',
  'aliyun.com': '阿里云',
  'tencentcloud.com': '腾讯云',
  'arxiv.org': 'arXiv',
  'huggingface.co': 'HuggingFace',
  'openai.com': 'OpenAI',
  'anthropic.com': 'Anthropic',
  'paperswithcode.com': 'PapersWithCode',
  'kaggle.com': 'Kaggle',
  'medium.com': 'Medium',
  'substack.com': 'Substack',
  'juejin.cn': '掘金',
  'segmentfault.com': 'SegmentFault',
  'cnblogs.com': '博客园',
  'csdn.net': 'CSDN',
  'infoq.cn': 'InfoQ',
  'zhihu.com': '知乎',
  'news.ycombinator.com': 'HackerNews',
  'reddit.com': 'Reddit',
  'v2ex.com': 'V2EX',
  'youtube.com': 'YouTube',
  'bilibili.com': 'B站',
  'figma.com': 'Figma',
  'dribbble.com': 'Dribbble',
  'behance.net': 'Behance',
  'unsplash.com': 'Unsplash',
  'notion.so': 'Notion',
  'producthunt.com': 'ProductHunt',
  'zhipin.com': 'Boss直聘',
  'lagou.com': '拉勾',
  'linkedin.com': 'LinkedIn',
  'coursera.org': 'Coursera',
  'udemy.com': 'Udemy',
  'leetcode.cn': 'LeetCode',
  'leetcode.com': 'LeetCode',
  // --- 高德 (Amap) family: every variant collapses to one canonical name ---
  'amap.com': '高德地图',
  'lbs.amap.com': '高德地图',
  'console.amap.com': '高德地图',
  'ditu.amap.com': '高德地图',
  'restapi.amap.com': '高德地图',
  'maps.amap.com': '高德地图',
  // --- a few common maps / search portals for nicer titles ---
  'baidu.com': '百度',
  'map.baidu.com': '百度地图',
  'google.com': 'Google',
  'maps.google.com': 'Google 地图',
  'bing.com': 'Bing',
  'yandex.com': 'Yandex',
  // --- scheme v2 (2026-12-31): level-2 folders are derived from the host, so
  // common Chinese services need a readable folder name instead of the
  // Title-cased registrable label ("Qq" for mp.weixin.qq.com). Longest-suffix
  // matching below makes entry order irrelevant. ---
  'mp.weixin.qq.com': '微信公众号',
  'weixin.qq.com': '微信',
  'docs.qq.com': '腾讯文档',
  'weread.qq.com': '微信读书',
  'qq.com': 'QQ',
  'feishu.cn': '飞书',
  'yuque.com': '语雀',
  'shimo.im': '石墨文档',
  'dingtalk.com': '钉钉',
  'taobao.com': '淘宝',
  'tmall.com': '天猫',
  'jd.com': '京东',
  'xiaohongshu.com': '小红书',
  'douyin.com': '抖音',
  'weibo.com': '微博',
  'douban.com': '豆瓣',
  'kuaishou.com': '快手',
  'meituan.com': '美团',
  'dianping.com': '大众点评',
  'ele.me': '饿了么',
  'ctrip.com': '携程',
  '12306.cn': '铁路12306',
  'wikipedia.org': '维基百科',
  'baike.baidu.com': '百度百科',
};

const GENERIC_TITLES = new Set([
  '首页',
  '主页',
  'home',
  'homepage',
  'index',
  '未命名',
  '新标签页',
  'about:blank',
  '',
]);

/**
 * Minimal public-suffix set (D-1, round-2 audit). Without it, `brandFromHost`
 * treats the label before the TLD as the registrable name, so multi-level
 * public suffixes produce garbage: `bbc.co.uk` → `Co`, `example.com.cn` →
 * `Com`. When the trailing labels form a known public suffix, the registrable
 * label is one position further left. Deliberately small — a last-resort
 * safety net, not a full PSL.
 */
const PUBLIC_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'net.uk',
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'ac.cn',
  'com.hk', 'org.hk', 'edu.hk', 'gov.hk',
  'com.tw', 'org.tw', 'edu.tw', 'gov.tw',
  'co.jp', 'or.jp', 'ne.jp', 'ac.jp', 'go.jp',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au',
  'co.kr', 'or.kr', 'ne.kr',
  'com.br', 'com.mx', 'com.sg', 'com.my', 'com.ph',
  'co.in', 'co.nz', 'co.za', 'co.il',
]);

/**
 * Turns a host into a readable tag: the registrable second-level label,
 * Title-cased. `news.ycombinator.com` → `Ycombinator` (leading subdomain
 * dropped when there are 3+ labels); `example.com` → `Example`.
 *
 * D-1（第二轮审计）: 感知公共后缀。`bbc.co.uk` 的注册标签是 `bbc` 而非 `co`；
 * 当末尾两级构成已知公共后缀（见 {@link PUBLIC_SUFFIXES}）时，注册标签再左移
 * 一级，消除「Co」「Com」类垃圾兜底标签。
 */
export function brandFromHost(host: string): string {
  const labels = host.split('.').filter(Boolean);
  if (labels.length === 0) return '未命名站点';
  let sld: string;
  if (labels.length >= 3) {
    const tail2 = `${labels[labels.length - 2]}.${labels[labels.length - 1]}`.toLowerCase();
    if (PUBLIC_SUFFIXES.has(tail2)) {
      // e.g. bbc.co.uk → labels[len-3] = 'bbc'
      sld = labels[labels.length - 3];
    } else {
      // e.g. news.ycombinator.com → labels[len-2] = 'ycombinator'
      sld = labels[labels.length - 2];
    }
  } else if (labels.length === 2) {
    sld = labels[0];
  } else {
    sld = labels[0];
  }
  if (!sld) return '未命名站点';
  return sld.charAt(0).toUpperCase() + sld.slice(1);
}

/**
 * The friendly site label for any URL — the exact same name the backend would
 * assign as an L2 site folder — so the exporter can reproduce the reference
 * template's `首页 | 高德地图` style consistently.
 *
 * Resolution order:
 *  1. exact host match in {@link KNOWN_BRANDS} (e.g. `github.com` → `GitHub`);
 *  2. sub-domain / suffix match (e.g. `gist.github.com` → `GitHub`);
 *  3. `brandFromHost` of the registrable label (e.g. `sub.example.co.uk` → `Example`).
 *
 * Invalid / hostless URLs return `'未命名站点'` so callers can fall back to
 * the raw URL.
 */
export function canonicalSiteLabel(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    if (!host) return '未命名站点';
    const exact = KNOWN_BRANDS[host];
    if (exact) return exact;
    // Sub-domain match: pick the LONGEST matching suffix so `weread.qq.com`
    // resolves to 微信读书 rather than the shorter `qq.com` → QQ entry.
    let bestKey = '';
    let bestLabel: string | undefined;
    for (const [key, value] of Object.entries(KNOWN_BRANDS)) {
      if (host !== key && host.endsWith('.' + key) && key.length > bestKey.length) {
        bestKey = key;
        bestLabel = value;
      }
    }
    if (bestLabel) return bestLabel;
    return brandFromHost(host);
  } catch {
    return '未命名站点';
  }
}

/**
 * True when `input` is an empty or placeholder title that should be rescued
 * into a `首页 | 站点` label. Shared so the exporter, the rename track and the
 * categoriser all treat "generic" identically (fixes T3 divergence).
 */
export function isGenericTitle(input: string): boolean {
  const t = (input ?? '').trim().toLowerCase();
  return t === '' || GENERIC_TITLES.has(t);
}
