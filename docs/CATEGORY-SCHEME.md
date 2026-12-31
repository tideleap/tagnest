# TagNest 分类方案 v2：浏览器书签式的两级分类

> 状态：2026-12-31 落地（`CATEGORIZE_PROMPT_VERSION = '2026-12-31'`，`BUILD_VERSION = '2026-12-31-category-v2'`）
>
> 单一事实源：`shared/categoryScheme.ts`（规则）、`shared/categoryExport.ts`（导出序列化）、`functions/_lib/category-transfer.ts`（导入/导出/整理）。

## 1. 为什么要改

第一代 AI 分类让模型自由输出 1–3 级路径（`领域 > 子类别 > 站点`）。模型按批次并行运行、各自读取当时的「已有分类树」，由此产生了三类问题：

| 现象 | 根因 |
| --- | --- |
| **内容错乱** | 同一站点被拆到不同分支；父子节点并非真实嵌套；旧路径与新路径并存 |
| **分类不精确** | 每个批次各自发明一级分类（开发技术 / 开发 / 编程 / 技术…），语义重叠、越分越碎 |
| **层级过多** | 三级路径 + 大量只含 1 条书签的末级文件夹，找不到东西 |

浏览器书签栏用更简单的结构解决了同一个问题：**少量稳定的顶级文件夹，每个里面按站点分文件夹**。v2 即按此改造。

## 2. 分类方案

### 2.1 固定两级：`领域 > 站点`

```
书签栏
└─ 开发技术
   ├─ GitHub
   ├─ React
   └─ MDN
└─ 设计创意
   └─ Figma
└─ 未分类            ← 兜底桶（不是真实领域）
   └─ 某站点
```

- **第一级「领域」**：只能是受控词表 `CATEGORY_DOMAINS` 中的 13 个之一，模型**只**负责从词表里选一个，原样输出。`其他` 是**最后选择**（仅当标题/网址/描述完全看不出领域时），信息不足但能判断方向时应选最接近领域并降低 confidence；模型输出的注释/同义写法（如「开发技术（编程）」「AI工具」）由 `resolveModelDomain` 宽松归并，真正无法映射才落 `其他`。
- **第二级「站点」**：由书签 URL 经 `canonicalSiteLabel` **确定性派生**（`github.com → GitHub`、`ditu.amap.com → 高德地图`、`mp.weixin.qq.com → 微信公众号`），不交给模型起名。同一站点的所有书签无论在哪一批、哪个分片、重跑多少次都会落在同一文件夹。
- **深度硬上限**：`MAX_CATEGORY_DEPTH = 2`。不存在第三级。
- **无域名（hostless）书签**：只有一级 `[领域]`；站点名与领域同名时也只保留一级（不产生 `X > X`）。
- **特殊桶**：
  - `未分类`：不进入领域词表。模型不可用 / 解析失败 / 置信度低于下限时的兜底，落在 `未分类 > 站点`；审核队列里恒带 `needsReview: true`，统计口径 `uncategorized = (path[0] === '未分类')`。
  - `成人内容`：确定性隔离桶，永不送模型（沿用既有策略），单级路径 `[成人内容]`。

### 2.2 受控领域词表（13 个）

| 领域 | 说明 | 旧称/别名（归并到该领域） |
| --- | --- | --- |
| 开发技术 | 编程、框架、代码托管、技术文档、开发者社区 | 编程开发、编程、开发、开发与运维、软件开发、技术、研发、技术开发、代码、开发者、前端、后端、移动开发、运维开发 |
| 人工智能 | AI 产品、机器学习、深度学习、大模型、论文与数据集 | AI、机器学习、深度学习、大模型、数据科学、LLM、人工智能与数据 |
| 设计创意 | UI/UX、平面、品牌、素材与灵感 | 设计、创意、UI设计、UX设计、平面设计、视觉设计、设计工具、素材 |
| 云服务与运维 | 云厂商、服务器、DevOps、网络与基础设施 | 云服务、云计算、运维、服务器、云原生、基础设施、DevOps、网络、托管平台、域名 |
| 效率办公 | 文档、笔记、协作、办公与通用在线工具 | 效率、办公、办公工具、效率工具、在线工具、工具、笔记、文档、协作、生产力、在线文档 |
| 学习成长 | 课程、教程、学术论文、考试与知识库 | 学习、教育、课程、教程、学术、论文、考试、知识、百科 |
| 阅读资讯 | 新闻、博客、社区、专栏与内容媒体 | 阅读、资讯、新闻、博客、社区、媒体、内容、论坛 |
| 影音娱乐 | 视频、音乐、电影、游戏、动漫与体育 | 影音、娱乐、音乐、视频、电影、游戏、动漫、体育、影视 |
| 生活消费 | 购物、美食、健康、家居与日常服务 | 生活、购物、消费、美食、健康、家居、时尚、母婴、医疗 |
| 出行地图 | 地图、导航、旅行、酒店与交通 | 出行、旅行、旅游、地图、导航、地理、交通、酒店、机票 |
| 金融理财 | 银行、证券、基金、保险与支付 | 金融、理财、投资、财经、股票、基金、保险、支付、证券 |
| 工作职业 | 求职、招聘、职场、简历与副业 | 工作、职业、求职、招聘、简历、职场、人脉、副业 |
| 其他 | 无法归入以上领域的书签 | 综合、杂项、未归类、其它 |

