# PreviewShip 2.5.0

PreviewShip 2.5.0 正式上线 Pro 专属可选极简无品牌短域名（`*.pvsh.net`），覆盖后端数据模型与权限策略、预览网关四态路由与防滥用闭环、Console 无框后缀切换器与转化体验、8 语单一事实源文档以及 CLI 域名白名单。

- **Pro 专属极简短域名（`*.pvsh.net`）**：
  - 后端新增 Flyway `V56__add_project_preview_domain.sql`（为 `projects` 表新增默认值为 `previewship.net` 的 `preview_domain` 列并约束合法域名白名单），存量项目链接保持不变、无需手工数据订正。
  - 新项目默认使用 `*.previewship.net`；活跃 Pro（月付 / 年付）与受控全权限账号可在部署与项目详情中一键切换至 `*.pvsh.net`，仅改域名时零磁盘目录搬迁；游客、Free 与 `$3.90` 单项目交付包保持使用 `*.previewship.net`。
  - 扩展 `PATCH /console/projects/{id}/slug`、`PATCH /v1/projects/{id}/slug`、`POST /console/deployments` 与 `POST /v1/deployments` 契约，支持可选 `previewDomain` 参数并在项目与部署响应中透出 `previewDomain`、`effectivePreviewDomain` 与 `shortDomainUnlocked`。
- **预览网关四态防滥用与不断链体验**：
  - 未开通或未切换 `pvsh.net` 的项目直接访问 `https://<slug>.pvsh.net` 统一返回 `404`（含 `cache-control: private, no-store`），防止绕过权益白嫖短域名。
  - 已切换至 `pvsh.net` 的活跃项目访问 `https://<slug>.pvsh.net` 直接呈现纯净无品牌页面（跳过 `review.previewship.net` 审阅外框）；访问旧 `https://<slug>.previewship.net` 链路自动 `302` 跳转至 `*.pvsh.net`，保证老链接不断链。
  - 付费 Pro 订阅过期后（受控全权限账号除外），系统保留数据库历史偏好且访问旧 `*.pvsh.net` 自动 `302` 跳回 `*.previewship.net` 不断链；续订后自动恢复短域名。
  - 同步升级密码保护页动态 Host 渲染、CORS 白名单、诊断目标解析、安全滥用举报链接识别与 `referrer` 脱敏收敛（统一收敛为 `https://preview.pvsh.net`）。
- **Console 交互体验、8 语事实源与 CLI 同步**：
  - 在已登录 `/deploy`、部署成功页与 `/projects` 详情抽屉三处提供轻量无框 `.previewship.net` / `.pvsh.net` 后缀切换器；Free 与 `$3.90` 用户可实时预览 `https://<slug>.pvsh.net` 效果并触发轻量升级 Pro 引导；同步下线已完成的短域名微调研入口。
  - 更新单一产品事实源及 8 语（`en / zh-CN / zh-TW / ja / ko / es / pt / fr`）首页定价区、`/pricing`、`/billing`、`/docs`、`/facts`、`/pricing.md`、`/llms.txt` 与 `/llms-full.txt`，严守原有日/月部署配额（`20 / 100 / 200` 日限、`100 / 1,000 / 2,000` 月限）与定价（`$3.90 / $8.10 / $75.60`）口径不变。
  - `/terms#abuse` 补充覆盖 `*.pvsh.net` 滥用举报与 `abuse@pvsh.net` / `security@pvsh.net` 联系渠道；`https://pvsh.net/.well-known/security.txt` 通过 `301` 跳转至统一 `security.txt`（HTTP 200 `text/plain`）。
  - 同步更新仓库内 CLI `arena` URL 校验白名单以支持 `https://*.pvsh.net`（本次无 npm 或编辑器扩展发版）。

详细的 [上线与回滚说明](release.md) 和 [验证记录](verification.md) 可供复核。
