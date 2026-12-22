# 2.5.0 验证记录

## 本地独立验证

- **后端单元测试与打包**：覆盖 Flyway `V56` 迁移幂等与约束、域名白名单与受控权限策略、四态网关鉴权矩阵（未开通 `404` 不跳转、活跃短域旧域 `302`、退订后旧短域 `302` 回主域、开放重定向拦截）、仅改域名零磁盘搬迁、动态密码挑战页、滥用举报链接识别与安全耦合点；后端全量单元测试（`1,419` 项运行、零失败零错误）与生产打包均通过。
- **预览网关真实配置校验**：在独立 Nginx 容器中验证 `nginx -t` 语法通过，并完成 8 组 HTTP 闭环场景测试（裸域跳转、未授权子域 `404`、活跃短域与旧域 `302` 保留路径查询串且带 `Cache-Control: private, no-store`、退订回落 `302`、非法目标防开放重定向拦截、滚动兼容与直出渲染）全部通过。
- **Console 静态检查、单元测试与首屏体积**：`tsc --noEmit`、`eslint`、审阅壳构建、生产静态构建、全量公开 SEO 与站点地图门禁校验以及核心/新增/跨仓接口单测全部通过；生产主入口包 `assets/main-B2UzsxXG.js` 经 `gzip -6 -n` 压缩为 `71,226 B`（`69.56 KiB`），满足 `<= 75 KB` 体积基线。
- **多视口多身份实机校验**：在桌面端（`1440×900`）与移动端（`390×844`、`320×568`）及英文、简体中文、法文环境下验证全权限直通、Pro 一键切域、Free / `$3.90` 所见即所得预览与 Pro 升级引导、退订回落提示、Portal 二维码刷新、首页与定价页 4 列对齐及 `/terms#abuse` 合规文案，零控制台报错、零水合异常、零横向溢出。
- **CLI 单元测试**：`cli` 类型检查、构建与 `arena` 白名单及防绕过单测（`14/14`）全部通过。

## 生产只读检查

- **后端与预览网关健康检查**：双生产工作负载滚动发布均已就绪，实例运行稳定、零重启，近期日志零错误；公网 `/probes/readiness`、`/probes/liveness` 与 `/health` 全部返回 HTTP 200 正常状态。
- **Console 生产生效与核心路由**：线上主入口脚本已切换为 `assets/main-B2UzsxXG.js`（HTTP 200，压缩体积 `71,226 B`，与冻结构建产物 SHA-256 字节级一致）；`/`、`/zh-cn/`、`/pricing`、`/fr/pricing`、`/try`、`/showcase`、`/docs`、`/facts`、`/terms`、`/pricing.md` 与 `/llms-full.txt` 全部返回 HTTP 200。
- **内容真源与合规核验**：首页、定价页、文档与机器可读摘要均已生效展示 `pvsh.net` 短域名卖点，原有配额（`20 / 100 / 200` 日限）与定价（`$3.90 / $8.10 / $75.60`、`50 Mo / 80 Mo`）无回归；`/terms#abuse` 已包含 `*.pvsh.net` 及 `abuse@pvsh.net` / `security@pvsh.net`。
- **`pvsh.net` 公网边界验证**：
  - `https://pvsh.net/` 返回 HTTP `301` 跳转至 `https://previewship.com/`；
  - `https://pvsh.net/.well-known/security.txt` 返回 HTTP `301` 跳转至 `https://previewship.com/.well-known/security.txt` 并最终返回 HTTP `200`（`text/plain; charset=utf-8`）；
  - 未授权/不存在子域 `https://nonexistent-probe-250.pvsh.net/` 返回 HTTP `404` 且响应头包含 `cache-control: private, no-store`。
- 本次生产终验全程严格只读，未对生产数据库执行写操作，未创建测试部署或合成业务数据。