命名规则：

- 领域名**全局唯一**（`idx_tags_user_name(user_id, name COLLATE NOCASE)` 既有的数据库约束不变）；匹配时 NFKC + 去空白/标点 + 小写（`folderKey`），再查表（原名与全部别名）。
- 文件夹名统一 `cleanFolderName`：去首尾空白、合并连续空白、截断到 24 字（`MAX_FOLDER_NAME_LENGTH`）。
- `canonicalDomain` 只对**已知**领域与别名做精确归并；未知的旧一级名（如「量子计算」）在**导出/导入/整理**中原样保留（避免悄悄把用户自建分类并掉）。AI 引擎改用 `resolveModelDomain`（先精确、去括号注释后再精确、再按最长别名做前缀/包含匹配），仍无法识别才落 `其他`。

### 2.3 站点名（第二级）规则

- `shared/siteLabel.ts` 的 `canonicalSiteLabel(url)` 是唯一入口，后端（AI 引擎、导入导出）与前端（导出标题兜底）共用：
  1. 主机名精确命中 `KNOWN_BRANDS`；
  2. 否则按**最长后缀**匹配子域（`weread.qq.com → 微信读书` 优先于 `qq.com → QQ`，`mp.weixin.qq.com → 微信公众号`）；
  3. 否则取可注册二级标签并首字母大写（`example.com → Example`，公共后缀感知：`bbc.co.uk → Bbc`）。
- 返回「未命名站点」视为无站点（`siteFolderName → null`）。
- v2 在 `KNOWN_BRANDS` 中补充了常见中文服务：微信公众号、微信、腾讯文档、微信读书、QQ、飞书、语雀、石墨文档、钉钉、淘宝、天猫、京东、小红书、抖音、微博、豆瓣、快手、美团、大众点评、饿了么、携程、铁路12306、维基百科、百度百科。

### 2.4 AI 提示与引擎

- `buildCategorizePrompt`（`functions/_lib/ai/prompt.ts`）：
  - 不再注入用户的「已有分类树」（它是跨批次漂移的主要来源），改为注入固定的 13 领域词表及描述；
  - 输出 schema：`{"results":[{"i":1,"domain":"开发技术","confidence":0.9,"reason":"不超过24字的理由","needsReview":false}]}`；
  - 模型只输出 `i / domain / confidence / reason / needsReview`；提示里明确「第二级站点由系统按网址自动生成，不要输出」。
  - `CATEGORIZE_PROMPT_VERSION` 从 `2026-08-30` 升为 `2026-12-31.2`：缓存键 `ai:cat:<version>:<model>:<sha256>` 随之整体失效，旧版缓存（含过度选择 `其他` 的答案）不会与新结果混用。
  - 提示词明确「`其他` 是最后选择，不是默认项」并补充常见站点类型示例（知乎/B 站/Notion 等），减少模型因信息少而默认选 `其他`。
  - 旧格式（`path` 数组、`{category, subcategory}`、`"A > B"` 折叠串）在解析层仍兼容（便于回放历史缓存与漂移模型输出）。
- 引擎（`functions/_lib/ai/engine.ts`）：
  - 模型原始输出（原始领域/旧路径）进缓存，路径推导在结果阶段**统一**进行，缓存命中和新调用走同一条路；
  - `pickedDomain = resolveModelDomain(modelParsed.path[0]) ?? '其他'`，再 `buildCategoryPath(pickedDomain, url)` 得到 `[领域, 站点]`；
  - `resolveCanonicalPlacement(path, vocab)`：只做「按名解析 + 截断到两级」，**不再**做父链一致性校验（站点文件夹是 URL 派生的，允许复用已有同名节点）；
  - 新站点文件夹不再强制 `needsReview`（浏览器书签式结构里这是常态）；只有模型自带 `needsReview: true` 或走兜底路径时才进人工确认；
  - 兜底路径：`未分类 > 站点`（无站点则 `未分类`），`source: 'fallback'`、`needsReview: true`。

