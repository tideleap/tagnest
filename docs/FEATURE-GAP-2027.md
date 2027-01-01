# FEATURE-GAP-2027 — 竞品调研与功能优化方案

> 日期：2027-01-01 · 状态：P0（FE-1…FE-5）已落地，P1 / P2 仍为提案 · 依据：仓库现状盘点（`functions/api`、`migrations/0001–0029`、`README.md`、`extension/`、`docs/`）+ 公开资料调研（2026-12 检索，定价与配额以官方为准）
>
> 本文件是**方案**，不改动任何运行时行为；落地按 §8 路线与 §9 验收逐项开条目推进。
> 2027-01-01 追加：P0 五项已按 §6 与 §8 落地，实施记录与验收结果见 [P0-FE1-FE5-2027.md](./P0-FE1-FE5-2027.md)（对应台账条目 FE-1…FE-5）。

---

## 1. 结论摘要

1. **TagNest 的能力栈在"单人自托管"这一侧已经不落后于主流付费产品**：全文检索（FTS5 trigram）、两级分类、AI 三轨（标签/分类/命名）、智能集合、相似书签、零知识私密保险库、截图快照、RSS、公开分享、浏览器扩展、双向书签同步、备份、导出/导入、API Key、PWA 均已具备。差距不在"有没有"，而在**两个半成品没闭合**：
   - `functions/_lib/ai/enrich.ts` 已经在抓取页面正文摘录（`pageExcerpt`）喂给分类提示词，但**不落库、不索引**——抓取成本付了，检索收益为零。
   - `bookmarks/health/probe`、`snapshots/monitor`、`feeds/refresh-all`、`backup` 的 `frequency/cadence` 都是"手动触发的定时"——`wrangler.toml` 无 `[[triggers]]`（见 `docs/BACKUP-Y2-2026-08-16.md`、`docs/RSS-B11-2026-08-16.md` 均已注明）。
2. **2026 年同类产品的分水岭是四件事**：AI 从"亮点"变成付费分档理由（Raindrop Stella/全文检索、Readwise Global Ghostreader、Cubox Pro+AI 的 RAG）、**MCP/CLI 成为新的"导出"接口**（Raindrop、Readwise、Karakeep、Anybox 均提供）、**抗 link rot 的整页归档**（Linkwarden 三件套、Karakeep 用 SingleFile）、**自动化规则**（Karakeep 规则引擎、Raindrop/Zapier）。TagNest 在这四项里只完成了"截图"这一档。
3. **优先顺序建议**：先补**调度骨架 + 正文持久化 + 巡检闭环 + 迁移导入**（P0，均为 S–M 级、无破坏性、直接复用现有端点），再做**高亮批注 / 阅读视图、规则引擎、MCP、中文检索增强**（P1，差异化），最后才谈**整页归档、语义检索、团队协作**（P2，任一项都会触及成本、隐私或数据模型，需要先决策）。

---

## 2. 调研范围与方法

| 项 | 做法 |
|---|---|
| 自身盘点 | 目录清单（`functions/api/**`、`migrations/`、`extension/`、`docs/`）+ 关键实现精读（`bookmarks_fts` 定义、`parseSearchQuery`、`snapshots/[key].ts` 的 `KEY_PATTERN`、`enrich.ts`、`import-parsers.ts`、`billing/status.ts`）+ 关键词检索 |
| 缺口核实 | 在 `functions/`、`migrations/`、`src/`、`extension/` 全量检索 `highlight|reminder|webhook|embedding|mcp|ocr`：仅两处命中，均为注释（`similarity.ts` 说明刻意不引入 embedding；`ai/feedback.ts` 说明不使用模型/向量），即**这六项能力均无实现** |
| 竞品覆盖 | Raindrop.io、Karakeep（原 Hoarder）、Linkwarden、Anybox、Readwise Reader、Instapaper、Cubox、Diigo、Toby、start.me、浏览器原生书签 |
| 局限 | 竞品定价/配额为 2026-12 公开页面口径，**会变动**；行业性数字（如"存量书签再打开率低""外链年失效率约一成"）来自第三方评测口径而非严格统计，本文件只作定性判断，**不作为指标承诺** |

---

## 3. 竞品能力矩阵

图例：`●` 原生完整 · `◐` 部分/需付费/需自建 · `○` 无

| 能力 | Raindrop | Karakeep | Linkwarden | Readwise Reader | Cubox | Instapaper | Diigo | Anybox | TagNest 现状 |
|---|---|---|---|---|---|---|---|---|---|
| 元数据 + 标签/集合 | ● | ● | ● | ◐ | ● | ◐ | ● | ● | ● 两级分类 + 嵌套标签 + 别名合并 |
| 标题/描述/网址全文检索 | ● | ● | ● | ● | ● | ◐ 付费 | ● | ◐ | ● FTS5 trigram（仅 `title, description, note, url`） |
| 页内正文检索 | ● 付费（含 PDF/EPUB/字幕） | ● | ● | ● | ● | ◐ 付费 | ● | ○ | ○ **缺口** |
| 语义/混合检索 | ◐ Pro（2026-06 回归） | ● 自建 embedding | ○ | ◐ | ◐ Pro+AI（RAG） | ○ | ○ | ○ | ○ **缺口** |
| AI 摘要/自动标签 | ● Stella（Pro） | ● 可接 Ollama | ◐ 可选 | ● Ghostreader | ● Pro+AI | ◐ 摘要 ¥级 | ○ | ○ | ● 双轨（模型+启发式），可配 Ollama 类端点 |
| 整页存档 / 抗 link rot | ● 付费永久存档 | ● SingleFile | ● 截图+PDF+HTML+Wayback | ○ | ● 解析+快照 | ◐ 永久正文存档（付费） | ◐ 缓存页 | ◐ PDF/WebArchive | ◐ **仅 webp 截图** |
| 高亮与批注 | ● 付费 | ● | ● | ● 核心卖点 | ● | ◐ 笔记 | ● 核心卖点 | ◐ | ○ **缺口** |
| 阅读视图 / 稍后读队列 | ◐ 7.0 Beta | ● | ● | ● | ● | ● | ○ | ○ | ○ **缺口**（仅有收件箱） |
| 提醒 / 重复回顾 | ● 付费 | ○ | ○ | ● Daily Review（间隔重复） | ◐ | ○ | ○ | ○ | ○ **缺口** |
| 自动化规则 / Webhook | ◐ 集成 + Zapier | ● 应用内规则引擎 | ○ | ○ | ◐ 快捷指令 | ○ | ○ | ◐ Shortcuts/AppleScript | ◐ 仅 RSS `tag_names` |
| MCP / CLI | ● MCP（Pro） | ● MCP + CLI + Agent Skill | ○ | ● MCP + CLI | ● CLI | ○ | ◐ API | ◐ MCP ready | ○ **缺口** |
| 浏览器扩展 | ● | ● | ● | ● | ● 微信助手 | ● | ● | ● | ● MV3 popup（保存/捕获窗口/同步/分类） |
| 失效/重复检测 | ● 付费 | ○ | ○ | ○ | ◐ | ○ | ○ | ○ | ◐ `health/probe` 有端点，无自动巡检与批量处置 UI |
| 协作 / 团队库 | ● | ◐ 清单协作 | ● 细粒度权限 | ○ | ○ | ○ | ● 小组 | ○ | ○ **`team` plan 为占位** |
| 数据可携带 | ● | ● Markdown-first API | ● | ● 导出 Notion/Obsidian | ◐ | ◐ | ◐ | ◐ | ● JSON/Netscape/CSV（缺 Markdown 包） |
| 自托管 | ○ | ● AGPL | ● AGPL | ○ | ○ | ○ | ○ | ◐ iCloud | ● Cloudflare 一键部署 / MIT |

