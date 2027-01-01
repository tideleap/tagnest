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

export type RuleSource = 'site' | 'keyword' | 'host' | 'folder' | 'tld' | 'inherited' | 'default';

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
  { host: 'onedrive.com', domain: '效率办公' },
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
  { host: 'sina.com.cn', domain: '阅读资讯' },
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

  // ---- coverage expansion (v3.1): common CN + global long-tail sites ----
  // 开发技术
  { host: 'githubusercontent.com', domain: '开发技术' },
  { host: 'gitee.com', domain: '开发技术' },
  { host: 'coding.net', domain: '开发技术' },
  { host: 'oschina.net', domain: '开发技术' },
  { host: 'cnblogs.com', domain: '开发技术' },
  { host: 'coolshell.cn', domain: '开发技术' },
  { host: 'ruanyifeng.com', domain: '开发技术' },
  { host: 'liaoxuefeng.com', domain: '开发技术' },
  { host: 'infoq.com', domain: '开发技术' },
  { host: 'w3.org', domain: '开发技术' },
  { host: 'w3schools.com', domain: '开发技术' },
  { host: 'runoob.com', domain: '开发技术' },
  { host: 'developer.apple.com', domain: '开发技术' },
  { host: 'developer.android.com', domain: '开发技术' },
  { host: 'leetcode.cn', domain: '开发技术' },
  { host: 'atcoder.jp', domain: '开发技术' },
  { host: 'codeforces.com', domain: '开发技术' },
  { host: 'hackerrank.com', domain: '开发技术' },
  { host: 'codewars.com', domain: '开发技术' },
  { host: 'freecodecamp.org', domain: '开发技术' },
  { host: 'javascript.info', domain: '开发技术' },
  { host: 'reactjs.org', domain: '开发技术' },
  { host: 'vitejs.dev', domain: '开发技术' },
  { host: 'nextjs.org', domain: '开发技术' },
  { host: 'svelte.dev', domain: '开发技术' },
  { host: 'angular.dev', domain: '开发技术' },
  { host: 'nuxt.com', domain: '开发技术' },
  { host: 'expressjs.com', domain: '开发技术' },
  { host: 'nestjs.com', domain: '开发技术' },
  { host: 'djangoproject.com', domain: '开发技术' },
  { host: 'flask.palletsprojects.com', domain: '开发技术' },
  { host: 'spring.io', domain: '开发技术' },
  { host: 'laravel.com', domain: '开发技术' },
  { host: 'php.net', domain: '开发技术' },
  { host: 'ruby-lang.org', domain: '开发技术' },
  { host: 'swift.org', domain: '开发技术' },
  { host: 'kotlinlang.org', domain: '开发技术' },
  { host: 'dart.dev', domain: '开发技术' },
  { host: 'flutter.dev', domain: '开发技术' },
  { host: 'tensorflow.org', domain: '开发技术' },
  { host: 'pytorch.org', domain: '开发技术' },
  { host: 'scikit-learn.org', domain: '开发技术' },
  { host: 'numpy.org', domain: '开发技术' },
  { host: 'pandas.pydata.org', domain: '开发技术' },
  { host: 'jupyter.org', domain: '开发技术' },
  { host: 'git-scm.com', domain: '开发技术' },
  { host: 'sourcegraph.com', domain: '开发技术' },
  { host: 'jenkins.io', domain: '开发技术' },
  { host: 'gradle.org', domain: '开发技术' },
  { host: 'maven.apache.org', domain: '开发技术' },
  { host: 'apache.org', domain: '开发技术' },
  { host: 'postman.com', domain: '开发技术' },
  { host: 'swagger.io', domain: '开发技术' },
  { host: 'regex101.com', domain: '开发技术' },
  { host: 'sqlite.org', domain: '开发技术' },
  { host: 'postgresql.org', domain: '开发技术' },
  { host: 'mysql.com', domain: '开发技术' },
  { host: 'mongodb.com', domain: '开发技术' },
  { host: 'redis.io', domain: '开发技术' },
  { host: 'elastic.co', domain: '开发技术' },
  { host: 'nginx.org', domain: '开发技术' },
  { host: 'stackblitz.com', domain: '开发技术' },
  { host: 'replit.com', domain: '开发技术' },
  { host: 'juejin.im', domain: '开发技术' },
  { host: 'toutiao.io', domain: '开发技术' },
  { host: 'gitea.com', domain: '开发技术' },
  { host: 'jetbrains.com', domain: '开发技术' },
  { host: 'vscode.dev', domain: '开发技术' },
  { host: 'code.visualstudio.com', domain: '开发技术' },

  // 人工智能
  { host: 'chatgpt.com', domain: '人工智能' },
  { host: 'chat.openai.com', domain: '人工智能' },
  { host: 'platform.openai.com', domain: '人工智能' },
  { host: 'modelscope.cn', domain: '人工智能' },
  { host: 'stability.ai', domain: '人工智能' },
  { host: 'runwayml.com', domain: '人工智能' },
  { host: 'deepmind.google', domain: '人工智能' },
  { host: 'deepmind.com', domain: '人工智能' },
  { host: 'gemini.google.com', domain: '人工智能' },
  { host: 'aistudio.google.com', domain: '人工智能' },
  { host: 'x.ai', domain: '人工智能' },
  { host: 'perplexity.ai', domain: '人工智能' },
  { host: 'poe.com', domain: '人工智能' },
  { host: 'coze.cn', domain: '人工智能' },
  { host: 'coze.com', domain: '人工智能' },
  { host: 'dify.ai', domain: '人工智能' },
  { host: 'langchain.com', domain: '人工智能' },
  { host: 'llamaindex.ai', domain: '人工智能' },
  { host: 'together.ai', domain: '人工智能' },
  { host: 'groq.com', domain: '人工智能' },
  { host: 'mistral.ai', domain: '人工智能' },
  { host: 'qwen.ai', domain: '人工智能' },
  { host: 'chatglm.cn', domain: '人工智能' },
  { host: 'yiyan.baidu.com', domain: '人工智能' },
  { host: 'kimi.moonshot.cn', domain: '人工智能' },
  { host: 'moonshot.cn', domain: '人工智能' },
  { host: 'doubao.com', domain: '人工智能' },
  { host: 'yuanbao.tencent.com', domain: '人工智能' },
  { host: 'windsurf.ai', domain: '人工智能' },
  { host: 'codeium.com', domain: '人工智能' },
  { host: 'tabnine.com', domain: '人工智能' },
  { host: 'elevenlabs.io', domain: '人工智能' },
  { host: 'suno.com', domain: '人工智能' },
  { host: 'character.ai', domain: '人工智能' },
  { host: 'civitai.com', domain: '人工智能' },
  { host: 'openrouter.ai', domain: '人工智能' },
  { host: 'siliconflow.cn', domain: '人工智能' },
  { host: 'notebooklm.google.com', domain: '人工智能' },
  { host: 'colab.research.google.com', domain: '人工智能' },

  // 设计创意
  { host: 'pixabay.com', domain: '设计创意' },
  { host: 'canva.cn', domain: '设计创意' },
  { host: 'huaban.com', domain: '设计创意' },
  { host: '58pic.com', domain: '设计创意' },
  { host: 'hellorf.com', domain: '设计创意' },
  { host: 'gettyimages.com', domain: '设计创意' },
  { host: 'shutterstock.com', domain: '设计创意' },
  { host: 'freepik.com', domain: '设计创意' },
  { host: 'envato.com', domain: '设计创意' },
  { host: 'lottiefiles.com', domain: '设计创意' },
  { host: 'rive.app', domain: '设计创意' },
  { host: 'spline.design', domain: '设计创意' },
  { host: 'remove.bg', domain: '设计创意' },
  { host: 'tinypng.com', domain: '设计创意' },
  { host: 'squoosh.app', domain: '设计创意' },
  { host: 'photopea.com', domain: '设计创意' },
  { host: 'adobe.com', domain: '设计创意' },
  { host: 'affinity.serif.com', domain: '设计创意' },
  { host: 'blender.org', domain: '设计创意' },
  { host: 'uimovement.com', domain: '设计创意' },
  { host: 'lapa.ninja', domain: '设计创意' },
  { host: 'siteinspire.com', domain: '设计创意' },
  { host: 'designspiration.com', domain: '设计创意' },
  { host: 'fonts.google.com', domain: '设计创意' },
  { host: 'fontsinuse.com', domain: '设计创意' },
  { host: 'iconify.design', domain: '设计创意' },
  { host: 'flaticon.com', domain: '设计创意' },
  { host: 'fontawesome.com', domain: '设计创意' },
  { host: 'lucide.dev', domain: '设计创意' },
  { host: 'coolors.co', domain: '设计创意' },
  { host: 'colorhunt.co', domain: '设计创意' },
  { host: 'material.io', domain: '设计创意' },
  { host: 'pinterest.com', domain: '设计创意' },
  { host: 'mobbin.design', domain: '设计创意' },
  { host: 'icons8.com', domain: '设计创意' },

  // 云服务与运维
  { host: 'cloud.tencent.com', domain: '云服务与运维' },
  { host: 'huaweicloud.com', domain: '云服务与运维' },
  { host: 'volcengine.com', domain: '云服务与运维' },
  { host: 'ucloud.cn', domain: '云服务与运维' },
  { host: 'qiniu.com', domain: '云服务与运维' },
  { host: 'upyun.com', domain: '云服务与运维' },
  { host: 'vultr.com', domain: '云服务与运维' },
  { host: 'render.com', domain: '云服务与运维' },
  { host: 'railway.app', domain: '云服务与运维' },
  { host: 'workers.dev', domain: '云服务与运维' },
  { host: 'r2.dev', domain: '云服务与运维' },
  { host: 'grafana.com', domain: '云服务与运维' },
  { host: 'prometheus.io', domain: '云服务与运维' },
  { host: 'datadoghq.com', domain: '云服务与运维' },
  { host: 'newrelic.com', domain: '云服务与运维' },
  { host: 'uptimerobot.com', domain: '云服务与运维' },
  { host: 'namecheap.com', domain: '云服务与运维' },
  { host: 'godaddy.com', domain: '云服务与运维' },
  { host: 'namesilo.com', domain: '云服务与运维' },
  { host: 'dnspod.cn', domain: '云服务与运维' },
  { host: 'letsencrypt.org', domain: '云服务与运维' },
  { host: 'bt.cn', domain: '云服务与运维' },
  { host: '1panel.cn', domain: '云服务与运维' },
  { host: 'zerotier.com', domain: '云服务与运维' },
  { host: 'tailscale.com', domain: '云服务与运维' },
  { host: 'ngrok.com', domain: '云服务与运维' },
  { host: 'oracle.com', domain: '云服务与运维' },
  { host: 'openwrt.org', domain: '云服务与运维' },
  { host: 'synology.com', domain: '云服务与运维' },
  { host: 'truenas.com', domain: '云服务与运维' },
  { host: 'qnap.com', domain: '云服务与运维' },

  // 效率办公
  { host: 'docs.google.com', domain: '效率办公' },
  { host: 'drive.google.com', domain: '效率办公' },
  { host: 'mail.google.com', domain: '效率办公' },
  { host: 'calendar.google.com', domain: '效率办公' },
  { host: 'meet.google.com', domain: '效率办公' },
  { host: 'keep.google.com', domain: '效率办公' },
  { host: 'translate.google.com', domain: '效率办公' },
  { host: 'larksuite.com', domain: '效率办公' },
  { host: 'work.weixin.qq.com', domain: '效率办公' },
  { host: 'outlook.com', domain: '效率办公' },
  { host: 'outlook.live.com', domain: '效率办公' },
  { host: 'office.com', domain: '效率办公' },
  { host: 'live.com', domain: '效率办公' },
  { host: 'icloud.com', domain: '效率办公' },
  { host: '126.com', domain: '效率办公' },
  { host: '163.com', domain: '阅读资讯' },
  { host: 'mail.163.com', domain: '效率办公' },
  { host: 'asana.com', domain: '效率办公' },
  { host: 'monday.com', domain: '效率办公' },
  { host: 'clickup.com', domain: '效率办公' },
  { host: 'atlassian.com', domain: '效率办公' },
  { host: 'atlassian.net', domain: '效率办公' },
  { host: 'discord.com', domain: '效率办公' },
  { host: 'box.com', domain: '效率办公' },
  { host: 'roamresearch.com', domain: '效率办公' },
  { host: 'craft.do', domain: '效率办公' },
  { host: 'xmind.cn', domain: '效率办公' },
  { host: 'xmind.app', domain: '效率办公' },
  { host: 'processon.com', domain: '效率办公' },
  { host: 'boardmix.cn', domain: '效率办公' },
  { host: 'kdocs.cn', domain: '效率办公' },
  { host: 'mubu.com', domain: '效率办公' },
  { host: 'zotero.org', domain: '效率办公' },
  { host: 'endnote.com', domain: '效率办公' },
  { host: 'calendly.com', domain: '效率办公' },
  { host: 'typeform.com', domain: '效率办公' },
  { host: 'airtable.com', domain: '效率办公' },
  { host: 'teambition.com', domain: '效率办公' },
  { host: 'edrawsoft.cn', domain: '效率办公' },
  { host: 'diagrams.net', domain: '效率办公' },
  { host: 'plantuml.com', domain: '效率办公' },
  { host: 'excalidraw.com', domain: '效率办公' },
  { host: 'tldraw.com', domain: '效率办公' },
  { host: 'miro.com', domain: '效率办公' },

  // 学习成长
  { host: 'imooc.com', domain: '学习成长' },
  { host: 'geekbang.org', domain: '学习成长' },
  { host: 'ke.qq.com', domain: '学习成长' },
  { host: 'study.163.com', domain: '学习成长' },
  { host: 'open.163.com', domain: '学习成长' },
  { host: 'ted.com', domain: '学习成长' },
  { host: 'wikiwand.com', domain: '学习成长' },
  { host: 'britannica.com', domain: '学习成长' },
  { host: 'wikihow.com', domain: '学习成长' },
  { host: 'shanbay.com', domain: '学习成长' },
  { host: 'youdao.com', domain: '学习成长' },
  { host: 'dict.cn', domain: '学习成长' },
  { host: 'iciba.com', domain: '学习成长' },
  { host: 'grammarly.com', domain: '学习成长' },
  { host: 'zhihuishu.com', domain: '学习成长' },
  { host: 'chaoxing.com', domain: '学习成长' },
  { host: 'ocw.mit.edu', domain: '学习成长' },
  { host: 'scholar.google.com', domain: '学习成长' },
  { host: 'scholar.google.cn', domain: '学习成长' },
  { host: 'xueersi.com', domain: '学习成长' },
  { host: 'zuoyebang.com', domain: '学习成长' },
  { host: 'koolearn.com', domain: '学习成长' },

  // 阅读资讯
  { host: 'mp.weixin.qq.com', domain: '阅读资讯' },
  { host: 'weibo.com', domain: '阅读资讯' },
  { host: 'weibo.cn', domain: '阅读资讯' },
  { host: 'toutiao.com', domain: '阅读资讯' },
  { host: 'news.sina.com.cn', domain: '阅读资讯' },
  { host: 'sohu.com', domain: '阅读资讯' },
  { host: 'ifeng.com', domain: '阅读资讯' },
  { host: 'thepaper.cn', domain: '阅读资讯' },
  { host: 'jiemian.com', domain: '阅读资讯' },
  { host: 'caixin.com', domain: '阅读资讯' },
  { host: 'cnbeta.com', domain: '阅读资讯' },
  { host: 'ithome.com', domain: '阅读资讯' },
  { host: 'solidot.org', domain: '阅读资讯' },
  { host: 'geekpark.net', domain: '阅读资讯' },
  { host: 'pingwest.com', domain: '阅读资讯' },
  { host: 'tmtpost.com', domain: '阅读资讯' },
  { host: 'qbitai.com', domain: '阅读资讯' },
  { host: 'guokr.com', domain: '阅读资讯' },
  { host: 'jianshu.com', domain: '阅读资讯' },
  { host: 'goodreads.com', domain: '阅读资讯' },
  { host: 'feedly.com', domain: '阅读资讯' },
  { host: 'inoreader.com', domain: '阅读资讯' },
  { host: 'flipboard.com', domain: '阅读资讯' },
  { host: 'instapaper.com', domain: '阅读资讯' },
  { host: 'getpocket.com', domain: '阅读资讯' },
  { host: 'readwise.io', domain: '阅读资讯' },
  { host: 'cubox.cc', domain: '阅读资讯' },
  { host: 'dedao.cn', domain: '阅读资讯' },
  { host: 'news.ycombinator.com', domain: '阅读资讯' },
  { host: 'nytimes.com', domain: '阅读资讯' },
  { host: 'reuters.com', domain: '阅读资讯' },
  { host: 'theguardian.com', domain: '阅读资讯' },
  { host: 'cnn.com', domain: '阅读资讯' },
  { host: 'engadget.com', domain: '阅读资讯' },
  { host: 'wired.com', domain: '阅读资讯' },
  { host: 'arstechnica.com', domain: '阅读资讯' },
  { host: 'economist.com', domain: '阅读资讯' },
  { host: 'apnews.com', domain: '阅读资讯' },
  { host: 'zaobao.com', domain: '阅读资讯' },
  { host: 'huanqiu.com', domain: '阅读资讯' },
  { host: 'chinadaily.com.cn', domain: '阅读资讯' },
  { host: 'people.com.cn', domain: '阅读资讯' },
  { host: 'xinhuanet.com', domain: '阅读资讯' },
  { host: 'cctv.com', domain: '阅读资讯' },
  { host: 'stcn.com', domain: '阅读资讯' },
  { host: 'xiaoyuzhoufm.com', domain: '影音娱乐' },

  // 影音娱乐
  { host: 'v.qq.com', domain: '影音娱乐' },
  { host: 'y.qq.com', domain: '影音娱乐' },
  { host: 'mgtv.com', domain: '影音娱乐' },
  { host: 'douyu.com', domain: '影音娱乐' },
  { host: 'huya.com', domain: '影音娱乐' },
  { host: 'douyin.com', domain: '影音娱乐' },
  { host: 'kuaishou.com', domain: '影音娱乐' },
  { host: 'ixigua.com', domain: '影音娱乐' },
  { host: 'acfun.cn', domain: '影音娱乐' },
  { host: 'tiktok.com', domain: '影音娱乐' },
  { host: 'instagram.com', domain: '影音娱乐' },
  { host: 'facebook.com', domain: '影音娱乐' },
  { host: 'x.com', domain: '影音娱乐' },
  { host: 'twitter.com', domain: '影音娱乐' },
  { host: 'reddit.com', domain: '影音娱乐' },
  { host: 'snapchat.com', domain: '影音娱乐' },
  { host: 'threads.net', domain: '影音娱乐' },
  { host: 'music.apple.com', domain: '影音娱乐' },
  { host: 'tv.apple.com', domain: '影音娱乐' },
  { host: 'podcasts.apple.com', domain: '影音娱乐' },
  { host: 'kugou.com', domain: '影音娱乐' },
  { host: 'kuwo.cn', domain: '影音娱乐' },
  { host: 'migu.cn', domain: '影音娱乐' },
  { host: 'imdb.com', domain: '影音娱乐' },
  { host: 'rottentomatoes.com', domain: '影音娱乐' },
  { host: 'letterboxd.com', domain: '影音娱乐' },
  { host: 'steamcommunity.com', domain: '影音娱乐' },
  { host: 'steamdb.info', domain: '影音娱乐' },
  { host: 'gog.com', domain: '影音娱乐' },
  { host: 'itch.io', domain: '影音娱乐' },
  { host: 'nintendo.com', domain: '影音娱乐' },
  { host: 'playstation.com', domain: '影音娱乐' },
  { host: 'xbox.com', domain: '影音娱乐' },
  { host: 'ea.com', domain: '影音娱乐' },
  { host: 'ubisoft.com', domain: '影音娱乐' },
  { host: 'play.google.com', domain: '影音娱乐' },
  { host: 'bilibili.tv', domain: '影音娱乐' },

  // 生活消费
  { host: '1688.com', domain: '生活消费' },
  { host: 'alibaba.com', domain: '生活消费' },
  { host: 'vip.com', domain: '生活消费' },
  { host: 'suning.com', domain: '生活消费' },
  { host: 'dangdang.com', domain: '生活消费' },
  { host: 'smzdm.com', domain: '生活消费' },
  { host: 'xiachufang.com', domain: '生活消费' },
  { host: 'meishij.net', domain: '生活消费' },
  { host: 'douguo.com', domain: '生活消费' },
  { host: 'haodf.com', domain: '生活消费' },
  { host: 'boohee.com', domain: '生活消费' },
  { host: 'dingxiangyisheng.com', domain: '生活消费' },
  { host: 'lianjia.com', domain: '生活消费' },
  { host: 'ke.com', domain: '生活消费' },
  { host: 'anjuke.com', domain: '生活消费' },
  { host: '58.com', domain: '生活消费' },
  { host: 'fang.com', domain: '生活消费' },
  { host: 'ziroom.com', domain: '生活消费' },
  { host: 'babytree.com', domain: '生活消费' },
  { host: 'youzan.com', domain: '生活消费' },
  { host: 'autohome.com.cn', domain: '生活消费' },
  { host: 'dongchedi.com', domain: '生活消费' },
  { host: 'yiche.com', domain: '生活消费' },
  { host: 'costco.com', domain: '生活消费' },
  { host: 'walmart.com', domain: '生活消费' },
  { host: 'target.com', domain: '生活消费' },
  { host: 'ebay.com', domain: '生活消费' },
  { host: 'etsy.com', domain: '生活消费' },
  { host: 'shein.com', domain: '生活消费' },
  { host: 'temu.com', domain: '生活消费' },
  { host: 'uniqlo.com', domain: '生活消费' },
  { host: 'nike.com', domain: '生活消费' },
  { host: 'adidas.com', domain: '生活消费' },
  { host: 'hm.com', domain: '生活消费' },
  { host: 'zara.com', domain: '生活消费' },
  { host: 'starbucks.com', domain: '生活消费' },
  { host: 'mcdonalds.com', domain: '生活消费' },

  // 出行地图
  { host: 'gaode.com', domain: '出行地图' },
  { host: 'ditu.google.cn', domain: '出行地图' },
  { host: 'maps.apple.com', domain: '出行地图' },
  { host: 'openstreetmap.org', domain: '出行地图' },
  { host: 'trip.com', domain: '出行地图' },
  { host: 'ly.com', domain: '出行地图' },
  { host: 'tuniu.com', domain: '出行地图' },
  { host: 'elong.com', domain: '出行地图' },
  { host: 'skyscanner.com', domain: '出行地图' },
  { host: 'skyscanner.cn', domain: '出行地图' },
  { host: 'kayak.com', domain: '出行地图' },
  { host: 'expedia.com', domain: '出行地图' },
  { host: 'agoda.com', domain: '出行地图' },
  { host: 'hotels.com', domain: '出行地图' },
  { host: 'didiglobal.com', domain: '出行地图' },
  { host: 'didichuxing.com', domain: '出行地图' },
  { host: 'uber.com', domain: '出行地图' },
  { host: 'lyft.com', domain: '出行地图' },
  { host: 'moji.com', domain: '出行地图' },
  { host: '12306.com', domain: '出行地图' },
  { host: 'chinahighway.com', domain: '出行地图' },
  { host: 'chebada.com', domain: '出行地图' },
  { host: 'bus365.com', domain: '出行地图' },

  // 金融理财
  { host: 'finance.sina.com.cn', domain: '金融理财' },
  { host: 'money.163.com', domain: '金融理财' },
  { host: '10jqka.com.cn', domain: '金融理财' },
  { host: 'wallstreetcn.com', domain: '金融理财' },
  { host: 'jin10.com', domain: '金融理财' },
  { host: 'cls.cn', domain: '金融理财' },
  { host: 'yicai.com', domain: '金融理财' },
  { host: 'ft.com', domain: '金融理财' },
  { host: 'wsj.com', domain: '金融理财' },
  { host: 'bloomberg.com', domain: '金融理财' },
  { host: 'tradingview.com', domain: '金融理财' },
  { host: 'investing.com', domain: '金融理财' },
  { host: 'coingecko.com', domain: '金融理财' },
  { host: 'etherscan.io', domain: '金融理财' },
  { host: 'coinbase.com', domain: '金融理财' },
  { host: 'okx.com', domain: '金融理财' },
  { host: 'bybit.com', domain: '金融理财' },
  { host: 'kraken.com', domain: '金融理财' },
  { host: 'wise.com', domain: '金融理财' },
  { host: 'payoneer.com', domain: '金融理财' },
  { host: 'icbc.com.cn', domain: '金融理财' },
  { host: 'ccb.com', domain: '金融理财' },
  { host: 'boc.cn', domain: '金融理财' },
  { host: 'abchina.com', domain: '金融理财' },
  { host: 'bankcomm.com', domain: '金融理财' },
  { host: 'cmbchina.com', domain: '金融理财' },
  { host: 'psbc.com', domain: '金融理财' },
  { host: 'spdb.com.cn', domain: '金融理财' },
  { host: 'cib.com.cn', domain: '金融理财' },
  { host: 'pingan.com', domain: '金融理财' },
  { host: 'fund.eastmoney.com', domain: '金融理财' },
  { host: 'quote.eastmoney.com', domain: '金融理财' },
  { host: 'opensea.io', domain: '金融理财' },

  // 工作职业
  { host: 'zhaopin.com', domain: '工作职业' },
  { host: '51job.com', domain: '工作职业' },
  { host: 'maimai.cn', domain: '工作职业' },
  { host: 'glassdoor.com', domain: '工作职业' },
  { host: 'upwork.com', domain: '工作职业' },
  { host: 'fiverr.com', domain: '工作职业' },
  { host: 'freelancer.com', domain: '工作职业' },
  { host: 'toptal.com', domain: '工作职业' },
  { host: 'remoteok.com', domain: '工作职业' },
  { host: 'weworkremotely.com', domain: '工作职业' },
  { host: 'remotive.com', domain: '工作职业' },
  { host: 'wellfound.com', domain: '工作职业' },
  { host: 'dajie.com', domain: '工作职业' },
  { host: 'shixiseng.com', domain: '工作职业' },
  { host: 'yingjiesheng.com', domain: '工作职业' },
  { host: 'iguopin.com', domain: '工作职业' },
  { host: 'ncss.cn', domain: '工作职业' },

  // A few high-traffic general-purpose portals (sub-domains override via longer suffix)
  { host: 'baidu.com', domain: '效率办公' },
  { host: 'producthunt.com', domain: '开发技术' },
  { host: 'tripadvisor.com', domain: '出行地图' },
  { host: 'google.cn', domain: '效率办公' },
  { host: 'google.com.hk', domain: '效率办公' },
  { host: 'bing.com', domain: '效率办公' },
  { host: 'cn.bing.com', domain: '效率办公' },
  { host: 'so.com', domain: '效率办公' },
  { host: 'sogou.com', domain: '效率办公' },

  // ── v3.2 long-tail coverage expansion ────────────────────────────────────
  // 开发技术
  { host: 'devdocs.io', domain: '开发技术' },
  { host: 'docs.rs', domain: '开发技术' },
  { host: 'pkg.go.dev', domain: '开发技术' },
  { host: 'tailwindcss.com', domain: '开发技术' },
  { host: 'webpack.js.org', domain: '开发技术' },
  { host: 'babeljs.io', domain: '开发技术' },
  { host: 'eslint.org', domain: '开发技术' },
  { host: 'prettier.io', domain: '开发技术' },
  { host: 'jestjs.io', domain: '开发技术' },
  { host: 'vitest.dev', domain: '开发技术' },
  { host: 'playwright.dev', domain: '开发技术' },
  { host: 'cypress.io', domain: '开发技术' },
  { host: 'astro.build', domain: '开发技术' },
  { host: 'remix.run', domain: '开发技术' },
  { host: 'fastapi.tiangolo.com', domain: '开发技术' },
  { host: 'rubyonrails.org', domain: '开发技术' },
  { host: 'rabbitmq.com', domain: '开发技术' },
  { host: 'kafka.apache.org', domain: '开发技术' },
  { host: 'terraform.io', domain: '开发技术' },
  { host: 'ansible.com', domain: '开发技术' },
  { host: 'circleci.com', domain: '开发技术' },
  { host: 'insomnia.rest', domain: '开发技术' },
  { host: 'httpie.io', domain: '开发技术' },
  { host: 'curl.se', domain: '开发技术' },
  { host: 'gitkraken.com', domain: '开发技术' },
  { host: 'exercism.org', domain: '开发技术' },
  { host: 'jsfiddle.net', domain: '开发技术' },
  { host: 'w3school.com.cn', domain: '开发技术' },
  { host: 'css-tricks.com', domain: '开发技术' },
  { host: 'smashingmagazine.com', domain: '开发技术' },
  { host: 'caniuse.com', domain: '开发技术' },
  { host: 'web.dev', domain: '开发技术' },
  { host: 'bun.sh', domain: '开发技术' },
  { host: 'deno.com', domain: '开发技术' },
  { host: 'pnpm.io', domain: '开发技术' },
  { host: 'yarnpkg.com', domain: '开发技术' },
  { host: 'turborepo.com', domain: '开发技术' },
  { host: 'nx.dev', domain: '开发技术' },
  { host: 'storybook.js.org', domain: '开发技术' },
  { host: 'testing-library.com', domain: '开发技术' },
  { host: 'selenium.dev', domain: '开发技术' },
  { host: 'k6.io', domain: '开发技术' },
  { host: 'sonarcloud.io', domain: '开发技术' },
  { host: 'codecov.io', domain: '开发技术' },
  { host: 'gitpod.io', domain: '开发技术' },
  { host: 'grep.app', domain: '开发技术' },
  { host: 'hashnode.dev', domain: '开发技术' },
  { host: 'prisma.io', domain: '开发技术' },
  { host: 'drizzle.team', domain: '开发技术' },
  { host: 'trpc.io', domain: '开发技术' },
  { host: 'graphql.org', domain: '开发技术' },
  { host: 'semver.org', domain: '开发技术' },
  { host: 'codility.com', domain: '开发技术' },
  // 人工智能
  { host: 'cohere.com', domain: '人工智能' },
  { host: 'lmstudio.ai', domain: '人工智能' },
  { host: 'flowiseai.com', domain: '人工智能' },
  { host: 'keras.io', domain: '人工智能' },
  { host: 'tongyi.aliyun.com', domain: '人工智能' },
  { host: 'xfyun.cn', domain: '人工智能' },
  { host: 'zhipuai.cn', domain: '人工智能' },
  { host: 'deepseek.com', domain: '人工智能' },
  { host: 'qwenlm.github.io', domain: '人工智能' },
  { host: 'minimax.chat', domain: '人工智能' },
  { host: 'wandb.ai', domain: '人工智能' },
  { host: 'mlflow.org', domain: '人工智能' },
  { host: 'ray.io', domain: '人工智能' },
  { host: 'vllm.ai', domain: '人工智能' },
  { host: 'langfuse.com', domain: '人工智能' },
  { host: 'langsmith.dev', domain: '人工智能' },
  { host: 'jan.ai', domain: '人工智能' },
  { host: 'anything-llm.ai', domain: '人工智能' },
  { host: 'comfyui.org', domain: '人工智能' },
  { host: 'leonardo.ai', domain: '人工智能' },
  { host: 'ideogram.ai', domain: '人工智能' },
  { host: 'udio.com', domain: '人工智能' },
  { host: 'speechify.com', domain: '人工智能' },
  { host: 'assemblyai.com', domain: '人工智能' },
  { host: 'deepgram.com', domain: '人工智能' },
  { host: 'heygen.com', domain: '人工智能' },
  { host: 'synthesia.io', domain: '人工智能' },
  { host: 'kimi.com', domain: '人工智能' },
  // 设计创意
  { host: 'designspiration.net', domain: '设计创意' },
  { host: 'gt9.cn', domain: '设计创意' },
  { host: 'ibaotu.com', domain: '设计创意' },
  { host: '51yuansu.com', domain: '设计创意' },
  { host: 'icomoon.io', domain: '设计创意' },
  { host: 'hellofont.cn', domain: '设计创意' },
  { host: 'gaoding.com', domain: '设计创意' },
  { host: 'chuangkit.com', domain: '设计创意' },
  { host: 'fotor.com', domain: '设计创意' },
  { host: 'zeplin.io', domain: '设计创意' },
  { host: 'invisionapp.com', domain: '设计创意' },
  { host: 'autodesk.com', domain: '设计创意' },
  { host: 'color.adobe.com', domain: '设计创意' },
  { host: 'paletton.com', domain: '设计创意' },
  { host: 'vecteezy.com', domain: '设计创意' },
  { host: 'svgrepo.com', domain: '设计创意' },
  { host: 'heroicons.com', domain: '设计创意' },
  { host: 'tabler-icons.io', domain: '设计创意' },
  { host: 'remixicon.com', domain: '设计创意' },
  { host: 'webaim.org', domain: '设计创意' },
  { host: 'myfonts.com', domain: '设计创意' },
  { host: 'dafont.com', domain: '设计创意' },
  { host: 'fontlibrary.org', domain: '设计创意' },
  { host: 'designmodo.com', domain: '设计创意' },
  { host: 'creativebloq.com', domain: '设计创意' },
  { host: 'ui8.net', domain: '设计创意' },
  { host: 'refero.design', domain: '设计创意' },
  { host: 'land-book.com', domain: '设计创意' },
  { host: 'cssdesignawards.com', domain: '设计创意' },
  { host: 'fwa.com', domain: '设计创意' },
  { host: 'themeforest.net', domain: '设计创意' },
  { host: 'codecanyon.net', domain: '设计创意' },
  { host: 'graphicriver.net', domain: '设计创意' },
  // 云服务与运维
  { host: 'qcloud.com', domain: '云服务与运维' },
  { host: 'ovhcloud.com', domain: '云服务与运维' },
  { host: 'scaleway.com', domain: '云服务与运维' },
  { host: 'firebase.google.com', domain: '云服务与运维' },
  { host: 'planetscale.com', domain: '云服务与运维' },
  { host: 'neon.tech', domain: '云服务与运维' },
  { host: 'turso.tech', domain: '云服务与运维' },
  { host: 'upstash.com', domain: '云服务与运维' },
  { host: 'rancher.com', domain: '云服务与运维' },
  { host: 'portainer.io', domain: '云服务与运维' },
  { host: 'proxmox.com', domain: '云服务与运维' },
  { host: 'vmware.com', domain: '云服务与运维' },
  { host: 'caddy.com', domain: '云服务与运维' },
  { host: 'traefik.io', domain: '云服务与运维' },
  { host: 'haproxy.org', domain: '云服务与运维' },
  { host: 'zerossl.com', domain: '云服务与运维' },
  { host: 'porkbun.com', domain: '云服务与运维' },
  { host: 'alidns.com', domain: '云服务与运维' },
  { host: 'beian.miit.gov.cn', domain: '云服务与运维' },
  { host: 'statuspage.io', domain: '云服务与运维' },
  { host: 'betterstack.com', domain: '云服务与运维' },
  { host: 'sentry.io', domain: '云服务与运维' },
  { host: 'splunk.com', domain: '云服务与运维' },
  { host: 'pagerduty.com', domain: '云服务与运维' },
  { host: 'heroku.com', domain: '云服务与运维' },
  { host: 'platform.sh', domain: '云服务与运维' },
  { host: 'wpengine.com', domain: '云服务与运维' },
  { host: 'siteground.com', domain: '云服务与运维' },
  { host: 'cloudways.com', domain: '云服务与运维' },
  { host: 'kinsta.com', domain: '云服务与运维' },
  { host: 'openvpn.net', domain: '云服务与运维' },
  { host: 'wireguard.com', domain: '云服务与运维' },
  // 效率办公
  { host: 'anytype.io', domain: '效率办公' },
  { host: 'typora.io', domain: '效率办公' },
  { host: 'draw.io', domain: '效率办公' },
  { host: 'whimsical.com', domain: '效率办公' },
  { host: 'lucidchart.com', domain: '效率办公' },
  { host: 'edrawmax.cn', domain: '效率办公' },
  { host: 'ticktick.com', domain: '效率办公' },
  { host: 'dida365.com', domain: '效率办公' },
  { host: 'culturedcode.com', domain: '效率办公' },
  { host: 'outlook.office.com', domain: '效率办公' },
  { host: 'wps.cn', domain: '效率办公' },
  { host: 'wps.com', domain: '效率办公' },
  { host: 'kingsoft.com', domain: '效率办公' },
  { host: 'jianguoyun.com', domain: '效率办公' },
  { host: 'pan.baidu.com', domain: '效率办公' },
  { host: 'aliyundrive.com', domain: '效率办公' },
  { host: 'pan.quark.cn', domain: '效率办公' },
  { host: 'cloud.189.cn', domain: '效率办公' },
  { host: 'sheets.google.com', domain: '效率办公' },
  { host: 'slides.google.com', domain: '效率办公' },
  { host: 'qq.com', domain: '效率办公' },
  { host: 'foxmail.com', domain: '效率办公' },
  { host: 'proton.me', domain: '效率办公' },
  { host: 'protonmail.com', domain: '效率办公' },
  { host: 'zoho.com', domain: '效率办公' },
  { host: 'mailchimp.com', domain: '效率办公' },
  { host: 'zoom.us', domain: '效率办公' },
  { host: 'tencentmeeting.cn', domain: '效率办公' },
  { host: 'meeting.tencent.com', domain: '效率办公' },
  { host: 'larkoffice.com', domain: '效率办公' },
  { host: 'teams.microsoft.com', domain: '效率办公' },
  { host: 'webex.com', domain: '效率办公' },
  { host: 'jinshuju.net', domain: '效率办公' },
  { host: 'wj.qq.com', domain: '效率办公' },
  { host: 'coda.io', domain: '效率办公' },
  { host: 'basecamp.com', domain: '效率办公' },
  { host: 'n8n.io', domain: '效率办公' },
  // 学习成长
  { host: 'udacity.com', domain: '学习成长' },
  { host: 'maimemo.com', domain: '学习成长' },
  { host: 'eudic.net', domain: '学习成长' },
  { host: 'sciencedirect.com', domain: '学习成长' },
  { host: 'springer.com', domain: '学习成长' },
  { host: 'ieee.org', domain: '学习成长' },
  { host: 'acm.org', domain: '学习成长' },
  { host: 'nature.com', domain: '学习成长' },
  { host: 'science.org', domain: '学习成长' },
  { host: 'ncbi.nlm.nih.gov', domain: '学习成长' },
  { host: 'researchgate.net', domain: '学习成长' },
  { host: 'academia.edu', domain: '学习成长' },
  { host: 'cnki.net', domain: '学习成长' },
  { host: 'wanfangdata.com.cn', domain: '学习成长' },
  { host: 'cqvip.com', domain: '学习成长' },
  { host: 'ireader.com', domain: '学习成长' },
  { host: 'hypothes.is', domain: '学习成长' },
  { host: 'ankiweb.net', domain: '学习成长' },
  { host: 'quizlet.com', domain: '学习成长' },
  { host: 'memrise.com', domain: '学习成长' },
  { host: 'italki.com', domain: '学习成长' },
  { host: 'xdf.cn', domain: '学习成长' },
  { host: 'kaoyan.com', domain: '学习成长' },
  { host: 'fenbi.com', domain: '学习成长' },
  { host: 'offcn.com', domain: '学习成长' },
  { host: 'huatu.com', domain: '学习成长' },
  { host: 'skillshare.com', domain: '学习成长' },
  { host: 'pluralsight.com', domain: '学习成长' },
  { host: 'packtpub.com', domain: '学习成长' },
  { host: 'oreilly.com', domain: '学习成长' },
  { host: 'manning.com', domain: '学习成长' },
  { host: 'book.douban.com', domain: '学习成长' },
  { host: 'openlibrary.org', domain: '学习成长' },
  { host: 'gutenberg.org', domain: '学习成长' },
  // 阅读资讯
  { host: 'chinanews.com.cn', domain: '阅读资讯' },
  { host: 'infzm.com', domain: '阅读资讯' },
  { host: 'bjnews.com.cn', domain: '阅读资讯' },
  { host: 'tieba.baidu.com', domain: '阅读资讯' },
  { host: 'tianya.cn', domain: '阅读资讯' },
  { host: 'quora.com', domain: '阅读资讯' },
  { host: 'mastodon.social', domain: '阅读资讯' },
  { host: 'cnet.com', domain: '阅读资讯' },
  { host: 'zdnet.com', domain: '阅读资讯' },
  { host: 'forbes.com', domain: '阅读资讯' },
  { host: 'fortune.com', domain: '阅读资讯' },
  { host: 'aeon.co', domain: '阅读资讯' },
  { host: 'longreads.com', domain: '阅读资讯' },
  { host: 'npr.org', domain: '阅读资讯' },
  { host: 'theatlantic.com', domain: '阅读资讯' },
  { host: 'newyorker.com', domain: '阅读资讯' },
  { host: 'slate.com', domain: '阅读资讯' },
  { host: 'vox.com', domain: '阅读资讯' },
  { host: 'politico.com', domain: '阅读资讯' },
  { host: 'aljazeera.com', domain: '阅读资讯' },
  { host: 'stratechery.com', domain: '阅读资讯' },
  { host: 'paulgraham.com', domain: '阅读资讯' },
  { host: 'lesswrong.com', domain: '阅读资讯' },
  { host: 'theconversation.com', domain: '阅读资讯' },
  { host: 'foreignaffairs.com', domain: '阅读资讯' },
  // 影音娱乐
  { host: 'disneyplus.com', domain: '影音娱乐' },
  { host: 'hbomax.com', domain: '影音娱乐' },
  { host: 'primevideo.com', domain: '影音娱乐' },
  { host: 'hulu.com', domain: '影音娱乐' },
  { host: 'kuwo.com', domain: '影音娱乐' },
  { host: 'soundcloud.com', domain: '影音娱乐' },
  { host: 'bandcamp.com', domain: '影音娱乐' },
  { host: 'tidal.com', domain: '影音娱乐' },
  { host: 'audible.com', domain: '影音娱乐' },
  { host: 'store.steampowered.com', domain: '影音娱乐' },
  { host: 'ign.com', domain: '影音娱乐' },
  { host: 'gamespot.com', domain: '影音娱乐' },
  { host: 'metacritic.com', domain: '影音娱乐' },
  { host: 'taptap.cn', domain: '影音娱乐' },
  { host: '3839.com', domain: '影音娱乐' },
  { host: 'gamersky.com', domain: '影音娱乐' },
  { host: '3dmgame.com', domain: '影音娱乐' },
  { host: 'hupu.com', domain: '影音娱乐' },
  { host: 'dongqiudi.com', domain: '影音娱乐' },
  { host: 'nba.com', domain: '影音娱乐' },
  { host: 'espn.com', domain: '影音娱乐' },
  { host: 'fifa.com', domain: '影音娱乐' },
  { host: 'olympics.com', domain: '影音娱乐' },
  { host: 'maoyan.com', domain: '影音娱乐' },
  { host: 'movie.douban.com', domain: '影音娱乐' },
  { host: 'myanimelist.net', domain: '影音娱乐' },
  { host: 'bangumi.tv', domain: '影音娱乐' },
  { host: 'anilist.co', domain: '影音娱乐' },
  { host: 'crunchyroll.com', domain: '影音娱乐' },
  { host: 'manhuagui.com', domain: '影音娱乐' },
  { host: 'dailymotion.com', domain: '影音娱乐' },
  { host: 'webtoons.com', domain: '影音娱乐' },
  // 生活消费
  { host: 'dewu.com', domain: '生活消费' },
  { host: 'goofish.com', domain: '生活消费' },
  { host: 'freshippo.com', domain: '生活消费' },
  { host: 'dingdongmall.com', domain: '生活消费' },
  { host: 'watsons.com.cn', domain: '生活消费' },
  { host: 'miniso.com', domain: '生活消费' },
  { host: 'mi.com', domain: '生活消费' },
  { host: 'apple.com', domain: '生活消费' },
  { host: 'vmall.com', domain: '生活消费' },
  { host: 'oppo.com', domain: '生活消费' },
  { host: 'vivo.com', domain: '生活消费' },
  { host: 'samsung.com', domain: '生活消费' },
  { host: 'dell.com', domain: '生活消费' },
  { host: 'lenovo.com', domain: '生活消费' },
  { host: 'you.163.com', domain: '生活消费' },
  { host: 'manmanbuy.com', domain: '生活消费' },
  { host: 'meishichina.com', domain: '生活消费' },
  { host: 'keep.com', domain: '生活消费' },
  { host: 'chunyuyisheng.com', domain: '生活消费' },
  { host: '114yygh.com', domain: '生活消费' },
  { host: 'guahao.com', domain: '生活消费' },
  { host: 'tubatu.com', domain: '生活消费' },
  { host: 'jia.com', domain: '生活消费' },
  { host: 'haohaozhu.com', domain: '生活消费' },
  { host: 'boqii.com', domain: '生活消费' },
  { host: 'zol.com.cn', domain: '生活消费' },
  { host: 'pconline.com.cn', domain: '生活消费' },
  { host: 'zhuanzhuan.com', domain: '生活消费' },
  { host: 'aihuishou.com', domain: '生活消费' },
  // 出行地图
  { host: 'map.qq.com', domain: '出行地图' },
  { host: 'here.com', domain: '出行地图' },
  { host: 'fly.taobao.com', domain: '出行地图' },
  { host: 'qyer.com', domain: '出行地图' },
  { host: 'flights.google.com', domain: '出行地图' },
  { host: 'didi.com', domain: '出行地图' },
  { host: 'caocaokeji.cn', domain: '出行地图' },
  { host: 't3go.com', domain: '出行地图' },
  { host: 'hellobike.com', domain: '出行地图' },
  { host: 'grab.com', domain: '出行地图' },
  { host: 'airchina.com.cn', domain: '出行地图' },
  { host: 'ceair.com', domain: '出行地图' },
  { host: 'csair.com', domain: '出行地图' },
  { host: 'hnair.com', domain: '出行地图' },
  { host: 'springairlines.com', domain: '出行地图' },
  { host: 'juneyaoair.com', domain: '出行地图' },
  { host: 'cathaypacific.com', domain: '出行地图' },
  { host: 'singaporeair.com', domain: '出行地图' },
  { host: 'jal.co.jp', domain: '出行地图' },
  { host: 'ana.co.jp', domain: '出行地图' },
  { host: 'emirates.com', domain: '出行地图' },
  { host: 'lufthansa.com', domain: '出行地图' },
  { host: 'britishairways.com', domain: '出行地图' },
  { host: 'airfrance.com', domain: '出行地图' },
  { host: 'klm.com', domain: '出行地图' },
  { host: 'delta.com', domain: '出行地图' },
  { host: 'united.com', domain: '出行地图' },
  { host: 'ryanair.com', domain: '出行地图' },
  { host: 'amtrak.com', domain: '出行地图' },
  { host: 'flixbus.com', domain: '出行地图' },
  { host: 'getyourguide.com', domain: '出行地图' },
  { host: 'viator.com', domain: '出行地图' },
  { host: 'klook.com', domain: '出行地图' },
  // 金融理财
  { host: 'pay.weixin.qq.com', domain: '金融理财' },
  { host: 'unionpay.com', domain: '金融理财' },
  { host: 'finance.qq.com', domain: '金融理财' },
  { host: 'hexun.com', domain: '金融理财' },
  { host: 'jrj.com.cn', domain: '金融理财' },
  { host: 'wind.com.cn', domain: '金融理财' },
  { host: 'finance.yahoo.com', domain: '金融理财' },
  { host: 'marketwatch.com', domain: '金融理财' },
  { host: 'cnbc.com', domain: '金融理财' },
  { host: 'sec.gov', domain: '金融理财' },
  { host: 'cninfo.com.cn', domain: '金融理财' },
  { host: 'sse.com.cn', domain: '金融理财' },
  { host: 'szse.cn', domain: '金融理财' },
  { host: 'hkex.com.hk', domain: '金融理财' },
  { host: 'pbc.gov.cn', domain: '金融理财' },
  { host: 'stats.gov.cn', domain: '金融理财' },
  { host: 'sge.com.cn', domain: '金融理财' },
  { host: 'gate.io', domain: '金融理财' },
  { host: 'antgroup.com', domain: '金融理财' },
  { host: 'bank.pingan.com', domain: '金融理财' },
  { host: 'citicbank.com', domain: '金融理财' },
  { host: 'hsbc.com', domain: '金融理财' },
  { host: 'citibank.com', domain: '金融理财' },
  { host: 'visa.com', domain: '金融理财' },
  { host: 'mastercard.com', domain: '金融理财' },
  { host: 'e-chinalife.com', domain: '金融理财' },
  { host: 'cpic.com.cn', domain: '金融理财' },
  { host: 'zhongan.com', domain: '金融理财' },
  // 工作职业
  { host: 'monster.com', domain: '工作职业' },
  { host: 'seek.com.au', domain: '工作职业' },
  { host: 'remoteok.io', domain: '工作职业' },
  { host: 'flexjobs.com', domain: '工作职业' },
  { host: 'jobui.com', domain: '工作职业' },
  { host: 'angel.co', domain: '工作职业' },
  { host: 'crunchbase.com', domain: '工作职业' },
  { host: 'tianyancha.com', domain: '工作职业' },
  { host: 'qcc.com', domain: '工作职业' },
  { host: 'aiqicha.baidu.com', domain: '工作职业' },
  { host: 'gsxt.gov.cn', domain: '工作职业' },
  { host: 'scs.gov.cn', domain: '工作职业' },
  { host: 'hbr.org', domain: '工作职业' },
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

