// shared/classificationRules.ts
//
// Auto-Organize v3 — deterministic, explainable first-pass classification.
//
// Why this layer exists:
//   The AI categoriser used the model as the *only* source of a domain, so a
//   missing model, a truncated response, or an ambiguous title dumped the
//   bookmark into 「未分类 › 站点」. Worse, two bookmarks from the same site
//   could be split across different domains by independent model calls.
//
//   This module makes classification deterministic-first:
//     1. Site rules (host suffix → canonical domain) guarantee that every
//        bookmark of one site lands in one folder, with zero model calls.
//     2. Topic keyword rules (title / description / URL path / import folder)
//        cover long-tail sites with an explainable evidence score.
//     3. Topic tags capture cross-cutting themes ("React", "AI 编程", "面试")
//        without inflating the folder tree.
//     4. `planHierarchy` emits a shallow, maintainable browser-folder tree:
//        a site gets a subfolder only when ≥2 bookmarks share it.
//
// Framework-free: Functions, the browser extension and Node tests share it.

import {
  ADULT_DOMAIN,
  canonicalDomain,
  cleanFolderName,
  MAX_CATEGORY_DEPTH,
  MAX_FOLDER_NAME_LENGTH,
  stripFolderWrappers,
  UNCATEGORIZED_NAME,
} from './categoryScheme';
import { siteFolderName } from './categoryScheme';

export interface ClassifiableInput {
  id?: string;
  url: string;
  title?: string | null;
  description?: string | null;
  note?: string | null;
  /** Original import folder path (e.g. Netscape `<H3>` nesting), if known. */
  folderPath?: string[] | null;
}

export type RuleSource = 'site' | 'keyword' | 'folder' | 'default';

export interface DeterministicClassification {
  /** Always one of CATEGORY_DOMAINS (including 其他); NEVER 未分类. */
  domain: string;
  confidence: number;
  /** Short human-readable justification shown in the review UI. */
  reason: string;
  source: RuleSource;
  /** Up to 3 controlled topic tags extracted from the bookmark. */
  topicTags: string[];
  /** Deterministic level-2 site label from canonicalSiteLabel, or null. */
  site: string | null;
}