### 3.1 趋势（2026）

1. **MCP 成为新的"导出"**：用户选型时先问"能不能被我的 AI 读到"。Raindrop（Streamable HTTP + OAuth 2.1，免费档不给语义检索）、Karakeep（29 工具 + 分范围 API Key）、Readwise、Anybox 均已上线。
2. **混合检索成默认最佳实践**：dense + BM25 + rerank；同时出现"零命中要弃权、回答要带引用"的工程规范——这对 TagNest 的启示是：**语义检索必须能退回 FTS，且必须给出命中来源**，不能凭空生成。
3. **归档质量而非"有没有截图"**：cookie 弹窗、bot 检测、空白页是主要投诉点；Linkwarden 用"截图 + PDF + 可读 HTML + Wayback 提交"四路冗余，Karakeep 在归档阶段主动清理弹窗。
4. **自动化有三个落点**：应用内规则引擎（门槛最低）、外部 Webhook/Zapier/n8n（集成面）、AI triage（不稳定）。TagNest 的定位决定它应先做第一类。
5. **生态事件带来迁移窗口**：Pocket 2025-07 停止服务、2025-11 关闭导出；Omnivore 2024 关停。"能平滑接住 Pocket/Raindrop/Omnivore 导出"是当下最便宜的获客入口。

### 3.2 用户抱怨的四个母题

| 母题 | 表现 | 对应功能 |
|---|---|---|
| 存了不看 | 收藏即"完成"，再打开率极低 | 稍后读队列、每日回顾、提醒 |
| 存了找不到 | 只记得"大概讲过什么"，同义词搜不出 | 正文索引、中文检索增强、语义检索 |
| 存了打不开 | 链接失效、内容改版、归档是空白页 | 失效巡检、整页归档、快照回看 |
| 不敢投入 | 免费层缩水、闭源、停机即锁死 | 自托管、全量导出（含 Markdown）、MCP |

---

## 4. TagNest 现状对照

### 4.1 已有且形成壁垒（保留，不重做）

- **数据与隐私**：零知识私密保险库（PBKDF2 250k + AES-256-GCM，`PRIVATE_BOOKMARK_CLAUSE` SQL 硬隔离）、MIT、自托管一键部署、无跨用户数据。
- **检索**：`bookmarks_fts`（FTS5 + trigram，`migrations/0001_init.sql`），<3 字回退 LIKE；`parseSearchQuery` 支持多词 AND、引号短语、`tag:`、`domain:`（`functions/_lib/db.ts`）。
- **整理**：两级分类体系 v2 + AI 三轨（标签整理 / 精确分类 / 命名清理）+ `jobs/undo` + `feedback` 无模型回流。
- **组织**：嵌套标签 + 合并/别名、集合（含智能集合 B-8）、相似书签（启发式 B-9）、标签页组。
- **采集**：扩展 MV3（保存当前页 / 捕获窗口 / 双向书签同步 B-12）、PWA 离线壳 + Web Share Target、RSS（B-11）、导入（Netscape/JSON/CSV，已兼容 Pocket/Raindrop 列头）。
- **分发**：公开分享 `/s/:slug`（主题/过期/密码/集合范围 + KV 边缘缓存）、备份（WebDAV/S3）、导出（JSON/Netscape/CSV）。
- **平台**：API Key（SHA-256，read/write scope）、JWT + 旋转 refresh、限流、注册白名单、`health`、`storage/usage`、`billing` 骨架、`admin/grant-pro-trial`。

### 4.2 半成品（补完即可产生收益）

| # | 现状 | 证据 | 缺口 |
|---|---|---|---|
| H1 | 已抓取页面正文摘录用于分类提示词 | `functions/_lib/ai/enrich.ts`（`extractExcerptFromHtml` / `pageExcerpt`，`tests/ai-enhancements.test.ts`）；`migrations/0023_ai_enhancements.sql` 注释 | 不落库、不入 FTS、不用于摘要检索 |
| H2 | 定时能力全靠手动触发 | `docs/BACKUP-Y2-2026-08-16.md`：无 `[[triggers]] crons`；`docs/RSS-B11-2026-08-16.md`：`feeds.cadence` 仅描述；`feeds/refresh-all.ts` 注释等 cron | 备份频次、RSS 刷新、快照巡检、失效探测四处等同一个调度器 |
| H3 | 失效探测只有单点 API | `functions/api/bookmarks/health/probe.ts`（`PROBE_MAX_IDS` 批量上限）+ 首页「书签体检」卡 | 无周期巡检、无批量处置（归档/删除/重新抓取/换链） |
| H4 | 快照只有 `webp` | `functions/api/snapshots/[key].ts` 的 `KEY_PATTERN` 只匹配 `snapshots/<id>/<id>(-n).webp` | 无正文/HTML 副本，站挂即不可读 |
| H5 | 相似书签是启发式 | `functions/_lib/similarity.ts` 注释明确"不用 embedding" | 无同义词、无语义召回 |
| H6 | 集合/分享/导出未含 Markdown 包 | `functions/api/export.ts` 只有 json/html/csv | 不能直接喂 Obsidian/Logseq/LLM 语料 |
| H7 | `team` 计划有枚举无实现 | `shared/types.ts` `PlanId='free'|'pro'|'team'|'admin'` | 无 workspace/成员/权限模型 |

### 4.3 完全缺失

`highlight`（高亮/批注）、`reminder`（提醒/回顾）、`mcp`（MCP/CLI 服务端）、`embedding`（语义）、`ocr`、整页 HTML 归档、应用内规则引擎、Webhook、团队协作。

### 4.4 定位约束与架构约束

**定位（决定优先级权重）**：快、键盘优先、可自托管、零知识私密、AI 双轨（可不配模型）、中文友好、MIT、**永不锁死数据**。
**架构（决定实现形态）**：

