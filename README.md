# TagNest

> 中文文档 ｜ [English abstract](#english-abstract)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Ftideleap%2Ftagnest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![CI](https://github.com/tideleap/tagnest/actions/workflows/ci.yml/badge.svg)](https://github.com/tideleap/tagnest/actions/workflows/ci.yml)

**TagNest** 是一个「快、键盘优先」的书签管理器，构建在现代 Cloudflare 技术栈之上
（Pages Functions + D1 + R2 + KV）。它把你散落各处的网址、标签页和收藏，整理成一个
可搜索、可标签化、可分享的私人知识库。

---

## 一键部署（推荐）

不想敲命令？点一下按钮，剩下的全自动：

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Ftideleap%2Ftagnest)

三步即可拥有你**自己账户下**的独立实例：

1. **点按钮 → 授权**
   点击上方按钮，用 GitHub / Cloudflare 登录授权。Cloudflare 会**自动 Fork 本仓库**，
   并在你的账户下创建 Pages 项目（构建命令 `npm run build`、输出目录 `dist`、生产分支 `main`）。
2. **填一个 Token（仅此一次）**
   在你 Fork 出的仓库中进入 **Settings → Secrets and variables → Actions → New repository secret**，添加：
   - `CLOUDFLARE_API_TOKEN`：具备 `Cloudflare Pages:Edit`、`D1:Edit`、`R2:Edit`、`Workers KV:Edit` 权限的 API Token
   - `CLOUDFLARE_ACCOUNT_ID`：你的 Cloudflare 账户 ID
3. **运行工作流**
   进入仓库 **Actions → Deploy → Run workflow**。工作流会自动完成：
   - 创建 **D1 数据库** + **R2 存储桶**（网站快照）+ **KV 命名空间**（分享页缓存）
   - 生成强随机 **JWT_SECRET** 并写入 Pages 密钥（已存在则跳过，不会使现有会话失效）
   - 执行数据库迁移（幂等）
   - 构建并发布到生产

完成后站点即上线。脚本会把新的绑定 id 写回 `wrangler.toml` 并提交，因此 Fork 后的仓库
**完全自包含**，后续维护无需回到上游。

> 说明：出于 Cloudflare 的安全模型，创建工作区资源必须有一个授权 Token，所以这一步无法被
> 按钮本身代劳——这是整个流程里**唯一**需要你手动操作的地方。除此之外，环境变量、数据库、
> 构建与发布全部自动化，无需逐项填写设置、无需命令行。

---

## 项目简介

TagNest 是某款书签管理器产品理念的独立清洁室实现（clean-room reimplementation），
从零设计、使用 MIT 许可证，可自由自托管或商用。它面向「重度书签用户」：

- **为搜索而生**：D1/SQLite 的 `fts5` 触发器分词，让中文子串和拉丁文词中匹配都准确可用。
- **键盘优先**：Vim 风格导航、即时命令面板、键集分页，规模再大也顺滑。
- **导入即整理**：Netscape / JSON / CSV / Pocket / Raindrop / Omnivore 多源导入，自动识别来源与字段映射，文件夹自动变标签，重复网址自动去重。
- **导出不锁死**：JSON / HTML / CSV 与 Markdown（Obsidian）包，正文可选。
- **可观测**：每次请求输出结构化日志，关键业务事件可查询，健康检查端点可直接接入监控。

---

## 功能特性

**搜索与整理**
- 中文友好的全文搜索（`fts5` 触发器分词；短于 3 字自动回退 `LIKE`）。
- **正文持久化与页内检索**：可按需抓取并保存网页可读正文（`content_text`，单条上限 20,000 字，SSRF 拦截 + 600KB 抓取上限），正文并入 FTS5 与 `LIKE` 检索；搜索结果返回命中片段 `searchSnippet`。
  - 搜索运算符：`is:favorite` / `is:archived` / `is:inbox` / `is:untagged`、`after:YYYY-MM-DD`、`has:snapshot` / `has:content`；无法识别的取值自动当作普通关键词，保持向后兼容。
  - 端点：`GET|POST /api/bookmarks/:id/content`（读取 / 抓取并保存正文）、`POST /api/bookmarks/content/backfill`（批量回填，默认 8 条、上限 20）。
