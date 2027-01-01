# 自动整理方案 v3：确定性分类 + 主题标签 + 去重 + 浏览器同步闭环

> 2027-01-01 立项。目标：用户导入凌乱书签后，**无需先配置模型、无需逐条确认**，
> 系统即可自动识别主题、去重、归类并生成清晰层级与标签结构，结果可直接同步回浏览器书签栏，
> 且浏览器侧分类保持清楚、准确、可维护。

---

## 1. 现状诊断（可复现的根因）

基于 `functions/_lib/ai/engine.ts`、`shared/categoryScheme.ts`、`functions/api/import/commit.ts`、
`functions/api/bookmarks/sync-push.ts`、`extension/bg/sync-engine.js` 与 `extension/bg/reconcile.js` 全量审查：

| # | 根因 | 证据 | 后果 |
| --- | --- | --- | --- |
| R1 | **分类完全依赖模型，无确定性兜底** | `engine.ts:1361` 模型未出结果 → `FALLBACK_DOMAIN='其他'`；`engine.ts:1421` 直接落 `未分类 > 站点`；`categoryScheme.ts` 只有别名表、无域名/关键词规则 | 未配置模型或模型失败时 **100% 未分类**；常见站点每次都要调模型 |
| R2 | **同一站点被模型拆散** | `engine.ts:1362` `buildCategoryPath(pickedDomain, url)` 的领域来自模型每条独立判断 | 两个 github.com 书签可能分别落到 `开发技术 > GitHub` 与 `人工智能 > GitHub`，与方案 v2 文档「同一站点落在同一文件夹」的承诺矛盾 |
| R3 | **自动应用默认关闭，分类建议不落库** | `config.ts:56 DEFAULT_THRESHOLD=1`；`store.ts:1495 autoApplyCategories` 在 `threshold>=1` 时返回 0；`commit.ts` 不触发整理 | 即使模型分类成功，建议只停在 `tag_suggestions`，`bookmark_primary_category` 为空 → `/api/category/tree?format=writeback` 与 `/api/bookmarks/sync-pull` 均不返回这些书签 → **浏览器看不到任何分类** |
| R4 | **浏览器杂乱目录反向污染并永久保护** | `sync-push.ts:301 applyBrowserFolderPlacement` 把浏览器任意路径原样写成 `source='browser_folder'`；`store.ts:1069 resolveCategorizeScope` 默认跳过此类书签 | 上传一次「收藏夹栏 > 临时 > 未命名」就把杂乱目录固化到云端且豁免 AI 重分类，自动整理永远修不了 |
| R5 | **去重仅覆盖 URL 规范化，缺少近重复** | `urlkey.ts` 已处理跟踪参数/协议/尾斜杠/参数序，但未处理 `m./amp.` 子域、`index.html` 与同站同标题变体；`import/commit.ts` 只按 `urlKey` 比对 | 移动版/打印版/分享版重复书签残留 |
| R6 | **主题标签与分类树割裂** | 分类是 `[领域, 站点]` 单主分类；tagging 轨道独立产出散标签，二者不互相印证 | 浏览器层级只有站点名，看不出「React 教程」「LLM 应用」「面试」这类主题 |

## 2. 同类产品做法与取舍

参考 `docs/FEATURE-GAP-2027.md` 竞品矩阵（Raindrop.io / Karakeep / Linkwarden / Cubox / Readwise Reader）：

- **少量稳定顶级文件夹 + 主题标签双轨**（Raindrop Collections+Tags、Linkwarden Collections+Labels、Cubox 文件夹+标签）：
  文件夹负责「放哪儿」，标签负责「是什么主题」，避免用三级目录表达主题导致树爆炸。
- **确定性规则优先于模型**（Karakeep 规则引擎）：域名/关键词规则零成本、可解释、可复现，模型只做语义精修，不做覆盖率闸门。
- **导入即整理**（Cubox / Raindrop 剪藏流程）：书签落库时就进入分类与去重，而不是等用户手动跑一次 AI。
- **浏览器书签栏式扁平验证**（tag scheme v2 已确立）：硬限制深度 ≤ 2，杜绝单条书签的末级文件夹。

## 3. 方案 v3 架构

### 3.1 新增共享规则层 `shared/classificationRules.ts`

框架无关，Functions / 前端 / 测试共用：

1. **`SITE_DOMAIN_RULES`**：按主机名（精确 + 最长后缀匹配）把常见站点固定到一个受控领域，
   例：`github.com → 开发技术`、`huggingface.co → 人工智能`、`figma.com → 设计创意`、
   `notion.so / feishu.cn → 效率办公`、`bilibili.com / youtube.com → 影音娱乐`、
   `taobao.com / jd.com → 生活消费`、`12306.cn / ctrip.com → 出行地图`。
   **站点一致性不变量**：同一站点（同域或子域）始终映射到同一领域，模型不得推翻。
2. **`TOPIC_KEYWORD_RULES`**：中英双语加权关键词 → 领域（含 URL path 片段），
   例 `react|vue|typescript|kubernetes|api|源码 → 开发技术`，`llm|prompt|diffusion|论文 → 人工智能`，
   `简历|面试|招聘|offer → 工作职业`，`基金|股票|报销|税 → 金融理财`。
   按得分与次优分的差值计算置信度；无命中时不强判，交给站点规则或 `其他`。