| 约束 | 影响 |
|---|---|
| D1 无向量类型/索引 | 语义检索必须外置（Vectorize / R2 存向量 / 纯启发式），且 `functions/_lib` 是 CPU 受限环境 |
| `wrangler.toml` 无 cron 触发器，Pages Functions 不能直接挂 Cron | 定时能力需要独立 scheduled Worker 或外部（GitHub Actions）调用 |
| Functions CPU/子请求预算 | 批量抓取、批量 embedding 必须队列化、分批、可断点续跑（`jobs` 表模型已验证可行） |
| R2 存储/流量 | 整页 HTML 与截图、PDF 的存储配额和 `storage/cleanup` 必须同步设计 |
| 零知识私密边界 | 任何新功能（正文抓取、AI、MCP、embedding、导出）都必须先过 `PRIVATE_BOOKMARK_CLAUSE`，私密书签默认不出本机 |
| ESLint 视觉门禁（`no-magic-tokens` / `no-offscale-tokens` / `require-focus-ring`） | 新页面只用既有令牌与 `chrome-btn` / `nav-row` / `focus-ring*`，不新增魔法值 |
| `npm run verify` = typecheck+lint+test:rules+themes+contrast+test:ui+build | 每个条目落地前必须全绿；新增测试文件计入后端/UI 两套配置 |
| `docs/backlog.json` 台账 | 每项功能落地对应新增条目 + 可机检证据（`file`/`grep`/`test` 等），`open` 且探针全过会校验失败 |
| `shared/build.ts` 版本常数 | 每个上线批次 bump `BUILD_VERSION`（必要时 `APP_VERSION`），`/api/health` 会回读 |

---

## 5. 优先级总览

评分：价值（对定位与用户痛点的命中度，1–5）、成本（S<½迭代 / M≈1 迭代 / L≈2–3 迭代 / XL>1 季度）、风险（是否触碰隐私边界、数据模型或成本）。

| 编号 | 功能 | 级别 | 成本 | 价值 | 风险 | 一句话理由 |
|---|---|---|---|---|---|---|
| FE-1 | 统一调度骨架 + 内部 tick 入口 | P0 | S–M | 5 | 低 | 一条管线解锁 4 个半成品 |
| FE-2 | 正文持久化 + 页内检索 + 搜索运算符 | P0 | M | 5 | 低 | 抓取已在做，只是没存 |
| FE-3 | 失效链接巡检闭环 | P0 | M | 4 | 低 | 端点已有，缺周期与处置 |
| FE-4 | 迁移导入补全（Pocket/Omnivore/Raindrop）+ 映射预览 | P0 | M | 4 | 低 | 生态关停期的迁移窗口 |
| FE-5 | Markdown / Obsidian 导出包 | P0 | S | 4 | 极低 | "不锁死"的最短兑现，直接可用作 AI 语料 |
| FE-6 | 高亮与批注 | P1 | L | 5 | 中 | 破解"存了不看"，并成为检索与 AI 的引文单位 |
| FE-7 | 阅读视图 + 稍后读队列 + 每日回顾 | P1 | L | 4 | 低 | 复用 FE-2 正文；把"收藏"变"读完" |
| FE-8 | 规则引擎（轻量自动化） | P1 | M–L | 4 | 中 | 与 AI 互补的确定性整理；对标 Karakeep |
| FE-9 | 官方 MCP server + CLI | P1 | M | 5 | 中 | 2026 选型第一问；复用 API Key + 现有 REST |
| FE-10 | 中文检索增强（二元切分/同义词/别名扩展） | P1 | M | 4 | 低 | 中文用户"搜不出"的根因 |
| FE-11 | 整页 HTML 归档 + 归档查看器（含 OCR 可选） | P2 | L | 4 | 中（成本） | 抗 link rot 的完备形态；先用 FE-3 兜底 |
| FE-12 | 语义 / 混合检索 | P2 | L | 3 | 高（隐私/成本/架构） | 先做 FE-10 与 FE-2，再看是否值得 |
| FE-13 | 团队协作库（workspace 化） | P2 | XL | 3 | 高（全查询改造） | 等付费信号；改造 `user_id` 作用域风险极大 |

> **落地进度（2027-01-01）**：P0 的五项（FE-1 调度骨架 / FE-2 正文持久化与检索 / FE-3 巡检闭环 / FE-4 迁移导入 / FE-5 Markdown 导出）已全部落地，应用版本 1.2.0，构建标记 `2027-01-01-p0-batch-2`；逐项修改范围、验收标准与完成状态见 [P0-FE1-FE5-2027.md](./P0-FE1-FE5-2027.md)。P1 / P2 保持提案，未改代码。

---

## 6. 逐项方案

### P0 — 先补完（下一批迭代）

#### FE-1 统一调度骨架 + 内部 tick 入口

- **目标**：让"到点该跑的事"有一个唯一的触发点与可观测的执行记录，替代现在的"靠人点按钮"。
- **适用场景**：RSS 到期刷新、备份到期执行、快照巡检、失效探测、稍后读提醒（FE-7）、规则回溯（FE-8）。
- **预期价值**：无新增用户功能，但把 4 个既有半成品变成可用能力；同时把"失效链接"从体检页的一次性动作变成背景保障；后续 3 项 P1 能力都依赖它。
- **实现范围**：
  - 数据：新表 `scheduled_jobs`（`id, user_id, kind, next_run_at, last_run_at, last_status, last_error, cursor, enabled`），`migrations/00XX_scheduler.sql`。
  - 入口：`POST /api/jobs/tick`（内部 secret 头校验，非用户 JWT；按 `next_run_at <= now()` 取 top-k，逐个 `waitUntil` 或串行 3–5 个，单任务失败不中断）。
  - 触发：二选一。**A（推荐）** 独立 scheduled Worker（仓库内 `worker/` 目录，同一套 D1/R2/KV 绑定，`[[triggers]] crons = ["*/15 * * * *"]`）→ 转发 tick；**B** GitHub Actions `schedule` 调 tick（零新增部署面，但精度 5 分钟起、依赖仓库活跃度）。两条路都保留 `POST /api/jobs/tick` 手动触发以便沙箱与本地验证（cron 触发在本地无法验证，与 `docs/BACKUP-Y2` 结论一致）。
  - 接入：`feeds.cadence`、`backup_targets.frequency` 从"字段"升级为"调度记录"；`snapshots/monitor`、`bookmarks/health/probe` 按用户配额分片。
  - 运维：`GET /api/health` 增调度摘要（最近 tick、失败数）；超时/限流打点复用现有日志。
- **对现有功能的影响**：
  - 兼容：既有手动入口（`/api/feeds/refresh-all`、`/api/backup/run`、`/api/snapshots/monitor`）**保持可用**，tick 只是加一个调用方，不改契约。
  - 成本：每 15 分钟一次空转查询（D1 单行），可忽略；实际开销取决于用户量与配额。
  - 风险点：多用户下 tick 必须按 `user_id` 分片限流，避免一个用户几百条待办饿死其他用户；cron 入口必须验签，不能做成公开触发端点（否则可被用于放大备份/抓取成本）。

#### FE-2 正文持久化 + 页内全文检索 + 搜索运算符