- 文件夹即标签：导入时把书签文件夹层级转成标签，按归一化 URL（去除 `utm_*`/`gclid` 等追踪参数）去重。
- 多源导入：Netscape HTML、JSON（TagNest / 数组 / `{bookmarks}` / `{items}`）、CSV，并在解析后给出**来源画像**（Pocket / Raindrop / Omnivore / TagNest / 通用）与**字段映射预览**；description / note / 归档状态一并落库，导入前可预览将新增、重复与无效数量。
- 导出：JSON（完整备份，可选附带正文）、HTML、CSV，以及 **Markdown / Obsidian 包**（zip：每条书签一个带 YAML frontmatter 的 `.md`，`index.md` 汇总，正文默认包含）。
- 实时导入进度：大批量导入按批次流式回传进度，页面显示真实进度条。
- 作用域与批量操作：收件箱 / 全部 / 收藏 / 归档 / 回收站，支持批量打标签、软删除、恢复、彻底清除。
- 拖拽排序：手动排列书签顺序，与按时间/标题/访问量排序共存。
- 智能集合（B-8）：在图书馆一键把当前筛选（关键词 / 标签 / 作用域 / 排序）「保存为智能集合」；成员由 `listBookmarks` 实时计算，新匹配的书签即时出现在集合内，无需手动维护。智能集合不可手动增删成员（改用手动集合），详情页展示「实时」徽章与查询摘要。设计见 [`docs/SMART-COLLECTIONS-B8-2026-08-16.md`](docs/SMART-COLLECTIONS-B8-2026-08-16.md)。
- 相似书签推荐（B-9）：打开任一书签，编辑器内展示按相似度排序的「相关书签」面板，点击即跳转到该书签的编辑视图。相似度采用多信号启发式——标签 Jaccard（`0.60`）+ 同域名（`0.25`）+ 标题/描述/笔记文本 Dice（`0.15`）——在候选池内实时打分、确定性可测，契合单用户离线优先、零知识私密的产品定位（不引入向量库 / AI 嵌入）。私密书签不进入候选池，私密源自身也只基于非私密库计算，隐私边界不泄漏。设计见 [`docs/SIMILAR-BOOKMARKS-B9-2026-08-16.md`](docs/SIMILAR-BOOKMARKS-B9-2026-08-16.md)。
- 嵌套标签（B-10）：标签支持层级——在标签页建/改标签时可选「父级」，自动排除自身及其子树以防环；侧栏与标签页点击父标签即按整棵子树过滤书签（复用既有 `?tagIds` OR 过滤，后端零改动）。环检测与私密级联在服务端 `validateTagParent` / `setTagPrivate` 已就位，私密子树不跨隐私边界泄漏。设计见 [`docs/NESTED-TAGS-B10-2026-08-16.md`](docs/NESTED-TAGS-B10-2026-08-16.md)。

**私密书签（零知识加密保险库）**
- 任意书签都能「设为私密」：明文在**浏览器内**用 PBKDF2-SHA256（250k 次迭代）+ AES-256-GCM 加密，服务端只拿到密文，永远不持有密钥、也无法解密。
- 隐私隔离是在 SQL 层强制的，不是靠前端隐藏：`b.is_private = 0` 由 `functions/_lib/db.ts` 的 `PRIVATE_BOOKMARK_CLAUSE` 注入到每一条列表 / 搜索 / 统计 / 分享 / 导出查询；转为私密时同步清空可读列并断开全部标签关联，因此它不会出现在任何标签视图、分享页或导出文件中。
- 专属 `/private` 区域：解锁后才在本地解密渲染；可新增、编辑、移出（还原为普通书签，自动按名称重建标签）或永久删除。锁定只需清空内存中的密钥，刷新页面即自动上锁。
- 密码只用于派生密钥，从不上传；服务端仅保存公开的 salt 与一段验证密文（verifier），因此能校验密码是否正确，却无法恢复密码或内容。详见 [`docs/PRIVATE-VAULT.md`](docs/PRIVATE-VAULT.md)。

