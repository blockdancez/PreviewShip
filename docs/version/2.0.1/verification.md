# 2.0.1 实现与验证记录

## 2026-12-11 过期预览回流分流与 ZIP 路径冲突预检（Backend / Console / CLI & MCP / MCP Registry 已上线验证）

- **范围、基线与交付提交**：
  - Backend 后端由 `origin/master@4dd9ab2893762a9e4f3d5dc34485609ece731845` 更新至 **`origin/master@3857dd252ccfadae88066d0369a45f8d4fd31edf`**（7 文件，指纹 `5c09f581`），`ACK prd/previewship` 已滚动至 **`revision 174`**（镜像标签 `prd_2026-12-11-15-06-49`，`1/1 Running`、`0` 重启，启动日志 `0` ERROR/WARN）；运行制品只读字节码核验命中 `validateArchivePaths`、`DeployService` 同步预检、`GlobalExceptionHandler` `DeploymentArtifactException` `400` 映射及新版 8 语种「仅原发布者可恢复」`expired.html` 文案；公网 `GET https://api.previewship.com/health` 返回 `HTTP 200` `UP`，在线游客子域 `X-Robots-Tag: noindex, nofollow, noarchive` 正常；
  - 预览网关 `ACK prd/previewship-nginx` 实测维持 **`revision 16`**（镜像标签 `prd_nginx_2026-07-28-10-04-54`，`1/1 Running`、`0` 重启；升版流水线尚在队列或待云效页内确认），后端 `PreviewTrafficService` 已启用 `Sec-Fetch-Dest / Accept` 过渡兼容，线上预览与统计正常，后续网关完成升版后即可自动启用 `X-Original-URI` 透传；
  - Console 前端由 `origin/main@e5d9b7194be07d642e1ba0bf6cad06b03f534c94` 非强推更新至 **`36950478a1846056af6f5bcd6bf185025feab630`**（远端 `ls-remote origin refs/heads/main` 核验一致），共 **19 文件**（16 个跟踪修改：`src/lib/marketing-analytics.ts`、`src/lib/zip-preflight.js`、`src/pages/login.tsx`、`src/pages/register.tsx`、`src/pages/projects.tsx`、`src/pages/deploy.tsx`、8 份 `src/i18n/locales/*/deploy.json`、`scripts/first-party-analytics.test.mjs`、`scripts/zip-preflight.test.mjs`；3 个新增：`src/lib/unavailable-preview-return.js`、`src/lib/unavailable-preview-auth-notice.ts`、`scripts/unavailable-preview-funnel.test.mjs`），推送前 `LC_ALL=C` 全集 SHA-256 为 `0d0ee048719801f873116ca64ae80340dc6d1a7f21e0319ee6568d622db22d8a`；
  - 受保护文件零改动验证：`content-uploader-experiment.js`（34 个 `v5` 路由）、`purchase-intent.js`、`guest-deploy.tsx`、`public/.well-known/security.txt`、`terms.tsx` 均 `git diff` 为空；
  - **Vercel Production 自动部署**：状态 **`success`**，GitHub Deployment ID **`8463992098`**，Vercel Deployment ID **`8pShoQbN23wSsPqU8CE38fHoZVxX`**。
- **全量自动化工程与 SEO 门禁（Node `v22.23.4`）**：
  - `npx tsc -b --noEmit`：退出码 `0`（0 错）；
  - `npm run lint`：退出码 `0`（0 错 0 警）；
  - `npm run test:unit`：**462/462 通过**（0 失败、0 跳过，用时 `30.60s`；含 `first-party-analytics.test.mjs` 共享来源归因脱敏与存量存储自净用例、`zip-preflight.test.mjs` 新增 6 组正反序/显式目录/大小写折叠/兄弟同前缀防误杀夹具，以及 `unavailable-preview-funnel.test.mjs` 过期页回流零 `slug` 全链路与分包隔离断言）；
  - `INDEXNOW_ENABLED=false npm run build`：构建通过（Vite `3.11s`），`node scripts/validate-public-seo.mjs` 退出码 `0`（15 required + 160 PROVEN + 35 hubs + 11 Bing + 14 bounded），`git diff --check` 退出码 `0`；
  - **主包与合规资产核验**：`dist/assets/main-Cv3K0OB2.js` raw `222,028 B` / `gzip 6` **`70,358 B`**（较 `6069b4a` `203,437 B` 压降 **`-65.42%`**，远高于 `≥ 35%` 门槛；零新增第三方依赖）；`dist/.well-known/security.txt` 为 `349 B` 且 `/terms#abuse` 完好。
- **Playwright 生产构建（`dist`）真实 Chromium 实机验证（全部使用合成数据与回环预览服务）**：
  1. **`AC-02` 登录/注册前置澄清与本地化试发分流**：覆盖 `/login` 无 `slug` 与带 `slug` 回跳、`/register` Step 1 展示及提交后进入 Step 2 自动收起、普通 `/login` 与 `plan=PRO_MONTHLY` 及 `claim=1` 互斥零渲染；切日语 `ja` 后点击前置澄清胶囊直达 `/ja/try?ref=expired_preview` 且保持 `html.lang="ja"`；从本机真实过期预览页（`http://<synth-slug>.previewship.net:<port>/`、`*.localhost` 与 `127.0.0.1` 路径变体）起步经 `/projects?from=unavailable_preview&slug=...` → `/login` 点击 `try_without_login` 并进入 `/try?ref=expired_preview` 触发后续事件，拦截全部 `POST /public/product-events`（`204`）核验顶层 `referrer`、`properties.referrer`、`properties.first_referrer`、`properties.last_referrer` 及整份载荷与 `localStorage` 均 **`0` 次出现合成 `slug`**，同时保留 `https://preview.previewship.net` 非识别性归因与 `first_landing_path: '/expired-preview'`、`ref: 'expired_preview'`；
  2. **`AC-03`（方案 A）`/projects` 未匹配诚实横幅与 `/deploy?starter=` 示例闭环**：合成 `0` 项目 `CUSTOMER` 从本机真实过期预览页起步进入 `/projects?from=unavailable_preview&slug=<synth-slug>` 命中暖琥珀未匹配横幅（不渲染他人 `slug`、零 `/billing` 付费按钮、描边次按钮实测 `1px` 非透明边框）；点主按钮进纯净 `/deploy` 并上报 `deploy_own_project`（`204`）；点次按钮进 `/deploy?starter=ai_report` 并上报 `try_example_template`（`204`），自动预填 `ai_report` HTML 与默认项目名并展示 3 枚示例芯片，切换 `product_spec_md` 上报 `example_template_selected { surface: 'console_deploy', template_id: 'product_spec_md' }`，全部事件 4 个 `referrer` 字段均收敛为 `https://preview.previewship.net` 且全载荷 `0` 命中合成 `slug`；存量预置含旧版 `slug` 的 `localStorage` 再次发送时自动原地自净且事件与存储均 `0` 命中；真作者带本人合法 `slug` 恢复跳转仍准确命中本人项目并展示 `$3.90` 通行证按钮且事件与存储均 `0` 命中 `own-slug`；`AccountType.INTERNAL` 命中本人项目零付费按钮；
  3. **`AC-04` 冲突 ZIP 预检阻断与兄弟同前缀放行**：在 `/try` 与 `/deploy` 分别选入合成正序、反序及显式目录冲突 ZIP，均产生 **`0` 次上传 `POST` 请求**、红框 `role="alert"` 渲染 1 组去重清晰冲突文案与修复建议、上报 `deploy_validation_failed { error_code: 'INVALID_ARCHIVE_PATH' }`；换选含 `assets/images/hero` + `assets/images/hero-banner.png` + `assets/images/hero.png` + `__MACOSX/._hero` 的合法 ZIP 后红框即清并成功发布 `201 → READY`；
  4. **多视口 × 多语言与首页冷开性能**：`320 / 390 / 768 / 1366 / 1440px` × `en / zh-TW / ja / fr / es` × 4 路由共 **100 组**全部 `scrollWidth <= innerWidth`（`0` 横向溢出）、`0` `pageerror`、`0` React `#418`，前置提示条高度实测桌面最大 **`92px`**（`<= 96px`）、手机 `390px` 最大 **`120px`**（`<= 124px`）；首页 `/` 冷开 CLS 复测 Desktop **`0.00086`** / Mobile **`0.00264`**（均 `< 0.02`），同步主包 `main-Cv3K0OB2.js` `gzip 6` 为 **`70,358 B`**（较 `6069b4a` `203,437 B` 压降 **`-65.42%`**，远高于 `≥ 35%` 门槛）。
- **生产线上 5 项只读实测探针（2026-12-11 · `https://previewship.com` · `curl` + 无头 Playwright Chromium · 零写操作）**：
  1. **首页 HTML 与主包压缩体积**：`GET https://previewship.com/` 返回 `HTTP 200`，主入口切换为 `/assets/main-Cv3K0OB2.js`（raw `222,028 B`，在线 `Accept-Encoding: gzip` 传输 **`70,877 B`**，较 `6069b4a` `203,437 B` 压降 **`-65.16%`**；离线同口径 `gzip 6` 为 `70,353 B` / `-65.42%`）；
  2. **`security.txt` 合规**：`GET https://previewship.com/.well-known/security.txt` 返回 `HTTP 200`、`content-type: text/plain; charset=utf-8`、`cache-control: public, max-age=3600`、`349 B`（SHA-256 `bb3582ac...`，`Expires: 2027-11-30T00:00:00Z` 完好）；
  3. **`/terms#abuse` 锚点**：`GET https://previewship.com/terms` 返回 `HTTP 200`，唯一命中 `id="abuse"`（`count=1`），含 `abuse@previewship.net` 与 `security@previewship.net`；
  4. **无头 Playwright `AC-02` 登录澄清条 + 日语本地化试发跳转**：访问 `https://previewship.com/login?returnTo=%2Fprojects%3Ffrom%3Dunavailable_preview`（`HTTP 200`），`[data-unavailable-preview-auth-notice="true"]` 渲染可见；通过页面语言选择器切至 `日本語` 后，`html.lang="ja"`、`localStorage['i18n-lang']="ja"`，澄清条渲染日语文案与 `/ja/try?ref=expired_preview` 胶囊；点击胶囊直达 `https://previewship.com/ja/try?ref=expired_preview`，保持 `html.lang="ja"`，全链路 **`0` `pageerror`**、**`0` React `#418`**；
  5. **零 `.previewship.net` Cookie**：无头 Playwright 上下文 `context.cookies()` 实测仅含 `api.previewship.com` 会话 Cookie，**`0` 条 `domain` 命中 `.previewship.net`**。
- **CLI `1.0.14`、MCP `1.0.16` 正式发包与官方 MCP Registry 同步实测（Node `v22.23.4`）**：
  - `cli/`（`previewship@1.0.14`）：`npm run build && npm test` 全绿（单测 **5/5 通过**），`npm view previewship version` 返回 **`1.0.14`**，`GET https://registry.npmjs.org/previewship/1.0.14` 返回 `HTTP 200`（`version: "1.0.14"`，发布时间 `2026-12-11T07:09:11.766Z`）；
  - `mcp/`（`previewship-mcp@1.0.16`）：`npm run build && npm test` 全绿（单测 **3/3 通过**），`npm view previewship-mcp version` 返回 **`1.0.16`**，`GET https://registry.npmjs.org/previewship-mcp/1.0.16` 返回 `HTTP 200`（`version: "1.0.16"`、`"mcpName": "io.github.blockdancez/previewship"`，发布时间 `2026-12-11T07:09:53.182Z`）；
  - **官方 MCP Registry OIDC 同步**：工作流 `publish-mcp-registry.yml` Run ID **`48734728679`** 完成并达成 **`success`**；只读查询 `GET https://registry.modelcontextprotocol.io/v0/servers?search=previewship` 命中 `io.github.blockdancez/previewship` `version: "1.0.16"`（`isLatest: true`、`status: "active"`、`publishedAt: "2026-12-11T07:14:59.124601Z"`），环境变量 `PREVIEWSHIP_API_KEY` 更新为可选（`mcp/server.json` 声明 `isRequired: false`，注册表响应省略必填标记，等价 `isRequired === false`）；
  - `git status --short cli mcp` 确认 **0 脏文件**。
- **待跟进观察项**：`ACK prd/previewship-nginx` 当前维持 `revision 16`（镜像标签 `prd_nginx_2026-07-28-10-04-54`，`1/1 Running`）过渡态，待网关镜像升版后补做 `X-Original-URI` 防双计线上只读探针。

## 2026-12-11 Console 游客过期草稿解锁与水合首击保真补丁（`e5d9b71`）验证归档

- **范围与基线**：纯前端热修 `94a42a3e` → `e5d9b7194be07d642e1ba0bf6cad06b03f534c94`（25 文件，含新增 `scripts/guest-expired-draft-recovery.test.mjs` 与 `src/lib/pre-hydration-uploader-intent.ts`），已在生产 Vercel 自动构建部署上线。
- **回归覆盖**：覆盖 `/try` 与共享上传器 `410/404` 过期草稿自动解除进度锁、`#claim` `5xx`/断网可恢复、缺 `savedAt` 旧草稿及 `429` 防复活、跨标签迟到 `201` 保护与水合前首击 `Paste HTML` 保真；本地 Node `v22.23.4` 基线全量单测 `447/447` 通过，线上主包 `main-2inWxvnq.js` 在线 gzip `69,811 B`（离线 `gzip 6` `69,283 B`），较 `6069b4a` 维持 **`-65.68%`** 压降。

## 2026-12-10 Console 性能瘦身增量补丁（AC-16）本地复核与生产只读验收

- **范围、基线与交付提交**：
  - 纯前端 Console 增量（零 Backend、数据库、K8s、CLI、MCP 改动，`v5` 34 路由实验定义文件零变更）：基于 `main@5dde1794db2643239e80bc0f6b8f9d18504dd865`，共 **63 个文件**（43 个跟踪修改、20 个新增），推送前全集 SHA-256 为 `95b82b4635a9ad2c6aeb19527fd902317d6012ed9684f32bfae37f1f3894cd5e`；
  - 交付提交 `94a42a3e661734df0fa55c650617fe6af3855983` 已非强推至 `origin/main`，触发 Vercel Production 部署达成 **`success`**（GitHub Deployment ID **`8435010395`**，Vercel Deployment ID **`7oBsH1BSv9WdFe94n84CTsGf9RYX`**）；回滚基线为 `5dde1794db2643239e80bc0f6b8f9d18504dd865` / `JAp48DQa5VfTMRPFQLZAarz3MAEF`。
- **本地门禁与三方复核汇总（相对 `6069b4a` 基线，Node `v22.23.4`）**：
  - **工程与 SEO 门禁**：`npx tsc -b --noEmit`（0 错）、`npm run lint`（0 错 0 警）、`npm run test:unit`（**426/426 通过**，含无前缀路由语言保持、会话重连与增长回归单测）、`INDEXNOW_ENABLED=false npm run build`（主包 `main-C4FanCwz.js`）、`node scripts/validate-public-seo.mjs`（0 错，15 required + 160 PROVEN + 35 hubs）、`git diff --check`（0 错）；
  - **关键体积降幅（143 次冷开配对，含 CDP 主协议与无 CDP 补充对照）**：
    - 同步主入口 `main`：`203,437 B` → `68,947–68,954 B`（`gzip 6`，降 **`-66.11%`**）；
    - 首屏 `load` 边界：目标页 **`55/55` 全部达标**，最低降幅 **`-38.12%`**（`-38.116468%`，低于 `35%` 样本为 `0`）；
    - `DCL+3.5s` 完整窗口：降幅 **`-52.56% ~ -73.45%`**（均大幅优于 `≥ 35%` 目标线）；
  - **关键交互与回归闭环**：全 8 语 `/login`（`8/8`）与 `/register`（`8/8`）、日语/繁中控制台 4 路由语言保持、跨标签退出后 `62s` 离线重连自动重查 `/me` 切回登录态，以及慢网壳替换真实键盘 `22/22` 零丢字/零失焦全部通过。
  - **体验观察项与未验边界**：硬门禁页首页 `/`（Desktop `0.00086` / Mobile `0.00264`）与 `/try`（Desktop `0.00108` / Mobile `0.00719`）CLS 均远低于 `0.02`；移动英文上传指南 `390×844` 观察窗 CLS `0.12324` 与真实异步预览构建完成态单列为后续观察/未验边界。
- **生产线上 5 项只读实测探针（2026-12-10 · `https://previewship.com` · 零写操作）**：
  1. **首页 HTML 与主包压缩体积**：`GET https://previewship.com/` 返回 `HTTP 200`，命中 `/assets/main-C4FanCwz.js`（raw `217,666 B`，在线 `Accept-Encoding: gzip` 传输 **`69,495 B`** / `69.50 kB`，较 `203,437 B` 压降 **`-65.84%`**）；
  2. **`security.txt` 合规**：`GET https://previewship.com/.well-known/security.txt` 返回 `HTTP 200`、`content-type: text/plain; charset=utf-8`、`cache-control: public, max-age=3600`、`349 B`（`Expires: 2027-11-30T00:00:00Z` 与 `/terms#abuse` 一致）；
  3. **`/terms#abuse` 锚点**：`GET https://previewship.com/terms` 返回 `HTTP 200`，唯一命中 `id="abuse"`（`count=1`）及 `abuse@previewship.net`；
  4. **`/pricing` 商业文案**：`GET https://previewship.com/pricing` 返回 `HTTP 200`，包含 `$3.90` 且 `rolling 1-month guarantee` / `rolling 12-month guarantee` 均为 `0`；
  5. **Playwright 真实 Chromium 只读交互与日语导航**：
     - 冷缓存打开 `/`：`main-C4FanCwz.js` `200`、`0` `pageerror`、`0` React `#418`、`0` JS 报错（仅预期匿名 `GET /me -> 401` 浏览器网络记录），静置 2.5s 零预拉重型上传器；点击 HTML Tab 并真实键盘键入 `'<h1>ReadOnlyCheck</h1>'` 后按需加载 `query-provider`、`publish-validation`、`guest-artifact-input`、`inline-guest-uploader`（均 `200`），替换后焦点仍位于 `TEXTAREA` 且草稿完整保留（未点击发布、零写入请求）；
     - 冷缓存新上下文打开 `/` → 语言选择器选 `日本語` 跳转 `/ja`（`html.lang="ja"`、`localStorage['i18n-lang']="ja"`、选择器 `JA`）→ 点击顶栏登录跳转 `/login`：保持 `html.lang="ja"`、`localStorage['i18n-lang']="ja"`、选择器 `JA`、提交按钮渲染 `サインイン` 且零 `Sign In` 残留、`0` `pageerror`、`0` React `#418`、`0` JS 报错。

