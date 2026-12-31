# TagNest UI 信息架构重造（IA Redesign）

日期：2026-12-31
范围：首页（概览）→ 全部导航目的地 → 设置，共 16 个页面 + 4 个非导航页（登录/注册、公开分享、分享目标、404）。
原则：**只重排结构、层级与路径，不删减任何核心业务能力**；路由、深链、查询参数、写操作接口全部保持兼容。

---

## 1. 目标与判据

| 目标 | 判据（上线后如何验证） |
| --- | --- |
| 打开产品 3 秒内知道"现在该做什么" | 首页第一屏只出现"待处理"队列（收件箱 / 待分类 / AI 整理），无其它竞争性入口 |
| 每个页面都能回答"我在哪" | 页头 eyebrow = 所在侧栏分组名，index = 全局序号，两者来自同一张 `PAGE_META` 表 |
| 主要任务在 1–2 次点击内完成 | 添加书签：首页主按钮直达对话框；整理：首页队列卡直达对应轨道；移动端：整理/概览进入底部栏 |
| 移动端不依赖抽屉即可完成日常流转 | 书签库页内出现分区切换条；底部栏覆盖 概览 / 书签 / 添加 / 整理 / 标签 |
| 低频功能不消失、但也不抢注意力 | 侧栏「洞察」「系统」默认折叠并显示内含数量；首页「更多工具」提供第二入口 |

---

## 2. 现状诊断（按影响排序）

| # | 问题 | 证据 | 影响 |
| --- | --- | --- | --- |
| P0-1 | 首页主按钮「添加书签」实际跳到收件箱，而不是打开添加书签对话框 | `DashboardPage.tsx` Hero `onClick={() => navigate('/library/inbox')}` | 最高频动作语义错位：用户以为在添加，实际被带到列表页 |
| P0-2 | 首页「需要你处理」4 张等权卡片里，回收站、归档占两席；真正的待办「待分类（无主分类）」缺席 | 旧 `attention` 数组 = 收件箱 / 回收站 / 归档 / AI 整理 | 优先级倒置：存储状态被当成待办，分类积压（`stats.uncategorized`）不可见 |
| P0-3 | 侧栏「收件箱」徽标用 `stats.untagged`（含已归档的未打标书签），而收件箱 scope 明确排除归档 | `Sidebar.tsx` `inbox: stats?.untagged` vs `functions/_lib/db.ts` `scopeClause('inbox')` | 徽标数字与点进去看到的条数不一致，长期侵蚀信任 |
| P0-4 | 书签库 5 个分区（全部/收件箱/收藏/归档/回收站）只能通过侧栏切换 | `LibraryPage.tsx` 无页内分区切换 | 移动端要开抽屉才能从「全部」切到「收件箱/归档」；桌面端视线在侧栏与内容区间来回跳 |
| P1-5 | 移动端底部栏 4 格：收件箱 / 全部 / 收藏 / 标签，核心能力「AI 整理」没有入口 | `MobileTabBar.tsx` `TABS` | 产品核心价值在手机上不可达 |
| P1-6 | 侧栏分组标题中英双语（`书签库 / Library`），且动态标签树分组叫「标签分组 / Tags」，与「整理 › 标签」管理页重名 | `Sidebar.tsx` `NAV_GROUPS` | 噪音 + 指代歧义："标签"到底指筛选树还是管理页 |
| P1-7 | 设置 13 个分区平铺为一列，移动端变成 13 项横向滚动条 | `SettingsPage.tsx` `SECTIONS` | 找「快照/备份」要扫 13 行；移动端大多数分区藏在屏幕外且无提示 |
| P2-8 | 各页页头 eyebrow 各自发明（书签分区 / 整理分类 / 数据进出 / 自动收集 / 数据洞察 / 浏览 / AI 引擎 / 私密空间），`NN / 16` 编号手写且有缺号（01、08、16 从未出现），与侧栏顺序不一致；标签页组页只有标题 | 各页 `PageHeader` props | 页头无法承担"我在哪"的导航职能，编号成为装饰 |
| P2-9 | 首页「快捷入口」8 项与侧栏 16 项高度重复；命令面板仅键盘可达（⌘/Ctrl+K）；搜索占位符直接暴露查询语法 | `DashboardPage.tsx` `quickLinks`、`TopBar.tsx` placeholder | 首页被导航复制品占据；能力被发现率低；占位符对新手不友好 |

