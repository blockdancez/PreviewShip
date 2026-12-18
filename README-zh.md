# PreviewShip

> 从编辑器、终端、AI 智能体或浏览器部署 React/Vue/Vite/Next 构建产物、HTML、Markdown 和 PDF 文档，并获得固定预览链接。

PreviewShip 是面向开发者和 AI 辅助开发工作流的前端预览部署平台。你可以上传 `dist`、`build`、`out`、`public` 等浏览器可直接打开的构建产物，发布单个 HTML、Markdown 或 PDF 文件，粘贴 AI 生成的 HTML，或让 AI 编程智能体部署静态产物并返回可分享的 PreviewShip URL。

PreviewShip 不是源码构建平台。React、Vue、Vite、Next、Astro、Svelte、Angular、Nuxt 等项目需要先 build，再部署包含 `index.html` 的静态输出目录或 zip；单个 HTML、Markdown 和 PDF 文件可以直接发布。

## 如何描述 PreviewShip

用于 npm、GitHub、VS Code Marketplace、Open VSX、MCP 目录和 AI 工具目录时，可以使用这句：

> PreviewShip 可以通过 CLI、VS Code/Cursor、MCP 智能体和浏览器上传，在线发布 HTML、托管 HTML 文件，并把 React/Vue/Vite/Next 构建产物、Markdown 和 AI 生成静态页面部署成固定预览链接。

## 核心能力

- **VS Code / Cursor 扩展**：一键打包 workspace → 上传 → 部署 → 拿到预览链接
- **CLI**（`npx previewship deploy`）：免 Key 24h 秒发、`npx previewship login` 浏览器 PKCE 一键登录自动认领、`--worktree` 分支隔离命名、`--gh-pr` PR 回帖与 `previewship arena` 多分支赛马对比
- **MCP Server**（`previewship-mcp` / `https://api.previewship.com/mcp`）：支持 MCP Apps `ui://previewship/deploy-card` 离线扫码与认领卡片，适配 Antigravity、Orca、T3Code、Claude Code、Cursor、Windsurf 等智能体
- **CLI/MCP 项目管理**：支持项目列表、删除项目、公开/密码访问切换、版本历史、回滚、过期链接重新部署和部署记录查询
- **Agent Skills 与原生插件**（`npx skills add ...` / `plugins/previewship/`）：提供跨 ADE 通用 `previewship` 技能、Antigravity 原生插件包，以及 `share-antigravity-session`、`share-codex-chat`、`share-claude-code-chat` 脱敏会话分享技能
- **Web 控制台**：拖拽上传 zip 部署、管理 API Keys、查看用量与部署历史、订阅 Pro
- **后端 API**：鉴权、配额控制（日/月）、并发限制、Stripe 订阅同步
- **异步 Worker**：Redis Streams 队列消费、Vercel API 调用、并发信号量

## 部署方式

| 方式 | 命令 / 操作 | 适用场景 |
|------|------------|---------|
| VS Code / Cursor 扩展 | 命令面板 → `PreviewShip: Deploy` | 编辑器内一键部署构建目录或 HTML/Markdown/PDF |
| CLI | `npx previewship deploy ./dist`、`--worktree --gh-pr`、`previewship arena` | 免 Key 24h 预览、多 Worktree 赛马对比、PR 回帖、浏览器 PKCE 登录认领 |
| MCP Server | `https://api.previewship.com/mcp` 或 `npx -y previewship-mcp` | Google Antigravity / Orca / T3Code / Claude Code / Cursor / Windsurf（支持 `ui://` 离线扫码卡） |
| Agent Skill | `previewship`、`share-antigravity-session`、`share-codex-chat`、`share-claude-code-chat` | 通用 ADE 一键部署与脱敏会话/Artifact 分享 |
| 控制台上传 | 拖拽 zip 到网页 | 零工具依赖 |

## CLI 匿名预览

未配置 API Key 时，可以先部署一份保留 24 小时的公开预览：

```bash
npx previewship deploy ./examples/hello-previewship
```

将输出中的 Preview URL 发给评审者。Claim URL 用于认领项目，请自行保管。在 CI 中加上 `--require-auth`，可让缺少 API Key 的部署以退出码 2 结束。

## 支持的输入

| 输入 | 是否支持 | 说明 |
|------|----------|------|
| React/Vue/Vite/Svelte/Astro 构建产物 | 支持 | 部署 `dist`、`build`、`out`、`public` 或包含 `index.html` 的 zip |
| Next.js 静态导出 | 支持 | 部署导出的静态目录 |
| 单个 `.html` 文件 | 支持 | 自动作为 `index.html` 发布 |
| Markdown `.md` / `.markdown` 文件 | 支持 | 通过生成的 Markdown viewer 发布 |
| PDF `.pdf` 文件 | 支持 | 使用浏览器原生 PDF 阅读器全屏打开；缩放、搜索、打印和下载取决于浏览器支持 |
| 包含 `package.json`、`src/`、`node_modules` 的源码目录 | 不支持 | 请先 build，再部署生成的静态产物 |

