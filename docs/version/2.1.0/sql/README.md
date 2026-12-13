# 2.1.0 SQL 交付与只读对账说明

目标环境：本地隔离库已通过 Flyway 自动迁移验证；生产库严格保持零手工写操作，由后端上线时通过 Flyway 自动执行 `V48`，物理空洞瘦身由运维在低峰窗口通过 `pg_repack` 在线执行。

## 1. Flyway 迁移清单（唯一正文位于后端仓库）

| 版本 | 唯一正文引用 | 目的与兼容边界 | 执行与回滚规则 |
| :--- | :--- | :--- | :--- |
| **V48** | `backend/src/main/resources/db/migration/V48__product_events_autovacuum.sql` | 收紧 `public.product_events` 表级 `autovacuum_vacuum_scale_factor = 0.05` 与 `autovacuum_analyze_scale_factor = 0.02`，防止后续历史清理后再次出现严重表膨胀 | 仅在 `V47` 之后由后端 Flyway 自动执行一次；无列/表结构变更，100% 向后兼容上一生产版本，回滚后端时无需回滚迁移 |

## 2. `product_events` 在线物理瘦身前后只读对账口径（运维低峰窗口）

> 本节仅提供只读对账模板与在线重组步骤说明，不修改任何 90 天内业务事实行。

1. **前置只读对账（固定截止时间窗 `[T0 - 90d, T0]`，确保重组前后完全可比）**：

```sql
SET TRANSACTION READ ONLY;

SELECT pg_size_pretty(pg_total_relation_size('public.product_events')) AS total_size,
       COUNT(*) AS rows_90d,
       COUNT(DISTINCT acquisition_id) AS distinct_acq_90d
FROM public.product_events
WHERE created_at >= TIMESTAMP '<T0>' - INTERVAL '90 days'
  AND created_at < TIMESTAMP '<T0>';

SELECT event_name, COUNT(*) AS cnt
FROM public.product_events
WHERE created_at >= TIMESTAMP '<T0>' - INTERVAL '90 days'
  AND created_at < TIMESTAMP '<T0>'
GROUP BY 1
ORDER BY 1;
```

2. **低峰窗口在线零锁重组（确认实例支持 `pg_repack`）**：

```bash
psql "$PRD_PG_URL" -c "CREATE EXTENSION IF NOT EXISTS pg_repack;"
pg_repack -d "$PRD_PG_URL" --table public.product_events --no-order
```

3. **验收标准**：
   - `pg_total_relation_size('public.product_events') < 600 MB`；
   - 重组后以完全相同的 `<T0>` 复跑上述两条只读 SQL，`rows_90d`、`distinct_acq_90d` 及逐 `event_name` 计数 100% 一致。
