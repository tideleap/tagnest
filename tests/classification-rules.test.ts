// tests/classification-rules.test.ts
//
// Guards the deterministic classification layer used by Auto-Organize v3:
//  - the curated site table stays well-formed (lowercase hosts, valid domains)
//  - popular CN/global sites never fall through to 其他
//  - host-label and education-TLD heuristics behave predictably
//  - browser-folder normalisation refuses catch-all buckets as protection

import { describe, it, expect } from 'vitest';
import {
  HOST_TOKEN_RULES,
  SITE_DOMAIN_RULES,
  TOPIC_KEYWORD_RULES,
  TOPIC_TAG_RULES,
  classifyBookmarkDeterministic,
  matchHostTokenRule,
  matchSiteRule,
  matchTldRule,
  normalizeBrowserCategoryPath,
} from '../shared/classificationRules';
import { CATEGORY_DOMAINS, canonicalDomain, UNCATEGORIZED_NAME } from '../shared/categoryScheme';

const DOMAINS = new Set(CATEGORY_DOMAINS.map((d) => d.name));

describe('deterministic classification tables', () => {
  it('site table has unique, well-formed hosts and canonical domains', () => {
    const seen = new Set<string>();
    for (const rule of SITE_DOMAIN_RULES) {
      // host must be a bare lowercase hostname (no scheme, path or port)
      expect(rule.host).toBe(rule.host.toLowerCase());
      expect(rule.host).not.toMatch(/[/:\s]/);
      expect(rule.host.length).toBeGreaterThan(0);
      expect(DOMAINS.has(rule.domain)).toBe(true);
      expect(canonicalDomain(rule.domain)).toBe(rule.domain);
      expect(seen.has(rule.host), `duplicate host ${rule.host}`).toBe(false);
      seen.add(rule.host);
    }
    expect(SITE_DOMAIN_RULES.length).toBeGreaterThanOrEqual(400);
  });

  it('keyword and topic-tag domains are all canonical', () => {
    for (const rule of TOPIC_KEYWORD_RULES) {
      expect(DOMAINS.has(rule.domain), rule.domain).toBe(true);
      expect(rule.keywords.length).toBeGreaterThan(10);
    }
    for (const rule of HOST_TOKEN_RULES) {
      expect(DOMAINS.has(rule.domain), rule.domain).toBe(true);
    }
    const tags = new Set(TOPIC_TAG_RULES.map((r) => r.tag));
    expect(tags.size).toBe(TOPIC_TAG_RULES.length);
  });

  it('longest-suffix-first: specific subdomain rules beat the base domain', () => {
    expect(matchSiteRule('finance.sina.com.cn')?.domain).toBe('金融理财');
    expect(matchSiteRule('sina.com.cn')?.domain).toBe('阅读资讯');
    expect(matchSiteRule('work.weixin.qq.com')?.domain).toBe('效率办公');
    expect(matchSiteRule('weixin.qq.com')?.domain).toBe('阅读资讯');
    expect(matchSiteRule('scholar.google.com')?.domain).toBe('学习成长');
    expect(matchSiteRule('docs.google.com')?.domain).toBe('效率办公');
  });
});

