# 2.3.0 验证记录

## 本地独立验证

- 用隔离 PostgreSQL 与 Redis 从真实入口实测 CLI 浏览器授权、自动认领、套餐满额保留、凭证隔离以及注销。Console 凭证管理的空列表、仅 CLI、仅 Remote MCP、两类并存及撤销均通过。
- 实测两个 MCP 协议版的资源读取、二维码卡片、授权宿主链接和失败反馈。两份包安装后通过 CLI 和 stdio MCP 冒烟检查。
- 用合成目录部署 Worktree Arena，验证并排、焦点、视口切换和新窗口。会话脱敏检查使用合成 JSON 与 JSONL 样本。
- 后端受影响范围定向 23 项，包含实际 PostgreSQL 回归，全部通过。Console 跨仓契约及专项 6 项全部通过。CLI 13 项，MCP 5 项全部通过。
- Console 浏览器覆盖 6 路由、4 视口、8 语文档及两个非 UTC 时区。剪贴板正常写入和权限拒绝路径通过。
- 连接归还修复的定向回归 5 项全部通过。修复 JAR 在隔离 PostgreSQL 和 Redis 上通过真实健康、Console 匿名保护与两版 MCP 协议检查。

## 生产只读检查

- 后端滚动就绪，目标实例零重启。实际制品的连接归还修复类和 MCP 卡片均与通过终验的归档一致。
- 公网健康和公开标签接口可用，匿名控制台入口按预期拒绝。公开 OAuth 声明包含 CLI 受众。两个协议版均通过 Remote MCP 工具列表、资源列表及卡片读取。
- Console 新指南、API 参考和 sitemap 就绪。生产主包按 gzip 6 重压测量为 70,964 B。
- 修复上线后的观察窗口内，应用日志未见错误或内存异常，未见请求线程等待 Jedis 池连接。现有公开预览经网关正常返回。只读数据库核验确认最新迁移仍为 V55。本次生产核验未创建测试部署或合成业务数据。
- 新 CLI 发证、真实认领和套餐满额的生产自然流量留待上线观察。相关行为已在本地隔离真实进程验证。

## 公开包与目录

- 两个 npm 包的 `latest` 均为 `1.2.0`。验证了公开下载的 tarball、发行元数据和 SHA-512，归档内容与已校验的 CI 工件一致。[CLI](https://www.npmjs.com/package/previewship/v/1.2.0) · [stdio MCP](https://www.npmjs.com/package/previewship-mcp/v/1.2.0)
- 官方 MCP Registry 的 `1.2.0` 条目为 active，指向 npm 的 `previewship-mcp@1.2.0`，传输类型为 stdio。[Registry 条目](https://registry.modelcontextprotocol.io/v0/servers/io.github.blockdancez%2Fpreviewship/versions/1.2.0)