**网站实时快照**
- 书签卡片自身即「网站截图」：Grid 视图顶部大图、List/Compact 视图左侧缩略图，无需额外区域。
- 截图优先走 Cloudflare Browser Run（自托管、无第三方），也可接入外部截图 API；二者皆缺时优雅降级到 favicon，不报错。
- 快照按策略留存与自动刷新，过期后前端自动重新抓取。

**后台任务与链接巡检（FE-1 / FE-3）**
- 统一调度骨架：`scheduled_jobs` 台账记录每类任务最近一次运行时间、状态与详情；`POST /api/jobs/tick` 为内部入口，仅接受 `x-scheduler-key`（常量时间比较），未配置 `SCHEDULER_SECRET` 时返回 503 且整体停用。`GET /api/scheduled` 返回当前用户各类任务的最近运行记录，`/api/health` 暴露 `scheduler: configured | unconfigured`。
- 四类到期任务：`feeds`（订阅到期刷新，小时级）、`backup`（按目标 `每日 / 每周` 窗口）、`snapshots`（超过 7 天未更新的快照刷新）、`link_health`（6 小时级链接探测）。Cloudflare Pages Functions 无法直接挂载 cron，由任意外部定时器（Cloudflare Cron Trigger 转发、GitHub Actions 或系统 crontab）周期性 `POST /api/jobs/tick` 驱动。
- 失效链接闭环：探测结果写入书签的 `health_status / health_http / health_checked_at`；健康报告列出失效与存疑链接，整理页可逐条把失效链接移入回收站，存疑链接仅提示、不自动处理。

**AI 整理（两轨引擎）**
- 模型 + 本地启发式规则引擎（始终免费运行）双轨产出标签与摘要，对照你现有标签体系归一化，避免同义标签堆积。
- 每条建议带置信度与来源（`model` / `heuristic` / `taxonomy`），进入可审阅队列，完全可逆；无 API Key 也能用启发式产出。
- **整理即分级**：AI 整理跑完的最后一刻自动执行「三级分组」——按标签把书签归并成 `一级大类 → 二级子类 → 三级具体标签` 的层级树（改写标签 `parent_id`），与标签整理同步完成、无需手动点「自动建组」。未命中分类规则或已位于三级深处的标签保持原状，分组结果完全可逆。
- **按层级审阅**：建议审阅页新增「按层级」视图，按 大类 → 子类 归并同一标签下的书签，支持整类忽略 / 整类应用；侧边栏标签树改为可折叠的三级层级展示，点击叶子标签即筛选对应书签。
- **标签治理**（T1）：AI 整理「体检」页集中治理标签词汇表——疑似重复簇可逐个或**一键全部合并**（单请求批量，避免半途失败），未使用标签支持单个删除或确认后**全部清理**，低频标签（仅 1 个书签）单独列出供合并决策；每次合并写入审计表（`tag_merge_log`，快照标签名），面板底部展示**合并历史**，治理动作全程可追溯。
- **书签三级 ML 分类**（新）：基于朴素贝叶斯 + IDF 重加权的文本分类器（`functions/_lib/ai/classifier.ts`），直接对**书签内容**（标题 / URL / 描述 / 已有标签）做三级归类，而不只是对标签名归类。层级结构在 `taxonomy-ml.ts` 中集中定义（13 个一级大类、各含二级子类、每类配特征词）；分类的输入输出格式、置信度阈值、内容安全隔离与批量稳定性约束如下：
  - **层级结构**：`一级大类 → 二级子类 → 三级具体标签`。三级具体标签取自书签自身的标签或子类名（叶子）。
  - **输入** `BookmarkClassInput`：`{ id, title, url, description?, tags? }`。**输出** `BookmarkClassPrediction`：`{ category, subcategory, suggestedTag, confidence, engine, needsReview, quarantined, reason }`。
  - **置信度阈值**：`confidenceThreshold`（默认 0.5）作为自动归类的门槛；低于阈值落到 `needsReview`（`category`/`subcategory` 置空，不写入层级）。置信度由「胜出类相对亚军类的边际」经 sigmoid 校准，并经 IDF 强化稀有特征、压制通用词（如 `文档`、`教程`），避免被通用词带偏。
  - **内容安全**：命中成人/NSFW 词表的书签直接 `quarantined` 隔离待人工确认，绝不进入生产力三级体系。
  - **批量稳定**：`classifyBatch` 确定性产出（同输入同输出），模型只训练一次并共享于整批；返回聚合统计（按类计数、置信度直方图、`needsReview`/`quarantined` 数量），便于大规模书签处理时核对结果稳定可靠。
  - **API**：`POST /api/ai/classify`，`mode` 可为 `report`（只读报告，默认）/ `apply`（把自动归类的书签挂到其一级/二级标签，幂等）/ `revert`（按确定性重分类删除自动链接，可回滚）。
  - **设计规范**：完整层级表、I/O 字段说明、置信度阈值约束与批量稳定性保证见 [`docs/AI-HIERARCHY.md`](docs/AI-HIERARCHY.md)。