## 3. 数据组织格式

分类**不是**存一段路径字符串，而是既有的两张表 + 一条铁律「路径永不落库，由 `parent_id` 向上推导」：

```
tags                      bookmark_primary_category
─────                     ──────────────────────────
id            PK          bookmark_id  PK (一书签一主分类)
user_id                   tag_id       → tags.id（路径末级节点）
name          (全局唯一)   confidence   REAL | NULL（import/manual 为 NULL）
parent_id     → tags.id   source       'ai' | 'manual' | 'browser_folder' | 'import'
...                       job_id       ai 任务可撤销依据
                          status       'accepted'
                          decided_at / updated_at
```

- `categoryPath` = 从 `bookmark_primary_category.tag_id` 沿 `tags.parent_id` 向上走（`deriveCategoryPaths`），最多两级；因此「树」与「路径」不可能不一致。
- 主分类与辅助标签（`bookmark_tags`）互不影响：分类是「位置」而不是「标签」。
- 主分类写入会 bump `bookmarks.updated_at`，使变更进入 sync-pull 增量流（多端一致）。

### 存量旧数据修复策略

| 场景 | 处理 |
| --- | --- |
| 导出/导入遇到旧三级路径 | `normalizeCategoryPath` 折叠为 `[规范领域, 最深层]`；折叠前路径记录在结构化导出的 `originalPath`，**不丢信息** |
| 旧 `未分类 > 站点` | 归一为未分类桶（导出 `categoryPath: null` / HTML 归入「未分类」文件夹） |
| 旧领域别名（开发/在线工具/…） | 归并到规范领域名 |
| 旧路径节点挂在非规范父级下 | `ensureCategoryPath(s)` 命中同名节点后**重挂** `parent_id` 到规范父级（`reparented` 计数） |
| 存量 placements 仍指向旧路径 | `POST /api/category/normalize` 原地重指向：折叠路径 → 建/复用规范节点 → 更新 `tag_id`；幂等（第二次 `updated: 0`） |
| 旧中间节点 | 不删除（可能仍被 `bookmark_tags` 使用）；整理后为空文件夹保留，可另行清理 |

未纳入本轮：旧空文件夹的自动回收（删除标签会影响标签/集合引用，需要单独设计）、前端分类树对 >2 级历史的删除入口。

## 4. 导出数据结构

### 4.1 结构化 JSON：`GET /api/category/export?format=json`

响应头 `Content-Type: application/json; charset=utf-8`、`Content-Disposition: attachment; filename="tagnest-categories-YYYY-MM-DD.json"`、`Cache-Control: no-store`。

```json
{
  "application": "TagNest",
  "format": "tagnest-category-tree",
  "version": 2,
  "exportedAt": "2026-12-31T02:00:00.000Z",
  "scheme": {
    "maxDepth": 2,
    "domains": ["开发技术", "人工智能", "设计创意", "云服务与运维", "效率办公", "学习成长", "阅读资讯", "影音娱乐", "生活消费", "出行地图", "金融理财", "工作职业", "其他"],
    "uncategorized": "未分类"
  },
  "stats": { "total": 128, "categorized": 120, "uncategorized": 8, "folders": 34 },
  "folders": [
    {
      "name": "开发技术",
      "path": ["开发技术"],
      "count": 40,
      "children": [
        { "name": "GitHub", "path": ["开发技术", "GitHub"], "count": 12, "children": [] }
      ]
    }
  ],
  "bookmarks": [
    {
      "id": "b_abc",
      "url": "https://github.com/foo/bar",
      "title": "foo/bar",
      "categoryPath": ["开发技术", "GitHub"],
      "createdAt": 1767225600
    },
    {
      "id": "b_legacy",
      "url": "https://react.dev/learn",
      "title": "React 文档",
      "categoryPath": ["开发技术", "React"],
      "originalPath": ["开发", "前端开发", "React"],
      "createdAt": 1767225600
    },
    {
      "id": "b_uncat",
      "url": "https://example.com/x",
      "title": "X",
      "categoryPath": null
    }
  ]
}
```

