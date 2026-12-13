# 2.1.0 配置、上线与回滚

## 2026-12-13 Wave 1（P0）发布前置、执行顺序与回滚基线（待授权生产发布）

> **当前状态（2026-12-13 已发布全栈核心组件）**：后端 `69e18f2bd166a78961e97d8fec2741e225f6fd6d`（`revision 176`，含 `V48` 与单项目交付包配置）、预览网关（`revision 17`，`prd_nginx_2026-12-13-12-40-00`）及前端 `b1bd2f19461335e84ce41530be95c28997a517d6`（`origin/main`，Vercel Production Deployment `8507094711`）均已上线并通过只读探针核验；`NetworkPolicy` 清单已应用。剩余 2 项基础设施维护窗口尾项：集群网络策略开关/主机层元数据加固、低峰窗口 `product_events` 在线 `pg_repack`。

### 1. 发布前置核对

1. **正式支付商店商品与价格**：已在正式支付商店创建并核验 `$3.90 USD` 一次性「单项目交付包（30 天）」商品与价格（税务分类对齐既有月/年订阅商品，文案同步覆盖 30 天保活、密码保护、50 MiB 单次上传与去角标）。
2. **生产后端环境变量（向后兼容旧版后端）**：发布窗口需在生产配置中心补齐两项非敏感配置（不涉及密钥变更）：
   - `STRIPE_SINGLE_PASS_PRICE_ID=<正式商店 30 天单项目交付包 Live Price ID>`
   - `STRIPE_SINGLE_PASS_DAYS=30`
   - （既有 `STRIPE_SINGLE_PASS_AMOUNT_CENTS=390` 及其余 Stripe / OpenRouter 配置项保持不变。）

### 2. 严格推荐发布顺序（零中断、防前后端契约错配）

1. **配置就绪**：补配上述两项生产环境变量（兼容当前线上 `2.0.1` 后端）。
2. **先发后端（`PreviewShipBackend` `origin/master@69e18f2`）**：
   - 经既定生产流水线滚动发布，核验新 Pod `1/1 Ready`、`0` 重启、Flyway `V48` 成功、无启动 `ERROR`/`WARN`；
   - 只读探针核验：`GET /health` `200`、`HEAD /public/showcase/pages/{id}` 由 `401` 转为 `200`、`GET /public/showcase/items?category=featured` 响应快速且零旧小游戏。
3. **升版预览网关（`previewship-nginx`）**：
   - 基于 `backend/nginx/Dockerfile` 构建推送新镜像并滚动更新，核验 `X-Original-URI` / `$preview_directory_index` 生效、受保护预览响应携带 `Cache-Control: private, no-store`、公开预览正常返回 `200`。
4. **再发前端（`PreviewShip-web` `dev_2.1.0@b1bd2f1` 合入推送 `origin/main` 触发 Vercel 生产部署）**：
   - 核验 Vercel 托管边缘：**12 / 12 条旧英文指南返回精确 `HTTP 301`** 且单跳至目标支柱页 `200`、**7 语 `/:locale/showcase/:itemId` 返回 `HTTP 200`**、`robots.txt` 仅拦截 `/admin`、`/pricing` / `/showcase` / `/` 实机加载与主包体积达标；
   - 使用授权账号完成 1 次结账页跳转核验（确认进入正式托管结账页展示新版 `$3.90` 交付包说明，不执行真实扣款）。
5. **最后应用最小出向 `NetworkPolicy`**：
   - 应用 `backend/manifests/networkpolicy-block-metadata.yaml`，立即回归 `/health`、支付/OAuth/风控外呼连通性正常，并确认云元数据地址已被阻断。
6. **低峰维护窗口执行 `product_events` 在线瘦身**：
   - 按 [SQL 交付说明](sql/README.md) 先执行固定 90 天窗口只读对账，再由运维在维护窗口运行 `pg_repack` 在线重组，完成后复跑相同窗口对账确认行数与去重获客数 100% 一致且表总体积 `< 600 MB`。

### 3. 上线后核心观察点

- **0–2 小时即时观察**：后端 Pod 堆内存（`-Xmx512m`）与 GC、启动/运行日志 `ERROR`/`WARN`、Webhook 签名处理成功率、Vercel 12 条 `301` 与 7 语 `/showcase/:itemId` `200`、`/showcase` 匿名首字节耗时。
- **24–48 小时持续观察**：`$3.90` 单项目交付包转化与密码/大包触发占比、`needs_server_runtime` / `upload_size_bytes` / `file_extension` 埋点入库质量、内容风控 `UNKNOWN` 占比是否压降至 `< 5%`、`v5` 34 路由 50/50 分流比例无漂移。

### 4. 一键回滚基线

- **后端回滚**：回退至上一稳定生产发布版本（对应 `2.0.1` 提交 `3857dd252ccfadae88066d0369a45f8d4fd31edf`）；Flyway `V48` 仅为 `autovacuum` 存储参数调整，100% 向后兼容旧版后端，无需回滚数据库迁移。若需连同前端回滚，**务必先回滚前端再回滚后端**。
- **前端回滚**：在托管平台一键回退至上一稳定生产部署（对应 `2.0.1` 提交 `36950478a1846056af6f5bcd6bf185025feab630`），或执行 `git revert` 推送 `origin/main`。
- **预览网关回滚**：回退至上一稳定预览网关版本（后端保留缺少 `X-Original-URI` 时的兼容判定）。
- **网络策略回滚**：直接删除 `previewship-block-metadata-egress` 策略即可秒级恢复。
- **单项目交付包配置回滚**：移除 `STRIPE_SINGLE_PASS_PRICE_ID` 即可回退内联价格定义，不影响存量订阅与已生效 Pass。
