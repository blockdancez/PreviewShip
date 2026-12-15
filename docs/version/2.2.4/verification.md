# 2.2.4 实现与验证记录

## 1. 交付基线与制品指纹

| 组件 | 仓库与提交 | 数据库/产物基线 | 生产运行指纹 |
| --- | --- | --- | --- |
| Backend | `PreviewShipBackend` `master`：`e8afaac9` | 零新增 SQL 迁移，生产维持 Flyway `V55` | `revision 183`，镜像标签 `prd_2026-12-15-21-53-07`，摘要 `sha256:ca6ade662906bc4bc8e0696d6067162134565096d5c8bbdd94165415c1e853f3` |
| Console | `PreviewShip-web` `main`：`ad777d0d`（沿用 2.2.3，零改动） | 主包 `assets/main-D3NrHIy4.js`（raw `223,696 B`） | ETag `"54e06fff31cd6d387a2e933f5df702a8"`，`https://previewship.com` 实测引用一致 |
| 预览网关 | `previewship-nginx`（沿用 2.2.3，零改动） | 无变更 | 维持 2.2.3 稳定运行基线 |
| 公开根仓 | `PreviewShip` `main` | 仅包含本版本脱敏归档文档，无内部草稿或敏感数据 | `docs/version/2.2.4/` 与 `docs/version/README.md` |

## 2. 2026-12-15 生产 6 步只读终验实证（`PROD PASS`）

> **操作边界**：以下所有线上核验均严格保持 **100% 生产只读**（零生产写库、零写接口调用、零重启 Pod、零测试部署）；数据库核验仅使用只读账号并在会话级强制 `default_transaction_read_only=on` 与 `statement_timeout=15000`。

### 步骤 1 · 滚动发布与实例健康（PASS）

- 生产后端部署已滚动至 `revision 183`，副本状态 `1/1 Ready`、`0` 重启，上一版本 `revision 182` 副本已平稳缩容至 `0`；
- 滚动就绪后静候 75 秒等待启动后 60 秒调度任务平稳完成；
- 运行镜像与预期完全一致：标签 `prd_2026-12-15-21-53-07`，镜像摘要 `sha256:ca6ade662906bc4bc8e0696d6067162134565096d5c8bbdd94165415c1e853f3`；
- 资源水位稳态正常：CPU `29m`、内存 `465Mi`。

### 步骤 2 · 运行态容器制品符号核实（PASS）

- 只读核验运行中 `revision 183` 容器 `/app/app.jar`（`87 MiB`），确认 2.2.4 全部 4 个核心类、8 项关键新增/修改方法符号均已编译并生效：
  - `ContentRiskService.isFailClosedReviewCode(String)`
  - `ContentRiskService.findTerminalReviewDiagnostic(Long)`
  - `DeploymentWorker.logTerminalContentCheckUnavailable(Long)`
  - `ContentRiskStaticViews.isActiveOpaqueUriComponent(ContentRiskText, int, int, int, int)`
  - `ContentRiskStaticViews.recordDecoderPosition(String, int)`
  - `ContentRiskStaticViews.recordBenignDecoder(String, int)`
  - `OpenRouterContentRiskClient.shouldShortCircuitCategoryAnchorCorrection(ContentRiskPrompt$Batch, OpenRouterContentRiskClient$ReviewState)`
  - `OpenRouterContentRiskClient.categoryAnchorReferences(ContentRiskPrompt$Batch, String)`

### 步骤 3 · 公网只读探针（PASS）

| 探针地址 | 预期状态 | 实测结果 | 备注 |
| --- | --- | --- | --- |
| `https://api.previewship.com/health` | `200` | `200` | `postgres` / `vercel` / `previewStorage` / `redis` 全部 `true` |
| `https://api.previewship.com/public/showcase/tags` | `200` | `200` | 正常返回公开标签聚合结果 |
| `https://previewship.com` | `200` | `200` | 页面 HTML 精确引用 `assets/main-D3NrHIy4.js`（ETag `"54e06fff31cd6d387a2e933f5df702a8"`，维持 Console `ad777d0d`） |
| `https://api.previewship.com/auth/me`（匿名） | `401` | `401` | 未登录鉴权拦截正常 |
| `https://api.previewship.com/console/projects`（匿名） | `401` | `401` | 控制台接口鉴权拦截正常 |

### 步骤 4 · 启动日志与运行时基线（PASS）

- 应用完整启动耗时 `53.361s`（`Started PreviewShipApplication`），启动后 60 秒回填调度任务平稳完成（`SubscriptionPaymentBackfillScheduler` 输出 `recorded=2, reconciledRefunds=1, filledChargeIds=0`），常驻清理与对账调度均正常运行；
- 启动至今全量日志统计：`ERROR = 0`、`WARN = 0`、`deserializeUnsafe = 0`；
- 无 `OutOfMemoryError`、无 Full GC 异常，运行容器 `/tmp` 与 `/app` 目录下无任何 heapdump 文件。

### 步骤 5 · 生产数据库严格只读核验（PASS）

- 会话保护核验：`SHOW transaction_read_only` = `on`，`SHOW statement_timeout` = `15s`；
- **迁移版本**：`flyway_schema_history` 最新记录保持版本 `55`（`review delivery digest`，`success = true`），确认本版本零新增 DDL；
- **内容风控队列积压**：`content_risk_checks` 当前处于 `PENDING`、`CHECKING`、`RETRYING` 状态的在途记录总数为 **`0`**。

### 步骤 6 · 回滚基线确认（PASS）

- 生产后端上一稳定副本集 `revision 182`（镜像标签 `prd_2026-12-15-06-22-44`，摘要 `sha256:a35eb070775fa71196f79004f81c3fe9dc328bb6c2df71434710aec90589a304`）完好保留，支持一键秒级回退；
- Console 与 `previewship-nginx` 本次零改动，详细回滚操作见 [配置、上线与回滚](release.md)。

## 3. 待自然流量持续观察的边界（24–48 小时）

以下场景依赖线上后续真实流量样本触发，已列入 24–48 小时观察清单，不提前宣称为线上实测完成：

1. Fail-Closed 业务拦截终态在真实触发后改记 `WARN` 级别诊断日志，且不再误触发基础设施 P1 告警；
2. 含通用卡片类名或无关 URL 解码模式的良性站点不再触发短暂误隔离；
3. `SUSPICIOUS` 复核结论命中 0 个类别锚点时，短路逻辑及对应 `INFO` 审计日志正常生效；
4. 后端实例 CPU/内存水位持续平稳，运行日志无新增 `ERROR` / OOM / Full GC 异常。
