# 配置、上线与回滚

## 2026-12-11 过期预览回流分流、ZIP 路径冲突预检与运维收尾（Backend / Console / CLI & MCP / MCP Registry 已上线）

本次增量为 `2.0.1` 轻量转化与稳定性收口（**零新增 Flyway SQL 迁移、零新增环境变量/配置项、零新增第三方依赖、零新增后端 `ErrorCode`**，不批量扫盘重写历史 `expired.html`）。获负责人正式授权后，**Backend（`origin/master@3857dd252ccfadae88066d0369a45f8d4fd31edf`、`ACK prd/previewship` `revision 174`）、Console（`origin/main@36950478a1846056af6f5bcd6bf185025feab630`）、`previewship@1.0.14`、`previewship-mcp@1.0.16` 及官方 MCP Registry `io.github.blockdancez/previewship@1.0.16`** 已全部完成发布与只读核验；预览网关 `ACK prd/previewship-nginx` 当前仍处于 `revision 16` 过渡态（后端保留兼容判定，待网关镜像滚动升版）。

1. **增量范围与生产上线实况**：
   - **Backend 生产部署（已完成并只读核验通过）**：`origin/master@3857dd252ccfadae88066d0369a45f8d4fd31edf`（7 文件，指纹 `5c09f581`），`ACK prd/previewship` 已滚动至 **`revision 174`**（镜像标签 `prd_2026-12-11-15-06-49`，`1/1 Running`、`0` 重启，启动日志 `0` ERROR/WARN）；运行制品经只读字节码核验已包含 `validateArchivePaths`、`DeployService` 同步预检、`GlobalExceptionHandler` `DeploymentArtifactException` `400` 映射及新版 8 语种「仅原发布者可恢复」`expired.html` 文案；公网 `GET https://api.previewship.com/health` 返回 `HTTP 200` `UP`，在线游客子域 `X-Robots-Tag: noindex, nofollow, noarchive` 正常；
   - **预览网关实时状态（过渡态）**：`ACK prd/previewship-nginx` 实测维持 **`revision 16`**（镜像标签 `prd_nginx_2026-07-28-10-04-54`，`1/1 Running`、`0` 重启；升版流水线尚在队列或待云效页内确认），后端 `PreviewTrafficService` 已启用 `Sec-Fetch-Dest / Accept` 过渡兼容，线上预览与统计正常，待后续网关完成升版后即可自动启用 `X-Original-URI` / `X-Original-Method` 透传与目录索引直达；
   - **Console 生产部署（已完成）**：由 `e5d9b7194be07d642e1ba0bf6cad06b03f534c94` 非强推更新至 **`36950478a1846056af6f5bcd6bf185025feab630`**（共 **19 文件**：16 跟踪修改 + 3 新增，推送前 `LC_ALL=C` 全集 SHA-256 为 `0d0ee048719801f873116ca64ae80340dc6d1a7f21e0319ee6568d622db22d8a`，远端 `ls-remote origin refs/heads/main` 核验一致）；触发 Vercel Production 自动构建部署并达成 **`success`**，GitHub Deployment ID **`8463992098`**，Vercel Deployment ID **`8pShoQbN23wSsPqU8CE38fHoZVxX`**；
   - **过期预览三环分流（`AC-01` ~ `AC-03`）**：
     - 新生成 `expired.html`（Backend `3857dd25` / `revision 174` 已生效）8 语种明示访客无法通过登录查看他人过期内容，次按钮收窄为原作者恢复；
     - Console 新增独立懒加载纯函数模块 `unavailable-preview-return.js` 与 8 语种文案模块 `unavailable-preview-auth-notice.ts`（零反向导入公网主入口），在 `/login` 与 `/register`（仅 Step 1）前置展示暖琥珀澄清条并提供本地化 `${buildLocalizedPublicPath('/try', locale)}?ref=expired_preview` 免登录试发分流，普通登录、`claim=1`、`plan=PRO_*` 严格零渲染；
     - `/projects?from=unavailable_preview` 未匹配态（含旧版无 `slug`、0 项目新号、非本人项目）切换暖琥珀诚实双按钮横幅（绝不渲染他人 `slug`、零付费按钮）：主按钮进纯净 `/deploy`，次按钮按方案 A 跳转 `/deploy?starter=ai_report`；懒加载 `deploy.tsx` 复用零依赖 `GUEST_STARTER_TEMPLATES`（携带合法 `?starter=` 或 `0` 项目时展示 3 枚示例芯片并自动预填，与 `?project=` 覆写更新互不冲突），命中本人过期项目时 100% 保持原 `$3.90` 通行证 / Pro 升级与 `AccountType.INTERNAL` 隐藏付费按钮契约；
   - **ZIP 文件/目录路径段前缀冲突双端 `HTTP 400 INVALID_ARCHIVE_PATH` 预检（`AC-04`）**：
     - Console `zip-preflight.js` 抽出与后端同构的 `registerArchivePathConflict` 并在中央目录扫描阶段同步拦截正反序文件/目录前缀冲突、显式目录与文件冲突及同名/大小写折叠冲突（同前缀兄弟文件如 `assets/images/hero` 与 `assets/images/hero-banner.png`、`__MACOSX` 元数据 100% 放行），同步升级 8 份 `deploy.json` 的 `errors.INVALID_ARCHIVE_PATH` 与 `errorActions.INVALID_ARCHIVE_PATH` 提示，选包阶段 0 次上传请求即阻断；
     - Backend 同步入口与落盘兜底统一收敛为既有 `HTTP 400 INVALID_ARCHIVE_PATH`，零宿主机路径泄露且零配额误扣（已随 `revision 174` 上线生效）；
   - **共享来源归因脱敏补修（`AC-02` / `AC-03` 隐私闭环）**：
     - Console `marketing-analytics.ts` 新增共享 `sanitizeMarketingReferrer` 并在采集写盘、读取存量 `localStorage` 原地自净、事件发送（顶层 `referrer` 与 `properties.{referrer,first_referrer,last_referrer}`）及 OAuth/API 归因载荷四处收口：剥离预览子域（`*.previewship.net` / `*.previewship.cc` / `*.mellowcade.com` / `*.previewship.local` / `*.previewship.test`）、本机回环预览地址及站内查询串中的项目 `slug`，预览子域收敛为非识别性规范来源 `https://preview.<rootDomain>`（其中 `preview` 为后端 `InternalSubdomains` 永久保留词，100% 兼容 `AdminAnalyticsRepository` 的 `preview_referral` 归因口径），常规外部来源不受影响；
   - **线上 5 项只读探针实测（`https://previewship.com`，零写操作）**：
     - 首页主包压降：`GET /` 返回 `HTTP 200`，主入口切换为 `/assets/main-Cv3K0OB2.js`，raw `222,028 B`、在线 `Accept-Encoding: gzip` 传输 **`70,877 B`**（较 `6069b4a` `203,437 B` 压降 **`-65.16%`**，远高于 `≥ 35%` 门槛；离线 `gzip 6` 为 `70,353–70,358 B` / `-65.42%`）；
     - 合规资产：`GET /.well-known/security.txt` 返回 `HTTP 200`、`text/plain; charset=utf-8`、`349 B`（与源文逐字节一致）；`GET /terms` 返回 `HTTP 200` 且唯一命中 `id="abuse"`（`count=1`）；
     - 无头 Playwright 交互与 Cookie 核验：`/login?returnTo=%2Fprojects%3Ffrom%3Dunavailable_preview` 可见渲染 `[data-unavailable-preview-auth-notice="true"]`，经语言选择器切 `日本語` 后渲染日语文案并点击直达 `https://previewship.com/ja/try?ref=expired_preview`（`html.lang="ja"`、`0` `pageerror`、`0` React `#418`），上下文 `0` 条 `domain` 命中 `.previewship.net` 的 Cookie。
2. **CLI / MCP 发包与官方 MCP Registry 同步（已完成）**：
   - **`previewship@1.0.14`**：已正式发布至 `npmjs.org`（`npm view previewship version` = `1.0.14`，`https://registry.npmjs.org/previewship/1.0.14` 返回 `HTTP 200`）；Node `v22.23.4` 构建与单测 `5/5` 通过；
   - **`previewship-mcp@1.0.16`**：已正式发布至 `npmjs.org`（`npm view previewship-mcp version` = `1.0.16`，`https://registry.npmjs.org/previewship-mcp/1.0.16` 返回 `HTTP 200` 且含 `"mcpName": "io.github.blockdancez/previewship"`）；Node `v22.23.4` 构建与单测 `3/3` 通过；
   - **官方 MCP Registry 同步**：触发公开根仓 OIDC 工作流 `publish-mcp-registry.yml`（Run ID **`48734728679`**，结论 **`success`**）；只读核验 `https://registry.modelcontextprotocol.io/v0/servers?search=previewship` 已返回 `io.github.blockdancez/previewship` `version: "1.0.16"`（`isLatest: true`、`status: "active"`），`PREVIEWSHIP_API_KEY` 为可选（`mcp/server.json` 声明 `isRequired: false`，注册表响应未标必填，等价 `isRequired === false`）；
   - **公开根仓归档**：同步更新 `docs/version/2.0.1/{release,verification}.md` 并经脱敏审计后非强推至 `origin/main`。