/** Longest-suffix-first site → domain rules. One site, one domain, always. */
export const SITE_DOMAIN_RULES: ReadonlyArray<{ host: string; domain: string }> = [
  // 开发技术
  { host: 'github.com', domain: '开发技术' },
  { host: 'gitlab.com', domain: '开发技术' },
  { host: 'bitbucket.org', domain: '开发技术' },
  { host: 'stackoverflow.com', domain: '开发技术' },
  { host: 'stackexchange.com', domain: '开发技术' },
  { host: 'developer.mozilla.org', domain: '开发技术' },
  { host: 'npmjs.com', domain: '开发技术' },
  { host: 'pypi.org', domain: '开发技术' },
  { host: 'crates.io', domain: '开发技术' },
  { host: 'jsdelivr.net', domain: '开发技术' },
  { host: 'unpkg.com', domain: '开发技术' },
  { host: 'react.dev', domain: '开发技术' },
  { host: 'vuejs.org', domain: '开发技术' },
  { host: 'typescriptlang.org', domain: '开发技术' },
  { host: 'nodejs.org', domain: '开发技术' },
  { host: 'python.org', domain: '开发技术' },
  { host: 'rust-lang.org', domain: '开发技术' },
  { host: 'go.dev', domain: '开发技术' },
  { host: 'kubernetes.io', domain: '开发技术' },
  { host: 'docker.com', domain: '开发技术' },
  { host: 'vercel.com', domain: '开发技术' },
  { host: 'netlify.com', domain: '开发技术' },
  { host: 'dev.to', domain: '开发技术' },
  { host: 'juejin.cn', domain: '开发技术' },
  { host: 'csdn.net', domain: '开发技术' },
  { host: 'segmentfault.com', domain: '开发技术' },
  { host: 'v2ex.com', domain: '开发技术' },
  { host: 'infoq.cn', domain: '开发技术' },
  { host: 'leetcode.com', domain: '开发技术' },
  { host: 'codepen.io', domain: '开发技术' },
  { host: 'codesandbox.io', domain: '开发技术' },

  // 人工智能
  { host: 'huggingface.co', domain: '人工智能' },
  { host: 'openai.com', domain: '人工智能' },
  { host: 'anthropic.com', domain: '人工智能' },
  { host: 'deepl.com', domain: '人工智能' },
  { host: 'midjourney.com', domain: '人工智能' },
  { host: 'kaggle.com', domain: '人工智能' },
  { host: 'paperswithcode.com', domain: '人工智能' },
  { host: 'arxiv.org', domain: '人工智能' },
  { host: 'ollama.com', domain: '人工智能' },
  { host: 'replicate.com', domain: '人工智能' },
  { host: 'cursor.com', domain: '人工智能' },
  { host: 'claude.ai', domain: '人工智能' },

  // 设计创意
  { host: 'figma.com', domain: '设计创意' },
  { host: 'dribbble.com', domain: '设计创意' },
  { host: 'behance.net', domain: '设计创意' },
  { host: 'awwwards.com', domain: '设计创意' },
  { host: 'mobbin.com', domain: '设计创意' },
  { host: 'unsplash.com', domain: '设计创意' },
  { host: 'pexels.com', domain: '设计创意' },
  { host: 'canva.com', domain: '设计创意' },
  { host: 'sketch.com', domain: '设计创意' },
  { host: 'framer.com', domain: '设计创意' },
  { host: 'iconfont.cn', domain: '设计创意' },
  { host: 'zcool.com.cn', domain: '设计创意' },
  { host: 'ui.cn', domain: '设计创意' },

  // 云服务与运维
  { host: 'cloudflare.com', domain: '云服务与运维' },
  { host: 'aws.amazon.com', domain: '云服务与运维' },
  { host: 'azure.microsoft.com', domain: '云服务与运维' },
  { host: 'cloud.google.com', domain: '云服务与运维' },
  { host: 'aliyun.com', domain: '云服务与运维' },
  { host: 'tencentcloud.com', domain: '云服务与运维' },
  { host: 'digitalocean.com', domain: '云服务与运维' },
  { host: 'hetzner.com', domain: '云服务与运维' },
  { host: 'linode.com', domain: '云服务与运维' },
  { host: 'fly.io', domain: '云服务与运维' },
  { host: 'supabase.com', domain: '云服务与运维' },
  { host: 'vercel.app', domain: '云服务与运维' },
  { host: 'pages.dev', domain: '云服务与运维' },
  { host: 'dockerhub.com', domain: '云服务与运维' },

  // 效率办公
  { host: 'notion.so', domain: '效率办公' },
  { host: 'notion.site', domain: '效率办公' },
  { host: 'feishu.cn', domain: '效率办公' },
  { host: 'yuque.com', domain: '效率办公' },
  { host: 'shimo.im', domain: '效率办公' },
  { host: 'dingtalk.com', domain: '效率办公' },
  { host: 'docs.qq.com', domain: '效率办公' },
  { host: 'todoist.com', domain: '效率办公' },
  { host: 'trello.com', domain: '效率办公' },
  { host: 'linear.app', domain: '效率办公' },
  { host: 'slack.com', domain: '效率办公' },
  { host: 'obsidian.md', domain: '效率办公' },
  { host: 'logseq.com', domain: '效率办公' },
  { host: 'google.com', domain: '效率办公' },
  { host: 'microsoft.com', domain: '效率办公' },
  { host: 'dropbox.com', domain: '效率办公' },
  { host: 'oneDrive.com', domain: '效率办公' },
  { host: 'wolai.com', domain: '效率办公' },
  { host: 'flowus.cn', domain: '效率办公' },

  // 学习成长
  { host: 'coursera.org', domain: '学习成长' },
  { host: 'edx.org', domain: '学习成长' },
  { host: 'udemy.com', domain: '学习成长' },
  { host: 'khanacademy.org', domain: '学习成长' },
  { host: 'duolingo.com', domain: '学习成长' },
  { host: 'icourse163.org', domain: '学习成长' },
  { host: 'xuetangx.com', domain: '学习成长' },
  { host: 'wikipedia.org', domain: '学习成长' },
  { host: 'baike.baidu.com', domain: '学习成长' },

  // 阅读资讯
  { host: 'zhihu.com', domain: '阅读资讯' },
  { host: 'weixin.qq.com', domain: '阅读资讯' },
  { host: 'sspai.com', domain: '阅读资讯' },
  { host: '36kr.com', domain: '阅读资讯' },
  { host: 'huxiu.com', domain: '阅读资讯' },
  { host: 'jiqizhixin.com', domain: '阅读资讯' },
  { host: 'medium.com', domain: '阅读资讯' },
  { host: 'substack.com', domain: '阅读资讯' },
  { host: 'hackernews.com', domain: '阅读资讯' },
  { host: 'ycombinator.com', domain: '阅读资讯' },
  { host: 'theverge.com', domain: '阅读资讯' },
  { host: 'techcrunch.com', domain: '阅读资讯' },
  { host: 'bbc.com', domain: '阅读资讯' },
  { host: 'douban.com', domain: '阅读资讯' },
  { host: 'weread.qq.com', domain: '阅读资讯' },

  // 影音娱乐
  { host: 'bilibili.com', domain: '影音娱乐' },
  { host: 'b23.tv', domain: '影音娱乐' },
  { host: 'youtube.com', domain: '影音娱乐' },
  { host: 'youtu.be', domain: '影音娱乐' },
  { host: 'netflix.com', domain: '影音娱乐' },
  { host: 'spotify.com', domain: '影音娱乐' },
  { host: 'music.163.com', domain: '影音娱乐' },
  { host: 'iqiyi.com', domain: '影音娱乐' },
  { host: 'youku.com', domain: '影音娱乐' },
  { host: 'steampowered.com', domain: '影音娱乐' },
  { host: 'epicgames.com', domain: '影音娱乐' },
  { host: 'twitch.tv', domain: '影音娱乐' },
  { host: 'vimeo.com', domain: '影音娱乐' },

  // 生活消费
  { host: 'taobao.com', domain: '生活消费' },
  { host: 'tmall.com', domain: '生活消费' },
  { host: 'jd.com', domain: '生活消费' },
  { host: 'pinduoduo.com', domain: '生活消费' },
  { host: 'xiaohongshu.com', domain: '生活消费' },
  { host: 'meituan.com', domain: '生活消费' },
  { host: 'dianping.com', domain: '生活消费' },
  { host: 'ele.me', domain: '生活消费' },
  { host: 'amazon.com', domain: '生活消费' },
  { host: 'ikea.com', domain: '生活消费' },
  { host: 'dxy.cn', domain: '生活消费' },

  // 出行地图
  { host: 'amap.com', domain: '出行地图' },
  { host: 'map.baidu.com', domain: '出行地图' },
  { host: 'maps.google.com', domain: '出行地图' },
  { host: '12306.cn', domain: '出行地图' },
  { host: 'ctrip.com', domain: '出行地图' },
  { host: 'qunar.com', domain: '出行地图' },
  { host: 'fliggy.com', domain: '出行地图' },
  { host: 'airbnb.com', domain: '出行地图' },
  { host: 'booking.com', domain: '出行地图' },
  { host: 'mafengwo.cn', domain: '出行地图' },

  // 金融理财
  { host: 'alipay.com', domain: '金融理财' },
  { host: 'eastmoney.com', domain: '金融理财' },
  { host: 'xueqiu.com', domain: '金融理财' },
  { host: 'sina.com.cn', domain: '金融理财' },
  { host: 'cnstock.com', domain: '金融理财' },
  { host: 'binance.com', domain: '金融理财' },
  { host: 'coinmarketcap.com', domain: '金融理财' },
  { host: 'stripe.com', domain: '金融理财' },
  { host: 'paypal.com', domain: '金融理财' },

  // 工作职业
  { host: 'bosszhipin.com', domain: '工作职业' },
  { host: 'lagou.com', domain: '工作职业' },
  { host: 'zhipin.com', domain: '工作职业' },
  { host: 'linkedin.com', domain: '工作职业' },
  { host: 'indeed.com', domain: '工作职业' },
  { host: 'liepin.com', domain: '工作职业' },
  { host: 'kanzhun.com', domain: '工作职业' },
  { host: 'nowcoder.com', domain: '工作职业' },
] as const;