---

## 3. 目标信息架构：5 区 · 16 目的地

侧栏顺序 = 页面序号 = 页头 index，三者由 `src/lib/pageMeta.ts` 的 `PAGE_META` 单一维护。

| 区 | # | 目的地 | 路由 | 徽标口径 | 定位 |
| --- | --- | --- | --- | --- | --- |
| 概览 | 01 | 概览 | `/dashboard` | — | 任务队列 + 库健康，固定置顶 |
| 书签库 | 02 | 全部书签 | `/library/all` | `stats.bookmarks` | 主库 |
| 书签库 | 03 | 收件箱 | `/library/inbox` | `stats.inbox`（活、未归档、无标签） | 每日处理队列 |
| 书签库 | 04 | 收藏 | `/library/favorites` | `stats.favorites` | 状态视图 |
| 书签库 | 05 | 归档 | `/library/archive` | `stats.archived` | 状态视图 |
| 书签库 | 06 | 回收站 | `/library/trash` | `stats.trashed` | 状态视图（30 天保留） |
| （书签库内嵌） | — | 按标签浏览 | 动态标签树 → `/library/all?tagIds=` | 标签数 | 书签库的筛选维度，**不再与管理页重名** |
| 整理 | 07 | AI 整理 | `/organize` | — | 三轨（标签整理 / 精确分类 / 命名清理） |
| 整理 | 08 | 标签 | `/tags` | 标签数 | 标签词汇表管理 |
| 整理 | 09 | 集合 | `/collections` | 集合数 | 持久收藏夹 / 智能集合 |
| 整理 | 10 | 标签页组 | `/tab-groups` | 分组数 | 从浏览器导入的会话分组 |
| 洞察 | 11 | 时间线 | `/timeline` | — | 按时间回顾 |
| 洞察 | 12 | 报告 | `/report` | — | 库画像 |
| 洞察 | 13 | RSS 订阅 | `/feeds` | — | 自动收集 |
| 系统 | 14 | 私密保险库 | `/private` | 解锁状态点 | 加密空间 |
| 系统 | 15 | 导入导出 | `/import` | — | 数据进出 |
| 系统 | 16 | 设置 | `/settings` | — | 13 个设置分区（分 4 组） |

折叠默认：`书签库 / 按标签浏览 / 整理` 展开；`洞察 / 系统` 折叠（标题右侧显示内含目的地数量）。

---

## 4. 全局骨架改动

### 4.1 侧栏 `Sidebar.tsx`
- 分组标题改为纯中文：`书签库 / 整理 / 洞察 / 系统`；动态标签树分组更名「按标签浏览」，与「整理 › 标签」管理页明确区分。
- 所有目的地文案改从 `PAGE_META` 读取，杜绝侧栏、页头、文档标题三处漂移。
- 收件箱徽标改用 `stats.inbox`（新增字段，见 §5.2 与 `functions/api/stats.ts`），旧缓存 payload 回退到 `stats.untagged`。
- 保留：分组折叠及持久化、动态标签树多选筛选、`vaultState` 解锁圆点、抽屉模式、图标栏模式、快捷键/aria 属性。

### 4.2 顶栏 `TopBar.tsx`
- 搜索占位符由「搜索书签 · 多词=AND，tag:，domain:」改为「搜索书签、标签或网址」，语法提示移入 `title` 悬浮说明（`aria-label="搜索书签"` 不变，测试与无障碍名称兼容）。
- 新增可见的「打开命令面板」按钮（`Command` 图标），让 ⌘/Ctrl+K 从"只有键盘用户知道"变成可发现入口。
- 保留：250ms 防抖、跨页跳转 `/library/all?q=`、IME 保护、Escape 清空、主题切换、账户菜单、退出确认。

### 4.3 移动端底部栏 `MobileTabBar.tsx`
- 旧：收件箱 / 全部 / ＋ / 收藏 / 标签。
- 新：**概览 / 书签 / ＋ / 整理 / 标签**。
- 依据：收件箱与收藏在移动端由「首页待处理卡」与「书签库页内分区条」一步可达；而 AI 整理此前无任何移动端入口。
- 保留：中间 ＋ 打开 QuickAdd、当前路由高亮（「书签」在 `/library/*` 全部分区下保持点亮，`/dashboard`、`/tags` 精确匹配）。