- **目标**：把"抓取来的页面正文"变成一等公民——可搜、可摘要、可被 AI 引用、可离线读（为 FE-7 铺路）。
- **适用场景**：只记得文章里说过某句话、想搜一段引文；收藏的页面被删改后仍能读；AI 摘要引用原文而非标题。
- **预期价值**：直击"存了找不到"；把 `enrich.ts` 已付的网络与解析成本转成检索资产；同时是 FE-6/FE-7/FE-9 的数据基础（没有正文，高亮无从谈、阅读视图无从谈、MCP `fetch` 只能给 URL）。
- **实现范围**：
  - 迁移：`bookmarks` 增 `content_text TEXT`、`content_source TEXT`（`fetch|manual|none`）、`content_fetched_at INTEGER`；FTS 表重建为 `title, description, note, url, content_text`（`INSERT INTO bookmarks_fts(bookmarks_fts) VALUES('rebuild')` 做回填），`0001` 的三个触发器同步更新。
  - 抓取：新增 `POST /api/bookmarks/:id/content`（单条）与 `POST /api/bookmarks/content/backfill`（批量任务，走 `jobs` 表分批、可续跑）；抓取逻辑复用 `extractExcerptFromHtml`，但**放宽长度上限**（摘录 ~1–2KB 级用于提示词，正文需完整可读文本，建议 ≤ 200KB 截断）并**在服务端剥离 script/style/nav**。
  - 检索：`db.ts` 的搜索路径把 `content_text` 纳入候选，返回按命中字段生成 `snippet`（`snippet(bookmarks_fts, ...)`）；对 <3 字仍走 LIKE 回退（需覆盖 `content_text`，注意大字段 LIKE 的代价可设 `length(content_text) < N` 或仅对标题/描述走 LIKE）。
  - 搜索运算符扩展：`is:favorite`、`is:archived`、`is:untagged`、`after:YYYY-MM-DD`、`has:snapshot`、`has:content`，并支持 `tag:a tag:b` 的 OR 写法（如 `tag:a,tag:b`）；`parseSearchQuery` 扩展 + `tests/search-query.test.ts`/`tests/db.test.ts` 扩充。
  - UI：书签详情抽屉显示"正文摘录 / 阅读全文"折叠区，搜索结果的命中片段高亮（不新增视觉令牌，用 `bg-brand-soft`）。
  - 导出：`docs/EXPORT-SCHEMA.md` 版本化新增 `contentText`（`export` 默认不含正文，用 `?include=content` 开关，避免 JSON 体积爆量）。
- **对现有功能的影响**：
  - **私密边界**：正文抓取是"服务端主动出网"，必须对 `is_private` 书签**默认不抓**（或只允许用户显式触发且结果落在密文侧）——私密书签的正文与 `PRIVATE_BOOKMARK_CLAUSE` 必须一致，禁止明文进 FTS。
  - **存储与性能**：D1 单库容量与行大小需评估（正文压缩后存储或截断）；FTS 索引体积约 1.3–2 倍文本量；搜索延迟在正文纳入后可能上升，需保留"仅标题/描述"快速路径（可加 `scope:` 或按 `has:content` 走慢路径）。
  - **导出/导入契约**：新增字段需向后兼容（旧导出无 `contentText` 时按空处理）；共读 `shared/types.ts` 的 `Bookmark` 类型会被多处引用，改动面较大但编译期可发现。
  - **`bookmarks_fts` 触发器**：`0001` 的 AI/AD/AU 三触发器与 update 语句需同步改，否则新增/编辑书签不会刷新正文索引——这是最容易漏的一处，必须有测试覆盖。

#### FE-3 失效链接巡检闭环

- **目标**：把"点开发现 404"提前到"系统告诉你它坏了，并给出下一步"。
- **适用场景**：收藏多年后批量体检；引用了改版/下架的外部资料。
- **预期价值**：针对"存了打不开"；与快照联动形成"还能看截图 → 换链 → 删除/归档"三步处置；也是 FE-11 的前置验证（先知道坏多少，再决定是否值得全量归档）。
- **实现范围**：
  - 数据：`bookmarks` 已有健康字段（需先核对现有列名，避免重复建列），补 `last_checked_at`、`http_status`、`fail_count`。
  - 执行：tick 驱动 `health/probe` 的分批版本（每轮按 `last_checked_at` 最久优先，`PROBE_MAX_IDS` 上限内），失败重试 2 次后标记 `dead`；对 `dead` 自动尝试一次 `snapshots/monitor` 抓图（落 R2）。
  - UI：`/report` 或体检卡增加"失效链接"清单，勾选后支持**批量归档 / 批量删除 / 重新抓取 / 编辑链接**（复用 `bookmarks` 批量与 `trash` 端点），并给"有快照可看"的条目直达快照查看器。
  - 去重：联动 B-9 相似书签，在失效清单里提示"同站同路径的等价链接"。
- **对现有功能的影响**：
  - 出网请求量增加（每轮每用户 N 条），需限速与超时；与 `metadata.ts` 的 SSRF 防护共用同一套校验，**禁止退化为任意 URL 探测**。
  - 既有 `bookmarks/health` 响应结构若增字段需同步 `shared/types.ts` 与 mock（`tests/_support/dbMock.ts`、`scripts/mock-api.mjs`）。
  - 误判保护：对需要登录/风控的站点会把 401/403/429 判为"不可达"，必须区分"确认失效（404/410）"与"疑似异常（5xx/429/网络超时）"，后者不自动归档。

#### FE-4 迁移导入补全（Pocket / Omnivore / Raindrop / HTML 容错）+ 映射预览

- **目标**：让外来导出"一次进得来、字段不丢、归档结构不塌"。
- **适用场景**：Pocket 关停迁移、Omnivore 关停迁移、从 Raindrop/Toby/Chrome 转来；用户手里有 CSV/HTML 但列名与现支持表头不一致。
- **预期价值**：当前 `import-parsers.ts` 已能解析 Netscape/JSON/CSV 并对 Pocket/Raindrop 列头做了映射，但**缺少"专门适配器 + 映射确认"**：Pocket 的 Zip/CSV 有时间戳、归档状语（archived）、标签；Raindrop 的 CSV 有 collection/tags/excerpt；Omnivore 有 JSON/zip 的标签与高亮。把映射做透明，转化率比任何新功能都直接。
- **实现范围**：
  - `functions/_lib/import-parsers.ts` 增加 `pocket` / `omnivore` / `raindrop` 三种探测与字段映射（`URL_HEADERS`/`TITLE_HEADERS`/`TAG_HEADERS`/`FOLDER_HEADERS`/`DATE_HEADERS` 的扩充，保持既有列头兼容）；支持 `archived→is_archived`、`time_added→created_at`、`tags` 的分隔符（`,`、`;`、` | `）与转义。
  - `import/preview` 返回**映射摘要**（识别到的格式、将新增 N 条、跳过重复 M 条、标签数、文件夹→集合计划），`import/commit` 支持用户确认后的覆盖（不默认覆盖已有书签，重复按 URL 归一化比对）。
  - 重复策略：默认"跳过重复"，可选"合并标签"；结果报告里写明（`import` 已有报告结构，扩展字段即可）。
  - UI：`/import` 页在文件解析后显示映射表与去重结果，再让用户确认——不改现有三步流程，只加一步预览确认。
