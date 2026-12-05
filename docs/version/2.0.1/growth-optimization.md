# PreviewShip 增长转化优化

v5 教程实验覆盖 34 个独立页面：4 篇核心教程各有 8 个语言版本，另有 2 篇仅英文教程。英文旧地址 `/guides/upload-html-file-to-website` 永久跳转至 `/guides/upload-html-file`，访问旧地址的用户在目标教程分流并计曝光。历史方案的 35 项把旧入口也计入了覆盖。实验 ID、分流比例和既有曝光记录沿用原定义。

## 2026-12-05 游客认领 P0 修复与 OAuth v1.3 旋转并发治理

目标：提升游客发布后的认领转化清晰度与漏斗可观测性，修复已登录认领与过期状态边界缺口，并治理 OAuth 登录回跳在同源多标签下的获客身份重复轮换问题。对应提交为 Console `a8ec022`（基于 `be775e7`，变更 15 个源码文件与 11 个测试脚本）与 Backend `5fc9e145`（基于 `54fc232`，含 `bf8a27a` 与 `5fc9e14`）。本轮零 SQL 迁移，不调整套餐价格或额度策略，继续冻结模块 5 认领到期邮件（`previewship.claim-notices.enroll=false`、`recall=false`）与 `?ref=badge`。

| 领域 | 核心改动 |
| --- | --- |
| 认领卡降噪与双按钮恢复 | 重构 `/try` 与教程内联游客认领结果卡：收敛未认领临时态信息密度，突出 8 语言固定链接锁定与同链接覆盖更新价值（如英文 `Lock this fixed URL for free — update v2 on the same link`、西语 `Fija esta URL gratis: sube nuevas versiones en el mismo enlace`），恢复 Google 一键保存与邮箱注册保存双按钮并保留已有账号登录保存入口；维持移动端多视口不溢出。 |
| 全链路点击前置与匿名兜底埋点 | 保留 `guest_claim_cta_clicked` 独立事件名（不再归一为通用 `cta_clicked`），在跳转 Google/邮箱认证及手动重试前记录 `auth_method`、`surface`、`phase`、`client_attempt_id` 与 `acquisition_id` 并随认领请求透传；认领失败 `guest_claim_failed` 在会话失效或前置拒绝时降级走 `/public/product-events` 无凭据匿名通道（不附项目/部署外键）。后端将 `guest_claim_cta_clicked` 与 `content_uploader_experiment_assigned` 纳入公开事件白名单，并将 `guest_claim_cta_clicked` 纳入管理端活跃旅程口径。 |
| 登录态认领 403 与失败补记修复 | 后端 `ClientProductEventContextService` 对已登录用户的游客认领客户端事件允许无主游客项目/部署上下文（仍核验父项目归属并阻断跨账号访问，未验证认领凭据时不写可信项目/部署关联）；`GuestDeploymentService` 改为显式 `TransactionTemplate` 事务边界，业务异常回滚后事务外补记 `guest_claim_failed`（用户不存在的 401 仍由客户端兜底）；`GoogleOAuth2SuccessHandler` 改为 `afterCommit` 后发送 302 跳转，防止回跳认领先于账号/订阅落库。 |
| 过期边界 `urlStatus=EXPIRED` 收口 | 前端统一 `isDeploymentPreviewExpired` 判定，兼容后台清理任务 10 分钟窗口内 `status='READY' && urlStatus='EXPIRED'` 与终态 `status='EXPIRED'`，停止内容安全轮询并隐藏不可访问链接；确认违规 `HOLD` 及 `FAILED`/`BLOCKED`/`SUPERSEDED` 仍走异常终态，不归入过期态。 |
| OAuth v1.3 双作用域清理与跨标签串行化 | 后端 OAuth 桥接切换至 `previewship_rotate_acquisition_v2` 并主动清理旧名 `previewship_rotate_acquisition`（host-only 与 `.previewship.com` 父域），兼容后端先发；前端对新旧两套 Cookie 同时执行 host-only 与 `.previewship.com` 双作用域清理，使用 Web Locks API（`previewship_oauth_rotation_lock`）、Cookie Store 回读屏障与 `expectedAcquisitionId` 条件轮换串行化同源多标签消费，防止二次轮换；存在待自动认领草稿时延后旋转至认领结算、草稿清理或登出，旋转锁结算前延迟本标签埋点读取 `acquisitionId`。 |
| Assignment 分母与配额文案校准 | 教程页内实验完成分流后上报 `content_uploader_experiment_assigned`，补齐分流分母与可视曝光漏斗；认领配额胶囊按 `FREE.max-projects = 1` 校准 8 语言单复数格式（`formatGuestQuotaBadge`）。 |

