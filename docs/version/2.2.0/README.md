# 2.2.0 · Wave 2（P1）离线 TSX、审阅模式、轻编辑与远程/stdio MCP

2026-12-13 Wave 2 已完成三仓本地终验并合入主干，待生产后端与预览网关滚动发布后执行线上只读终验：

- **Backend（`master` & `dev_2.2.0`）**：`83a4604b6ba382e60d358baaa147e29bc6eacd1b`（基线 `69e18f2bd166a78961e97d8fec2741e225f6fd6d`，71 文件），新增 Flyway `V49`–`V54`、审阅模式与网关模板/审阅壳、轻编辑与项目改名 API、远程 MCP 与 OAuth PKCE/PAT；三项功能开关默认关闭；
- **Console（`main` & `dev_2.2.0`）**：`b84ed217efb04383ec1d4031fb783c07d5bb3ccd`（基线 `b1bd2f19461335e84ce41530be95c28997a517d6`），集成客户端离线 TSX 编译、审阅分享交互、轻编辑与幂等恢复、6 个英文增长工具/指南页及 `/.well-known/security.txt`；
- **公开根仓（`main` & `dev_2.2.0`）**：基线 `65389933a5e56ec886aff455bd478661db72f018`，共享编译件标识为 `2.2.0`，CLI 与 stdio MCP 本地候选包均为 `1.1.0`（npm 与 MCP Registry 待线上稳定后另行授权发布）。

## 文档导航

- [实现与验证记录](verification.md)：三仓提交基线、Node 22 `495/495` 跨仓回归、隔离容器与端到端联测证据、未验证边界。
- [配置、上线与回滚](release.md)：上线前置检查、分步发布顺序、6 步线上只读核验清单与一键回滚基线。

## CLI、stdio MCP 与离线组件规格

| 入口 | 行为与边界 |
| --- | --- |
| Web | 从同源静态目录按需导入 `browser.mjs` 的 `bundleArtifact({source,format,locale?},{signal?})`。每次调用建立独立 Worker，取消时终止，30 秒超时返回 `COMPILER_UNAVAILABLE`。Console 负责沙盒、文案与部署。 |
| CLI | 省略路径依序检测 `dist`、`build`、`out`、`.output/public`，其次检查当前静态根。显式路径沿用原有上传与认证，并支持默认导出的单文件 JSX/TSX。稳定目录与项目名复用游客会话。 |
| stdio MCP | `deploy_preview` 接受非空的 path、htmlContent、markdownContent、tsxContent 四选一。匿名内联输入可用显式项目名在同一工作目录更新。部署状态、认领和额度沿用原接口。改名调用 `PATCH /v1/projects/{id}/slug`，服务端校验所有者、Slug 与权益。 |
| 单次转换 | 独立目录中的 `node convert.mjs` 从 stdin 读取一份 UTF-8 JSON，从 stdout 返回一份 JSON。源上限 1 MiB，JSON 信封上限 2 MiB。Node 与浏览器使用同一份无文件系统 WASM、解析器、样式和运行库。 |

Web 复制 `cli/dist/artifact/browser/` 整目录。Node 复制 `cli/dist/artifact/` 整目录，运行需要 Node 20+，目录内含所有编译依赖。`files` 为相对文件名到 UTF-8 字符串的映射，`bytes` 为四文件实际 UTF-8 字节之和。React、React DOM、Lucide React 和 Recharts 使用锁定版本；Tailwind 预生成基础完整类名。自定义类、动态拼接或其他依赖需用户先在本地导出静态文件。源码错误以 `UNSUPPORTED_IMPORT`、`TSX_SYNTAX`、`MISSING_DEFAULT_EXPORT` 区分。用户逻辑在可读的 `app.js` 中，与固定运行库一起进入原有审核。

| SHA-256 | 文件 |
| --- | --- |
| `deb90199ee66b57bbc3490d09a425a1b7355f25b8768398031d07505f0f839e9` | `cli/dist/artifact/browser/manifest.json` |
| `06c25f5368da5ae137052ded92eefd074f37fcd467245a816004d045c8fcc8a2` | `cli/dist/artifact/manifest.json` |

### 本地复验

1. 依次在 `cli/`、`mcp/` 运行 `npm ci --ignore-scripts`、`npm run typecheck`、`npm run build`、`npm test`、`npm pack --dry-run`。固定根仓构建脚本生成清单和完整第三方许可。依赖缓存齐全时可用 `npm ci --offline --ignore-scripts`。
2. 在仓库根运行 `python3 cli/scripts/verify-artifact-browser.py`，需要本机 Python Playwright 与 Chrome。自建图表夹具在 Chromium 158 与 Node 20.19.5 中输出逐字节相同的 1,679,884 B，断外链后点击计数、图标、柱图、内边距通过，外部请求及页面异常为零。
3. 在本机 Docker 缓存 Containerfile 指定的 Node 基础镜像，运行 `python3 cli/scripts/verify-artifact-container.py`。无网络、无卷、只读、非 root、空进程环境、1 CPU、384 MiB、32 PID 下，成功和诊断夹具通过。输入迟迟未结束时，宿主在 2 秒后终止并回收进程。
4. 将两个 `npm pack` tarball 安装到新的本机临时目录，在根仓运行 `python3 mcp/scripts/verify-installed.py <临时目录>/node_modules/.bin`。验证实际 ZIP 与 stdio 进程，后端使用回环夹具。Registry 仅保留 stdio 描述，按清单声明的官方 JSON Schema 校验。

### 发布交接

实际后端审核、归因落库、远程 Token/OAuth 和主流客户端属于跨仓联验。npm、Registry 与托管服务均待发布授权。发布顺序为兼容后端和网关、Console、CLI、stdio MCP、Registry；回退时先关闭新入口，按依赖逆序恢复。临时容器与 npm 安装记录留在本机验证环境。

编译器参数、类名规则、stdio 消息边界与 Registry 元数据分别依据第一方文档核验。[esbuild 浏览器 API](https://esbuild.github.io/api/#browser) · [Tailwind 类名检测](https://tailwindcss.com/docs/detecting-classes-in-source-files) · [MCP stdio](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio) · [Registry Schema](https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json)