- **对现有功能的影响**：
  - 导入是批量写路径，`commit` 现有事务/分批机制需确认能撑住几千上万条（若现为单请求全量，需要改为分批 + 进度）；否则是超时风险点。
  - 归一化去重会让"同一个 URL 不同 query 参数"被误判或漏判，需明确规则（仅剥离 utm_* 类追踪参数）。
  - 不影响导出与同步（`B-12` 双向同步只依赖 `updated_at` 与字段级 LWW，导入写入的 `updated_at` 需走同一路径，避免同步回声）。

#### FE-5 Markdown / Obsidian 导出包

- **目标**：让书签、笔记、摘要、高亮（FE-6 后）可一次导出为"人类可读 + LLM 可吃"的 Markdown 目录。
- **适用场景**：迁入 Obsidian/Logseq/Anytype；把书签库当个人语料喂给本地模型或 MCP 客户端；备份抗锁定。
- **预期价值**：S 级成本，直接兑现"不锁死"的定位；与 FE-9（MCP）形成"离线语料 + 在线接口"的组合；也回应 2026 年"Markdown-first"的产品共识（Karakeep 的 `/api/v1/bookmarks/{id}/content` 思路）。
- **实现范围**：
  - `functions/api/export.ts` 增 `format=md`（zip：`/bookmarks/<id>-<slug>.md` + `index.md` + `tags/` 索引），先只做单文件 zip，不加图片附件（避免 R2 打包）。
  - 文件 frontmatter：`title/url/created/archived/favorite/tags/collections/summary/snapshot`；正文用 `note`，FE-2 后附 `content_text` 摘录（截断 2KB 或全文，由参数控制）。
  - 集合与标签的层级用目录体现 + frontmatter 保留完整路径（不塌平嵌套）。
  - 导出体积保护：>N 条走异步任务（复用 `jobs` 模型）或分页 zip，避免单请求超时；文件名 slug 用中文安全化（保留中文，替换 `\/:*?"<>|`）。
- **对现有功能的影响**：
  - 与 `export/preview`（已有）必须口径一致；JSON/Netscape/CSV 三个格式完全不变。
  - 纯粹的读路径，无写风险；但 zip 生成在 Functions 内存中完成，需评估大小上限（可用 `fflate`/`zlib` 流式，避免整包驻留）。

---

### P1 — 差异化（季度内，决定"为什么继续用"）

#### FE-6 高亮与批注

- **目标**：在阅读中留下"我看过这里、这句重要"的痕迹，并让痕迹成为检索与 AI 的引文单位。
- **适用场景**：读长文/文档时划重点；写东西时回查"当时那句话在哪个书签"；AI 摘要引用原文出处。
- **预期价值**：同时击中"存了不看"（阅读行为被记录、可回顾）与"存了找不到"（高亮是更强的检索线索）；对标 Readwise/Cubox/Diigo 的核心差异化，且是 TagNest 唯一能形成"阅读数据壁垒"的功能。
- **实现范围**：
  - 数据：新表 `highlights`（`id, bookmark_id, user_id, quote, note, start_offset, end_offset, color, created_at, updated_at`），索引 `(bookmark_id)`、`(user_id, created_at)`）；FTS 或 `LIKE` 覆盖 `quote, note`（量级远小于正文，可先 LIKE）。
  - API：`GET/POST /api/bookmarks/:id/highlights`、`PATCH/DELETE /api/highlights/:id`、`GET /api/highlights`（跨书签检索、按标签/集合过滤）。
  - UI：书签详情/阅读视图（FE-7）内划词高亮（选区偏移以纯文本 normalization 后的字符 offset 为准，避免 HTML 结构变化导致错位）；卡片显示高亮数徽标；高亮面板可一键复制引文 + 出处。
  - 导出与分享：`export?format=md` 输出 `> 引文` + 页码/锚点；`/s/:slug` 增加"分享时包含高亮"开关（默认关，隐私考虑）；`EXPORT-SCHEMA.md` 增 `highlights[]`。
  - 搜索与 AI：搜索命中高亮 quote 时显示"来自高亮"；AI 摘要/问答把高亮作为优先引用片段（带 bookmark 标题与 URL 的引文块）。
  - 私密：`is_private` 书签的高亮跟随密文存储，不得进 FTS，不得进 AI 上下文。
- **对现有功能的影响**：
  - 删除书签时 `highlights` 需级联清理（`ON DELETE CASCADE` 或应用层）；`trash→purge` 路径需覆盖。
  - 分享的默认范围、导出默认是否含高亮，要么显式默认关，要么是"导出=全量"（含高亮），两者必须与既有 `PRIVATE` 规则一致，不能出现"分享泄漏高亮"。
  - 偏移定位对动态页面（懒加载、广告）不稳定，需声明"仅对已持久化的正文（FE-2）生效"——这也是 FE-2 必须先做的原因。
  - UI 增量：新增阅读态的高亮色板会引入新的颜色令牌，需在 `theme` 检查与对比度检查（`contrast:check`）里过一遍，否则 verify 失败。

#### FE-7 阅读视图 + 稍后读队列 + 每日回顾

- **目标**：给"收藏"一个明确的终点：未读 → 在读 → 读完，并给出每日可完成的少量回顾。
- **适用场景**：通勤/午休读几篇存下的长文；每天花 5 分钟回顾读过的高亮。
- **预期价值**：把 TagNest 从"存储工具"推进到"阅读工具"，这是 Raindrop/Readwise/Cubox 保留率最高的模块；也消化 FE-2 的正文资产。
- **实现范围**：
  - 数据：`bookmarks` 增 `read_state`（`unread|reading|done`）、`read_at`、`reading_progress`（可选，保留为浮点或位置 anchor）；**不新建表**，减少联表。
  - 列表/队列：`/library/all` 增 `is:unread` 快捷筛选（依赖 FE-2 运算符），首页"待处理"三卡扩展为"稍后读"卡（或新增第四卡）；顺序按"加入时间倒序 + 未读优先"。
  - 阅读视图：`/read/:id` 或详情抽屉内的阅读模式，渲染 `content_text`（分节，等宽/衬线排版可选），顶部显示来源 + 快照入口；键盘优先：`j/k` 上下篇、`m` 标记已读、`h` 高亮模式（FE-6）。
  - 每日回顾：首页或独立入口给 3–5 条"以前存过、今天值得再看"的条目 + 高亮（若 FE-6 已上），不必做间隔重复算法，先做"随机 + 未读优先 + 曾高亮优先"的可解释推荐；数据侧记 `last_shown_at` 避免重复。
  - 提醒（可选扩展）：`reminder_at` 字段 + tick 到期后站内提示/邮件（Web Push 或邮件需要额外通道决策；建议先只做站内提示，不强依赖邮件服务商）。