3. **回滚基线**：
   - **Backend**：`ACK prd/previewship` 回退至 `revision 173`（`origin/master@4dd9ab2893762a9e4f3d5dc34485609ece731845`，镜像标签 `prd_2026-12-10-10-17-06`）；
   - **预览网关**：`ACK prd/previewship-nginx` 当前即在 `revision 16`（镜像标签 `prd_nginx_2026-07-28-10-04-54`，后续升版后若异常可回退至此版，后端保留缺少 `X-Original-URI` 时的过渡兼容判定）；
   - **Console**：Vercel 一键回退至 `origin/main@e5d9b7194be07d642e1ba0bf6cad06b03f534c94`（GitHub Deployment `8457576600`）对应生产部署或执行 `git revert 36950478a1846056af6f5bcd6bf185025feab630`；
   - **CLI / MCP**：npm 已发布版本不可覆盖，如发现异常以补丁版本（`1.0.15` / `1.0.17`）向前修复，并重新触发 MCP Registry 工作流。

## 2026-12-11 Console 游客过期草稿解锁与水合首击保真补丁（`e5d9b71`）生产发布与回滚

本次为纯前端 Console 稳定性热修（零 Backend、数据库、K8s、CLI、MCP 或 Nginx 变更），重点修复游客过期草稿在刷新回查或跨标签并发场景下的表单锁死与水合前首击丢失问题。

1. **代码基线与变更摘要（已完成上线）**：
   - **代码基线**：Console 由 `94a42a3e661734df0fa55c650617fe6af3855983` 非强推更新至 `e5d9b7194be07d642e1ba0bf6cad06b03f534c94`（共 **25 文件**，`+1,831 / -133` 行），已触发 Vercel Production 自动部署上线；
   - **核心修复（4 项）**：① `/try` 与共享上传器（`InlineGuestUploader` / `ContentGuestUploaderExperiment`）在回查遇 `410/404` 过期草稿时自动解锁进度锁与表单并允许直接重发；② `#claim` 认领与回查遇 `5xx` 或断网时保留有效草稿可恢复；③ 缺失 `savedAt` 的历史草稿与 `429` 限流响应下防止已过期草稿复活；④ 跨标签页迟到 `201` 响应保护及水合前首击 `Paste HTML` 意图保真（`pre-hydration-uploader-intent.ts`）；
   - **线上主包基线**：离线 `gzip 6` 为 `69,283 B`（raw `218,669 B`），线上主包 `main-2inWxvnq.js` 在线 gzip `69,811 B`（较 `6069b4a` 压降 **`-65.68%`**）。
2. **回滚基线**：
   - **Console 回滚基线**：提交 `94a42a3e661734df0fa55c650617fe6af3855983` / Vercel Deployment **`7oBsH1BSv9WdFe94n84CTsGf9RYX`**（GitHub Deployment `8435010395`），可在 Vercel 一键回退或 `git revert e5d9b7194be07d642e1ba0bf6cad06b03f534c94`。

## 2026-12-10 Console 性能瘦身增量补丁（AC-16）生产发布与回滚

本次为纯前端 Console 增量性能补丁（零 Backend、数据库、K8s、CLI、MCP 或 Nginx 变更），通过交互按需唤醒轻量上传壳、按路由/语种精细分片、`me-session` 离线重连状态同步及无前缀路由语言保持修复，在不破坏 `v5` 34 路由实验边界与 PSL 合规资产的前提下，将公网首屏 JS 体积全面压降至 `≥ 35%` 目标线以下。

1. **代码基线与部署记录（已完成）**：
   - **代码与指纹**：Console 由 `5dde1794db2643239e80bc0f6b8f9d18504dd865` 非强推更新至 `94a42a3e661734df0fa55c650617fe6af3855983`（共 **63 文件**：43 处修改 + 20 个新增；推送前 63 文件全集 SHA-256 为 `95b82b4635a9ad2c6aeb19527fd902317d6012ed9684f32bfae37f1f3894cd5e`）；
   - **Vercel Production 部署**：自动构建部署状态 **`success`**，GitHub Deployment ID **`8435010395`**，Vercel Deployment ID **`7oBsH1BSv9WdFe94n84CTsGf9RYX`**。
2. **线上只读探针实测（全部基于 `https://previewship.com`，零写操作）**：
   - **首页 HTML 与主入口体积**：`GET https://previewship.com/` 返回 `HTTP 200`，引用主入口切换为 `/assets/main-C4FanCwz.js`（raw `217,666 B`，在线 `Accept-Encoding: gzip` 传输 **`69,495 B`** / `69.50 kB`，较 `6069b4a` 旧基线 `203,437 B` 压降 **`-65.84%`**；离线同口径 `gzip 6` 为 `68,947–68,954 B`，降 **`-66.11%`**）；
   - **PSL 合规资产**：`GET https://previewship.com/.well-known/security.txt` 返回 `HTTP 200`、`content-type: text/plain; charset=utf-8`、`349 B`（`Expires: 2027-11-30T00:00:00Z` 与 `/terms#abuse` 完好）；`GET https://previewship.com/terms` 返回 `HTTP 200` 且唯一命中 `id="abuse"`（`count=1`）；
   - **公开定价页**：`GET https://previewship.com/pricing` 返回 `HTTP 200`，命中 `$3.90` 单项目通行证且零 `rolling 1-month guarantee` / `rolling 12-month guarantee`；
   - **真实 Chromium 线上只读交互与日语导航**：冷缓存打开 `/` `0` `pageerror`、`0` React `#418`、`0` JS 报错，静置期零预拉重型上传器；点击切 HTML Tab 并键入 `'<h1>ReadOnlyCheck</h1>'` 后按需加载 `inline-guest-uploader` / `query-provider` 等分片，替换后焦点仍保留于 `TEXTAREA` 且草稿完整无损（未触发任何发布提交）。冷缓存新上下文经语言选择器切换 `日本語` 进入 `/ja` 再点顶栏登录进入 `/login`，全链路保持 `html.lang="ja"`、`localStorage['i18n-lang']="ja"`、选择器 `JA`、表单呈现 `サインイン` 且零 `Sign In` 残留、`0` `pageerror`、`0` React `#418`。
3. **回滚基线**：
   - **Console 回滚基线**：提交 `5dde1794db2643239e80bc0f6b8f9d18504dd865` / Vercel Deployment **`JAp48DQa5VfTMRPFQLZAarz3MAEF`**（GitHub Deployment `8429187804`），可在 Vercel 一键回退或执行 `git revert 94a42a3e661734df0fa55c650617fe6af3855983`，无需触碰后端、数据库或 CLI/MCP。

## 2026-12-10 全链路流量与转化增长（2.0.1）生产发布与回滚

本次为全链路流量与转化增长（Backend + Console + CLI `1.0.14` + MCP `1.0.16`）生产发布，涵盖后端数据库迁移与商业化/访问统计接口、Console 首屏直发与主包拆包改版，以及公开根仓 CLI/MCP 免 API Key 24h 匿名秒发升级。

1. **后端生产发布与配置切换（已完成）**：
   - **代码与镜像**：后端提交 SHA `4dd9ab2893762a9e4f3d5dc34485609ece731845`（73 文件），生产版本标签 `prd_2026-12-10-10-17-06`（deployment `revision 173`）；Flyway 迁移 `V47` 执行成功（耗时 `124ms`）；
   - **预览网关**：当前保持 `revision 16`（标签 `prd_nginx_2026-07-28-10-04-54`），后端已内置在缺少 `X-Original-URI` 请求头时基于 `Sec-Fetch-Dest / Accept` 的过渡兼容逻辑；
   - **生产配置开关切换**：
     - `PREVIEWSHIP_CLAIM_NOTICES_ENROLL=true`
     - `PREVIEWSHIP_CLAIM_NOTICES_RECALL=true`
     - `STRIPE_SINGLE_PASS_AMOUNT_CENTS=390`
     - `STRIPE_REGIONAL_PROMO_COUNTRIES=BR,PT,TW,MX,CO,CL,PE,CR,AR,IN`
   - **上线只读探针**：`POST https://api.previewship.com/public/guest/deployments/lookup` 已确认返回 `404 PROJECT_NOT_FOUND`（非 `403`），路由与鉴权豁免生效。
