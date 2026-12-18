# 2.4.0 验证记录

## 本地独立验证

- **后端验证**：覆盖单项目交付包统计与退款净额拆分、身份隔离、按币种汇总，以及 `524,288` UTF-8 字节在线微调读写放行与 `524,289` 字节超限拦截（`413`）边界测试；后端全量单元测试（`1,393` 项运行、零失败零错误）与生产打包均通过。
- **Console 静态检查与单元测试**：静态类型检查（`tsc --noEmit`）、代码规范检查（`lint`）、审阅壳构建、生产静态构建、全量公开 SEO 与站点地图门禁校验及核心/新增单元测试全部通过。
- **首屏主包体积**：生产主入口包 `assets/main-BdgJ5jol.js` 经 `gzip -6 -n` 压缩为 `71,206 B`（`69.54 KiB`），满足 `<= 75 KB` 体积基线；可视化改字面板与订阅管理分流弹窗均按需懒加载拆包。
- **多视口与多语言实机核验**：覆盖桌面端（`1440×900`）与移动端（`390×844`）及英文、简体中文、法文等主要语言环境，验证首页角标回流引导、免注册 `$3.90` 快捷解锁、Showcase 前 6 席互动样板、`/deploy` 重复文件匹配与原位改网址、可视化改字零脚本沙盒防 XSS、仪表盘访问统计及订阅管理轻弹窗全流程，零控制台报错、零水合异常、零横向溢出。

## 生产只读检查

- **后端健康检查**：新实例启动后零重启，日志无错误与异常；公网 `/probes/readiness`、`/probes/liveness` 与 `/health`（数据库、预览存储、缓存及外部发布依赖）全部返回 HTTP 200 正常状态。
- **Console 生产生效与核心页面**：线上主入口脚本已切换为 `assets/main-BdgJ5jol.js`（HTTP 200，压缩体积 `71,206 B`）；`/`、`/try`、`/showcase`、`/pricing`、`/fr/pricing`、`/zh-cn/` 均返回 HTTP 200，套餐配额（`20 / 100 / 200` 日限）与价格（`$3.90 / $8.10 / $75.60`）保持真源一致。
- **样板资产验证**：6 套新增可交互样板 HTML 与 6 张配套 SVG 封面全部返回 HTTP 200，`/showcase` 页面已完整呈现前 6 席新样板：
  - `/showcase-demos/classroom-science-quiz.html` 与对应封面 SVG
  - `/showcase-demos/executive-client-business-case.html` 与对应封面 SVG
  - `/showcase-demos/creative-consultant-portfolio.html` 与对应封面 SVG
  - `/showcase-demos/wedding-event-invitation.html` 与对应封面 SVG
  - `/showcase-demos/clinic-operations-kpi-report.html` 与对应封面 SVG
  - `/showcase-demos/kyoto-group-travel-guide.html` 与对应封面 SVG
- **新增 SEO 路由与站点地图**：
  - `/guides/share-gemini-canvas-html`、`/use-cases/interactive-classroom-quizzes`、`/use-cases/interactive-client-proposals` 均返回 HTTP 200 且包含准确标题与自引用 `canonical`；
  - `sitemap.xml`（HTTP 200）已收录上述 3 条英文路由，且无未授权的多语薄内容变体；`llms-full.txt` 已同步收录新指南与当前套餐配额。
- 本次生产终验全程严格只读，未对生产数据库执行写操作，未创建测试部署或合成业务数据。