### 4.4 页面元数据 `src/lib/pageMeta.ts`（新增）
- `PAGE_META`：16 个键 → `{ section, index: "NN / 16", label }`。
- `SCOPE_PAGE_KEY`：5 个 `BookmarkScope` → 对应 page key。
- 页头 `eyebrow` 统一取 `section`（即所在侧栏分组），`index` 统一取 `index`，消除缺号与自造标签。

---

## 5. 逐页重造清单

### 5.1 概览 `DashboardPage.tsx`（改动最大）

| 模块 | 旧优先级 | 新优先级 | 调整 | 理由 |
| --- | --- | --- | --- | --- |
| Hero | 01 | 01（保留） | 主按钮「添加书签」改为**打开 QuickAdd 对话框**；空库提示条补「添加第一条」按钮 | 修复 P0-1：主按钮做它承诺的事 |
| 需要你处理（4 卡） | 02 | → **待处理**（3 卡） | 收件箱（`stats.inbox`）、待分类（`stats.uncategorized` → `/organize?mode=category`）、AI 整理（品牌色行动卡） | 只保留真正的"待办"；回收站/归档不是待办 |
| 书签体检 | 03 | 02 | 保留（评分、冗余/孤儿数、去清理/查看详情、重试） | 第二优先级的"库健康"动作 |
| 最近添加 | 05 | 03 | 上移到主列首位 | 首页需要"内容感"，比统计卡更常被点 |
| 书签库构成 | 04 | 04 | 4 卡改为 全部书签 / 收藏 / 已归档 / **回收站**（原「标签」卡移除） | 统计卡回归"书签库状态"语义；标签数改由热门标签区标题承载 |
| 热门标签 | 06 | 05 | 保留；区标题 note 显示 `${stats.tags} 个标签` | 保留筛选入口，并承接被移出的标签计数 |
| 快捷入口（8 项） | 07 | → **更多工具**（6 项） | 只保留侧栏默认折叠的低频目的地：集合 / 标签页组 / 时间线 / RSS 订阅 / 私密保险库 / 导入导出 | 消除与侧栏的重复；给"藏在折叠组里"的功能一个可发现货架 |
| KineticText 词条带 | 08 | 06（页尾保留） | 不变 | 品牌视觉语言 |
| 加载失败提示 / 空库提示 | — | 保留 | 失败时保留重试按钮与 `role="alert"` | 异常路径不退化 |

### 5.2 书签库 `LibraryPage.tsx` + 统计口径

| 模块 | 调整 | 说明 |
| --- | --- | --- |
| 页头 | eyebrow → `PAGE_META[scope].section`（书签库），index → `PAGE_META[scope].index` | 与侧栏顺序一致（全部 02 / 收件箱 03 / 收藏 04 / 归档 05 / 回收站 06） |
| **新增** 分区切换条 `ScopeTabs` | 页头下方一行胶囊：全部书签 / 收件箱 / 收藏 / 归档 / 回收站，带实时计数与 `aria-current` | 修复 P0-4；移动端无需抽屉即可切分区；桌面端与侧栏分组同序同名 |
| 排序 / 视图密度 / 保存为智能集合 / 拖拽排序 | 全部保留 | 核心能力零删减 |
| 批量操作栏 / 删除确认 / 移入私密 / 分类视图 | 全部保留 | 写操作与确认门槛不变 |
| 滚动区高度 | `calc(100dvh - 11rem)` → `calc(100dvh - 13.5rem)` | 为分区条让出空间，避免双滚动 |
| 统计接口 `GET /api/stats` | 新增 `inbox` 字段：活、未归档、无标签 | `inbox` 与 `inbox` scope 严格同口径；`untagged` 语义不变（向后兼容） |

### 5.3 AI 整理 `OrganizePage.tsx`
- 结构保留：Hero 运行卡（三轨切换 + RunPanel + 分类导出）→ 四格 StatStrip → 视图切换（确认 / 效果数据 / 体检与导出）。
- 仅页头归一：eyebrow「AI 引擎」→「整理」，index `06 / 16` → `07 / 16`。
- 保留：`?mode=category|rename` 深链、确认队列引导、未分类归并、导出。

### 5.4 标签 `TagsPage.tsx`
- 页头归一：eyebrow → 整理，index → `08 / 16`。新建/编辑/合并/清理未使用/删除确认全部保留。