/**
 * Weighted topic keywords → domain. Each hit contributes `weight` (default 1);
 * the domain with the highest score wins when it clears the margin.
 * Short ASCII keywords require word boundaries to avoid "ai" inside "said".
 */
export const TOPIC_KEYWORD_RULES: ReadonlyArray<{
  domain: string;
  keywords: readonly string[];
  weight?: number;
}> = [
  {
    domain: '开发技术',
    keywords: [
      'react', 'vue', 'angular', 'svelte', 'next.js', 'node.js', 'typescript', 'javascript',
      'python', 'rust', 'golang', 'kubernetes', 'docker', 'nginx', 'sqlite', 'postgres',
      'mysql', 'redis', 'graphql', 'rest api', 'webhook', 'github', 'gitlab', 'commit',
      'frontend', 'backend', 'devops', '源码', '教程', '文档', 'api', 'sdk', '编程', '代码',
      '前端', '后端', '算法', '数据结构', '重构', '单元测试', '开源项目', 'npm', 'css', 'html',
    ],
    weight: 1,
  },
  {
    domain: '人工智能',
    keywords: [
      'llm', 'gpt', 'claude', 'prompt', 'rag', 'diffusion', 'transformer', '机器学习',
      '深度学习', '大模型', '神经网络', 'ai 工具', 'ai工具', '生成式', '向量数据库',
      'embedding', 'fine-tuning', '微调', '智能体', 'agent', 'midjourney', 'stable diffusion',
    ],
    weight: 2,
  },
  {
    domain: '设计创意',
    keywords: [
      'figma', 'ui/ux', 'design system', '设计系统', '视觉设计', '交互设计', '配色',
      '字体', '图标', '原型', '平面设计', '品牌', '海报', '插画', '素材', '灵感', 'sketch',
    ],
    weight: 2,
  },
  {
    domain: '云服务与运维',
    keywords: [
      'cloudflare', 'aws', 'azure', 'aliyun', '阿里云', '腾讯云', '服务器', '部署',
      '域名', 'cdn', 'dns', 'tls', 'ssl', '容器', '云原生', '监控', '备份', 'vps',
    ],
    weight: 2,
  },
  {
    domain: '效率办公',
    keywords: [
      'notion', 'feishu', '飞书', '语雀', 'obsidian', 'todo', '待办', '日历', '笔记',
      '知识管理', '效率', '协作', '办公', '模板', '表格', '邮箱', '网盘', '工作流',
    ],
    weight: 1,
  },
  {
    domain: '学习成长',
    keywords: [
      '课程', '网课', '考试', '考研', '雅思', '托福', '英语', '学习', '教程合集', '公开课',
      '读本书', '书单', '论文指导', 'course', 'tutorial', 'learn', 'mooc',
    ],
    weight: 1,
  },
  {
    domain: '阅读资讯',
    keywords: [
      '新闻', '周报', '早报', '专栏', '深度报道', '公众号', '博客', '访谈', '观点',
      'nf', 'newsletter', 'article', '杂志', '随笔', '知乎', '少数派',
    ],
    weight: 1,
  },
  {
    domain: '影音娱乐',
    keywords: [
      'bilibili', 'b站', 'youtube', '视频', '音乐', '电影', '剧集', '综艺', '游戏',
      '动漫', '番剧', '直播', '歌单', '攻略', 'steam', 'playlist',
    ],
    weight: 2,
  },
  {
    domain: '生活消费',
    keywords: [
      '淘宝', '京东', '购物', '好物', '优惠券', '菜谱', '美食', '装修', '家居', '健身',
      '健康', '护肤', '母婴', '穿搭', '团购', '点评', '种草',
    ],
    weight: 2,
  },
  {
    domain: '出行地图',
    keywords: [
      '旅行', '旅游', '攻略', '酒店', '机票', '高铁', '火车票', '12306', '地图', '导航',
      '签证', '自驾', '行程', '携程', '民宿', 'flight', 'hotel',
    ],
    weight: 2,
  },
  {
    domain: '金融理财',
    keywords: [
      '基金', '股票', '证券', '理财', '投资', '财报', '估值', '保险', '信用卡', '报销',
      '发票', '个税', '税务', '基金定投', 'etf', '加密', '比特币', '支付',
    ],
    weight: 2,
  },
  {
    domain: '工作职业',
    keywords: [
      '招聘', '求职', '简历', '面试', 'offer', '职场', '晋升', '副业', '远程工作',
      '自由职业', '薪资', '跳槽', '岗位', 'jd', 'interview', 'resume', 'career',
    ],
    weight: 2,
  },
] as const;

