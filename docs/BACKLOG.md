# TagNest 需求台账与接续执行规范

> 本文回答一个问题：**「还有哪些需求没做完，下一步该做哪一项，怎么保证不漏。」**
>
> 单一事实源是 `docs/backlog.json`；下方状态表由 `npm run backlog:write` 自动生成；
> 一致性由 `npm run backlog:check` 在 CI 中强制校验。三者任一不同步，CI 即失败。

---

## 一、为什么需要这份文档

需求分散在三处会必然漂移：`docs/03-TagNest优化清单.md`（净室重写前的 19 项）、
`docs/PM-REVIEW-2026-08-01.md`（O/Q/R 三组）、以及每轮对话里的临时决定。
过去已经出现过两次真实事故：

- `REVIEW-2026-08-01.md` 声称 O5–O9 未实现，实际全部已上线；
- `README.md` 声称 AI 自动标签「已接线到 provider」，而 `functions/api/ai/settings.ts`
  的注释明写 *intentionally inert*。

结论：**靠人记忆和散落文档判断进度是不可靠的。** 因此把「完成」的定义变成可执行的探针，
把台账变成 CI 门禁的一部分。

---

## 二、未完成判定标准（DoD）

一项需求只有**同时**满足以下五条，才允许标记为 `done`：

| # | 门槛 | 校验方式 |
| --- | --- | --- |
| 1 | **代码就位** — 声明的实现文件/符号在仓库中真实存在 | `backlog.json` 的 `evidence` 探针（`file` / `grep`） |
| 2 | **测试就位** — 存在对应单测，或已纳入 `scripts/smoke.sh` | `evidence` 的 `test` / `mincount` 探针 |
| 3 | **门禁通过** — `npm run typecheck`、`npm run lint`、`npm test` 全绿 | CI `ci.yml` |
| 4 | **依赖闭合** — 所有 `dependsOn` 的前置项处于 `done` 或 `superseded` | 校验器拓扑检查 |
| 5 | **口径同步** — README / 台账不含与实现矛盾的表述 | `nogrep` 反向探针 |

任一条不满足 ⇒ 该项即为**未完成**，必须留在 `open` 队列中。

### 状态取值

| 状态 | 含义 | 是否需 `note` |
| --- | --- | --- |
| `done` | 五条门槛全部满足 | 否 |
| `open` | 未完成，在执行队列内 | 否 |
| `superseded` | 因净室重写等原因不再适用 | **是** |
| `blocked-external` | 代码侧无事可做，等待人工/外部动作 | **是** |

> 不设 `partial` 状态。半成品一律拆成粒度更小的两项，一项 `done`、一项 `open`。
> 例：O12 的「手动整理」记为 `done`，「整窗收纳」并入 O10 记为 `open`。

### 双向校验（防漏的关键）

校验器不仅检查「标 done 却没做」，也检查「做了却没标」：

- `done` 但探针不全过 → **失败**（回归或虚假声明）
- `open` 但探针全过 → **失败**（已完成未登记，容易被当作「还没做」重复投入或被遗忘）

---

## 三、执行顺序规则

排序按下列优先级依次比较，**先满足前一条的排前面**：

1. **正确性与信任优先** — 文档失实、安全、数据正确性问题（P0）永远插队到最前，
   因为它们会污染后续所有判断。
2. **依赖拓扑** — 被依赖项先于依赖方。`dependsOn` 未闭合的项不得启动。
3. **优先级** — P0 → P1 → P2 → P3。
4. **成本/收益比** — 同级内，改动面小、回归风险低的先做，尽早缩短队列。
5. **编号字典序** — 前四条都相同时的稳定兜底，保证顺序可复现。

`blocked-external` 项不进入队列，但每轮结束时必须向用户复述一次，避免静默沉底。

---

## 四、状态跟踪机制

### 工具链

```bash
npm run backlog:check   # 校验一致性（CI 执行，不一致则退出码 1）
npm run backlog:write   # 重新生成下方状态表
```

`scripts/backlog-check.mjs` 支持的证据探针：

| 类型 | 语义 |
| --- | --- |
| `file` | 路径存在 |
| `absent` | 路径不存在（用于「应删除」类需求） |
| `grep` | 指定文件匹配正则 |
| `nogrep` | 指定文件**不**匹配正则（防止虚假宣传/回潮） |
| `test` | `tests/<name>.test.ts` 存在 |
| `mincount` | 匹配某 glob 的文件数不少于 N |

### 每轮闭环流程（SOP）

```
1. 读 docs/BACKLOG.md 的「当前执行队列」，取第 1 项
2. 实现 + 补测试
3. npm run typecheck && npm run lint && npm test
4. 在 docs/backlog.json 中把该项改为 done，补/改 evidence 探针
5. npm run backlog:write   （刷新状态表）
6. npm run backlog:check   （双向校验必须通过）
7. 提交并推送，确认 CI 绿；必要时做生产联调
8. 回到第 1 步，直到队列为空
```

### 防漏保证

- **入口唯一**：任何新需求必须先进 `backlog.json` 才能开工，否则不会出现在队列里。
- **出口唯一**：只有探针全过才能标 `done`，无法靠口头宣称结束。
- **CI 常驻**：`backlog:check` 是 CI 的一步，台账过期会直接把主干拦下。
- **零遗漏收敛**：队列为空 ⟺ 所有项均处于 `done` / `superseded` / `blocked-external`，
  且后两者都带书面理由。

---

## 五、需求全集与当前状态

<!-- BEGIN:BACKLOG-TABLE -->

> 自动生成于 `npm run backlog:write`，请勿手动编辑本区块。
> 登记 134 条（其中 2 条为跨文档别名），独立需求 132 项：✅ done 126 ／ ➖ superseded 4 ／ ⏸ blocked-external 2