### 5.5 集合 `CollectionsPage.tsx` / `CollectionDetail.tsx`
- 页头归一：eyebrow → 整理（智能集合页眉保留「智能集合」），index → `09 / 16`。集合 CRUD、智能集合条件、分享、添加书签弹窗全部保留。

### 5.6 标签页组 `TabGroupsPage.tsx`
- 页头由「只有标题」补全为：eyebrow 整理 + index `10 / 16` + 标题统一为「标签页组」（与侧栏一致，原页内标题「标签分组」）+ 一句 description。分组列表/详情/添加书签/删除确认保留。

### 5.7 时间线 `TimelinePage.tsx`
- 页头归一：eyebrow 浏览 → 洞察，index `10 / 16` → `11 / 16`。按日期分组、空/错状态保留。

### 5.8 报告 `ReportPage.tsx`
- 页头归一：eyebrow 数据洞察 → 洞察，index `11 / 16` → `12 / 16`。五张卡（趋势/标签分布/AI 贡献/健康度/库规模）保留。

### 5.9 RSS 订阅 `FeedsPage.tsx`
- 页头归一：eyebrow 自动收集 → 洞察，index `13 / 16` 不变（新序号体系下仍为 13）。订阅增删改/抓取/状态保留。

### 5.10 导入导出 `ImportPage.tsx`
- 页头归一：eyebrow 数据进出 → 系统，index `12 / 16` → `15 / 16`。HTML/JSON/CSV 导入预览、去重开关、导出保留。

### 5.11 私密保险库 `PrivateVaultPage.tsx`
- 页头归一：eyebrow 私密空间 → 系统，index `14 / 16` 不变。解锁/创建/搜索/加密编辑全部保留。

### 5.12 设置 `SettingsPage.tsx`

| 调整 | 说明 |
| --- | --- |
| 13 分区归入 4 组 | 账户与安全（账户/密钥/分享/用量与订阅）· 体验与 AI（外观/AI 助手/快捷键）· 数据与存储（任务/快照/存储/自动清空/备份）· 其他（关于） |
| 桌面端 | 分组标题 + 分区列表（`nav-row` / `is-active`），页头 eyebrow「系统」+ index `16 / 16` |
| 移动端 | 13 项横向滚动条 → 单个 `Select`（`aria-label="设置分区"`），选完即 `navigate('/settings/:id')` |
| 路由 | `/settings/:section` 全部保持，未知 section 仍回退到「账户」 |
| 保留 | 13 个分区组件本身零改动 |

### 5.13 非导航页
- `AuthPage`（登录/注册）、`SharePage`（`/s/:slug` 公开分享）、`ShareTargetPage`、`NotFoundPage`：不在 IA 导航内，**保持不变**。

### 5.14 设置 › 关于 `AboutSection.tsx`（版本信息）

旧版只有一行静态「版本 1.0.0」（`package.json` 里从未变动的数字）+「线上构建」+「GitHub 提交」，既回答不了"线上现在跑的是哪个版本"，也回答不了"我当前页面加载的是哪个版本"。

| 行 | 数据来源 | 说明 |
| --- | --- | --- |
| 应用版本 | `shared/build.ts` `APP_VERSION`（`1.1.0`，与 `package.json` 同步） | 语义化版本，功能发布升 minor、仅修复升 patch |
| 线上版本 | `/api/health` 的 `version` + `build`（`2027-01-01-about-version`） | 线上部署此刻真正在跑的版本 |
| 本地版本 | 前端产物内置 `__APP_VERSION__` + `__APP_BUILD__` + `__APP_COMMIT__` | 当前浏览器加载的这份 JS/CSS 的版本与构建提交 |
| 版本状态 | 比较本地 build（及 commit）与线上 build（及 commit） | `与线上一致`（positive）/ `与线上不一致`（caution，附「刷新页面」与「重新检查」，提示可能是旧缓存或尚未部署）/ `无法确认`（健康检查不可达）/ `检查中` |

配套改动：`shared/build.ts` 成为前后端共用的唯一版本事实源（`functions/_lib/health.ts` 复用 `BUILD_VERSION` 并在 `/api/health` 新增 `version` 字段；`vite.config.ts` 烘焙 `__APP_BUILD__`）；`useAppHealth` 的 `staleTime` 由 5 分钟降为 60 秒，避免陈旧缓存掩盖不一致；`tests/build-identity.test.ts` 断言 `package.json` 与 `APP_VERSION` 不漂移。