- 支持 OpenAI / Anthropic / Gemini / 任意 OpenAI 兼容 `custom` 端点；密钥以 AES-256-GCM 加密后存储。

**分享与扩展**
- 公开分享页：以短链 `/s/:slug` 发布可筛选的实时书签视图，支持过期时间、主题与边缘缓存；可设置**访问密码**（密码保护的分享绕过边缘缓存，防止跨访客泄露），也可以**整个集合**为范围分享（按集合内顺序展示，与标签模式互斥）。
- 浏览器扩展（Manifest V3）：一键保存当前页或把整个窗口捕获进标签组（Ctrl+Shift+T），通过作用域化的个人 API Key 通信；扩展内建「同步对账」与「双向同步」两个入口，详见 [`docs/SYNC-Y3-B12-2026-08-16.md`](docs/SYNC-Y3-B12-2026-08-16.md)。
- **浏览器书签双向同步（B-12 / Y3）**：TagNest 后端为唯一事实源（hub-and-spoke 星型模型），让浏览器原生书签与书签库保持一致——浏览器增删改回流 TagNest，TagNest 增删改也写回浏览器。增量同步以 `updated_at` 为统一水印（含 `deleted_at` 软删行以传播删除），`lastSyncedAt` + 同步前本地快照作三路合并基线与回滚兜底；合并采用**字段级 LWW**（note / 标签等独立合并，仅同字段并发才覆盖），真正的硬冲突标记 badge 供手动「保留浏览器 / 采用 TagNest」解决；`bookmarks` 权限**按需授权**（对账页点「授权并对账」才弹窗，规避安装即强制弹窗），回写浏览器默认关闭（`upload` 上行优先）以降低隐私面。后端端点：`GET /api/bookmarks/sync-keys`（只读对账）、`GET /api/bookmarks/sync-pull`（增量拉取）、`POST /api/bookmarks/sync-push`（批量推送）。完整协议、冲突策略与隐私评估见 [`docs/SYNC-Y3-B12-2026-08-16.md`](docs/SYNC-Y3-B12-2026-08-16.md)。
- 标签组（Tab groups）：把已有书签策展成有序、带颜色的组，一键重开整组；扩展的「捕获窗口」会一键保存当前窗口标签页为书签，并自动归入一个标签组。

**备份与数据自留（Y2）**
- 自有存储备份：书签库导出包（标准 JSON，含书签 / 集合 / 标签）一键推送到你的 **WebDAV** 或 **S3** 存储；密码 / Secret Key 经 AES-256-GCM 加密保存，列表与详情接口永不返回明文。
- 手动或按频率触发：每个目标可设 `手动 / 每日 / 每周`；「立即备份」按钮即时推送到全部启用目标，推送结果（成功 / 失败、字节数、sha256、错误信息）写入历史可逐条查看。
- 多租户隔离：备份目标与历史严格按 `user_id` 隔离，越权删除返回 404；单个远端失败时只记录该目标错误、不影响其余目标，全部成功返回 200、部分失败返回 207。设计、端点契约与已知限制见 [`docs/BACKUP-Y2-2026-08-16.md`](docs/BACKUP-Y2-2026-08-16.md)。
- **实例间迁移（含快照引用，Y4）**：TagNest→TagNest 迁移复用标准导出包（JSON）即可，无需额外工具——导出端在每条书签上**附带快照引用** `snapshotKey`（最新 R2 快照键，用于卡片预览）与 `snapshotKeys`（保留的全部 R2 键，oldest→newest）；导入端（`POST /api/import`）解析并写回 `snapshot_key` / `snapshot_keys`，使迁入实例保留快照引用。R2 二进制 blob **不随 JSON 包迁移**，迁入后旧快照点开走应用既有 404 回退 / 按需重抓逻辑，避免包膨胀与 R2 跨实例拷贝复杂度。导出字段契约与边界见 [`docs/EXPORT-SCHEMA.md`](docs/EXPORT-SCHEMA.md)。

