# 2.2.3 实现与验证记录

## 1. 交付基线与制品指纹

| 组件 | 仓库与提交 | 数据库/产物体积基线 | 生产运行指纹 |
| --- | --- | --- | --- |
| Backend | `PreviewShipBackend` `master`：`f139983a` | 零新增 SQL 迁移，生产维持 Flyway `V55` | `revision 182`，镜像标签 `prd_2026-12-15-06-22-44`，摘要 `sha256:a35eb070775fa71196f79004f81c3fe9dc328bb6c2df71434710aec90589a304` |
| Console | `PreviewShip-web` `main`：`ad777d0d` | 主包 `assets/main-D3NrHIy4.js`：raw `223,696 B` / `gzip -6` `70,873 B` / edge gzip `71,404 B`（`<= 75 KB`） | ETag `"54e06fff31cd6d387a2e933f5df702a8"`，`https://previewship.com` 实测引用一致 |
| 公开根仓 | `PreviewShip` `main` | 仅包含本版本脱敏归档文档，无内部草稿或敏感数据 | `docs/version/2.2.3/` 与 `docs/version/README.md` |

## 2. 2026-12-15 生产 6 步只读终验实证（`PROD PASS`）

> **操作边界**：以下所有线上核验均严格保持 **100% 生产只读**（零生产写库、零写接口调用、零重启 Pod、零测试部署）；数据库核验仅使用只读账号并在会话级强制 `default_transaction_read_only=on` 与 `statement_timeout=15000`。

### 步骤 1 · 滚动发布与实例健康（PASS）

- 生产后端部署已滚动至 `revision 182`，副本状态 `1/1 Ready`、`0` 重启，上一版本 `revision 181` 副本已平稳缩容至 `0`；
- 运行镜像与预期完全一致：标签 `prd_2026-12-15-06-22-44`，镜像摘要 `sha256:a35eb070775fa71196f79004f81c3fe9dc328bb6c2df71434710aec90589a304`；
- 资源水位稳态正常：CPU `23m`、内存 `467Mi`。

### 步骤 2 · 运行态容器制品符号核实（PASS）

- 只读核验运行中容器 `/app/app.jar`（`87 MiB`），确认 2.2.3 全部 7 项核心新增/变更方法符号均已编译并生效：
  - `StripeBillingApi.acaciaRequestOptions()`
  - `SubscriptionRepository.findByStripeCustomerIdForUpdate(String)`
  - `SubscriptionPaymentService.backfillMissingChargeIds(Instant)`（及同包测试重载）
  - `StripeController.recordPaymentIdempotently(String, String, Runnable)`
  - `StripeController.retrieveInvoiceWithCharge(Invoice)`
  - `StripeController.withLockedSubscription(String, Function)`
  - `StripeController.recordStripeSubscriptionFact(String, Long, String, Map)`

### 步骤 3 · 公网只读探针与 Console 线上复核（PASS）

| 探针地址 | 预期状态 | 实测结果 | 备注 |
| --- | --- | --- | --- |
| `https://api.previewship.com/health` | `200` | `200` | `postgres` / `vercel` / `previewStorage` / `redis` 全部 `true` |
| `https://api.previewship.com/public/showcase/tags` | `200` | `200` | 正常返回公开标签聚合结果 |
| `https://api.previewship.com/auth/me`（匿名） | `401` | `401` | 未登录鉴权拦截正常 |
| `https://api.previewship.com/console/projects`（匿名） | `401` | `401` | 控制台接口鉴权拦截正常 |
| `https://previewship.com` | `200` | `200` | 页面 HTML 精确引用 `assets/main-D3NrHIy4.js`（raw `223,696 B` / `gzip -6` `70,873 B` / edge `71,404 B`） |
| `/showcase`、`/guides/share-react-tsx-artifact`、`/facts`、`/docs`、`/zh-cn`、`/fr` | 全 `200` | 全 `200` | `6/6` 公开及多语言路由全部正常响应 |

### 步骤 4 · 启动日志、自动回填与运行时基线（PASS）

- 应用完整启动耗时 `102.284s`，随后定时回填任务自动执行完成并输出聚合日志：`Stripe 付款退款回填完成: recorded=2, reconciledRefunds=1, filledChargeIds=179`；
- 启动至今全量日志统计：`ERROR = 0`、`WARN = 0`、`deserializeUnsafe = 0`；
- 无 `OutOfMemoryError`、无 Full GC 异常，运行容器 `/tmp` 与 `/app` 目录下无任何 heapdump 文件。

### 步骤 5 · 生产数据库严格只读核验（PASS）

- 会话保护核验：`SHOW transaction_read_only` = `on`，`SHOW statement_timeout` = `15s`；
- **迁移版本**：`flyway_schema_history` 最新记录为版本 `55`（`review delivery digest`，`success = true`），确认本版本零新增 DDL；
- **历史付款 `charge_id` 回填覆盖率（近 365 天聚合）**：
  - 总记录数 `total_365d = 202`；
  - 含 Stripe Invoice 记录 `with_invoice = 199`；
  - 已补齐 `charge_id` 记录 `filled_charge = 199`（带发票记录 `100%` 覆盖）；
  - 已补齐 `payment_intent_id` 记录 `filled_pi = 199`（带发票记录 `100%` 覆盖）；
  - 含发票仍缺失 `charge_id` 记录 `remaining_missing_with_invoice = 0`；
  - 其余 `3` 条无 `charge_id` 记录按聚合特征归类均为历史 `subscriptions_backfill` 来源的纯 Checkout Session 记录（无发票号、无支付意图号、无退款记录），属预期外延边界；
- **订阅激活事件去重（近 24 小时）**：`product_events` 中 `event_name = 'subscription_activated'` 共 `2` 条记录（`2` 个唯一 `event_id`），按 `event_id` 分组 `COUNT(*) > 1` 为 **`0`**，确认无新增双计；
- **内容风控队列积压**：`content_risk_checks` 当前处于 `PENDING`、`CHECKING`、`RETRYING` 状态的记录总数为 **`0`**。

### 步骤 6 · 回滚基线确认（PASS）

- 生产后端上一稳定副本集 `revision 181`（标签 `prd_2026-12-14-13-34-31`，摘要 `sha256:99d1981b1a88cf271199667169706b0bd5f1c59c0ffef2b997449029aade178a`）完好保留；
- Console 上一稳定基线 `7aa3f3f5`（主包 `main-pG9XcsG6.js`）已登记确认，详细回滚操作见 [配置、上线与回滚](release.md)。

## 3. 待自然流量持续观察的边界（24–48 小时）

以下 3 项场景依赖线上真实后续业务事件触发，已列入 24–48 小时观察清单，不提前宣称为线上实测完成：

1. 上线后首笔真实新购订阅在 Webhook 并发投递下的行锁串行与单次事件入库表现；
2. 上线后首笔后续退款命中已回填 `charge_id` 历史付款记录时的退款对账与状态更新；
3. 上线后首个触发内容风控 3 轮重试耗尽的新样本在前端的终态文案展示。