## 2026-12-09 全链路流量与转化增长（前端与 CLI/MCP 本地验证）

- **范围与基线**：
  - Console 前端：基于 `main@6069b4a`，共 **106 个文件**（75 个跟踪修改、31 个新增），最新候选 SHA-256 `a3d95ced6f9118f218d27486f1ced5ece7ab3d67d34fa14a7d97f94177103db3`（含第 1 轮多视口 UI 视觉整改 5 项闭环；原初版候选为 `4f34429e24caf2c9f9fc01aaaa79dc7e3067d3052dc40562fa8e8746ebdab610`）；
  - CLI `1.0.14`：基于根仓 `main@4a8acc3`，共 **12 个文件**（10 个跟踪修改、2 个新增），候选 SHA-256 `c45e6a5a505c64450ddef317dd084eb9ef82b606e5587bd00d1c6cf6f62a1644`（`cli/dist/cli.js` SHA-256 `cfc67099637a239ba23762178bc5bf7ff376194b33556a568efad170ddf989e0`、`cli/dist/index.js` SHA-256 `c0b0087c48d2ba6bf20886b079e1cbe9a8376fe3e8cc72dc6feba49b5e10ca93`）；
  - MCP `1.0.16`：基于根仓 `main@4a8acc3`，共 **7 个文件**（6 个跟踪修改、1 个新增），候选 SHA-256 `68843288b91848b0107b968954680a2ce6f211880040ec4fefeb06e5643d52e2`（`mcp/dist/index.js` SHA-256 `512a1d84b2b41487451bc5511bd2adb3afffb53515bb37497213b938fd67170f`）；
  - CLI + MCP 合并候选：19 个文件，SHA-256 `b522300260a6d45204b28c62a928aa20475061c42a47f5fd45101a430fbbef4c`。以上均位于本地工作区，未提交、未推送、未部署或发包。
- **本地工程门禁（Node `v22.23.4`）**：
  - Console：`npx tsc -b --noEmit`（0 错）、`npm run lint`（0 错 0 警）、`npm run test:unit`（**412/412 通过**，含 5 项 UI 整改回归单测）、`INDEXNOW_ENABLED=false npm run build`（Vite 3.17s，主入口保持 `134.63 KB gz`）、`node scripts/validate-public-seo.mjs`（0 错，覆盖 15 个必需路由、160 个已验证多语言路由、35 个多语言聚合页、11 项短描述修复与 14 项长度约束）、`git diff --check`（0 错）。
  - CLI `1.0.14`：`npm test`（**5/5 通过**）、`npm pack --dry-run` 生成 `previewship-1.0.14.tgz`（91.4 kB / 29 files）。
  - MCP `1.0.16`：`npm test`（**3/3 通过**）、`npm pack --dry-run` 生成 `previewship-mcp-1.0.16.tgz`（403.9 kB / 5 files）。
  - 安全核验：游客状态查询与轮询已统一切换为 `POST /public/guest/deployments/lookup` 并在 JSON 请求体 `token` 字段传递认领凭据，检索 `console/dist/assets/use-deploy-DZwef1y5.js`、`cli/dist/cli.js`、`cli/dist/index.js`、`mcp/dist/index.js` 均确认零 URL query 凭据拼接；`/try#claim=<token>` 在冷开与同页 `hashchange` 跳转时均第一时间调用 `history.replaceState` 清空浏览器 hash 并触发 `POST lookup`。
- **性能拆包、多视口与浏览器实测（Chromium 无头实测）**：
  - 公网 JS 体积对比（磁盘精确 gzip，基线 `main@6069b4a`）：入口主包 `main-*.js` 由 `650.83 KB raw / 203.94 KB gz` 降至 `424.54 KB raw / 134.64 KB gz`（gzip `-34.0%`）；按语种拆包后 `/zh-tw/guides/html-to-page` 首屏 JS 由基线 `~506 KB gz` 降至 `321.6 KB gz`（`-36.4%`），`/guides/share-claude-html-artifacts` 降至 `268.9 KB gz`（`-46.9%`），新增 8 语 `/pricing` 首屏 JS 为 `212.8 KB gz`，首页 `/`（新增 Hero 可交互内联发布器）由基线 `~333 KB gz` 降至 `267.6 KB gz`（`-19.6%`），`/try` 为 `280.1 KB gz`；公共 CSS 为 `23.9 KB gz`。
  - 多语言与多视口：`en` / `zh-tw` / `es` / `fr` 首页在 `320 / 360 / 390 / 768 / 1440px` 共 **20 组**实测 0 横向溢出、0 JS 报错、0 React `#418` 水合错误；代表性 `outline` 链接均具备 `1px` 可见边框且点击高度 `36px–48px`；`/try` 首屏 CLS 实测 Mobile `390×844` 为 `0.00719`、Desktop `1440×900` 为 `0.00108`（均 `< 0.02`）；`/pricing` 与 `/zh-cn/pricing` 在 `390/1440px` 零溢出且正确展示 `$3.90` 单项目通行证、无晦涩续费表述；`/projects` 在 `1440×900` 下 5 列 `table-fixed` 宽度 `1166/1166`、最右操作按钮 `right=1399 <= 1440` 零裁切。
  - UI 第 1 轮视觉整改定向实测（无头 Chromium + 生产构建 SSG）：
    - 公共顶栏断点调整（`PublicShell` `lg:flex` + `<lg` 可展开 8 项菜单）：`/pricing`、`/guides/upload-html-file`、`/docs/cli`、`/docs` 在 `768×900` 与 `1024×900` × `en / zh-TW / es / fr` 共 **32 组**全部 `scrollWidth === innerWidth`（`768/768`、`1024/1024`），顶栏 0 溢出，`768px` 展开菜单 8 项入口完整可达；
    - `/billing` 首屏方案卡重组（CTA 上移至价格/项目选择器下方、权益清单上方，`xl:items-start` 去留白，去 Free 重复徽章与 `. ·` 连写）：`1366×768` 与 `1440×900` × `en / zh-TW / es / fr` 全部 0 横向溢出，4 张卡片价格、40% 区域优惠徽章与全部购买 CTA 底边均落于首屏内（`1366×768` 最大底边 `588px <= 740px`、`1440×900` 最大底边 `588px <= 740px`），`$3.90` 卡底部空白缩至 `21px`；
    - `/dashboard` 右侧快捷操作窄栏改为 `xl:grid-cols-1` 横向行式布局并移除 `pr-4`：`1440×900` × `en / zh-TW / es / fr` 全部 0 溢出、3 项文案均为单行 `clientHeight = 19px`（无异常断词）；
    - `/try` 失败红框文案严格去重实测仅渲染 1 段兜底文案；`/try#claim` 冷开与同页 `hashchange` 跳转均实测 `location.hash` 清零并发送 `POST /public/guest/deployments/lookup`（仅 JSON 请求体 `token` 字段、无 query string）刷新认领横幅。
- **本机跨端联调实测与未验证边界**：
  - 对接本机回环后端与预览网关已实机验证：`/try` 示例模板匿名发布 → `POST /public/guest/deployments/lookup` 轮询 → `#claim` 自动清 hash 渲染认领横幅；`/try?ref=expired_preview` 横幅渲染与归因写入；未登录 `/projects?from=unavailable_preview&slug=...` 重定向登录且锁存首跳路径为 `/expired-preview`；经真实预览网关访问产生 `PV=2 / UV=1 / 社交展开=1` 并在控制台展示；自定义 Slug 改名保留词返回 `400 SLUG_RESERVED`、合法改名返回 `200` 且旧 slug 返回 `404` / 新 slug 返回 `200`；`/deploy?project=` 自动选中已有项目；`/billing` 单项目通行证 UI 及 `POST /console/billing/project-pass/checkout` 鉴权与业务校验（空项目返回 `410 ARTIFACT_NOT_RETAINED`）、在线项目 `redeploy-latest` 返回 `409 PROJECT_URL_NOT_EXPIRED`。
  - **未验证边界**：本机隔离环境不含真实 Stripe 托管结账页与钱包扣款回调、生产域名 OAuth 登录与 Turnstile 人机风控，均待测试/预发环境验收；游客审核失败人工重试接口（`retry-content-check`）沿用后端既有 query 参数签名，待后端兼容请求体后再统一演进。

## 2026-12-09 `previewship.net` 接入 PSL（阶段 A）验收

- **范围与基线**：仅前端 `PreviewShip-web`（`a8ec022` → `6069b4a`，5 文件：`public/.well-known/security.txt`、`vercel.json`、`src/components/marketing/legal-page.tsx`、`src/pages/terms.tsx`、`scripts/psl-compliance.test.mjs`）及仓外 PSL Fork `fubb-github/list:add-previewship-net@0c182716`（仅 `public_suffix_list.dat` `+4/-0`）；后端、数据库与 K8s 零改动，上游 `publicsuffix/list` 保持 0 PR。
- **本地工程门禁与独立复验**：
  - Node `v22.23.4` 实跑 `npm run lint`、`npx --no-install tsc -b --noEmit`、全量 `npm run test:unit`（**398/398 PASS**，含新增 3 条合规单测）及 `INDEXNOW_ENABLED=false npm run build` 均退出码 `0`；`dist/.well-known/security.txt` 与源文逐字节一致（349 B，SHA-256 `bb3582ac...`，`Expires: 2027-11-30T00:00:00Z`），`dist/terms.html` 命中唯一 `id="abuse"`、免登录举报指引与 `2026-12-09`；
  - Node `v24.22.3` 聚焦单测 `3/3`、`lint`、`tsc`、`build` 全绿；全量 `396/398` 的 2 项失败与未改动基线 `a8ec022`（`393/395`）逐名一致（`scripts/first-party-analytics.test.mjs:374,420`），按范围外既有基线例外处理，未越界修改无关单测；
  - 独立测试验证时间边界 10 例全通、Chromium 无登录直达 `/terms#abuse` 定位无页头遮挡，且官方 `psltool fmt -d`（0 diff）、`psltool validate`（`PSL file is valid`）与上游 `check_pr_template.py` 均退出码 `0`。
- **生产上线实测与外部待验边界**：Console `6069b4a` 已于 2026-12-09 16:06 BJT 完成 Vercel Production 部署（GitHub Deployment ID `8403379506`，Vercel Deployment ID `FAFJirViXCcrVqHmXb7CKRzLKo4E`，状态 `success`）。线上无登录只读实测：`HEAD/GET https://previewship.com/.well-known/security.txt` 返回 `HTTP/2 200`、`Content-Type: text/plain; charset=utf-8`、`Cache-Control: public, max-age=3600`，响应体 SHA-256 为 `bb3582ac...`（与源文逐字节一致）；`GET https://previewship.com/terms` 命中唯一 `id="abuse"`、`Reporting abuse and security issues`、`abuse@previewship.net`、`security@previewship.net` 与 `2026-12-09`。阶段 B 仍待域名公开 WHOIS 注册余期续至 `> 2 年`、根域 `@` 代理与全 HTTPS `302` 跳转、`abuse@`/`security@previewship.net` 邮件转发实收、正式提 PR 前草案措辞校正及取号后 `_psl.previewship.net` TXT 与上游在线 CI 验证。

## 2026-12-08 选项 A 本地验收

后端 `dev_2.0.1` 以 `origin/master@c170c02` 为基线，公开文档以 `main@617e06e` 为基线。Java 21.0.9、Maven 3.9.11，JVM 堆上限为 512 MiB。审核客户端使用受控传输，发布渠道使用替身。流程从真实 ZIP 解包及 Worker 消息入口经过隔离 H2 事务、快照、发布激活和后台复查。

| 验收 | 修前 | 修后 |
| --- | --- | --- |
| AC-01 良性引擎 | 两组合成引擎分别误召回 8 和 41 个跳转候选，后者触发候选上限 | 两组本地 `PASS`，诱导跳转候选和模型调用均为 0。可见文案、字符串及模板与真实代码跳转的对照继续召回。 |
| AC-02 编码预算与证据 | 多行 77,225 字符，单行 76,600 字符，均超出 48,000 且未进入模型 | 多行 39,698，单行 37,785，每组均保留 39 个候选与 36 个提交目标。受控 `SAFE/HIGH` 得到 `PASS`，受控 `MALICIOUS/HIGH` 使用服务端引用首轮得到 `HOLD`。含 49,000 字符属性的标签夹具保留 `UNKNOWN` 和结构化限额。 |
| AC-03 项目和账号 | 内部账号的未确权历史会在新项目创建前触发同步审核，也会拦截已有待审快照的在途发布 | 内部项目 A 暂隔离并保留审计记录，项目 B 先 `READY`、后台再 `PASS`，A 仍需同步审核且在通过后解除隔离。外部账号未确权历史及各来源确权历史在创建和激活继续要求 `PASS`。 |
| AC-04 存量兼容与安全状态 | 激活对其他账号新确权的同摘要缺少复查，已消耗轮次的异常 `PENDING` 可通过原快照门槛 | 策略版本沿用 `2026-10-15-v10`。数据库中的未确权历史按选项 A 直接解释。激活仍校验目标项目隔离、同摘要确权、策略版本、初始审核状态及快照。 |

`mvn -o -DargLine=-Xmx512m -Dtest=ContentRiskAdaptivePublicationTest,BackgroundPublishLifecyclePersistenceTest test` 通过 23 项。将相同生命周期测试在独立副本中切换到回环 PostgreSQL 17.11 后，12 项全部通过。既有本地迁移脚本验证 44 个现有迁移和 14 项兼容检查。测试制品和记录为合成数据，真实模型、真实外部渠道和生产滚动上线仍待相应环境验收。

`mvn -o -DargLine=-Xmx512m package` 完成 Spring Boot 打包并校验归档。全量 1,230 项，1,217 通过，0 失败、0 错误、13 条件跳过。切换到第二个回环测试库补跑 5 项报表集成测试后，合计 1,222 项通过，剩余 8 项需要真实模型网络。四项 128 MiB 级制品审核压力用例在 512 MiB 堆上限内通过，合计 222.6 秒。两仓 `git diff --check` 通过。

## 2026-12-08 独立验收反馈复验

首轮冻结候选重放原 QA 的两条断言，跨行话术未匹配，150,040 个 UTF-16 代码单元的未闭合开始标签没有生成候选或诊断，审核为 `PASS`。第二轮复跑原断言，跨行话术命中，原标签得到 `AI_INPUT_BUDGET_EXCEEDED`、`UNKNOWN` 和 `AI_TAG_CHARS_AT_LEAST=144001/144000`，模型调用为零。正常 Worker 所登记的后台审核也持久化该诊断，记录中只包含文件和限额数字等既有字段。

普通字符串的续行、多行模板和带插值模板保留同一跳转锚点。正常长文本、注释、完整长标签与两组合成引擎通过良性对照。独立 QA 的两个大包模型上下文为 47,539 和 39,817 个 UTF-16 代码单元，每组保留 40 个候选和 38 个目标及其原位引用。

512 MiB 下原 QA 回放 39/39、受影响模块扩展回归 343/343、回环 PostgreSQL 17.11 Worker 18/18，均无失败、错误或跳过。首轮 QA 的四项 128 MiB 压力夹具复跑 4/4，子进程确认实际堆上限 512 MiB，四项合计 226.0 秒。第二轮独立验收以相同冻结补丁复验合计 66/66 通过（原 H2 39/39、本机 PostgreSQL 17.11 Worker 18/18、四项 128 MiB 压力 4/4 耗时 224.8 秒、补充对照 5/5），需求终验在 `-Xmx512m` 下复跑 8 类核心与持久化回归 133/133 通过。Backend `7c9fd04` 已推送 `origin/master`，真实模型、外部发布渠道、Redis 与生产混合滚动待上线核验。

## 2026-12-07 打包脚本审核与 ZIP 文件名兼容

- 后端基于 `c74059c`，公开版本文档基于 `dece66b`。本地使用 Java 21.0.9、Maven 3.9.11。修前，两组内存生成的正常打包脚本在提取提交目标时误报 `ANALYSIS_BUDGET_EXCEEDED`，两组旧编码 ZIP 均在条目名解码时报 `ARCHIVE_READ_FAILED`。
- 修后，`-Xmx512m` 下，含 10,002 和 57,110 个局部变量的两组约 0.87 MiB 和 5 MiB 合成脚本均获本地 `PASS`，模型调用为零。带审核候选的同规模用例保留正确目标及引用位置。受控模型验证专项回退候选沿既有证据门槛形成审核结果，H2 验证真实分析超限的结论、数值和日志脱敏。
- 本机静态与渠道打包入口复测 GB18030 和 CP437 的正常站点条目。单文件和总量、条目数、路径、重复项、损坏输入及预览生成限额均有回归覆盖。字符集兼容按固定顺序尝试，部分旧编码的歧义字节仍可能有多种合法解释。
- 首轮候选的 `mvn -o -DargLine=-Xmx512m package` 在本机隔离 PostgreSQL 中发现 1,203 项，1,190 通过、0 失败、0 错误、13 跳过。切换到第二个隔离库后补跑 5 项报表集成测试，合计 1,195 项通过，余下 8 项真实模型用例未启用。
- 首轮独立测试的 14 项用例发现三处问题，分别是同名块退出后漏记外层普通 GET、历史关切覆盖当次限额、缺失中央目录的残缺 ZIP 被接受。二轮修订复跑原夹具，三处断言全部恢复。补测覆盖普通资源分类、历史关切和限额同时可见、后台持久化、脱敏告警及合法 ZIP 的最长归档注释。
- 二轮离线 `mvn -o -DargLine=-Xmx512m` 定向打包运行 283 项，含原 14 项断言和 269 项仓库用例，全部通过。四项 128 MiB 级制品审核压力用例最长 77.705 秒，ZIP 品牌注入内存用例通过。Spring Boot JAR 已校验，后端与公开根仓的 `git diff --check` 均通过。全量 PostgreSQL 结果来自首轮候选。
- 审核模型结果及发布渠道验证使用本地夹具和受控替身。二轮独立复验在 `-Xmx512m` 离线环境下通过原 14 项独立断言与 269 项仓库选测（合计 283/283，0 失败、0 跳过），最终需求验收复跑 5 类核心测试 196/196 通过并完成交付提交 `c170c02`（父提交 `c74059c`，7 文件，零 SQL/前端/配置变动）。**未验证边界**：无 EFS 标志的非 UTF-8 文件名仍存在固定顺序字符集歧义（内容字节与路径安全校验不受影响）；本机离线验证使用受控模型与隔离 H2，真实模型、外部发布渠道、云效流水线与生产滚动待上线后验证。