/** Controlled topic-tag vocabulary: themes that cut across folder boundaries. */
export const TOPIC_TAG_RULES: ReadonlyArray<{ tag: string; keywords: readonly string[] }> = [
  // 开发技术
  { tag: 'React', keywords: ['react', 'next.js', 'jsx', 'hooks'] },
  { tag: 'TypeScript', keywords: ['typescript', 'tsconfig', '.ts', 'type-safe'] },
  { tag: 'Python', keywords: ['python', 'django', 'fastapi', 'pandas'] },
  { tag: 'JavaScript', keywords: ['javascript', 'mdn', 'ecmascript', 'async'] },
  { tag: 'Node.js', keywords: ['node.js', 'nodejs', '事件循环', 'npm'] },
  { tag: '前端', keywords: ['前端', 'frontend', 'css', 'html', 'vue', 'svelte'] },
  { tag: '后端', keywords: ['后端', 'backend', 'api', '微服务', 'grpc'] },
  { tag: '算法', keywords: ['算法', '数据结构', 'leetcode', '刷题'] },
  { tag: '开源', keywords: ['github', '开源', 'open source', 'npm', 'package'] },
  { tag: '教程', keywords: ['教程', 'tutorial', '入门', 'learn', '课程', '实战', 'guide'] },

  // 人工智能
  { tag: 'AI 编程', keywords: ['copilot', 'cursor', 'ai 编程', 'ai编程', '代码生成'] },
  { tag: '大模型', keywords: ['llm', '大模型', 'gpt', 'claude', 'prompt', 'rag', 'transformer'] },
  { tag: '论文', keywords: ['论文', 'arxiv', 'paper', '机器学习', 'deep learning'] },

  // 设计创意
  { tag: '设计系统', keywords: ['design system', '设计系统', '组件库', 'design tokens'] },
  { tag: '交互设计', keywords: ['交互设计', 'ui/ux', '原型', 'mobbin', '用户体验'] },
  { tag: '视觉设计', keywords: ['视觉设计', '配色', '字体', '海报', '插画', '排版', 'awwwards'] },
  { tag: '设计素材', keywords: ['素材', '图标', 'dribbble', 'behance', 'unsplash', 'iconfont', '站酷', 'figma'] },

  // 云服务与运维
  { tag: '云部署', keywords: ['cloudflare', 'deploy', '部署', 'docker', 'kubernetes', 'serverless', 'ci/cd'] },
  { tag: '服务器', keywords: ['服务器', 'ec2', 'vps', 'cvm', 'nginx', 'aliyun', 'aws'] },
  { tag: '云安全', keywords: ['ssl', 'tls', '证书', '加固', '安全'] },
  { tag: '数据库', keywords: ['数据库', 'supabase', 'sqlite', 'postgres', 'mysql', 'redis'] },

  // 效率办公
  { tag: '效率工具', keywords: ['notion', 'obsidian', '飞书', '工具', '效率'] },
  { tag: '笔记', keywords: ['笔记', '语雀', 'second brain', '第二大脑', '知识管理', '知识库'] },
  { tag: '任务管理', keywords: ['待办', 'linear', 'todoist', '日历', '项目管理', '工作流'] },
  { tag: '文档协作', keywords: ['文档', '表格', 'dropbox', '网盘', '模板', '协作'] },

  // 学习成长
  { tag: '语言学习', keywords: ['英语', '雅思', '托福', 'duolingo', '口语', 'language'] },
  { tag: '课程', keywords: ['公开课', 'mooc', 'edx', 'coursera', '网课', '考试', '考研'] },
  { tag: '书单', keywords: ['书单', '读书', '成长', '学习'] },

  // 阅读资讯
  { tag: '新闻', keywords: ['新闻', '早报', '周报', '36氪', '虎嗅', 'the verge', 'techcrunch'] },
  { tag: '专栏', keywords: ['专栏', '公众号', 'substack', 'medium', 'blog', 'newsletter', '访谈', '观点'] },
  { tag: '书评', keywords: ['书评', '随笔', '微信读书', '豆瓣'] },

  // 影音娱乐
  { tag: '音乐', keywords: ['音乐', '歌单', 'spotify', 'playlist', '网易云'] },
  { tag: '视频', keywords: ['视频', '剧集', 'vimeo', 'netflix', 'youtube', 'bilibili', 'b站'] },
  { tag: '游戏', keywords: ['游戏', '直播', 'twitch', 'steam', '攻略'] },

  // 生活消费
  { tag: '购物', keywords: ['购物', '淘宝', '京东', 'amazon', '好物', '优惠券', '种草', '商城'] },
  { tag: '美食', keywords: ['美食', '菜谱', '餐厅', '团购', '烘焙', '饮食'] },
  { tag: '家居', keywords: ['家居', '装修', '收纳', 'ikea', '桌搭'] },
  { tag: '健康', keywords: ['健身', '护肤', '健康', '母婴', '穿搭', '丁香医生'] },

  // 出行地图
  { tag: '导航', keywords: ['导航', '地图', '12306', '火车票', '高铁'] },
  { tag: '住宿', keywords: ['酒店', '民宿', 'airbnb', 'booking'] },
  { tag: '机票', keywords: ['机票', '航班', 'flight', '携程', '去哪儿'] },

  // 金融理财
  { tag: '理财', keywords: ['基金', '股票', '理财', '投资', 'etf', '财报', '定投', '估值'] },
  { tag: '加密货币', keywords: ['比特币', '加密', 'bitcoin', 'coinmarketcap', 'web3'] },
  { tag: '支付', keywords: ['支付', 'stripe', '支付宝', 'paypal', '账单', '信用卡'] },
  { tag: '税务报销', keywords: ['个税', '报销', '发票', '税务'] },

  // 工作职业
  { tag: '面试求职', keywords: ['面试', '简历', 'offer', '招聘', 'interview', '求职', '岗位', '薪资'] },
  { tag: '职场', keywords: ['职场', 'linkedin', '职业', '人脉', '晋升', '跳槽'] },
  { tag: '远程工作', keywords: ['远程工作', '自由职业', 'remote', '副业'] },
] as const;