- **对现有功能的影响**：
  - `read_state` 与 `is_archived` 语义不同：读完不自动归档（避免"整理"与"阅读"两套逻辑互相污染），但 UI 上可提示"读完了，归档吗？"。
  - 阅读视图是新的渲染路径，需防 XSS（`content_text` 是纯文本抽取，若渲染富文本必须 sanitize）；导出/分享若引用正文需按 FE-2 的 `contentText` 口径处理，避免导出体积膨胀。
  - 首页模块数增加，会与"待处理"区块的优先级冲突：建议把"稍后读"并入待处理三卡之一（替换"AI 整理"卡的位置或在"更多工具"旁独立小节），不要重复堆卡片——上一次 IA 重造刚把首页定为 6 个 section，改动需同步 `DashboardPage.test.tsx` 的 section 顺序断言。

#### FE-8 规则引擎（轻量自动化）

- **目标**：让用户用可解释的"如果…就…"替代重复手工操作，与 AI 的"猜"形成互补。
- **适用场景**：来自 `github.com` 的一律加 `dev` 标签并入"开发"集合；`youtube.com` 一律归档到"稍后看"；标题含"招聘"的加 `job` 并标未读；特定域名的条目直接进私密保险库（需用户确认）。
- **预期价值**：对标 Karakeep 规则引擎；把 AI 标签的"不确定"和规则的确"确定"分开；也是 `feeds.tag_names` 的一般化。
- **实现范围**：
  - 数据：`rules`（`id, user_id, name, enabled, trigger, condition_json, action_json, priority, created_at`）、`rule_runs`（`id, rule_id, bookmark_id, matched_at, result`）用于审计与回溯。
  - 触发点：`bookmark.created`（保存/导入/扩展）、`bookmark.imported`、`feed.item`、`tag.added`（可选）。触发逻辑必须**先于 AI 整理**执行，且 AI 不得覆盖规则结果（在 `ai/suggestions/apply` 或 `jobs` 应用阶段跳过带规则来源的字段，或把规则结果作为"用户意图"喂给 AI 作为约束）。
  - 条件：域名/URL 前缀/正则（需 ReDoS 防护与长度上限）/标题包含/已有标签/来源（扩展/导入/RSS）。
  - 动作：加标签（可多个）、入集合、设归档、设收藏、标未读、设私密（需二次确认，禁止自动化静默转移私密）。
  - UI：`/settings` 下新增"规则"分区（或 `/rules`，归入 PAGE_META 后 `PAGE_TOTAL` 从 16 变 17，需同步 `pageMeta.ts`/`Sidebar`/`SettingsPage` 的索引与测试）——**这是会动 IA 的改动**，落地方案二选一：放设置页内的一个 section（不动 `PAGE_TOTAL`）或独立页（改 `PAGE_TOTAL` 与所有 `NN / 16` 断言）。建议先进设置页。
  - 引擎位置：`functions/_lib/rules.ts` 纯函数 + 单测；执行点统一在书签创建/更新的服务端路径（不是前端），保证扩展、导入、RSS 全部生效。
- **对现有功能的影响**：
  - 导入 5000 条时逐条跑规则的成本：必须预编译规则（按域名/前缀建内存索引）且限制每用户规则数（如 50 条）；否则导入路径会被拖慢。
  - 与 AI 的优先级冲突是主要风险：需明确"规则 > 用户手动 > AI"的覆盖序，并写进 `docs/AI-HIERARCHY.md` 的后续版本。
  - 正则条件若允许，须防灾难性回溯（长度限制、禁用嵌套量词或超时中断），否则是 CPU 开销面。
  - 规则误配会批量改标签/集合，需提供"试运行"（对最近 N 条书签 dry-run 预览命中）与"撤销本次规则运行"（`rule_runs` 反查）。

#### FE-9 官方 MCP server + CLI

- **目标**：把 TagNest 变成一个"AI 可调用的书签库"：`search / fetch / list_tags / list_collections / save_bookmark / highlight` 等工具，让 Claude、Cursor 等客户端直接读你的书签。
- **适用场景**：写调研材料时让模型从自己的书签库里找论据；把新链接通过 Agent 存进 TagNest 并自动打标；在编辑器里检索自己的笔记。
- **预期价值**：直接回应 2026 年"选型第一问"；把 API Key 能力**变现**（付费档绑 MCP 或权限）；零新增存储；能顺带反哺 AI 整理（MCP 客户端可调用 `ai/suggest`）。
- **实现范围**：
  - 协议层：**两种交付**——
    1. 远端 HTTP：在 `functions/api/mcp.ts` 实现 MCP Streamable HTTP（JSON-RPC over POST），鉴权复用现有 API Key（`Authorization: Bearer`），scope 用 `read`/`write`；不引入 OAuth 2.1（先支持 PAT，文档说明）。
    2. 本地 stdio 薄代理：`npx @tagnest/mcp`（或仓库 `packages/mcp/`）把 stdio 转发到远端，兼容不支持远端 MCP 的客户端。**先做 1，2 可选**。
  - 工具集（首版 6 个）：`search_bookmarks(query, limit, scope?)`（复用 `parseSearchQuery`，返回 id/title/url/snippet/tags）、`get_bookmark(id)`（含 note 与正文摘录）、`list_tags`、`list_collections`、`save_bookmark(url, title?, tags?)`（写，需 `write` scope）、`get_highlights(bookmark_id)`（FE-6 后）。
  - 安全：私密书签**默认排除**（MCP 不得返回 `is_private=1` 的条目，除非未来给出显式开关且客户端在受信环境——建议首版一律不开放）；返回中不包含 `content_text` 全文（只给 snippet），避免把整库内容一次性灌给远端模型；速率限制复用现有 APikey 限流。
  - CLI：`tagnest search/find/save/tags` 薄封装（同一套 REST），与 MCP 共用一个 `packages/` 下的客户端。
  - 文档：`docs/MCP-2027.md`（工具列表、权限、隐私边界、与 API Key 的关系），README 增一段"接入 AI 客户端"。
- **对现有功能的影响**：
  - 读路径为主，风险集中在**写工具**（`save_bookmark` 可能被模型批量调用造成重复/滥用）→ 需要幂等（按 URL 归一化去重，重复则返回既有条目）与限流。
  - API Key 现有 `read/write` 两档 scope 是否足够？可能需要新增 `mcp` 或细粒度 scope；改 `apikeys.ts` 的 scope 校验要兼容既有 key（未知 scope 视为无效或按旧口径）。
  - 隐私是核心红线：**MCP 里任何工具都不得触碰私密书签**，且日志里不得记录 query 明文以外的用户内容（与现有日志口径一致）。
  - 无新增数据库；但 `functions/api/mcp.ts` 的请求体是 JSON-RPC，与现有 `onRequest` 校验/错误格式（统一错误体）可能不一致，需要在中间件里做协议适配（MCP 要求 JSON-RPC 错误结构而非 `{error: string}`）。

#### FE-10 中文检索增强（二元切分 / 同义词 / 别名扩展）

