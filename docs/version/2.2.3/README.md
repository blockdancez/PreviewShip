# PreviewShip 2.2.3

2026-12-15 PreviewShip 2.2.3 已完成后端与前端生产发布及 6 步线上只读终验（`PROD PASS`）：

- **Backend（`PreviewShipBackend` `master`）**：`f139983a`（零 SQL 迁移，生产数据库维持 Flyway `V55`），生产已滚动至 `revision 182`（镜像标签 `prd_2026-12-15-06-22-44`，摘要 `sha256:a35eb070775fa71196f79004f81c3fe9dc328bb6c2df71434710aec90589a304`），`1/1 Ready`、`0` 重启、运行日志 `0 ERROR` / `0 WARN`；
- **Console（`PreviewShip-web` `main`）**：`ad777d0d`，线上主包 `assets/main-D3NrHIy4.js`（原始 `223,696 B` / `gzip -6` `70,873 B` / 边缘传输 `71,404 B`，符合 `<= 75 KB` 体积门禁），公网关键路由全 `HTTP 200`；
- **公开根仓（`PreviewShip` `main`）**：归档本版本脱敏验证记录、发布说明与一键回滚基线。

## 核心修复摘要（6 项）

1. **Stripe 并发幂等、事件去重与 Acacia 账单回填**：
   - 在按客户维度处理订阅与付款回调时引入悲观行锁（`findByStripeCustomerIdForUpdate` / `withLockedSubscription`）与付款幂等写入（`recordPaymentIdempotently`），避免并发回调触发重复写库；
   - 通过 `recordStripeSubscriptionFact` 统一订阅事实写入并确保 `subscription_activated` 事件按稳定 `event_id` 去重，消除重复计费/激活统计；
   - 引入基于 Stripe Acacia API 选项的账单查询与历史补齐（`acaciaRequestOptions`、`retrieveInvoiceWithCharge`、`backfillMissingChargeIds`），上线后已自动补齐全部带发票历史付款记录的 `charge_id` 与 `payment_intent_id`（`199/199` 覆盖）。
2. **内容风控耗尽终态文案修正**：
   - 修正内容风控在 3 轮重试耗尽进入终态后的文案与状态展示，避免用户误判审核仍在进行中。
3. **Showcase 列表排序修正**：
   - 校准公开 Showcase 列表与标签展示排序逻辑，确保线上排序行为稳定一致。
4. **全站 TSX 8 语本地化与预水合对齐**：
   - 补齐 React/TSX 预览能力在全部 8 种语言下的页面文案、路由与元数据覆盖，对齐预渲染与客户端水合输出，消除多语言水合偏差。
5. **Quick Edit 抽屉预检与 5 处深链修复**：
   - 为轻编辑（Quick Edit）抽屉补充前置可用性预检与异常状态收敛，并修复站内 5 处深链入口的目标路径与上下文参数传递问题。
6. **发布成功冷启动引导优化**：
   - 优化首次/冷启动发布成功后的引导视图与后续分享动作路径，缩短用户从发布完成到分享协作的转化路径。

## 文档导航

- [实现与验证记录](verification.md)：交付基线、产物体积指纹、2026-12-15 生产 6 步只读终验实证（聚合脱敏数据）与 24–48 小时观察边界。
- [配置、上线与回滚](release.md)：零迁移上线说明、生产发布状态、一键回滚基线（Backend `revision 181` / Console `7aa3f3f5`）与 24–48 小时观察清单。