describe('popular sites always leave 其他', () => {
  const popular: Array<[string, string]> = [
    ['https://www.baidu.com/', '百度一下'],
    ['https://www.zhihu.com/question/1', '知乎'],
    ['https://www.weibo.com/', '微博'],
    ['https://www.douyin.com/', '抖音'],
    ['https://www.xiaohongshu.com/', '小红书'],
    ['https://www.taobao.com/', '淘宝'],
    ['https://www.jd.com/', '京东'],
    ['https://www.1688.com/', '1688'],
    ['https://www.bilibili.com/video/BV1', '哔哩哔哩'],
    ['https://www.iqiyi.com/', '爱奇艺'],
    ['https://v.qq.com/', '腾讯视频'],
    ['https://y.qq.com/', 'QQ音乐'],
    ['https://music.163.com/', '网易云音乐'],
    ['https://mail.163.com/', '网易邮箱'],
    ['https://www.163.com/', '网易新闻'],
    ['https://www.126.com/', '126 邮箱'],
    ['https://www.alipay.com/', '支付宝'],
    ['https://www.12306.cn/', '中国铁路'],
    ['https://www.amap.com/', '高德地图'],
    ['https://www.douban.com/', '豆瓣'],
    ['https://xueqiu.com/', '雪球'],
    ['https://quote.eastmoney.com/', '东方财富行情'],
    ['https://www.bosszhipin.com/', 'BOSS直聘'],
    ['https://www.zhaopin.com/', '智联招聘'],
    ['https://www.51job.com/', '前程无忧'],
    ['https://juejin.cn/', '掘金'],
    ['https://www.cnblogs.com/', '博客园'],
    ['https://www.csdn.net/', 'CSDN'],
    ['https://www.oschina.net/', '开源中国'],
    ['https://www.segmentfault.com/', 'SegmentFault'],
    ['https://www.v2ex.com/', 'V2EX'],
    ['https://news.ycombinator.com/', 'Hacker News'],
    ['https://www.producthunt.com/', 'Product Hunt'],
    ['https://www.figma.com/', 'Figma'],
    ['https://www.canva.com/', 'Canva'],
    ['https://www.coursera.org/', 'Coursera'],
    ['https://www.icourse163.org/', '中国大学MOOC'],
    ['https://zh.wikipedia.org/', '维基百科'],
    ['https://mp.weixin.qq.com/s/x', '公众号文章'],
    ['https://www.nytimes.com/', 'The New York Times'],
    ['https://www.tripadvisor.com/', 'Tripadvisor'],
    ['https://www.booking.com/', 'Booking'],
    ['https://www.ctrip.com/', '携程'],
    ['https://www.airbnb.com/', 'Airbnb'],
    ['https://www.amazon.com/', 'Amazon'],
    ['https://www.paypal.com/', 'PayPal'],
    ['https://www.trip.com/', 'Trip.com'],
    ['https://www.huaweicloud.com/', '华为云'],
    ['https://www.tencentcloud.com/', '腾讯云'],
    ['https://www.notion.so/', 'Notion'],
    ['https://www.feishu.cn/', '飞书'],
    ['https://www.zotero.org/', 'Zotero'],
    ['https://www.linkedin.com/', 'LinkedIn'],
    ['https://www.maimai.cn/', '脉脉'],
    ['https://www.smzdm.com/', '什么值得买'],
    ['https://www.lianjia.com/', '链家'],
    ['https://www.dxy.cn/', '丁香园'],
    ['https://www.imooc.com/', '慕课网'],
    ['https://time.geekbang.org/', '极客时间'],
    ['https://www.xiachufang.com/', '下厨房'],
    ['https://map.baidu.com/', '百度地图'],
    ['https://www.autohome.com.cn/', '汽车之家'],
    ['https://www.dangdang.com/', '当当'],
    ['https://www.vip.com/', '唯品会'],
    ['https://www.suning.com/', '苏宁'],
    ['https://www.zcool.com.cn/', '站酷'],
    ['https://www.nowcoder.com/', '牛客网'],
    ['https://www.kanzhun.com/', '看准网'],
    ['https://www.36kr.com/', '36氪'],
    ['https://www.huxiu.com/', '虎嗅'],
    ['https://www.thepaper.cn/', '澎湃新闻'],
    ['https://www.jiqizhixin.com/', '机器之心'],
    ['https://www.qbitai.com/', '量子位'],
    ['https://www.pingwest.com/', '品玩'],
    ['https://www.ithome.com/', 'IT之家'],
    ['https://www.cnbeta.com/', 'cnBeta'],
    ['https://www.guokr.com/', '果壳'],
    ['https://www.jianshu.com/', '简书'],
    ['https://www.jiemian.com/', '界面新闻'],
    ['https://www.yicai.com/', '第一财经'],
    ['https://www.caixin.com/', '财新网'],
    ['https://www.wallstreetcn.com/', '华尔街见闻'],
    ['https://www.10jqka.com.cn/', '同花顺'],
    ['https://www.douyu.com/', '斗鱼'],
    ['https://www.huya.com/', '虎牙'],
    ['https://www.mgtv.com/', '芒果TV'],
    ['https://www.kugou.com/', '酷狗音乐'],
    ['https://www.migu.cn/', '咪咕音乐'],
    ['https://www.acfun.cn/', 'AcFun'],
  ];

  it('classifies every popular site outside 其他 with a non-default source', () => {
    const failures: string[] = [];
    for (const [url, title] of popular) {
      const result = classifyBookmarkDeterministic({ url, title });
      if (result.domain === '其他' || result.domain === UNCATEGORIZED_NAME) {
        failures.push(`${url} (${title}) → ${result.domain} [${result.source}]`);
      }
    }
    // Allow a tiny tail of genuinely ambiguous entries, never a systemic miss.
    expect(failures, failures.join('\n')).toHaveLength(0);
  });
});

