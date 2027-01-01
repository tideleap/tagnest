# P1 整理批次落地记录（FE-8 / FE-12 / FE-13 / FE-14）— 2027-01-01

> 批次目标：聚焦「整理 / 标签 / 分类」三条主线的自动化与可纠错性。依据 2027-01-01
> 需求讨论的四项优化点，全部按约定顺序完整落地。应用版本 `1.3.0`，构建标记
> `2027-01-01-p1-organize`。

---

## FE-8 自动规则引擎（任务 #11）

**动机**：标签 / 集合 / 归档动作高度重复（导入源固定、域名固定），应可由用户声明规则后
在写入路径上自动执行。

**实现**：

- `migrations/0032_rules.sql`：`rules (condition_json / action_json / enabled / priority)` +
  `rule_runs`（应用台账 + `undo_json` 支持撤销）。
- `functions/_lib/rules.ts` 引擎：
  - 条件五类：`domain`（含子域）/ `url_prefix` / `title_contains` / `has_tag` / `source`
    （刻意不支持 regex，规避 ReDoS）。
  - 动作：加标签（`source='rule'`）、加入集合（ownership 校验 + 追加到末尾）、归档、收藏。
  - 上限：每用户 50 条规则、条件值 200 字符、动作标签 10 个、试运行扫描 200 条、
    全库应用 2000 条、单次撤销 1000 行。
- 端点：`GET/POST /api/rules`、`PATCH/DELETE /api/rules/[id]`、
  `POST /api/rules/[id]/[action]`（`dry-run` / `apply` / `undo`）。
- **四条触发路径**（全部 best-effort，失败不阻断主流程）：手动创建、导入 commit、
  sync-push（仅新行）、feed 批写后。
- UI：设置页 → 体验与 AI → 「自动规则」（列表 / 启用开关 / 试运行内联结果 / 应用 /
  撤销上次运行 / 编辑 / 删除 / 新建表单）。
- 测试：`tests/rules.test.ts` 17 用例。

**已知边界**：`source` 条件只在创建瞬间可知，因此「应用到书签库」的全库扫描永远命不中
`source` 条件（端点注释已说明）。

## FE-12 全库重分类正文桥接（任务 #12）

**动机**：方案 A（批量分类不实时抓正文）落地后，全库重分类的唯一内容来源缺失——
`target=all + kind=categorize` 的 job 已存在，但输入只有 title/description。

**实现**：

- `loadBookmarkInputs` SELECT 增加 `content_text`：非空白时折叠为 `pageExcerpt`
  （`EXCERPT_CHARS = 500`），两轨（categorize / tagging）共用，不实时抓网页。
- 分类轨道（RunPanel）新增「正文增强」向导：显示缺失正文条数，「抓取缺失正文」按钮
  循环调用 `/api/bookmarks/content/backfill`（每轮 20 条、最多 50 轮）直至
  `remaining = 0`，展示已存 / 失败统计。
- `src/hooks/queries/organize.ts` 新增 `useBackfillContent`。
- 测试：`tests/bookmark-inputs-content.test.ts` 3 用例（空白折叠 / 缺失无键 / 500 字截断）。

## FE-13 分类可解释性与一键纠正（任务 #13）

**动机**：分类建议只有「接受 / 忽略」两态——判错了只能先接受再去书签页手工挪，且
纠错不进入学习回路。命中依据（reason）此前已展示，故范围收敛为改判 + 待定聚合。

**实现**：

- `decideCategorySuggestions` 增加第 5 参 `opts.overridePath`：
  - `split('>')` → trim → 最多 3 段；**仅单条 id 生效**。
  - placement 使用用户路径物化；feedback 记 **`modified`**（越用越准回路）；
  - `tag_suggestions.tag_name` 同步为用户实际选择的路径（"keep the record honest"）。
- `POST /api/ai/suggestions/apply`：`overridePath` 仅允许配 1 条 id，否则 400
  「改判分类一次只能处理一条建议」。
- UI（`SuggestionReview.tsx`）：
  - 分类行新增「改判」控件（Pencil 打开行内路径输入，占位「如 开发技术 > 前端开发」，
    Enter / ✓ 确认，Esc 取消），三个分组视图（书签 / 主题 / 层级）全部接线；
  - 工具栏新增「只看待定（N）」开关：过滤 `confidence < SAFE_THRESHOLD (0.8)`，
    即「安全应用」覆盖不到、必须人工过目的行。
- 测试：category-store 3 用例（改判路径物化 + modified 反馈 + 建议行更新；多 id 降级；
  trim + 3 段截断）、category-api 2 用例（透传生效 / 多 id 400）。

## FE-14 标签治理（任务 #14）

**动机**：导入与同步持续注入近似拼写标签（"frontend" vs 「前端」）；`ensureTags`
已有大小写 / 空白归一，但不认识 `tags.aliases`。

**实现**：

- **导入期别名归一**（`functions/_lib/db.ts` `ensureTags`）：名称未命中时，追加一次
  别名遍历（`SELECT id, name, aliases FROM tags WHERE aliases IS NOT NULL`），以
  taxonomy `normalizeKey`（大小写 / 全角 / 分隔符 / 复数折叠）匹配 tag 名 + 别名；
  命中即折叠到既有标签。`ensureTags` 是 manual / import / sync-push / feed 的唯一
  写入口，一处收口。别名遍历 best-effort：失败降级为纯名称匹配，绝不阻断写路径。
  新增导出 `parseTagAliases`（容错解析 JSON）。
- **每周治理巡检**（`functions/_lib/scheduler.ts`）：新 kind `tag_governance`，
  周期 7 天。按用户扫描 tags 及其 live 用量：
  - 合并候选 = 两个标签的 name/alias 归一化键冲突（链式冲突折叠为同一候选组）；
  - 清理候选 = 0 关联的书签标签；
  - 摘要（各截 20 条）写入 `scheduled_jobs.detail` 台账，仅观测、不自动改库。
- 测试：`tests/tag-alias-resolution.test.ts` 8 用例（parseTagAliases 6 + ensureTags
  别名 4 项为 3 个用例 + 巡检 2）。

---

## 验证与台账

| 检查项 | 结果 |
| --- | --- |
| `npm test`（后端） | 113 文件 / **1365 用例** 全绿 |
| `npm run test:ui`（前端） | 33 文件 / **231 用例** 全绿 |
| `npm run verify`（typecheck + lint + test:rules + themes + contrast + test:ui + build） | 全绿 |
| `npm run backlog:write/check` | **127 项 / 待办 0**（新增 FE-8 / FE-12 / FE-13 / FE-14） |
| 版本 | `APP_VERSION 1.3.0` / `BUILD_VERSION 2027-01-01-p1-organize`（package.json 同步） |

## 后续可选项（未纳入本批次）

- 规则引擎 UI 上的「从这条建议生成规则」快捷入口；
- 治理巡检摘要的前端面板（当前仅在 `GET /api/scheduled` 台账可见）；
- 标签合并候选的一键合并执行（既有 `/api/tags/merge` 已可手工完成）。
