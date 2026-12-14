# 2.2.3 配置、上线与回滚

> **当前状态（2026-12-15）**：PreviewShip 2.2.3 后端（`f139983a` / `revision 182`）与前端 Console（`ad777d0d` / `assets/main-D3NrHIy4.js`）均已上线生产并完成 6 步只读终验（`PROD PASS`）。本版本零新增数据库迁移与零新增必填环境变量，100% 向后兼容上一稳定版本。

## 1. 上线配置与变更边界

- **数据库迁移**：零新增 DDL，生产库保持 Flyway `V55`（`review delivery digest`）。
- **配置变更**：无需新增或修改生产环境变量；Stripe Acacia 回填与并发幂等逻辑复用既有生产配置，应用启动后由内置调度器自动完成历史 `charge_id` / `payment_intent_id` 回填。
- **发布构件**：
  - Backend：`PreviewShipBackend` `master` 提交 `f139983a`，生产镜像标签 `prd_2026-12-15-06-22-44`，摘要 `sha256:a35eb070775fa71196f79004f81c3fe9dc328bb6c2df71434710aec90589a304`（`revision 182`）；
  - Console：`PreviewShip-web` `main` 提交 `ad777d0d`，线上主包 `assets/main-D3NrHIy4.js`（raw `223,696 B` / `gzip -6` `70,873 B` / edge `71,404 B`）。

## 2. 一键回滚基线

如上线后观察窗口内发现异常，可按以下基线秒级回退，且无需回滚数据库：

| 组件 | 上一稳定基线 | 回滚方式与兼容说明 |
| --- | --- | --- |
| Backend | `revision 181` · 镜像标签 `prd_2026-12-14-13-34-31` · 摘要 `sha256:99d1981b1a88cf271199667169706b0bd5f1c59c0ffef2b997449029aade178a` | 通过发布平台或集群 `rollout undo` 回退至 `revision 181`。数据库维持 Flyway `V55`，已回填的 `charge_id` / `payment_intent_id` 字段与旧版完全兼容，无需回滚数据。 |
| Console | 提交 `7aa3f3f5` · 主包 `main-pG9XcsG6.js` | 在托管平台一键回切至上一稳定生产部署，或对 `PreviewShip-web` `main` 执行 `git revert` 重新发布。 |

## 3. 24–48 小时持续观察清单

1. **首笔新购订阅并发**：核查上线后首笔新购订阅在多 Webhook 并发到达时，行锁串行无死锁/超时，`subscription_payments` 仅落 1 笔，`product_events` 中 `subscription_activated` 无同 `event_id` 双计。
2. **首笔后续退款命中回填 `charge_id`**：观察上线后首笔针对历史付款发起的退款事件能否通过本次回填的 `charge_id` 精确匹配并更新退款金额与时间。
3. **风控 3 轮耗尽新样本终态文案**：若出现触发内容风控 3 轮重试耗尽的新样本，复核服务端终态标记与前端展示文案一致，无长时间停留在检查中状态。
4. **运行时稳态基线**：持续关注后端实例 CPU/内存水位、启动及运行日志零新增 `ERROR`/反序列化告警、以及公网核心路由可用性。