**账户与安全**
- 认证：WebCrypto PBKDF2-HMAC-SHA256 + HS256 JWT 访问令牌，配合可轮转的 httpOnly 刷新 Cookie。
- 多租户隔离：每条查询按 `user_id` 隔离，越权访问在数据层即被拒绝。
- 个人 API Key：可生成 `read`/`write` 作用域的令牌（仅存 SHA-256 摘要），随时吊销，且不能用于再签发 Key。
- 字段级加密：AI 提供方密钥入库前以 AES-256-GCM 密封，D1 导出不含明文凭据。
- 登录限流：失败登录/注册按 IP 与邮箱限流，抵御暴力破解。
- 注册控制：`DISABLE_SIGNUP` 可关闭公开注册；`ALLOWED_EMAILS` 支持邮箱/域名白名单（`*@corp.dev`）。

**体验**
- 可安装、可离线（PWA）：应用外壳离线可用，静态资源后台刷新；书签 API 永不缓存，避免看到他人会话的陈旧数据。离线时顶部横幅提示，恢复网络自动消失。
- 移动端收集（Web Share Target）：Android 系统分享菜单可直接「分享到 TagNest」，链接进收件箱，分享文字自动存为笔记。
- 仪表盘：登录落地页一览你的书签、标签、最近新增与收藏，以及待整理计数（未标签/已归档/回收站）。
- 统计报告页（A3）：侧边栏「报告」一页看全库画像——规模/收藏/待整理/健康分头条、180 天收藏趋势条形图、标签分布 Top 15、AI 价值加权贡献与采纳率、重复/孤儿标签汇总；纯组合现有统计端点，数据口径与各处 metrics 完全一致。

---

## 技术栈

| 层 | 选型 |
|----|------|
| 前端 | React 18 · TypeScript · Vite 6 · Tailwind CSS v4 · Zustand · TanStack Query / Virtual |
| 后端 | Cloudflare Pages Functions（Workers 运行时）· TypeScript |
| 数据库 | Cloudflare D1（SQLite）+ `fts5` 触发器全文索引 |
| 存储 | Cloudflare R2（网站快照）· KV（分享页边缘缓存）|
| 认证 | WebCrypto PBKDF2 + HMAC-SHA256（JWT）|
| 截图 | Cloudflare Browser Run（或外部截图 API）|
| 测试 | Vitest（后端逻辑单测 + 前端组件测试）|

---

## 目录结构

```
tagnest/
├─ src/                     # React 前端（Vite + TS）
│  ├─ components/           # UI 组件：bookmark / command / layout / organize / tags / ui
│  ├─ pages/                # 路由页面（含 settings）
│  ├─ hooks/queries/        # TanStack Query 数据请求
│  ├─ stores/               # zustand 状态
│  ├─ lib/                  # 工具（API 客户端、类名合并等）
│  ├─ styles/               # 主题（theme.css，明/暗色 token）
│  └─ test/                 # 前端测试辅助
├─ functions/               # Cloudflare Pages Functions（后端）
│  ├─ _lib/                 # 共享后端逻辑：auth / db / snapshots / import / ai …
│  └─ api/                  # 路由处理器：auth / bookmarks / tags / import / export /
│                           #   shares / ai / snapshots / tab-groups / collections / keys / public
├─ migrations/              # D1 schema（0001_init … 0031_content_health，全部幂等）
├─ shared/                  # 前后端共享类型与工具（types.ts / snapshotUrl.ts）
├─ extension/               # 浏览器扩展（Manifest V3），见 extension/README.md
├─ scripts/                 # 部署 / 迁移 / 健康检查 / 基础设施配置
│                           #   deploy.mjs · migrate.mjs · setup-infra.mjs · health-check.mjs …
├─ docs/                    # 设计 / 部署 / 评审文档（BACKLOG.md 等）
├─ public/                  # 静态资源（_headers 安全头、图标、PWA manifest）
├─ tests/                   # Vitest 单测（后端逻辑 + 前端组件）
├─ wrangler.toml           # Pages + D1 / KV / R2 / Browser 绑定
└─ package.json
```

