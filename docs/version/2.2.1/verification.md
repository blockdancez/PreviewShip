# 2.2.1 公开制品验证

基线为 `fe83b5403f8557464632effe6f9cd51194edf65f`。本次复核的包源码和锁文件来自该提交。工作流每次运行都会把事件提交 SHA、工具和制品的 SHA-512 写入同一次运行的清单。

| tarball | 本机 Node 22.16.0 实际装包制品的 SHA-512（十六进制） |
| --- | --- |
| `previewship-1.1.0.tgz` | `b150cae58825953e98cde0961fe8a4dd2f307ced21eda57de4983daec802f614ee13474acc52d7572339383dcc0afff8a3270d4c8caf8f782974070e74d42d43` |
| `previewship-mcp-1.1.0.tgz` | `b5cf1970b8c8417a3d6416809de3cb2f4b45d108e75cf56f93a4f181a53592141d04ecd4547ec326c70dec889252897520e5627f526b67bd45f9e970b2a533d0` |

本机用 与 workflow 一致的 Node 22.16.0、npm 11.5.1 依次执行两个包的 `npm ci`、`npm run typecheck`、`npm run build`、`npm test`、`npm pack --json`。以离线依赖缓存构建，CLI 先于 MCP，以便 MCP 取得同次编译的转换器。检查实际归档中的名称、版本、入口、转换器清单、文件路径和常见凭据标记。

在空目录安装上述两个归档后运行 `python3 mcp/scripts/verify-installed.py <安装目录>/node_modules/.bin`。实测覆盖 CLI、stdio MCP、ZIP、JSX/TSX、游客查询和项目改名响应。Node 22.16.0 / npm 11.5.1 另在断网容器内完成两个归档的 publish dry-run。

actionlint 1.7.7 的工作流检查通过。四开关演练从候选 YAML 读取实际发布步骤，以内存替身处理 npm、Registry 查询与发布命令。四种开关均按预期分流。CLI 成功后注入 MCP 发布失败，重跑只补 MCP 和目录。同版同摘要跳过，摘要或目录身份冲突、401、403、503 均使步骤失败。

GitHub 托管执行、npm OIDC 来源证明和官方目录可读状态需在获准发布后验证。
