# 自动整理 v3 落地记录（2027-01-01）

> 方案与诊断见 [`AUTO-ORGANIZE-V3.md`](./AUTO-ORGANIZE-V3.md)。
> 应用版本 `1.4.0` / BUILD `2027-01-01-auto-organize-v3`。

## 1. 目标与结果

用户导入凌乱书签后，系统无需配置模型、无需逐条确认，即可自动识别主题、去重、归类、生成浅层级与主题标签，并同步回浏览器书签分类。

| 验收指标（方案 §4） | 目标 | 实测（145 条仿真凌乱书签 / 129 条活书签） |
| --- | --- | --- |
| 覆盖率（`uncategorized = 0`） | ≥ 98% | **100%**（129/129，未分类 0） |
| `其他` 占比 | ≤ 10% | **4.76%**（6/126，排除成人隔离） |
| 站点一致性（同 host → 唯一领域） | 100% | **100%**（0 违规） |
| 重复率 | 0% | **0%**（16 条近重复全部合并） |
| 层级深度 / 单书签站点文件夹 | ≤ 2 / 0 | **≤ 2 / 0** |
| 主题标签覆盖率 | ≥ 70% | **95.20%**（120/126） |
| writeback 与 sync-pull 同步一致性 | 100% | **100%**（路径逐条相同） |
| 幂等性（二次整理 / 二次浏览器计划） | 100% | **100%**（0 新增、0 移动） |

附：带标签样例集分类准确率 **129/129（100%）**，无错分。

## 2. 实现范围

| 文件 | 作用 |
| --- | --- |
| `shared/classificationRules.ts` | 确定性规则层：`SITE_DOMAIN_RULES`、`TOPIC_KEYWORD_RULES`、`TOPIC_TAG_RULES`、`classifyBookmarkDeterministic`、`planHierarchy`、`normalizeBrowserCategoryPath` |
| `functions/_lib/auto-organize.ts` | `organizeBookmarks`：去重 → 分类 → 成人隔离 → 浅层级物化 → 主分类落库与 `updated_at` bump → 主题标签 → 报告 |
| `functions/api/organize/auto.ts` | `POST /api/organize/auto`（`ids` / `force` / `dedupe`） |
| `functions/api/import/commit.ts` | 导入即整理（默认开，`autoOrganize: false` 可关闭），NDJSON `result` 附报告 |
| `functions/_lib/urlkey.ts` / `extension/bg/sync-diff.js` | `urlKey` 双端 parity：mobile/AMP host、index/AMP 路径、跟踪参数 |
| `functions/api/bookmarks/sync-push.ts` | 浏览器目录清洗后才允许写 `browser_folder` 保护 |
| `shared/types.ts` | `AutoOrganizeOptions` / `AutoOrganizeReport` / `ImportCommit.autoOrganize` / `ImportResult.autoOrganize` |
| `src/components/organize/AutoOrganizePanel.tsx` | 一键自动整理入口、强制覆盖开关与报告面板 |
| `src/hooks/queries/autoOrganize.ts` | 按钮 mutation 与缓存刷新 |
| `src/hooks/queries/stats.ts` | 导入完成提示附自动整理摘要 |
| `tests/_support/sqliteD1.ts` | `node:sqlite` 真实 D1 适配层，执行全部 32 个迁移 |
| `tests/_support/autoOrganizeFixture.ts` | 145 条仿真凌乱书签语料 |
| `tests/auto-organize-eval.test.ts` | 8 项量化指标端到端验收 + 导入即整理 + 手工保护 + 路径清洗 |

## 3. 评测驱动发现并修复的真实缺陷

1. **生产级 SQL 缺陷**：`auto-organize.ts` 使用 `PRIVATE_BOOKMARK_CLAUSE`（引用 `b.` 别名）却写 `FROM bookmarks`，真实 SQLite 抛 `no such column: b.is_private`；原有模式匹配 mock 静默放过。已改为 `FROM bookmarks b` 并限定列别名。
2. **去重自匹配**：预先把全库索引进 `byKey` / `byNear`，每条记录都命中自身，导致 16 条近重复 0 合并。改为按创建顺序单遍扫描，只与更早的规范行比对，并让后续变体收敛到同一规范行。
3. **跨领域同名二级文件夹改挂**：`tags` 的 `(user_id, name)` 全局唯一索引使 `ensureCategoryPath` 在多个领域出现同名站点标签（如 `Example`）时把节点改挂到最后的领域，18 条已正确分类的书签被派生路径误判为 `其他`，并产生站点一致性违规。`planHierarchy` 现检测跨领域同名站点标签并扁平化（保留 `站点:XXX` 标签）。
4. **移动/AMP 近重复漏合并**：`nearDuplicateKey` 的 host 折叠口径弱于 `urlKey`。抽出 `foldHost` 统一两处口径。
5. **杂乱浏览器目录反向污染**：`normalizeBrowserCategoryPath` 初版放行任意顶级名，将 `临时 > 未命名` 固化为受保护分类。现仅允许受控领域、成人隔离桶或用户既有合法根分类，且过滤通用垃圾目录名。
6. **站点一致性报告口径**：按通用站点标签分组会把 `Example` 误报为违规；改为按真实 host 分组。

## 4. 验证链

- `npm run typecheck` ✓
- `npm run lint` ✓（含 `no-magic-tokens` / `no-offscale-tokens` / `require-focus-ring`）
- `npm run test:rules` / `themes:check` / `contrast:check` ✓
- `npm test` ✓ **114 文件 / 1369 用例**
- `npm run test:ui` ✓ **34 文件 / 233 用例**
- `npm run backlog:check` ✓ **131 项 / 待办 0**
- `npm run build` ✓

## 5. 已知边界

- 当前实现为零模型依赖的确定性方案；模型精修未接入，因此覆盖率与一致性不随模型可用性波动。语义极其模糊的长尾书签会落入受控的 `其他` 桶（仍为合法领域，不会成为 `未分类`）。
- `tags` 的全局名称唯一索引决定了二级站点文件夹不能跨领域同名；这类站点会被扁平化到领域下并以 `站点:XXX` 标签保留站点信息。