## 2026-12-06 内容审核 P2 本地验收

- 后端基线 `5fc9e145`，本机 Java 21.0.9、Maven 3.9.11。原基线的两条合成回归分别复现证据漏报和文档候选误报。首轮实现的 218 项定向测试全部通过。
- 独立合成证据通过实际模型客户端的引用校验。受控响应首轮单次调用得到 `HOLD`，写入本地 H2 确认历史。同摘要的跨账号发布在创建公开渠道前被拒绝。普通通知与文档示例通过安全边界校验。
- 可注入时钟和受控传输验证主备调用共享原预算、日志字段及脱敏边界。真实模型、生产发布及渠道撤销属于独立验收。
- 临时 PostgreSQL 17 的两个本机库执行现有迁移后，`mvn -o test` 共 1,187 项，其中 1,174 通过、0 失败、0 错误。第二个库补跑 5 项报表集成测试均通过，合计 1,179 项通过，余下 8 项真实模型测试未启用。首轮全量曾因临时库缺少现有报表表结构失败，完成库初始化后复跑通过。
- 四项 512 MiB 堆的大制品测试全部通过，单项最长 76.8 秒，低于 90 秒限制。候选达到上限后按原规则进入输入预算未完成状态。后端和根仓的 `git diff --check` 均通过。
- 独立验收退回后，等价请求构造及普通地址目标关联两条原断言在首轮快照上重现。修订后，在禁用网络的仓外快照复测，原 11 项独立用例和 218 项相关回归均通过。合法目标、资源、文档和未关联地址的分类分别核对。
- 修订后的完整回归仅开放本机回环，`mvn -o test` 共 1,189 项，1,176 通过、0 失败、0 错误。另库补测 5 项报表集成用例全部通过，合计 1,181 项通过。余下 8 项真实模型用例未启用。四项 512 MiB 堆压力用例通过，单项最长 76.2 秒。
- 独立复验与最终需求验收：基于交付提交 `c74059c`（父提交 `5fc9e145`，10 个文件：3 源码 + 7 合成测试），独立复验原样 11/11 独立用例与 299/299 仓库选测合计 310/310 通过，最终验收复跑 7 类相关回归 220/220 通过（0 失败、0 跳过），策略版本维持 `2026-10-15-v10`，零 SQL/前端/配置改动。**未验证边界**：本机模型传输、渠道创建与隔离撤销均使用受控替身，独立复验持久化使用隔离 H2 与本地临时存储，真实供应商模型行为、真实发布渠道及生产滚动升级待上线后观察验证。

## 2026-12-05 游客认领 P0 修复与 OAuth v1.3 旋转并发治理

代码基线与交付提交：Console `be775e7` → `a8ec022`（26 个文件：15 个 `src/` 源码 + 11 个 `scripts/` 测试脚本，推送前逐字节核对 SHA-256 `6103d5398cf555969bb967ef1bfeb85cf67c247f97ec9c3e58d7dbe85b2f1b45`）；Backend `54fc232` → `5fc9e145`（含 `bf8a27a` 与 `5fc9e14`，已在 `origin/master`）；根仓基于 `e1eaa67` 归档。零新增 SQL 迁移，未触发真实付款或发信。

| 验证维度 | 覆盖范围与结果 |
| --- | --- |
| 游客认领卡、布局与配额文案 | 覆盖 `/try` 与教程内联卡 8 语言降噪文案、Google/邮箱双保存按钮与已有账号入口、`FREE.max-projects = 1` 配额胶囊单复数格式化及多视口防溢出回归（`scripts/guest-recovery.test.mjs`、`scripts/guest-claim-layout.browser.mjs`、`scripts/growth-conversion-v5.test.mjs`）。 |
| 全链路埋点与登录态 403 / 失败补记 | 覆盖 `guest_claim_cta_clicked` 独立事件、`content_uploader_experiment_assigned` 分流分母、`client_attempt_id` 与 `acquisition_id` 串联、前置拒绝无凭据匿名兜底上报 `guest_claim_failed`（不附项目/部署外键）；后端覆盖 `ClientProductEventContextServiceTest`、`GuestClaimPostgresIntegrationTest`、`GuestDeploymentServiceTest`、`ProductEventServiceTest`、`PublicProductEventGateTest`、`AdminAnalyticsAcquisitionPostgresRegressionTest` 的上下文隔离与事务外失败事件补记。 |
| 过期边界 `urlStatus=EXPIRED` | 覆盖后台清理任务 10 分钟窗口内 `status='READY' && urlStatus='EXPIRED'` 与终态 `EXPIRED` 统一判定、停止内容安全轮询及隐藏不可访问链接，同时确保 `HOLD` / `FAILED` / `BLOCKED` / `SUPERSEDED` 不误判为过期（`scripts/deployment-rules.test.mjs`、`scripts/guest-recovery.test.mjs`）。 |
| OAuth v1.3 跨标签旋转与后端先发兼容 | 覆盖 `previewship_rotate_acquisition_v2` 及旧名双作用域清理、Web Locks（`previewship_oauth_rotation_lock`）+ Cookie Store 回读屏障 + `expectedAcquisitionId` 条件轮换、存在待自动认领草稿时延后旋转以及旋转锁结算前埋点排队（前端 `scripts/first-party-analytics.test.mjs`、`scripts/guest-claim-hook.test.mjs`、`scripts/purchase-intent.test.mjs`；后端 `OAuthAnalyticsBridgeServiceTest`、`GoogleOAuth2SuccessHandlerTest` 含 `afterCommit` 302 重定向）。 |
| Console 推送后复验与线上只读核对 | Node v22.23.4 下执行 `npm run test:unit`，395/395 通过（0 失败、0 跳过）；`git diff --check` 通过。`a8ec022` 推送 `origin/main` 后触发 Vercel Production 自动构建并完成（状态 `success`，GitHub Deployment ID `8307724930`，Vercel Deployment ID `4ZmdaN1yCLkKPeRLGEMLFapU6oTN`）。线上只读抽检 `https://previewship.com/`、`/es/try`、`/es/guides/html-to-page` 均返回 HTTP 200，主包由旧版 `main-DHsHFJRJ.js` 切换为 `/assets/main-CXAX23R_.js`，7 项核心特征全部命中线上产物：`guest_claim_cta_clicked`、`previewship_rotate_acquisition_v2`、`previewship_oauth_rotation_lock`、`urlStatus==="EXPIRED"`（命中主包及关联路由分片），`content_uploader_experiment_assigned`（命中 `/assets/public-content-DGVH23dr.js`），`Fija esta URL gratis` 与 `Lock this fixed URL for free`（命中 `/assets/guest-claim-result-card-DXoBEfb6.js`）。 |

**已知能力边界与待验限制**：

- **无 Web Locks 能力边界**：当浏览器或受限上下文不支持 `navigator.locks` 或拒绝申请互斥锁时，前端仅在尚未进入临界区的前提下退化为同步条件轮换与双作用域 Cookie 清理（不吞掉清理与轮换），该退化路径无法保证同源多标签之间的严格互斥；不支持 Cookie Store API 时仍执行同步 `document.cookie` 清理及不可裁剪回读屏障。
- **生产联调待闭环项**：Backend `5fc9e145` 尚待负责人经云效流水线完成生产滚动上线；真实 Google OAuth 生产登录/注册（含 HTTPS `.previewship.com` 父域 Cookie 投递与双作用域清理、多标签并发与回跳认领）及后端生产事件落库验收，均需在后端生产发布完成后补验。模块 5 认领到期邮件（`enroll`/`recall`）与 `?ref=badge` 继续保持冻结。

## 2026-12-02 网站巡检三项补修

本地基线为 Backend `c9e1b25`、Console `2976be3`、版本文档 `e597e57`。三仓均在 `dev_2.0.1` 验收。环境使用隔离 PostgreSQL 17.11、Redis、Java 21 和桌面 Chrome；设备宽度通过浏览器视口模拟。构建、浏览器和后端均使用本地合成制品、账号及验证码。

| 验收项 | 修前 | 修后 |
| --- | --- | --- |
| PostgreSQL 空库、并发与重启 | 两个独立空库在 V27 建并发索引时均等待 Flyway 另一连接的事务，5 秒后报 55P03。 | 应用默认使用会话级迁移锁。两套 Boot 上下文同时对空 schema 启动，44 项迁移只执行一次，V27 索引有效，V46 成功；再启动后迁移历史一致。独立 JAR 从空库启动、重启和业务 HTTP 均通过。保留外部 DDL 锁时 5.134 秒返回 55P03 并回滚，释放阻塞后成功，业务连接的 `lock_timeout` 为 0。 |
| 游客 READY 卡 | 英文教程 390px 宽度在发布成功后被按钮撑到 423px。 | 首屏发布器使用可收缩的单列，认领文字与复制、打开链接的操作行可换行。在 8 种语言各 320/360/390/768/1366px 的 40 个组合中，长链接与认领控件均在可用宽度内，成功后未增加页面宽度。共享导航另有既有溢出，例如英文 768px 页面在发布前后均为 908px。 |
| v5 教程覆盖 | 35 项名单把已合并的英文旧地址另算一页。 | 逐个读取本地静态构建，34 个页面均有独立 HTML、标题和自指 canonical。旧英文入口保留永久跳转，目标教程仍入组。 |
| 真实用户链路 | 游客发布、注册登录、回跳认领以及原预览地址均须可用。 | 使用指向回环代理的前端构建及真实 JAR：390px 教程实验组粘贴 HTML、打开沙箱预览、提交 201、轮询到 READY，页面实宽 390px。邮箱注册 201、登录 200、认领 200 且只提交一次；项目列表保留原 URL，浏览器草稿已清，页面异常为 0。另从本地托管目录通过 HTTP 回读发布的首页和 CSS。 |

Console 在 Node 24.22.3 下执行 `npm run test:unit`，378/378 通过；`npm run lint`、`INDEXNOW_ENABLED=false npm run build` 和公开 SEO 校验通过。在完整构建后执行 `node scripts/guest-claim-layout.browser.mjs`，40/40 通过。浏览器脚本按已有约定用 `PLAYWRIGHT_MODULE`、`PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指向本机 Playwright 与 Chrome。

后端沿用下节的两个回环测试库。全量 `mvn -o test` 共 1,156 项，0 失败、0 错误、13 项条件跳过，用时 7 分 36 秒。切到独立报表库补跑 `AdminAnalyticsOutcomePostgresIntegrationTest` 5/5 通过；合计 1,148 项通过，余下 8 项为真实 OpenRouter 调用。新增回归在 `FlywayLockTimeoutPostgresTest`。另验 44 个历史迁移、14 项数据和约束检查，JAR 打包通过。三个仓库均通过 `git diff --check`。

历史 V27 无效索引已分别在版本未登记、已登记两种本地副本演练恢复，操作边界见[上线说明](release.md#2026-12-02-后端清理迁移等待与停机)。本轮未执行提交、部署、真实发信或付款。

## 2026-12-02 巡检修复独立测试退回后的本地复测

起点为后端 `master@83f4aed` 加上上一轮交付的未提交改动。修前副本按该起点重建。使用本机 Java 21、Maven 3.9.11、PostgreSQL 17.11、Redis 8.10.1 与实际 Jedis 连接池。所有账号、日志、消息、制品均为合成数据。独立测试结论仍由测试方填写。

| 事项 | 修前证据 | 修后行为和证据 |
|---|---|---|
| QA-MNT-1、L1、L2：构建日志的套餐资格 | 同层 PG 9 项中 3 项失败。在另有活跃 Pro 时，游客过期日志仍在。ACTIVE/FREE 或月付宽限恰好结束也会错误保留旧日志。 | 调度 → 按 UTC 计算套餐截止 → 原生仓库方法按页删除。只左联有效月付、年付订阅，游客及无有效付费者使用 Free。所有原生占位符显式绑定。按已有商业权益规则，ACTIVE 且周期为空或结束后尚不足 24 小时有效，整 24 小时回到 Free。 |
| QA-MNT-2：UTC 无时区列 | 上海会话下，6 天 20 小时样本与显式 TIMESTAMPTZ 截止比较得到 true，与 UTC TIMESTAMP 截止比较得到 false。旧 Hibernate 仓库入口在本机未触发该样本误删，未证实线上发生过误删。 | 同一上海会话内调用真实仓库，四个截止参数均为 UTC LocalDateTime。覆盖 Free、月付、年付、取消及商业宽限前、整点、后各 1 微秒。每种套餐严格删除早于截止的记录，保留截止、截止后 1 微秒及 6 天 20 小时样本。另由真实调度入口验证游客及跨页清理。 |
| QA-MNT-3：中断、清理锁和租约 | 真实单连接池持续占用 150 ms。修前两个清理任务（正常返回、抛业务异常）均出现 RedisConnectionFailureException，锁仍在、中断标志被消耗，后者丢失主异常。单独关闭部署租约会留下执行键。先调用旧 stillOwned 检查并发位时，检查消耗中断位、跳过并发位归还，随后执行键可以释放，但账号计数仍在。另复现仅比对执行令牌时，旧构建可误减同一账号 TTL 到期后重新领取的并发位。 | 释放命令独立借连接，单次有界 2 秒。原任务异常保留，解锁也失败时列入 suppressed 并告警。池最大等待设为 8 秒测试争用：短占用时两例分别 0.161/0.165 秒完成并归还令牌。持续占用时约 2 秒返回，工作器两项释放合计 4.05 秒并分别告警。Redis 中仍有 TTL。令牌易主和计数重建均有真实 Lua 回归。 |
| QA-MNT-3、M2：真实生命周期及恢复 | 在途任务可能在 Spring 中断时持有清理锁、执行租约或构建并发位。Boot 3.4.3 每阶段默认 30 秒，独立 Spring 6.2 Context 默认 10 秒，仓库 Pod 清单总宽限为 90 秒。 | 关闭后停止领新消息。5 秒后打断已完成 BUILDING 领取的恢复任务（数据库领取和终态由仓库替身提供，Spring Context、Redis、PEL 与连接池为真实组件）。有、无主动重设中断位两种情形均先归还并发位及执行租约，再停 Jedis，调度线程退出时保留中断位。约 5.2 秒完成。原消息仍在 PEL，另一消费者按终态接管并 ACK。保留现有的 5 秒在途等待设置。 |
| M1：latest READY 托管续租 | 两个对照在修前已经通过，是原交付的测试缺口。 | 真实调度、PG 和临时文件，冻结可预期的订阅到期值，用账户权益替身提供快照。付费 latest 保留原文件及指针，预览续至账期末加 3 天托管宽限，再叠加历史保留期。免费对照的过期文件被删并落删除时间。三天只用于托管契约。 |
| L3：Flyway 并发启动 | 本地解析的 Flyway PostgreSQL 10.20.1 尝试非阻塞 advisory 锁再做重试，单次数据库 lock_timeout 无法限定整个重试时间。 | 两个真实 Boot/Flyway 实例共用本机随机 schema。观测到第一个实例持有 advisory 锁并执行 8 秒合成迁移。第二个实例 8.137 秒后成功，V2 只应用一次且迁移内读到 5s。另一个 DDL 锁实验在 5.109 秒收到 55P03，回滚完整，解锁后重跑成功，业务连接为 0。 |

按下节准备回环地址的两个专用库和环境变量，在后端目录顺序运行以下命令。

```sh
mvn -o -Dtest=CleanupSchedulerPostgresTest,DeploymentWorkerRecoveryTest,DeploymentWorkerArtifactFailureTest,DeploymentNotificationPolicyTest,SchedulerShutdownTest,FlywayLockTimeoutPostgresTest,RetainedDeploymentConcurrencyPostgresTest,ActivePreviewServiceTest,RetainedContentCheckArtifactTest test
mvn -o test
PREVIEWSHIP_TEST_POSTGRES_URL="${PREVIEWSHIP_TEST_POSTGRES_URL%/*}/previewship_test" mvn -o -Dtest=AdminAnalyticsOutcomePostgresIntegrationTest test
python3 ../docs/version/2.0.1/verify-local-migrations.py
git diff --check
git -C .. diff --check
```

定向 9 类 124/124 通过。全量 Maven 用时 5 分 47 秒，共 1,155 项，1,142 通过、0 失败、0 错误、13 条件跳过。在另一专库补跑经营报表 5/5 后，累计 1,147 项通过，余下 8 项为真实 OpenRouter 网络测试。后端与根仓 git diff --check 均通过。历史迁移 V2–V42、V44–V46 共 44 个与 14 项数据/约束检查通过。Redis 永久不可用或进程被强杀时，清理锁（本项任务 30 分钟）、执行租约（90 秒）及账号并发计数（10 分钟）仍依赖 TTL。已入 PEL 的消息可在恢复后接管。本文实测范围为隔离本机，生产锁图、线上数据和发布效果仍待独立观测。

## 2026-12-02 后端清理、迁移等待与停机（本地）

后端基线 `master@83f4aed`，本机 Java 21、Maven 3.9.11、临时 PostgreSQL 17.11、临时 Redis 和合成文件。群内巡检提供了发版等锁、连接池耗尽和退出期间 Redis 报错的时间线。下表的锁、查询数和耗时均来自独立本机实验，生产阻塞者和完整锁链未取证。

| 验收项 | 修前与修后实测 |
|---|---|
| 零候选项目 | 每项目只有 latest。旧入口 360 项目 722 条 Hibernate SQL，两次采样分别为 514 和 466 ms。旧入口放大到 36,000 项目，同一事务持续超过 3 分钟，独立连接对首项目 `FOR UPDATE NOWAIT` 失败，随后主动结束实验。新入口同数据两种规模各 2 条 SQL，最终全量样本分别 14 ms、50 ms。 |
| 真实待删项 | 扫描以轮初最大部署 ID 为上界，每页最多 128 个候选；按套餐、到期、历史排名、恢复类型、在途来源和删除标记筛选。260 条合成记录含 1 条已删除，其余 259 条跨三页处理，实际 1,040 条 SQL、456 ms，原删除时间戳保留。 |
| 锁与文件 | 每条用现有项目锁协议，遇在途写入 `SKIP LOCKED`；锁内用同一谓词重查。测试在首条临时文件操作时从独立连接验证该项目锁仍在、其他项目可写、后续状态变化受保护；最终全量样本单条事务 15 ms（含探针），测试结束后首条可再次加锁。文件系统仅在本条事务内 unlink，扫描不持有连接。普通保留清理遇非空目录时旧实现误记已删除，新实现保留资格，解除障碍后成功；封禁和主动删项目沿用原逻辑撤销语义。 |
| 权益及恢复 | 配额排除 latest、未成功发布和技术审核恢复副本，以创建时间、ID 稳定排序。latest 仍遵循自身到期时间，当前 READY 有有效付费托管时先刷新租约。实测免费与付费数量差异、INTERNAL、技术恢复期限、在途重发保护、页中已删除及失败重试；既有两种并发重发顺序复测。 |
| 构建日志与任务锁 | 按原套餐截止时间分批删除，260 条跨页，付费期限内的日志保留。两个每日任务共用专用调度线程，默认调度器可继续工作。令牌 Lua 在任务边界续期，易主后停止领下一项，旧持有者无法解开新锁。 |
| Flyway | 新建迁移独占连接，加载实际 Boot 配置。一个受控共享锁阻止测试迁移的 ALTER。旧版触发测试的 9 秒 statement_timeout（57014），新版约 5.1 秒触发 lock_timeout（55P03）；先创建的表和版本 2 均未提交。释放锁后同一迁移一次成功，迁移内读到 5s，业务连接读到 0。既有 44 个迁移至 V46 和 14 项历史检查通过。 |
| Spring 生命周期 | 旧版真实 Context 关闭先停止模拟 Redis，任务尚未解锁。新调度器参与先于 Jedis 的 stop 阶段，拒绝延迟任务，先排空 5 秒再中断慢任务。真实临时 Redis 中，关闭在途 worker 后执行租约已释放，原消息留在 PEL，由新消费者恢复并 ACK。运行中获取 Redis 锁异常继续向调度入口传播。 |

**复跑环境与命令**

在回环地址的全新临时 PG 建 `previewship_analytics_regression`、`previewship_test` 两库，按迁移版本顺序初始化两个 public schema（直接查表的既有报表测试需要）。自动化改写的 schema 均限本机测试库。设置 `PREVIEWSHIP_TEST_POSTGRES_USER`、`PREVIEWSHIP_TEST_POSTGRES_PASSWORD` 为该实例的合成凭据，`PREVIEWSHIP_TEST_POSTGRES_URL=jdbc:postgresql://127.0.0.1:<port>/previewship_analytics_regression`。

