# PreviewShip 2.1.0

2026-12-13 Wave 1（P0 商业化转化修复、英文 SEO/Showcase 治理与底层稳定性加固）已完成**后端与前端生产发布及线上只读终验**（3 项运维尾项及 1 项非阻塞前端水合差异按实记录并跟进）：

- **Backend（`origin/master` & `dev_2.1.0`）**：`69e18f2bd166a78961e97d8fec2741e225f6fd6d`（基于 `3857dd252ccfadae88066d0369a45f8d4fd31edf`，37 文件），已滚动上线生产并完成 6 步只读终验（`revision 176`，`1/1 Ready`、`0` 重启、Flyway `V48` `7ms` 成功、单项目交付包正式价格配置已加载）；
- **Console（`origin/main` & `origin/dev_2.1.0`）**：`b1bd2f19461335e84ce41530be95c28997a517d6`（基于 `36950478a1846056af6f5bcd6bf185025feab630`，83 路径，推送前全集 SHA-256 `f82f6a3719154896d318dab97800b04a9f4ad2c062a1eda6d308254683967216`），已合入 `origin/main` 并触发 Vercel Production 部署成功（GitHub Deployment `8507094711`），实测 12/12 精确 `HTTP 301`、7/7 多语言 Showcase `HTTP 200` 及主包在线 gzip `70,881 B` 全部通过；
- **Preview Gateway（`previewship-nginx`）**：已滚动升版至 `revision 17`（镜像标签 `prd_nginx_2026-12-13-12-40-00`，`1/1 Ready`、`0` 重启），实测 `X-Original-URI` / `$preview_directory_index` 与受保护密码预览 `HTTP/2 401` + `Cache-Control: private, no-store` 全绿；
- **公开根仓（`origin/main`）**：已同步修复 `cli/README.md` 的 `share-claude-code-chat` 命令参数（`-a codex` → `-a claude-code`）并归档本版本脱敏文档与上线实证。
- **如实记录的待收口运维/观察项**：集群网络策略执行开关当前为关闭态（需集群侧评估开启或主机层隔离）、`product_events` 物理表重组待低峰维护窗口执行，以及线上 `/showcase` 1 处非阻塞水合文本差异已交前端跟进。

## 核心变更范围

1. **单项目 `$3.90` 30 天交付包升级与转化断链修复**：
   - 将单项目 30 天通行证统一升级为「单项目交付包」（30 天保活 + 去品牌角标 + 单项目密码保护 + 单次上传上限放宽至 `50 MiB`），支持 0 项目/新建项目名延迟建壳无死路结账，过期与全额退款严格保持 `PASSWORD` 访问隔离绝不降级公开；`AccountType.INTERNAL` 在月付、年付、单项目三处结账入口均前置拦截 `403` 且零外部支付调用。
   - `/deploy` 改用懒加载页内解锁弹窗移除跨标签跳转；`/pricing` 四卡 CTA 全部落入桌面首屏；`/billing` 消除 0 项目置灰死按钮并对有效 Pro 隐藏单项目蓝卡；计费错误字典全量 8 语本地化，彻底消除结构化 4xx/5xx 中文原文泄漏与未知业务码状态码猜测。
2. **埋点补齐、英文 SEO 止血与首屏/Showcase 重建**：
   - 补齐 `ZIP_TOO_LARGE` 的 `upload_size_bytes`、`UNSUPPORTED_FILE` 的脱敏 `file_extension` 及 `needs_server_runtime` 白名单埋点（零文件名、路径或源码泄露）。
   - 修复 `HEAD /public/showcase/**` 返回 `401` 与 7 语 `/:locale/showcase/:itemId` 缺失 rewrite；清理 `robots.txt` 9 条应用路由冲突并补齐 `X-Robots-Tag: noindex, nofollow`；收敛 12 个英文 HTML 同义薄页为 3 个核心支柱页并配置精确 `HTTP 301` 重定向，刷新真实 `lastmod` 与 FAQ JSON-LD，严格保持 `v5` 34 路由分流逻辑零改动。
   - 首页去除冷开灰态阻塞并压缩移动端 Hero 使上传器进首屏，固定移动英文指南占位高度压降 `CLS < 0.05`；后端 Showcase 改为图头元数据探测 + 缓存 + `category=featured` 过滤，前端替换 12 个专业英文标杆并刷新 AI Agents 免 API Key 入口与配额表。
3. **预览网关、数据库与风控稳定性加固**：
   - 受保护密码预览与 `401/403` 响应补齐 `Cache-Control: private, no-store`，兼容新版预览网关 `X-Original-URI` / `$preview_directory_index`。
   - 新增 Flyway `V48` 收紧 `product_events` 表级 `autovacuum` 参数并补充默认关闭的 `>180` 天分批清理任务；内容风控针对 429/5xx 瞬断补齐有界退避切备重试；提供阻断云元数据地址的最小出向 `NetworkPolicy` 清单。

## 文档导航

- [实现与验证记录](verification.md)：三仓基线、自动化门禁、隔离环境与沙盒实测证据、未验证边界与限制。
- [配置、上线与回滚](release.md)：前置配置核对、严格发布顺序、上线后只读核验清单、观察点与一键回滚基线。
- [SQL 交付说明](sql/README.md)：Flyway `V48` 唯一正文引用与 `product_events` 在线重组前后的只读对账口径。
