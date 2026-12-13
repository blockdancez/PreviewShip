# 2.2.0 配置、上线与回滚

> **当前状态（2026-12-13）**：三仓代码已合入主干（Backend `master@83a4604b`、Console `main@b84ed217`、公开根仓 `main`）。后端 3 项新增能力开关（`previewship.edit.enabled`、`previewship.review.enabled`、`previewship.mcp.enabled`）默认关闭，待生产后端与预览网关发布及前置就绪后分步开启。

## 1. 上线前置核对

1. **数据库保留子域与迁移确认（只读）**：
   - 生产库当前为 Flyway `V48`，`V49`–`V54` 均为增量表/可空列与 `NOT VALID` 约束校验，向后兼容 `2.1.0` 后端，预计锁窗毫秒级；
   - 开启审阅子域前复核 `projects.vercel_project_name`、`projects.name` 及风控历史表中 `LOWER(...) = 'review'` 仍为 `0` 行（已于发布前只读预检确认全为 `0`）。
2. **审阅模式域名与证书**：
   - 确认 `review.previewship.net` DNS 与 HTTPS 证书就绪；
   - 新版 `previewship-nginx` 镜像已由 `backend/nginx/Dockerfile` 内置 `nginx/review-shell/`（清单 `9a989cdc...`）与 `nginx/review/` 模板。
3. **独立 TSX 转换服务（`linux/amd64`）**：
   - 若计划开启远程 MCP 的 TSX 在线转换能力，需提前部署无外网、只读、资源受限的 `linux/amd64` 转换服务，并配置后端转换端点；未就绪前保持 `previewship.mcp.enabled=false`。
4. **默认关闭的三项生产功能开关（按需分步启用）**：
   - `previewship.edit.enabled`（默认 `false`）：轻编辑上线开关；
   - `previewship.review.enabled`（默认 `false`）+ `previewship.review-origin=https://review.previewship.net`：审阅模式开关；
   - `previewship.mcp.enabled`（默认 `false`）：远程 Streamable HTTP MCP 开关。

## 2. 推荐分步发布顺序

1. **部署后端（`PreviewShipBackend` `master@83a4604b`）**：
   - 保持 3 项功能开关默认 `false` 完成滚动发布，核验 Pod `1/1 Ready`、`0` 重启、Flyway `V49`–`V54` 全部成功且无启动 `ERROR`/`WARN`。
2. **部署预览网关（`previewship-nginx`）**：
   - 基于 `backend/nginx/Dockerfile` 构建推送 `linux/amd64` 镜像并滚动更新，核验现有公开/密码预览路由及 `Cache-Control: private, no-store` 零回退，且审阅壳静态资源可正常加载。
3. **核验前端生产部署（`PreviewShip-web` `main@b84ed217`）**：
   - 核验公网首页、6 个新英文工具/指南页（`HTTP 200` + `hreflang="x-default"`）、`/.well-known/security.txt`、`/showcase` 无水合告警，以及在线 `main-*.js` `gzip -6` 体积 `<= 75 KB`。
4. **按需分步开启开关并做灰度冒烟**：
   - 先启用 `previewship.edit.enabled=true` 验证单项目轻编辑与同址回滚；
   - 再启用 `previewship.review.enabled=true` 验证独立审阅域、密码/令牌轮换与退订链接；
   - 最后待转换侧车就绪后启用 `previewship.mcp.enabled=true` 验证远程 MCP 与 OAuth PKCE/PAT 流程。
5. **可选包分发（需单独授权）**：
   - 线上主链路稳定后，另行执行 `previewship@1.1.0`、`@previewship/mcp-server@1.1.0` 的 `npm publish` 与手动触发 `.github/workflows/publish-mcp-registry.yml`。

## 3. 上线后 6 步只读核验与观察点

1. **集群与镜像核验**：确认后端与预览网关 Deployment 副本 `1/1 Ready`、`0` 重启，运行镜像与本次发布批次一致。
2. **启动日志与迁移核验**：只读检索 Pod 日志确认 Flyway `V49`–`V54` 成功且无新 `ERROR`/`WARN`。
3. **只读数据库核验**：确认 `flyway_schema_history` 最新为 `V54`（`success=true`），既有用户与部署表记录完整。
4. **公网 HTTP 只读探针**：复核 `/health`、公开与受保护预览、前端 6 条英文增长页、`/.well-known/security.txt` 及主包压缩字节。
5. **0–2 小时即时观察**：Pod 堆内存与 GC、审核与部署队列时延、4xx/5xx 比例、开关开启后的轻编辑/审阅错误日志。
6. **24–48 小时持续观察**：React/TSX 预览转化、轻编辑复用率、审阅链接打开与评论邮件投递成功率、新英文工具/指南页索引抓取状态。

## 4. 一键回滚基线

- **功能秒级止血（零重启/配置热回退）**：将 `previewship.edit.enabled`、`previewship.review.enabled`、`previewship.mcp.enabled` 任意一项或全部置回 `false` 即可关闭对应新入口，不影响存量部署与付费功能。
- **后端回滚**：回退至上一稳定生产发布（`2.1.0` 对应提交 `69e18f2bd166a78961e97d8fec2741e225f6fd6d`，生产 `revision 176`）；Flyway `V49`–`V54` 均为向后兼容增量变更，无需回滚数据库。
- **预览网关回滚**：回退至上一稳定生产网关镜像（`2.1.0` 对应 `revision 17`）。
- **前端回滚**：在托管平台一键回退至上一稳定生产部署（`2.1.0` 对应 `b1bd2f19461335e84ce41530be95c28997a517d6`），或对 `origin/main` 执行 `git revert`。
- **CLI / MCP 包回滚**：当前尚未推送 npm/Registry，若后续发布后异常可通过 `npm dist-tag` 将 `latest` 回指上一稳定版本。