---

## 本地运行

前置条件：Node 22+，`wrangler` 已作为开发依赖安装。

```bash
npm install

# 启动前端（Vite 开发服务器 :5173，并把 /api 代理到 :8788）
npm run dev

# 另开一个终端，本地运行 API + D1（Miniflare）
npm run dev:api

# 把 D1 schema 应用到本地库（幂等）
npm run db:migrate:local

# 后端逻辑单测
npm test

# 前端组件测试
npm run test:ui

# 需求台账：把 docs/backlog.json 里声明状态与代码逐一核对
npm run backlog:check

# 端到端冒烟测试（需先运行 npm run dev:api 于 :8788）
bash scripts/smoke.sh
```

> **本地密钥**：未设置 `JWT_SECRET` 时会回退到一个不安全的开发密钥（并打印警告）。
> 部署前请用 `wrangler pages secret put JWT_SECRET` 设置一个真实密钥。

---

## 部署到 Cloudflare Pages

### 方式一：一键部署（Deploy to Cloudflare 按钮）

见上方「一键部署」小节——Fork、建库、建桶、写密钥、迁移、发布全部自动完成，
只需在 Fork 出的仓库里填一个 `CLOUDFLARE_API_TOKEN` 即可。

### 方式二：手动 / CLI 部署

适合在自己机器上控制发布节奏：

```bash
# 1. 建 D1 库（记下 database id），并写入 wrangler.toml
npm run db:create

# 2. 在 Cloudflare 仪表盘创建 R2 桶 tagnest-media、KV 命名空间 SHARE_CACHE，
#    并把对应 id 填进 wrangler.toml

# 3. 应用远程 schema
npm run db:migrate

# 4. 设置 JWT 密钥
wrangler pages secret put JWT_SECRET

# 5. 质量门禁 + 构建 + 部署（也可 npm run release 自动推送后部署）
npm run deploy
```

`wrangler.toml` 把数据库绑定为 `DB`，并设置 `DISABLE_SIGNUP`（默认 `false`）。
部署完成后建议把 `DISABLE_SIGNUP` 改为 `true` 关闭公开注册；或保留开放、用
`ALLOWED_EMAILS` 做白名单。

### 环境变量与注册控制

`wrangler.toml` 的 `[vars]` 段与 Pages 密钥共同决定运行行为：

| 名称 | 类型 | 说明 |
|------|------|------|
| `JWT_SECRET` | **密钥** | HS256 签名密钥，用 `wrangler pages secret put` 设置，切勿提交。 |
| `DISABLE_SIGNUP` | 变量 | `true` 关闭公开注册；默认 `false`。 |
| `ALLOWED_EMAILS` | 变量 | 逗号分隔的邮箱/域名白名单（`*@corp.dev`）；`DISABLE_SIGNUP=true` 时忽略。 |
| `SNAPSHOT_API_URL` / `SNAPSHOT_API_KEY` | 变量 | 外部截图 API；设置后优先于 Browser Run。 |
| `LOG_LEVEL` | 变量 | 日志最低级别 `debug`→`info`→`warn`→`error`，默认 `info`。 |
| `SCHEDULER_SECRET` | **密钥** | 可选。启用后台任务调度：设置后外部定时器以 `x-scheduler-key` 调用 `POST /api/jobs/tick`；未设置时调度入口返回 503。建议用 `wrangler pages secret put SCHEDULER_SECRET` 设置。 |