2. **前端 Console 生产发布与线上只读核验（已完成）**：
   - **代码与部署**：Console 由基线 `6069b4a89436edbe1c2c13d7a35dfa4f972f8ce2` 非强推更新至 `5dde1794db2643239e80bc0f6b8f9d18504dd865`（106 文件），触发 Vercel Production 自动构建部署并达成 `success`（GitHub Deployment ID `8429187804`，Vercel Deployment ID `JAp48DQa5VfTMRPFQLZAarz3MAEF`）；
   - **线上只读探针实测**：
     - `GET https://previewship.com/.well-known/security.txt`：`HTTP 200`，`content-type: text/plain; charset=utf-8`，`cache-control: public, max-age=3600`（349 B，保持 RFC 9116 合规）；
     - `GET https://previewship.com/terms`：`HTTP 200`，命中唯一 `id="abuse"` 与 `abuse@previewship.net`；
     - `GET https://previewship.com/pricing` 与 `GET https://previewship.com/zh-cn/pricing`：均 `HTTP 200`，命中 `$3.90` 单项目通行证文案，且零 `rolling 1-month guarantee` / `rolling 12-month guarantee`；
     - `GET https://previewship.com/`：`HTTP 200`，线上主包切换为 `/assets/main-Bj145U3m.js`（raw `424.63 KB`，在线 gzip 传输 `135.67 KB` / `132.49 KiB`，较旧版 `203.94 KB gz` 压降约 `33.5%`），命中按语种/路由拆包 chunk（含 `public-content-client`、`public-page-copy-client`、`inline-guest-uploader-slot`、`pricing`、`use-deploy`），页面包含首屏上传器槽位 `data-inline-guest-uploader="homepage_hero_uploader"`（`min-h-[332px]`）与 `-a claude-code`；
     - `GET https://previewship.com/try`：`HTTP 200`，加载最新主包 `/assets/main-Bj145U3m.js` 与样式 `/assets/main-Bq6FUdSp.css`，关联分片 `use-deploy-DZwef1y5.js` 命中 `POST /public/guest/deployments/lookup`、`guest-deploy-CmzJQLDY.js` 命中 `hashchange`、`expired_preview` 与示例模板。
3. **公开根仓 `cli@1.0.14` 与 `mcp@1.0.16` 变更摘要与发包顺序**：
   - **变更摘要**：`cli@1.0.14`（12 文件）与 `mcp@1.0.16`（7 文件）支持免 API Key 24 小时匿名秒发、同目录覆写同一固定 URL、`0600` 本地凭据缓存、`/try#claim=<token>` fragment 认领提示，并统一将游客状态查询/轮询切换至 `POST /public/guest/deployments/lookup`（JSON 请求体传 `token`，零 URL query 凭据拼接）；同时明确 `--require-auth` / `--password` 需认证账号的边界提示；
   - **发布顺序**：严格按包依赖顺序先发布 `previewship@1.0.14`（`cli/`），待 npm 注册表可见后再发布 `previewship-mcp@1.0.16`（`mcp/`），并核验 `npm view previewship version` 与 `npm view previewship-mcp version`。
4. **回滚基线与注意点**：
   - **Backend 回滚基线**：`revision 171`（镜像标签 `prd_2026-12-08-13-37-38`）；Flyway `V47` 保持向前兼容，不删除已迁移列或审计/账本数据；如需紧急停用认领邮件可单独将 `PREVIEWSHIP_CLAIM_NOTICES_ENROLL` / `PREVIEWSHIP_CLAIM_NOTICES_RECALL` 切回 `false`；
   - **Console 回滚基线**：提交 `6069b4a89436edbe1c2c13d7a35dfa4f972f8ce2`（Vercel Deployment `FAFJirViXCcrVqHmXb7CKRzLKo4E`），可直接在 Vercel 回退部署或执行 `git revert 5dde1794db2643239e80bc0f6b8f9d18504dd865`；
   - **CLI / MCP 回滚边界**：npm 已发布版本不可覆盖，如发现异常以补丁版本向前修复。

## 2026-12-09 `previewship.net` 接入 PSL（阶段 A）上线与回滚

本次为纯前端静态合规发布（Console `a8ec022` → `6069b4a`，5 文件），上线主站 RFC 9116 `/.well-known/security.txt`（配置 `Content-Type: text/plain; charset=utf-8` 与 `Cache-Control: public, max-age=3600`）与免登录 `/terms#abuse` 滥用/安全举报指引，并完成 `fubb-github/list:add-previewship-net@0c182716` 离线预检。**后端、数据库、K8s 与其他端零改动**；上游 `publicsuffix/list` 保持 0 PR。

1. **阶段 A 发布顺序（仅发 Console）**：Console `6069b4a` 非强推至 `origin/main` 触发 Vercel Production 自动构建部署（`FAFJirViXCcrVqHmXb7CKRzLKo4E`）；上线后只读核验 `https://previewship.com/.well-known/security.txt` 返回 `HTTP 200`、`text/plain; charset=utf-8` 及一致实体，并核验 `https://previewship.com/terms#abuse` 免登录可达。
2. **阶段 B 上游 PR 与 DNS 前置顺序**：须依次完成公开 WHOIS 到期日续至距提交日 `> 2 年`、根域 `@` 代理并实测 `https://previewship.net/.well-known/security.txt` 全 HTTPS `302 → 200 text/plain`、开启 `abuse@`/`security@previewship.net` 邮件转发并实测收信及 30 天回复值守、校正 PR 正文草案并刷新用户数快照后，方可按授权向 `publicsuffix/list` 提交 PR；**取得真实 PR 编号后**再配置并长期保留 `TXT _psl.previewship.net` 并验证上游在线 CI 全绿。
3. **回滚与维护注意点**：
   - **阶段 A 回滚**：若前端上线异常，直接在 Vercel 回退至上一生产部署（对应 `Console a8ec022` / Vercel Deployment `4ZmdaN1yCLkKPeRLGEMLFapU6oTN`）或 `git revert 6069b4a`，对后端与数据库零影响；
   - **长期维护**：`security.txt` 须在 `2027-11-30` 到期前例行续期；PSL 合并后传播与回滚周期不可控，且不承诺解除既有第三方安全拦截。

## 2026-12-08 大包审核超限修复与内部账号选项 A 上线与回滚

本次为纯后端正向修复补丁（Backend `c170c02` → `7c9fd04`，6 生产源码 + 4 合成测试），收敛 `UPDATE`/`REDIRECT` 词法与词边界以消除大型引擎脚本虚假诱导更新候选，为 `1～40` 个真实分散候选超 `48,000` 字符的大工程增加四档原位切片自适应缩窗（同时保全完整锚点与原位证据校验），补齐完全未闭合超大 HTML 起始标签的 `AI_TAG_CHARS_AT_LEAST` 限额诊断，并按选项 A 豁免数据库中 `AccountType.INTERNAL` 账号的跨项目未确权疑似（`confirmed = false`）连坐，同时在渠道创建与锁内激活两处保留被隔离项目自身、任意 `confirmed = true` 确权记录、同摘要恶意确权及外部账号 7 天未决风控校验。**零新增 SQL/Flyway 迁移、零配置/依赖改动、零 Console/CLI/MCP/扩展改动**；策略版本维持 `2026-10-15-v10`，无需手工修改线上历史审计数据。

1. **发布顺序**：仅需发布 Backend。Backend `7c9fd04` 已非强推至 `origin/master`，由负责人通过既有云效 Flow 生产流水线执行构建、审批与 `ACK prd/previewship` 滚动更新，确认新 Pod `1/1 Ready`、`0` 重启、探针 `200`、运行 JAR 命中新类且日志无启动/Flyway/连接池报错；无需发布 Console。
2. **上线后观察（24～48 小时）**：
   - 核对线上审核日志与只读业务表，确认大型引擎包不再误触发 `DECEPTIVE_REDIRECT_OR_DOWNLOAD` 与 `AI_INPUT_BUDGET_EXCEEDED`，且 `INTERNAL` 账号新建项目在保留既有未确权审计记录的前提下自动恢复异步发布与后台审核；
   - 观察真实 OpenRouter 在缩窗后的单步耗时（`< 30,000ms`）与证据校验表现，同时核对被隔离项目自身重传、已确权记录与外部账号前置审核水位无漂移；
   - 持续监测 512 MiB 堆上限下的 GC 与高峰期单副本 CPU 表现。