- **目标**：解决中文"字对但搜不到、意思对但词不对"的问题。
- **适用场景**：搜"缓存"找不到"快取/缓冲区"；搜"部署"找不到"上线/发布"；2 个字的中文词在 trigram 下回退 LIKE 变慢或漏召回；繁简混用。
- **预期价值**：纯本地、零外部依赖，命中"中文友好"定位；比引入向量检索便宜两个数量级，且立刻改善 FE-2 正文检索的召回质量。
- **实现范围**：
  - 同义词/别名表：用户级 `search_synonyms`（`term, expansion`）或复用现有标签别名/合并（`tags/bulk-merge`、`taxonomy/aliases`）作为查询扩展来源；查询时对每个 token 生成候选（OR 子句），命中高亮仍以原词优先。
  - 中文分词：保留 FTS5 trigram（对 ≥3 字中文与英文都有效），在 <3 字短查询路径上引入**元数据字段内的二元切分匹配**（`bigram` 辅助列或内存过滤），避免全文大字段 LIKE 的线性扫描；替代方案是给正文用 ICU 分词器建第二索引，但 D1 上需确认 FTS5 tokenizer 可用性，**落地前必须实测** `sqlite_master`/`fts5` 支持情况。
  - 繁简归一：查询与索引两侧用轻量映射表（常用字级别）归一，不做全量繁简转换（避免维护成本）。
  - 排序：BM25 权重上调 `title`、`tags`（若可入 FTS）与 `description`，下调 `content_text`，让"标题命中"排在"正文命中"前。
  - 可测：`tests/search-query.test.ts` 增中英混合/同义词用例；搜索质量验收用固定查询集回归（写入 `docs/SEARCH-QUALITY.md` 或测试夹具）。
- **对现有功能的影响**：
  - `parseSearchQuery` 的返回结构与 `db.ts` 的 SQL 组装是共享路径（列表、相似书签、集合智能规则都用），扩展时需保持旧字段语义（`tokens/tags/domains` 不删，只增 `expanded`）。
  - 同义词表是用户数据，导出与备份需包含（`EXPORT-SCHEMA.md` 增小节），否则"换设备丢同义词"。
  - 排序变化会让既有"搜索默认顺序"的断言需要重写（属预期内变更，非回归）。

---

### P2 — 需要先决策（等付费信号或架构定论）

#### FE-11 整页 HTML 归档 + 归档查看器（含 OCR 可选）

- **目标**：即使原站下线，也能在 TagNest 内读到当时的完整页面（可读文本 + 图片 + 样式），而不仅是一张截图。
- **适用场景**：政策/文档/论坛帖被删改后的留证；引用资料需要"当时原文"。
- **预期价值**：补齐"抗 link rot"的最后一块；对标 Linkwarden 的三件套与 Karakeep 的 SingleFile。
- **实现范围**：
  - 抓取端：使用 `SingleFile`（或等价单文件打包）在扩展侧执行（浏览器端有完整 DOM，成本低、质量高），或服务端 Browser Run 渲染后打包（成本高）；首版建议**扩展侧归档、服务端只存**。
  - 存储：R2 新前缀 `snapshots/<user_id>/<bookmark_id>/<ts>.html`；`KEY_PATTERN` 需从"仅 webp"扩展为允许多后缀，且 `GET /api/snapshots/:key` 的响应头要按内容类型区分（`text/html` 需加 `Content-Security-Policy: sandbox` 与 `X-Content-Type-Options` 防同源脚本注入——**这是安全红线**，归档 HTML 不可在执行上下文里直接跑）。
  - 配额与清理：`storage/usage` 计入 HTML 配额；`storage/cleanup` 与快照保留策略联动（按天数/数量淘汰）；`team`/`pro` 档位配额在 `billing` 骨架里预留。
  - 查看器：详情抽屉"归档"标签页，沙箱 iframe（`sandbox` 属性无 `allow-same-origin`）或服务端抽取文本 + 图片代理；OCR（图片/PDF 文字）作为可选子项，只在"用户明确开启且配置了 OCR 服务"时启用，**默认关闭**。
  - 删除路径：`trash/purge` 与 `storage/cleanup` 必须同时清理 R2 对象（既有快照清理逻辑复用）。
- **对现有功能的影响**：
  - **成本**是主因：R2 存储 + 流量；单页 HTML 常 100KB–2MB，量级是截图的 10–50 倍。必须配额化，免费档只给截图。
  - **安全**：归档 HTML 是不可信内容，必须沙箱/净化；不能和主站同源渲染，否则等于把任意站点脚本引进来。
  - 备份：`backup` 的 WebDAV/S3 目标若也要带归档 HTML，体积与耗时显著增加，建议默认不含、可选。
  - 快照现状（webp）保持不变，作为"轻量兜底"存在，两者并存，由用户选择"只截图/截图+HTML"。

#### FE-12 语义 / 混合检索

- **目标**：用自然语言描述找书签（"那篇讲怎么降低首屏等待的中文文章"），并在 FTS 零命中时给出近似结果。
- **适用场景**：记不住关键词；跨语言检索；新用户面对别人导出的大库时找"以前存的某类文章"。
- **预期价值**：2026 年"默认最佳实践"，但不是 TagNest 当前瓶颈（FE-2 + FE-10 已覆盖多数需求）；价值中等偏上，成本与隐私风险最高。
- **实现范围（三选一，需决策）**：
  - **A. 纯启发式**（推荐起点）：标签共现 + 正文词频 + 别名扩展 + 时间衰减，不调用外部 API。零成本、零隐私外泄，但召回有限。
  - **B. 外部 embedding + 向量存 R2/D1**：用用户自配 key（OpenAI/兼容端点）生成向量，存 D1 的 `BLOB` 或 R2；查询时取 top-k 余弦。成本按调用次数；**私密书签一律不参与**（不送外部 API）。
  - **C. Cloudflare Vectorize**：需要额外资源绑定与 embedding 供应商，架构最重、最不像"自托管一键部署"。
  - 混合排序：`score = α·BM25 + β·cosine + γ·recency`，并提供"仅关键词 / 混合"开关；**零命中时明确说"没有找到"**，不做生成式脑补（对齐行业"引用可信/零命中弃权"的工程规范）。
  - 索引维护：书签创建/编辑时异步生成向量（走 `jobs`），避免同步阻塞保存路径；批量回填走 tick。
- **对现有功能的影响**：
  - 隐私边界需重审：正文与笔记会被送到第三方 embedding 服务，`PRIVATE_BOOKMARK_CLAUSE` 必须扩展为"语义索引层同样隔离"；用户的 AI 设置（`ai/settings`）要新增"允许用于语义索引"的开关，默认关。
  - 成本模型：按量计费需在 `billing` 里与现有 AI 积分口径区分（或复用同一积分池并限定配额）。
  - 若采用 B/C，D1 存储与查询延迟需实测；向量与正文存在双写一致性风险（正文改了向量没更新），需以 `content_fetched_at`/版本号做失效判断。
  - 建议节奏：FE-2/FE-10 上线并跑一段时间查询日志后，再决定 A/B/C——**没有日志就不做**。

