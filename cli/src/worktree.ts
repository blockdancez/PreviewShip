import { execFile, execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { GhPrCommentResult } from './types.js';

/** 将任意仓库名或分支名清洗为 URL 安全的短横线小写标识 */
export function sanitizeSlugPart(input: string, maxLength = 30): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

/** 执行只读 git 查询命令，失败时返回 undefined 以便安全回退 */
function runGit(args: string[], cwd: string): string | undefined {
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim();
    return out || undefined;
  } catch {
    return undefined;
  }
}

/**
 * 为 --worktree 模式生成确定性 URL 安全项目名：<repo>-<branch>。
 * - 支持主仓与 git worktree：优先通过 --git-common-dir 解析主仓库名，避免多个 worktree 各自退化成目录名；
 * - 处于 detached HEAD 时自动回退到短提交哈希；
 * - 若当前目录不在 Git 仓库中，退回目录名本身以保持可用。
 */
export function resolveWorktreeProjectName(targetPath?: string): string {
  const basePath = targetPath ? path.resolve(targetPath) : process.cwd();
  let cwd = basePath;
  try {
    const stat = fs.lstatSync(basePath);
    if (!stat.isDirectory()) {
      cwd = path.dirname(basePath);
    }
  } catch {
    cwd = process.cwd();
  }

  const topLevel = runGit(['rev-parse', '--show-toplevel'], cwd);
  if (!topLevel) {
    const fallback = sanitizeSlugPart(path.basename(cwd), 63);
    return fallback || 'preview';
  }

  // 解析主仓库名：在 git worktree 中 --git-common-dir 指向主仓的 .git 目录
  let repoName = path.basename(topLevel);
  const gitCommonDir = runGit(['rev-parse', '--git-common-dir'], cwd);
  if (gitCommonDir) {
    const resolvedCommon = path.resolve(cwd, gitCommonDir);
    if (path.basename(resolvedCommon) === '.git') {
      repoName = path.basename(path.dirname(resolvedCommon));
    }
  }

  let branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
  if (!branch || branch === 'HEAD') {
    const shortSha = runGit(['rev-parse', '--short', 'HEAD'], cwd);
    branch = shortSha ? `detached-${shortSha}` : path.basename(topLevel);
  }

  const safeRepo = sanitizeSlugPart(repoName, 28) || 'repo';
  const safeBranch = sanitizeSlugPart(branch, 34) || 'branch';
  const combined = `${safeRepo}-${safeBranch}`.slice(0, 63).replace(/-+$/g, '');
  return combined || safeRepo;
}

/** 构造回帖到 GitHub PR 的 Markdown 评论正文（严禁包含 claimUrl、#claim= 认领凭证、密码、API Key 或明文 token） */
export function buildGhPrCommentBody(params: {
  previewUrl: string;
  projectName?: string;
  isGuest?: boolean;
  expiresAt?: string;
  visibility?: string;
}): string {
  const lines = [
    `### PreviewShip Live Preview`,
    '',
    `- **Preview URL**: ${params.previewUrl}`,
  ];
  if (params.projectName) {
    lines.push(`- **Project**: \`${params.projectName}\``);
  }
  lines.push(`- **Access**: ${params.visibility || 'PUBLIC'}`);
  if (params.isGuest) {
    // 游客模式仅展示 24h 到期提示，严禁在公开 PR 评论中泄露 claimUrl 或认领凭证
    lines.push(`- **Mode**: 24h Guest Preview${params.expiresAt ? ` (expires ${params.expiresAt})` : ''}`);
  }
  lines.push('', '<sub>Deployed via PreviewShip CLI</sub>');
  return lines.join('\n');
}

/**
 * 调用本机 gh CLI 向 GitHub PR 回帖预览链接。
 * 任何环境缺失（未安装 gh、未登录、当前分支无关联 PR）均优雅降级并返回 { posted: false, reason }，
 * 绝不抛出异常阻塞部署 exit 0。
 */
export async function commentOnGitHubPr(params: {
  pr?: string;
  previewUrl: string;
  projectName?: string;
  isGuest?: boolean;
  expiresAt?: string;
  visibility?: string;
  cwd?: string;
}): Promise<GhPrCommentResult> {
  const body = buildGhPrCommentBody(params);
  const args = ['pr', 'comment'];
  if (params.pr) {
    args.push(params.pr);
  }
  args.push('--body', body);

  return new Promise((resolve) => {
    execFile('gh', args, { cwd: params.cwd || process.cwd(), timeout: 15_000 }, (err, stdout, stderr) => {
      if (!err) {
        const urlMatch = /https:\/\/github\.com\/[^\s]+/.exec(stdout || '');
        resolve({
          posted: true,
          ...(params.pr ? { pr: params.pr } : {}),
          ...(urlMatch ? { url: urlMatch[0] } : {}),
        });
        return;
      }

      const errno = err as NodeJS.ErrnoException;
      if (errno.code === 'ENOENT') {
        resolve({
          posted: false,
          ...(params.pr ? { pr: params.pr } : {}),
          reason: 'GitHub CLI (gh) is not installed. Install gh and run "gh auth login" to enable PR comments.',
        });
        return;
      }

      const raw = (stderr || stdout || err.message || 'gh pr comment failed').trim();
      const firstLine = raw.split(/\r?\n/)[0] || 'gh pr comment failed';
      resolve({
        posted: false,
        ...(params.pr ? { pr: params.pr } : {}),
        reason: firstLine,
      });
    });
  });
}
