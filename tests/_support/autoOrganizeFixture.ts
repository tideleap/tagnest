/**
 * Realistic messy-bookmark corpus for Auto-Organize v3 end-to-end evaluation.
 *
 * Deliberately includes the failure modes observed in real browser exports:
 *  - Chinese + English mixed titles, empty descriptions, tracking query noise;
 *  - www / m / mobile / amp host variants and index.html path variants;
 *  - near-duplicate pages (same host + same title, different path);
 *  - noisy import folder paths ("Bookmarks bar > 临时 > 未命名");
 *  - long-tail hosts with no site rule (must be rescued by keyword rules);
 *  - genuinely ambiguous hosts (legitimate 其他 bucket);
 *  - adult quarantine cases;
 *  - multi-topic titles that should produce cross-cutting topic tags.
 */

export interface FixtureBookmark {
  url: string;
  title: string;
  description?: string | null;
  folderPath?: string[];
  expectedDomain: string;
  /** True when this row is a duplicate of an earlier row (exact or near). */
  duplicate?: boolean;
}

type Row = [url: string, title: string, expectedDomain: string, description?: string];

const CORE: readonly Row[] = [
  // 开发技术 (16)
  ['https://react.dev/learn', 'React 官方教程：组件与 Hooks 入门', '开发技术', 'Learn React with hooks and state'],
  ['https://react.dev/reference/react', 'React API Reference', '开发技术'],
  ['https://github.com/facebook/react', 'facebook/react: The library for web and native user interfaces', '开发技术'],
  ['https://github.com/vitejs/vite', 'vitejs/vite: Next generation frontend tooling', '开发技术'],
  ['https://typescriptlang.org/docs/handbook/intro.html', 'TypeScript Handbook 中文版', '开发技术'],
  ['https://developer.mozilla.org/zh-CN/docs/Web/JavaScript', 'MDN JavaScript 文档', '开发技术'],
  ['https://stackoverflow.com/questions/tagged/typescript', 'Top TypeScript Questions', '开发技术'],
  ['https://juejin.cn/post/7300001', '深入理解 React 渲染机制与源码', '开发技术'],
  ['https://segmentfault.com/a/1190001', 'Node.js 事件循环与异步编程详解', '开发技术'],
  ['https://nodejs.org/en/learn', 'Node.js 入门教程', '开发技术'],
  ['https://kubernetes.io/docs/concepts/', 'Kubernetes Concepts 官方文档', '开发技术'],
  ['https://docker.com/get-started', 'Docker Get Started 教程', '开发技术'],
  ['https://npmjs.com/package/vitest', 'vitest - npm 单元测试框架', '开发技术'],
  ['https://v2ex.com/t/987654', '分享一个自研的开源 API 调试工具', '开发技术'],
  ['https://codepen.io/pen', 'CSS Grid 布局练习前端代码', '开发技术'],
  ['https://rust-lang.org/learn', 'Rust 编程语言入门', '开发技术'],

  // 人工智能 (12)
  ['https://huggingface.co/models', 'Hugging Face 开源大模型仓库', '人工智能'],
  ['https://openai.com/api/', 'OpenAI API 文档与 Prompt 指南', '人工智能'],
  ['https://anthropic.com/claude', 'Claude 大模型与智能体实践', '人工智能'],
  ['https://arxiv.org/abs/2401.00001', 'Transformer 架构论文导读', '人工智能'],
  ['https://paperswithcode.com/sota', 'State of the Art in Machine Learning', '人工智能'],
  ['https://kaggle.com/learn', 'Kaggle 机器学习实战课程', '人工智能'],
  ['https://ollama.com/library', 'Ollama 本地大模型运行指南', '人工智能'],
  ['https://cursor.com/docs', 'Cursor AI 编程与代码生成技巧', '人工智能'],
  ['https://replicate.com/explore', 'Stable Diffusion 模型部署与微调', '人工智能'],
  ['https://deepl.com/translator', 'DeepLab 神经网络翻译工具', '人工智能', 'Neural machine translation'],
  ['https://blog.example-ai.dev/rag-guide', '手把手搭建 RAG 向量数据库与 Embedding 检索', '人工智能'],
  ['https://ai-notes.example.org/llm-agents', 'LLM 智能体 Agent 设计 patterns', '人工智能'],

  // 设计创意 (10)
  ['https://figma.com/community', 'Figma 设计系统组件库与 Design Tokens', '设计创意'],
  ['https://dribbble.com/shots', 'Dribbble 交互设计灵感', '设计创意'],
  ['https://behance.net/gallery', 'Behance 品牌与平面设计作品', '设计创意'],
  ['https://awwwards.com/websites', 'Awwwards 网页视觉设计精选', '设计创意'],
  ['https://mobbin.com/browse', 'Mobbin 移动端 UI/UX 原型参考', '设计创意'],
  ['https://unsplash.com/photos', 'Unsplash 高清配色与摄影素材', '设计创意'],
  ['https://iconfont.cn/collections', '阿里图标库 Iconfont 素材', '设计创意'],
  ['https://zcool.com.cn/discover', '站酷插画与海报设计灵感', '设计创意'],
  ['https://design-craft.example.cn/tokens', '设计系统配色字体规范手册', '设计创意'],
  ['https://type.example.org/fonts', '中文字体排版与视觉设计指南', '设计创意'],

  // 云服务与运维 (10)
  ['https://cloudflare.com/docs/pages', 'Cloudflare Pages 部署与 CDN 配置', '云服务与运维'],
  ['https://aws.amazon.com/ec2/', 'AWS EC2 服务器上手', '云服务与运维'],
  ['https://aliyun.com/product/ecs', '阿里云 ECS 与域名解析 DNS 教程', '云服务与运维'],
  ['https://tencentcloud.com/product/cvm', '腾讯云服务器与 SSL 证书配置', '云服务与运维'],
  ['https://supabase.com/docs', 'Supabase 云数据库与备份', '云服务与运维'],
  ['https://fly.io/docs/', 'Fly.io 容器云原生部署', '云服务与运维'],
  ['https://pages.dev/docs', 'Pages.dev 静态站点部署教程', '云服务与运维'],
  ['https://ops.example.com/k8s-monitor', 'Kubernetes 集群监控与告警实践', '云服务与运维'],
  ['https://infra.example.net/vps-setup', 'VPS 初始化、TLS 与 Nginx 加固', '云服务与运维'],
  ['https://devops.example.cn/ci-cd', 'CI/CD 流水线与 Docker 容器发布', '云服务与运维'],

  // 效率办公 (10)
  ['https://notion.so/templates', 'Notion 知识管理与办公模板', '效率办公'],
  ['https://feishu.cn/docs', '飞书文档协作与工作流', '效率办公'],
  ['https://yuque.com/help', '语雀笔记与知识库搭建', '效率办公'],
  ['https://obsidian.md/plugins', 'Obsidian 双链笔记与插件推荐', '效率办公'],
  ['https://linear.app/docs', 'Linear 待办与项目管理', '效率办公'],
  ['https://todoist.com/features', 'Todoist 日历与待办清单', '效率办公'],
  ['https://docs.qq.com/sheet', '腾讯文档在线表格模板', '效率办公'],
  ['https://dropbox.com/plans', 'Dropbox 网盘同步方案', '效率办公'],
  ['https://productivity.example.org/second-brain', 'Second Brain 第二大脑知识管理工作流', '效率办公'],
  ['https://tools.example.cn/email-templates', '高效邮件与协作办公效率工具', '效率办公'],

  // 学习成长 (8)
  ['https://coursera.org/learn/python', 'Coursera Python 数据分析课程', '学习成长'],
  ['https://edx.org/course', 'edX 公开课与 mooc 学习平台', '学习成长'],
  ['https://khanacademy.org/math', 'Khan Academy 数学 learn 教程', '学习成长'],
  ['https://duolingo.com/', 'Duolingo 英语口语练习', '学习成长'],
  ['https://icourse163.org/course', '中国大学 MOOC 考研课程合集', '学习成长'],
  ['https://wikipedia.org/wiki/Machine_learning', 'Wikipedia 机器学习词条', '学习成长'],
  ['https://study.example.org/ielts', '雅思写作备考书单与考试技巧', '学习成长'],
  ['https://reading.example.cn/booklist', '2026 年度个人成长书单', '学习成长'],

  // 阅读资讯 (10)
  ['https://zhihu.com/question/123', '如何评价新一代前端框架？知乎专栏', '阅读资讯'],
  ['https://mp.weixin.qq.com/s/abc123', '公众号深度报道：AI 时代的产品思考', '阅读资讯'],
  ['https://sspai.com/post/789', '少数派：效率工具周报', '阅读资讯'],
  ['https://36kr.com/p/456', '36氪早报：创投与行业新闻', '阅读资讯'],
  ['https://huxiu.com/article/321', '虎嗅深度报道与观点访谈', '阅读资讯'],
  ['https://medium.com/@author/post', 'Engineering blog: scaling a web app', '阅读资讯'],
  ['https://substack.com/home', 'Tech newsletter 订阅与专栏', '阅读资讯'],
  ['https://news.ycombinator.com/item?id=1', 'Hacker News 讨论：开源项目趋势', '阅读资讯'],
  ['https://theverge.com/tech', 'The Verge 科技新闻与评测', '阅读资讯'],
  ['https://weread.qq.com/web/bookDetail/1', '微信读书：随笔与书评', '阅读资讯'],

  // 影音娱乐 (10)
  ['https://youtube.com/watch?v=react-intro', 'React Tutorial for Beginners - YouTube 视频', '影音娱乐'],
  ['https://youtu.be/abc123', 'Design System Crash Course 视频教程', '影音娱乐'],
  ['https://bilibili.com/video/BV1xx', '【B站】前端进阶实战教程合集', '影音娱乐'],
  ['https://music.163.com/playlist?id=1', '网易云音乐：专注 coding 歌单', '影音娱乐'],
  ['https://spotify.com/playlist/1', 'Spotify Focus Playlist', '影音娱乐'],
  ['https://netflix.com/title/1', 'Netflix 剧集片单', '影音娱乐'],
  ['https://iqiyi.com/v_1.html', '爱奇艺综艺与电影', '影音娱乐'],
  ['https://steampowered.com/app/1', 'Steam 游戏愿望单与攻略', '影音娱乐'],
  ['https://twitch.tv/directory', 'Twitch 游戏直播', '影音娱乐'],
  ['https://vimeo.com/123', 'Vimeo 设计动画短片', '影音娱乐'],

  // 生活消费 (10)
  ['https://item.taobao.com/item.htm?id=1', '淘宝好物：机械键盘与桌搭', '生活消费'],
  ['https://jd.com/product/1', '京东自营 家居收纳与优惠券', '生活消费'],
  ['https://xiaohongshu.com/explore/1', '小红书种草：健身与护肤穿搭', '生活消费'],
  ['https://meituan.com/deal/1', '美团团购美食套餐', '生活消费'],
  ['https://dianping.com/shop/1', '大众点评餐厅推荐', '生活消费'],
  ['https://amazon.com/dp/B001', 'Amazon 厨房用品与家居好物', '生活消费'],
  ['https://ikea.com/us/en/p/', 'IKEA 装修与家居灵感', '生活消费'],
  ['https://dxy.cn/article/1', '丁香医生：健康饮食与菜谱科普', '生活消费'],
  ['https://cooking.example.cn/recipes', '家常菜谱与烘焙教程', '生活消费'],
  ['https://shop.example.org/mother', '母婴用品选购清单', '生活消费'],

  // 出行地图 (8)
  ['https://maps.google.com/maps?q=tokyo', 'Google Maps 东京旅行地图', '出行地图'],
  ['https://map.baidu.com/search/1', '百度地图导航与地点收藏', '出行地图'],
  ['https://12306.cn/', '铁路 12306 火车票购票', '出行地图'],
  ['https://ctrip.com/flights', '携程机票与酒店预订', '出行地图'],
  ['https://qunar.com/hotel', '去哪儿旅行民宿与行程', '出行地图'],
  ['https://airbnb.com/rooms/1', 'Airbnb 民宿预订清单', '出行地图'],
  ['https://mafengwo.cn/i/1.html', '马蜂窝旅行攻略与自驾路线', '出行地图'],
  ['https://travel.example.org/visa', '日本签证办理与旅行攻略', '出行地图'],

  // 金融理财 (8)
  ['https://eastmoney.com/fund/1', '东方财富基金净值与定投', '金融理财'],
  ['https://xueqiu.com/S/SH600000', '雪球股票讨论与财报估值', '金融理财'],
  ['https://coinmarketcap.com/currencies/bitcoin/', 'CoinMarketCap 比特币与加密行情', '金融理财'],
  ['https://stripe.com/docs/payments', 'Stripe 支付接入与发票', '金融理财'],
  ['https://alipay.com/', '支付宝账单与信用卡还款', '金融理财'],
  ['https://finance.example.cn/etf', 'ETF 指数基金理财定投策略', '金融理财'],
  ['https://tax.example.org/individual', '个税汇算清缴与报销发票指南', '金融理财'],
  ['https://invest.example.net/valuation', '价值投资与证券财报分析', '金融理财'],

  // 工作职业 (8)
  ['https://bosszhipin.com/job/1', 'BOSS直聘：前端工程师招聘', '工作职业'],
  ['https://lagou.com/wn/jobs/1', '拉勾网岗位与薪资', '工作职业'],
  ['https://linkedin.com/in/example', 'LinkedIn 职业档案与职场人脉', '工作职业'],
  ['https://nowcoder.com/practice', '牛客网面试题库与算法', '工作职业'],
  ['https://career.example.cn/resume', '简历模板与求职面试复盘', '工作职业'],
  ['https://jobs.example.org/remote', '远程工作与自由职业机会', '工作职业'],
  ['https://hr.example.net/interview', '面试沟通与晋升谈薪技巧', '工作职业'],
  ['https://offer.example.com/negotiation', 'Offer 对比与跳槽决策', '工作职业'],

  // 其他（真正的长尾无线索，≤10% 上限）
  ['https://random-forum.example.net/thread/001', '随便逛逛', '其他'],
  ['https://esoteric.example.org/notes/002', 'Notes', '其他'],
  ['https://misc.example.com/xyz/003', '未命名页面', '其他'],
  ['https://archive.example.net/item/004', 'index', '其他'],
  ['https://odd.example.org/page/005', 'Something', '其他'],
  ['https://unclear.example.com/a/006', 'Miscellaneous', '其他'],
];

