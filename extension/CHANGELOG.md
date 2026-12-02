# Changelog

## [1.0.13] - 2026-12-02

### Fixed
- 对齐后台内容安全审核终态与部署结果提示：明确区分发布前拦截（`FAILED`）与已上线后访问受限（`BLOCKED`），并引导前往控制台查看详情与整改
- 修复审核终态一致性：仅在服务端确认已完成高置信安全复核（`verifiedSafeRecheck: true`）时提示正在恢复访问；自动复核期间隐藏历史整改条目，未决终态不再误报正在恢复
- 细化不可检出编码内容（`OPAQUE_CONTENT_UNINSPECTED`）、已撤销历史版本（`CONTENT_RISK_VERSION_REVOKED`）与纯技术故障免重传重试提示

## Unreleased

### Added
- 支持直接部署单个 PDF，并通过浏览器原生阅读器全屏预览
- 支持从 PDF 编辑器标签和资源管理器右键菜单部署 PDF
- `PreviewShip: Deploy Active HTML File` 命令 — 将当前打开的 `.html` 文件作为 `index.html` 打包并部署
- `PreviewShip: Deploy Workspace or HTML File` 命令 — 在当前编辑器为 HTML 文件时，可选择部署单个 HTML 或整个工作区

## [0.1.0] - 2026-03-17

### Added
- `PreviewShip: Set API Key` 命令 — 安全存储 API Key
- `PreviewShip: Deploy Current Workspace` 命令 — 一键打包上传部署
- `PreviewShip: Show Usage` 命令 — 查看剩余部署额度
- 状态栏实时显示部署进度
- 可配置排除规则、服务器地址、轮询参数
- 完整的错误提示和交互操作