describe('host-label and TLD heuristics', () => {
  it('matches whole-label tokens for short words and contained tokens for longer ones', () => {
    expect(matchHostTokenRule('news.sina.com.cn')).toEqual({ domain: '阅读资讯', token: 'news' });
    expect(matchHostTokenRule('myrecipes.example.com')).toEqual({ domain: '生活消费', token: 'recipe' });
    // short token must match a whole label — "mail" must not trigger "ai"
    expect(matchHostTokenRule('mail.example.com')).toEqual({ domain: '效率办公', token: 'mail' });
    expect(matchHostTokenRule('said.example.com')).toBeNull();
    expect(matchHostTokenRule('pay.example.com')).toEqual({ domain: '金融理财', token: 'pay' });
  });

  it('classifies education TLDs as 学习成长', () => {
    expect(matchTldRule('www.mit.edu')).toEqual({ domain: '学习成长', tld: 'edu' });
    expect(matchTldRule('www.tsinghua.edu.cn')).toEqual({ domain: '学习成长', tld: 'edu' });
    expect(matchTldRule('www.ox.ac.uk')).toEqual({ domain: '学习成长', tld: 'edu' });
    expect(matchTldRule('www.example.com')).toBeNull();
    const res = classifyBookmarkDeterministic({ url: 'https://www.pku.edu.cn/', title: '北京大学' });
    expect(res.domain).toBe('学习成长');
    expect(res.source).toBe('tld');
  });

  it('unknown hosts with no signal fall back to 其他 deterministically', () => {
    const res = classifyBookmarkDeterministic({ url: 'https://q7z3x.example/', title: 'k9' });
    expect(res.domain).toBe('其他');
    expect(res.source).toBe('default');
    // deterministic: same input, same answer
    expect(classifyBookmarkDeterministic({ url: 'https://q7z3x.example/', title: 'k9' })).toEqual(res);
  });
});

describe('browser folder normalisation', () => {
  it('rejects catch-all buckets so they can never become protected categories', () => {
    expect(normalizeBrowserCategoryPath(['其他'])).toBeNull();
    expect(normalizeBrowserCategoryPath(['其它'])).toBeNull();
    expect(normalizeBrowserCategoryPath(['其他书签'])).toBeNull();
    expect(normalizeBrowserCategoryPath(['Other bookmarks'])).toBeNull();
    expect(normalizeBrowserCategoryPath(['书签栏', '其他'])).toBeNull();
    expect(normalizeBrowserCategoryPath(['其他', '站点'])).toBeNull();
  });

  it('keeps genuine controlled paths up to depth 2', () => {
    expect(normalizeBrowserCategoryPath(['开发技术', 'GitHub'])).toEqual(['开发技术', 'GitHub']);
    expect(normalizeBrowserCategoryPath(['书签栏', '开发技术', 'GitHub', 'deep'])).toEqual([
      '开发技术',
      'GitHub',
    ]);
  });
});