/** Public suffixes that need three labels to form a registrable domain. */
const MULTI_PART_TLDS = new Set([
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn', 'ac.cn',
  'com.hk', 'org.hk', 'gov.hk', 'edu.hk',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'me.uk',
  'co.jp', 'or.jp', 'ne.jp', 'ac.jp', 'go.jp',
  'com.au', 'net.au', 'org.au', 'edu.au', 'gov.au',
  'co.kr', 'or.kr', 'com.tw', 'org.tw', 'edu.tw', 'gov.tw',
  'com.sg', 'org.sg', 'edu.sg', 'gov.sg',
  'com.br', 'com.mx', 'co.in', 'org.in', 'ac.in', 'co.nz', 'com.tr',
]);

/** Registrable domain (eTLD+1) used to inherit a domain across sibling hosts. */
export function registrableDomain(host: string | null): string | null {
  if (!host) return null;
  const parts = host.toLowerCase().replace(/^www\./, '').split('.').filter(Boolean);
  if (parts.length < 2) return null;
  const last2 = parts.slice(-2).join('.');
  const take = parts.length >= 3 && MULTI_PART_TLDS.has(last2) ? 3 : 2;
  return parts.slice(-take).join('.');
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

/**
 * Host-label heuristics for long-tail sites that are not in the curated site
 * table. Matches whole labels (`news.sina.com.cn` → label `news`) so a token
 * never fires inside an unrelated word: short tokens (≤4 chars, e.g. `ai`,
 * `pay`) must equal a label; longer tokens may be contained in a label
 * (`myrecipes` contains `recipe`).
 */
export const HOST_TOKEN_RULES: ReadonlyArray<{ domain: string; tokens: readonly string[] }> = [
  {
    domain: '开发技术',
    tokens: ['dev', 'code', 'coder', 'git', 'npm', 'api', 'sdk', 'stack', 'program', 'hacker', 'geek', 'debug', 'compile',
      'js', 'ts', 'py', 'java', 'rust', 'sql', 'db', 'database', 'spring', 'linux', 'shell', 'opensource', 'oss', 'source', 'engineer', 'framework'],
  },
  { domain: '人工智能', tokens: ['ai', 'gpt', 'llm', 'ml', 'chatbot', 'openai', 'claude', 'agent', 'model', 'neural', 'prompt', 'diffusion', 'vision', 'deep'] },
  {
    domain: '设计创意',
    tokens: ['design', 'figma', 'art', 'draw', 'paint', 'photo', 'image', 'icon', 'font', 'color', 'canvas', 'sketch', 'pixel',
      'ui', 'ux', 'brand', 'poster', 'vector', 'stock', 'gallery'],
  },
  {
    domain: '云服务与运维',
    tokens: ['cloud', 'server', 'host', 'vps', 'vpn', 'proxy', 'dns', 'cdn', 'deploy', 'infra', 'ops', 'monitor', 'status',
      'ssl', 'tls', 'backup', 'network', 'security', 'sec', 'domain'],
  },
  {
    domain: '效率办公',
    tokens: ['docs', 'doc', 'office', 'mail', 'note', 'notes', 'todo', 'task', 'calendar', 'drive', 'disk', 'pan', 'keep',
      'sheet', 'slides', 'form', 'wiki', 'work', 'lark', 'team', 'collab', 'desk', 'ppt', 'excel', 'space'],
  },
  {
    domain: '学习成长',
    tokens: ['learn', 'study', 'edu', 'course', 'school', 'college', 'university', 'exam', 'quiz', 'dict', 'translate',
      'book', 'books', 'tutorial', 'academy', 'scholar', 'paper', 'library', 'xue', 'xuexi', 'kaoyan'],
  },
  {
    domain: '阅读资讯',
    tokens: ['news', 'blog', 'read', 'reader', 'rss', 'feed', 'media', 'press', 'magazine', 'daily', 'zhihu', 'sspai',
      'weibo', 'toutiao', 'post', 'journal', 'story', 'times', 'weekly', 'review', 'opinion', 'forum', 'community', 'bbs', 'tieba'],
  },
  {
    domain: '影音娱乐',
    tokens: ['video', 'movie', 'film', 'tv', 'music', 'audio', 'song', 'game', 'games', 'play', 'stream', 'live',
      'cinema', 'show', 'anime', 'comic', 'fm', 'sport', 'sports', 'radio', 'mp3', 'mp4'],
  },
  {
    domain: '生活消费',
    tokens: ['shop', 'store', 'mall', 'buy', 'deal', 'food', 'recipe', 'health', 'fit', 'fashion', 'beauty', 'baby',
      'home', 'house', 'car', 'cook', 'market', 'price', 'coupon', 'life', 'eat', 'meal', 'pet', 'care', 'med',
      'clinic', 'hospital', 'doctor', 'pharmacy', 'gou', 'gouwu'],
  },
  {
    domain: '出行地图',
    tokens: ['map', 'maps', 'travel', 'tour', 'flight', 'hotel', 'train', 'rail', 'metro', 'bus', 'taxi', 'ride',
      'didi', 'trip', 'airline', 'airport', 'route', 'lv', 'lvxing'],
  },
  {
    domain: '金融理财',
    tokens: ['bank', 'pay', 'fin', 'finance', 'money', 'invest', 'stock', 'fund', 'trade', 'trading', 'crypto',
      'coin', 'wallet', 'insure', 'insurance', 'loan', 'cash', 'credit', 'tax', 'quote', 'caijing', 'licai'],
  },
  {
    domain: '工作职业',
    tokens: ['job', 'jobs', 'career', 'hire', 'recruit', 'talent', 'resume', 'hr', 'freelance', 'intern',
      'zhaopin', 'qiuzhi', 'salary', 'interview', 'company', 'corp', 'enterprise', 'startup', 'biz'],
  },
] as const;

/** Educational TLDs are a strong country-neutral signal. */
const EDU_TLD_PATTERN = /(^|\.)(edu|edu\.[a-z]{2}|ac\.[a-z]{2}|sch\.[a-z]{2})$/i;

/**
 * Specificity-ranked host-token match: an exact label match beats a substring
 * match, and a longer token beats a shorter one, independent of rule order.
 * This stops a generic token in an early rule from shadowing a specific one.
 */
export function matchHostTokenRule(host: string | null): { domain: string; token: string } | null {
  if (!host) return null;
  const lowerHost = host.toLowerCase();
  const eduHost = EDU_TLD_PATTERN.test(lowerHost);
  // Drop the final TLD label: suffixes (.dev, .ai, .shop, .edu.cn, …) are
  // handled by matchTldRule, so they must not pre-empt it via host tokens.
  const labels = lowerHost
    .split('.')
    .filter((l) => l.length > 0 && l !== 'www')
    .slice(0, -1)
    // .edu.cn / .ac.uk style suffixes are handled by matchTldRule; do not
    // let their literal labels fire the generic host-token heuristic.
    .filter((l) => !(eduHost && (l === 'edu' || l === 'ac' || l === 'sch')));
  let best: { domain: string; token: string; score: number; ruleIndex: number } | null = null;
  for (let ruleIndex = 0; ruleIndex < HOST_TOKEN_RULES.length; ruleIndex += 1) {
    const rule = HOST_TOKEN_RULES[ruleIndex];
    for (const token of rule.tokens) {
      for (const label of labels) {
        const exact = label === token;
        const hit = token.length <= 4 ? exact : (exact || label.includes(token));
        if (!hit) continue;
        const score = (exact ? 100 : 0) + token.length * 2 + (label === token ? 1 : 0);
        if (
          !best ||
          score > best.score ||
          (score === best.score && ruleIndex < best.ruleIndex)
        ) {
          best = { domain: rule.domain, token, score, ruleIndex };
        }
      }
    }
  }
  return best ? { domain: best.domain, token: best.token } : null;
}

/** TLD-level fallback ordered from most specific to most generic. */
const TLD_DOMAIN_RULES: ReadonlyArray<{ pattern: RegExp; domain: string; tld: string }> = [
  { pattern: /(^|\.)(edu|edu\.[a-z]{2}|ac\.[a-z]{2}|sch\.[a-z]{2})$/i, domain: '学习成长', tld: 'edu' },
  { pattern: /(^|\.)(gov|gov\.[a-z]{2}|mil|mil\.[a-z]{2})$/i, domain: '阅读资讯', tld: 'gov' },
  { pattern: /(^|\.)(ai)$/i, domain: '人工智能', tld: 'ai' },
  { pattern: /(^|\.)(dev|tech|software|codes|code|engineer|systems|tools)$/i, domain: '开发技术', tld: 'dev' },
  { pattern: /(^|\.)(cloud)$/i, domain: '云服务与运维', tld: 'cloud' },
  { pattern: /(^|\.)(design|studio|graphics|art)$/i, domain: '设计创意', tld: 'design' },
  { pattern: /(^|\.)(shop|store|market|mall|deals)$/i, domain: '生活消费', tld: 'shop' },
  { pattern: /(^|\.)(health|fitness|clinic|care|medical)$/i, domain: '生活消费', tld: 'health' },
  { pattern: /(^|\.)(travel|tours|vacations|flights|hotels)$/i, domain: '出行地图', tld: 'travel' },
  { pattern: /(^|\.)(finance|bank|invest|investments|money|insurance)$/i, domain: '金融理财', tld: 'finance' },
  { pattern: /(^|\.)(blog|news|media|press|magazine|wiki|journal)$/i, domain: '阅读资讯', tld: 'blog' },
  { pattern: /(^|\.)(game|games|play|tv|music|fm)$/i, domain: '影音娱乐', tld: 'game' },
  { pattern: /(^|\.)(work|jobs|career|careers|recruitment)$/i, domain: '工作职业', tld: 'work' },
  { pattern: /(^|\.)(app|io|info|site|online|website|page|xyz)$/i, domain: '开发技术', tld: 'app' },
];

export function matchTldRule(host: string | null): { domain: string; tld: string } | null {
  if (!host) return null;
  for (const rule of TLD_DOMAIN_RULES) {
    if (rule.pattern.test(host)) return { domain: rule.domain, tld: rule.tld };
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

  // Host-label heuristic: long-tail sites whose domain itself names a field
  // (news.*, map.*, pay.*, learn.*, …) — deterministic per host.
  const hostToken = matchHostTokenRule(host);
  if (hostToken) {
    const domain = canonicalDomain(hostToken.domain) ?? hostToken.domain;
    return {
      domain,
      confidence: 0.78,
      reason: `域名线索「${hostToken.token}」→ ${domain}`,
      source: 'host',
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

  // Education TLD fallback (`.edu`, `.edu.cn`, `.ac.uk`, …).
  const tldRule = matchTldRule(host);
  if (tldRule) {
    return {
      domain: tldRule.domain,
      confidence: 0.7,
      reason: `教育域名后缀 .${tldRule.tld} → ${tldRule.domain}`,
      source: 'tld',
      topicTags,
      site,
    };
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
  // Catch-all buckets written back by earlier versions (or created by the
  // browser) must never be accepted as a protected manual category: that would
  // freeze a bookmark in 其他 forever and block auto-organisation.
  '其他',
  '其它',
  'other',
  'others',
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
  const rawLeaf = stripped.length >= 2 ? cleanFolderName(stripped[1]) : null;
  const leaf =
    rawLeaf && rawLeaf !== top && rawLeaf !== ADULT_DOMAIN && !isJunkFolderName(rawLeaf)
      ? rawLeaf
      : null;
  const result = leaf ? [top, leaf] : [top];
  return result.slice(0, MAX_CATEGORY_DEPTH);
}