字段语义：

| 字段 | 说明 |
| --- | --- |
| `application` / `format` / `version` | 固定标识与版本；`format === "tagnest-category-tree"` 让导入端识别为 TagNest 结构化导出 |
| `exportedAt` | 导出时刻 ISO 字符串 |
| `scheme.maxDepth / domains / uncategorized` | 方案元数据（两级、13 个受控领域、未分类桶名） |
| `stats` | `total` 全部书签（= `bookmarks.length`）；`categorized + uncategorized = total`；`folders` 文件夹节点总数 |
| `folders[]` | 由规范化后的 `categoryPath` 聚合的文件夹树；`count` 为子树书签数；兄弟按 `count` 降序、再按中文拼音排序 |
| `bookmarks[].id` | 导出端的书签 id（导入时**不**用 id 匹配，见下） |
| `bookmarks[].categoryPath` | 规范两级路径；`null` = 未分类 |
| `bookmarks[].originalPath` | 仅当存量路径被折叠/改写时出现，保留原路径用于审计与无损再导入 |
| `bookmarks[].createdAt` | Unix 秒（可选） |

导出覆盖**全部**存活且非私密的书签（含未分类），私密书签/带私密标签的书签由 `PRIVATE_BOOKMARK_CLAUSE` 排除，永不进入导出。

### 4.2 浏览器书签 HTML：`GET /api/category/export?format=html`

Netscape Bookmark File Format（Chrome / Edge / Firefox / Safari 通用）：

```
书签栏 (PERSONAL_TOOLBAR_FOLDER="true")
└─ ✨ AI 整理 2026/12/31 10:00:00        ← 每次导出独立的会话文件夹
   ├─ 开发技术
   │  ├─ GitHub
   │  │  └─ <A HREF="…" ADD_DATE="…">标题</A>
   │  └─ React
   └─ 未分类                              ← categoryPath === null 的兄弟桶
```

- 每个文件夹的 `<DL>` 都正确闭合（可被浏览器与 TagNest 自己的解析器无损回读）。
- 标题为空 / 占位（首页、Home）/ 纯域名的书签显示为「首页 | 友好品牌名」（如 `首页 | 高德地图`）。
- 浏览器原生导入会落到「其他书签」根；把 `书签栏 › 会话文件夹` 拖到书签栏即可。
- 客户端（`src/lib/category-export.ts` → `shared/categoryExport.ts`）与服务端端点共用同一套序列化函数，字节级一致。

## 5. 导入数据结构

### 5.1 `POST /api/category/import`

请求体：

```json
{ "content": "<文件全文>", "filename": "tagnest-categories-2026-12-31.json" }
```

- `content` 必填，字符串，上限 `MAX_CATEGORY_IMPORT_CHARS = 8 MiB`（超出 413）；`filename` 可选，用于判定格式（`.json` / `.html` / `.htm` / `.csv` / `.tsv`）。
- 支持的三种输入：
  1. **TagNest 结构化导出**（`format === "tagnest-category-tree"`）；
  2. **通用 JSON**：数组或 `{bookmarks:[…]}` / `{items:[…]}`，每项 `url` + `folder` / `folderPath` / `collection` / `category` / `categoryPath`（数组或 `>`、`/`、`|` 分隔的字符串）；
  3. **Netscape HTML / CSV**（`category` 列）：任意浏览器书签导出或表格。
- 每条记录的文件夹路径依次经过：`stripFolderWrappers`（去掉开头的 `书签栏` / `收藏夹栏` / `Bookmarks bar` / `导入的书签` 等外壳与任意位置的 `✨ AI 整理 …` 会话文件夹）→ `normalizeCategoryPath`（折叠到两级、别名归并、`未分类` → 未分类桶）。

响应（`CategoryImportResult`）：

```json
{
  "source": "tagnest-json",
  "total": 128,
  "invalid": 0,
  "duplicates": 0,
  "matched": 120,
  "imported": 92,
  "unchanged": 28,
  "uncategorized": 8,
  "unmatched": 3,
  "unmatchedSamples": ["https://unknown.example/a"],
  "foldersCreated": 5,
  "reparented": 2
}
```

