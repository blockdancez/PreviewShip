# PreviewShip 2.2.4

2026-12-15 PreviewShip 2.2.4 已完成后端生产发布及 6 步线上只读终验（`PROD PASS`）：

- **Backend（`PreviewShipBackend` `master`）**：`e8afaac9`（零 SQL 迁移，生产数据库维持 Flyway `V55`），生产已滚动至 `revision 183`（镜像标签 `prd_2026-12-15-21-53-07`，摘要 `sha256:ca6ade662906bc4bc8e0696d6067162134565096d5c8bbdd94165415c1e853f3`），`1/1 Ready`、`0` 重启、运行日志 `0 ERROR` / `0 WARN`；
- **Console（`PreviewShip-web` `main`）**：沿用 [2.2.3](../2.2.3/README.md) 基线 `ad777d0d`（零改动，线上主包维持 `assets/main-D3NrHIy4.js`）；
- **预览网关（`previewship-nginx`）**：沿用 [2.2.3](../2.2.3/README.md) 基线（零改动）；
- **公开根仓（`PreviewShip` `main`）**：归档本版本脱敏验证记录、发布说明与一键回滚基线。

## 核心修复摘要（3 项）

1. **内容风控 Fail-Closed 终态日志与告警分级**：
   - 在 `ContentRiskService` 中新增 `isFailClosedReviewCode` 与 `findTerminalReviewDiagnostic`，并在 `DeploymentWorker.logTerminalContentCheckUnavailable` 中区分业务拦截 Fail-Closed 终态与基础设施不可用故障；
   - 对 Fail-Closed 业务拦截终态改记 `WARN` 级别诊断日志而非基础设施错误级别，避免正常业务拦截误触发线上 P1 告警。
2. **静态视图扫描器去噪与误隔离收敛**：
   - 在 `ContentRiskStaticViews` 与 `ContentRiskScanner` 中新增 `isActiveOpaqueUriComponent`、`recordDecoderPosition`、`recordBenignDecoder` 等上下文识别能力；
   - 精准区分良性解码位置与活跃不透明 URI 片段，降低良性站点因通用卡片类名或无关 URL 解码模式被短暂误隔离的概率。
3. **LLM 风控复核 `SUSPICIOUS` 零锚点短路优化**：
   - 在 `OpenRouterContentRiskClient` 中新增 `shouldShortCircuitCategoryAnchorCorrection` 与 `categoryAnchorReferences`；
   - 当复核结论为 `SUSPICIOUS` 且未命中任何有效类别锚点时，直接短路多余纠偏轮次并输出 `INFO` 审计日志，减少无效重试与误判抖动。

## 文档导航

- [实现与验证记录](verification.md)：交付基线、制品指纹、2026-12-15 生产 6 步只读终验实证（聚合脱敏数据）与 24–48 小时观察边界。
- [配置、上线与回滚](release.md)：零迁移上线说明、生产发布状态、一键回滚基线（Backend `revision 182`）与 24–48 小时观察清单。