3. **回滚基线**：策略版本维持 `2026-10-15-v10` 且零数据库迁移，如需回滚可直接经既有流程回退 Backend 至 **`revision 170`**（提交 `c170c02`，镜像 `prd_2026-12-07-17-51-26`，digest `sha256:f7ec0980873b17ffdb6aa8a2bc727907f4b3d8ae692cebe2c026f621695e6fff`），确认 `1/1 Ready` 与 `0` 重启。回滚保留全部安全历史、隔离记录与审核结果，严禁通过删除安全历史或强改 `HOLD`/`UNKNOWN` 为 `PASS` 来缓解。

## 2026-12-07 打包脚本审核与 ZIP 文件名兼容上线与回滚

本次为纯后端正向修复补丁（Backend `c74059c` → `c170c02`，7 文件），解除通用提交提取对 `BotFlow` 全包符号表的耦合以消除常规压缩打包 JS 误报 `ANALYSIS_BUDGET_EXCEEDED`，为含 Bot 端点的超大脚本提供单遍词法回退防绕过，补齐所有保留硬性限额及历史关切复核场景的非空结构化 `LimitViolation`，并在共享 ZIP 入口新增中央目录校验与 `UTF-8 → GB18030 → CP437` 受控编码回退。**零新增 SQL/Flyway 迁移、零配置项改动、零 Console/CLI/MCP/扩展改动**；策略版本维持 `2026-10-15-v10`。

1. **发布顺序**：仅需发布 Backend。Backend `c170c02` 已非强推至 `origin/master`，由负责人通过既有云效 Flow 生产流水线执行构建、审批与 `ACK prd/previewship` 滚动更新，确认新 Pod `1/1 Ready`、`0` 重启、探针 `200` 且日志无启动/Flyway/连接池报错；无需发布 Console。
2. **上线后观察（24～48 小时）**：
   - 核对线上审核日志与只读业务表，确认常规打包 JS 不再爆发 `ANALYSIS_BUDGET_EXCEEDED`；若偶发真实硬超限，确认告警 `limits` 字段恒非空且无文件名、源码或 URL 泄露；
   - 观察原非 UTF-8 ZIP 触发的 `ARCHIVE_READ_FAILED`（`MalformedInputException`）下降，同时确认残缺 ZIP、非法路径与重复路径拒绝契约正常；
   - 关注 512 MiB 堆上限下的 Pod 内存、扫描耗时与 Bot 外传首轮 `HOLD` 召回稳定；不自动批量重跑历史 `UNKNOWN` 记录。
3. **回滚基线**：策略版本保持 `2026-10-15-v10` 且零数据库迁移，如需回滚可直接经既有流程回退 Backend 至 **`revision 169`**（提交 `c74059c`，镜像 `prd_2026-12-06-23-09-37`，digest `sha256:142e17c20e88e675ef2b4fd49f5c73069692c985a41beb86eff5a4173368be94`）；若需同时避开昨日大包回归可回退至 **`revision 168`**（提交 `5fc9e145`，镜像 `prd_2026-12-05-18-23-46`，digest `sha256:c3248d4f30b0a7af433c7db5c69b0647f56c7dcc0b7172db403d17de3aa53140`）。回滚保留既有安全历史、隔离记录与审核结果，严禁清空安全历史或将 `UNKNOWN`/`HOLD` 强改 `PASS`。

## 2026-12-06 内容审核 P2 上线与回滚

本次为纯后端增量补丁（Backend `5fc9e145` → `c74059c`），补齐可执行脚本中 Bot 模板/变量目的地证据关联与主、备模型分步耗时及共享预算日志。**零新增 SQL/Flyway 迁移、零配置项变更、零 Console/CLI/MCP/扩展改动**；策略版本维持 `2026-10-15-v10`，`ai-timeout-millis=30000`、`max-ai-chars=48000`、`max-candidates=40` 与三轮自动复核策略保持原值。

1. **发布顺序**：仅需发布 Backend。Backend `c74059c` 已非强推至 `origin/master`，由负责人通过既有云效 Flow 生产流水线执行构建、审批与 `ACK prd/previewship` 滚动更新，确认新 Pod `1/1 Ready`、`0` 重启、探针 `200` 且日志无启动/Flyway/连接池报错；无需发布 Console。
2. **上线后观察（24～48 小时）**：
   - 在 Pod/SLS 日志中核对 `AI 审核分步完成` 与 `AI 审核未完成` 正常输出 `modelStep=PRIMARY|FALLBACK`、`model`、`elapsedMs`、`remainingBeforeMs`、`remainingMs`，且无文件名、源码、URL、回包正文或密钥泄露；
   - 关注全站审核通过率、`ANALYSIS_BUDGET_EXCEEDED` 与 `AI_UNSUPPORTED_EVIDENCE` 频次，确认文档/教程示例零误拦、同摘要已确权 `HOLD` 制品在公开渠道创建前直接拦截；
   - 持续监测 512 MiB 堆上限下的 Pod 内存与审核耗时；不自动批量重审历史 `UNKNOWN` 记录。
3. **回滚基线**：因策略版本、数据库结构与外部接口契约不变，若出现误拦或性能异常可直接按既有流程回滚 Backend 至上一版生产镜像（提交 `5fc9e145` / `ACK prd/previewship revision 168`，镜像 `prd_2026-12-05-18-23-46`，digest `sha256:c3248d4f30b0a7af433c7db5c69b0647f56c7dcc0b7172db403d17de3aa53140`）。回滚保留既有安全历史、隔离记录与审核结果，严禁清空安全历史或将 `HOLD`/`UNKNOWN` 强改 `PASS`。

## 2026-12-05 游客认领 P0 修复与 OAuth v1.3 上线与回滚

本次交付包含 Console `a8ec022`（`be775e7` → `a8ec022`）与 Backend `5fc9e145`（`54fc232` → `5fc9e145`，含 `bf8a27a`、`5fc9e14`）。零新增 SQL 迁移，沿用既有 V45/V46 表结构与配置，继续冻结模块 5 认领到期邮件（`previewship.claim-notices.enroll=false`、`previewship.claim-notices.recall=false`）与 `?ref=badge`。