/** Default confidence for a single weak keyword hit. */
const WEAK_KEYWORD_CONFIDENCE = 0.72;
const STRONG_KEYWORD_CONFIDENCE = 0.9;
const DEFAULT_CONFIDENCE = 0.45;

function hostOfUrl(url: string): string | null {
  try {
    const u = new URL(/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url) ? url : `https://${url}`);
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Case-folded text corpus for keyword scoring. */
function corpusOf(input: ClassifiableInput): string {
  let path = '';
  try {
    const u = new URL(/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(input.url) ? input.url : `https://${input.url}`);
    path = u.pathname.replace(/[-_/]+/g, ' ');
  } catch {
    /* hostless / broken URL — title still carries signal */
  }
  return [input.title, input.description, input.note, path, ...(input.folderPath ?? [])]
    .filter((s): s is string => typeof s === 'string' && s.length > 0)
    .join(' ')
    .toLowerCase();
}

/** ASCII short keywords need word boundaries so "ai" does not match "said". */
function keywordHits(text: string, rawKeyword: string): number {
  const kw = rawKeyword.toLowerCase().trim();
  if (!kw) return 0;
  if (/^[a-z0-9.+#-]{1,4}$/.test(kw) && !kw.includes(' ')) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'g');
    return [...text.matchAll(re)].length;
  }
  let count = 0;
  let at = text.indexOf(kw);
  while (at !== -1) {
    count += 1;
    at = text.indexOf(kw, at + kw.length);
  }
  return count;
}

/** Longest-suffix-first lookup so `docs.python.org` beats `python.org` if both exist. */
const SITE_RULES_SORTED = [...SITE_DOMAIN_RULES].sort((a, b) => b.host.length - a.host.length);

export function matchSiteRule(host: string | null): { host: string; domain: string } | null {
  if (!host) return null;
  for (const rule of SITE_RULES_SORTED) {
    const needle = rule.host.toLowerCase();
    if (host === needle || host.endsWith(`.${needle}`)) {
      return { host: needle, domain: rule.domain };
    }
  }
  return null;
}

/** Extracts up to `limit` ranked topic tags from the bookmark's own text. */
export function extractTopicTags(input: ClassifiableInput, limit = 3): string[] {
  const text = corpusOf(input);
  const scored = TOPIC_TAG_RULES.map((rule) => ({
    tag: rule.tag,
    score: rule.keywords.reduce((sum, kw) => sum + keywordHits(text, kw), 0),
  }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || TOPIC_TAG_RULES.findIndex((r) => r.tag === a.tag) -
      TOPIC_TAG_RULES.findIndex((r) => r.tag === b.tag));
  return scored.slice(0, limit).map((r) => r.tag);
}

/**
 * Deterministic classification with an explicit evidence chain:
 *   site rule > keyword rule > import folder > 其他 (never 未分类).
 */
export function classifyBookmarkDeterministic(input: ClassifiableInput): DeterministicClassification {
  const host = hostOfUrl(input.url);
  const site = siteFolderName(input.url);
  const topicTags = extractTopicTags(input);

  const siteRule = matchSiteRule(host);
  if (siteRule) {
    return {
      domain: canonicalDomain(siteRule.domain) ?? siteRule.domain,
      confidence: 0.96,
      reason: `站点规则：${siteRule.host} → ${siteRule.domain}`,
      source: 'site',
      topicTags,
      site,
    };
  }

  // Keyword scoring across all domains.
  const text = corpusOf(input);
  const scores = new Map<string, number>();
  for (const rule of TOPIC_KEYWORD_RULES) {
    const weight = rule.weight ?? 1;
    const score = rule.keywords.reduce((sum, kw) => sum + keywordHits(text, kw) * weight, 0);
    if (score > 0) scores.set(rule.domain, (scores.get(rule.domain) ?? 0) + score);
  }
  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked.length > 0) {
    const [domain, score] = ranked[0];
    const second = ranked[1]?.[1] ?? 0;
    const margin = score - second;
    const confidence = score >= 2 && margin >= 1
      ? STRONG_KEYWORD_CONFIDENCE
      : WEAK_KEYWORD_CONFIDENCE;
    return {
      domain: canonicalDomain(domain) ?? domain,
      confidence,
      reason: `主题关键词命中（${score} 分）→ ${domain}`,
      source: 'keyword',
      topicTags,
      site,
    };
  }

  // Imported browser folders often carry a human category: reuse if canonical.
  for (const segment of stripFolderWrappers(input.folderPath ?? [])) {
    const domain = canonicalDomain(segment);
    if (domain && domain !== '其他') {
      return {
        domain,
        confidence: 0.8,
        reason: `导入目录「${segment}」→ ${domain}`,
        source: 'folder',
        topicTags,
        site,
      };
    }
  }

  return {
    domain: '其他',
    confidence: DEFAULT_CONFIDENCE,
    reason: '标题与网址均无明显领域线索，暂归其他',
    source: 'default',
    topicTags,
    site,
  };
}

/** Minimum number of bookmarks in a (domain, site) bucket to earn a subfolder. */
export const MIN_SITE_FOLDER_SIZE = 2;

export interface HierarchyPlan {
  /** bookmarkId (or array index as string) → canonical folder path (depth ≤2). */
  paths: Map<string, string[]>;
  /** All folders to materialise, parents before children. */
  folders: string[][];
  /** Bookmarks kept directly under their domain (their site became a tag). */
  flattenedSites: number;
}

/**
 * Builds a shallow, maintainable browser-folder hierarchy from deterministic
 * classifications. A site subfolder is created only when ≥2 bookmarks share
 * `(domain, site)`; otherwise the bookmark sits directly under the domain and
 * the site is preserved as a `站点:XXX` tag by the caller.
 *
 * No path ever exceeds MAX_CATEGORY_DEPTH (2), contains 未分类, or repeats its
 * domain as the site name. A site label that would be shared across two
 * different domains is flattened too: the tag table has a global unique index
 * on (user_id, name), so creating two folders with the same name under
 * different parents would reparent one of them and corrupt derived paths.
 */
export function planHierarchy(
  items: Array<{ id: string; domain: string; site: string | null }>,
  minSiteFolderSize = MIN_SITE_FOLDER_SIZE,
): HierarchyPlan {
  const counts = new Map<string, number>();
  const siteDomains = new Map<string, Set<string>>();
  const normalized = items.map((item) => {
    const domain = canonicalDomain(item.domain) ?? '其他';
    const site = item.site && item.site !== domain ? cleanFolderName(item.site) : null;
    if (site) {
      const key = `${domain}\u0000${site}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      const domains = siteDomains.get(site) ?? new Set<string>();
      domains.add(domain);
      siteDomains.set(site, domains);
    }
    return { id: item.id, domain, site };
  });
  const crossDomainSiteLabels = new Set(
    [...siteDomains.entries()].filter(([, domains]) => domains.size > 1).map(([site]) => site),
  );

  const paths = new Map<string, string[]>();
  const folderSet = new Map<string, string[]>();
  let flattenedSites = 0;

  for (const item of normalized) {
    const key = item.site ? `${item.domain}\u0000${item.site}` : '';
    const path =
      item.site &&
      !crossDomainSiteLabels.has(item.site) &&
      (counts.get(key) ?? 0) >= minSiteFolderSize
        ? [item.domain, item.site]
        : [item.domain];
    if (item.site && path.length === 1) flattenedSites += 1;
    paths.set(item.id, path);
    for (let d = 1; d <= Math.min(path.length, MAX_CATEGORY_DEPTH); d += 1) {
      const prefix = path.slice(0, d);
      folderSet.set(prefix.join(' > '), prefix);
    }
  }

  const folders = [...folderSet.values()].sort(
    (a, b) => a.length - b.length || a.join(' > ').localeCompare(b.join(' > '), 'zh-CN'),
  );
  return { paths, folders, flattenedSites };
}

/** Generic browser-export folder names that carry no category information. */
const JUNK_FOLDER_KEYS = new Set([
  '未分类',
  '未命名',
  '临时',
  '新建文件夹',
  '其他书签',
  '收藏夹栏',
  '书签栏',
  'bookmarks bar',
  'bookmarks toolbar',
  'favorites bar',
  'imported',
  'misc',
]);

/** True for generic browser-export folder names that carry no category signal. */
export function isJunkFolderName(name: string): boolean {
  return JUNK_FOLDER_KEYS.has(cleanFolderName(name).toLowerCase());
}

/**
 * Cleans a raw browser folder path before it is allowed to become a protected
 * `browser_folder` placement: strips wrappers/AI session folders, folds known
 * domain aliases, caps depth to 2, and requires the top-level segment to be a
 * controlled domain, the adult quarantine bucket, or an existing legitimate
 * user root (`allowedTopLevel`). Returns null for junk paths so messy browser
 * folders never poison the cloud tree or permanently exempt a bookmark from
 * auto-organize.
 */
export function normalizeBrowserCategoryPath(
  path: readonly string[] | null | undefined,
  allowedTopLevel?: ReadonlySet<string>,
): string[] | null {
  if (!Array.isArray(path)) return null;
  const stripped = stripFolderWrappers(path)
    .map((s) => cleanFolderName(s))
    .filter((s) => s.length > 0 && s.length <= MAX_FOLDER_NAME_LENGTH && !isJunkFolderName(s));
  if (stripped.length === 0) return null;
  if (stripped[0].trim() === ADULT_DOMAIN) return [ADULT_DOMAIN];
  const top = canonicalDomain(stripped[0]) ??
    (allowedTopLevel?.has(stripped[0].toLowerCase()) ? stripped[0] : null);
  if (!top || top === UNCATEGORIZED_NAME) return null;
  const rawLeaf = stripped.length >= 2 ? cleanFolderName(stripped[stripped.length - 1]) : null;
  const leaf =
    rawLeaf && rawLeaf !== top && rawLeaf !== ADULT_DOMAIN && !isJunkFolderName(rawLeaf)
      ? rawLeaf
      : null;
  const result = leaf ? [top, leaf] : [top];
  return result.slice(0, MAX_CATEGORY_DEPTH);
}