3. **`TOPIC_TAG_RULES`**：主题标签词典（如 `React`、`Python`、`AI 编程`、`设计系统`、`产品管理`、
   `面试求职`、`理财`、`旅行攻略` 等），从标题/描述/URL 提取 ≤3 个主题标签。
4. **`classifyBookmarkDeterministic(input)`**：返回 `{ domain, confidence, reason, source, topicTags }`：
   - 站点规则 > 关键词规则 > 文件夹名（导入路径）规则 > `其他`（低置信度，仍为合法领域，**永不返回 `未分类`**）；
   - 成人隔离沿用既有 `looksAdult` → `成人内容`；
   - `reason` 说明命中依据（如「站点规则：github.com → 开发技术」），满足可解释性。
5. **`planHierarchy(classifications)`**：按 `(domain, site)` 分桶；仅当某站点桶内书签数
   ≥ `MIN_SITE_FOLDER_SIZE = 2` 时生成二级 `[领域, 站点]` 文件夹，否则直接归入 `[领域]`，
   并把站点名作为 `站点:XXX` 标签保留。结果深度恒 ≤ 2，无单书签空壳目录。

### 3.2 新增自动整理服务 `functions/_lib/auto-organize.ts`

- `organizeBookmarks(env, userId, opts)` 端到端流水线：
  1. **去重**：按增强 `urlKey` + 近重复键（同 host + 规范化标题）合并到已有书签（合并标签、不新增行），返回 `duplicatesMerged`。
  2. **确定性分类**：对每条活书签调用 `classifyBookmarkDeterministic`，得到 domain / reason / confidence / topicTags。
  3. **模型精修（可选）**：若已配置模型且 bookmark 无 `browser_folder` 手工保护，按批调用既有 `categorizeBookmarks`；
     仅当模型领域与站点规则一致（或无站点规则）且置信度 ≥ 阈值时采纳模型领域；否则保留确定性结果。模型失败绝不影响覆盖率。
  4. **落地层级**：通过 `ensureCategoryPath` 物化 `planHierarchy` 的文件夹，写 `bookmark_primary_category`
     （source=`auto` / `auto_model`，status=`accepted`），仅在实际变更时写并 `bumpBookmarksUpdatedAt`。
  5. **落地主题标签**：`ensureTags` + `setBookmarkTags`（保留用户已有标签，仅追加主题标签，≤3 条/书签）。
  6. **报告**：`{ scanned, classified, uncategorized, otherCount, duplicatesMerged, foldersCreated, tagsAdded, siteConsistency, syncReady }`。
- **幂等**：重复执行不产生重复书签、重复文件夹或重复标签，不覆盖 `source='browser_folder'` 手工分类。

### 3.3 触发点与同步闭环

- **导入即整理**：`POST /api/import/commit` 接受 `autoOrganize !== false`（默认开），在写批次完成后
  best-effort 调用 `organizeBookmarks`（限本次导入的 ids，包含与既有库的去重）。
- **一键整理**：`POST /api/organize/auto`（body 可含 `ids`/`target`，默认全部未分类/低质分类书签），
  设置页/整理页/导入页提供显式入口。
- **浏览器同步一致性**：
  - `sync-push.ts` 的 `applyBrowserFolderPlacement` 先经 `stripFolderWrappers` + `normalizeCategoryPath` +
    `canonicalDomain` 清洗；仅当清洗后路径属于受控领域或用户既有合法分类时才写 `browser_folder` 保护，
    杂乱目录不进入分类树、不阻断自动整理。
  - 所有自动分类写入都 `bumpBookmarksUpdatedAt` → `/api/bookmarks/sync-pull` 增量下发 `categoryPath`；
    `/api/category/tree?format=writeback` 全量下发相同路径；扩展 `planSync(two-way)` 与
    `planCategoryBuild` 据此把书签移动到浏览器 managed 文件夹，重复运行收敛到零操作。
- **去重同步**：`urlKey` 规则同步到 `extension/bg/sync-diff.js`（已有 parity 测试守护）。

## 4. 验收指标（端到端评测 `tests/auto-organize-eval.test.ts`）

用 ≥100 条仿真凌乱书签（中英混杂、跟踪参数、移动/AMP 重复、无描述、杂乱导入文件夹、
多主题、成人隔离、短链）实测：

| 指标 | 目标 |
| --- | --- |
| 覆盖率（有受控领域主分类 / 非成人书签） | **≥ 98%**（`uncategorized = 0`，`未分类` 桶不再出现） |
| `其他` 占比 | **≤ 10%** |
| 站点一致性（同 site 的 domain 唯一） | **100%** |
| 重复率（去重后同 urlKey / 近重复） | **0%** |
| 层级深度 / 单书签站点文件夹 | **≤ 2 / 0** |
| 主题标签覆盖率（≥1 个主题标签） | **≥ 70%** |
| 同步一致性（writeback 与 sync-pull 路径相同、每条分类书签均出现） | **100%** |
| 幂等性（二次整理与二次浏览器计划无新增/移动） | **100%** |