---

## 可观测性

- 每次请求输出单行 JSON 日志（前缀 `[tagnest]`），携带 `ts / level / event / rid / props`，
  关键业务事件（`user.signup`、`bookmark.create`、`share.create` 等）可直接用于漏斗分析。
- `GET /api/health` 返回 `{ status, checks: { database, shareCache, auth }, version, build, commit, branch, scheduler, timestamp }`，
  接入你的 uptime 监控，对 `status !== "ok"` 告警即可；`scheduler` 指示后台调度是否已配置。
- 生产部署后工作流会自动做健康检查，失败则回滚到上一个健康提交。

---

## 路线图与需求追踪

每个需求（已实现 / 进行中 / 已放弃 / 受阻）都集中在一个机器可校验的台账：

- [`docs/BACKLOG.md`](./docs/BACKLOG.md) — 完成定义、排序规则与生成的状态表。
- `docs/backlog.json` — 唯一事实来源。
- `npm run backlog:check` — 从仓库重新推导每个状态，若声明与代码不符或在 CI 中失败，
  因此路线图不会与代码悄悄脱节。

---

## 清洁室实现声明

TagNest 是某款书签管理器产品理念的独立清洁室实现（clean-room reimplementation），并非该项目的分支、Fork 或直接复制。我们对两者的全部源代码做了结构化比对，结论如下：

- **无直接源代码关联**：两个仓库相互独立，分别托管在各自的独立仓库中，不存在共享子模块、共享私有包或文件级复制。
- **零文件级重复**：对 308 个 TagNest 源文件与 373 个上游源文件做 SHA-256 内容比对，
  **没有任何内容相同的非空文件**。
- **零残留引用**：在 `src/`、`functions/`、`shared/`、`migrations/` 中检索，未发现任何指向该上游项目的残留引用（命中数 **0**）；早期提交（`b1c3323`）已主动清除所有上游相关字面值。
- **仅存间接（概念 / 架构）渊源**：两者都基于同一套公开、标准的 Cloudflare Pages 技术栈
  （Pages Functions + D1 + R2 + KV + React + Vite + Tailwind v4），并沿用类似的模块划分
  （如 `functions/_lib` 对应 `functions/lib`、`shared/types.ts`）。但同一用途的实现方式完全不同
——例如敏感凭证保护：TagNest 将 AI 提供方密钥以 AES-256-GCM（HKDF 派生密钥）密封后再入库，
  用户密码则独立使用 PBKDF2-HMAC-SHA256 派生；两种机制在用途与实现层均独立设计。

> TagNest 不复用任何上游项目的源码、素材、文案或布局，以独立的 **MIT** 许可证发布，
> 可自由自托管或商用。完整合规分析与许可证对比见 [`COMPLIANCE.md`](./COMPLIANCE.md) 与
> [`docs/COMPLIANCE-REVIEW-2026-08-02.md`](./docs/COMPLIANCE-REVIEW-2026-08-02.md)。

---

## 优化变更记录

- **2027-01-01 · P1 整理批次（FE-8 / FE-12 … FE-14，应用版本 1.3.0）** — 聚焦整理、标签与分类的自动化与可纠错性，落地记录见 [`docs/P1-ORGANIZE-2027.md`](docs/P1-ORGANIZE-2027.md)。
  - **FE-8 自动规则引擎**：迁移 `0032_rules.sql`；五类条件（域名/URL 前缀/标题/已有标签/来源）× 动作（加标签/入集合/归档/收藏），创建/编辑/删除、试运行、全库应用与撤销；manual / import / sync-push / feed 四条路径自动触发；设置页新增「自动规则」面板。
  - **FE-12 全库重分类正文桥接**：持久化正文（`content_text`）作为分类输入的 `pageExcerpt`（500 字），分类轨道提供「抓取缺失正文」向导循环回填。
  - **FE-13 分类一键纠正**：分类建议卡片支持「改判」为指定路径，写入 placement 并记 `modified` 反馈（越用越准）；建议行同步为用户实际选择；队列支持「只看待定」（低于 80% 置信度）过滤。
  - **FE-14 标签治理**：`ensureTags` 导入期经 `tags.aliases` + 归一化键折叠近似拼写（"frontend" → 已有「前端」）；新增每周 `tag_governance` 调度任务，产出合并/清理候选摘要写入 `scheduled_jobs` 台账。
  - **验证**：后端 113 文件 / 1365 用例、前端 33 文件 / 231 用例、`npm run verify` 全绿；需求台账新增 4 项至 127 项 / 待办 0。