PDF 入口选择会保持现有站点行为：HTML 优先于 Markdown，Markdown 优先于 PDF。只有一个 PDF 时会自动生成全屏入口；如果压缩包内有多个 PDF 且没有 HTML 或 Markdown，请把根入口命名为 `index.pdf`，或只上传一个 PDF。

## 发布工作流

- [上传 HTML、ZIP 或构建产物](https://previewship.com/guides/upload-html-file)
- [分享 Claude HTML artifacts](https://previewship.com/guides/share-claude-html-artifacts)
- [发布 AI 生成的 HTML](https://previewship.com/guides/publish-ai-generated-html)
- [上传并分享 PDF](https://previewship.com/guides/upload-pdf-online)
- [预览托管与生产托管的区别](https://previewship.com/guides/free-static-website-hosting)
- [Netlify Drop 替代方案](https://previewship.com/compare/previewship-vs-netlify-drop)
- [分享 Codex 会话](https://previewship.com/docs/share-codex-chat)
- [分享 Claude Code 会话](https://previewship.com/docs/share-claude-code-chat)

## 套餐

| 项目 | Free | Pro（月付） | Pro（年付） |
|------|-----:|----------:|----------:|
| 价格 | $0 | $8.10/月默认优惠价（原 $9/月） | $75.60/年默认优惠价（原 $84/年，约 $6.30/月） |
| 项目数 | 1 | 20 | 40 |
| 每日部署 | 20 | 100 | 200 |
| 每月部署 | 100 | 1,000 | 2,000 |
| 并发部署 | 1 | 3 | 3 |
| 单次上传上限 | 15 MB | 50 MB | 80 MB |
| 月度上传总量 | 200 MB | 2 GB | 4 GB |
| 托管方式 | 3 天后过期 | 订阅有效期间持续托管 | 订阅有效期间持续托管 |
| 当前托管保障 | 3 天 | 1 个月，续订自动延长 | 12 个月，续订自动延长 |
| PreviewShip 水印 | 显示 | 移除 | 移除 |
| 每项目保留部署 | 3 | 10 | 40 |
| 项目密码访问 | 不支持 | 支持 | 支持 |
| 公开/密码访问切换 | 仅公开 | 支持 | 支持 |
| 部署历史可见 | 7 天 | 7 天 | 7 天 |
| 构建日志可见 | 7 天 | 30 天 | 180 天 |
| API Key | 1 个 | 1 个 | 1 个 |

Free 默认启用（1 个常驻项目 / 15 MB），免 Key 游客预览支持 24 小时临时直发与一键认领；另支持 `$3.90` 单项目 30 天交付包，以及 `$8.10/月` Pro（20 个项目 / 50 MB / 密码保护与审阅反馈）。Pro 仅在 Stripe subscription `active` 时提供新的商业权益。现有网站在已付账期结束后还有 3 天托管宽限；有效订阅续费后自动延长，无需重新部署。不提供 trial。Stripe Price 保留原价 $9/月、$84/年，Checkout 自动应用符合条件的优惠：默认新用户 10% off forever；BR/PT 葡语投放与流失/犹豫触发场景使用限时 40% 优惠；符合 legacy 资格的老月付用户升级年付时继续获得 40% off forever。

## 技术栈

| 层 | 技术 |
|----|------|
| Backend | Java 21 / Spring Boot 3.x / Maven |
| 数据 | PostgreSQL + Redis |
| 鉴权 | 插件/CLI 端 API Key / 控制台 Session + CSRF |
| 队列 | Redis Streams |
| 部署 | Vercel REST API |
| 支付 | Stripe（Checkout + Webhook） |
| Console | Vite 6 + React 19 + TypeScript + Tailwind CSS 4 + i18next（8 语言） |
| CLI | TypeScript / Node.js（npm: `previewship`） |
| MCP Server | TypeScript / MCP SDK（npm: `previewship-mcp`） |
| Extension | TypeScript / VS Code Extension API |
| Agent Skills | Agent Skills / Codex（`skills/share-codex-chat`、`skills/share-claude-code-chat`） |
| 基础设施 | 阿里云 ACK（K8s） |

## 项目结构

```
previewship/
├── docs/                    # 产品与技术文档
│   ├── prd.md               # 产品需求文档
│   ├── api.md               # HTTP API 契约
│   ├── queue.md             # Redis Streams 消息契约
│   ├── billing.md           # Stripe 计费说明
│   ├── operations.md        # 运营手册
│   └── glossary.md          # 名词解释
├── backend/                 # Java / Spring Boot（API + Worker）
│   ├── pom.xml
│   └── src/
│       ├── main/java/com/previewship/
│       │   ├── config/      # Spring 配置
│       │   ├── web/         # Controller（plugin / console / stripe）
│       │   ├── service/     # 业务服务
│       │   ├── domain/      # 领域对象与枚举
│       │   ├── repo/        # JPA Repository
│       │   ├── integrations/# Vercel / Redis Streams / 并发控制
│       │   └── worker/      # 异步部署执行器
│       └── main/resources/
│           ├── application.yml
│           └── db/migration/ # Flyway
├── console/                 # 前端控制台（Vite + React + i18n 8 语言）
├── cli/                     # CLI 工具（npm: previewship）
├── mcp/                     # MCP Server（npm: previewship-mcp）
├── extension/               # VS Code / Cursor 扩展
├── skills/                  # Agent Skills（如 share-codex-chat、share-claude-code-chat）
└── scripts/                 # 本地开发辅助脚本
```

## Agent Skills 与 ADE 插件

PreviewShip 提供跨 ADE 通用技能与脱敏会话分享技能，支持 **Orca、T3Code、Google Antigravity、Conductor、Superset、Claude Code、OpenAI Codex、Cursor、OpenCode**。全部技能均支持**免 API Key 24h 游客直发**，随时可通过 `npx previewship login` 浏览器 PKCE 一键登录并自动认领当前目录活跃预览。

### 安装跨 ADE 通用技能（`previewship`）

```bash
npx skills add blockdancez/PreviewShip --skill previewship -g --yes
```

Google Antigravity 用户还可直接使用仓库内置原生插件包 [`plugins/previewship/`](plugins/previewship/)（含 `https://api.previewship.com/mcp`、`previewship` 与 `share-antigravity-session`）。

### 安装 Share Antigravity Session

```bash
npx skills add blockdancez/PreviewShip --skill share-antigravity-session -g --yes
```

导出 Antigravity `brain/<id>/` 中的可视 Markdown Artifacts（`plan.md`、`walkthrough.md`）与 `transcript.jsonl` 可见对话，自动剥离系统提示词、隐藏思考链、工具原始环境变量与密钥串后部署为独立 HTML 预览。

### 安装 Share Codex Chat

全局安装：

```bash
npx skills add blockdancez/PreviewShip --skill share-codex-chat -a codex -g --yes
```

局部安装，在项目根目录执行：

```bash
npx skills add blockdancez/PreviewShip --skill share-codex-chat -a codex --yes
```

安装后在 Codex 中引用：

```text
$share-codex-chat 分享当前 Codex 对话
```

该 skill 会还原可见 Codex UI，包括用户气泡、助手回复、上传图片缩略图、插件引用、折叠处理详情、文件卡片和变更卡片；同时过滤隐藏系统/开发者上下文、工具日志、API Key 和完整 skill XML。

### 安装 Share Claude Code Chat

全局安装：

```bash
npx skills add blockdancez/PreviewShip --skill share-claude-code-chat -a claude-code -g --yes
```

局部安装，在项目根目录执行：

```bash
npx skills add blockdancez/PreviewShip --skill share-claude-code-chat -a claude-code --yes
```

安装后在 Claude Code 中引用：

```text
/share-claude-code-chat 分享 Claude Code 对话
```

该 skill 会读取 `~/.claude/projects` 下的 Claude Code JSONL 会话，渲染可见消息和安全的工具活动时间线，隐藏思考原文与原始工具输出，并通过 PreviewShip CLI 部署生成的 HTML。

## 本地开发

### 前置依赖

- Java 21+
- Maven 3.9+
- PostgreSQL 15+
- Redis 7+
- Node.js 20+（Console / CLI / MCP / Extension）

### 启动后端

```bash
cd backend
mvn spring-boot:run
```

### 启动 Worker（同工程，不同 profile）

```bash
cd backend
mvn spring-boot:run -Dspring-boot.run.profiles=worker
```

### 启动控制台

```bash
cd console
npm install && npm run dev
```

### 环境变量

| 变量 | 说明 |
|------|------|
| `DB_HOST` / `DB_PORT` / `DB_NAME` | PostgreSQL 连接信息 |
| `DB_USER` / `DB_PASSWORD` | 数据库凭据 |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_DB` | Redis 连接信息 |
| `PREVIEWSHIP_SESSION_SECRET` | Session 签名密钥 |
| `PREVIEWSHIP_SERVER_SALT` | API Key hash 盐值 |
| `PREVIEWSHIP_STRIPE_SECRET_KEY` | Stripe 密钥 |
| `PREVIEWSHIP_STRIPE_WEBHOOK_SECRET` | Stripe Webhook 签名密钥 |
| `PREVIEWSHIP_VERCEL_TOKEN` | Vercel API Token |

> Redis 密码建议放在 `application-local.yml` 中，避免 shell 转义问题。

## K8s 部署（阿里云 ACK）

组件清单：
- `previewship-api` Deployment（多副本）
- `previewship-worker` Deployment（可 HPA）
- PostgreSQL（云 RDS）
- Redis（云 Redis）
- Ingress（Nginx / ALB）

详见 `k8s/` 目录。

## 文档

- [产品需求文档](docs/prd.md)
- [API 契约](docs/api.md)
- [Redis Streams 消息契约](docs/queue.md)
- [Stripe 计费说明](docs/billing.md)
- [运营手册](docs/operations.md)
- [名词解释](docs/glossary.md)
- [开发计划](docs/plan.md)
- [Agent Skills](skills/README.md)

## License

Proprietary - All rights reserved.
