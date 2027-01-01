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

---

## 6. v3.1 追加：针对「怎么还是那么多其他」的三处根因修复（1.4.1 / 2027-01-01-auto-organize-v3-1）

用户在 v3 上线后反馈仍看到大量「其他」。定位到三个叠加成因，全部已修：

### 6.1 目录页把领域根书签统称「其他」（前端）

`CategoryView` 的单分类详情里，直接挂在领域根下的书签（`planHierarchy` 把不足 2 条的平台站点扁平化到领域根）被渲染成 `SubSection title="其他"`。真实书签库多为「一站一条」，绝大多数书签都落在领域根，于是每个分类详情页都出现大块「其他」。现改为与未分类一致的 `bucketBySite(directItems)`：按站点名分段（如 `开发技术 › BBC`），不再出现「其他」标题。

### 6.2 旧「其他」被浏览器同步锁死（服务端 + 同步链路）

旧版写回在浏览器生成 `TagNest/其他`，扩展再把该文件夹路径回传 `sync-push`，被接受为受保护的 `browser_folder` 占位；`auto-organize` 又跳过所有 `browser_folder`，因此即便规则升级书签也永远停在「其他」。修复：
- `normalizeBrowserCategoryPath` 将 `其他 / 其它 / other / others` 列入垃圾目录，`/api/bookmarks/sync-push` 不再把「其他」文件夹写成受保护分类；
- `auto-organize` 仅在**非其他受控分类**下才尊重 `browser_folder` 保护，落在「其他 / 未分类」的旧占位一律可重分类（无需勾选「覆盖」）。

### 6.3 规则无解时会把既有正确分类降级为「其他」（服务端）

确定性规则对长尾站点（标题模糊）返回 `source='default'`，此前会覆盖原有（AI/手工）正确分类。现增加「沿用既有分类」保护：`source='default'` 且原分类不在「其他/未分类」时保持不动（报告 `keptExisting`），自动整理不会让「其他」变多。

### 6.4 长尾覆盖扩展（分类准确性）

- 站点规则 165 → **607 条**（百度、微博、抖音、小红书、淘宝/1688、腾讯视频、QQ 音乐、网易邮箱、东方财富、同花顺、智联/前程无忧、脉脉、主流英文站与长尾工具站；新增最长后缀优先的细化规则如 `finance.sina.com.cn`、`work.weixin.qq.com`、`scholar.google.com`）。
- 新增 `HOST_TOKEN_RULES`（11 类领域域名标签线索，短 token 整标签匹配，避免 `mail→ai`、`example→exam` 误命中）与 `EDU_TLD_PATTERN` 教育后缀兜底。
- 分类优先级：站点规则 → 主题关键词 → 域名线索 → 导入目录 → 教育后缀 → 其他。
- 新增 `tests/classification-rules.test.ts`（9 用例）：站点表唯一性与域合法性、80 个热门站点全部脱离「其他」、域名线索/TLD 行为、路径清洗拒绝「其他」。

### 6.5 用户可见的下一步

升级上线后，在「AI 整理」页点击一次 **「立即整理并同步」** 即会重算存量书签（旧「其他」锁定已解除，无需勾选「覆盖手工浏览器分类」），报告会显示「其他」数量、沿用原分类数量与受保护数量。

### 6.6 验证链（1.4.1）

- `npm test` ✓ **116 文件 / 1391 用例**（含 4 个端到端评测用例，新增「旧其他 browser_folder 自动修复 + 手工分类仍受保护 + 不降级既有分类」）
- `npm run test:ui` ✓ **34 文件 / 234 用例**
- `npm run backlog:check` ✓ **133 项 / 待办 0**

---

## 7. v3.2 追加：长尾「其他」清零（1.4.2 / 2027-01-01-auto-organize-v3-2）

用户反馈「刷新了，其他还是偏多，帮我补规则」。v3.1 修的是前端命名与旧保护锁，本轮针对真正落入分类域 `其他`（`source='default'`）的长尾书签，补四层确定性信号：

1. **站点规则扩至 983 条**：按 12 个领域补齐中文主流长尾（Gitee、InfoQ、掘金、语雀、WPS、坚果云、得物、闲鱼、饿了么、丁香园、去哪儿、马蜂窝、12306、招商银行、BOSS直聘、天眼查等）与海外 SaaS/工具/媒体/航司/银行/招聘站点，脚本去重并校验小写裸主机名与规范域。
2. **域名线索按具体度打分**：`HOST_TOKEN_RULES` 扩充词根，匹配从「规则表顺序首个命中」改为「整标签 > 子串、长 token > 短 token」，并排除末段 TLD，使 `matchTldRule` 独立生效（避免 `.dev` 被当作普通 host token 抢先命中）。
3. **TLD 后缀兜底**：新增 `TLD_DOMAIN_RULES`（`.edu` / `.gov` / `.ai` / `.dev` / `.cloud` / `.design` / `.shop` / `.health` / `.travel` / `.finance` / `.blog` / `.game` / `.work` / `.app|.io`），长尾域名即使不在站点表也可落入合理领域。
4. **同注册域继承**：`organizeBookmarks` 在分类后建立 `foldHost` 与 eTLD+1（含 `.com.cn` / `.co.uk` 多段后缀）到领域的最优映射；`source='default'` 且当前无有效主分类的书签继承同域已确立的领域（如 `a.mytool.example` → `mytool.example`），报告 `inheritedCount`。**仅对 catch-all / 无主分类书签生效**，绝不覆盖已有正确的人工或 AI 分类。

验证：`npm test` 116 文件 / 1396 用例全绿（规则测试 13 用例含 100+ 长尾站点、TLD、注册域与具体度断言；端到端新增同域继承用例）；`npm run verify` 全绿；台账新增 AOV3-7，待办 0。

用户操作：升级上线后点一次「立即整理并同步」或分类页「重新整理其他」，报告将显示「其他 N 条 / 同域继承 N 条 / 沿用原分类 N 条 / 受保护 N 条」。若仍有残留，「其他」分组已按站点名分段，可直接按站点域名反馈以继续补规则。