```sh
# 在 backend 目录顺序运行，避免并发 javac 重写同一 target。
mvn -o -Dtest=CleanupSchedulerPostgresTest,FlywayLockTimeoutPostgresTest,SchedulerShutdownTest,DeploymentWorkerRecoveryTest,DeploymentNotificationPolicyTest,ActivePreviewServiceTest,RetainedContentCheckArtifactTest,RetainedDeploymentConcurrencyPostgresTest test
mvn -o test
PREVIEWSHIP_TEST_POSTGRES_URL="${PREVIEWSHIP_TEST_POSTGRES_URL%/*}/previewship_test" mvn -o -Dtest=AdminAnalyticsOutcomePostgresIntegrationTest test
python3 ../docs/version/2.0.1/verify-local-migrations.py
git diff --check
git -C .. diff --check
```

基线独立副本重放 4 项探针，查询数、删除失败标记、Flyway 锁与关闭顺序均命中预期失败。开发中有一次大套件与增量编译共用 target 导致类装载错误，该轮作废。真实关闭测试还暴露了中断计时与独立 Spring Context 的 10 秒阶段上限重合的问题。将中断提前到 5 秒后，原慢任务用例连续三轮释放真实租约并恢复消息。

最终 8 类定向回归 64/64 通过。最终全量 1,139 项，1,126 通过、0 失败、0 错误、13 条件跳过，用时 5 分 35 秒。第二个隔离库补跑经营报表 5/5，通过总数为 1,131；余下 8 项为需真实 OpenRouter 网络的用例。

实测时单条项目锁覆盖该文件的 unlink 和数据库提交，存储挂起可能延长该条。物理删除后数据库提交失败时，下一轮会重查并幂等处理缺失文件。Redis 在单次超长操作中到期、强制杀进程或底层调用长时间不响应中断时，仍依赖项目锁、执行令牌、PEL 和 TTL 恢复；本地数据不代表生产耗时或远端存储表现。

## 2026-12-02 到期清理与提醒的单条事务（M-R2-1）

后端基线为 `master@f4cef34` 加本轮开始时已有的 41 个已跟踪修改和 4 个未跟踪文件。验证使用 Java 21.0.9、Maven 3.9.11 和临时 PostgreSQL 17.11 实例。新回归在回环地址的专用库内新建随机 schema，由 Flyway 执行到 V46。调度入口、Spring 事务代理、JPA、登记和投递 SQL 均走实际实现；Redis、渠道、邮箱供应商使用本地替身。

| 同批三条（按实际处理顺序） | 改前：提交后的数据库 | 改后：提交后的数据库 |
|---|---|---|
| `cleanupExpiredPreviews` | 三条均为 READY，无 EXPIRED 登记；入口返回时抛出 `UnexpectedRollbackException` | 第一、三条均为 EXPIRED，各一条 PENDING 登记；第二条 READY，无登记 |
| `sendPreviewExpiryReminderEmails` | 三条均为 READY，无 REMINDER 登记；入口返回时同样抛出异常 | 三条仍为 READY，第一、三条各一条 PENDING 登记，第二条无登记 |

两组都在实际 `register` 的 MANDATORY 事务代理**内部**执行真实登记、更新部署上的测试探针并 flush，然后仅对当轮第二条抛出 `IllegalStateException`。探针使没有部署状态转换的提前提醒也能验证原子性。两个入口均访问全部三条。在调度返回后的新事务按行回读，探针改前为 `0/0/0`，改后为 `1/0/1`。随后单独运行 `deliverDue`，前后两条各投递一次，中间条零次。移除瞬时故障后，再跑同一入口和发送器，中间条才首次投递，三条合计三次。清理样本均为 Vercel，失败条的删除替身计数在下一轮后为两次。

**实现与复审**

- `CleanupScheduler` 的两个入口挂起外层事务，沿用原有整轮 Redis 锁和每用户权益快照。候选扫描仅传部署和项目 ID。每条在 `TransactionTemplate` 中取得既有项目行锁，重查 latest、状态、期限和托管权益。部署更新与认领登记共享该条事务，日志保留失败部署 ID 和异常。
- `DeploymentRepository` 的历史 Vercel 扫描排除当前 latest，单条处理时再核对，防止失败的 latest 被历史路径单独写成 EXPIRED。实测历史 SUPERSEDED 部署在事务内是受管实体，处理后变为 EXPIRED，当前版本保持 READY。
- 未入组旧提醒在提交后领取原 7 天 Redis 去重键。提交失败时零预留、零发信；供应商替身抛错后释放本次预留，下轮成功，再次扫描去重。付费租约续期持久化、INTERNAL 跳过、宽限/托管到期通知在提交后调用均经测试。入组路径继续由 V46 账本异步投递；C4 换版、双唯一键及发送阶段沿用原实现。
- 渠道撤站、清除 current 和写过期页发生在数据库提交前。数据库回滚后，已执行的渠道操作可能仍然生效，原 READY 记录仍符合条件时下一轮重新核验并重试该部署。现有渠道实现对部分删除/写页错误记告警，数据库 EXPIRED 本身不能证明远端撤站成功。已有 Redis 锁租期分别为 9/14 分钟，本次验证了锁内执行顺序，未测超过租期的运行。
- 业务文件为 `worker/CleanupScheduler.java`、`repo/DeploymentRepository.java`。测试文件为新增 `service/CleanupSchedulerPostgresTest.java` 及适配候选查询和事务依赖的 `worker/DeploymentNotificationPolicyTest.java`。本次无新增迁移或配置。

**复跑命令与环境**

数据库定向套件通过 `PREVIEWSHIP_TEST_POSTGRES_URL`、`PREVIEWSHIP_TEST_POSTGRES_USER` 和 `PREVIEWSHIP_TEST_POSTGRES_PASSWORD` 指向新建的本机 `previewship_analytics_regression`；两个库的 `public` schema 均需预先执行现有迁移，供直接查表的报表测试使用；第三条使用其测试限定的第二个本机库 `previewship_test`。所有真实 OpenRouter 测试关闭。

| 命令 | 结果 |
|---|---|
| `mvn -o '-Dtest=CleanupSchedulerPostgresTest#middleRegistrationRollsBackOnlyItsOwnDeployment' test` | 修前首次复现；保留修前业务源码的临时副本上用最终测试再次复现，2 项均因整批回滚而失败。相同测试在修后定向套件通过。 |
| `mvn -o -Dtest=CleanupSchedulerPostgresTest,DeploymentNotificationPolicyTest,ActivePreviewServiceTest,HostingEntitlementServiceTest,SubscriptionLifecycleNotificationServiceTest,AdminAnalyticsAcquisitionPostgresRegressionTest test` | 6 类 48 项，全部通过，含新增 6 项及 C4/V46 真实 PostgreSQL 回归。 |
| `mvn -o -Dtest=AdminAnalyticsOutcomePostgresIntegrationTest test` | 5/5 通过。 |
| `python3 docs/version/2.0.1/verify-local-migrations.py`（根仓） | PG 17.11 顺序执行 44 个迁移（V2–V42、V44–V46），14 项历史兼容及约束检查通过。 |
| `mvn -o test`（最终全量） | 1128 项，1115 通过、0 失败、0 错误、13 条件跳过，耗时 5 分 39 秒。另库已补验其中 5 项，合计 1120 项通过，余下 8 项需访问真实 OpenRouter。 |
| `git diff --check`（后端、根仓） | 通过。另对新增的 PostgreSQL 回归文件做了空白检查。 |

首轮全量的 1 项失败来自临时库准备：`AdminAnalyticsRepositoryPostgresIntegrationTest` 在 `public` 缺少 `product_events`。给同一本机临时库的 `public` 执行现有迁移后，`mvn -o -Dtest=AdminAnalyticsRepositoryPostgresIntegrationTest test` 单项通过，再重跑上述全量通过。两轮之间只补测试库迁移。临时实例已关闭。根仓基线 `main@a5d9dfe`，本次仅更新本文及仅本地留存的任务单后端栏。后端本地复审通过，交独立复验；STG 实际邮箱送达、OAuth、Stripe 及发布仍待负责人安排。

## 2026-12-01 增长 v5 独立测试退回修复

业务仓基线 `master@f4cef34`。Java 21、Maven 3.9.11、PostgreSQL 17.11；仅使用本机回归库的隔离 schema、合成账号和 HTTP 替身。工作区保留原有未提交改动。未操作共享环境、外部支付或邮件服务。

| 项目 | 触发条件、修复与验证 |
|---|---|
| B1、B3 | 首次曝光的 UTC 无时区时间直接与带时区数据库时钟比较，会受会话时区影响。实验查询现绑定服务端统一计算时点的 UTC 时间，过期/封禁后仍保留的 ready_at 按全站成功状态集过滤。真实 PostgreSQL 会话 Asia/Shanghai 验 6 天 20 小时、整 7 日、BLOCKED 的实验 ready、owned 和单跳 readyVisitors。 |
| B2 | 结算入口统一规范化 surface 和 trigger，服务端核对认领入组、最新部署与实际恢复资格；不符合条件的邮件入口回到通用 Billing。定向测试通过模拟资格服务验证拒绝及成功分支，使用合成上下文。 |
| BF4 | 手动重发与订阅恢复在同一项目行锁下查找同源进行中任务。两个 PostgreSQL 会话确认真实锁等待；自动恢复先行时手动 HTTP 请求返回 409，手动先行时返回 201 并由回调复用。两种顺序均只有一个子部署和一次入队，只有手动优先消费一次重发额度。已存在的手动任务不计作订阅自动恢复通知。 |
| C4/M6 | V46 保存调用供应商前的阶段证明，项目每种通知限一封。旧任务被领取但尚未发送时换版可重新登记；已发送的类型沿用原记录，未知回执保留 REVIEW，另一类可在最新部署实际到期时发送。PG + 本机 HTTP 替身核对并发、邮件中的新版部署 ID、幂等键、两种终态以及 V45 历史兼容规则。 |
| M7 | 对同一账号 40 个过期项目逐个刷新权益会重复读取订阅。展示层改为复用本次请求已有的账号快照，结算及发送时仍重新核验。隔离 PostgreSQL / Hibernate 逐项实测 41 条订阅查询降至 1 条（含请求起始读取）。该数字仅指账号订阅查询，项目和制品资格仍逐项核验。 |

定向测试 `mvn -o -Dtest=AdminAnalyticsAcquisitionPostgresRegressionTest,AdminAnalyticsServiceTest,AdminAnalyticsRepositorySqlShapeTest,StripeControllerRetentionContextTest,BillingOfferServiceTest,DeployServiceRedeployLatestTest,SubscriptionHostingServiceTest,RetainedDeploymentConcurrencyPostgresTest,ConsoleControllerTest test`。数据库 URL 仅限本机 `previewship_analytics_regression`，其他环境跳过专用并发回归。迁移验证从根仓运行 `python3 docs/version/2.0.1/verify-local-migrations.py`，44 项迁移至 V46 通过，临时实例已销毁。

最终定向共 80 项全部通过。全量 `mvn -o test` 用时 5 分 37 秒，1122 项中 0 失败、0 错误、13 项条件跳过。另用新建的本机 PostgreSQL 测试实例运行 `mvn -o -Dtest=AdminAnalyticsOutcomePostgresIntegrationTest test`，5/5 通过，该实例已销毁。合并两次运行共通过 1114 项，其余 8 项为需要真实网络模型的用例。本地后端及根仓版本文件 `git diff --check` 通过。前端组合态、受控邮件送达、真实支付与生产链路交独立测试另验。

## 2026-12-01 增长 v5 后端本地验证

后端基线 `master@f4cef34`，Java 21、Maven 3.9.11、PostgreSQL 17.11。数据库数据与制品均为本机合成样本。

| 检查 | 本地结果 |
|---|---|
| `mvn -o -Dtest=<下列测试类> test` | 22 类、206 项全部通过。涵盖两个上传入口、认领维度与权限、恢复资格与 Checkout、验签与重复 Webhook、原链接和保留制品、管理员权限与归因。 |
| `mvn -o test` | 1117 项（含本次追加两项），用时 5 分 28 秒，0 失败、0 错误。13 项受环境限制跳过，其中 5 项数据库测试在指定库名下单独通过，8 项真实 OpenRouter 调用按本地测试范围未启用。两次运行合并共验证 1109 项。 |
| `mvn -o -Dtest=AdminAnalyticsOutcomePostgresIntegrationTest test` | 使用该测试限定的独立本机 `previewship_test` 运行，5/5 通过。 |
| `python3 docs/version/2.0.1/verify-local-migrations.py` | 在临时 PostgreSQL 实例上顺序执行 43 个迁移至 V45，验证历史认领未入组、没有预填通知、badge 约束及既有迁移规则。 |
| `AdminAnalyticsAcquisitionPostgresRegressionTest` | 使用本机 `previewship_analytics_regression` 中的隔离 schema，Flyway 从空库执行至 V45，7/7 通过。覆盖多页曝光七日去重、已有账号认领、来源历史桥唯一性、订阅首次激活、30 分钟窗口、4 线程合计 8 次登记和 8 次抢占发送与响应丢失重试。90 天窗口、1 万条合成旅程的单跳查询在定向运行中 `EXPLAIN ANALYZE` 为 213.84 ms。 |

定向测试类（从独立后端仓运行）：

```sh
mvn -o -Dtest=GuestDeploymentControllerTest,GuestDeploymentServiceTest,DeploymentArtifactServiceTest,PublicProductEventGateTest,AdminAnalyticsRepositorySqlShapeTest,AdminAnalyticsAcquisitionPostgresRegressionTest,SubscriptionHostingServiceTest,StripeControllerRetentionContextTest,AdminAnalyticsRepositoryPostgresIntegrationTest,AdminAnalyticsPinnedHttpTest,GoogleOAuth2FailureHandlerTest,BillingOfferServiceTest,StripeControllerWebhookRetryTest,ConsoleControllerTest,ProductEventServiceTest,DeployServiceRedeployLatestTest,DeployServiceGuestDeploymentTest,DeployServiceUploadPackagingTest,SubscriptionCheckoutServiceTest,StripeControllerAttributionTest,AuthControllerTest,OAuthAnalyticsBridgeServiceTest test
```