| 编号 | 需求 | 优先级 | 状态 | 证据 | 备注 |
| --- | --- | --- | --- | --- | --- |
| `F-P0-1` | 设计令牌链路（Tailwind v4 CSS-first） | P0 | ✅ done | 1/1 |  |
| `F-P0-2` | 原子组件层与设计规范 | P0 | ✅ done | 2/2 |  |
| `F-P0-3` | 统一应用外壳与容器 | P0 | ✅ done | 1/1 |  |
| `F-P0-4` | 导入功能（Netscape / JSON / CSV） | P0 | ✅ done | 3/3 |  |
| `F-P0-5` | 修复后端 group_id / 软删除过滤 Bug | P0 | ➖ superseded | 人工核验 | 净室重写未继承该代码；列表查询自建时即带 deleted_at IS NULL，无 group_id 列引用。 |
| `F-P0-6` | 登出清理本地缓存（跨账号数据隔离） | P0 | ✅ done | 1/1 |  |
| `F-P0-7` | 清理死代码约 6000 行 | P0 | ➖ superseded | 人工核验 | 净室重写不存在原项目死代码；本仓库无 functions/api/tab/**、无孤儿页面、无混淆依赖。 |
| `F-P0-8` | 品牌统一为 TagNest | P0 | ✅ done | 2/2 |  |
| `F-P1-1` | 响应式断点体系 | P1 | ✅ done | 2/2 |  |
| `F-P1-2` | 信息架构：单层导航 + 统一回收站 + 404 | P1 | ✅ done | 2/2 | 概览页单独拆为 UI-DASHBOARD 跟踪。 |
| `F-P1-3` | 全局搜索与命令面板（Ctrl/Cmd+K） | P1 | ✅ done | 1/1 |  |
| `F-P1-4` | 无障碍与键盘可达性 | P1 | ✅ done | 2/2 |  |
| `F-P1-5` | 数据层健壮性（超时 / 重试分流 / 无状态镜像） | P1 | ✅ done | → B7 | B7（api 客户端请求超时与重试分流）已 done：AbortSignal 超时 + 重试分流证据在案（src/lib/api.ts）。本条为 B7 别名，无独立剩余工作，故标记 superseded。 |
| `F-P1-6` | AI 能力：接线或明确下线 | P1 | ✅ done | → O11 | O11（AI 自动标签 / 摘要）已 done：AI 重构拆包（functions/_lib/ai/）+ 模型优先 + 未配置 Key 时静默降级，证据在案。本条为 O11 别名，无独立剩余工作，故标记 superseded。 |
| `F-P2-1` | 性能优化（虚拟滚动 / 分包） | P2 | ✅ done | 2/2 |  |
| `F-P2-2` | FTS5 全文检索 | P2 | ✅ done | 1/1 |  |
| `F-P2-3` | 测试基线 | P2 | ✅ done | 3/3 |  |
| `F-P2-4` | 数据库治理与可演进迁移 | P2 | ✅ done | 2/2 |  |
| `F-P2-5` | 内容型体验（空/错/骨架三件套 + 标签治理） | P2 | ✅ done | 2/2 |  |
| `O1` | CI 质量门禁 | P0 | ✅ done | 1/1 |  |
| `O2` | 自动部署 + PR 预览 | P0 | ✅ done | 1/1 |  |
| `O3` | 安全响应头 | P0 | ✅ done | 1/1 |  |
| `O4` | 注册策略（开放 + 邮箱白名单） | P0 | ✅ done | 2/2 |  |
| `O5` | 应用级 API 密钥管理 | P1 | ✅ done | 2/2 |  |
| `O6` | 书签拖拽手动排序 | P1 | ✅ done | 1/1 |  |
| `O7` | 公开分享（含 KV 边缘缓存） | P1 | ✅ done | 3/3 |  |
| `O8` | 字段级加密 | P1 | ✅ done | 1/1 |  |
| `O9` | 登录限流 / 防爆破 | P1 | ✅ done | 2/2 |  |
| `O10` | 浏览器扩展（MV3） | P2 | ✅ done | 5/5 | 完成后同时补齐 O12 的『一键收纳当前窗口』。 |
| `O11` | AI 自动标签 / 摘要 | P1 | ✅ done | 2/2 | 未配置 provider key 时静默降级为 no-op，不阻塞保存主流程。 |
| `O12` | 标签页组管理 | P2 | ✅ done | 3/3 | 手动整理已交付；整窗收纳随 O10/B5 到位。 |
| `Q1` | 新功能自动化测试补齐 | P0 | ✅ done | 3/3 |  |
| `Q2` | 文档刷新（README 口径对齐） | P0 | ✅ done | 2/2 |  |
| `Q3` | 生产验证数据清理 | P0 | ✅ done | 人工核验 | 生产 D1 中 users/bookmarks/shares/api_keys/sessions 计数已复核为 0。 |
| `Q6` | 可观测性基线 | P1 | ✅ done | 3/3 |  |
| `Q7` | wrangler 升级至 v4 | P1 | ✅ done | 1/1 |  |
| `Q8a` | 书签访问统计 | P2 | ✅ done | 2/2 |  |
| `Q8b` | 标签颜色 | P2 | ✅ done | 1/1 |  |
| `Q8c` | 深色模式 | P2 | ✅ done | 1/1 |  |
| `Q8d` | 封面图展示 | P3 | ✅ done | 1/1 | grid 视图渲染 coverUrl 封面（16:9，懒加载，失败静默回退 favicon）；list/compact 保持紧凑不渲染。 |
| `Q8e` | PWA 离线 | P2 | ✅ done | 3/3 |  |
| `Q8f` | 导入进度可视化 | P2 | ✅ done | 3/3 |  |
| `R1` | 文档漂移治理 | P0 | ✅ done | 3/3 | 已建立 docs/BACKLOG.md + backlog-check CI 门禁；README 失实描述已由 DOC-README-AI 纠正。 |
| `R2` | 测试覆盖缺口 | P0 | ✅ done | 1/1 |  |
| `R5` | 凭证卫生：吊销已泄露 PAT | P0 | ⏸ blocked-external | 人工核验 | 需用户在 GitHub 手动吊销 ghp_OrnyH… 与 ghp_y2Uw…；Agent 无法代为吊销。 |
| `DOC-README-AI` | 纠正 README 中 AI 已接线的失实描述 | P0 | ✅ done | 1/1 |  |
| `B7` | api 客户端请求超时与重试分流 | P1 | ✅ done | 2/2 |  |
| `UI-DASHBOARD` | 概览页 /dashboard | P3 | ✅ done | 3/3 | 登录落地首页：核心指标（书签/近7天/标签/收藏）+ 维护（未打标/归档/回收站）+ 快捷入口；数据源自 /stats。 |
| `CI-CD` | CI/CD 自动化部署流水线 | P2 | ✅ done | 4/4 | push main → CI→Deploy 自动把 dist 部署到 Cloudflare Pages 生产；PR 走 pr-<n> 预览；prod push 顺带逐文件幂等 D1 迁移（非阻塞）；手动 workflow_dispatch 带迁移开关；已实测 success。回滚见 docs/CICD.md §7。 |
| `PRIV-1` | 私密保险库：单书签零知识加密（隐藏不加密之外的强保密） | P1 | ✅ done | 5/5 | 服务端只存 AES-256-GCM 密文 + 公开 salt，从所有列表/搜索/分享/导出/AI 隐藏；实现见 docs/PRIVATE-VAULT.md §1-§7。 |
| `PRIV-2` | 类别私密：标签级整体隐藏（实时级联子树，取消即恢复） | P1 | ✅ done | 6/6 | tags.is_private 标记 + PRIVATE_BOOKMARK_CLAUSE 的 NOT EXISTS 派生隐藏；setTagPrivate 用递归 CTE 级联整棵子树；GET /api/private/tags 供本人查看/取消。仅隐藏不加密（与 §零知识并存独立）。实现见 docs/PRIVATE-VAULT.md §8。 |
| `B-1` | 前端组件测试基建（Vitest + Testing Library 组件回归网） | P1 | ✅ done | 2/2 |  |
| `B-2` | 统一远程图片加载（RemoteImage 组件：错误/封面统一兜底） | P2 | ✅ done | 1/1 |  |
| `B-3` | SettingsPage 拆分为按区子组件 | P2 | ✅ done | 1/1 |  |
| `B-4` | 主题令牌一致性 CI 守卫（SPA 与扩展双份调色板） | P2 | ✅ done | 1/1 |  |
| `B-8` | 智能集合（保存搜索实时成集） | P1 | ✅ done | 3/3 |  |
| `B-9` | 相似书签推荐（多信号启发式 + 相关书签面板） | P2 | ✅ done | 3/3 |  |
| `B-10` | 嵌套标签（父级选择 + 子树过滤，扁平兼容） | P2 | ✅ done | 3/3 |  |
| `B-11` | RSS 订阅与自动拉取收藏 | P1 | ✅ done | 3/3 |  |
| `B-12` | 浏览器书签双向同步（变更日志 + 冲突双保留，Phase A+Phase B） | P0 | ✅ done | 5/5 |  |
| `CS-P1-1` | 迁移 0024：单一主分类表 + 建议队列 kind 列 | P1 | ✅ done | 3/3 |  |
| `CS-P1-2` | 分类提示词与解析器（C1-1 单一主分类输出 / C1-2 基于内容分类） | P1 | ✅ done | 3/3 |  |
| `CS-P1-3` | engine 分类模式（C1-4 批处理 / C1-5 置信度分流 / C1-7 未分类统计） | P1 | ✅ done | 2/2 |  |
| `CS-P1-4` | 主分类持久化与分类树（C1-3 树约束 / 分类建议落库 / 路径推导） | P1 | ✅ done | 2/2 |  |
| `CS-P1-5` | /api/category/* 端点 + jobs kind 分流（tree/assign + categorize 任务） | P1 | ✅ done | 4/4 |  |
| `CS-P1-6` | 前端分类视图与审阅（C2-1 主分类唯一归属 / C2-2 分类审阅 / C2-5 未分类入口） | P1 | ✅ done | 2/2 |  |
| `CS-P2-1` | 扩展 writeback 拉取 + 纯函数树规划器（C3-1 建树 / C3-2 预览 / C3-5 增量 diff） | P1 | ✅ done | 4/4 |  |
| `CS-P2-2` | 回写编排层：逐操作备份 / 分批≤50 执行 / 一键撤销（C3-3/C3-4/C3-6；P6-A 以逐操作备份替代整树快照，保障提升模式安全） | P1 | ✅ done | 2/2 |  |
| `CS-P2-3` | 消息协议：category-preview / category-build / category-rollback + 分批进度广播 | P1 | ✅ done | 2/2 |  |
| `CS-P2-4` | 构建分类书签栏页面（预览→确认→进度→撤销）+ popup 入口 | P1 | ✅ done | 2/2 |  |
| `CS-P2-5` | C3-7 托管外零写入回归测试 + P2 质量门槛 | P1 | ✅ done | 1/1 |  |
| `CS-P3-1` | sync-pull 携带 categoryPath（批量推导）+ 分类写入 bump updated_at | P1 | ✅ done | 2/2 |  |
| `CS-P3-2` | sync-push 接受 categoryPath（解析/创建/落库/反馈/容错） | P1 | ✅ done | 2/2 |  |
| `CS-P3-3` | flatten 保留托管文件夹内路径（folderPath） | P1 | ✅ done | 2/2 |  |
| `CS-P3-4` | planSync 分类维度（快照/上行/移动/冲突三路合并） | P1 | ✅ done | 2/2 |  |
| `CS-P3-5` | runSync 分类放置 + applyingRemote 回环抑制 + 同步页分类统计 | P1 | ✅ done | 2/2 |  |
| `CS-P3-6` | P3 质量门槛（全量测试 + 构建） | P1 | ✅ done | 1/1 |  |
| `CS-P4-1` | 定时自动同步（alarms + 方向跟随上次选择 + 设置开关） | P1 | ✅ done | 3/3 |  |
| `CS-P4-2` | 同步状态可见（stats 分类计数 + popup 覆盖率/最近同步/待上行） | P1 | ✅ done | 3/3 |  |
| `CS-P4-3` | 首次配对向导（options 三步引导：配置→测试→从云端建树） | P1 | ✅ done | 2/2 |  |
| `CS-P5-1` | 新书签自动分类（enrichBookmark 挂 categorize，高置信度自动落库） | P1 | ✅ done | 2/2 |  |
| `CS-P5-2` | categorize 轨道补齐 rebalanceWarning（新分类节点 ≥30% 提醒） | P1 | ✅ done | 1/1 |  |
| `CS-P5-3` | 拖拽重分类（CategoryView 拖到分类节点改主分类 + 反馈） | P1 | ➖ superseded | 1/1 | 拖拽重分类随 32fd85d（分类视图改造为网站导航风格）被有意移除：CategoryView 改为 NavigationTile 直达方块，不再承载改分类交互。useAssignCategory hook 与 /api/category/assign 端点保留（数据层完好），如未来需要手动归类可在批量操作中恢复。 |
| `CS-P45-Q` | P4/P5 质量门槛（全量测试 + 构建） | P1 | ✅ done | 2/2 |  |
| `CS-P6-A1` | 提升为整个书签栏：新增 promoteToBar 总开关（默认关，保留 TagNest 子文件夹为默认） | P2 | ✅ done | 1/1 |  |
| `CS-P6-A2` | 提升模式管理根感知：reconcile 以书签栏根为管理根，逐操作备份 + 外科式回滚（绝不 removeTree 整栏） | P2 | ✅ done | 2/2 |  |
| `CS-P6-A3` | 同步 folderPath 归因经 ownedFolderIds 限制（C4-2 安全：提升模式下不把用户整栏书签误当分类上行） | P2 | ✅ done | 1/1 |  |
| `CS-P6-A4` | 提升模式 UI：options 开关 + category 目标位置提示 + popup 模式徽标 | P2 | ✅ done | 2/2 |  |
| `CS-P6-A5` | 提升模式单测：构建/回滚外科安全 + flatten 限制 + preview mode 字段 | P2 | ✅ done | 1/1 |  |
| `CS-P6-A6` | P6-A 质量门槛全绿（规划器 promote 断言 + 全量后端/前端/构建） | P2 | ✅ done | 1/1 | 后端 990 测试全绿、前端 106 全绿、typecheck 通过、vite build 成功；lint 仅 src/pages 有 32 条与 P6 无关的预存告警。 原 file:dist/index.html 探针移除：dist/ 不入库，CI 干净环境必然失败；构建由 CI 的 build 步骤与本地门禁另行保障。 |
| `CS-P6-B1` | Firefox 支持：manifest 增加 browser_specific_settings.gecko.id，移除无效 default_locale:null | P2 | ✅ done | 2/2 |  |
| `CS-P6-B2` | 跨浏览器 API 兼容核对：仅引用 FF MV3 支持的 chrome.* 命名空间，无需 browser/chrome shim | P2 | ✅ done | 1/1 |  |
| `CS-P6-B3` | manifest 校验测试（门禁）：无 default_locale:null / 含 gecko.id / background module / 仅 FF 支持权限 | P2 | ✅ done | 1/1 |  |
| `CS-P6-B4` | 打包双浏览器产物：Firefox .xpi + Chrome .zip（manifest 按 1cda106 拆分为双文件） | P2 | ✅ done | 4/4 | 原双声明方案在 1cda106 被拆分为 extension/manifest.json（Chrome, service_worker+type:module）与 extension/manifest.firefox.json（scripts+gecko.id）：Chrome MV3 拒绝 background 同时含 service_worker 与 scripts（错误 1227774043）。dist-ext 产物不入库，由 extension 构建脚本按需产出。 |
| `CS-P6-B5` | innerHTML 安全化：共享 dom.js（el/clear/escapeHtml）+ 消除全部 UNSAFE_VAR_ASSIGNMENT + DOM 安全护栏测试 | P2 | ✅ done | 6/6 |  |
| `AI-PERF-1` | AI整理超时治理：分区单次批量调用 + 22s墙钟护栏（方案A） | P0 | ✅ done | 3/3 |  |
| `AI-ORG-1` | 站点命名单一真源 shared/siteLabel.ts（canonicalSiteLabel） | P1 | ✅ done | 3/3 |  |
| `AI-ORG-2` | engine.ts 跨分片 L2/L3 去重：写回处归并到 canonicalSiteLabel | P1 | ➖ superseded | 人工核验 | 2026-12-31 分类方案 v2（CAT-2）取代该做法：不再在写回处对模型自造的 L2/L3 做 canonicalSiteLabel 归并，而是固定两级（L1 受控 13 领域 + L2 由 URL 经 canonicalSiteLabel 确定性派生），跨分片一致性由结构本身保证。 |
| `AI-ORG-3` | 导出格式修正：PERSONAL_TOOLBAR_FOLDER/品牌标题兜底/确定性排序 | P1 | ✅ done | 3/3 | 导出序列化 2026-12-31 迁至 shared/categoryExport.ts（src/lib/category-export.ts 为浏览器 façade，仅保留 downloadBlob / saveBlobFile）；证据路径随迁移更新。 |
| `AI-ADULT-1` | 成人内容隔离 + 模型韧性：确定性隔离归档、提示词安全框架、空响应原文透出 | P0 | ✅ done | 9/9 |  |
| `AI-EMPTYTAG-1` | 零可用标签修复与透出：修复回合对空标签触发、tagGroup 透传模型原文、静默空诊断强化 | P0 | ✅ done | 5/5 |  |
| `AI-EMPTYTAG-2` | 纯摘要配置下空标签修复失败时保留 summary（当前随 items:[] 一并丢弃） | P2 | ✅ done | 4/4 | 2026-08-31 收口：callTagWithRetryAndRepair 以 wantTags=autoTag 门控修复/告警（纯摘要模式不触发修复轮、summary 落库），tagGroup 仅在至少 1 书签获标签时抑制空标签告警。回归测试见 tests/engine.test.ts 的 EMPTYTAG-2 describe。 |
| `AI-EMPTYTAG-3` | 分类/重命名轨道同构缺口：callCategorizeWithRetryAndRepair / callRenameWithRetryAndRepair 仍用 items.length===0 触发修复回合，且 categorizeGroup/renameGroup 丢弃该错误 | P2 | ✅ done | 8/8 | 2026-08-31 收口：callCategorizeWithRetryAndRepair/callRenameWithRetryAndRepair 改用「零可用放置/重命名」触发修复轮并透出模型原文；categorizeGroup/renameGroup 末尾由 error:null 改为 error 透传，使该错误抵达 outcome 并覆盖静默空诊断。回归测试见 tests/categorize-engine.test.ts 与 tests/rename-engine.test.ts 的 EMPTYTAG-3 describe。 |
| `CR-1` | 全面代码审查优化：分类树加载+parent_id回溯三处重复逻辑去重；空搜索输入短路 | P2 | ✅ done | 5/5 | 2026-09-01 实施并上线（提交 d248b7ca，生产 build 2026-09-01-code-review-1）：store.ts 提取共享 loadTagNodes()+deriveCategoryPathFromNodes()，供 loadCategoryTree/deriveCategoryPaths/loadCategoryWritebackPage 复用，删除约40行重复的标签树加载+内存回溯；db.ts parseSearchQuery 对空/纯空白输入提前返回。行为保持（返回值/子树计数/分页顺序不变），后端 1151/1151 全绿 + typecheck + eslint 0 error。其余审查维度（依赖管理/类型安全/调试日志/N+1/重试正确性/TODO）审计通过无需改动。 |
| `AI-PERF-2` | 网关偏慢致 56 条书签域名兜底：换更快模型/网关后重跑整理 | P1 | ⏸ blocked-external | 2/2 | 非代码回归：自诊断/兜底/补跑三层防线均按设计工作。数字解码——分区预算 25s（TN_PARTITION_BUDGET_MS 默认），前端 PARTITION=4（organize.ts:435），21.4÷4=5.35s/条 精确吻合；诊断分支 providers.ts:312 命中条件=分区信号已中止且 preModelMs=25000−21400=3600<6000ms → 判定网关本身慢（非抓取挤占）。根因：网关速率从 8/31 实测 ~4.2s/条 下滑至 5.35s/条（约 +27%），4 条×5.35≈21.4s+抓取 3.6s 顶到 25s 墙。补跑（方案F，MAX_PASSES=2）未救回因每轮用同样 4 条分片+同一慢网关。处置（用户已拍板）：Settings→AI 换更快模型/网关后按原范围重跑；重跑安全——旧兜底建议被 delete-then-insert 替换（store.ts:417），needs_review=1 的兜底标签从未自动应用（store.ts:765），56 条在库中仍无已应用标签。安全速率线：PARTITION=4 下需 ≤~4.25s/条（最坏抓取 8s），舒适目标 ≤4s/条。完成判据：换网关重跑后 56 条获得模型标签、确认队列兜底项清零。若新网关仍 ≥5s/条，回退方案=分片 4→3 代码缓解（另立条目，需部署）。 |
| `UX-1` | 全局搜索跨页跳转：非图书馆页面输入关键词直接跳转 /library/all?q= | P2 | ✅ done | 2/2 | 此前 TopBar 只往当前 URL 写 ?q=，但只有 LibraryPage 消费该参数：在 /tags、/dashboard、/settings 等页面搜索毫无反应。现在非 /library/* 路由下输入会 navigate 到 /library/all?q=…（保留历史记录可后退），已在图书馆内的行为不变。新增 TopBar.test.tsx 覆盖两个分支。 |
| `UX-2` | 路由级文档标题：每个标签页显示当前页面（含公开分享页自有标题） | P2 | ✅ done | 4/4 | 此前 document.title 恒为 index.html 的 TagNest，多标签页无法区分。titleForLocation 为纯函数（/library/:scope 映射收件箱/全部书签/…，q 截断 24 字，tagIds 显示标签筛选），useRouteDocumentTitle 在 App 挂载一次；/s/:slug 由 SharePage 按分享标题自行设置。20 条单测覆盖映射与写入。 |
| `UX-3` | 中文输入法合成保护：Enter/Esc 不误触发提交、添加标签或执行命令 | P2 | ✅ done | 5/5 | 全仓此前零处 isComposing 判断：中文拼音选字按 Enter 会提前把拼音当标签添加（TagPicker/BulkActionBar/QuickAddDialog）、在命令面板执行首项、在新建表单提前提交。新增 shared helper isImeComposing（isComposing || keyCode===229）并在 12 个输入 handler（13 处）首行短路，TopBar 的 Esc 清搜索同样受保护。 |
| `UX-4` | 图书馆筛选切换：保留旧结果防闪屏、结果变化滚动复位、placeholder 期不翻页 | P2 | ✅ done | 3/3 | useBookmarks 加 placeholderData: keepPreviousData：换筛选/搜索词时不再每次闪骨架屏，旧结果保留到新结果到达（总数徽标处显示 Spinner 提示正在更新）。LibraryPage 在两处自动分页 effect 守卫 isPlaceholderData，避免拿旧数据的 cursor 去拉新查询的下一页；筛选/搜索/排序/密度变化时把内部滚动容器复位到顶部（AppLayout 只在 pathname 变化时重挂，search 变化不会自动复位）。 |
| `UX-5` | Editorial Ink 视觉升级：纸感表面、发丝线、中文衬线展示字与单一靛蓝强调色 | P2 | ✅ done | 5/5 | 展示字体 Space Grotesk → Bricolage Grotesque（变量 600–800），新增 Noto Serif SC 600 + JetBrains Mono 400/500；.atelier-serif 加 font-synthesis:none 让拉丁走 Instrument Serif 真斜体、中文保持正体宋体；.atelier-display 行高 0.94→1.04（CJK 不再拥挤）。新增 --paper-edge 内高光并折进 shadow-raised/float/overlay/modal，新增 .surface-paper 纸感渐变；仪表盘移除 8 色 TILE 彩虹方块改用单一品牌强调 + 语义 soft/ink 配色；内联 SVG 图标改 Lucide（Archive / TriangleAlert）；.atelier-eyebrow/.atelier-index 移入 @layer components 以便 text-* 覆盖；Field 的 w-* 覆盖 w-full 修复页头排序下拉被拉满宽。 |
| `AUDIT-1` | 全功能审查修复：会话静默续期、同步隐私边界、AI 收尾竞态与 P2/P3 加固 | P1 | ✅ done | 10/10 | P1：api.ts 401 单飞刷新并重试一次（request/requestNdjson/downloadBlob），15 分钟过期不再直接登出；sync-push 跳过 is_private/私密标签书签并上报 private_bookmark，delete 同样加隐私边界，LWW 跳过时不再 bump updated_at；organize 以 sawFinalizing 标记 + workers 结束后 GET 复核决定 /finalize。P2：保险库化清空 snapshot 列并删 R2 对象、快照缓存 1 年改 1 天；runList 仅首页 COUNT、similarBookmarks 池上限 5000；attachTags 与 /api/tags 计数套 PRIVATE_BOOKMARK_CLAUSE；分享密码复用 auth_attempts 限流并校验最少 6 位；tags/merge 源标签查询分片；import commit 开始即原子消费 staging、计数按实际提交结果；feed 手动跟随重定向逐跳 SSRF 校验 + 5MB 响应上限；consumeAiCredit 改 CAS 条件扣减并记真实扣减量；bookmarks/[id] 拒绝写保险库/私密标签行；Feeds/CollectionDetail/AiSection/ApiKeysSection 补 QueryErrorState。P3：Functions CSP 与 _headers 对齐、last_used_at 每小时最多写一次、settings 布尔严格判定、export 三格式改分页背压流、import 日志走 logger。未纳入本轮：巨型文件拆分与 collect.ts 批量化（需单独排期）。 |
| `VER-1` | 设置 → 关于 TagNest 展示线上构建版本与 GitHub 提交 | P2 | ✅ done | 4/4 | /api/health 增加 commit/branch（取 Cloudflare Pages 运行时 CF_PAGES_COMMIT_SHA/CF_PAGES_BRANCH，wrangler 部署时自动附带 git 提交元数据）；Vite 构建注入 __APP_VERSION__/__APP_COMMIT__；AboutSection 用 useAppHealth 展示版本、线上构建标记、GitHub 提交短 SHA（链到 /commit/<sha>，缺失时回退到打包时提交）与仓库链接；BUILD_VERSION → 2026-12-31-about-version。 |
| `CAT-2` | 分类方案 v2：固定两级（领域 › 站点）+ 受控领域词表 + 导入导出与旧数据整理 | P1 | ✅ done | 15/15 | 根因：v1 让模型按批次自由发明 1-3 级 path，跨批次/分片产生领域同义分裂、父子不一致与三级碎片。v2 固定两级：L1=13 个受控领域（模型只从词表选 domain，未知→其他），L2=由 URL 经 canonicalSiteLabel 确定性派生（站点夹，长后缀品牌匹配），深度硬上限 2；CATEGORIZE_PROMPT_VERSION=2026-12-31 使旧缓存失效；新站点夹不再强制审核，兜底为 未分类 › 站点（needsReview）。旧数据：normalizeCategoryPath 折叠 >2 级为 [领域,最深层] 并在导出保留 originalPath；ensureCategoryPath(s) 命中同名节点后重挂规范父级；POST /api/category/normalize 原地重指向存量 placement（幂等）。传输：GET /api/category/export?format=json|html（CategoryExportDocument / Netscape HTML，含全部存活非私密书签），POST /api/category/import（JSON/HTML/CSV，urlKey 匹配本人书签，source='import'，未匹配只计数不删除，重复导入幂等），面板 CategoryExportPanel 提供下载/导入/整理。未纳入：旧空文件夹的自动回收（会影响标签/集合引用）。 |
| `CAT-3` | 收件箱分类界面重构：左侧分类目录 + 搜索工具条 + 站点分组网格，移除门户式冗余模块 | P2 | ✅ done | 9/9 | 根因：分类视图沿用门户式堆叠（问候 Hero + 统计卡 + 常用/最近访问条 + 全网热搜榜 + 顶部分类胶囊 + 底部热门标签 + emoji 分类图标），同一批书签重复出现在 4 个区块，与 Editorial Ink 设计系统和两级分类方案割裂（双层 h1、emoji、彩色渐变）。重构：CategoryView 改为浏览器书签文件夹式三块结构——左侧（移动端顶部）分类目录（全部 + 各分类，色点/图标 + 计数，lg 吸顶）、右侧工具条（范围标题 + 数量 + 搜索框，全部视图跨分类过滤，单分类过滤当前分类）、内容区（全部视图按分类编号分段，单分类按二级站点分段；未分类客户端按 siteFolderName 自动分桶为 未分类 › 站点）。移除了 Hero 问候/统计卡、常用/最近访问固定条（含 localStorage 置顶）、最近添加条、全网热搜榜、底部标签栏、emoji 分类图标与 CategoryView.css 私有动画；新增 LibraryPage 在分类模式下隐藏不适用的「排序方式」与「保存为智能集合」。未纳入：跨分类拖拽改分类、从分类视图直接批量打标/删除。 |
| `CAT-4` | AI 整理失效修复：显式批量任务不受保存时自动化开关门控，分类范围/文案/确认队列引导与未分类归并 | P1 | ✅ done | 13/13 | 根因（按影响排序）：(1) 批量整理复用保存路径门控 getEffectiveAiConfig/loadAiConfig（isModelReady 要求 autoTag||autoSummarize），用户只开摘要或两开关全关时，/ai/jobs/:id/run 拿不到 config，分类轨道静默退化为 未分类 › 站点 兜底、模型从未调用；且 categorize/rename 还额外要求 config.autoTag。(2) 默认 autoApplyThreshold=1 时建议只进待确认队列，运行完成却无任何写入，界面缺少明确引导，用户感知为「整理无效」。(3) RunPanel 分类轨道的「未分类」计数误用 untaggedBookmarks（无任何标签），与 resolveCategorizeScope 的「无主分类」口径不一致；补跑后 start() 返回首趟 job id，确认队列按过期 jobId 过滤出现空队列。(4) 已应用的 未分类 › 站点 兜底归属被当作已分类，默认范围不再覆盖，书签卡死在未分类；CategoryView 同时出现两个「未分类」分组。(5) 文案仍写域名兜底标签/三级分组/留在未分类，与 v2 两级方案不符。修复：config 拆出 isModelConfigured 与 loadAiConfig({requireAutomation:false})，批量调用方（run/suggest/alias generation）忽略保存时开关并强制 autoTag=true，保存路径 enrichBookmark 保持原语义；overview 新增 uncategorizedBookmarks 并在 resolveCategorizeScope/overview 中把 未分类 根下的 placement 视为待分类；RunPanel 按轨道取计数、补充「等待确认→全部应用」引导、统一 v2 文案；SuggestionReview 分类语境文案与 aria-label；AiSection/ai-readiness 拆分配置就绪与保存自动化；buildPrimaryCategoryGroups 合并 未分类 根；useOrganizeRun 返回末趟 job。保留默认阈值=1（人工确认，不改默认安全策略）。 |
| `CAT-5` | 减少分类落入「其他」：领域映射宽松归并 + 提示词将其他降为最后选择 + 缓存版本失效 | P1 | ✅ done | 7/7 | 根因：(1) 分类提示词写「拿不准时选「其他」」且「其他」描述为「无法归入以上领域」，分类轨道不抓正文只凭标题/网址/描述，模型信息不足时保守地大量选「其他」；(2) canonicalDomain 只做精确别名匹配，模型输出的带注释/未收录写法（「开发技术（编程）」「AI工具」「开发工具」「新闻资讯」「生活服务」等）全部静默落到 其他；(3) 旧答案被 ai:cat 缓存复用。修复：shared/categoryScheme 扩充常见模型同义词并新增 resolveModelDomain（精确→去括号注释→最长别名前缀/包含匹配；canonicalDomain 保持严格供导入导出），引擎 pickedDomain 与反馈改名改用宽松映射；提示词将「其他」明确为最后选择，信息不足时选最接近领域并降低 confidence/needsReview，补充知乎/B 站/Notion 等示例，常见站点类型提示；CATEGORIZE_PROMPT_VERSION → 2026-12-31.2 使旧缓存整体失效；docs/CATEGORY-SCHEME.md 同步。 |
| `UI-IA-1` | UI 信息架构重造：统一 PAGE_META、首页按任务优先级重排、书签库页内分区条、移动端底部栏纳入 AI 整理、设置分区归组、收件箱徽标口径对齐 | P1 | ✅ done | 20/20 | 根因：(1) 首页主按钮「添加书签」跳收件箱而非打开 QuickAdd；「需要你处理」把回收站/归档当待办，待分类缺失；「快捷入口」与侧栏重复。(2) 侧栏收件箱徽标用 stats.untagged（含已归档）与 inbox scope 口径不一致；分组中英双语且标签树组与标签管理页重名。(3) 书签库 5 分区只能经侧栏切换；移动端底部栏无 AI 整理入口。(4) 设置 13 分区平铺，移动端横向滚动。(5) 页头 eyebrow/index 各页硬编码且缺号，与侧栏顺序不一致。修复：新增 src/lib/pageMeta.ts（PAGE_META 16 项 + SCOPE_PAGE_KEY）作为侧栏/页头/标题单一事实源并接入 12 个页面；GET /api/stats 新增 inbox（活、未归档、无标签）与 inbox scope 严格同口径，Sidebar/Dashboard 改读 stats.inbox；首页重排为 待处理（收件箱/待分类/AI 整理）→ 书签体检 → 最近添加 → 书签库构成（全部/收藏/已归档/回收站）→ 热门标签 → 更多工具，Hero 主按钮打开 QuickAdd；LibraryPage 新增 ScopeTabs 页内分区条；MobileTabBar 改为 概览/书签/＋/整理/标签；TopBar 搜索占位符改自然语言并新增可见命令面板按钮；SettingsPage 13 分区归为 4 组 + 移动端 Select；侧栏分组标题改纯中文、标签树组更名「按标签浏览」。全部路由/深链/写操作/快捷键保留，未删减任何核心能力；BUILD_VERSION → 2026-12-31-ui-ia-redesign；方案文档 docs/UI-IA-REDESIGN.md。 |
| `VER-2` | 关于页版本信息优化：拆分应用版本 / 线上版本 / 本地版本，新增一致性状态与刷新入口，版本常量收敛到 shared/build.ts | P2 | ✅ done | 12/12 | 根因：关于页「版本」是 package.json 里从未变动的 1.0.0，既不能回答线上跑的是哪个版本，也不能回答当前页面加载的是哪个版本。修复：新增 shared/build.ts 作为唯一事实源（APP_VERSION=1.1.0 同步 package.json、BUILD_VERSION=2027-01-01-about-version），vite 定义 __APP_VERSION__/__APP_BUILD__/__APP_COMMIT__ 并烘焙进前端产物，functions/_lib/health.ts 复用同一常量并在 /api/health 新增 version 字段；AboutSection 重排为 应用版本(v1.1.0) / 线上版本(version + build，来自 /api/health) / 本地版本(version + build + 构建提交，来自当前 bundle) / 版本状态(与线上一致 positive；不一致 caution + 刷新页面 + 重新检查；无法确认 neutral)；appHealth staleTime 5min→60s；vitest.ui.config 复用 shared/build 常量；新增 tests/build-identity.test.ts 防止 package.json 与 APP_VERSION 漂移。 |
| `FE-1` | 统一调度骨架：scheduled_jobs 台账、/api/jobs/tick 内部入口（x-scheduler-key）、四类到期任务（订阅/备份/快照/链接巡检）与 /api/scheduled 查询 | P0 | ✅ done | 11/11 | 迁移 0030 新建 scheduled_jobs（user_id+kind 唯一，记录 last_run_at/last_status/detail/next_run_at）；functions/_lib/scheduler.ts 统一四类任务：feeds（每小时到期刷新，复用 feed-due.ts）、backup（按 daily/weekly 窗口，复用 backup-run.ts）、snapshots（7 天以上未更新快照，每用户每轮 1 条）、link_health（每 6 小时到期探测，复用 probeBookmarks 并把结果写入 health_* 列）；functions/api/jobs/tick.ts 仅接受 x-scheduler-key（timingSafeEqual），未配置 SCHEDULER_SECRET 返回 503，错误返回 401；每次执行写台账并返回 { ranAt, ran, counts }；/api/scheduled 返回本人各任务最近状态；/api/health 暴露 scheduler: configured|unconfigured。因 Pages Functions 无 cron，外部定时器（Cron Trigger / 任何能发 POST 的调度器）调用 /api/jobs/tick 即可驱动，未配置时功能静默停用。 |
| `FE-2` | 正文持久化与页内检索：content_text 抓取落库、/api/bookmarks/[id]/content、回填接口、搜索运算符 is:/after:/has: 与片段高亮 | P0 | ✅ done | 10/10 | 迁移 0031 为 bookmarks 增加 content_text/content_fetched_at/health_status/health_http/health_checked_at，并以 content_text 重建 bookmarks_fts（trigram，含 rebuild 回填与 WHEN 触发器）；page-content.ts 负责抓取（SSRF 拦截、600KB 上限、20k 字符截断、<20 字视为失败）并写入正文；[id]/content 提供 GET 读取与 POST 抓取，backfill 按需批量回填（默认 8 条、上限 20、并发 3）；parseSearchQuery 支持 is:favorite|archived|inbox|untagged、after:YYYY-MM-DD、has:snapshot|content，非法值回退为普通 token 保持兼容；LIKE 检索覆盖 content_text；搜索结果由 attachSearchSnippets 返回 searchSnippet，Bookmark 增加 hasContent 等可选字段。 |
| `FE-3` | 失效链接巡检闭环：探测结果落库、健康报告列出失效/存疑链接、组织页内处置（移入回收站） | P0 | ✅ done | 7/7 | probe 端点把每条结果写回 bookmarks.health_status/health_http/health_checked_at（受隐私过滤约束），失败仅告警不影响响应；buildHealthReport 返回 deadLinks / suspectLinks（上限 100）与 checkedCount；HealthPanel 新增「已记录的问题链接」区块，列出失效链接并允许逐条移入回收站，存疑链接仅提示不自动处理；探测候选由 scheduler 的 link_health 任务按 health_checked_at 最早优先选取(每用户 8 条)，未检查过的优先，形成持续巡检闭环。 |
| `FE-4` | 迁移导入适配：Pocket / Raindrop / Omnivore 画像识别、字段映射预览与 description/note/is_archived 落库 | P0 | ✅ done | 6/6 | 解析器识别 Pocket CSV/HTML、Raindrop CSV、Omnivore JSON 与 TagNest/通用 JSON/CSV/HTML，映射 description/excerpt/summary、note/notes、status/archived/is_archived（Pocket archived、Omnivore archive/unread 等）；preview 额外返回 detected、mapping、newCount（扣除重复后的实际新增数）；commit 写入 description(≤2000)、note(≤20000) 与 is_archived；ImportPage 展示 4 列统计（共解析/将新增/重复/无效）、识别画像与可折叠字段映射表。 |
| `FE-5` | Markdown / Obsidian 导出包：frontmatter + 正文可选、zip 打包、index 索引与设置页/导入页入口 | P0 | ✅ done | 6/6 | functions/_lib/zip.ts 实现零依赖 STORE 方式 zip（UTF-8 文件名、标准 CRC32、DOS 时间、中央目录 + EOCD）；export 新增 format=md：每条书签生成带 YAML frontmatter（title/url/created/updated/tags/collections/favorite/archived/snapshot）的 .md，文件名由 markdownSlug 生成（保留中日韩字符、去非法字符、附加 id 前 8 位防冲突），includeContent 默认对 md 开启以附带正文；集合写入 index.md；输出 application/zip；StorageSection 增加格式选项与「包含已抓取的正文」开关，ImportPage 导出区新增入口；单次最多 10000 条。 |
| `FE-8` | 自动规则引擎：条件/动作模型 + 四条触发路径 + CRUD/dry-run/apply/undo 端点 + 设置页规则面板 | P1 | ✅ done | 5/5 | migrations/0032_rules.sql 建 rules + rule_runs；functions/_lib/rules.ts 引擎（5 类条件 domain/url_prefix/title_contains/has_tag/source，动作加标签/集合/归档/收藏，cap 50 条、优先级 1-1000、dry-run 扫描 ≤200、全库应用 ≤2000、undo ≤1000 行）；POST 创建/列表、PATCH/DELETE、[action] 端点 dry-run/apply/undo；四条触发路径接线（manual 创建、import commit、sync-push 仅新行、feed 批写后 best-effort）；shared/types.ts 类型 + rules.ts hooks + SettingsPage「自动规则」面板（列表/开关/试运行/应用/撤销/编辑/删除 + 新建表单）；tests/rules.test.ts 17 用例。 |
| `FE-12` | 全库重分类正文桥接：content_text 作 pageExcerpt 输入 + 分类轨道「抓取缺失正文」向导 | P1 | ✅ done | 4/4 | loadBookmarkInputs SELECT 加 content_text，非空白时折叠为 pageExcerpt（EXCERPT_CHARS=500 截断）——方案A 弃实时抓正文后这是分类两轨唯一的内容输入来源；RunPanel 分类轨道新增「正文增强」区块，BACKFILL_BATCH=20/BACKFILL_MAX_ROUNDS=50 循环调用 /bookmarks/content/backfill 直至 remaining=0；useBackfillContent hook；tests/bookmark-inputs-content.test.ts 3 用例（折叠/缺失/截断）。target=all + kind=categorize 的全库 job 复用既有调度。 |
| `FE-13` | 分类可解释性与一键纠正：改判路径写 'modified' 反馈 + 建议行同步 + 只看待定过滤 | P1 | ✅ done | 5/5 | decideCategorySuggestions 加 opts.overridePath：split '>'/trim/≤3 段，单条 id 生效，placement 用新路径、feedback 记 'modified'、tag_suggestions.tag_name 同步为用户实际选择（"keep the record honest"）；apply 端点校验多 id + overridePath 返回 400；SuggestionReview 分类行新增改判控件（Pencil 打开行内路径输入，Enter/确认触发 accept+overridePath），三个分组视图全接线；工具栏「只看待定」开关（confidence < SAFE_THRESHOLD=0.8，即安全应用覆盖不到的行）；category-store 3 用例 + category-api 2 用例。 |
| `FE-14` | 标签治理：scheduled tag_governance 周巡检（合并/清理摘要）+ ensureTags 导入期别名归一 | P1 | ✅ done | 4/4 | ensureTags（manual/import/sync-push/feed 唯一写入口）对未命中名称增加别名遍历：SELECT tags WHERE aliases IS NOT NULL，normalizeKey（大小写/全角/分隔符/复数）匹配 name+aliases，命中折叠到既有标签，失败 best-effort 降级为纯名称匹配；scheduler 新增 tag_governance kind（7 天周期）：按用户扫描 tags 用量，归一化键冲突聚合为合并候选、0 关联标签为清理候选，摘要（merges/unused 各截 20）写 scheduled_jobs.detail 台账；tests/tag-alias-resolution.test.ts 8 用例（parseTagAliases 6 + ensureTags 别名 4 + 巡检 2）。 |
| `AOV3-1` | 确定性分类规则层：站点规则 > 关键词规则 > 导入目录 > 其他，主题标签与浅层级计划 | P0 | ✅ done | 6/6 | 新增框架无关共享规则层：160+ 站点规则保证同 host 唯一领域；12 领域双语加权关键词打分与可解释 reason；40+ 受控主题标签每项 ≤3；planHierarchy 仅当 (domain, site) ≥2 且站点名不跨领域同名时生成二级文件夹（规避 tags.user_id+name 全局唯一索引导致的跨领域改挂），深度恒 ≤2，扁平站点保留 站点:XXX 标签。 |
| `AOV3-2` | 自动整理服务、一键接口与导入即整理：近重复合并、主分类落库、updated_at 同步触发 | P0 | ✅ done | 6/6 | organizeBookmarks 单遍按 created_at 扫描，urlKey + 折叠 host 的 host|规范化标题近重复合并（合并标签/主分类并 soft-delete，sync-pull 传播删除）；写 accepted bookmark_primary_category(source='auto') 并 bump updated_at；插入即整理默认开启并输出报告；修复 PRIVATE_BOOKMARK_CLAUSE 缺 b 别名的真实 SQL 缺陷（真实 SQLite D1 适配层暴露，pattern mock 曾掩盖）。 |
| `AOV3-3` | 浏览器同步一致性与杂乱目录防护：sync-push 路径清洗、urlKey 双端 parity、writeback 同源 | P0 | ✅ done | 5/5 | sync-push 仅允许受控领域、成人隔离桶或用户既有合法根分类，拒绝书签栏 wrapper/AI session/未分类/临时/未命名等杂乱目录，避免云端分类树被污染并永久豁免自动整理；urlKey 服务端与扩展严格 parity（新增 mobile/AMP host、index/AMP 路径与 share_id/from_wx/_ga 等跟踪参数）；sync-pull 与 /api/category/tree?format=writeback 共享 tags.parent_id 派生路径，100% 一致。 |
| `AOV3-4` | 一键自动整理 UI、导入报告提示与 8 项量化验收（真实 SQLite 端到端评测） | P1 | ✅ done | 6/6 | tests/_support/sqliteD1.ts 用 node:sqlite 执行全部 32 个真实迁移；145 条仿真凌乱书签（含 16 条近重复、成人隔离、杂乱导入目录、中英混杂与长尾域名）端到端评测：覆盖率 100%、uncategorized=0、其他 4.76%、站点一致性 0 违规、重复率 0%、深度 ≤2 且无单书签站点文件夹、主题标签覆盖 95.2%、writeback/sync-pull 100% 一致、二次整理与二次浏览器计划零操作；带标签准确率 129/129。 |
| `AOV3-5` | 「其他」残留治理：领域根书签按站点分段、其他/未分类不再作为受保护浏览器分类、规则无解时沿用既有分类 | P0 | ✅ done | 6/6 | 三处真实成因：(1) CategoryView 把领域根下的书签（扁平化的单书签站点）统一渲染成「其他」小节，改为按站点 bucketBySite 分段；(2) 旧版写回的「其他」浏览器文件夹被 sync-push 接受为受保护 browser_folder，且 auto-organize 跳过所有 browser_folder，导致永远停在「其他」——现将 其他/其它/other 列入垃圾目录、auto-organize 对落在 其他/未分类 的 browser_folder 不再保护（仅在非其他受控分类时才保护），normalizeBrowserCategoryPath 亦拒绝 其他 顶级路径；(3) 规则无信号（source=default）且书签已有非其他分类时沿用原分类（keptExisting），避免确定性整理把既有正确分类降级为其他，面板同步展示 其他/保留/受保护 数量。 |
| `AOV3-6` | 长尾站点覆盖扩展：607 站点规则、域名线索启发式、教育后缀兜底与热门站回归测试 | P0 | ✅ done | 4/4 | SITE_DOMAIN_RULES 由 165 扩至 607 条（覆盖百度/微博/抖音/小红书/淘宝/1688/腾讯视频/QQ音乐/网易邮箱/东方财富/同花顺/智联/前程无忧/脉脉/贴吧外的主流中文站与 Notion/Zotero/Tripadvisor 等海外长尾）；新增 HOST_TOKEN_RULES 域名标签启发式（news./map./pay./learn./shop. 等，短 token 必须整标签匹配避免 mail→ai、example→exam 误命中）与 edu 后缀兜底；单测 9 用例，80 个热门站点断言全部脱离「其他」，并校验站点表唯一性与域合法性。 |
| `AOV3-7` | 「其他」长尾清零 v3.2：983 站点规则、具体度优先域名线索、TLD 后缀兜底、同注册域继承 | P0 | ✅ done | 7/7 | 站点表 607→983 条（补齐中文主流长尾与海外 SaaS/工具/媒体/航司/银行/招聘等，去重与域合法性校验）；HOST_TOKEN_RULES 扩充并按具体度打分（整标签 > 子串、长 token > 短 token，排除 TLD 段避免抢 matchTldRule）；TLD_DOMAIN_RULES 覆盖 .dev/.ai/.shop/.gov/.blog/.design/.travel/.cloud/.app/.io 等 14 类后缀兜底；organizeBookmarks 新增 foldHost 与 eTLD+1 同域继承（仅对 catch-all/无主分类书签生效，绝不覆盖已有正确分类），报告 inheritedCount 并在面板与 toast 展示。测试：规则表 13 用例含 100+ 长尾站点、TLD、注册域，端到端新增同域继承用例。 |

**当前执行队列**：空 —— 所有需求已进入终态。

<!-- END:BACKLOG-TABLE -->

---

## 六、来源映射

| 前缀 | 来源 | 说明 |
| --- | --- | --- |
| `F-*` | `docs/03-TagNest优化清单.md` | 净室重写前针对 tmarks 的 19 项优化；多数在 TagNest 中于设计阶段内化 |
| `O*` | `docs/PM-REVIEW-2026-08-01.md` 第二节 | 原始 12 项产品能力 |
| `Q*` | `docs/PM-REVIEW-2026-08-01.md` 第五节 | 质量/安全/体验优化需求 |
| `R*` | `docs/PM-REVIEW-2026-08-01.md` 第四节 | 风险项 |
| `B*` | 本台账建立时的全量审计 | 前述文档未覆盖、但代码审计中新发现的缺口 |
