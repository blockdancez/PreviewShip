# 2.3.0 上线与回滚

## 顺序与配置

1. 先发布后端。等待健康检查和公开 OAuth、MCP 发现接口通过，再发布 Console。
2. 检查生产文档、新指南和 API 参考。
3. 推送公开根仓后手动运行 `publish-npm.yml`，构建并核对两份 npm 归档。CI 认证失败后，本版以包维护者账号发布同一批已校验归档。npm 公开读回确认完整性后，由 GitHub Actions 同步官方 MCP Registry。

本版本无需新数据库迁移，沿用既有 MCP 发证、预览存储和预览网关路由。

## 回滚

| 组件 | 恢复基线 |
| --- | --- |
| 后端 | 按影响范围恢复上一稳定镜像。恢复到 2.3.0 首发镜像后仍需跟进 Redis 连接修复。数据库结构沿用既有迁移。 |
| 预览网关 | 本次流水线重建了网关镜像，继续使用相同的网关源码和配置。回滚时可恢复上一镜像。 |
| Console | 上一成功的生产部署。 |
| npm | 发布前两包的 `latest` 均为 `1.1.0`。必要时经发布授权恢复该标签，并提示指定版本安装的用户。 |
| MCP Registry | 发布前可用条目为 `1.1.0`。核对目录状态，并按发布负责人决定处理新条目。 |

排查跨端问题时先停止后续发布。上一后端缺少新的 CLI 浏览器授权能力，回滚时同步观察 Console 与 CLI 入口是否需要回退。

本次 npm 包由维护者发布，未附 GitHub Actions 的 npm provenance。[CI 工件校验与发布尝试](https://github.com/blockdancez/PreviewShip/actions/runs/49761457995) · [Registry 同步运行](https://github.com/blockdancez/PreviewShip/actions/runs/49773238426)
