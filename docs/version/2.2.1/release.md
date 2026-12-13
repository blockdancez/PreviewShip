# 2.2.1 发布与恢复

1. 维护者核对获准提交已在 `blockdancez/PreviewShip` 的 `main` 上。分别为 `previewship` 与 `previewship-mcp` 配置 npm Trusted Publisher，仓库使用上述原仓，工作流文件名为 `publish-npm.yml`。工作流使用 GitHub 托管运行器，未指定 environment。授权来自 npm 包侧绑定和 GitHub OIDC。[npm 配置说明](https://docs.npmjs.com/trusted-publishers/)
2. 在 Actions 手动选择 **Verify and publish CLI and MCP**。核对 main 的事件 SHA、两包版本 1.1.0 以及生成的 SHA-512 清单。构建 job 只读仓库。发布 job 在核验归档后申请 OIDC 身份。
3. 按本次授权选择开关。仅发布 npm 时先 CLI 后 MCP。仅同步 Registry 时先检查 npm 的两个精确版本与摘要。两者都开启时等待 npm 的发布结果可读，然后用经 Sigstore 校验的 mcp-publisher v1.8.23 同步目录。[Registry 发布说明](https://modelcontextprotocol.io/registry/github-actions)
4. 检查 npm 两个精确版本、`latest`、`dist.integrity` 和来源证明。核对目录条目的 `io.github.blockdancez/previewship`、`active`、版本 1.1.0 及关联 npm 包身份和版本。记录运行号、提交、摘要和核验时间。

| 发布 npm | 同步 Registry | 效果 |
| --- | --- | --- |
| 关 | 关 | 构建、装包验证和清单 |
| 开 | 关 | 校验两包，依次补发缺失版本 |
| 关 | 开 | 两包已可读且摘要一致时同步目录 |
| 开 | 开 | 发布两包后同步目录 |

失败后从同一批准提交重新运行。若同版已存在且摘要一致，工作流跳过该包。不同摘要或目录冲突需先调查。已发布版本不可替换，需要新的补丁版，或经单独批准调整 dist-tag。服务端回退应保留已接收新事件的数据表，并停用后续回收任务。