| 字段 | 说明 |
| --- | --- |
| `source` | `tagnest-json` / `json` / `html` / `csv` |
| `total` | 解析出的有效条目数（去重前） |
| `invalid` | 没有可用 URL 的行数 |
| `duplicates` | 同一 URL 重复出现的行数（**后者覆盖前者**） |
| `matched` | 有分类且匹配到本人存活书签的条目数（按 URL 去重后） |
| `imported` | 实际写入的 placement 数 |
| `unchanged` | 已在同一路径、无需改动的条目数；`imported + unchanged = matched` |
| `uncategorized` | 文件里没有可用分类的条目数（不改动任何现有 placement） |
| `unmatched` / `unmatchedSamples` | 有分类但书签库里没有该 URL 的条目数（最多回显 20 个示例）；**跳过、不新增书签、不删除任何东西** |
| `foldersCreated` / `reparented` | `ensureCategoryPaths` 新建的文件夹节点数 / 被重挂到规范父级的已有同名节点数 |

写入语义：匹配用 `urlKey`（忽略协议、`www.`、`#fragment`、跟踪参数与参数顺序），只匹配本人存活且非私密的书签。新写入的 placement：`source='import'`、`confidence=NULL`、`job_id=NULL`、`status='accepted'`，并 bump `bookmarks.updated_at` 进入同步流。**重复导入幂等**：同一路径再次导入 `imported: 0`。不改标题、不改标签、不删书签。

错误：空内容 / 非 JSON 的 `.json` 文件 / 文件中没有可导入条目 → 400；超长 → 413。

### 5.2 `POST /api/category/normalize`

无请求体。扫描本人存活非私密书签的全部已接受 placement：折叠旧路径 → 建/复用规范节点（含规范重挂）→ 将 placement 重指向规范末级节点 → bump 已变更书签。`未分类 …` 与 `成人内容` 视为已规范，跳过。

响应（`CategoryNormalizeResult`）：

```json
{ "scanned": 120, "updated": 18, "unchanged": 102, "foldersCreated": 2, "reparented": 6 }
```

幂等：再次调用 `updated: 0`、`unchanged: scanned`。

## 6. 关键取舍

- **固定 13 个领域**：放弃「让模型按语义自由生成领域」的灵活度，换来跨批次一致、用户一眼能认全、文件夹不会碎片化。领域集合集中在一个常量里，后续调整只改 `shared/categoryScheme.ts` + 提升 `CATEGORIZE_PROMPT_VERSION`。
- **第二级由 URL 派生而非模型命名**：牺牲「同站不同主题再细分」的能力，保证同站必同夹、名称稳定可读；旧三级路径的最深层被保留为站点名，避免信息丢失。
- **旧的自定义一级分类在导入/导出/整理中保留原名**：不强行并入 13 领域，避免破坏用户既有结构；只有 AI 新生成的建议才受控于词表。
- **未分类不是领域**：`未分类 > 站点` 在导出/UI 中统一归入「未分类」桶，`path[0] === '未分类'` 视为未分类统计；避免「未分类」成为一个可被模型选择的领域。
- **新站点夹不强制人工审核**：否则每个新站点都会把审核队列淹没；不确定仍由模型 `needsReview` 与兜底路径（恒 `needsReview: true`）把关。
- **导入删除语义缺失**：导入是合并语义——`categoryPath: null` 不会清除已有 placement，旧文件不会意外抹掉新分类；需要「还原为未分类」需另行手动操作（未纳入本轮）。

## 7. 相关文件

| 层 | 文件 |
| --- | --- |
| 共享规则 | `shared/categoryScheme.ts`、`shared/siteLabel.ts` |
| 导出序列化 | `shared/categoryExport.ts`、`src/lib/category-export.ts` |
| 导入 / 导出 / 整理 | `functions/_lib/category-transfer.ts` |
| API | `functions/api/category/export.ts`、`import.ts`、`normalize.ts`、`tree.ts`、`assign.ts` |
| AI | `functions/_lib/ai/prompt.ts`、`engine.ts`、`store.ts`（`ensureCategoryPath(s)`、`bumpBookmarksUpdatedAt`） |
| 解析器 | `functions/_lib/import-parsers.ts`（`parseJson` 支持 `categoryPath` / `category`） |
| UI | `src/components/organize/CategoryExportPanel.tsx`、`src/hooks/queries/category.ts` |
| 测试 | `tests/category-scheme.test.ts`、`tests/category-transfer.test.ts`、`tests/category-transfer-api.test.ts`、`tests/categorize-prompt.test.ts`、`tests/categorize-engine.test.ts`、`tests/export-format.test.ts`、`src/lib/category-export.test.ts`、`src/components/organize/CategoryExportPanel.test.tsx` |