const ADULT: readonly Row[] = [
  ['https://www.pornhub.com/watch/1', '成人内容示例一', '成人内容'],
  ['https://xvideos.com/video/2', '成人内容示例二', '成人内容'],
  ['https://forum.example.net/t/3', '成人视频资源讨论', '成人内容'],
];

/**
 * Near-duplicates of items above (distinct `urlKey` so they survive the
 * (user_id, url_key) unique index, but the same host + substantial title so
 * `organizeBookmarks` merges them; exact urlKey duplicates are intercepted
 * earlier by `import/commit` / `planImportRow`).
 */
const DUPLICATES: readonly Row[] = [
  // Tracking params + www host + distinct page query, same title
  ['https://www.react.dev/learn?utm_source=chrome&share_id=xyz&page=2', 'React 官方教程：组件与 Hooks 入门', '开发技术'],
  // Mobile host + index.html suffix + distinct query
  ['https://m.react.dev/learn/index.html?chapter=1', 'React 官方教程：组件与 Hooks 入门', '开发技术'],
  // AMP path + from_wx + distinct tab
  ['https://github.com/facebook/react/amp?from_wx=1&tab=readme', 'facebook/react: The library for web and native user interfaces', '开发技术'],
  // Parameter order + ref + distinct page
  ['https://stackoverflow.com/questions/tagged/typescript?ref=email&page=2', 'Top TypeScript Questions', '开发技术'],
  // Near duplicate: same host, same normalized title, different path
  ['https://huggingface.co/models-v2', 'Hugging Face 开源大模型仓库', '人工智能'],
  // Tracking noise on Notion + distinct version
  ['https://notion.so/templates?utm_medium=share&isappinstalled=0&v=2', 'Notion 知识管理与办公模板', '效率办公'],
  // http scheme variant + distinct lang param
  ['http://maps.google.com/maps?q=tokyo&hl=zh', 'Google Maps 东京旅行地图', '出行地图'],
  // Near duplicate on bilibili
  ['https://bilibili.com/video/BV2yy', '【B站】前端进阶实战教程合集', '影音娱乐'],
  // Trailing slash + utm + distinct date
  ['https://eastmoney.com/fund/1/?utm_campaign=push&date=2026', '东方财富基金净值与定投', '金融理财'],
  // Near duplicate on zhihu
  ['https://zhihu.com/question/456', '如何评价新一代前端框架？知乎专栏', '阅读资讯'],
  // Mobile variant of qunar + distinct city
  ['https://mobile.qunar.com/hotel/index.html?city=beijing', '去哪儿旅行民宿与行程', '出行地图'],
  // Near duplicate on YouTube
  ['https://youtube.com/watch?v=other', 'React Tutorial for Beginners - YouTube 视频', '影音娱乐'],
  // Tracking noise on Juejin + distinct page
  ['https://juejin.cn/post/7300001?spm=1001&share_token=abc&p=2', '深入理解 React 渲染机制与源码', '开发技术'],
  // Near duplicate on Figma
  ['https://figma.com/community-v2', 'Figma 设计系统组件库与 Design Tokens', '设计创意'],
  // Tracking noise on BOSS直聘 + distinct city
  ['https://bosszhipin.com/job/1?from=wechat&city=jinan', 'BOSS直聘：前端工程师招聘', '工作职业'],
  // Near duplicate on 12306
  ['https://12306.cn/?date=2026', '铁路 12306 火车票购票', '出行地图'],
];

const MESSY_FOLDERS: readonly string[][] = [
  ['Bookmarks bar', '临时', '未命名'],
  ['导入', '工作'],
  ['收藏夹栏', '✨ AI 整理 2026-12-30'],
  ['未分类'],
  ['其他书签'],
];

export function messyBookmarks(): FixtureBookmark[] {
  const rows: FixtureBookmark[] = [];
  let seq = 0;
  const add = (row: Row, duplicate = false) => {
    const [url, title, expectedDomain, description = null] = row;
    rows.push({
      url,
      title,
      description,
      folderPath: MESSY_FOLDERS[seq % MESSY_FOLDERS.length],
      expectedDomain,
      duplicate,
    });
    seq += 1;
  };
  for (const row of CORE) add(row);
  for (const row of ADULT) add(row);
  for (const row of DUPLICATES) add(row, true);
  return rows;
}