1. **前端 Console 已上线**：Console `a8ec022` 已非强推至 `origin/main`，由 Vercel 自动完成 Production 构建部署（GitHub Deployment ID `8307724930`，Vercel Deployment ID `4ZmdaN1yCLkKPeRLGEMLFapU6oTN`，状态 `success`）。线上只读核对结果见[验收记录](verification.md#2026-12-05-游客认领-p0-修复与-oauth-v13-旋转并发治理)。
2. **后端待负责人发布**：Backend `5fc9e145` 已位于 `origin/master`，由负责人通过云效流水线执行生产滚动更新。前后端过渡期兼容性已隔离：`5fc9e145` 写入新 Cookie `previewship_rotate_acquisition_v2` 并清理旧名 `previewship_rotate_acquisition`（host-only 与 `.previewship.com` 父域），避免后端先发时旧前端因父域残留触发重复轮换；新前端 `a8ec022` 同时清理新旧两套 Cookie 的 host-only 与父域副本。在后端滚动完成前，新公开匿名事件（`guest_claim_cta_clicked`、`content_uploader_experiment_assigned`）、已登录认领客户端事件上下文放行及事务外 `guest_claim_failed` 补记尚未在生产生效，需待后端 `5fc9e145` 上线后完整闭环。
3. **上线后生产验收项**：待后端 `5fc9e145` 生产滚动就绪后，补验真实 Google OAuth 全链路（HTTPS 下 `.previewship.com` 父域 `previewship_rotate_acquisition_v2` 投递与双作用域清理、同源多标签并发不重复轮换、注册后自动认领同 `acquisition_id` 闭环）、`guest_claim_cta_clicked` / `content_uploader_experiment_assigned` / `guest_claim_failed` 生产落库，以及 `previewship.claim-notices.enroll` 与 `recall` 维持关闭。
4. **回滚基线**：
   - Console 回滚基线：提交 `be775e7`（`be775e7734d6c6e945c28b16bb459efd4db35054`）/ Vercel Deployment `d16XxVGECzPFaV9jQkJyAkFbezLe`（GitHub Deployment `8247573386`）。
   - Backend 回滚基线：提交 `54fc232` 对应上一版生产镜像。
   - 无数据库回滚。若单独回滚 Console 至 `be775e7`，后端 `5fc9e145` 不会向旧 Cookie 名写入父域残留，但将退回旧认领卡、过期边界修复、点击/分流埋点与 Web Locks 跨标签串行化；若需整体回退至发版前行为，建议同步恢复前后端基线。

## 2026-12-02 后端清理、迁移等待与停机

本增量只需发布后端，与前端、业务连接池容量及数据库结构无联动。当前为本地自测，发布由负责人安排。

1. 独立复验后使用已有流程构建镜像。选择旧实例每日清理已结束的时段滚动更新。旧实例仍运行旧事务和旧解锁逻辑。保留既有 V45/V46 迁移历史、Redis 整数并发计数和 Streams 消费组。新版为活跃并发计数增加同期限的 generation 键，计数重建后，旧执行者不能归还新版构建的并发位。无需预置或清理 Redis 键。
2. 先确认新实例 Flyway 校验成功并就绪，再退出旧实例。网站巡检补修后，Flyway 在 PostgreSQL 上持有会话级 advisory lock，以串行执行多个实例的迁移，并允许 V27 的并发索引构建完成。5 秒的 `lock_timeout` 仍只作用于迁移连接的单次数据库锁等待，业务连接沿用自身设置。若启动报 `55P03`，保留健康实例，核实阻塞来源。事务性迁移会回滚，解除外部阻塞后可以重试。曾在 V27 失败的环境，还需核对 Flyway history、索引定义及 `pg_index.indisvalid`、`indisready`。新配置不会重建历史失败留下的无效索引。
3. 观察旧实例停机时的租约释放和新实例的 pending 接管。仓库所用 Boot 3.4.3 默认每停机阶段 30 秒，部署清单的 Pod 总宽限为 90 秒。调度器在关闭事件后先给当前任务 5 秒，随后中断，单次 Redis 资源释放最多等待 2 秒。真实释放失败会记录告警，遗留的清理锁或执行租约由 TTL 回收，部署消息由后续消费者恢复。下次日常任务后核对制品候选数、实际删除数、耗时、文件错误与构建日志删除数。新版本首次执行日志清理会按 Free 期限分批处理历史积压的游客日志，可同时抽查一条期限内游客日志与有效 Pro 日志仍在。抽查 latest 访问、有效保留版本重发和到期策略。结合数据库事务年龄、阻塞会话与连接池占用评估线上效果。
4. 需要回退时可回退到识别 V46 的上一版后端镜像。已按既有期限清理的文件或日志不会随镜像回退恢复。旧镜像再次运行整轮长事务，避开清理窗口并关注迁移等待。

**曾在 V27 失败的数据库。** 首先核对 `public.flyway_schema_history` 中版本 27 的状态。用以下只读查询确认索引及其定义。历史 SQL 含 `IF NOT EXISTS`，后续启动可能记录迁移成功，同时留下同名的无效索引。

```sql
SELECT indisvalid, indisready, indislive, pg_get_indexdef(indexrelid)
FROM pg_index
WHERE indexrelid = to_regclass('public.idx_deployments_project_created_id');
```

空库尚未到 V27 时查不到该索引是正常的。若确认为 `public.deployments(project_id, created_at DESC, id DESC)` 的同名 btree 索引且 `indisvalid=false`，由数据库负责人安排维护窗口，确认无其他实例正在迁移或重建该索引后，在事务外执行 `REINDEX INDEX CONCURRENTLY public.idx_deployments_project_created_id`，再复核三个状态均为 true。若 V27 尚未登记成功，再启动修复版核对迁移历史。上述两个恢复场景仅在隔离库演练；索引定义不符或 history 有失败记录时需先单独核实其状态。

## 2026-12-01 增长 v5 后端发布顺序

1. 若已有 V45 发送器，先停止其领取并等在途请求结束，再由后端 Flyway 从 V44 顺序执行 [V45、V46](sql/README.md)，保留历史项目、归因数据和订阅记录。新认领入组 `previewship.claim-notices.enroll=false`、过期召回 `previewship.claim-notices.recall=false` 为默认值。新账本的提前提醒开关 `previewship.claim-notices.reminder` 默认开启，只处理已入组项目。
2. 全部实例升级至识别 V46 发送阶段的版本后，检查旧 Console 的发布、认领、通用 Billing 和管理员查询，再发布兼容新字段的 Console。通过测试支付、验签回调、原制品和原 URL 的恢复验收后，再开启入组与召回。单独开启前端 v5，记录首次有效曝光时间。
3. 需停发时关闭对应的 reminder、recall，暂停新入组时关闭 enroll。回滚前端可关闭实验或恢复前一版静态资源。后端回退版本必须识别已入组项目及持久幂等记录，否则旧提醒可能重发。保留 V45、V46 新列、账本及新旧邮件链接到通用 Billing 的能力。

## 2026-11-26 备用模型与审核输入

本次仅需发布 Backend，无 SQL。应用默认将 `gpt-6.1-terra` 配为 `max_completion_tokens` 并使用供应商默认温度，预算沿用 `max-output-tokens`。自定义网关若使用同类参数契约，可用 `PREVIEWSHIP_CONTENT_RISK_COMPLETION_TOKEN_MODELS` 指定逗号分隔的完整模型 ID；列表以外的模型继续使用 `max_tokens` 和零温度。配置适用于模型实际参与的每一次调用。

原格式超限时，后端在既有评分组内压缩候选元数据，48,000 字符上限和证据校验继续生效。上线后用合成内容核对主、备路由的返回、最终判定及耗时，再观察后台审核的字符超限和分组情况。历史终态没有自动重审；如需另行补审，须校验版本、留存制品和内容摘要后经过完整审核。可按现有流程回滚后端镜像，回滚会恢复旧参数和输入编码。

## 2026-11-24 审核未决处理

后端沿用现有配置、表结构和 API 字段。类别锚点缺失沿用单批一次纠正及整轮共享请求和时间预算，原疑似类别仍未核实则保留未决。解码预算日志记录部署 ID、审核阶段、超限维度、实际值和上限。能确定原文件时，部署详情通过既有审核提示返回上传相对路径，数值保留在运行日志。

1. 按现有流程发布 Backend、Console，再按各自流程发行 CLI、MCP 和编辑器扩展。新旧客户端继续使用现有失败码、审核提示和重试资格。可独立回滚应用版本，无新增迁移或历史回填。
2. 发布后使用自有样本验证三条链路。前置解码超限提示调整文件，后台复核中提示无需重新上传，符合条件的技术失败可用保留文件重试。已隔离版本通过完整安全复核后，再核对原链接实际恢复。
3. 使用 [隔离只读验收 SQL](sql/verify-content-isolation.sql) 按项目去重核对上线前审核失败和上线后撤销。按 SLS 既有告警流程分别配置业务基线及阈值，日志用部署 ID 关联原因。SQL 是最近一小时新部署的状态快照，历史撤销事件应以事件日志为准。

本地验证结果见 [验收记录](verification.md#2026-11-24-审核未决处理本地)。

## 2026-11-16 审核中转端点配置

在 `application.yml` 的 `previewship.content-risk` 下配置：

```yaml
# 完整请求地址，不自动追加 /v1 或 /chat/completions。
openrouter-url: ${OPENROUTER_URL:https://openrouter.ai/api/v1/chat/completions}
openrouter-api-key: ${OPENROUTER_API_KEY:}
```

可以直接将这两个配置改成中转平台使用的值；保留占位符时，也可通过 `OPENROUTER_URL` / `OPENROUTER_API_KEY` 注入。URL 允许 HTTP/HTTPS，空值、缺主机或非法 URL 在启动绑定时失败，不回退其它地址；主模型、备用纠正模型和各审核批次共用此端点。密钥读取次序保持配置值→`OPENROUTER_API_KEY`→本机 `FUBB_OPENROUTER_API_KEY`。

当前生产 profile 不覆盖这两个配置；若以后在 `application-prod.yml` 或外部配置中设置同名属性，应按 Spring 的实际覆盖次序确认最终值。配置不是热更新：修改 JAR 内 YAML 后需构建/发布新镜像，修改环境配置后需更新后端进程才能生效。

本次只将既有端点配置化，保留 Bearer、模型与备用模型设置、请求/响应及 schema、provider 扩展参数、本地证据校验、预算和重试契约。中转平台的实际协议支持尚未验证，需由真实端点的合成审核验收确认；没有更改生产配置、凭据或存量审核状态。无 SQL、前端或客户端联动，也不会自动补审历史终态 UNKNOWN。验证见 [验收记录](verification.md#2026-11-16-审核中转端点配置本地)。

## 2026-10-26 关键词承接与本地静态预览上线

本增量基于根 `4cbee07`、Console `b660e2a`、Backend `d6117bd`；用户随后发布 Console `804195c`、Backend `144d61f`，生产镜像 `prd_2026-10-26-17-58-55`。公开产物、真实静态预览、新事件入库与 v4 曝光已验，见 [验收记录](verification.md#2026-10-26-关键词承接与本地静态预览本地)。内容与实验方案见 [增长转化优化](growth-optimization.md#关键词差异与-html-静态预览)。

1. 先更新 Backend，再更新 Console。后端公开事件白名单增加 `html_preview_requested / html_preview_rendered / html_preview_failed`；旧后端会静默丢弃新匿名交互。无新增配置、迁移、SQL、依赖、价格或权限调整。
2. Console 使用 Node 24 构建；本地 `INDEXNOW_ENABLED=false`，正式发布仍沿现有流程。保留新组件/helper/八语言文案和生成的 SEO 资产；六个英文页的日期不能批量覆盖未更新译文的历史日期。
3. 页内实验为 `content_inline_guest_uploader_v4`，50/50、至少 14 日且每臂 500 个身份。观察起点是上线首次真实 v4 曝光，不是代码内配置日期；旧 v3 曝光和 active exposure 不进入 v4 部署关联，不迁移历史事件。
4. 上线验收：合成非敏感 HTML 在本地查看后无制品上传，只有交互事件；复制保留的原文主动发布后，脚本/资源在独立预览站按原行为运行。检查手机/桌面、空输入、超过 1 MiB 仅拒绝本地查看、换文件后的迟到读取、禁脚本/外链说明。预览支持单 .html/.htm，ZIP/PDF/Markdown 不冒充本地 HTML 查看。
5. 只读核对新事件 page_id/locale/input_mode/publish_intent/preview_mode，错误仅固定 failure_reason；确认无正文、文件名或 token。`rendered` 仅代表本地文档加载，实际发布仍以 SYSTEM READY、认领和付款以各自服务端事实为准。
6. 回滚优先 Console，后端保留新事件准入向后兼容；无数据库回滚。历史 v4 记录保留独立版本，恢复 v3 后不得混算，也不清理用户项目/草稿/订阅或安全状态。

代码由用户发布；后续验收仅通过真实页面产生交互事件及执行生产只读核对，没有代用户重新部署、创建新游客部署、认领、付款或直接写数据库。排名和长期转化仍需完整观察窗口；此轮没有重新验收发布后脚本/外链的完整制品行为。

## 2026-10-26 审核终态一致性补修上线

本补修在增长版本 `Console 1fadd68 / Backend 462c83d` 上完成本地修改，尚未提交或部署。修复范围及历史记录边界见 [后台审核](backend-review.md#生产终态-pass-仍隔离2026-10-26)，本地验收见 [验证记录](verification.md#2026-10-26-审核终态一致性补修本地)。

1. 发布全部 Backend 实例后再发布 Console；新摘要字段 `verifiedSafeRecheck` 为衍生字段，无新增 SQL、迁移、配置或模型调用预算，策略标识仍为 v10。滚动发布期间旧消费者仍可能写出旧终态，需确认旧实例已退出。
2. 新 Console 连接旧后端时，缺少明确安全字段的隔离 PASS 会保守展示未决；旧 Console 连接新后端时，新发生的同级疑似将为 UNKNOWN，但存量异常 PASS 仍需新 Console 才能正确展示。旧客户端忽略新增字段仍兼容。
3. 上线后用专用合成制品验收：首次普通低分 PASS；暂隔离后同级低分仍重试、耗尽后 UNKNOWN 和通知任务；完整 SAFE/HIGH 才恢复自托管链接，VERCEL 异步恢复期间持续受限；游客和八语言状态/整改入口一致。确认永久封禁、旧轮次、过期及不同 hash 不被解除。
4. 存量 COMPLETED/PASS/SUSPICIOUS 不会重新领取、发给模型或自动解封；不得以部署补丁代替 #30970 的独立处置。回滚代码不会解除既有隔离或删除审核历史；回滚 Console 会重新出现旧 PASS 的错误恢复提示。

CLI、MCP、编辑器扩展也包含相同提示补修，源码/类型/本地构建已验，包版本保持原值，尚未发行。按既有版本流程发行客户端；CLI SDK 在前，MCP/扩展在后，核对最终产物实际包含补修。不得仅发布网站就认为已安装客户端的历史提示已修正。

## 2026-10-26 增长转化优化上线

用户已发布 Console `1fadd68`、Backend `462c83d`，实际生产镜像 `prd_2026-10-26-14-39-57`。增长主链路生产验收通过，仍有独立的审核终态/恢复 P1 缺口和未实际触发的真实付款等分支；没有执行付款或改写生产数据修复。实际状态见 [生产验证记录](verification.md#2026-10-26-增长转化生产验收)，实现正文见 [增长转化优化](growth-optimization.md)。以下保留发布与回滚流程。

1. 先更新 Backend，再更新 Console：后端增加匿名 `pricing_plan_selected` / `pricing_plan_presented` 准入，强化 OAuth 站内回跳校验，并为旧 paywall 客户端补充新入库事件的曝光定义。先发布前端会使匿名新事件被旧后端静默拒绝。
2. 无新增配置、SQL、迁移、套餐、Stripe 商品或价格变化。构建时使用 Node 24；本地 `INDEXNOW_ENABLED=false`，正式发版是否提交索引由既有发布配置控制。
3. Console 随构建生成 SSR、route meta 与 sitemap：本轮只更新目标指南和 `/try` 的实际修改日期，不扩 URL、不批量调整 title/noindex，不把产品事实或竞争资料的历史核验日期改成今天。
4. 授权发布后验收：匿名月/年套餐→注册/登录→Billing 保留选择；真实 Google OAuth；上传前失败纠正；配额认领失败恢复；密码升级新标签页；到期恢复上下文。进入 Billing 不自动创建 Checkout。真实付款须另有授权后验证 Webhook 与恢复结果。
5. 事件按 `client_flow_version=growth_2026_10_26`、实际发版时间和 `exposure_method=viewport_v1` 分层。旧版挂载曝光标记 `legacy_mount`，不得与新可视曝光直接比较转化率；客户端版本不能代替服务端成功/付款事实。保留 v3 实验 ID/50:50 分流，新旧发布基线分开观察。
6. 回滚以恢复前后端代码为主，无数据库回滚。前端回滚后旧事件仍可接收；后端先回滚时匿名新 Pricing 事件会丢失，优先同时恢复兼容前端。不删除历史事件、认领草稿、订阅或安全状态。

全面复审补修同属该增量：后端必须包含共用 AuthReturnTo、GoogleOAuth2FailureHandler 和 SecurityConfig 的实际装配、Stripe 返回套餐/语言/来源、认领可选 expectedUserId 校验，以及公开事件的 Session 内部账号排除。该认领字段缺省仍兼容旧客户端，不新增 SQL。前端以账号隔离 Billing 状态，付款等待不得被地址清理停止；认领结果缓存只覆盖同一运行期，完全禁用存储时不承诺跨页恢复。上线后还需以实际 HTTPS 域和真实 OAuth 验证 Cookie 送达/清理，本地 Cookie 构造测试不替代外部验收。

以下各节保留此前安全功能的交付与上线历史，不能把历史“未部署”状态当成本轮生产核对。

本次交付保留共享托管 v9 和管理员手动封禁通知 V44、Console 确认/通知状态交互。用户已取消未发布的邮箱自动接入及 V43；不再需要邮箱连接或来源配置。最新顺序见“管理员封禁通知上线”。尚未提交、部署或发送真实通知。

用户已于 2026-10-12 发布 v8 后端与 Console 补丁。只读核对确认镜像 `prd_2026-10-12-11-38-23`、V42 迁移成功、v8 实际检查及管理页更新；完整高风险处置、恢复和邮件链路仍待生产验收。2026-10-14 的 v9 共享托管边界优化与管理员通知尚未提交或部署，按本文末尾“管理员封禁通知上线”更新前后端，仅新增 V44。核对未写共享数据库或触发封禁/通知；npm/扩展发行状态未查询。实际证据以 verification.md 为准。

## 配置差异

| 配置 | 本版本行为 |
|---|---|
| `OPENROUTER_API_KEY` | 删除 application.yml 的明文默认回退；必须通过生产既有 Secret/环境注入，不输出值。客户端仍支持本机 `FUBB_OPENROUTER_API_KEY` 回退 |
| `PREVIEWSHIP_ZIP_DIR` | 延用既有暂存目录；私有快照放其 `content-risk-inputs/`。多 Pod/重启必须访问同一持久卷，不能使用容器私有 `/tmp` |
| `PREVIEWSHIP_CONTENT_RISK_BACKGROUND_LEASE_SECONDS` | 新增，默认 180 秒，范围 60–900 |
| `PREVIEWSHIP_CONTENT_RISK_BACKGROUND_BATCH_SIZE` | 新增，默认每轮 2 条，范围 1–10；审核单独线程，不占用户构建额度 |
| `PREVIEWSHIP_CONTENT_RISK_WEB_RISK_ENABLED` | 仍为可选 Google 引用检测，可保持 false；不关闭本地规则或 OpenRouter |
| 模型、48,000 字符输入预算、三轮/15/60 秒重试及通知配置 | 延用现有配置；没有为了发布成功率把 UNKNOWN 改 PASS |
| Console 构建 `INDEXNOW_ENABLED` | 本地验收显式 false；生产沿原发布策略设置 |

没有新增“关闭审核并放行”的开关。新后端默认对普通新发布执行后台审核；历史记录不回填。撤销每 15 秒独立调度，失败退避最长一小时并持续恢复；连续失败第三次起产生固定 ERROR 信号。

## 后台审核初始上线顺序（V39 基线）

1. [ ] 核对仓库/镜像版本、数据库身份、Flyway 当前至 V39、备份与回滚负责人；确认有效 OpenRouter Secret、通知配置及持久卷已挂载。
2. [ ] 按 [SQL 说明](sql/README.md) 由后端 Flyway 执行 V40/V41；确认迁移和 schema validate 成功。停止旧版消费者后再放行新发布，避免新旧任务语义混用。
3. [ ] 发布全部后端实例，确认健康、专用审核/撤销/邮件调度器正常，普通发布 `READY+PENDING` 不等待模型。
4. [ ] 发布 Console，并按 CLI → MCP → 扩展的依赖顺序构建/发行客户端。MCP 的 npm 依赖必须实际解析到包含新增字段/文案的 CLI SDK；当前只验证了本地源码构建。
5. [ ] 合成正常项目验证登录/游客/插件发布、八语言 loading/状态/手动刷新；会员 15/50/80 MiB 与月上传权益保持一致。
6. [ ] 合成风险项目验证后台隔离、全部别名拒绝、Vercel 直链或自托管目标实际撤销、真实邮件供应商受理；只用专用测试邮箱，不用真实用户内容触发。
7. [ ] 在原项目整改，先 PASS 后恢复原链接；确认迟到旧任务不影响新版本、游客不延长原期限、Abuse 永久封禁不被恢复。
8. [ ] 运行只读积压 SQL，确认纯技术故障 UNKNOWN 保持 READY 且不发违规邮件；实际模型风险未决或编码不透明则暂隔离，自动复核终结后通知整改。两个固定业务信号须被巡检捕获：`后台审核最终未完成`、`内容风险渠道撤销持续失败`。

上述为最初后台审核分离的上线清单；生产基础上线和 V42 的只读核对已完成，完整高风险链路仍待验收。当前 V42 基线的增量上线按本文末尾“管理员封禁通知上线”执行。历史已经失败的部署不会被本版本自动补发；没有证据证明旧制品仍存在，也未授权批量重发，须单独核对后处理。

## 回滚边界

不得直接回滚至忽略项目隔离或不识别 `PENDING` 的旧后端。先暂停上传/新发布并保留当前安全执行器，处理已公开待审和撤销任务，再使用经过状态兼容验收的后端修复镜像。未验证旧镜像不视为安全回滚目标。

数据库保留 V40/V41，使用向前修复，不删除隔离列、撤销任务或私有输入。不得把 PENDING/HOLD 改 PASS，不得清除隔离恢复危险内容。可以独立回滚兼容旧字段的 Console，但后端仍执行访问和渠道门禁。

跨实例五秒访问缓存、已下载文件、浏览器本地副本及供应商安全名单不会保证瞬时撤回；上游暂不可用时撤销任务必须继续保留，不能假称全入口已完成下架。

## 2026-10-12 钓鱼漏检补丁上线

1. 先部署后端，由 Flyway 在已有 V41 上自动执行唯一新增 V42。禁止先手工执行 V42 再重复启动 Flyway。新增独立审计会回填仍存在的 HOLD/实际模型风险；已删除的历史制品和记录不能凭空恢复。
2. 策略默认升级 `2026-10-12-v8`，若生产显式设置 `PREVIEWSHIP_CONTENT_RISK_POLICY_VERSION`，必须同步更新。无需增大 AI 字符预算；Web Risk 仍可保持 false，不能代替本地检测。
3. 保持共享、私有且可写的 ZIP/snapshot NAS；远程恢复 journal 位于 `content-risk-inputs/restore-journal`，不能公开，也不能按普通上传临时文件提前清除。
4. 发布 Console；CLI/MCP/扩展本地构建验证不等于 npm/商店已发行，新提示随相应客户端发布才可见。
5. 用合成测试内容验收：普通发布保持快速；密码外传编码样本触发审核；模型风险未决先限制并自动复核；HIGH/SAFE 恢复当前链接，历史版不替换 current；纯技术故障不错误封禁。验收全部 net/cc 别名、源站访问守卫、供应商实际副本撤销和真实邮件受理。
6. 对已核实的三封历史投诉，使用管理页报告编号和 URL 登记入口处置；需封禁账号时明确选择“同时封禁账号”。删除或重建项目返回事实/冲突，不宣称不存在项目已经下架。既有 LOW/PASS 不会因为换策略自动批量重新扫描，历史危险站点仍需此次可信投诉处置。
7. 执行 sql/ 中三个只读验收入口，关注风险未决暂隔离、自动恢复积压、渠道严格撤销失败及报告审计。

接口 `POST /console/admin/abuse/reports/cloudflare` 使用已有管理员会话和 CSRF；参数 `reportId`（16–64 位十六进制）、`reportedUrl`（PreviewShip net/cc 单级 HTTPS 子域）、`blockUser`（默认 false）。响应 `projectId/reportId/status/knownDeleted/blocked/revocationPending`；`REVOKING` 只表示限制已设置且撤销待确认，不能当作供应商下架完成。相同报告不同站点、旧报告重放到重建项目会 409。

此入口不是开放 webhook，不自动读取邮箱；不能直接把邮件正文或伪造的发件人当封禁指令。内容审核、自动隔离和整改邮件本身继续由后台任务执行，不需要人工审核。

回滚保留 V42 审计表、隔离守卫、撤销/恢复任务及私有 journal；禁止清空这些状态恢复危险内容。先停止新创建远程恢复副本，再处理 journal 与撤销积压，使用向前修复镜像。

## 2026-10-14 共享托管审核边界优化上线

本次只修改后端审核提示词、Zoho 候选与默认策略，接口和用户状态契约不变。生产已至 V42，无新迁移/交付 SQL，不修改已有 Flyway 正文；无需为此发布 Console、CLI 或扩展。

1. 后端发布提交包含本轮生产修改、更新的 LiveTest 及其引用的新增 `ContentRiskSharedHostingTest.java`，再构建镜像。默认 `PREVIEWSHIP_CONTENT_RISK_POLICY_VERSION` 为 `2026-10-14-v9`，生产若显式覆盖须同步更新。模型、key、48,000 字符预算、轮次、隔离和通知配置沿用现有值；无需增大额度或关闭审核。
2. 查询新提交的检查记录，确认 policy_version=v9；用专用合成测试项目验收自有账户和独立 API 可通过、第三方凭据向伪装 API/机器人外传仍隔离。本文本机真实模型评测不代表公开渠道或真实邮件链路验收。
3. 旧终态检查不自动重审，确认 HOLD 的摘要仍跨策略拦截，永久封禁不解除。误报整改/复核沿已有受控流程执行，禁止把旧记录直接改 PASS。历史 v7 待处置事项仍按上一节验证事实处理。

回滚可使用已验证的 v8 后端向前兼容状态，但会失去本次语义优化；保持 V42、安全历史、隔离、撤销和恢复记录。不得以回滚为由解除已确认风险或清空审计。本轮未执行提交、生产部署或数据库写操作。

## 2026-10-14 管理员封禁通知上线

本次在既有 v9 工作上增加 V44，代码尚未提交或部署。原封禁接口参数不变；返回值新增通知进度，新增仅管理员 GET 通知状态。需要后端和 Console，同批不需要发布 CLI/MCP/扩展。

1. 在 V42 生产基线上，由新后端 Flyway 自动执行 V44。原 V43 未发布且已撤销，不创建占位迁移、不重编号 V44；Flyway 可按版本排序直接从 V42 升级到 V44。禁止手工预执行或改旧迁移 checksum。V44 保留旧记录 CONTENT_RISK 和原外键，不回填旧审核，也不批量向历史封禁用户补发通知。
2. **滚动升级期间暂停管理员封禁/已核实投诉登记操作，全部后端实例更新后再恢复。** 新管理员任务 check_id 可为空，旧通知消费者不兼容该新来源；数据库迁移成功不能代替全部实例升级。回滚优先向前修复；不得带尚未处理的新来源任务直接启动旧邮件消费者，不删除安全状态或任务来回滚。
3. 沿用 Resend 环境凭据、发件域名及 `PREVIEWSHIP_CONTENT_RISK_NOTIFICATIONS_ENABLED=true`（默认 true）。通知关闭时仍封禁，但新通知明确 SKIPPED，不会随后因打开开关自动补发。新配置 `PREVIEWSHIP_EMAIL_SUPPORT_EMAIL` 默认 `previewship@metainnovation.site`，应为真实有人处理的单个支持邮箱；这是邮件 reply_to/联系按钮，不需要告警收件箱的主机或授权码。
4. 后端全部就绪后发布 Console。管理员选择项目或用户→填写会告知用户的说明→确认封禁；按钮 loading，失败保留输入。成功结果分别呈现限制生效、渠道撤销与邮件 PENDING/RETRYING/ACCEPTED/FAILED，UNKNOWN 不冒称发送。邮件状态最多自动查询 2 分钟，后续手动刷新同一记录。
5. 仅用经授权的合成项目及专用收件邮箱验收：单项目、账号全部项目、无部署项目、历史版范围、游客跳过、重复提交一条通知、八语言模板及支持回复。先核对参考编号和公开理由，再验收 Resend 实际受理；受理不证明进入收件箱或已读。封禁用户不需要登录才能回复支持；人工管理限制不会因重新上传自动解除。
6. 运行 [管理员通知只读验收 SQL](sql/verify-admin-abuse-notifications.sql)，监测待发送/到期租约、FAILED、跳过原因和 accepted_at。巡检纳入固定 ERROR `管理员封禁通知最终失败` 与 `安全通知最终失败`；邮件准备、HTTP 失败最多 8 次（现有默认），退避最多 1 小时。故障不撤销封禁；渠道下架仍沿既有独立持久撤销任务持续重试。

本机已验证 H2 事务和模拟邮件执行器、八语言模板/鉴权、PostgreSQL 17.11 的迁移与旧通知/来源约束兼容；取消 V43 后重新验证的实际结果以 verification.md 最新小节为准。没有对共享库执行写操作、真实封禁或真实发信；具体测试数量和命令见 verification.md 最新小节。


## 2026-10-15 审核可靠性修复上线

生产已核实 v9、V44 成功；本增量已由用户发布 backend `c3becfc`，实际核对与验收限制见 verification.md 的 2026-10-15 生产小节。只发布后端，无新增 SQL、迁移或前端接口；48,000 字符、40 候选、三轮/15/60 秒重试、会员权益、普通后台发布与风险前置检查不变。

1. 默认策略为 `2026-10-15-v10`；若生产显式覆盖 `PREVIEWSHIP_CONTENT_RISK_POLICY_VERSION`，同步更新。主模型沿用 `PREVIEWSHIP_CONTENT_RISK_MODEL`，新增 `PREVIEWSHIP_CONTENT_RISK_FALLBACK_MODEL` 默认 `openai/gpt-4.1`，仅作为原第二次格式/证据纠正请求，空串停用切换。沿用同一 OpenRouter key 与供应商隐私设置，不需要新密钥。须确认该 key 有主/备用模型权限和余额；备用模型单价高于 mini，调用次数和时限仍有界。
2. 核对新检查 policy_version=v10、AI 输入计划的 promptChars 与各组最大值、模型记录及 PRIMARY/FALLBACK 步骤。用合成项目验证自有账户/独立 API 通过、凭据到机器人仍限制访问；不能只核对 HTTP 200 或模型 verdict。
在途任务滚动升级：已开始的审核保留轮次及风险记忆；旧分组布局变化由保守重映射处理。同字节、零轮次、无关切且快照有效的 PENDING 发布可续接新策略，其它终态不自动重开。

3. 巡检同时检索 WARN 和 ERROR：`AI 输出校验失败`、`AI 证据校验失败`、`发布审核最终失败`、`后台审核最终未完成`。按错误码区分前置阻断、后台未闭环与真风险，不把 CONTENT_CHECK_UNAVAILABLE 一概归为网络错误。
4. 本次不批量复活历史终态、自动解除封禁或发送违规邮件。原报告 26538/26540 及所属项目在只读核对时已不存在；其余已发布 UNKNOWN 不能写成 PASS。26558 当时保留 ZIP 至首次失败后 24 小时，但有未决风险，不能直接启用技术重试或移除风险记忆；恢复需用新审核完整重判，制品到期/记录缺失则不能承诺无需重新上传。既有技术错误自助重试仍沿原入口和留存校验，公开版本不会因纯格式错误下线。
5. 在全部实例更新后观察业务错误率和备用请求量；回滚使用向前兼容镜像并保留 V44、安全历史、隔离/撤销/恢复数据。不得以解决失败率为由清空历史、改 PASS、扩大无界预算或放行无法核实的内容。

发布后的实际成功率、真实模型生产流量、渠道撤回和邮件投递仍需上线验收；本机通过不代表生产已恢复。
## 2026-11-06 生产 OOM 增量上线

本增量针对已有 `-Xms128m -Xmx512m` 下仍发生的容器级 OOM：原生分配器保留叠加业务堆增长，1 GiB 总预算仍可耗尽。仅更新 Backend，快照二进制格式、哈希、原子写入、审核门禁、恢复和客户端契约保持兼容；无新增 SQL、迁移或业务配置。

| 镜像运行参数 | 本次变化及作用边界 |
| --- | --- |
| `MALLOC_ARENA_MAX=4` | 限制 glibc 分配区数量，减少多线程分配释放后的空闲保留；不封顶原生总内存或消除所有碎片 |
| `JAVA_OPTS` 中 `-Djdk.nio.maxCachedBufferSize=1048576` | 超过 1 MiB 的 NIO 临时 direct buffer 不进入线程缓存；仍会先分配，所以快照同时改为 64 KiB 写入，控制该路径的瞬时峰值 |
| JVM/容器预算 | 保留 `Xms128m/Xmx512m/G1/NMT`、有界 GC 日志，以及既有 1 GiB 资源模板；不通过降低审核、上传额度或吞掉 OOME 隐藏故障 |

1. 使用既有流水线构建、更新新后端镜像；本地修改不等于已部署，不直接 apply 含 `${image}/${replicas}` 占位符的模板。上述参数只在新进程生效，核对 ConfigMap/Deployment 没有覆盖镜像的 `JAVA_OPTS` 或 `MALLOC_ARENA_MAX`。
2. 新 Pod 上只读检查 `/proc/1/cmdline`、两个参数的实际值、cgroup 内存限额、Ready 与重启计数；保持持久 ZIP/快照挂载和既有滚动策略。勿输出其他环境变量或凭据。
3. 授权发布后，用合成小文件及合法大制品验证上传→Worker→后台审核→预览；恢复链路核对原始字节与哈希，失败仍应暴露原错误并按原租约/重试恢复。不得对真实风险记录强制 PASS 或解封。
4. 同时观察 cgroup `memory.current/events`、进程 RSS、`jcmd 1 VM.native_memory summary`、`jcmd 1 System.native_heap_info` 和 GC 日志。至少覆盖持续流量与大文件峰值，并超过上次当前版本约 8 天的故障运行窗口；验证没有新的 OOM/重启、原生空闲保留受控且发布/审核时延可接受，才能关闭生产验证。短期无重启不等于长期验收通过。
5. 如需回滚，使用兼容现有数据库及审核/隔离语义的镜像，保留 `Xms128m/Xmx512m`；按已验证的回滚配置决定新参数，不能退回原先允许 1 GiB Java 堆的设置。参数回退会恢复其对应的保留风险，应继续监测总 RSS。

具体本地证据及与生产的差异见 [验证记录](verification.md#2026-11-06-生产-oom-增量本地)。本轮未提交或部署，也未执行生产内存 trim、强制 GC 或更改资源额度。
