# 2.1.0 实现与验证记录

## 2026-12-13 Wave 1（P0）本地与隔离环境全栈终验（`LOCAL PASS` · 待生产发布窗口）

> **状态边界**：以下所有通过结论均限定于 **本地开发机、独立回环隔离库（PostgreSQL 17.11 + Redis）与支付测试沙盒环境**；**生产环境尚未发布**，Vercel 托管边缘、生产网关升版、生产数据库物理瘦身、生产网络策略探活与正式商店结账页核验均列为「上线窗口待验项」，待授权发布后另行补录线上实证。

### 1. 代码基线与产物指纹

- **Backend（`PreviewShipBackend`）**：`origin/master` & `dev_2.1.0` = `69e18f2bd166a78961e97d8fec2741e225f6fd6d`（基于 `3857dd252ccfadae88066d0369a45f8d4fd31edf`，共 37 文件，`+1,788 / -115` 行）。
- **Console（`PreviewShip-web`）**：`origin/dev_2.1.0` = `b1bd2f19461335e84ce41530be95c28997a517d6`（基于 `36950478a1846056af6f5bcd6bf185025feab630`，共 83 路径：56 修改 + 27 新增；提交前规范 SHA-256 指纹 `f82f6a3719154896d318dab97800b04a9f4ad2c062a1eda6d308254683967216`）。`origin/main` 暂维持 `36950478a1846056af6f5bcd6bf185025feab630` 以避免提前触发 Vercel 生产部署。
- **公开根仓（`PreviewShip`）**：`cli/README.md` 修正 2 处 `share-claude-code-chat` 命令参数（`-a codex` → `-a claude-code`），并新增本脱敏版本目录；三仓全量敏感信息正则扫描均 `0` 命中，无内部草稿文件暂存。

### 2. 自动化门禁与包体基线

- **后端自动化测试**：
  - 全量 `mvn test`：`1,266 run / 0 fail / 0 error / 39 skipped`（39 项为既有需外部开关的集成套件）；
  - 计费权限、内容风控退避、Showcase、`HEAD` 放行、网关缓存头与归档清理定向回归：`109 / 109 PASS`（0 跳过）。
- **前端工程与 SEO 门禁（Node `v22.23.4`）**：
  - `npx tsc -b --noEmit`：`PASS`（0 error）；
  - `npm run lint`：`PASS`（0 error, 0 warning）；
  - `npm run test:unit`：**`473 / 473 PASS`**（0 fail, 0 skip）；
  - `INDEXNOW_ENABLED=false npm run build` & `npm run validate:seo`：`PASS`（15 必选路由、160 PROVEN 本地化路由、35 本地化 Hub、11 Bing 修复页、14 有界描述及 12 条精确 `HTTP 301` 规则全部通过）；
  - **既有工具链差异记录（非阻塞）**：在 Node `v24` 下 `2 / 473` 条 OAuth 获客标识旋转断言在旧冻结基线同条件可复现，基线 Node `v22.23.4` 为 `473 / 473` 全绿。
- **前端产物体积与合规资产（精确字节 / `gzip 6` 口径）**：
  - 同步主入口 `dist/assets/main-BPMstrWr.js`：**`222,050 B` raw / `70,368 B` gzip-6（`68.72 KiB` / `70.37 kB`）**，严格 `≤ 75 KB`；
  - 懒加载解锁弹窗分包 `dist/assets/deploy-unlock-dialog-Ce9xCblG.js`：`28,520 B` raw / `9,709 B` gzip-6（零泄漏至公网主包）；
  - `dist/.well-known/security.txt`（`349 B`）与 `/terms#abuse` 完好；`src/lib/content-uploader-experiment.js`（`v5` 34 路由分流）`0` 改动。

### 3. 隔离环境与无头浏览器端到端实测结果

以下测试均在独立回环 PostgreSQL 17.11（自动迁移至 Flyway `V48`）、本地 Redis、本地 Nginx 与合成测试账号上完成，测试完成后临时库已清理销毁：