---

## 6. 关键操作流程 before / after

| 旅程 | Before | After |
| --- | --- | --- |
| 收藏一条书签 | 首页「添加书签」→ 被带到收件箱 → 再点添加 | 首页「添加书签」→ 直接打开 QuickAdd；移动端底部栏中间 ＋ |
| 知道"现在该做什么" | 4 张等权卡里回收站排第二，待分类不可见 | 「待处理」只列 收件箱 / 待分类 / AI 整理；清空后卡片自动降调 |
| 手机上处理收件箱 | 底部栏「收件箱」→ 想切到归档必须开抽屉 | 底部栏「书签」→ 页内分区条一步切到 收件箱 / 归档 / 回收站 |
| 手机上使用 AI 整理 | 无入口，必须开抽屉 → 整理 → AI 整理 | 底部栏「整理」直达 `/organize` |
| 找不常用功能（时间线 / 快照 / 备份） | 首页快捷入口与侧栏重复；设置里扫 13 行 | 首页「更多工具」6 项；设置 4 组 + 手机端下拉选择器 |
| 触发命令面板 | 只有记住 ⌘/Ctrl+K 的人能用 | 顶栏新增可见按钮 + 原快捷键并存 |
| 判断"我在哪个模块" | 页头 eyebrow 各页自造，编号缺号 | eyebrow = 侧栏分组名，index = 全局序号，均由 `PAGE_META` 生成 |

---

## 7. 核心业务能力保留清单

- 路由与深链：`/dashboard`、`/library/:scope`、`/library/all?q=&tagIds=&focus=`、`/organize?mode=category|rename`、`/tags`、`/tags/:tagId`（重定向）、`/collections`、`/collections/:id`、`/tab-groups`、`/timeline`、`/report`、`/feeds`、`/import`、`/private`、`/settings/:section`、`/s/:slug`、`/share-target`、`/signin`、`/signup`。
- 数据契约：`Stats` 仅**新增** `inbox`，`untagged` / `categorized` / `uncategorized` 语义不变；无任何删除字段或改变现有字段口径。
- 写操作：所有增删改、批量操作、确认对话框（永久删除、清空回收站、退出登录等）保持不变。
- 快捷键：`N` 添加、`/` 聚焦搜索、`⌘/Ctrl+K` 命令面板、`?` 快捷键页、`g` 系列跳转不变。
- 视觉规范：语义令牌、Lucide 图标、焦点环、对比度门禁全部沿用。

---

## 8. 取舍与边界（刻意不做）

1. **不合并侧栏的 16 个目的地**：每个路由都是已有深链与文档入口，合并会破坏链接与心智；改用"分区折叠 + 首页更多工具 + 移动端精简栏"三层分流。
2. **不改 OrganizePage 的内部结构**：该页已在 2026-08-30 完成"运行为主角"的重排，本轮只统一页头元数据，避免在核心 AI 流程上叠加变更风险。
3. **不删除任何统计卡**：把「标签」从统计卡移出，是改为由「热门标签」区标题承载，信息未丢失。
4. **不改写页头视觉样式**：`PageHeader` 组件本身零改动，只统一传入的 eyebrow/index 数据源。
5. **不在本轮引入新的后端查询**：`stats.inbox` 复用同一条条件聚合 SQL，不增加请求数。

---

## 9. 验收与证据

| 项 | 证据 |
| --- | --- |
| 页面元数据单一事实源 | `src/lib/pageMeta.ts`、`src/lib/pageMeta.test.ts` |
| 收件箱口径一致 | `functions/api/stats.ts`（`AS inbox`）、`tests/stats.test.ts`（inbox scope parity）、`src/components/layout/Sidebar.test.tsx` |
| 首页优先级与导航 | `src/pages/DashboardPage.test.tsx`（6 区顺序、待处理卡、Hero 打开 QuickAdd、更多工具） |
| 移动端底部栏 | `src/components/layout/MobileTabBar.test.tsx` |
| 顶栏命令面板入口 | `src/components/layout/TopBar.test.tsx` |
| 设置分组与移动端选择器 | `src/pages/SettingsPage.test.tsx` |
| 构建版本 | `functions/_lib/health.ts` `BUILD_VERSION = 2026-12-31-ui-ia-redesign`，`/api/health` 可核对 |