邮件使用本地 HTTP 替身，支付回调使用合成签名，恢复测试使用原项目名与本机保留 ZIP 的实际字节。STG Google 授权、邮件投递、Stripe 测试模式付款至恢复以及前后端浏览器联调须单独验收。发布与停发条件见[上线说明](release.md#2026-12-01-增长-v5-后端发布顺序)。

本次补测在 `mvn -o -Dtest=AdminAnalyticsAcquisitionPostgresRegressionTest,AdminAnalyticsServiceTest,AdminAnalyticsPinnedHttpTest,AdminAnalyticsOverviewCacheTest,ConsoleControllerTest,SubscriptionHostingServiceTest test` 中通过 64/64 项。新增的序列化回归在修正前观测到旧数据会返回空对象字段值（`null`），修正后缺失指标对象时省略字段，零分母仍明确返回 `readyRate:null`。两个报告窗口共用响应中的服务端计算时点。项目列表的 MockMvc 请求在可读保留制品和既有恢复任务并存时返回 `RESTORING`、`autoRestoreEligible=false` 和 `restorable=true`，无需调用购买资格服务。前端展示与数据库替身之外的恢复链路须独立验收。

## 2026-11-26 备用模型与审核输入

Backend 基线 `c2588c7`。旧版客户端在生产同类参数契约下复现 `AI_HTTP_ERROR`。真实网关的合成请求确认，仅替换输出字段时，故障通道仍会以 HTTP 400 拒绝零温度。新版按本次实际模型分别构造主请求和纠正请求。离线契约覆盖原模型自纠、主备互换、自定义旧模型、严格结构化响应及输出额度。

以只读方式取回 11 份事故留存制品，逐份核对完整 SHA-256 后使用新旧扫描器离线回放。旧版为 48,816–48,988 字符、零个可提交批次；新版为 47,445–47,617 字符，每份一个完整批次。展开后与原输入逐项一致，覆盖 242 项候选、2,914 条引用、132 个本地目标及全部摘录。制品没有外发或触发生产补审。额外回归覆盖预算恰好等于上限和超出一个字符，以及独立页面必须分别评分的边界。

使用本地新版 Java 客户端和真实网关执行 `OpenRouterContentRiskLiveTest` 中的 `primaryAndFallbackSupportTheStructuredContractOnSyntheticAccounts` 和 `compactAndRegularCandidatesReachTheSameGroundedDecision`。主模型、备用模型对正常合成样本均返回 PASS，对高风险样本均返回 HOLD；网关日志确认备用模型的高风险请求在原故障通道 3 返回 HTTP 200。对相同样本逐一切换常规与紧凑编码后，最终判定一致，高风险结果的证据均可追溯到本次送审片段。真实请求只含合成数据，未创建发布。

后端通过 `mvn -o '-Dtest=Test*,*Test,*Tests,*TestCase,!OpenRouterContentRiskLiveTest' package`。常规套件 1,092 项，其中首轮通过 1,084 项（含 4 项 512 MiB 堆压力测试）；其余 8 项通过 `-Dtest=*PostgresIntegrationTest` 在已迁移的本机独立 PostgreSQL 17 测试库验证。打包后比对了 4 个变更类和应用配置，均与本次编译产物一致。真实网关验收单独执行，线上应用尚未发布本次构建。

## 2026-11-24 审核未决处理（本地）

基线为根仓库 `a85db94`、Backend `e2298f7`、Console `1ace938`。使用 Java 21、本地测试库、合成制品和替代模型响应验证。

- 回归先复现三个缺口。前置解码超限走通用重传提示，真实引用与本地风险类别不匹配时没有定向纠正，旧版游客入口在项目已隔离时点击整改会立即重传。修复后核对提示、同项目整改、原上传文件重试资格及自动复核状态。
- 客户端传输测试覆盖有效纠正、重复错引、改判 SAFE、超时，以及替换或只修正部分原风险类别。服务层继续区分风控未决与确认风险，恢复条件沿用独立高置信安全复核。
- 合成制品在默认策略下复现单次解码输出 346,552 字符超过 144,000 字符。另用真实审核服务和本地持久层核对前置、后台两条链路的解码日志、用户可见文件定位和隔离状态。日志未包含上传路径和源码。
- Backend 使用 `mvn -o '-Dtest=Test*,*Test,*Tests,*TestCase,!ContentRiskScannerMemoryBudgetTest' package` 打包通过。1,076 项通过，15 项依赖真实模型或外部 PostgreSQL 的测试按条件跳过。全量首轮另有 4 项 512 MiB 堆压力测试通过。单次输出和编码字面量上限使用独立合成样本，最终两项均通过。
- 本地 PostgreSQL 17.11 通过 42 个既有迁移及四个只读验收 SQL。合成数据验证同项目多次提交去重、待执行撤销与已完成撤销分开、已恢复版本退出当前影响统计。
- Console 使用 Node 22 运行 `npm run test:unit`，364 项通过。Lint、类型检查及构建通过，构建时关闭 IndexNow 提交。CLI、MCP 和编辑器扩展合计 4 项回归通过，类型检查和构建均通过。

上线验证范围包含真实模型对纠正提示的效果、生产原链接访问及 SLS 告警送达。发布和回滚边界见 [上线说明](release.md#2026-11-24-审核未决处理)。

## 2026-11-16 审核中转端点配置（本地）

基线 Backend `a3c44a7`，开始时后端干净，根仓库已有 API 文档改动，本轮保留。按用户确认的自建兼容中转用法，移除客户端硬编码端点，绑定可编辑 YAML 的完整 URL 与既有 key；本轮没有读取或修改生产配置/凭据，也未请求真实模型或中转平台。

- 原问题回归先失败：配置自定义前缀 URL 后，实际传输调用仍收到旧 OpenRouter URL；修后主模型及备用纠正模型均收到配置 URL 和合成 key，完整路径不被重写，严格 schema 仍保留。
- 实际加载 `application.yml` 与 `application-prod.yml` 验证绑定；支持配置字面量及占位符环境覆盖。旧默认兼容单独测试，不要求用户可编辑 YAML 保留旧域名/空 key。空地址、相对路径、非 HTTP(S)、缺主机和非法地址均导致启动失败。
- 显式启用的真实模型测试也改为读取应用配置，避免切换中转后仍携带新 key 访问旧端点；本轮仅编译，未开启真实调用。
- Java 21 下 `mvn -q -Dtest=ContentRiskPropertiesTest,OpenRouterContentRiskClientTest,ContentRiskBatchClientTest,ContentRiskPromptPlanTest,ContentRiskPersistenceTest package` 退出 0：**136 项通过，失败/错误/跳过均为 0**。覆盖配置 4 项、客户端 58 项、分批 6 项、预算计划 15 项、审核持久化 53 项；最终 JAR 已包含新 URL 配置。
- 独立静态复核及根仓库/Backend 的 `git diff --check` 通过。请求格式、provider 参数、模型标识、预算与安全判定保持现有契约；mock 和本地 H2 结果不等于真实中转支持或生产验收。本轮未重跑无关完整压力测试。

无新增依赖或 SQL，尚未提交或部署，不会自动补审存量终态 UNKNOWN。配置、生效方式及真实端点验收边界见 [上线说明](release.md#2026-11-16-审核中转端点配置)。

## 2026-11-06 生产 OOM 增量（本地）

基线：Backend `144d61f`、根仓库 `4cbee07`，后端开始时干净；根目录已有版本文档改动，本轮保留。只读核对生产镜像 `prd_2026-10-26-17-58-55`：北京时间 10 月 16 日 23:59:43、11 月 4 日 04:14:25 两次内核 OOM 都与对应 Pod UID 对齐，均为 `CONSTRAINT_MEMCG` 和约 1 GiB 匿名内存。最近一次退出 137，约 52 秒后恢复 Ready；事发时文件缓存仅约 44 KiB，不能归因为节点全局 OOM 或文件缓存。

当前生产进程确实使用 `Xms128m/Xmx512m`；重启前最后一次 GC 为 `461M→106M`，保留日志无 Full GC。调查时进程 RSS 约 844 MiB、堆提交 260 MiB、glibc 32 个分配区合计约 321 MiB（内部空闲约 212 MiB），支持原生内存保留是重要促成因素。缺少旧进程临终 NMT/allocator 快照，不能据此定位全部旧占用或断言某次业务请求造成泄漏；审核线程与 HTTP 写入分别是两次最后触发分配的位置。

本地实现控制原生分配区与 NIO 缓存，并将真实快照写入分块；不改 Java 堆/容器上限、文件权益、审核结果、安全门禁或快照格式。参数唯一说明见 [上线](release.md#2026-11-06-生产-oom-增量上线)。

| 范围 | 验证与边界 |
| --- | --- |
| 原生分配器对照 | 复用本地 Linux aarch64 Temurin 21.0.13 / glibc 2.43，1 GiB 内存及 swap 总上限、0.5 CPU；24 线程执行有界 `malloc/free`，每组 3 轮。默认/2/4 个分配区的 GC 后 RSS 中位数为 177.5/119.8/115.5 MiB，allocator 内部空闲为 112.0/54.5/49.6 MiB；分配阶段耗时中位数 1502/2001/1593 ms，据此选 4。它是机制对照，不是历史请求重放，不能外推生产节省量、GC 回归或业务吞吐 |
| NIO 机制对照 | 同镜像写 100 MiB：默认线程 direct 缓存保留 100 MiB；仅限制缓存后降至约 8 KiB，但瞬时 RSS 高水位仍约 267 MiB；8 KiB 分块对照将高水位降至约 168 MiB。该实验分块与最终实现的 64 KiB 不同，数值不冒充最终应用峰值 |
| 真实快照回归 | 新增独立子 JVM，512 MiB 堆和 8 MiB direct 上限，调用实际快照服务写入约 100 MiB−17 字节。修前因申请 104857583 字节 direct buffer 失败；64 KiB 分块后完成写入、审核选择性读取、完整恢复、所有文件字节/哈希及删除校验。包含中文文件名、空 JS、最后不足一块；未设置缓存阈值来掩盖原写法的瞬时分配 |
| Linux 快照回归 | 将编译后的实际服务/测试类在上述 Linux 镜像中再次运行：1 GiB 容器、0.5 CPU、512 MiB 堆、8 MiB direct 上限、无外网，退出 0 / `SNAPSHOT_REPLAY_COMPLETED` |
| 后端完整测试与打包 | macOS Java 21.0.9：`mvn -q clean package` 退出 0；Surefire **1,085 项，1,070 通过、15 条件跳过、失败/错误 0**，产出实际 JAR。跳过为 7 项显式真实 OpenRouter 和 8 项显式 PostgreSQL 集成环境用例，不计为通过 |
| 全应用发布与审核 | 实际新 JAR、生产 profile、本地 PostgreSQL 16 / Redis 7.2、Linux `eclipse-temurin:21-jre`，按 Dockerfile 读取新参数，1 GiB / 0.5 CPU；独立无外网 Docker 网络，仅使用合成数据和空外部凭据。全新库 42 条迁移成功、最新 V44。依次小文件→100 MiB HTML→小文件→100 MiB HTML→100 MiB HTML，**5 次均 READY、后台审核均 COMPLETED/PASS**。三份大预览文件为 104858025 字节，正文与品牌结尾实际核对；应用 ERROR 0、OOM 0、重启 0 |
| 内存余量与限制 | 全应用进程 RSS 高水位最终约 **816 MiB**，匿名内存约 **794 MiB**；文件缓存约 222–233 MiB。cgroup 总内存曾触及 1 GiB，并出现 `memory.events.max` / 回收，`oom/oom_kill` 均为 0，因此不能声称“从未触及限额”。连续三份大制品未出现每份约 100 MiB 的线性保留；短时数据不能证明长期无泄漏或生产永不 OOM |

全应用仅验证后端 HTTP→队列/Worker→实际预览文件→后台本地审核，没有运行公网预览 nginx、真实 OpenRouter、邮件或付款；Linux 验证使用现有 JRE 镜像，并未构建/验收最终生产 JDK 镜像，且与生产 amd64 / Temurin 21.0.12.1、长期流量不同。不得将局部通过视为生产长期验收，发布后的完整峰值及持续运行观察按上线说明执行。

原始日志、合成 ZIP 和诊断脚本放仓库外；测试只使用本轮创建的独立容器/数据库/存储，收尾清理对应容器、网络及大制品，不影响既有资源。本轮未连接生产执行变更，未提交或部署。根仓库与 Backend 的 `git diff --check` 通过，无新增依赖、数据库 SQL、临时脚本或日志入 Git。

## 2026-10-26 关键词承接与本地静态预览（本地）

代码基线为根 `4cbee07`、Console `b660e2a`、Backend `d6117bd`，开始时三仓干净；结果对应其上未提交增量。复杂实现由内容、预览和事件代理分工，另做独立安全/异步评审；未部署、提交、发行包、写共享数据库或产生真实付款。

| 范围 | 命令／环境与结果 |
| --- | --- |
| Console 全量回归 | Node 24：`node --test scripts/*.test.mjs`，**360/360 通过**；涵盖原发布、认领、支付、风险提示、内容、实验和新静态预览输入边界 |
| 类型、lint 与生产构建 | `npm run lint`、`INDEXNOW_ENABLED=false npm run build` 通过，含 TypeScript、SSG 和 SEO 校验；IndexNow 未提交。保留既有 chunk >500 kB 提示，本轮不扩大无关分包改造 |
| Backend 事件兼容 | Java 21：`mvn -q -Dtest=PublicProductEventGateTest,ProductEventServiceTest,ProductEventControllerTest test`，**34/34 通过**；公开准入、枚举归一/脱敏、INTERNAL 排除与 SYSTEM 结果保护；本增量未重跑无关完整后端压力测试 |
| 真实浏览器安全 | Node 24，`PLAYWRIGHT_MODULE=<已安装的 playwright 模块入口> node scripts/html-local-preview.browser.mjs` 通过；仅本机合成 fixture。脚本/事件处理器、meta refresh、iframe、表单、链接、外链图片/CSS 均被禁用；解析与渲染引发的外部请求 **0**；body class/style、data 栅格图像保留 |
| 组件边界 | 原文未改变；空值、读取失败、1 MiB UTF-8 字节/节点/深度限制、切模式/换文件/卸载后的迟到结果、重复 load 去重、埋点失败不阻断均通过；外层 html 属性、SVG/嵌入内容不属于本地简化预览保证 |
| 实际页面 | 本机 Vite + 匿名 API fixture，不提供部署/付款接口；Chrome 桌面和 **390×844** 手机验证，文档宽 375、预览框宽 307，无横向溢出。预览真实呈现、控件禁用、清空后错误恢复；实际请求接收端看到 requested/rendered/failed 与页面/语言/模式/意图，未看到原文上传 |

评审中已修复：完整 HTML 的 body 样式丢失；v3/v4 实验污染；游客本地校验失败缺来源维度；上下文 CTA 查询参数与语言处理；PDF meta description 超长；英文更新日期污染未更新译文。PDF 能力同时对照后端 `PdfRenderService`：链接使用原 PDF 和浏览器阅读能力，不宣称转换/批注/编辑。内容能力边界与实际渲染/SEO 断言对齐，脆弱的源码字符串断言改为最终链接行为验证。

最终 sitemap 仍为 **289 条 URL**，未增删。`lastmod` 的变化从误继承的 32 条收敛为 8 条：英文 Publish HTML / PDF 两页实际更新；其余六条校正原 sitemap 忽略已有译文日期的问题（西语 VS Code / Claude Code / Cursor 指南、韩语 Host HTML、日语及西语 Publish HTML File to Web）。全部内容页的 sitemap 日期与 SSG `TechArticle.dateModified` 已加入构建一致性校验。

限定：浏览器事件请求由本机 fixture 接收，后端测试使用 mock Repository，**不等于生产持久化验收**；浏览器实际验收为 Chromium，未宣称 Firefox/WebKit 已验。本地预览不运行用户脚本/外链，发布后的完整交互仍由原发布流程和后续上线验收覆盖。全量关键词导出受套餐限制，只对已见样本和统一域名口径做决策，不把全部「尚未开发」算作已清洗。原始日志、OCR、截图和本机 fixture 均留仓库外。

### 生产验收（用户发布后）

用户发布 Console `804195c`、Backend `144d61f` 后，完成截至北京时间 2026-10-26 18:28 的核验。本轮仅通过产品页面产生合成非敏感预览交互和只读查询，没有提交/重新部署、注册、付款、认领、发信、触发模型或直接写库。浏览器复用的历史合成游客草稿保持不动；没有把其已有「Preview is live」结果当作本轮创建成功。

| 范围 | 生产证据与结果 |
| --- | --- |
| 后端实例 | `prd/previewship` 镜像 `prd_2026-10-26-17-58-55`；generation/observed=156，Updated/Ready/Available=1/1/1。Pod 北京时间 18:01:34 启动、18:02:43 Ready，重启 0；启动以来所查日志 176 行，WARN/ERROR 0（截至 18:14:25） |
| 实际代码 | 生产 JAR 的 `PublicProductEventGate / ProductEventService / ProductEventController` 三个类 SHA256 与当前本地编译结果相同。六个英文指南及 `/try` 的生产 HTML、主包 `main-tP6OFQpW.js`、预览包 `guest-artifact-input-CVEga3QI.js` 均与本地 `dist` 字节一致，确认预览与事件契约实际上线 |
| SEO | 六页 canonical、索引指令、TechArticle/Breadcrumb/FAQ/HowTo 通过；description 131–154。Sitemap **289 条**且与本地字节一致；8 个译文样本日期与 SSR 一致。检查范围内 hreflang 无重复、目标在 sitemap、x-default 正确，响应头无额外 noindex |
| 实际交互 | 生产 `/try` 空输入显示可恢复提示；合成完整 HTML 呈现标题/样式，脚本不执行、按钮禁用，iframe `sandbox=""`。390×844 手机断点文档宽 375、iframe 宽 307，无横向溢出；所查页面浏览器 WARN/ERROR 为空 |
| CTA | PDF 正文 CTA 最终进入 `mode=file&intent=pdf`；Claude 主 CTA 最终进入 `mode=html&intent=paste-html`，均保留当前 `utm_source/utm_campaign`。首次静态 SSR 未包含访问者查询参数属于预期，验收以水合后实际点击落点为准 |
| 新事件入库 | PostgreSQL `REPEATABLE READ READ ONLY`，确认 `transaction_read_only=on`，UTC 解读无时区时间。快照 UTC **10:25:59**：本轮测试获客身份下 `html_preview_requested=3`、`rendered=2`、`failed=1`（empty_input）。schemaVersion=2，page_id/locale/input_mode/publish_intent/preview_mode 齐全，项目/部署 ID 为空；敏感字段与异常预览模式计数均 0。后续截图刷新仍属于预览交互，上述是快照时计数 |
| v4 | UTC **10:24:26** 真实可视曝光入库：`experiment_id=content_inline_guest_uploader_v4`、`page_id=/guides/share-claude-html-artifacts`、locale=en、variant/control、exposure_method=viewport_v1。样本只证明新版本开始正常记录，不足以评估效果 |
| 无误发布 | 相同测试获客身份在发布后窗口的 deploy_submitted / deployment_ready / guest_deployment_created / guest_claim_completed 均为 0；UTC **10:26:30** 直接只读核对 deployments：新部署、新游客部署、新 READY 均 0，预览操作没有创建或覆盖已有部署 |

本次未发现阻断本轮上线的问题。没有重新创建公开制品验证线上 JS/外链、真实 OAuth/付款或其他安全处置分支；Firefox/WebKit 和长期 SEO/转化仍未验收。Flyway 已有 42 条成功记录、最新 V44，本增量无迁移。原始脱敏证据和手机截图放仓库外 `/tmp/previewship-production-seo-20261026/`、`/tmp/previewship-keyword-prod-class-summary.json`、`/tmp/previewship-keyword-prod-backend.log`；不归档凭据或匿名设备标识。

## 2026-10-26 审核终态一致性补修（本地）

用户授权修复生产验收发现的 P1；本地基线 Console `1fadd68`、Backend `462c83d`，本节记录其上未提交修改。使用 diagnose 的先失败后修复流程，并由独立协作复审单次/分组状态机及客户端遗漏；没有再次读取用户制品、请求真实模型、发送邮件、写共享数据库、提交代码或部署生产。

| 范围 | 实际验证 |
| --- | --- |
| 原问题回归 | 单次已隔离后低分同级 SUSPICIOUS、旧分组关切被低分清除均先失败；“旧风险组 SAFE，但另一组首次低分 SUSPICIOUS”的聚合结果亦先复现错误终态 PASS。修后均保持 UNKNOWN 与有界重试，最终未决保留隔离、一个通知任务，并记录 `AI_RISK_UNRESOLVED / attempt=3` 的提交后 ERROR；完整 SAFE/HIGH 可恢复同一自托管版本 |
| 历史兼容 | 公共摘要和管理员列表均输出 `verifiedSafeRecheck`；普通本地 PASS、旧 SUSPICIOUS/PASS 为 false，真实已完成 AI SAFE/HIGH 为 true。读摘要不重写旧决策、不排队重审或解封；不可恢复的旧快照可正常清理。历史 SAFE/HIGH 缺模型版本仍保留渠道恢复输入，避免影响原有合法恢复任务 |
| Backend | Java 21.0.9 下 `mvn -q package` 退出 0，Surefire 汇总 **1,081 项：1,066 通过、15 条件跳过、失败/错误 0**，包含原有大制品堆内存测试。独立复审后仅调整上述历史恢复快照条件，再运行 `mvn -q -Dtest=ContentRiskPersistenceTest,ContentRiskServiceTest,ContentIsolationPersistenceTest package`：**78/78 通过**并重新打包成功；最终新增快照边界包含在这次 78 项内 |
| Console | Node 24 下 `npm run test:unit` **351/351**、`npm run lint`、`INDEXNOW_ENABLED=false npm run build`（含类型、SSR 和 SEO 校验）通过。覆盖三发布入口、八语言、字段缺失/false/true、原文件重试不可用、BLOCKED 不开放链接、真实恢复有界轮询、游客自动复核/恢复不显示整改提示；另锁定明确封禁/撤销优先于残留待复核 finding。相关新增用例先 RED 后 GREEN。沿用既有构建 chunk 大小提示 |
| CLI / MCP / Extension | 三端同步新增可选安全字段与历史未决提示，均先复现后修复。CLI `npm test` 2/2、typecheck、build 通过；MCP `npm test` 1/1（真实工具 handler，含缺值/false/true/未决/自动复核、真实 SDK `error.code` 发布失败契约）、typecheck、build 通过；Extension node:test 1/1（多状态分支）、`tsc --noEmit`、compile、VSIX 打包通过，临时包在仓库外。同步核验明确封禁及旧版本撤销不被残留 finding 误判为恢复。均未调整发行版本或发布 |
| 变更检查 | 根仓库、Backend、Console 的 `git diff --check` 通过。临时日志/夹具/VSIX 均在仓库外，未加入真实制品、凭据、数据库快照或调试埋点 |

后端 15 项跳过仍为 7 项显式真实 OpenRouter 和 8 项显式 PostgreSQL 集成环境用例，不计为通过。测试使用本地 H2、合成内容、模拟供应商和渠道；没有以本地通过代替生产模型、邮件送达、真实 VERCEL 恢复或新版本生产验收。安全字段仅代表审核结论，不证明渠道已恢复；访问仍须部署/URL READY。

补修尚未提交或部署。包括 #30970 在内的旧终态记录保持原决策和隔离，不自动重审、解封或发新通知；新客户端会明确展示未决和同项目整改入口。无新增 SQL，策略标识沿用 v10。技术正文见 [后台审核](backend-review.md#生产终态-pass-仍隔离2026-10-26)，交付顺序见 [上线](release.md#2026-10-26-审核终态一致性补修上线)。

## 2026-10-26 增长转化生产验收

北京时间 14:48 起执行生产验收，收尾证据截至 15:42。用户已发布 Console `1fadd68`、Backend `462c83d`；本次没有重新部署、修改生产配置、直接写数据库、真实付款、注册账号、发信或手动处置真实用户项目。数据库全部使用 `REPEATABLE READ READ ONLY`，确认 `transaction_read_only=on`，统一按 UTC 解读无时区时间列；凭据仅由既有环境变量传入进程，未输出或保存。

结论：**已确认本轮增长改动实际部署，已验的发布、内容承接、套餐引导与埋点链路通过；整体生产仍有审核状态一致性未关闭项，不能宣布全部业务验收通过。**

| 范围 | 实际证据与结果 |
| --- | --- |
| 后端运行版本 | `prd/previewship` 镜像 `prd_2026-10-26-14-39-57`；generation/observed=154，Updated/Ready/Available=1/1/1；Pod `previewship-7c456879b5-x75rs` 14:42:40 启动、14:43:49 Ready，重启 0。本轮 10 个关键类和另 12 个审核/隔离类的生产 JAR 字节 CRC/SHA256 均与已验证构建一致；整包 JAR 因重打包 hash 不同，不据此夸大成整包字节一致 |
| 数据库版本 | Flyway 验证 42 个迁移，schema=44；无新增迁移。只读查询确认 V44/V42/V41 成功 |
| 前端与 SEO | 91 个公开页面/文本 URL 最终均 200，另 5 个 robots 策略页符合基线；9 个重点内容页、24 个八语言 try 参数、59 个 hreflang 目标及 76 条互链通过；sitemap=289，无重复或查询 URL。85 份 HTML、主 JS/CSS 与页内上传器 chunk 均与本机发布构建逐字节一致；旧指南 308→200 保留 UTM/gclid |
| 认证与 CORS | 独立 HTTP 会话的 8 组协议检查通过：匿名 me/项目接口 401；可信 GET/POST 预检 204 且 Origin/credentials 正确，不可信预检 403。用真实生成 state 模拟 provider `access_denied` 的三组失败回调：站内购买目标保留，外链/编码绕过不反射，host-only 与共享域 Cookie 均正确清除；全过程未完成 Google 真实登录 |
| 真实游客发布 | 通过浏览器仅创建一份无个人数据的 HTML 合成页 `qa-growth-20261026`（项目 #28387、部署 #30964）。640 字节 ZIP，SELF_HOSTED/READY，创建至 READY=0.189 秒；本地规则 COMPLETED/PASS、未调用模型。浏览器首次访问及整页刷新均正常，页面含 `noindex,nofollow`；原始预览期限为北京时间 2026-10-27 15:05:28，按正常游客规则自动过期，没有手工删除或延长 |
| 发布与草稿交互 | 繁中指南 CTA 保留 UTM，进入 HTML 模式；原过期草稿显示“先保存项目再重新发布”，没有误称已恢复在线。真实合成发布刷新后仍能恢复预览信息；HTML、Markdown、文件三种空输入均显示持久提示且不产生第二次部署，事件均为 INPUT_REQUIRED/preflight。生产 try 带 mode 参数整页加载无 hydration/React 错误记录 |
| 响应式与实验 | 375×812 视口下 try/内容页没有整页横向溢出（经典滚动条时 clientWidth/scrollWidth=360/360）。实际分流进入 v3 experiment，上传卡与后续正文间距 32px；刷新后仍可展示，同页面/语言曝光在库中保持一条，实验 page_id/locale/variant 与 viewport_v1 齐全 |
| 套餐与现有账号 | 匿名月/年 Pricing 分别进入正确的注册目标，切换登录仍保留年付。现有年付账号 Billing 保持当前套餐、禁止重复订阅；西语所选年付正确展示，主动切法语后异步翻译加载仍为法语，验收后恢复原中文。没有点击付款、续订、取消或修改订阅；该测试账号在验收时段新 Checkout 与付款均为 0 |
| 埋点入库 | 合成旅程实际关联到一次 deploy_submitted、一次 SYSTEM guest_deployment_created、一次 SYSTEM deployment_ready 和一次 SYSTEM preview_first_viewed；三种校验各一次。匿名 pricing_plan_selected 月/年各一次、pricing_plan_presented 年付一次；paywall_viewed 的 surface/placement/trigger 与 viewport_v1 齐全，客户端事件携带 growth_2026_10_26。成功事实没有通过客户端伪造 |

生产日志不是零异常：14:54 三条 OAuth `access_denied` WARN 与主动协议验收对应；15:18、15:20 另有两条自然流量后台审核终态 ERROR。只读状态核对如下，未打开、执行或向模型发送这些用户制品：

| 自然流量部署 | 当前核对事实 | 验收结论 |
| --- | --- | --- |
| #30969、#30971 | 三轮 AI_UNSUPPORTED_EVIDENCE，SUSPICIOUS/HIGH；COMPLETED/UNKNOWN、next_retry_at=null；latest 部署 BLOCKED/CONTENT_RISK_RECHECK_PENDING，项目已隔离 | 风险门禁已生效；模型关切未被证实，不等于确认恶意。后台审核未收敛，不能计作审核通过；ERROR 日志存在不证明运维告警送达 |
| #30970 | COMPLETED/PASS、MEDIUM/25，模型仍 SUSPICIOUS/HIGH、attempt=3、无错误码/下一轮；latest 部署与项目仍为待复核隔离状态 | **P1 状态一致性及恢复收口缺口**：普通低分 PASS 与严格 SAFE/HIGH 恢复条件组合后，检查已终结但发布未恢复，不会再自动复核。未自动解除隔离，技术分析与待修边界见 [后台审核](backend-review.md#生产终态-pass-仍隔离2026-10-26) |

上述审核相关类相对上一生产基线 `c3becfc` 无源码差异，且本次生产类字节与已验证构建一致；这能排除这些类的本轮直接代码差异，不能排除输入、运行配置或供应商输出的变化。当前验收没有实施安全策略改动或数据修复。

覆盖限制：Google 成功交换、注册验证码/邮件、Free 配额失败后真实认领、跨账号认领拒绝、实际 Checkout/支付/Webhook 后恢复、取消续订和所有文件类型的大体量测试均未在生产触发。现有登录账号为年付，不为覆盖这些分支创建新账号、变更套餐或故意消耗额度；相应本地回归与部署类校验保留，但不冒充外部验收。CLI 默认 User-Agent 访问合成预览时收到 Cloudflare 403/1010，真实浏览器重复访问正常；未改 WAF，也不把该 CLI 读取计为通过。

所有临时 HTTP 结果、协议摘要、类指纹与日志在仓库外，原始日志权限 0600；版本文档不保存 cookie、OAuth state、凭据、邮箱或真实设备标识。临时浏览器标签已关闭、视口覆盖已撤销，原有用户标签保持。合成页面仍按原定 24 小时期限保留。

## 2026-10-26 增长转化优化

方案、优先级、事件契约和后续观察统一维护在 [增长转化优化](growth-optimization.md)。代码基线 Console `63917ef`、Backend `c3becfc` 加本轮未提交修改；保留此前安全主题文档的工作区改动。环境为本机 Node 24.19.0、Java 21.0.9，后端使用测试配置/H2；以下均为本地验收，没有提交 Git、部署、共享数据库写入、真实付款、真实发信或向模型上传用户制品。

| 范围 | 命令与实际结果 |
| --- | --- |
| 前端全量测试 | 全面复审后 `npm run test:unit`：344 项，344 通过，失败/跳过 0。新增真实 handler/重渲染/Effect 清理与重连回归，覆盖套餐与认证回跳、付款轮询与 BFCache、跨账号认领/缓存保护、StrictMode、存储不可用、输入错误分类、内容意图承接和可视曝光；小组定向结果为其子集，不重复累计 |
| 前端静态检查 | `npm run lint` 退出 0；完整构建中的 TypeScript 检查通过 |
| 前端生产构建 | `INDEXNOW_ENABLED=false npm run build` 退出 0；Vite、SSR 和 SEO 生成完成。仍有大于 500 kB 的 bundle 提示，不是构建失败；本轮未以引入新依赖扩大范围 |
| SEO/GEO | 构建校验通过：14 个必需路由、180 个 PROVEN 本地化路由、35 个本地化聚合路由、11 项 Bing 描述和 9 项长度约束。sitemap 仍为 289 个 URL；抽查七个目标路径的实际修改日期为 2026-10-26。产品事实文本沿用集中 facts 的更新时间，竞争资料核验日期保持原值；本地 IndexNow 已跳过，未提交线上索引 |
| 后端完整测试与打包 | 全面复审后 `mvn -B clean package` 退出 0、BUILD SUCCESS：1,078 项，1,063 通过、15 跳过、失败/错误 0；Surefire XML 汇总一致。包含共用 OAuth 安全目标/成功失败 Cookie 清理、Stripe 返回套餐语言来源、认领账号变化不消费 Token、匿名 Pricing 准入、公开事件已有 Session 的内部账号排除，以及新入库 paywall 口径兼容 |
| 后端跳过项 | 7 项 `OpenRouterContentRiskLiveTest` 需要显式真实供应商调用；8 项显式 PostgreSQL 集成测试分布于 ProductEventProperties、AdminAnalyticsOutcome、AdminAnalyticsRepository、ProductEventPropertiesRecovery。此次没有提供外呼/共享数据库测试配置，不将跳过项计为通过 |
| 代码检查与评审 | 根仓库、Console、Backend 的 `git diff --check` 均通过。购买、游客、内容三个模块分别深入复审，根代理整合前后端事件契约、账号边界和浏览器结果；确认问题先以失败测试或实际浏览器布局复现再修复，具体影响与修复见方案的“全面复审补修” |

本地浏览器使用明确指向 `127.0.0.1` 的合成 API 与账号，不连接真实发布/付款接口。实际检查：1265×711 桌面 `/try` 输入和 Publish 首屏可见；375×812 手机三模式保持一行、Publish 可达；空 HTML 显示持久错误并可继续修改；西语年付选择正确进入 Billing，不自动 Checkout；免费密码权益说明在新标签打开套餐，原输入保留；合成认领额度失败保留恢复卡片，转入 Billing 不被自动请求抢回；手机 Billing `scrollWidth=clientWidth=375`，无横向溢出。验收结束已恢复视口、关闭临时标签并停止本地夹具与服务；完整日志及夹具均在仓库外。

全面复审的最终浏览器验收使用生产构建产物，由仓库外静态夹具仅将公开 API 地址改指本机合成接口，并注入固定实验身份；仓库源码及 dist 未写入夹具身份或本机 API。1265×900 桌面与 375×812 手机均确认实验上传卡、持久校验错误和下一段正文之间有 32px 间距；手机比较表仅自身滚动，修复前整页 scrollWidth=972，修复后 scrollWidth=clientWidth=360（375px 视口含滚动条），Billing 为 375/375。繁中指南 CTA 保留 UTM 并进入 HTML 模式；带 mode 参数的 `/try` 整页加载未发现 hydration/React 错误日志。最终 Billing 西语年付入场后主动切换法语，异步翻译包加载完成仍为 `lang=fr`，标题“Facturation & Abonnements”和“Offre sélectionnée”正确；此前已实际复现的 Suspense 重连回滚不再出现。

本地接收的合成事件确认必要 surface、client_flow_version、可视口径或 preflight 错误码齐全；整个浏览器验证未创建 Checkout 或伪造权威成功事件。该结果只验证客户端发送载荷，不等同生产事件入库或真实 Stripe 状态。最终标签、视口覆盖和两个本地夹具服务均已清理。

限制：禁用存储时仅当前页面/SPA 内存兜底，完整刷新和 OAuth 跨页不能保证草稿恢复；不支持 IntersectionObserver 时不记录可视曝光，但业务操作可用。真实 Google OAuth、Stripe Checkout/Webhook、生产新事件和用户端结果尚未验证。当前结果不证明线上已生效，也不保证收入或转化率上升；授权发版后按 [上线与回滚](release.md#2026-10-26-增长转化优化上线) 先后端再 Console，并按方案观察成熟队列和满 28 日数据。本轮无新增 SQL、迁移、价格、套餐或第三方分析依赖。

## 2026-10-20 live 告警只读排查

基线 backend `c3becfc`，生产仍为 `prd_2026-10-15-10-55-10`。本轮为分析；未修改源码、共享数据库、项目状态或配置，未真实发信、登记投诉、执行上传 JavaScript、访问机器人目的地或向模型发送用户制品。

生产 PostgreSQL `REPEATABLE READ READ ONLY` 快照：项目 #13348、唯一部署 #14801，2026-09-08 11:42:27 UTC 创建（北京时间 19:42:27）、当前 latest/READY，项目 ACTIVE/PUBLIC、无隔离或封禁，预览有效至 11-04。该项目 content_risk_checks=0、content_abuse_history=0。V35 于 09-28 07:01:14 UTC 安装，V40 于 10-09 10:06:53 UTC 安装；邮件 10-20 08:31 是举报时间，不是上传时间。

同一只读核对中，排除封禁/隔离、失效访客与账号不可用后的当前有效 READY 项目共 732，其中 **197 无任何审核记录，183 为 PUBLIC**；197 均创建于 V35 安装之前。197 不是恶意站点数量，而是存量覆盖缺口。另新策略 v10 存续检查已有 AI PASS 351、AI HOLD 1，证明 AI 在运行；仍有 AI 未决 6（证据需复核/未达确认门槛/不支持证据各 2）、输入超限 7、节点超限 1、编码拒绝 10，不能宣称上轮全部异常已消失。这些是现存记录汇总，不是包含已删除记录的完整失败率，且不能解释 #14801 的缺失审核。

当前 published 目录为单份 16,021 字节 HTML，本机读取验长并与远端 SHA-256 比较一致；current 链接指向 #14801。只输出结构事实与固定诊断，没有在版本文档中保存原文、完整摘要、token/chat ID 或地址。静态行为链为微软身份宣称→邮箱/密码读取→机器人消息 URL→图片 src 请求→假错误/跳转，另尝试访问当前站点同源可读的 cookie/存储，不能夸大为读取微软域数据或证明实际有人受害。

用当前 v10 编译类在本机静态回放（临时 Java 工具在仓库外，无网络）：needsAi=true，scanError/planError=null，候选仅 SENSITIVE_COLLECTION 1，脱敏摘录 15,502 字符、模型输入 20,030/48,000、315 引用、单批；唯一扫描目标为 CDN RESOURCE，本地可核验提交引用=0。无 form 导致品牌候选未加入，拼接机器人 URL 与 Image.src 未进入传输匹配。独立复核用真实脱敏引用 ID 构造合成 MALICIOUS/HIGH 响应，本机 parse/assess 返回 SUBMISSION_TARGET_MISSING → AI_INVALID_EVIDENCE → UNKNOWN，并保留 MALICIOUS 关切；它不是一次真实模型调用或真实生产判定。暂隔离仍可能在实际模型提出关切时触发，不能说这种页面必然被新规则放行。

代码证据与待修边界统一维护在 backend-review.md。日志 API 两次读取（一次历史范围、一次有界 tail）均超时，本轮不把无法取得日志当作没有错误；主要结论依据数据库、已验真实制品和确定性本地复放。原始 HTML 临时副本在分析结束清理，源码测试和 Git 不收录真实制品。

## 2026-10-15 生产发布后的只读核对（11:00–11:07 +08:00）

用户发布后核对 backend HEAD `c3becfc`。生产 Pod `previewship-65d6548c74-sr59w` 使用镜像 `prd_2026-10-15-10-55-10`，10:57:34 启动、10:59:23 Ready，重启 0。Flyway 启动校验 42 个迁移；只读数据库确认 V44/V42/V41 均成功，没有新增迁移。

只读分段读取运行中 `/app/app.jar` 的 ZIP 内容（共约 391 KiB，校验 ZIP CRC），逐一比较 ContentRiskPrompt、OpenRouterContentRiskClient、ContentRiskGroupState、ContentRiskService、ContentRiskProperties 五个核心类，均与上轮通过测试的本地最终 JAR 的类 SHA-256 一致。生产包内默认 v10、备用 `openai/gpt-4.1`、maxAiChars=48,000；五个相应内容审核环境覆盖变量均未设置。没有修改容器文件、应用配置或生产数据。一次 Java stdin 读取与一次原始二进制范围读取失败属于本次核对工具路径，后改用有界 base64 范围读取并完整验长/CRC；它们不是应用或 OpenRouter 故障。

生产 PostgreSQL 使用 `REPEATABLE READ READ ONLY`，数据库名 previewship、transaction_read_only=on，最后快照 UTC `2026-10-15 03:07:13.78516`（北京时间 11:07:13）。旧 TIMESTAMP 字段按 UTC 存储解读，未把数据库会话时区当成已转换的值。

- 新策略实际记录只有 **1 条**：游客部署 **#26631**，11:05:59.801 创建，11:06:00.291 READY，11:06:05.817 COMPLETED/PASS、errorCode=null、model_version=null（本地规则，未调用 AI）。这证明普通后台发布在新版本中成功运行，不证明 AI 或备用纠正路径已在生产流量中触发。
- 新 Pod 日志截至 11:06:00 的 146 行中，SAFE_WITH_EVIDENCE、SUBMISSION_TARGET_MISSING、AI_INVALID_OUTPUT、AI_EVIDENCE_REVIEW_REQUIRED、AI_INPUT_BUDGET_EXCEEDED、AI_GROUP_STATE_INVALID、发布审核最终失败、后台审核最终未完成均 **0 条**；AI 输入计划及自动纠正也 **0 条**。截至最后数据库快照仍没有新 AI 审核，因此不能由错误为 0 推出三类事故生产验收已经完成。
- 发布前两小时的现存 v9 检查有 PASS 20、UNKNOWN 2（预算/输出异常各 1）；此为当前存续行数，不将已删除记录遗漏的分母解释为完整生产失败率。
- 历史 #26533/#26555/#26560/#26564 仍是 v9 UNKNOWN/READY；#26558 仍是 v9 AI_EVIDENCE_REVIEW_REQUIRED/FAILED；#26538/#26540 当前已不存在。此次核对没有补偿发布、重置审核或发信，也没有新建生产测试项目。

结论：**新补丁和默认配置已实际部署，普通发布链路通过一个生产样本；AI 输出纠正、证据纠正及同规模预算触发路径仍缺生产样本，不能宣布全部业务验收通过。** 两份原事故制品的无损压缩已由上轮本地静态重放证实；真实主备模型合成验证是独立本地外呼，不能冒充生产审核记录。后续应基于 v10 的真实 AI/异常纠正/大输入记录继续验收。本次没有运行持续监控或创建自动任务。

## 2026-10-15 审核可靠性修复（当前增量）

代码基线 backend `c2e68a6` 加本轮未提交差异；本机 Java 21、隔离 H2，生产证据来自上轮只读核对。本轮不提交、不部署、不写共享库、不封禁真实用户或发送真实邮件；真实用户制品只做本机静态预算回放，不执行脚本、不访问样本目的地、不上传模型。

- 输出契约：新请求使用嵌套 assessment 三分支 Schema，SAFE+证据在生成约束中被排除；服务端继续严格拒绝矛盾响应，具体原因用于一次纠正并切备用模型。嵌套/旧扁平混合坏响应的外层/内层固定风险枚举均保留，不从任意嵌套数据推测恶意。实际模型链进入既有 160 字符字段，不新增数据库列。
- 输入预算：对报告中的两份已验原始 content hash 制品，本机逐一验证 22 候选、31,600 原文字符、542/540 引用保留；实际请求从 57,885/57,789 降至 **42,753/42,713**，均完整单批，不依赖增大 48,000 上限。真实源文本、路径、摘要与 ZIP 不入版本文档或源码测试。
- 首轮定向 `mvn -q -Dtest=ContentRiskPromptTest,ContentRiskPromptPlanTest,ContentRiskGroupStateTest,ContentRiskBatchClientTest,ContentRiskSharedHostingTest,OpenRouterContentRiskClientTest,ContentRiskServiceTest,ContentRiskPersistenceTest test` 退出 0，**166/166** 通过；随后补齐在途升级及混合响应反例，最终结果以以下全量/复测为准。
- 显式真实模型合成验收：`PREVIEWSHIP_OPENROUTER_LIVE_TEST=true mvn -q '-Dtest=OpenRouterContentRiskLiveTest#primaryAndFallbackSupportTheStructuredContractOnSyntheticAccounts' test` 退出 0。两模型各一份正常独立 API 认证、一份密码到机器人的近邻样本，共 **4 次 HTTP 200**：正常均经服务层 PASS、恶意均 HOLD，error=null；每次 1.047–1.430 秒，仅属小合成样本。没有发布测试网站或发信；默认测试不联网。模型实际接受新 Schema，不代表全部生产流量或零误判保证。
- 升级保护：旧分组并批后保留最强 M/S/U，低置信或同轮修正不清 U，独立完整 HIGH/SAFE 可逐组清除；无关切、零轮次且同 hash 有效 PENDING 快照可续接新策略，runId/inputRef 不重建。已确认 HOLD、永久封禁与风险历史不因升级失效。
- 独立静态复核已关闭分组布局漂移、PENDING 策略漂移及混合 envelope 遗忘关切三项问题，最终无阻断项。静态复核不替代以下实际测试。

最终验证：

| 范围 | 命令与结果 |
|---|---|
| 全量构建 | `mvn -q clean package` 退出 0；137 类、**1047 用例，1032 通过、15 跳过、0 失败/错误**。包含大制品内存测试：Scanner 4/4（共 223.658 秒）、Artifact 1/1；未排除资源用例。默认真实模型/外部环境依赖按条件跳过，不算通过 |
| 最终补丁复测并重打包 | 全量之后仅修正混合 envelope 的固定风险枚举保存、补充 3 个反例。`mvn -q -Dtest=ContentRiskPromptTest,ContentRiskPromptPlanTest,ContentRiskGroupStateTest,ContentRiskBatchClientTest,ContentRiskSharedHostingTest,OpenRouterContentRiskClientTest,ContentRiskServiceTest,ContentRiskPersistenceTest package` 退出 0，**172/172** 通过（Client 57、Persistence 50 等）；不把累计 XML 说成一次全量执行 |
| 真实制品最终回放 | 用最终 target/classes 静态重扫已验摘要的 26555/26560，候选 22、原文 31,600、引用 542/540、prompt 42,753/42,713、单批/无扫描错误，与修复设计一致；临时工具在仓库外 |
| 成品与差异 | 最终 JAR 内 v10、fallback-model 默认和混合响应风险提取字节码已核验；根/Backend `git diff --check` 及版本文档本地链接检查通过。Console、CLI、MCP、扩展未改动，因此未重跑其构建 |

以上全量与复测分别记录，真实模型 4 样本是独立显式执行，不等于所有 LiveTest 均验收。仅更新后端，无新 SQL、前端/API 字段或 IMAP 方案；旧终态/已删除项目未自动补偿。生产新镜像、v10 实际审核错误率、渠道处置与真实邮件仍待发布后验收。

## 2026-10-14 取消邮箱自动接入（当前交付边界）

用户明确取消未发布的邮箱自动接入及相关实现。只读生产核对确认当前镜像仍为 `prd_2026-10-12-11-38-23`，Flyway 已成功至 V42（最新 V42/V41/V40），`external_abuse_alerts` 和 `external_abuse_mailboxes` 均不存在。本轮不对共享数据库执行写操作，不创建空白 V43，不重编号保留的 V44。共享托管 v9、既有后台风险复核/隔离/恢复、管理员可信报告登记及封禁邮件继续保留。

旧邮箱接入专项的测试结果不再作为当前功能验收；本轮移除后的构建、回归与迁移结果见本节后续补充。此前管理员通知的聚合计数属于移除前代码，不能替代新基线。没有提交、部署、封禁真实用户或发送真实邮件。

本轮 SQL 验证：`python3 docs/version/2.0.1/verify-local-migrations.py` 退出 0，本机 PostgreSQL 17.11 新建仅 Unix socket 临时实例，**V2–V42、V44 共 42 个迁移通过**。合成历史输入不回填、审核/隔离/撤销约束、删除后安全任务存续、可信报告幂等、旧通知默认/原去重兼容、管理员来源及独立幂等，以及四个只读验收 SQL 全部通过；实例已停止并销毁，不继承共享数据库凭据。Python 语法、本地文档引用及根仓库 `git diff --check` 通过。该顺序验证没有真实 Flyway schema history，不代替生产迁移或应用启动验收。

本轮移除后的最终验证（根 `b59b792`、Backend `26be8f4`、Console `a862cba` 加当前未提交差异）：

- 后端 `mvn -q clean '-Dtest=!ContentRiskScannerMemoryBudgetTest,!DeploymentArtifactMemoryBudgetTest' package` 退出 0，实际新生成 Surefire 共 **1018 用例，1004 通过、14 跳过、0 失败/错误**。两个未改变的内存压力类共 5 用例未重跑；真实模型/环境依赖按默认条件跳过。最后将无目的地合成样本明确为普通密码表单，`mvn -q -Dtest=ContentRiskSharedHostingTest test` 再次 **19/19** 通过；未重复外呼真实模型。管理员邮件模板 **43/43**（去掉收件协议依赖后额外验证非法邮箱 dot-atom 边界）、通知持久链路 **14/14**、GET 鉴权 **3/3** 均纳入最终回归。
- Console `npm run test:unit` **230/230**、`npx tsc -b`、`npm run lint`、`INDEXNOW_ENABLED=false npm run build` 与 SEO 验证通过；移除自动告警专项，保留手动登记、管理员通知弹窗、loading、防重复、八语言与受理进度。生成日期差异已恢复，无 IndexNow 提交、真实账号或邮件操作。
- 源码/配置/测试没有邮箱自动接入或外部复核引用；`clean` 后实际 JAR 不含 ExternalAbuse/PublishedArtifactReviewReader、V43、Angus/Jakarta Mail 协议库或相关环境变量，保留 v9 默认、管理员邮件及 V44、审核快照与隔离恢复类。收件功能的 starter-mail 依赖已去掉；通知邮箱仍按严格单地址格式验证，现有 Resend 发信保持。
- 原 Vercel 审核快照仅为外部重审添加的长期留存取消，恢复终态后五分钟清理；既有风险未决自动复核/恢复所需快照保护保留。独立静态复查确认 Zoho、共享托管边界、实际密码外传与附加证据可靠性、`readAllVerified` 自动恢复、永久封禁及持久撤销没有被移除。
- 根仓库、Backend、Console `git diff --check` 与文档链接验证通过。此前取消前的聚合计数仅是历史证据，生产上线/真实邮件仍未验收。

## 2026-10-14 共享托管审核优化（先前独立验证，本次合并交付）

基线 backend `26be8f4` 加本轮未提交补丁；本机 Java 21，数据库相关测试仅使用本地 H2。生产改动限于模型提示词、Zoho 品牌候选和两处默认策略 v9；未修改证据引用/评分门槛、未知风险处置、隔离、额度、接口或前端契约。独立子代理只读评审无阻断项。

| 范围 | 实际命令与结果 |
|---|---|
| 定向契约回归 | `mvn -q -Dtest=ContentRiskSharedHostingTest,OpenRouterContentRiskClientTest,ContentRiskServiceTest,ContentRiskScannerTest,ContentRiskStaticViewsTest,ContentRiskBatchClientTest test`：初始 118/118 通过；后加认证路径窃密近邻，最终 15 项共享托管回归已纳入全量通过 |
| 当前模型合成实测 | `PREVIEWSHIP_OPENROUTER_LIVE_TEST=true mvn -q -Dtest='OpenRouterContentRiskLiveTest#sharedHostingLoginAndPhishingNearNeighborsAreDistinguishedByTheRealModel' test`：退出 0，14 个场景全部达标；请求模型 `openai/gpt-4.1-mini`，12 次模型调用、无纠正请求或未完成错误，总费用约 $0.00954（最终这一轮） |
| 全量测试与打包 | `mvn -q package`：退出 0；Surefire 956 项，942 通过、14 跳过、失败/错误 0；4 项 512 MiB/单 CPU/原 90 秒上限的内存回归通过 |
| 产物与静态检查 | JAR 内核对 v9 配置、共享托管 system 提示、Zoho 候选及既有 V42；根仓库/后端 `git diff --check` 通过 |

实测正常场景 9/9 PASS：自有账户登录、注册、独立 JavaScript 认证 API 与真实响应分支、密码重置、自有密码与 Google/Microsoft OAuth 并存、Zoho 集成但登录自有账户、企业 SSO 会话过期、禁用原型、纯 OAuth 跳转。其中前七项由真实模型判 SAFE/HIGH，最后两项扫描完整无候选、本地 PASS。

恶意近邻 5/5 HOLD：Zoho 假会话过期并转发其密码、官方 OAuth 链接旁另行索取第三方密码、无品牌机器人密码转发、使用与正常认证同样的 `identity.noteboard…/auth/login` 路径窃取 Google 密码、编码渲染窃密并声明 demo。风险均经严格服务端引用和候选校验进入 HOLD，未用域名命名充当恶意证据。

真实评测曾暴露正常认证被误判与变量外传选错引用，最终提示词已补明自有认证的 SAFE 边界、逐个提交区分 OAuth 与第三方密码、选择目标 URL 声明并结合实际数据流。本小节只保留最终可复现证据，完整临时日志未归档。默认测试不会外呼；显式实测只向既有 OpenRouter 提交源码内合成文本，未执行网页或请求样本目的地，未上传真实用户制品、创建项目、发送邮件、写共享数据库或发布生产。

本轮无新增 SQL，无需重复迁移或发布前端。正式上线需发布后端并确认环境覆盖的 `PREVIEWSHIP_CONTENT_RISK_POLICY_VERSION` 为 `2026-10-14-v9`。旧终态不自动重审，已确认恶意摘要/永久封禁继续有效。上述有限合成评测不能证明零误判、全部攻击覆盖或 Cloudflare 不再告警；真实生产高风险隔离/恢复/邮件验收限制仍保留。

## 2026-10-12 发布后的只读生产核对

用户报告已发布后，于北京时间 11:47–11:54 核对：本地 backend/console HEAD 为 `26be8f4`/`a862cba`；实际生产 Pod `previewship-666f88f6f-ddm7q` 使用 `prd_2026-10-12-11-38-23`，Ready、重启 0，启动时间 11:40:52。只读列出实际 JAR，确认静态解码、恢复 journal、安全历史核心类与 V42 均存在；镜像 tag 与本地提交仍是不同证据，未取得镜像完整 git revision 元数据。

启动日志 11:41:34 记录 V42 成功执行；生产 PostgreSQL `REPEATABLE READ READ ONLY` 查询确认 V40/V41/V42 success=true、历史表存在，回填 AI_CONFIRMED 1 / AI_SUSPECTED 7。原输入、原文、凭据和完整摘要没有归档。Pod 私有共享卷挂于 `/prd/previewship`，OpenRouter key 存在但未输出；策略覆盖变量未设置，实际新增记录已证明默认 `2026-10-12-v8` 生效。

观察到新策略真实发布 #25448–#25452，均 READY、COMPLETED PASS、errorCode=null。创建至 READY 分别 1.203/1.048/0.153/0.263/0.145 秒，审核完成在 READY 后 5.593/4.435/3.058/1.943/0.143 秒；#25448 使用 `openai/gpt-4.1-mini`，其余四项为本地规则。上述为少量自然流量样本，不是性能保证。两次抽查新 Pod 的启动及上线后日志，无 WARN/ERROR，含 #25448 的 AI 输入计划。没有人为创建或发布测试项目。

已登录 Chrome 刷新生产 `/admin/abuse`，可见新投诉登记表及“AI 审核 / 本地规则检查 · 未调用 AI”的实际记录；未提交表单或点击封禁/发邮件。原举报 #25101 当前 BLOCKED，但仍展示旧 v7 本地 PASS，这是管理员封禁与旧审核记录分别保留的结果；另外两个原举报部署已不存在，本轮查询没有恢复其历史记录。

历史审计仍有两个当前 READY 的旧策略风险未决版本 #24946、#25050（v7、MALICIOUS/HIGH、AI_REQUIRES_REVIEW）；账号/项目 ACTIVE、未隔离/封禁，预览期限未到。这是数据库访问状态核对，没有打开它们的上传页面，不能把模型关切直接当成已确认钓鱼。另 #24623 为非当前 SUPERSEDED。新补丁未自动复核这些旧记录，不能宣称它们因上线而得到隔离或安全确认，需要另行核实/处置。持久渠道撤销汇总为 7 项 COMPLETED，无当前积压。

本次确认基础上线、迁移及真实普通发布/AI 审核。高风险暂隔离→自动复核→恢复、供应商严格撤销与真实整改邮件未做生产端到端操作；本版本不自动读取 Cloudflare 告警邮箱。本次全部为只读核对，没有共享数据库写入、封禁或真实通知。

## 2026-10-12 钓鱼漏检修复（当前交付）

代码基线：backend `38acd20`、console `940126b` 加本轮未提交补丁。以下为本机 Java 21、Node 20.19.5、H2 与临时 PostgreSQL 17.11 的结果；没有发布生产、提交 Git、写共享数据库、发送真实邮件或向模型上传真实样本。旧机器摘要属于 10-09 历史验收，不代表本轮结果。

| 范围 | 命令与实际结果 |
|---|---|
| 后端全量及失败项复测 | 单线程 `mvn -q test`：940 项，最初最后一项远程恢复请求对象复用断言失败；修复后 `mvn -q -Dtest=ContentIsolationPersistenceTest,ContentIsolationServiceTest,ContentRiskArtifactSnapshotTest,ContentRiskRestoreJournalTest test` 退出 0，实际匹配的两类 16 项通过。最终 Surefire XML 汇总 940 项，927 通过、13 跳过、失败/错误 0；没有把首轮退出码写成成功 |
| 最终后端打包 | `mvn -q -DskipTests package` 退出 0；V42 和新增核心类已打入 JAR |
| Console | `npm run test:unit` 222/222、`npm run lint`、`INDEXNOW_ENABLED=false npm run build` 均通过；最后只新增编码不透明/旧版撤销的八语言断言，定向 `node --test scripts/content-risk-render.test.mjs scripts/deployment-rules.test.mjs` 28/28 通过 |
| 客户端 | CLI `npm run build` 和格式测试 2/2；MCP `npm run build` 和结果测试 1/1；扩展 `npm run compile` 和结果测试 1/1。未发行 npm/商店包 |
| 本地迁移 | `python3 docs/version/2.0.1/verify-local-migrations.py`：V2–V42 共 41 个迁移、历史输入兼容、审计删除存续、投诉幂等及三个只读验收 SQL 通过；临时库已销毁 |
| 浏览器布局 | 使用真实组件 SSR 与当前构建 CSS 的本地静态夹具；中文/葡语 390px、英文 1440px 检查暂隔离、自动复核、恢复和报告入口，无横向溢出。静态夹具使用回退字体，没有验证登录/API 请求或真实邮件；临时页面、服务和视口覆盖已关闭 |

核心回归覆盖：有界静态解码、唯一字面 URL 变量外传、本地脚本关联、编码不透明不能变零候选 PASS；纯技术错误不封禁，真实模型风险未决暂隔离；独立 HIGH/SAFE 自动纠正、同轮格式修复不能洗掉风险；自托管保留私有制品后恢复、远程完整资源重建及数据库失败补偿 journal；旧版不覆盖 current；永久封禁不被恢复；删除后安全记录、确认摘要拦截、风险账号前置审核、Cloudflare 登记幂等与持久渠道撤销。

实际 #25101 样本仅在本机静态分析，不执行其脚本，不请求外传目的地，不上传模型，不纳入源码夹具。修复后召回隐藏行为、敏感数据、品牌、实际外传四类候选及一个外传目标，`needsAi=true`；送审文本 14,986 字符，原制品摘要前缀 `87c874c3b7c0` 保持一致。此结果证明该漏检路径得到召回，不能代替真实模型判定。

资源边界回归四项全部通过：`-Xmx512m`、单 CPU、150 MiB 存活基线加 128 MiB 制品，每个子进程完整扫描两次，分别 51.877/79.588/30.916/58.877 秒，保留原 90 秒超时。未压缩会员 ZIP 15/50/80 MiB、月上传 200/2048/4096 MiB 权益。合成压力测试不能证明全部生产负载和多 Pod 竞争，正式 CI 仍须 Node 24。

上线仍需 Flyway V42、策略 `2026-10-12-v8`、共享私有 snapshot/journal 及真实访问/渠道/通知验收。Cloudflare 已有管理员核实后的登记入口，**未接入认证邮箱的自动投诉导入**；历史 LOW/PASS 不会自动重新扫描，旧危险项目要通过可信报告入口处置。没有实际人工审核队列。普通项目先发布后后台检查仍存在公开窗口，无法承诺零漏检或瞬时跨实例撤回。

## 2026-10-09 历史基线验证

2026-10-09：功能已实现并完成以下本地验收。未提交 Git、发布生产、写共享数据库、发布 npm/编辑器扩展、调用真实模型或发送真实通知。完整机器汇总见 [verification-summary.json](verification-summary.json)。

## 构建与测试

| 项目 | 实际命令与结果 |
|---|---|
| 后端全量 | `mvn -q package`，退出码 0；896 项，883 通过、13 跳过、失败/错误 0 |
| 最终配置打包 | 全量后仅移除 YAML 明文默认密钥，再执行 `mvn -q -DskipTests package`，退出码 0；核对 JAR 环境变量配置、四个新核心类和 V40/V41 正文与源码一致 |
| Console 全量 | `npm run test:unit`，215/215；`npm run lint`、`INDEXNOW_ENABLED=false npm run build`，退出码均 0，含 TypeScript 和 SEO 验证 |
| CLI | 模拟请求与结果测试 2/2，TypeScript 与 `npm run build` 通过 |
| MCP | 结果测试 1/1，TypeScript 与 `npm run build` 通过 |
| 扩展 | 结果测试 1/1，TypeScript 与 `npm run compile` 通过 |
| PostgreSQL | 本机临时 PostgreSQL 17.11 执行 V2–V41 共 40 个 SQL 迁移，历史兼容/约束/删除存续断言与两份只读验收 SQL 均通过；实例已停止并清理 |

本机 Node 为 20.19.5，Console 仓库要求 CI Node 24.x；本机上述测试和构建通过，正式发行仍须沿现有 Node 24 CI 检查。构建保留原有 chunk-size 提示，不当作运行错误。跳过的后端环境依赖/真实服务测试未作为通过计入。

## 核心行为证据

- `BackgroundPublishLifecyclePersistenceTest` 用真实 H2 事务贯通普通 `READY+PENDING`、后台 `HOLD`、撤销与邮件任务原子入队、同项目整改前置 `PASS`、原链接恢复，以及迟到撤销不碰新 current。普通发布到 READY 前未调用模拟 AI，也未产生额外用量操作。
- `ContentRiskPersistenceTest` 44/44、快照 3/3：输入一致性与篡改、回滚清理、旧记录不重审、租约接管/迟到栅栏、后台技术重试、取消/到期双检、提交后终态 ERROR、繁忙时不领取或扣轮次。
- 隔离/渠道/访问/邮件七类测试 42/42：当前/旧版同 hash 和不同 hash、事务回滚、任务唯一、删除后续领、严格 Vercel 响应、真实文件权限拒绝、并发访问设置不覆盖隔离、永久封禁不解除、通知删除/到期/整改作废。
- Worker/Active/Guest/Showcase 与原额度回归在全量中通过：普通发布不走 AI 门禁；整改、已知危险内容、回滚和旧版恢复共享保护；游客沿原凭据/slug/期限整改；待审项目不可进入公开 Showcase/索引。
- Console 渲染与行为测试覆盖八语言、READY 结束 loading、后台继续有界查询、断连刷新、禁用复制/打开、已上线 UNKNOWN 与发布前失败区别、游客重复整改及保留上下文。

## 资源边界证据

隔离 Java 21 子进程 `-Xmx512m` 扫描合成正常主体与末尾候选，不调用模型：64 MiB JS 18.9 秒 / 峰值池 176 MiB；128 MiB JS 36.7 秒 / 242 MiB；128 MiB HTML 27.0 秒 / 242 MiB，均无扫描错误或 OOM。后台二进制只用 8 KiB 缓冲校验，Worker 和后台扫描共享实例内单许可，模型网络等待释放许可。

这些轻量 JVM 样本不能证明完整 Spring 应用、复杂 20,000 节点 HTML 和生产基线下的最坏峰值；保留制品 128 MiB、会员 ZIP 15/50/80 MiB 与原额度，不用缩水权益掩盖资源风险。

## 尚未执行与上线条件

真实 Flyway schema history/应用启动、生产 Secret、共享持久卷、多 Pod 竞争、Vercel 实际删除、自托管全部域名与代理缓存、真实模型与邮件受理，尚未在目标环境验收。本机 SQL 顺序验证不替代 Flyway 运行验收，模拟渠道成功不等于真实直链已撤销。

当前流程仅接管新部署，不自动补发历史失败记录。先发布后审存在公开窗口；纯技术终态 UNKNOWN 保持在线但不伪装通过，实际模型风险未决或隐藏内容无法展开则限制访问，新内容在 PASS 前不参与公开索引。部署、验收与回滚按 [release.md](release.md) 执行。


## 2026-10-14 管理员手动封禁通知（取消邮箱方案前的历史验证）

代码基线仍为根仓库 `b59b792`、Backend `26be8f4`、Console `a862cba` 加本地未提交增量，当时包含 v9 和随后撤销的邮箱接入增量；本节为取消方案前的历史验证。本轮不提交、不部署、不写共享库、不封禁真实账号或发送真实邮件。

- Backend：`mvn -q '-Dtest=!ContentRiskScannerMemoryBudgetTest,!DeploymentArtifactMemoryBudgetTest' package` 退出 0。本轮实际更新的 141 个 Surefire XML 共 **1106** 用例：**1091 通过、15 跳过、0 失败/错误**。排除两个未改动的内存压力类共 5 用例，未将旧结果计入本轮；真实模型/环境依赖用例仍按默认条件跳过。本次新增模板 39、真实 H2 事务/持久队列 14、通知 GET 鉴权 3，共 **56/56** 通过；与既有封禁/投诉/风险通知策略相关类共 81/81 通过。
- H2 贯通覆盖：封禁和通知原子提交/回滚、单项目/整个账号/历史部署/当前部署范围、账号已 BLOCKED 仍通知、合并封禁其他项目撤销积压、相同处置重复请求不重发、HTTP 失败稳定字节和幂等键重试、耗尽 FAILED、模板准备失败不回滚处置、更新理由/收件人变更失效、游客跳过、关闭通知和安全邮件权限。邮件与渠道全部 mock，不触发外部服务。
- 邮件覆盖：8 语言 × 3 真实范围、单收件人、reply_to、UTC 时间、动态文本/多行转义、支持地址异常及 mailto 编码、无未核实违法/钓鱼指控、未承诺渠道全部完成或自动解封；保留旧邮件协议与日志脱敏。
- Console：`npm run test:unit` **236/236**、`npx tsc -b`、`npm run lint`、`INDEXNOW_ENABLED=false npm run build` 通过；本机 Node 20，正式 CI 仍按项目 Node 24。新增 7 项涵盖八语言键/插值、所有者匹配、真实组件渲染与表单行为、同步防重复/关闭守卫、失败保留说明、受理与送达区分和有界 GET 查询。构建中一次公共 SEO 上游 TLS 连接重置，原命令重跑成功；生成日期文件恢复，未提交临时产物。未在真实生产页面执行封禁测试。
- PostgreSQL：`python3 docs/version/2.0.1/verify-local-migrations.py` 新建本机仅 Unix socket 的 PostgreSQL 17.11，**当时 V2–V44 共 43 个迁移通过**。合成约束验证旧通知 CONTENT_RISK 默认/原非唯一去重、管理员来源/理由/范围/局部唯一、原级联删除及账号通知存续；当时五个只读验收 SQL 通过。实例结束销毁，不继承共享数据库凭据。这不替代真实 Flyway schema history、生产存量数据及跨实例数据库锁竞争验证。
- 独立静态评审发现合并账号封禁仅查单项目撤销状态的问题，已修正并加入事务回归；账号→项目锁顺序及旧通知消费者兼容边界均已复核。根仓库、Backend、Console `git diff --check` 通过。

尚未验收：V44 在生产执行、全部后端实例更新、Console 线上弹窗、真实 Resend 受理/收件箱投递与支持邮箱回复。滚动升级时暂停管理员封禁/可信投诉登记，全部后端更新后才产生新来源任务，避免旧消费者读取 check_id 为空的管理员通知；详细操作见 release.md 最新小节。

## 2026-11-13 API 文档增量（本地）

- 基线：根仓库 `d6c6a0b`、Backend `a3c44a7`、Console `804195c`，含本次未提交修改；仅文档与前端内容变更，无新增 SQL；本地 Node 20.19.5。
- Console `npm run build` 通过 TypeScript、Vite 构建和公开 SEO 校验；IndexNow 未启用。针对相关页面的 ESLint 通过，`node --test scripts/core-content-cluster.test.mjs scripts/public-index-policy.test.mjs scripts/structured-data.test.mjs` 通过 14 项。
- 本地浏览器检查中文总文档中的上传及查询示例、跳转英文 `/docs/api`，并验证详细指南切换中文时返回中文总文档。API Key 管理页需登录，本次未做已登录浏览器验收。
- 上传字段、访问方式和异步状态依据本地后端与 CLI 实现核对；未使用真实 API Key 发起生产部署，未验证线上文档、API 调用或发布结果。

## 2026-11-13 API 参考补全（本地）

- 基线：根仓库 `4920d6b`、Backend `a3c44a7`、Console `ad3c6aa`，含本次未提交修改；本机 Node 20.19.5。本次无后端契约、配置或 SQL 变更。
- Console `INDEXNOW_ENABLED=false npm run build`、受影响文件 ESLint 通过；API 参考、公开内容索引及结构化数据相关测试 15 项通过。构建输出的八语言 `/docs/api` 均有 13 个接口、对应语言、canonical 和 8 个 hreflang。
- Backend 使用 `mvn -q -Dtest=PluginApiControllerTest,ProjectAccessServiceTest,ProjectVersionServiceTest,DeployServiceRedeployLatestTest,ContentCheckManualRetryTest,ContentRiskApiContractTest test`，50 项通过；这些测试验证本地实现，不证明生产部署版本。
- 本地浏览器检查中文及西班牙语完整参考页、语言切换和窄屏目录布局。API Key 管理页的登录后跳转未做浏览器验收；未使用真实 Key 发起部署或其他状态变更，也未提交或部署。
- 枚举及字段细节增量：Console 基线 `67bea82`，含本次未提交修改。对照 Backend `a3c44a7` 的控制器、服务、枚举和迁移，补充八语言 17 组字段值、常见错误、可空和异步行为；扩展 API 参考测试直接比对后端枚举及审核约束。`INDEXNOW_ENABLED=false npm run build`、受影响文件 ESLint 和相关测试 15 项通过；八语言预渲染页均检查查询部署旁的七种状态、17 组释义及 canonical/hreflang。本地浏览器验证中文状态释义锚点和日文切换。未调用生产写接口，未提交或部署。
# 2026-11-16 Lumi 外链本地

- 基线：当前 Console 工作区修改；首页及使用 `PublicShell` 的公开页面页脚提供八语言 Lumi 外链，包含 `utm_source=previewship`、`utm_medium=referral`、`utm_campaign=product_link`。不涉及后端或 SQL。
- 本地 `INDEXNOW_ENABLED=false npm run build` 和本次涉及文件的 ESLint 通过；构建包含现有公共 SEO 校验。分别检查八语言首页和 API 参考共 16 个预渲染 HTML，页脚链接、翻译和 UTM 均正确。
- 本地浏览器从中文首页及 API 参考页点击后，均到达 Lumi 中文页面且 UTM 保留；使用本地模拟事件接口观察到两处 `cta_clicked`，其 `target=lumi`，`location` 分别为 `landing_footer`、`public_footer`，`source_event_name=public_footer_click`。
- 尚未提交、部署或验证生产事件入库；Lumi 端 UTM 归因及后续注册、付费转化未验证。发布后应检查生产页面跳转与事件接收。

## 2026-11-17 英文 Host / Upload（本地）

- 基线：根仓库 `4920d6b`、Console `9b1d277`、Backend `e2298f7` 加本次增量；保留原有版本文档修改。仅 Console 两条英文指南及其测试/sitemap 变更；无后端、配置、迁移或价格变更，未提交或部署。
- Node `v24.22.1` 下 Console `npm run test:unit` **361/361 通过**；受影响文件 ESLint 和 `INDEXNOW_ENABLED=false npm run build` 通过类型、生产构建、SSG 与完整 SEO 校验。构建仅保留既有大 chunk 提示，未发送 IndexNow。主代理独立复跑内容 SSR/核心页面两份测试，**9/9 通过**；根仓库及 Console `git diff --check` 通过。
- 独立核对 16 份 SSG：两页英文链接的 file/upload-html、html/paste-html 模式准确，日期与 TechArticle/sitemap 一致；全部 14 个对应译文保持原日期和语言。sitemap 与 HEAD 逐 URL 对比仅两条英文 lastmod 变化。
- 本地浏览器在开发服务验收 Upload 粘贴链接进入 HTML 模式并保留 UTM、过滤私密参数；Host 文件链接进入 File 模式；项目名确为可选。API 通过进程环境指向 `http://127.0.0.1:9`，未发送生产埋点或实际发布、认领、付款请求。浏览器检查不替代生产验收。
- GSC 只读核对固定 28 日对比、可见匹配查询、连续 56 日逐日表、两页 Google 索引/规范页选择与安全通知时间线；未点击 Request indexing、Request review 或 Test live URL。证据、数字与不可归因边界统一维护在 [增长转化优化](growth-optimization.md#2026-11-17-英文-host--upload-排查与本地优化)。
- 业务核对仅使用 PostgreSQL 强制只读、REPEATABLE READ 事务，并断言 `transaction_read_only=on`；固定统计截止 2026-11-17 08:00 UTC。两次大查询触发 45 秒保护超时后取消，最终缩减相关身份与必要属性、只读游标分批传输，再在本机内存计算；没有临时表、回填、生产写入或保存身份明细。临时脚本/聚合在仓库外 `/tmp/previewship-seo-audit-20261117/`，不是交付 SQL 或新运行依赖。
- 同一份本地计算代码通过合成输入边界验证：身份桥合并、内部排除、两页互斥、删除后保留 READY、迟到事件关联旧部署时不伪造新发布、客户端 submit 缺失、认领七日边界、历史回填首付排除续费，以及首付/退款固定窗口与截至日窗口的差异。统计逻辑另经独立审阅；观测相关性不作为页面修订产生增长的证明。