#### FE-13 团队协作库（workspace 化）

- **目标**：多人共享一个书签库或按集合共享，带角色与审计。
- **适用场景**：3–10 人小组共建行业资料库/竞品库；机构用户。
- **预期价值**：把 `team` plan 从占位变成真能力，是唯一能撑起"席位制收费"的功能；但也是改动面最大的一项。
- **实现范围**：
  - 数据模型：`workspaces`、`memberships(workspace_id, user_id, role)`、`collections.workspace_id`、`bookmarks.workspace_id`（或"个人库 + 共享集合"的混合模型，后者侵入更小）；所有现有查询的 `WHERE user_id = ?` 需要改为"用户可见范围"（本人 + 所属 workspace 共享部分）。
  - 权限：`owner/admin/editor/viewer`；写的冲突策略（字段级 LWW 已有 B-12 的基础可复用）；活动流/审计日志。
  - 分享/邀请：`/s/:slug` 已能做只读，团队版做"成员可写"的邀请链接与邮件邀请（依赖 FE-1 调度做过期清理）。
  - 计费：`billing` 骨架里的 `team` 计划落地（席位计价、成员上限、共享存储配额）。
- **对现有功能的影响**：
  - **全查询改造**是最大风险：`PRIVATE_BOOKMARK_CLAUSE`、`stats`、`search`、`export`、`feeds`、`backup`、`sync` 全部涉及 `user_id`，任何一处漏改都会变成**越权读**。落地前需要先引入"范围解析单点"（`resolveVisibleScope(ctx)`）并做静态检查（grep `user_id =` 的复位清单）。
  - 计费/配额口径变化：存储与 AI 积分要按 workspace 计或按人计，需明确。
  - 数据导出/迁移：成员退出后其创建的书签归属如何处理，需要产品规则（建议归属 workspace 而非个人）。
  - 结论：**除非出现明确付费信号，否则不启动**；即使启动，也应先做"只共享集合（只读/可写）"的最小版本验证需求，而不是一次性 workspace 化全库。

#### FE-11 附带项：OCR / PDF 文字提取（不单独编号）

- 仅在 FE-11 落地后作为可选子项：对"用户上传的 PDF / 图片"做文字抽取，接入已有 `jobs` 队列与 `storage/usage`；默认关闭，不默认接第三方（可选 Workers AI 或用户自配 key）。**不进 P0/P1 排期**。

---

## 7. 建议路线（三个批次）

| 批次 | 内容 | 交付后可用性变化 |
|---|---|---|
| 批次 1（Next） | FE-1 + FE-2 + FE-3 + FE-5 | 书签库第一次能"搜到内容里的话"、背景自动体检与刷新、可导出 Markdown 语料 |
| 批次 2 | FE-4 + FE-6 + FE-9 | 能接住迁移用户、能划重点、能被 AI 客户端读 |
| 批次 3 | FE-7 + FE-8 + FE-10 | 从"库"变"读+用"的工具链；中文检索质量补齐 |
| 待决策 | FE-11（成本）/ FE-12（隐私）/ FE-13（付费信号） | 需各出一页决策记录（ADR）后再排期 |

依赖关系：FE-1 → {FE-3, FE-7, FE-8 的回溯}；FE-2 → {FE-6, FE-7, FE-9 的正文返回}；FE-6 → FE-7 的回顾质量；FE-10 → FE-12（语义排序先有基线）。

---

## 8. 落地时的统一约束（每条都要过）

1. **迁移**：新增迁移编号接 `0029` 之后（当前最大为 `0029`），文件样式与会话一致；禁止改历史迁移。
2. **类型**：`shared/types.ts` 改必同步 `tests/_support/dbMock.ts` 与 `scripts/mock-api.mjs` 夹具，否则后端测试与本地 mock 页面会先挂。
3. **测试**：后端 `tests/**/*.test.ts`（`npm test`），UI `src/**/*.test.tsx`（`npm run test:ui`），两者都跑；搜索/解析类必须补规范测试。
4. **台账**：`docs/backlog.json` 新增条目（`open` 或 `done` 与实际状态一致，证据用 `file`/`grep`/`test`/`absent`），并 `npm run backlog:write` 刷新 `docs/BACKLOG.md`；`npm run backlog:check` 必须通过（`open` 但探针全过会校验失败）。
5. **门禁**：`npm run verify` 全绿（typecheck / lint / test:rules / themes:check / contrast:check / test:ui / build）。
6. **版本**：每批 bump `shared/build.ts` 的 `BUILD_VERSION`（格式 `YYYY-MM-DD-slug`），功能级变更同步 `APP_VERSION`；`/api/health` 会回读 `version`。
7. **发布**：本地 commit → GitHub Data API 推送（跳过 `.github/workflows/`）→ 轮询 CI/Deploy → `curl https://tagnest.pages.dev/api/health` 验证 `build/commit/version`。
8. **文档**：每个功能落 `docs/<CODE>-<日期>.md`（对齐既有命名），并在本文件对应条目回填"已落地 / 未做 / 改了什么"。

---

## 9. 明确不做（与定位冲突或收益不成立）

| 候选 | 不做的理由 |
|---|---|
| 生成式"全库问答"机器人 | 与"引用可信、零命中弃权"冲突；Private 边界难守；先做检索（FE-9/FE-10）而不是答案生成 |
| 内置浏览器的笔记/PDF 阅读器 | 超出范围；扩展与导出已覆盖 |
| 自建飞书/Notion 双向同步 | 集成面是无底洞，靠导出 + MCP 已足够 |
| 把 `team` 做成"多租户 SaaS" | 无付费信号前，全查询改造风险大于收益 |
| 为"默认开启"的 AI 抓取私密书签 | 直接破坏零知识定位，任何档位都不做 |

---

## 10. 参考来源（2026-12 检索）

1. Raindrop.io 官方定价与 Pro 功能页；Stella AI 与 MCP 接入文档；7.0 Beta 说明。
2. Karakeep（原 Hoarder）官方文档与仓库：规则引擎、语义/混合搜索、MCP server、SingleFile 归档、定价页。
3. Linkwarden 官方仓库与定价页：截图/PDF/HTML 三件套、Wayback 提交、协作权限。
4. Readwise Reader 官方功能与定价页：Ghostreader、Daily Review、高亮导入导出。
5. Instapaper Premium 功能说明；Cubox 官方定价与 Pro+AI 能力说明（微信助手、RAG、AI 报告）。
6. Anybox、Diigo、Toby、start.me 官方定价/功能页。
7. 行业综述与用户反馈类文章若干（2025–2026）：MCP 作为"新导出"、link rot 与归档质量、Pocket/Omnivore 停服时间线、书签工具留存问题。

> 定价与配额在落地前需按官方页面复核；本文件涉及的行业性比例数字均来自第三方评测口径，仅用于判断方向，不作为验收指标。