1. **单项目 `$3.90` 交付包与支付沙盒闭环**：
   - 完成真实支付测试沙盒付款、官方签名 Webhook 投递、重投幂等、0 项目延迟建壳（付款前 `projects` 0 空壳、付款后仅建 1 项并回填 `target_project_id`）、回跳恢复、全额退款及净额归零验证；
   - 权限边界实测：`Free 15 MiB`、`Pass 50 MiB` 精确放行，超 `1 B` 返回 `413`；`50 MiB` 过期项目恢复放行，超 `1 B` 返回 `410` 且零会话/恢复记录；
   - 隐私底线实测：Pass 全额退款前后匿名访问密码项目均返回 `401`（带 `Cache-Control: private, no-store`）、正确密码返回 `204/200`，退款失去权益后禁止改密（`403`）且项目绝不降级 `PUBLIC`；到期时间夹具验证撤站生效；
   - `AccountType.INTERNAL` 隔离实测：登录态请求 Pro 月付、Pro 年付与单项目交付包三处结账入口均返回 `403`，外部支付调用增量与结账记录增量均为 `0`。
2. **结账 4xx/5xx 八语本地化与转化断链修复**：
   - 真实冻结后端注入结构化 `500`（原含中文服务端文案）与空体 `502` 覆盖全部 8 语 × 3 计费动作共 **`48 / 48 PASS`**（`0` 中文泄漏、`0` `"Unknown error"`）；
   - 跨进程实测已有效年付/月付重复点击 Pro 返回 `400 ALREADY_ON_HIGHEST_PLAN`（中性文案，无误导升级年付）、隔离 `READY` 项目与 `BUILDING` 恢复中点击 Pass 返回 `409 DEPLOYMENT_NOT_REDEPLOYABLE`（中性不可购文案，无误报任务进行中），未知业务码（`403/404/409/410` 等）严格回落动作级本地化兜底，兼容性浏览器断言 **`171 / 171 PASS`**；
   - 英法 `/deploy` 22 MiB 弹窗错误后草稿保留与同页重试 **`8 / 8 PASS`**；`/deploy` `0` 处 `target="_blank"` `/billing` 链接，`60 MiB` 仅推 Pro Yearly（`$3.90` CTA `0` 个）。
3. **英文 SEO、首屏、Showcase 与多视口实机复核**：
   - 12 条旧英文指南本地解析 `vercel.json` + `dist/` 实测 `GET/HEAD` **`12 / 12` 返回精确 `HTTP 301`**，单跳目标支柱页 `HTTP 200`，旧路由从 `sitemap.xml` 彻底移除；
   - 合法公开 Showcase 匿名 `HEAD/GET /public/showcase/pages/{id}` 返回 `200`（未知 ID `404`）；`GET /public/showcase/items?category=featured` 排除旧小游戏并实测后端耗时由 `4.32s` 降至 **`30.4 ms` 冷态 / `2.75 ms` 热态**；
   - 无头 Chromium 多视口实测：`/pricing` `1440×900` 与 `1366×768` × 8 语 **`16 / 16`** 全部 4 CTA 落入首屏（最大底边 `538px`）；`/` 桌面带草稿 `0` 次 `Loading publisher…` 灰态，移动 `390×844` 上传器顶边 **`193px ≤ 260px`**，点击 MCP 页签可见 `claude mcp add` 与 Cursor 深链；英文指南 `390×844` 冷开真实 `CLS` 为 **`0.0002–0.0091 < 0.05`**；`/showcase` 首排卡片 `y=241px ≤ 320px`、12 张标杆 0 破图且无静态点赞数；`320/360/390/768/1366/1440px` × 8 语多视口巡检 **`0` 横向溢出、`0` `pageerror`、`0` React `#418`**。

### 4. 2026-12-13 生产上线后只读实证（Backend + Console 已上线，零生产写操作）