发布顺序与回滚基线见[上线说明](release.md#2026-12-05-游客认领-p0-修复与-oauth-v13-上线与回滚)，验证摘要与无 Web Locks 能力边界见[验收记录](verification.md#2026-12-05-游客认领-p0-修复与-oauth-v13-旋转并发治理)。

## 2026-12-01 增长 v5 后端

游客与已登录发布共用静态入口识别。v5 认领完成事件从服务端锁定的部署复制实验维度，七日指标以首次有效可视曝光为起点，按匿名身份和实验臂去重。同项目的发布成功与认领事实均须位于七日窗口内。成熟分母为零时 `readyAndOwned7d.rate` 为 null。

控制台项目、部署详情和仪表盘提供 `autoRestoreEligible`。符合条件的新 Free 认领项目最多获得一封到期前提醒和一封过期召回。链接进入 Billing 时再次校验资格，成功支付后的自动恢复使用原托管流程。历史在途项目沿用原提醒，历史过期项目不补发。 已入组项目换版后仍按新版实际到期时间评估未发类型。每项目提前提醒和过期召回各限一封；已开始供应商请求的类型保留原尝试，新版不再发送。自动恢复与手动重发共用项目行锁，恢复中的手动重发返回 409。

管理员获客数据返回 `trafficQuality` 与 `comparisonTrafficQuality`。两期共用计算时点，区分成熟、单跳、去单跳和成功发布人数。新增订阅采用 CUSTOMER 首次激活事实；显式 badge、主站回跳、OAuth 与外部预览来源按主机和实际来源字段区分。发布顺序见[上线说明](release.md#2026-12-01-增长-v5-后端发布顺序)。

目标：让已有搜索流量更顺畅地完成发布、保存项目和购买适用套餐。沿用 2.0.1；代码实现和复审已完成，用户随后发布 Console `1fadd68` / Backend `462c83d`。已验的生产增长链路通过；审核状态一致性仍有 P1 未关闭项，真实付款等分支未触发，详见 [生产验收](verification.md#2026-10-26-增长转化生产验收)。

## 数据基线与决策

关键词报告后续实施见本文末尾「关键词差异与 HTML 静态预览」。该增量与上文已发布的增长基线分开验收，不把本地实现视为搜索排名或生产转化已经改善。

2026-10-26 只读复盘：数据库比较北京时间 09-26 至 10-25 与 08-27 至 09-25；Google/Bing 比较完整 28 日 09-26 至 10-23 与 08-29 至 09-25。经营事实排除 INTERNAL；成功和留存使用保留的 SYSTEM 成功事件，避免版本/项目删除影响。

| 指标 | 前期 | 本期 |
| --- | ---: | ---: |
| Google 点击 | 3,391 | 5,548 |
| Google AI 曝光 | 15,333 | 33,855 |
| CUSTOMER 注册 | 1,007 | 1,576 |
| 有序访问→提交→成功→注册 | 7,513→2,753→2,682→483 | 9,786→4,054→3,924→783 |
| Checkout 创建／完成 | 54／23 | 44／12 |
| 首次付费用户 | 20 | 12 |
| USD 实收 | 596.70 | 319.50 |

年付 75.60 美元付款由 4 笔降至 1 笔，解释现金差额 226.80 美元；实收不是 MRR。成熟新注册 7 日付费为 19/1,007→10/1,151；每人观察满 7 日，但本期注册窗口只有 23 日，比较率而非人数增减。上述趋势不能证明价格过高或归因于某个界面问题。

当前有效付费 45 人，项目中位数 2；28 人最近 30 日没有新发布事件，可能仍需要保留现有链接。套餐内容优先解释持续保留、密码访问和交付价值。外部 campaign 仅捕获 10 条 landing，尚不足计算渠道 ROI。

## 修改范围和优先级

| 优先级 | 修改范围 | 具体行为 | 实施验收 |
| --- | --- | --- | --- |
| P0 | 首页 Pricing、登录/注册/OAuth、Billing | 月/年套餐、语言、入口通过安全站内 returnTo 保留；Billing 明确选中套餐，不自动 Checkout | 匿名/登录两条路径均保留所选套餐；拒绝外链、协议相对 URL、反斜杠与控制字符；到期恢复上下文保留 |
| P0 | 游客和控制台上传 | 校验失败显示持久原因与下一步；已发起的服务端失败与上传前校验分开统计 | 空输入、错误 PDF、损坏 ZIP、未构建源码、大小/格式限制均有稳定错误码；修正后可重试，无重复上传 |
| P0 | 认领处理器和草稿存储 | 自动认领失败保留草稿；额度阻断可管理项目/升级/重试；临时失败不循环；过期只承诺保存项目 | 成功后清除草稿；失败不丢 Token；不串其他草稿；重挂/StrictMode 不重复认领；浏览器禁用存储不崩溃 |
| P0 | paywall 和错误埋点 | 真实可视曝光、会话去重，补全 surface/placement/trigger；成功和付款仍以服务端为准 | 未进入视口不计曝光；重挂不重复；内部账号不记录；错误不含文件名/正文/密码/Token |
| P1 | 密码访问和控制台输入 | 免费用户可以了解密码权益并主动升级；套餐在新标签打开，当前输入留在原页面 | 不提前启用 PASSWORD 权限；不把密码/上传正文另存浏览器存储；升级后可刷新权益并重新选择，不自动发布 |
| P1 | /try 首屏 | 缩短标题、文件输入优先、项目名可选、结果在发布后出现 | 桌面/移动端不溢出；首次输入可直接发现；错误、进度、确认风险与到期状态均可达 |
| P1 | 现有高意图指南与 /try | 内容页意图映射到文件/HTML/Markdown 模式；强化三步和真实保留期限 | 本地化链接和 canonical 不变；mode/intent 白名单；非法参数安全回退；原草稿和用户主动选择不被覆盖 |
| P1 | SEO/GEO | 完善英文 Upload/Host/Claude/ChatGPT、繁中 HTML to Page、西语 Publish/HTML to Page 的现有页面 | 可见文案与集中 facts 一致；不增近义 URL、不批量改 title/noindex；生成器和 SEO 校验通过 |

## 事件契约

沿用第一方 schemaVersion=2、服务端接收时间、匿名/获客身份桥、CSRF 和 INTERNAL 排除。新增客户端事件版本 `client_flow_version=growth_2026_10_26`，结合实际发版时间切分前后基线；客户端版本不能替代服务端成功/付款事实。事件失败不得阻断发布、认证或支付。禁止恢复第三方分析脚本。

| 事件 | 触发时机 | 必要维度 | 去重/权威 |
| --- | --- | --- | --- |
| pricing_plan_selected | 用户主动选择月/年套餐 | plan、billing_cycle、surface、trigger | 一次点击一次；不等于付款 |
| pricing_plan_presented | 所选套餐进入视口 | plan、billing_cycle、surface、trigger | 同会话和同上下文一次 |
| paywall_viewed | 升级/到期提示或套餐区真实可见 | surface、placement、trigger、subscription_status；适用时 project_id/deployment_id | 会话、账号、位置和项目上下文去重；记录曝光口径版本 |
| pro_feature_intent | 免费用户主动选择锁定能力 | feature=protected_access、surface、trigger | 只记录意图，不记录密码 |
| deploy_validation_failed | 上传前校验确定失败 | error_code、input_type=file/html/markdown、input_mode、surface、phase=preflight | 三入口复用 typed 错误和属性助手；未知准备错误只展示通用失败，不冒充已知校验；服务端失败不重复计入 |
| guest_claim_started / guest_claim_failed | 自动/手动认领请求开始/失败 | surface、trigger=auto/manual、error_code（失败） | 请求级；不含 claim Token；成功沿用服务端 guest_claim_completed |
| content_primary_cta_click | 内容主 CTA | surface、page_id、locale、input_mode、publish_intent | 数据库沿既有规则归一为 cta_clicked，source_event_name 保留来源 |

旧客户端 paywall 缺 surface 时仅从既有 placement 补充新入库事件；不迁移或重写历史数据。历史挂载曝光和新可视曝光必须分开评估。

## 实施顺序

1. 先补行为回归和共用的安全跳转、可视曝光、校验错误语义。
2. 付费认证链路、游客恢复、内容承接并行实施，按文件边界协作。
3. 整合控制台锁定特性和安全草稿恢复；检查事件在客户端和服务端的实际规范化结果。
4. 运行前端全量单测、类型、lint、完整构建与 SEO 校验；后端定向测试和完整打包。
5. 本地浏览器验证桌面/移动端的首次发布输入、错误恢复、认领失败与套餐选择；独立评审修复遗漏。
6. 将实际结果更新到本文，并在发布入口记录顺序和生产验收边界。SQL 无新增。

## 发布验收与观察

本轮已由用户发布并完成有界生产验收。后续修复的提交、部署和真实付款仍需对应授权；发布顺序先后端兼容补丁，再 Console，保留审核、权限、额度和支付 Webhook。

- 生产验收：匿名月/年选择→注册/登录→Billing 保留选择；实际付款需明确授权后另验。Google OAuth 回跳需真实登录验收。
- 生产验收：校验失败可纠正重试，认领额度失败可恢复，过期认领不误称链接已在线。
- 埋点验收：新曝光带口径标识、必要维度齐全；阶段成功以服务端 SYSTEM 事件/付款账本为准。
- 增长观察：按发布前后完整 28 日比较成熟 7 日激活/付费、Checkout session 完成率、跨日再次发布、认领恢复率。修复验收不以收入必然提升为前提。
- 页内上传 v3 保留 50/50；每臂达到既定 500 访客且满足观察期再决策，不根据当前 25.5%/28.8% 小样本全量放开。
- 运营：补外部公开 URL、UTM 与结果；按素材跟踪 landing→发布→注册→付费。404 逐 URL 判断，保留有意 noindex；暂不批量修改索引策略。
- 后续研究：有限期限单项目保留套餐、价格、取消原因、支付失败恢复；本轮不创建新套餐、不调整价格、不自动发信。

## 发版后的运营与产品计划

以下是需要生产证据或运营输入的工作，不以本地代码通过标记完成；不创建自动任务或代替用户发帖/联系客户。

| 优先级与阶段 | 执行内容 | 交付与验收 |
| --- | --- | --- |
| P0 发版当日（增长主链路已验） | 用户已更新后端和 Console；生产资源/关键类指纹和真实事件已核对，合成游客发布完成 | Pricing 入库；paywall 带 surface/placement/trigger/exposure_method；三模式校验带稳定码和 phase；成功事实为 SYSTEM。OAuth 成功/真实付款/认领异常尚未触发，不计外部验收通过 |
| P1 生产验收新发现 | 统一审核 PASS、风险未决隔离及自动恢复终态，保持严格安全条件 | 用户授权后已本地补修单次/分组风险记忆、重试/终态通知、安全恢复摘要与八语言历史记录提示，尚未部署；#30970 存量不自动重审或解封。技术边界唯一正文见 [后台审核](backend-review.md#生产终态-pass-仍隔离2026-10-26) |
| P1 第一周 | 运营本人补齐 0925 发布 tracker 和历史账本的真实公开 URL、发布日期、UTM，核对链接跳转 | 已完成任务逐条可追溯；标明缺失参数/公开链接及无法归因项；只有可验证 URL 才计入渠道收益 |
| P1 第一周 | 从 GSC 取得当前 56 个 404 和重要 noindex 的精确 URL，与已有索引治理表对照 | 每条决定 keep_404 / exact_301 / fix_source_link / remove_from_sitemap；301 必须有同语言同意图等价目标；不把不存在页转首页，不解除已确认低价值页 noindex |
| P1 两周 | 拆解英文 Host HTML 的查询、国家、设备、AI 展现；复核繁中/西语承接 | 记录点击、CTR、READY/访问、成熟付费的分子分母；只有明确片段/意图不匹配才改标题，保留有增长的既有 URL |
| P1 满 28 日 | 同口径复盘激活、认领恢复、Checkout、跨日使用与现金 | 两边使用相同长度且满 7 日的注册队列；READY 排除回滚/订阅恢复，包含注册前 24 小时游客成功；付款按币种并拆首次/重复、月/年，不将实收当 MRR |
| P2 满足实验门槛 | 用新流程版本及曝光关联复算 v3 两臂 | 至少运行 14 日、每臂 500 个分流身份；主指标为每曝光身份成功发布率，检查区间与错误率；样本不足或结果不明确继续观察，不因点估计全量放开 |
| P2 产品决策 | 结合有效付费用户的链接保留需求、取消原因和支付失败原因评估套餐 | 形成是否试验有限期限单项目保留包的决策；先定义时长、到期和退款/权益规则，再修改商品与后端。没有需求证据时保留当前价格与套餐 |

建议恢复目标为成熟 7 日付费率接近前期约 1.9%、Checkout 完成率接近前期约 42.6%；它们是业务观察目标，不是代码验收的保证。代码上线后流量结构、年付占比和观察期不同时，不直接把变化归因于界面。

## 实施与验证结果

实施前代码基线为 Console `63917ef`、Backend `c3becfc`，既有安全文档改动保留。用户已提交并发布 Console `1fadd68`、Backend `462c83d`；生产验收仅通过产品界面创建一份合成游客预览，未直接写库或处置真实用户项目。注释中文；无新增依赖或迁移。

| 模块 | 主要源码与交付 |
| --- | --- |
| 套餐认证链路 | `purchase-intent.js`、`purchase-copy.ts`、首页 Pricing、login/register、use-auth、session-guard、Billing、PlanComparison；后端共用 AuthReturnTo 的 Google OAuth 成功/失败 handler、SecurityConfig、StripeController；正额付款仍由 Stripe Webhook 确认 |
| 发布错误与输入 | `publish-validation.ts` 统一三个入口；GuestArtifactInput 移动端模式一行、输入可访问标签与真实换行；FileDropZone 键盘可达；控制台输入留存和新标签密码权益说明 |
| 认领恢复 | `guest-claim-draft.ts`、`guest-claim-request.ts`、PendingGuestClaimHandler、useClaimGuestProject、AppLayout；按账号/Token 去重，迟到回调保护当前账号/草稿，Billing 不被自动导航打断 |
| 曝光与归因 | `visible-exposure.js`、useVisibleMarketingEvent、ProUpgradePrompt、PreviewExpiryPrompt、Billing；前台至少 50% 可见，同会话/账号/位置/项目上下文一次，监听账号变化；匿名新事件后端准入 |
| 内容承接 | `publish-intent.js`、PublicContentPage、既有 v3 页内上传、public-content 和 SEO 生成器；实际工作流修改日期与 schema/sitemap 一致，原官方来源核验日期保留 |

本轮增长 P0/P1 工程项及全面复审补修已完成本地实施与验收。验证摘要见 [验证记录的增长优化小节](verification.md#2026-10-26-增长转化优化)：Node 24 下前端 344 项全部通过，lint/类型/SSR 构建及 SEO 校验通过；Java 21 下后端完整打包成功，1,078 项中 1,063 通过、15 按条件跳过、失败/错误 0。最终生产构建的本地桌面/手机浏览器验证通过。用户发布后的实际生产范围与新发现的审核缺口见验证记录；未覆盖的外部支付/认领分支及运营研究保持待验状态。原始日志与临时夹具均在仓库外。

已处理评审中发现的联动问题：认领卡片进入主内容列；自动认领不能劫持套餐/支付返回；请求和获客身份旋转按账号隔离；移动端曝光观察短套餐说明；API 失败不记本地校验、不展示原始异常正文；匿名 Pricing 事件进入后端白名单。

## 全面复审补修

以下问题通过实际 handler、重渲染/清理、异步调度或浏览器布局复现后修复，未把仅复跑原有断言当成独立评审。

| 优先级 | 问题及影响 | 最终修复与验收 |
| --- | --- | --- |
| P1 | OAuth 购买目标 Cookie 原为 host-only，无法送到实际 `api.previewship.com`；失败回跳固定登录页也丢失目标 | 生产域使用 `.previewship.com` 和 HTTPS Secure，清理 host-only/域副本；成功与失败共用安全目标校验，失败登录页保留 returnTo。localhost 保持 host-only；非法外链和编码绕过仍拒绝 |
| P1 | Billing 清 URL/重渲染会停止 Webhook 等待；旧月付 ACTIVE 会被误当年付升级完成；后退缓存页保留旧锁 | 返回记录与轮询生命周期分离；等待实际目标套餐 ACTIVE，限制并发和 30 次轮询；超时可重试，pageshow 释放跳转锁，仍防同步双击。Stripe 返回使用已校验周期生成 plan，保留语言与来源；不自动 Checkout |
| P1 | 语言手动切换被 URL 强制改回；取消续订的当前套餐被邀请重复购买；跨账号残留恢复状态 | 登录/注册/Billing 共用 usePurchaseLocale，在异步加载前记录已消费的入场语言，Suspense 重连也不覆盖主动切换；当前有效套餐仍使用 Portal 管理；恢复存储绑定 userId，Billing 子树按账号重新挂载并清理旧计时器；恢复失败保留明确重试入口 |
| P1 | 认领在卸载间隙成功后重挂会重发已消费 Token；失败参数绕过意图时限，迟到响应可能覆盖新草稿 | 成功结果在同一运行期按账号/Token 最多复用 5 分钟、32 项；失败不自动循环，30 分钟时限与手动恢复分开；准备、上传、重试和认领完成前检查账号/草稿/挂载。草稿类型、日期和 URL 校验；明确 404/410 可主动退出旧进度 |
| P1 | 账号在 Mutation 调度期间变化仍可能发旧任务 | 新认领请求携带可选 expectedUserId，客户端调度前与请求前核对，后端认证账号不一致时 409 且不消费 Token；旧客户端兼容。此为既有 Session/CSRF 之外的防错账号校验，不把缓存过期描述成已证明越权 |
| P1 | 新选择无效文件后仍保留旧 File；迟到选择可修改忙碌中的输入 | FileDropZone 先清除旧选择再展示校验错误，选择器/拖拽一致；禁用时忽略迟到选择，文件 input 仍复位；删除按钮有可访问名称 |
| P1 | 实验上传卡被 1px 外层约束而覆盖正文；比较表的固有宽度撑开手机文章；URL 输入模式导致 SSG 水合差异 | 独立曝光标记与正常高度内容分开；文章增加 min-width:0，表格在自身区域滚动；/try 首次渲染与 SSG 一致，水合后应用初始输入意图，用户输入不被覆盖 |
| P2 | 异步出现的曝光目标漏报、后台页误报、跨页面/语言实验复用旧关联；禁用存储时身份漂移 | 回调 ref 跟踪目标；确认身份后观察，服务端公开入口也按已有 Session 排除 INTERNAL，仍不信任公开资源 ID；实验显示与关联绑定页面/语言。禁用存储时匿名/会话/获客 ID 在当前页面稳定，仍可旋转/重置 |
| P2 | 旧指南客户端跳转丢归因，错误正文进入恢复/付款事件 | 旧指南仅透传营销白名单参数；恢复、Checkout、Portal 共享稳定 error_code/http_status，不发送原始异常；认领同样使用翻译与安全兜底 |

草稿维持 localStorage 单一持久来源；本地写入失败时只使用当前页面内存覆盖，并能感知其他标签页更新。没有引入 sessionStorage 备份与主存储的新旧竞争。

限制：禁用浏览器存储时仅当前页面/SPA 可用内存草稿兜底，完整刷新或 OAuth 跨页无法保证恢复；无 IntersectionObserver 的浏览器不伪报曝光，仍可正常操作。生产埋点已抽样确认入库；真实 OAuth 成功、Stripe 付款、认领异常与长期增长指标仍需后续验收。

## 关键词差异与 HTML 静态预览

用户已发布 Console `804195c`、Backend `144d61f`；生产资源、三类预览事件和 v4 曝光于 2026-10-26 核验通过，见 [验收记录](verification.md#生产验收用户发布后)。下文观察期仍从实际上线曝光起计算，验收通过不表示搜索排名或收入已经改善。

### 口径、清洗与页面归属

2026-10-26 核验，报告日期为 2026-10-25、美国、桌面设备、自然搜索。用户截图比较 `previewship.com / tiiny.host / surge.sh / static.app / app.netlify.com`；浏览器现有报告第四竞品已换为 `htmlpub.com`。另开只读报告用 `netlify.com` 根域核对，没有修改用户原标签的竞品配置。

| 对比口径 | 核验结果 | 使用限制 |
| --- | --- | --- |
| 用户截图，Netlify 子域 | PreviewShip 191，Tiiny 约 7.5K，Static 约 2.8K，Surge 567，app.netlify.com 357；尚未开发约 9.7K | 只提供前 3/98 页，不能当全量清单；Netlify 范围与其余根域不一致 |
| 当前浏览器，HTMLPub 根域 | HTMLPub 175；尚未开发 9,506、所有 9,697、唯一 34 | 与截图属于不同竞品集合，不把差异解释为短期流量涨跌 |
| 统一 Netlify 根域 | Netlify 约 20.7K；尚未开发 29,965、所有 30,156、唯一 18；缺失只有 1 | 唯一「缺失」词是 `static.app`（量 110、KD 60），属于品牌导航，不能据此扩写获客页 |

Semrush 的「尚未开发」表示至少一个竞品有排名而本站未检出；「缺失」要求全部竞品有排名。「0」不证明 GSC 无曝光或网站未收录；搜索量不是可获得流量。根域报告可能混合官网、工具、博客和用户子站，未取得具体排名 URL 的词保留为待核验，不能自动认定为 UGC。定义参考 [Keyword Gap 官方说明](https://www.semrush.com/kb/28-keyword-gap)。当前报告全量导出显示套餐限制，未绕过；本次只完成已见样本的意图清洗与目标页实施，没有声称清洗全部约 3 万词。

| 顺序 | 清洗后意图与代表词（截图月量 / KD） | 唯一主承接与本轮动作 |
| --- | --- | --- |
| P1-1 PDF 变分享链接 | `how to create a link to a pdf` 1.6K/14；`link to pdf` 1.9K/24 | `/guides/upload-pdf-online`：原文件→公开链接→账号保留；补专用三步、固定项目根 URL、原件仍是 PDF、密码应在分享敏感文件前设置；不做 PDF→HTML 转换页 |
| P1-2 Claude 分享/导出 | `claude how to share an artifact` 1.9K/16；`how to download a claude design artifact` 1.9K/29 | `/guides/share-claude-html-artifacts` 负责分享方式；`/guides/claude-html-artifact-to-url` 负责导出/完整静态制品/排错，互链而不竞争同一篇教程 |
| P1-3 HTML 文件上线 | `make html file into website` 1.9K/40 | 现有 upload、host、publish 三页分别回答准备文件、托管链接和发布检查；补资源路径/构建产物/长期保留边界，不增近义 URL |
| P1-4 HTML 静态查看 | `html file viewer` 5.4K/35；`html viewer` 40.5K/66 | 先在现有 `/try` 与页内上传器增加真实本地预览，实验升级 v4，再从既有指南入口承接；不把无脚本静态查看包装成 JS runner 或完整 IDE |
| P2 保持已有覆盖 | Markdown 发布、dist 静态构建、竞品比较 | 保留既有页面；观察业务转化再扩展，不按量批量造页 |
| 暂不投入 | Wordle、coding fonts、CSV、解压、图片托管、JSON formatter、surge protector、品牌登录/优惠词 | 弱相关、另一产品意图或品牌导航。不能称所有这些都是用户子站；例如 Tiiny Wordle 存在自有博客，仍需转化证据再决定 |

近义词的搜索量不可加总为独立市场规模。待后续可取得完整合法导出时，按「关键词、国家/设备/日期、真实排名 URL、页面类型、意图簇、唯一目标 URL、处理决定」补全；排除非业务意图后才以相关性、发布可能性、KD 和现有 GSC 位置排序。

### 修改范围与验收

| 优先级 | 实现范围 | 验收标准 |
| --- | --- | --- |
| P1 内容 | `public-content.ts` 六个既有英文指南及 PDF 工作流 | 标题/正文/FAQ/三步一致；原 PDF 不承诺转换；Claude 区分新版 Share、旧版 Publish 和 Design Export；期限/额度来自集中 facts；内部链接保留语言、有效 mode/intent 和营销白名单 |
| P1 产品 | `GuestArtifactInput` 共用本地 HTML 预览 | 粘贴及单个 .html/.htm 文件可手动查看；不上传、不持久化源码、不改发布原文；桌面/手机切换与输入修改可重预览；空输入/读取失败/超限可恢复 |
| P1 隔离 | 惰性 HTML 解析、标签/属性白名单、空 sandbox、CSP | 脚本、事件处理器、表单提交、导航、外链资源、嵌套页面均无法在本地预览执行；构造过程中也不外联；超 1 MiB 或节点/深度超限只拒绝预览，不缩水 15 MiB 游客发布额度 |
| P1 埋点 | 前后端新预览事件准入与脱敏；`/try` 和页内上传父层上下文 | 实际 rendered 只在当前预览 iframe 加载后一次；旧文件迟到、切换/卸载不报成功；原文/文件名/密码/token/异常正文不进事件；INTERNAL 排除不变 |
| P1 SEO/GEO | 复用既有 canonical、hreflang、结构化正文和索引策略 | 六页 SSG/客户端文案一致；不新增近义路由，不解除已确认 noindex，用户预览不为了流量开放索引；FAQ 回答真实能力并保留官方来源 |

本地查看只呈现静态 HTML/CSS，1 MiB 是为控制浏览器解析资源设定的工具限制；脚本和外部资源需在用户主动发布后的独立预览链接验证。UI 必须在操作处说明差异，不能承诺本地效果与发布效果完全相同。此增量不改变配额、审核、认领、密码权限、计费或订阅价格。

Claude 操作说明以 2026-10-26 读取的 [官方分享文档](https://support.claude.com/en/articles/9547008-share-artifacts)、[Artifacts 与导出](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them)、[Claude Code Artifacts](https://code.claude.com/docs/en/artifacts) 为准。界面可能随版本变化，区别说明比固定按钮位置更重要。

### 埋点与效果判断

| 事件 | 事实边界 | 维度与统计 |
| --- | --- | --- |
| `html_preview_requested` | 用户主动要求本地查看 | `preview_mode=static_sandbox_v1`、`input_mode=html/upload`、surface、page_id、locale、publish_intent；保留原有获客/会话身份 |
| `html_preview_rendered` | 当前静态文档触发 iframe load，不代表脚本/业务效果正确 | 同一预览请求一次；不等于发布，不记入 SYSTEM READY |
| `html_preview_failed` | 本地输入/读取/渲染失败 | `failure_reason` 仅 empty_input / input_too_large / file_read_failed / render_failed / unsupported_file；非法值归 unknown，不发送异常正文 |
| 原有发布/认领/支付 | 提交与业务成功分离 | 点击和提交沿 CLIENT；READY、guest_claim_completed 和付款沿既有服务端事实/账本 |

发布后按「落地页 × 语言 × 日期 × 来源」观察访问→预览请求→静态呈现→提交→SYSTEM READY→认领→成熟 7 日付费，保留每一步分子/分母与样本数。正文 CTA 沿 `cta_clicked` 并保留 `source_event_name`。同一身份可以多次预览，转化率按去重身份而非请求次数；本地失败率按请求统计并单列用户主动取消/换输入。

GSC 的关键词/页面/国家/设备聚合与第一方落地页转化分开呈现；不把搜索词强行归到某个用户。历史经营数据只作基线，不能声称这次内容改动已经带来新增付款。页内实验升级 `content_inline_guest_uploader_v4`，继续 50/50；曝光去重、active exposure 存储和部署关联与 v3 隔离，不重写旧记录。`startedAt=2026-10-26` 是配置日期，实际观察从部署后的首次真实 v4 曝光开始，不能把发布前天数算进 14 日门槛。

### 上线后执行顺序

1. 发布当日：先后端事件兼容，再 Console；用合成非敏感 HTML 验证本地查看无制品上传、原文发布仍正常，抽样只读核对三事件和 SYSTEM READY。具体发布步骤见 release.md；本任务不自动提交/部署。
2. 第一周：GSC 按三类意图及目标页记录展示、点击、CTR、平均位置，检查同意图页面是否互相替代；排名 URL 缺失与导出限制继续明确标记。
3. 满 14 日且各臂至少 500 个身份：评估 v4 的成功发布率、错误率与区间，样本不足继续观察；不因单一关键词大搜索量新增功能。
4. 满 28 日：比较相同完整窗口、成熟 7 日注册队列和付款账本。只有 HTML 静态预览能贡献有效发布/认领，且新搜索意图需要独立承接，才评估独立工具索引页；不提前承诺增长百分比。

## 2026-11-17 英文 Host / Upload 排查与本地优化

本轮完成搜索排查与发布/认领/付费补数，最终仅保留经证据复核支持的页面修订；**未提交、未部署、未提交索引或安全复审**。沿用既有两条英文 URL，不新增关键词页。代码基线：根仓库 `4920d6b`、Console `9b1d277`、Backend `e2298f7`；既有版本文档修改保留。

### 搜索下滑：事实与因果边界

GSC Web、精确英文页面、所有国家和设备；前期为 2026-09-21～10-18，本期为 10-19～11-15，均为完整 28 个太平洋日历日。页面总计包含匿名/隐藏查询的贡献，查询明细不展示这些查询，不能将可见词相加代替页面总计。

| 页面 | 点击 前→本 | 曝光 前→本 | CTR 前→本 | 平均位置 前→本 |
| --- | ---: | ---: | ---: | ---: |
| `/guides/host-html-file-online` | 587→333（-43.3%） | 13,398→8,658 | 4.4%→3.8% | 6.3→8.4 |
| `/guides/upload-html-file` | 381→329（-13.6%） | 8,157→7,899 | 4.7%→4.2% | 6.1→7.4 |

- Host：654 个可见查询中，341 个两期都有曝光；固定以前期查询曝光加权，平均位置约 7.26→9.38，匹配查询曝光 7,326→4,996。支持“同词位置后退也是因素”，不能只归因于查询构成变化。例：`host html` 位置 6.7→8.3、点击 7→2；`html file hosting` 6.3→8.0、点击 5→1。也有位置改善而曝光减少的词，不能把曝光下降全部解释为排名或需求下降。
- Upload：400 个可见查询中，168 个两期都有曝光；同样固定权重的位置约 6.62→6.76，匹配曝光 3,672→3,358。核心 `upload html` 位置 4.5→4.4、点击 20→21，`html upload` 4.9→4.8、点击 15→20；更接近长尾/构成和 CTR 的混合变化，不能按整页平均位置认定核心词普遍掉位。
- 连续 56 日的 DAYS 表按 7 日汇总，与两期页面点击总计对得上。Host 在 10-26 当周开始明显减少，随后位置继续后退；Upload 当周点击和位置反而改善。由此不能把两页都归咎于 10-26 的共享流程改动。逐日位置按曝光加权的周近似值如下（未控制查询/国家/设备构成）：

| 周期 | Host 点击／曝光／位置 | Upload 点击／曝光／位置 |
| --- | ---: | ---: |
| 10-12～10-18 | 175／4,832／5.42 | 81／2,203／6.38 |
| 10-19～10-25 | 150／4,717／6.09 | 92／2,312／6.67 |
| 10-26～11-01 | 79／1,752／7.45 | 101／2,107／6.28 |
| 11-02～11-08 | 67／1,162／12.46 | 74／1,796／8.36 |
| 11-09～11-15 | 37／1,027／16.16 | 62／1,684／8.60 |

- 加权使用 GSC 已四舍五入的查询位置，只是近似诊断，并未控制国家/设备。可见查询点击 Host 217→117、Upload 167→126，明显不覆盖所有页面点击；不外推为全量归因百分比。上轮 Host 设备表与页面总计不一致，本轮不采纳该拆分作结论。
- 线上两页可访问，canonical、index 和 hreflang 正常。GSC 已保存的索引检查均为 Page is indexed、Googlebot smartphone、抓取成功、允许抓取与索引，Google-selected canonical 为自身；界面抓取时间 Host 11-17 01:05:58 AM、Upload 11-15 11:57:46 PM（界面时区未标注，不强转 UTC）。Host 的 Sitemaps 栏另显示 Temporary processing error，但已成功抓取且选中自身 canonical，尚不能据此判定下滑原因；Upload 正常列出 sitemap.xml。本地历史比对确认 10-26 的 `804195c` 未改这两页 title/meta/H1，`1fadd68` 的共享承接变化与之后数据同期发生，尚无证据证明其导致排名下滑。
- GSC 的一项 Deceptive pages 告警仍是独立待排查项，Sample URLs=N/A。安全类相关通知最近一封为 2026-09-17 Social engineering content detected，另有 06-11 Review successful 和 06-09 的历史告警；没有 10-26 新告警通知。这不能排除安全/质量信号的延迟影响，但不支持把它认定为这次下滑的直接触发原因；未执行安全复审、批量 noindex 或删除内容。

可复查：[Host 固定对比](https://search.google.com/search-console/performance/search-analytics?resource_id=sc-domain%3Apreviewship.com&start_date=20261019&end_date=20261115&compare_start_date=20260921&compare_end_date=20261018&page=%21https%3A%2F%2Fpreviewship.com%2Fguides%2Fhost-html-file-online&metrics=CLICKS%2CIMPRESSIONS%2CCTR%2CPOSITION)、[Upload 固定对比](https://search.google.com/search-console/performance/search-analytics?resource_id=sc-domain%3Apreviewship.com&start_date=20261019&end_date=20261115&compare_start_date=20260921&compare_end_date=20261018&page=%21https%3A%2F%2Fpreviewship.com%2Fguides%2Fupload-html-file&metrics=CLICKS%2CIMPRESSIONS%2CCTR%2CPOSITION)。外链数量、算法、竞品替代和搜索需求变化均不能由这些数字单独确认为根因。

### 已实施的最小修订

| 已核实问题 | 本地修订与边界 |
| --- | --- |
| 两页介绍支持粘贴，但已有主入口只打开文件模式 | 第一正文区复用现有链接渲染器，提供 Upload a saved HTML file 与 Paste HTML instead 两个明确入口，分别进入 file/upload-html 与 html/paste-html；保留语言和营销白名单，过滤 token、email、returnTo 等非营销参数 |
| Host 首段只列文件和 ZIP，与粘贴能力不完全一致 | 首段补齐粘贴完整 HTML，不改变 24 小时游客、3 天 Free 和有效 Pro 订阅的期限边界 |
| Upload 推荐步骤仍把项目名当必填，实际 /try 已可选 | 改为 Optionally enter a project name，与真实折叠输入一致 |
| 修订日期须反映真实修改且不能刷新译文 | 仅两页英文正文、工作流、TechArticle 和 sitemap lastmod 更新为 2026-11-17；其余页面和 14 个译文日期保持原样 |

原有 title/meta/H1、canonical/hreflang、重定向、索引策略、价格和 50/50 实验均保留。上述是明确的不一致修正，不宣称其是排名下滑的根因，也不宣称已提高转化。官方来源于本轮复核 [产品事实](https://previewship.com/facts) 与 [Vite 静态发布说明](https://vite.dev/guide/static-deploy.html)；后者仍要求先构建并部署静态输出。

本地验收：Node 24.22.1，Console 全量单测 361/361、受影响文件 ESLint、`INDEXNOW_ENABLED=false npm run build`（类型、SSG、SEO 校验）和 `git diff --check` 通过。独立检查 16 份 SSG 和 sitemap，仅两条英文 URL 的日期变化。浏览器确认 Upload 粘贴入口选中 HTML 并保留 UTM、过滤私密参数，Host 文件入口选中 File；开发服务将 API 指向本机不可用端口，未发生产埋点或发布请求。构建保留既有大 chunk 提示；线上效果待用户另行发布后观察。

### 发布、认领与付费的只读补数

数据快照为 2026-11-17 09:15:28 UTC，统计截止固定为当日 08:00 UTC。PostgreSQL 只读 REPEATABLE READ；提取 16,433 条相关事件、3,273 条相关部署、3,189 条相关项目、173 笔历史正额支付以及身份桥，明细只在本机内存计算，未保存真实身份明细。全历史首付共 79 位 CUSTOMER；这些是全站账本覆盖数，不是两页的获客成果。没有生产写入、回填或支付接口操作。

归因遵循现有唯一身份桥规则：直接 user_id 优先，其次唯一 acquisition→user，只有缺 acquisition 时才用唯一 anonymous→user，否则保留匿名/获客身份；排除内部账号及其桥、项目和部署。每个窗口每个去重身份只归到**首先触达的两条目标页之一**，两页互斥；这不是所有页面访问次数、全站首触或 GSC 点击归因。CTA、提交、READY 为落地后同一 24 小时内各自观测到的阶段覆盖，不强制每人经过前一阶段。

| 28 日阶段覆盖 | Host 前期 | Host 本期 | Upload 前期 | Upload 本期 |
| --- | ---: | ---: | ---: | ---: |
| 去重首目标页触达身份 | 821 | 453 | 451 | 432 |
| 24h 任意 CTA／触达 | 497/821（60.5%） | 258/453（57.0%） | 242/451（53.7%） | 197/432（45.6%） |
| 24h 提交／触达 | 421/821（51.3%） | 218/453（48.1%） | 217/451（48.1%） | 167/432（38.7%） |
| 24h READY／触达 | 414/821（50.4%） | 215/453（47.5%） | 211/451（46.8%） | 166/432（38.4%） |
| 包含 READY 事件时间回退的身份 | 32 | 17 | 13 | 13 |
| 带搜索站点 referer 的触达 | 699 | 366 | 407 | 350 |
| acquisition/anonymous 对多用户桥的触达 | 4 | 0 | 2 | 5 |

referer 仅按 Google/Bing/Yahoo/DuckDuckGo 识别，可能包含付费搜索；不能称自然搜索或与 GSC 点击直接相等。CTA 包含本站既有归一化的 cta_clicked，并非全部都是主发布按钮。READY 联合部署事实与保留的 SYSTEM 成功事件，排除 ROLLBACK/SUBSCRIPTION_RESTORE；现存部署使用真实 ready_at/created_at，避免迟到事件把旧部署算成新发布。已删除部署只能退回事件接收时间，24h 边界存在精度限制。相关成功集合 3,492 条中 232 条部署已删除、745 条缺少可归因的 SYSTEM 事件、UNKNOWN 来源为 0；这是相关集合的质量检查，不等于全站缺失事件或新增发布数。

另用既有 source_event_name/target/to/input_mode 对相同日期窗口做只读分类补查。下表为目标页上发生的**原始点击事件数**，不是前表互斥身份队列，也不是去重转化率，不可用它直接除以前表触达数：

| CTA 原始事件分类 | Host 前期 | Host 本期 | Upload 前期 | Upload 本期 |
| --- | ---: | ---: | ---: | ---: |
| 正文主发布 content_primary_cta_click | 459 | 232 | 227 | 178 |
| 正文去 /try 的 contextual 点击 | 0 | 0 | 0 | 0 |
| 公共主入口 public_primary_cta_click | 73 | 52 | 30 | 31 |
| 其余导航、文档、相关内容和页脚等 | 55 | 31 | 26 | 30 |
| 正文主发布中 file／未知模式 | 0／459 | 131／101 | 0／227 | 137／41 |

主发布点击本身也减少，Upload 并非只有文档/导航点击减少；仍不能证明粘贴入口缺失导致转化下降。历史模式字段覆盖不足，未知不能推断为 file 或没有粘贴需求；已记录的正文主 CTA 模式均为 file，未记录 html/markdown。本轮明确提供 file 与 paste 两个入口，可复用已有 contextual 事件观察实际选择，不追补或改写历史字段。

成熟对比只取两窗口**前 22 个日历日**：09-21～10-12 与 10-19～11-09。每个身份的注册、认领和首付都截止于同一个落地后第 7 天，避免近期身份观察不足或把各阶段串成更长窗口。认领匹配 24h 成功发布的任一项目，并要求先 READY 后认领。

| 成熟 22 日队列 | Host 前期 | Host 本期 | Upload 前期 | Upload 本期 |
| --- | ---: | ---: | ---: | ---: |
| 去重首目标页触达身份 | 628 | 410 | 367 | 366 |
| 24h READY／触达 | 316/628（50.3%） | 200/410（48.8%） | 176/367（48.0%） | 138/366（37.7%） |
| 7d 新注册／触达 | 85/628（13.5%） | 71/410（17.3%） | 54/367（14.7%） | 34/366（9.3%） |
| 观测到的 7d 认领／触达 | 58/628（9.2%） | 45/410（11.0%） | 24/367（6.5%） | 23/366（6.3%） |
| 7d 首付／触达 | 0/628 | 2/410 | 1/367 | 0/366 |
| READY 后首付／认领后首付身份 | 0／0 | 2／2 | 1／1 | 0／0 |
| USD 首付款账面金额 | 0.00 | 16.20 | 8.10 | 0.00 |

先在全历史正额支付中找每位 CUSTOMER 的首付，再判断是否落在触达后的七日，避免把续费算成获客。历史 subscriptions_backfill 参与“已经付过钱”的判断，其近似时间不用于精确七日首付。全部触达后首付、READY→首付、认领→首付分别先筛顺序资格、再按付款选择最早合格触达，不强制所有付费用户都必须先认领；本次可归因三笔恰好都满足 READY→认领→首付。前期一笔 $8.10 的 paid_at 来自 checkout.session.completed，以 session.created 近似，非精确收款完成时刻；本期两笔来自 invoice.paid。退款账本本次为 0 条；首付款金额是数据库记录的现金 cohort 指标，**不是 MRR、全部收入或 Stripe 逐笔外部对账结果**。

guest_claim_completed 不是耐久 outbox 事实，未看到事件不能证明未认领；唯一桥覆盖和已删除数据同样限制可归因范围。现有管理页 landing 维度 SQL 将 subscriptions 写为常量 0，因此不能用那个 0 代替实际付款；本次使用真实支付账本独立补数，没有顺手改造管理报表。

### 数据支持的决策与观察边界

- Host：主要损失是触达和搜索可见性；28 日触达 821→453、成功 414→215，READY/触达仅约下降 3 个百分点。优先继续追同词/国家排名变化；没有证据支持改价格、合并 URL 或更换主标题。
- Upload：触达 451→432 较稳定，但 READY/触达 46.8%→38.4%，成熟队列也从 48.0%→37.7%；任意 CTA 和提交覆盖同步下降。即使将前期所有包含事件时间回退的 13 个身份全部扣掉，前期保守下界仍为 198/451=43.9%，高于本期 38.4%，因此该单一统计因素不足以解释下降。转化承接值得优先观察，但来源构成也变化，不能证明某个组件导致。明确文件/粘贴入口及纠正可选项目名有可复现的不一致依据；其改善幅度需上线后验证。
- 成熟认领身份 Host 58→45、Upload 24→23，不能因为绝对数量少就断言认领流程损坏；付款仅三笔可归因首付，不足以做收入趋势、调价或投放 ROI 决策。
- 用户后续发布时记录实际时间，继续按同长度完整窗口和成熟七日观察。两条新正文入口沿既有 contextual CTA 记录，可按 to/input_mode/publish_intent 观察 file 与 paste，不需要新增事件体系。本轮共同正文同时影响现有 v4 两臂，后续应按实际发布时点分段，不能把发布前后样本当作完全不变的界面；50/50 分配和历史记录保持原样。未达到每臂样本门槛不决定全量放开页内上传。
