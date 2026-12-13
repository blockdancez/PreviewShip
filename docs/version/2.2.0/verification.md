# 2.2.0 实现与验证记录

## 1. 三仓交付基线

| 仓库 | 分支与提交 | 核心范围 | 冻结/构建指纹 |
| --- | --- | --- | --- |
| Backend（`PreviewShipBackend`） | `master` & `dev_2.2.0`：`83a4604b6ba382e60d358baaa147e29bc6eacd1b`（基线 `69e18f2bd166a78961e97d8fec2741e225f6fd6d`，71 文件） | Flyway `V49`–`V54`、单文件离线转换后端客户端、审阅模式（独立子域门禁/换密撤权/邮件退订与重试）、轻编辑 API 与项目改名、远程 Streamable HTTP MCP 与 OAuth PKCE/PAT、`nginx` 审阅壳与模板、本地库连接保护 | 冻结候选 `85d693ff...`；审阅壳 `manifest.json` `9a989cdc...` |
| Console（`PreviewShip-web`） | `main` & `dev_2.2.0`：`b84ed217efb04383ec1d4031fb783c07d5bb3ccd`（基线 `b1bd2f19461335e84ce41530be95c28997a517d6`，含 `/showcase` 水合修复） | 客户端零外部网络 JSX/TSX 编译与 3 步体验、审阅分享壳与评论/标记、轻编辑弹窗与幂等会话恢复、6 个英文工具/指南增长页、HTML/Markdown/TSX 在线工具与框架提示、API 参考补齐改名接口、`/.well-known/security.txt` | `HEAD^{tree}` `3366d100...`；`dist/` `66b02f08...`；共享编译件 `deb90199...`；审阅壳 `9a989cdc...` |
| 公开根仓（`PreviewShip`） | `main` & `dev_2.2.0`（基线 `65389933a5e56ec886aff455bd478661db72f018`） | 共享离线编译件 `2.2.0`、CLI `1.1.0`、stdio MCP `1.1.0`、MCP Registry 手动触发工作流、本版本脱敏归档 | 冻结候选 `55a25322...`；浏览器编译件 `deb90199...`；Node 编译件 `06c25f53...` |

## 2. 自动化与实测证据（按证据等级严格分列）

### 2.1 本地构建、单测与跨仓静态门禁（PASS）

- **Console 同目录三仓单测（Node `v22.23.4`）**：`495/495` 全部通过（含 2.2.0 新增 5 轮定向回归、API 参考与后端接口对照、8 语本地化与 `PATCH /v1/projects/{id}/slug` 鉴权说明验证）；`npm run validate:seo`（21 条必需路由、6 条英文单语页 `hreflang="x-default"` 与升级 PDF 指南真实 `lastmod`）通过。
  - 注：在 Node 24 下有 2 条既有 OAuth Cookie 轮换断言差异，在 Wave 2 之前冻结基线已可同等复现；项目基线运行时为 Node 22。
- **公网主包体积与冷开隔离**：`dist/assets/main-*.js` 原始 `223,227 B` / `gzip -6` `70,769 B`（`<= 75 KB` 门禁，较编译件引入前 `0 B` 主包增量）；首页冷开 `0` 次编译件或 WASM 请求；`src/lib/content-uploader-experiment.js` 零改动。
- **CLI & stdio MCP（`1.1.0`）**：`npm ci --ignore-scripts`、`npm run typecheck`、`npm run build`、`npm test`、`npm pack --dry-run` 全部通过；浏览器与 Node 20.19.5 编译同一图表夹具产出逐字节一致的 `1,679,884 B` 离线产物，断外链后交互正常且零外部请求；无网络/只读/非 root 容器隔离编译及 2 秒超时回收通过；真实安装 tarball 后的 CLI ZIP 打包与 stdio MCP 进程通过；`mcp/server.json` 通过官方 JSON Schema 校验。
- **Backend（`V49`–`V54` 与隔离库实测）**：Flyway `V49`–`V54` 全量表结构增量无整表重写、向后兼容现有 `2.1.0` 运行时；隔离 PostgreSQL 下完整集成测试、网关联合 QA 与三仓同源闭环通过：
  - 离线 React/TSX 经 Web、CLI、stdio MCP 三入口部署及编译中换稿恢复通过；
  - 审阅模式换密撤权、独立域名隔离、本地邮件退订与失败重试通过；
  - 轻编辑在首读 `503`/代理 `502`/关闭重开/刷新最新源等异常时序下始终收敛到同一部署、零重复建版，关闭期间已 `READY` 的成功确认、`BUILDING` 续轮询与他版推进对照全部通过；
  - 同址回滚、改名接口与 `X-API-Key` / MCP Bearer 鉴权边界通过；
  - 本地连接守卫（`LocalConnectionGuard`）确保 `application-local.yml` 仅允许回环地址连接，默认拒绝非本机数据库配置。
- **UI 实机视觉复核（UI-01~UI-07）**：桌面与移动端多轮增量实机复核通过，0 阻塞。

### 2.2 尚未实测 / 待上线后补证的边界（严禁写为已通过）

1. **生产后端与预览网关运行时**：需待生产后端、新版预览网关与独立 `linux/amd64` TSX 转换服务完成滚动上线后，按 [配置、上线与回滚](release.md) 执行 6 步生产只读核验与灰度开关放量验证。
2. **第三方内容审核外部供应商实时链路**：本机联测采用隔离桩与本地回环，生产真实外部审核供应商延迟与配额表现需上线后观察。
3. **正式托管 MCP 客户端与公共包分发**：`previewship@1.1.0`、`@previewship/mcp-server@1.1.0` 尚未执行 `npm publish`；`publish-mcp-registry.yml` 为纯手动触发，尚未提交官方 MCP Registry；远程 MCP 在正式 ChatGPT / Claude / Cursor 客户端的端到端 OAuth 联调待生产开启 `previewship.mcp.enabled=true` 后实测补证。