1. **后端生产 6 步只读核验（PASS）**：
   - 运行实例：`revision 176`（`1/1 Ready`，`0` 重启，镜像标签 `prd_2026-12-13-12-24-19`），启动与运行日志 `0` `ERROR`/`WARN`；
   - 制品与配置：运行 JAR 命中 `V48__product_events_autovacuum.sql`、`ProjectPassService$CheckoutTarget`、`OpenRouterContentRiskClient$Sleeper` 与 `ShowcaseService$ShowcasePageView`；单项目交付包价格与 30 天配置已在运行环境加载；
   - 数据库只读核验：Flyway `V48` 已于 `2026-12-13 04:27:25 UTC` 执行成功（`7 ms`），`product_events` 表级 `autovacuum` 参数已生效；
   - 公网只读探针：`GET /health` `HTTP 200`（全部依赖为 `true`）、`HEAD /public/showcase/pages/3` 翻转至 **`HTTP/2 200`**、`GET /public/showcase/items?category=featured` 返回 **`HTTP/2 200`**（`Cache-Control: public, max-age=60, stale-while-revalidate=300`，旧小游戏已排除）、`GET /public/showcase/tags?category=featured` 仅返回 `[{"tag":"html","count":1}]`，匿名 `/auth/me` 与 `/console/projects` 返回 `401`。
2. **前端 Vercel Production 托管边缘与无头 Chromium 线上只读实证（PASS）**：
   - GitHub Deployment `8507094711`（`origin/main@b1bd2f19461335e84ce41530be95c28997a517d6`）达成 `success`；
   - **托管边缘**：**`12 / 12`** 条旧英文指南全部返回精确 **`HTTP/2 301`** 且单跳至目标支柱页 `HTTP 200`；**`7 / 7`** 非英语 `/<locale>/showcase/3` 全部返回 **`HTTP 200`**；`robots.txt` 仅含 `Disallow: /admin`；应用与鉴权路由均返回 `X-Robots-Tag: noindex, nofollow`；`/.well-known/security.txt` `HTTP 200`（`349 B`），`/terms` `id="abuse"` 唯一命中；主包 `main-BPMstrWr.js` `222,050 B` raw / **`70,881 B` 线上 wire gzip**（`≤ 75 KB`）；
   - **线上无头 Chromium 只读检查**：`/` 桌面零 `Loading publisher…` 且点击 MCP 页签可见 `claude mcp add` 与 Cursor 入口、`0` `pageerror`；`/pricing` `1440×900` 全部 `4 / 4` CTA 落入首屏（底边 `506–521px`）、`0` `pageerror`；`/` 移动 `390×844` 上传器顶边 `193px ≤ 260px`、`CLS = 0`；`/guides/upload-html-file` 与 `/guides/paste-html-get-url` 移动 `390×844` 实测 `CLS = 0.0000`、`0` 横向溢出、`0` `pageerror`；`/showcase` 14 张图片 `0` 破图、`0` 旧小游戏噪音；全上下文 `0` 条 `.previewship.net` Cookie。

3. **预览网关生产升版实证（PASS）**：
   - 运行实例已由 `revision 16` 滚动至 **`revision 17`**（镜像标签 `prd_nginx_2026-12-13-12-40-00`，`1/1 Ready`、`0` 重启、`0` 错误日志）；
   - 容器内生效配置命中 `map $uri $preview_directory_index`、`proxy_set_header X-Original-URI` / `X-Original-Method` 及 `add_header Cache-Control "private, no-store" always`；
   - 公网只读探针实测：3/3 线上密码保护预览子域匿名访问均返回 **`HTTP/2 401`** + **`cache-control: private, no-store`** + `x-robots-tag: noindex, nofollow, noarchive`，线上公开预览子域返回 **`HTTP/2 200`**。

### 5. 待收口基础设施尾项与持续观察项（如实记录）

1. **网络隔离策略生效依赖集群开关**：`NetworkPolicy` 清单已应用且无损业务外呼，但实测当前集群网络插件策略执行处于关闭态，实际阻断云元数据端点需集群侧评估开启或改在主机元数据层加固；
2. **`product_events` 在线物理瘦身待维护窗口**：当前表级 `autovacuum`（`V48`）已生效，历史物理空洞（`8,769 MB`）待运维在低峰窗口执行 `pg_repack` 及前后 90 天只读对账；
3. **非阻塞前端观察**：线上 `/showcase` 存在 1 条 React `#418` 水合文本差异（视觉与图片正常无破图，`/`、`/pricing` 及移动端均 `0` `pageerror`），已交前端开发排查修净；
4. **持续观察**：授权账号正式结账页跳转抽检（不扣款）及上线后 24–48h 风控 `UNKNOWN` 率（目标 `< 5%`）与 `v5` 50/50 队列稳定性。