- **2027-01-01 · P0 功能批次（FE-1 … FE-5，应用版本 1.2.0）** — 依据 [`docs/FEATURE-GAP-2027.md`](docs/FEATURE-GAP-2027.md) 的 P0 清单逐项落地，落地记录见 [`docs/P0-FE1-FE5-2027.md`](docs/P0-FE1-FE5-2027.md)。
  - **FE-1 统一调度骨架**：迁移 `0030_scheduler.sql` 新增 `scheduled_jobs` 台账；`functions/_lib/scheduler.ts` 统一 `feeds / backup / snapshots / link_health` 四类到期任务，`POST /api/jobs/tick`（`x-scheduler-key` 常量时间鉴权）+ `GET /api/scheduled` 查询。
  - **FE-2 正文持久化与检索**：迁移 `0031_content_health.sql` 增加 `content_text` 等健康列并以正文重建 FTS5；新增正文抓取/读取/回填端点；搜索支持 `is:` / `after:` / `has:` 运算符与命中片段。
  - **FE-3 失效链接巡检闭环**：探测结果落库；健康报告返回失效/存疑列表；整理页可逐条把失效链接移入回收站。
  - **FE-4 迁移导入适配**：识别 Pocket / Raindrop / Omnivore / TagNest 画像并展示字段映射；`description / note / is_archived` 一并导入。
  - **FE-5 Markdown / Obsidian 导出包**：`format=md` 输出 zip（frontmatter + 可选正文 + `index.md`），设置页与导入页均可触发。
  - **验证**：后端 110 文件 / 1332 用例、前端 33 文件 / 231 用例、`npm run verify` 全绿；需求台账新增 FE-1…FE-5 五项至 123 项。
- **2026-08-09 · 源代码关联审计与仓库整理**
  - 全量比对 TagNest 与上游项目源码：确认**无直接源代码关联**，仅存间接的清洁室概念 / 架构渊源。
  - 验证并确认代码库与上游**零耦合**（无共享模块、无私有依赖、无残留字面值），无需额外解耦改造。
  - 清理仓库根目录遗留的构建 / 调试产物（`*.log`、`parser.bundle.mjs`、`_tmp_test_parser.mjs` 等），
    统一目录结构，保持工作区整洁（均已被 `.gitignore` 忽略，不进入版本库）。
  - 完善本文档：新增「清洁室实现声明」专节，明确清洁室声明与比对证据；优化结构描述与关系标注，
    确保文档与代码状态一致。

---

## English abstract

**TagNest** is a fast, keyboard-first bookmark manager built on a modern Cloudflare stack
(Pages Functions + D1 + R2 + KV) with a React/TypeScript front end. It features Chinese-friendly
full-text search (`fts5` trigram), folder-to-tag import with URL de-duplication, live import
progress, multi-tenant isolation, scoped personal API keys, field-level AES-256-GCM encryption,
AI tagging (two-track: model + heuristic, fully reversible), public share pages, a Manifest V3
browser extension with bidirectional browser-bookmark sync (B-12: hub-and-spoke incremental
sync-pull / sync-push over a watermark, field-level LWW, pre-sync snapshot rollback), live
website snapshots, and an offline-capable PWA.

**One-click deploy:** click the *Deploy to Cloudflare* button to fork the repo and create a Pages
project, add a `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` secret once, then run the
`Deploy` workflow — it provisions D1/R2/KV, generates `JWT_SECRET`, runs migrations, and publishes.
No dashboard form-filling, no CLI.

Local dev: `npm install && npm run dev` (front end) + `npm run dev:api` (Miniflare) +
`npm run db:migrate:local`. See the Chinese sections above for full details.
