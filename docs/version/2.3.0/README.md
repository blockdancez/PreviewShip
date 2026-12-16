# PreviewShip 2.3.0

PreviewShip 2.3.0 改善从编码工具发布和认领预览的流程。CLI 与本地 MCP 的配套版本均为 `1.2.0`。

- CLI 支持浏览器授权与当前目录游客预览自动认领。项目数满额时保留原认领链接，用户可以稍后重试。
- CLI 可按 Git worktree 命名并在 GitHub PR 分享预览链接。认领链接只保留在当前 CLI 输出。
- `previewship arena` 把多个 PreviewShip 托管版本汇总为一个可切换视口的对比页。
- Remote 和 stdio MCP 提供离线二维码、预览、复制及认领卡片。纯文本结果也保留游客认领链接。
- 新增 ADE 接入矩阵、两篇英文实战指南，以及 Antigravity 会话脱敏分享技能。
- 后端健康检查会在检查完成后归还 Redis 连接，保护控制台和 Remote MCP 共用的连接池。

数据库没有新增迁移。详细的 [上线与回滚说明](release.md) 和 [验证记录](verification.md) 可供复核。
