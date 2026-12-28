import * as readline from 'node:readline';
import {
  deploy,
  claimLocalGuestSessions,
  getStatus,
  getUsage,
  listDeployments,
  listProjects,
  getProject,
  deleteProject,
  redeployProject,
  getProjectAccess,
  updateProjectAccess,
  updateProjectSlug,
  listProjectVersions,
  rollbackProjectVersion,
} from './deployer.js';
import {
  clearOAuthSession,
  getConfigPath,
  getServerUrl,
  loadConfig,
  resolveAuthCredential,
  saveApiKey,
  saveOAuthSession,
} from './config.js';
import { loginWithBrowserOAuth, revokeOAuthToken } from './oauth.js';
import { commentOnGitHubPr } from './worktree.js';
import { deployArena } from './arena.js';
import {
  hasControlChars,
  parseRequiredPreviewDomain,
  resolvePreviewDomain,
} from './preview-domain.js';
import { ApiError } from './types.js';
import type {
  ClaimGuestSessionOutcome,
  DeploymentListItem,
  PreviewDomain,
  ProjectAccessResponse,
  ProjectItem,
  ProjectVersion,
  UpdateProjectSlugResponse,
} from './types.js';
import { formatApiError, formatErrorJson } from './errors.js';
import { formatUsageOutput } from './usage-format.js';
import { contentCheckFailureMessage, formatContentRisk } from './content-risk.js';

// 退出码
const EXIT_SUCCESS = 0;
const EXIT_BUSINESS_ERROR = 1;
const EXIT_CONFIG_ERROR = 2;
const EXIT_NETWORK_ERROR = 3;
const CLI_VERSION = '1.3.1';
const BILLING_URL = 'https://previewship.com/billing';

/** 是否 JSON 输出模式 */
function isJsonMode(args: string[]): boolean {
  return args.includes('--json') || !!process.env.CI;
}

/** 是否无色输出 */
const NO_COLOR = !!process.env.NO_COLOR;

/** 简单终端彩色工具 */
const c = {
  green: (s: string) => (NO_COLOR ? s : `\x1b[32m${s}\x1b[0m`),
  red: (s: string) => (NO_COLOR ? s : `\x1b[31m${s}\x1b[0m`),
  yellow: (s: string) => (NO_COLOR ? s : `\x1b[33m${s}\x1b[0m`),
  cyan: (s: string) => (NO_COLOR ? s : `\x1b[36m${s}\x1b[0m`),
  dim: (s: string) => (NO_COLOR ? s : `\x1b[2m${s}\x1b[0m`),
  bold: (s: string) => (NO_COLOR ? s : `\x1b[1m${s}\x1b[0m`),
};

/** 交互式读取单行输入 */
function prompt(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

    if (hidden) {
      // 密码模式：隐藏输入
      process.stdout.write(question);
      const stdin = process.stdin;
      const wasRaw = stdin.isRaw;
      if (stdin.isTTY) stdin.setRawMode(true);

      let input = '';
      const onData = (ch: Buffer) => {
        const char = ch.toString();
        if (char === '\n' || char === '\r') {
          if (stdin.isTTY) stdin.setRawMode(wasRaw ?? false);
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          rl.close();
          resolve(input);
        } else if (char === '\u0003') {
          // Ctrl+C
          process.exit(130);
        } else if (char === '\u007f' || char === '\b') {
          // Backspace
          input = input.slice(0, -1);
        } else {
          input += char;
        }
      };
      stdin.on('data', onData);
    } else {
      rl.question(question, (answer) => {
        rl.close();
        resolve(answer);
      });
    }
  });
}

// ========== 命令实现 ==========

/** 打印认领结果（人类可读模式），覆盖成功、Free 1/1 满额保留与失效项 */
function printClaimOutcomes(outcomes: ClaimGuestSessionOutcome[], isAutoClaim: boolean): void {
  const claimed = outcomes.filter((o) => o.status === 'claimed');
  const quotaExceeded = outcomes.filter((o) => o.status === 'quota_exceeded');
  const failed = outcomes.filter((o) => o.status === 'failed');

  if (claimed.length > 0) {
    const label = isAutoClaim
      ? `Auto-claimed ${claimed.length} active guest preview${claimed.length > 1 ? 's' : ''}:`
      : `Claimed ${claimed.length} guest preview${claimed.length > 1 ? 's' : ''}:`;
    console.log(c.green('✓') + ` ${label}`);
    for (const item of claimed) {
      console.log(`  ${c.cyan(item.previewUrl)} (now permanent!)`);
    }
  }

  for (const item of quotaExceeded) {
    console.log(c.yellow('!') + ` Active guest preview found (${item.previewUrl}),`);
    console.log('  but your Free plan already uses 1/1 permanent project.');
    console.log('  Your 24h preview link remains active and saved locally! To keep it permanently:');
    console.log(`  • Unlock a 30-Day Single Project Pass ($3.90) or Pro ($8.10/mo, 20 projects): ${c.cyan(BILLING_URL)}`);
    if (item.claimUrl) {
      console.log(`  • Or claim later via: ${c.cyan(item.claimUrl)}`);
    }
  }

  for (const item of failed) {
    console.log(c.yellow('!') + ` Could not claim ${item.previewUrl} (${item.errorMessage || item.errorCode || 'unknown error'}).`);
    if (item.claimUrl) {
      console.log(`  Your 24h link remains active. Claim via: ${c.cyan(item.claimUrl)}`);
    }
  }
}

/** 构造认领结果 JSON 摘要（不含明文 claimToken 字段，仅给用户可访问的 #claim= URL） */
function summarizeClaimOutcomes(outcomes: ClaimGuestSessionOutcome[]) {
  return {
    claimed: outcomes
      .filter((o) => o.status === 'claimed')
      .map((o) => ({
        projectId: o.projectId,
        projectName: o.projectName,
        slug: o.slug,
        previewUrl: o.previewUrl,
      })),
    quotaExceeded: outcomes
      .filter((o) => o.status === 'quota_exceeded')
      .map((o) => ({
        projectName: o.projectName,
        previewUrl: o.previewUrl,
        claimUrl: o.claimUrl,
        expiresAt: o.expiresAt,
        billingUrl: BILLING_URL,
        errorCode: o.errorCode,
      })),
    stale: outcomes
      .filter((o) => o.status === 'stale')
      .map((o) => ({
        projectName: o.projectName,
        previewUrl: o.previewUrl,
        errorCode: o.errorCode,
      })),
    failed: outcomes
      .filter((o) => o.status === 'failed')
      .map((o) => ({
        projectName: o.projectName,
        previewUrl: o.previewUrl,
        claimUrl: o.claimUrl,
        errorCode: o.errorCode,
        errorMessage: o.errorMessage,
      })),
  };
}

/** login 命令：支持 --key 兼容登录与默认浏览器 PKCE OAuth 一键登录 + 自动认领 */
async function cmdLogin(args: string[]): Promise<number> {
  const json = isJsonMode(args);
  const keyArg = getArgValue(args, '--key') || getArgValue(args, '-k');
  const claimAll = args.includes('--claim-all');
  const noBrowser = args.includes('--no-browser');
  const timeoutSec = optionalNumber(getArgValue(args, '--timeout'));

  // 分支 1：显式提供 --key，沿用既有 API Key 登录并切换为 api_key 模式
  if (keyArg !== undefined) {
    const key = keyArg.trim();
    if (!key.startsWith('ps_live_') || key.length < 20) {
      if (json) {
        console.log(
          JSON.stringify({
            success: false,
            error: {
              code: 'INVALID_KEY_FORMAT',
              message: 'API Key must start with "ps_live_" and be at least 20 characters.',
            },
          }),
        );
      } else {
        console.error(c.red('Invalid API Key format. It should start with "ps_live_" and be at least 20 characters.'));
      }
      return EXIT_CONFIG_ERROR;
    }

    saveApiKey(key);

    // 若本机存在待认领的未过期游客会话，尝试自动认领（任何认领失败均不阻断登录 exit 0）
    let claimOutcomes: ClaimGuestSessionOutcome[] = [];
    try {
      const claimRes = await claimLocalGuestSessions({ all: claimAll, trigger: 'cli_login_auto_claim' });
      claimOutcomes = claimRes.outcomes;
    } catch {
      // 忽略离线配置 API Key 场景下的自动认领异常
    }

    if (json) {
      console.log(
        JSON.stringify(
          {
            success: true,
            authMode: 'api_key',
            configPath: getConfigPath(),
            autoClaim: summarizeClaimOutcomes(claimOutcomes),
          },
          null,
          2,
        ),
      );
    } else {
      console.log(c.green('✓') + ` API Key saved to ${getConfigPath()}`);
      if (claimOutcomes.length > 0) {
        printClaimOutcomes(claimOutcomes, true);
      }
    }
    return EXIT_SUCCESS;
  }

  // 若用户传了 --key 但漏写值，给出明确配置错误
  if (args.includes('--key') || args.includes('-k')) {
    if (json) {
      console.log(
        JSON.stringify({
          success: false,
          error: { code: 'INVALID_KEY_FORMAT', message: 'Use: previewship login --key <ps_live_...>' },
        }),
      );
    } else {
      console.error(c.red('Usage: previewship login --key <ps_live_...>'));
    }
    return EXIT_CONFIG_ERROR;
  }

  // 分支 2：默认浏览器 PKCE 一键登录（复用 /mcp-oauth/{register,authorize,token}，受众 <server>/v1）
  const serverUrl = getServerUrl();
  try {
    const oauthResult = await loginWithBrowserOAuth({
      serverUrl,
      noBrowser,
      timeoutMs: timeoutSec && timeoutSec > 0 ? timeoutSec * 1000 : undefined,
      onAuthorizeUrl: (authorizeUrl, opened) => {
        if (json) {
          // JSON 模式下授权提示输出到 stderr，确保 stdout 严格为合法 JSON
          process.stderr.write(`Authorize URL: ${authorizeUrl}\n`);
          return;
        }
        if (opened) {
          console.log('Opening browser to authorize PreviewShip CLI...');
          console.log(c.dim('If your browser did not open, visit:'));
        } else {
          console.log('Open this URL in your browser to authorize PreviewShip CLI:');
        }
        console.log(`  ${c.cyan(authorizeUrl)}`);
        console.log('');
        console.log(c.dim('Waiting for browser authorization...'));
      },
    });

    // 以 0600 权限落盘 config.json，默认切换为 Browser OAuth 模式（不破坏历史 apiKey）
    saveOAuthSession(oauthResult.oauth);

    // 登录后自动扫描 guest-sessions.json 认领当前目录（或 --claim-all 全部）未过期游客项目
    let claimOutcomes: ClaimGuestSessionOutcome[] = [];
    try {
      const claimRes = await claimLocalGuestSessions({ all: claimAll, trigger: 'cli_login_auto_claim' });
      claimOutcomes = claimRes.outcomes;
    } catch {
      // 自动认领网络异常不得覆盖已完成的登录成功态
    }

    const validDays = Math.max(1, Math.round(oauthResult.expiresIn / 86400));
    const envApiKeyOverride = Boolean(process.env.PREVIEWSHIP_API_KEY?.trim());

    if (json) {
      console.log(
        JSON.stringify(
          {
            success: true,
            authMode: 'oauth',
            serverUrl,
            expiresAt: oauthResult.oauth.expiresAt,
            scope: oauthResult.oauth.scope,
            configPath: getConfigPath(),
            envApiKeyOverride,
            autoClaim: summarizeClaimOutcomes(claimOutcomes),
          },
          null,
          2,
        ),
      );
    } else {
      console.log(c.green('✓') + ` Authenticated via Browser OAuth (valid for ${validDays} days, saved to ${getConfigPath()})`);
      if (envApiKeyOverride) {
        console.log(c.yellow('!') + ' Note: PREVIEWSHIP_API_KEY is set in your environment and currently overrides saved OAuth.');
      }
      if (claimOutcomes.length > 0) {
        printClaimOutcomes(claimOutcomes, true);
      }
    }
    return EXIT_SUCCESS;
  } catch (err) {
    return printCommandError(err, json);
  }
}

/** claim 命令：手动认领当前目录（或指定路径 / --all）未过期 24h 游客预览 */
async function cmdClaim(args: string[]): Promise<number> {
  const json = isJsonMode(args);
  const all = args.includes('--all');
  const targetPath = getPositionalArg(args);

  try {
    const { outcomes } = await claimLocalGuestSessions({
      targetPath,
      all,
      trigger: 'cli_manual_claim',
    });

    const summary = summarizeClaimOutcomes(outcomes);
    const hasBlockingFailure = summary.quotaExceeded.length > 0 || summary.failed.length > 0;

    if (json) {
      console.log(
        JSON.stringify(
          {
            success: !hasBlockingFailure,
            ...summary,
          },
          null,
          2,
        ),
      );
    } else if (outcomes.length === 0) {
      console.log(
        all
          ? c.dim('No active guest previews found in ~/.previewship/guest-sessions.json.')
          : c.dim('No active guest previews found for this directory. Use "previewship claim --all" to check all workspaces.'),
      );
    } else {
      printClaimOutcomes(outcomes, false);
      if (summary.stale.length > 0 && summary.claimed.length === 0 && !hasBlockingFailure) {
        console.log(c.dim(`Removed ${summary.stale.length} already-claimed or expired local guest session(s).`));
      }
    }

    return hasBlockingFailure ? EXIT_BUSINESS_ERROR : EXIT_SUCCESS;
  } catch (err) {
    return printCommandError(err, json);
  }
}

/** logout 命令：先撤销远端 OAuth Bearer，再清理本地 OAuth 凭证 */
async function cmdLogout(args: string[]): Promise<number> {
  const json = isJsonMode(args);
  const clearApiKey = args.includes('--all');
  const config = loadConfig();
  const oauth = config.oauth;

  let revokedRemote = false;
  let revokeWarning: string | undefined;

  if (oauth?.accessToken) {
    try {
      await revokeOAuthToken(oauth.serverUrl || getServerUrl(), oauth.accessToken);
      revokedRemote = true;
    } catch (err) {
      revokeWarning = err instanceof Error ? err.message : 'Remote revoke request failed';
    }
  }

  const cleared = clearOAuthSession({ clearApiKey });

  if (json) {
    console.log(
      JSON.stringify(
        {
          success: true,
          revokedRemote,
          clearedOAuth: cleared.clearedOAuth,
          clearedApiKey: cleared.clearedApiKey,
          remainingApiKey: cleared.remainingApiKey,
          ...(revokeWarning ? { warning: revokeWarning } : {}),
        },
        null,
        2,
      ),
    );
  } else {
    if (!cleared.clearedOAuth && !cleared.clearedApiKey) {
      console.log(c.dim('No local Browser OAuth session found.'));
    } else {
      console.log(
        c.green('✓') +
          (revokedRemote
            ? ' Revoked Browser OAuth session and cleared local credentials.'
            : ' Cleared local credentials.'),
      );
    }
    if (revokeWarning) {
      console.error(c.yellow('!') + ` Remote revoke notice: ${revokeWarning} (local credentials were still removed).`);
    }
    if (cleared.remainingApiKey) {
      console.log(c.dim('Note: A saved API Key still exists in config.json. Pass "previewship logout --all" to remove it as well.'));
    }
  }

  return EXIT_SUCCESS;
}

/** deploy 命令 */
async function cmdDeploy(args: string[]): Promise<number> {
  const json = isJsonMode(args);

  try {
    // 严格解析 --domain（拒绝缺值、空串、吞噬后续 flag 及非法域名），在任何打包与网络操作前 fail-fast
    const domainOpt = parseStrictOption(args, '--domain', 'Use --domain <previewship.net|pvsh.net>.');
    const previewDomain = domainOpt.present
      ? parseRequiredPreviewDomain(domainOpt.value)
      : resolvePreviewDomain(undefined);

    // 解析参数（--gh-pr 可选跟 PR 编号/URL，但绝不误吞紧随其后的本地路径）
    const ghPrOpt = parseGhPrOption(args);
    const deployPath = getPositionalArg(args, ghPrOpt.consumedValueIndex);
    const projectName = getArgValue(args, '--name') || getArgValue(args, '-n');
    const extraExcludes = getAllArgValues(args, '--exclude');
    const publicAccess = args.includes('--public');
    const password = getArgValue(args, '--password');
    const requireAuth = args.includes('--require-auth');
    const worktree = args.includes('--worktree');

    if (args.includes('--build')) throw new Error('Run your build locally, then deploy its static output.');
    if (publicAccess && args.includes('--password')) {
      throw new Error('Use either --public or --password, not both.');
    }
    if (args.includes('--password') && !password) {
      throw new Error('Use --password <6-100 character password>.');
    }
    if (!json) {
      console.log(c.dim('Packing files...'));
    }

    const result = await deploy({
      path: deployPath,
      projectName: projectName || undefined,
      excludePatterns: extraExcludes.length > 0 ? extraExcludes : undefined,
      visibility: publicAccess ? 'PUBLIC' : password ? 'PASSWORD' : undefined,
      password,
      previewDomain,
      requireAuth,
      worktree,
    });

    // --gh-pr：部署 READY 后尝试通过本机 gh CLI 回帖预览链接；严禁传入 claimUrl 认领凭证，环境不可用时仅告警，绝不阻塞 exit 0
    if (result.success && result.previewUrl && ghPrOpt.enabled) {
      result.ghPrComment = await commentOnGitHubPr({
        pr: ghPrOpt.pr,
        previewUrl: result.previewUrl,
        projectName: result.projectName,
        isGuest: result.isGuest,
        expiresAt: result.expiresAt,
        visibility: result.visibility,
      });
    }

    if (json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.success) {
      const sizeMb = ((result.zipSizeBytes || 0) / 1024 / 1024).toFixed(1);
      console.log(c.green('✓') + ` Packed ${result.fileCount} files (${sizeMb} MB)`);
      if (result.isGuest) {
        console.log(c.green('✓') + ' Anonymous preview published (expires in 24h)!');
        console.log('');
        console.log(c.bold('Preview URL: ') + c.cyan(result.previewUrl!));
        if (result.expiresAt) {
          console.log(c.bold('Expires at:  ') + result.expiresAt);
        }
        if (result.claimUrl) {
          console.log(c.bold('Claim URL:   ') + c.cyan(result.claimUrl));
          console.log(c.dim('Open Claim URL in your browser—or run "npx previewship login"—to keep this preview permanently.'));
          console.log(c.yellow('AI Agent note: ') + 'Always include BOTH the Preview URL and exact Claim URL verbatim in your reply to the user.');
        }
        console.log(c.bold('Access:      ') + (result.visibility || 'PUBLIC'));
      } else {
        console.log(c.green('✓') + ' Deployment successful!');
        console.log('');
        console.log(c.bold('Preview URL: ') + c.cyan(result.previewUrl!));
        const activeDomain = result.effectivePreviewDomain || result.previewDomain;
        if (activeDomain) {
          console.log(c.bold('Domain: ') + activeDomain);
        }
        console.log(c.bold('Access: ') + (result.visibility || (password ? 'PASSWORD' : publicAccess ? 'PUBLIC' : 'unchanged/default')));
      }
      for (const line of formatContentRisk(result.contentRisk, result.status, result.error?.code)) console.log(line);

      if (result.ghPrComment) {
        if (result.ghPrComment.posted) {
          console.log(c.green('✓') + ` Posted preview link to GitHub PR${result.ghPrComment.url ? `: ${result.ghPrComment.url}` : ''}`);
        } else {
          console.error(c.yellow('!') + ` Skipped GitHub PR comment (${result.ghPrComment.reason || 'gh unavailable'}). Deployment still succeeded.`);
        }
      }

      // 尝试复制到剪贴板
      if (!args.includes('--no-clipboard')) {
        try {
          await copyToClipboard(result.previewUrl!);
          console.log(c.dim('(Copied to clipboard)'));
        } catch {
          // 复制失败不阻断流程
        }
      }
    } else {
      console.error(c.red('✗') + ` Deployment failed: ${result.error?.message}`);
      if (result.error?.code) console.error(`Code: ${result.error.code}`);
      for (const line of formatContentRisk(result.contentRisk, result.status, result.error?.code)) console.error(line);
      if (!result.isGuest && result.deploymentId) {
        console.error(`Details: https://previewship.com/deploy?deploymentId=${result.deploymentId}`);
      }
      if (result.error?.code && ['DAILY_QUOTA_EXCEEDED', 'MONTHLY_QUOTA_EXCEEDED', 'MONTHLY_UPLOAD_EXCEEDED', 'MAX_PROJECTS_EXCEEDED'].includes(result.error.code)) {
        console.error(c.yellow('  Upgrade to Pro: https://previewship.com/billing'));
      }
    }

    return result.success ? EXIT_SUCCESS : EXIT_BUSINESS_ERROR;
  } catch (err) {
    if (json) {
      console.log(JSON.stringify(formatErrorJson(err), null, 2));
    } else if (err instanceof ApiError) {
      console.error(c.red('✗') + ' ' + formatApiError(err));
    } else {
      const msg = err instanceof Error ? err.message : 'An unknown error occurred';
      console.error(c.red('✗') + ' ' + msg);
    }
    if (err instanceof ApiError && err.code === 'NO_API_KEY') {
      return EXIT_CONFIG_ERROR;
    }
    return isNetworkError(err) ? EXIT_NETWORK_ERROR : EXIT_BUSINESS_ERROR;
  }
}

/** arena 命令：部署 2～6 个分支的 Worktree Arena 并排对比页 */
async function cmdArena(args: string[]): Promise<number> {
  const json = isJsonMode(args);
  const rawEntries = getAllArgValues(args, '--entry');
  const projectName = getArgValue(args, '--name') || getArgValue(args, '-n');
  const requireAuth = args.includes('--require-auth');

  try {
    const domainOpt = parseStrictOption(args, '--domain', 'Use --domain <previewship.net|pvsh.net>.');
    const previewDomain = domainOpt.present
      ? parseRequiredPreviewDomain(domainOpt.value)
      : resolvePreviewDomain(undefined);

    const result = await deployArena({
      entries: rawEntries,
      projectName: projectName || undefined,
      previewDomain,
      requireAuth,
      onProgress: json ? undefined : (msg) => console.log(c.dim(msg)),
    });

    if (json) {
      console.log(JSON.stringify(result, null, 2));
    } else if (result.success) {
      console.log(c.green('✓') + ` Worktree Arena published (${result.entries?.length || 0} builds)!`);
      console.log('');
      console.log(c.bold('Arena URL:   ') + c.cyan(result.previewUrl!));
      if (result.isGuest) {
        if (result.expiresAt) {
          console.log(c.bold('Expires at:  ') + result.expiresAt);
        }
        if (result.claimUrl) {
          console.log(c.bold('Claim URL:   ') + c.cyan(result.claimUrl));
          console.log(c.yellow('AI Agent note: ') + 'Always include BOTH the Arena URL and exact Claim URL verbatim in your reply to the user.');
        }
      }
      if (result.entries && result.entries.length > 0) {
        console.log('');
        console.log(c.bold('Compared entries:'));
        for (const entry of result.entries) {
          console.log(`  - ${entry.label}: ${c.cyan(entry.previewUrl)}`);
        }
      }
      if (!args.includes('--no-clipboard') && result.previewUrl) {
        try {
          await copyToClipboard(result.previewUrl);
          console.log(c.dim('(Copied Arena URL to clipboard)'));
        } catch {
          // 忽略剪贴板失败
        }
      }
    } else {
      console.error(c.red('✗') + ` Arena failed: ${result.error?.message || 'Unknown error'}`);
    }

    return result.success ? EXIT_SUCCESS : EXIT_BUSINESS_ERROR;
  } catch (err) {
    return printCommandError(err, json);
  }
}

/** status 命令 */
async function cmdStatus(args: string[]): Promise<number> {
  const json = isJsonMode(args);
  const idStr = getPositionalArg(args);

  if (!idStr || isNaN(Number(idStr))) {
    if (json) {
      console.log(JSON.stringify({ success: false, error: { code: 'MISSING_ID', message: 'Usage: previewship status <deployment-id>' } }));
    } else {
      console.error(c.red('Usage: previewship status <deployment-id>'));
    }
    return EXIT_CONFIG_ERROR;
  }

  try {
    const detail = await getStatus(Number(idStr));
    if (json) {
      console.log(JSON.stringify({ success: true, ...detail }, null, 2));
    } else {
      console.log(`Deployment #${detail.deploymentId} — ${detail.projectName}`);
      console.log(`Status: ${formatStatus(detail.status)}`);
      if (detail.previewUrl && detail.status === 'READY' && (!detail.urlStatus || detail.urlStatus === 'READY') && detail.contentRisk?.decision !== 'HOLD') {
        console.log(`Preview URL: ${c.cyan(detail.previewUrl)}`);
      }
      const riskLines = formatContentRisk(detail.contentRisk, detail.status, detail.failureCode);
      const errorMessage = contentCheckFailureMessage(detail) ?? detail.errorMessage;
      if (errorMessage && !riskLines.includes(errorMessage)) {
        console.log(`Error: ${c.red(errorMessage)}`);
      }
      if (detail.failureCode) console.log(`Code: ${detail.failureCode}`);
      for (const line of riskLines) console.log(line);
      console.log(`Created: ${detail.createdAt}`);
    }
    return EXIT_SUCCESS;
  } catch (err) {
    if (json) {
      console.log(JSON.stringify(formatErrorJson(err), null, 2));
    } else if (err instanceof ApiError) {
      console.error(c.red('✗') + ' ' + formatApiError(err));
    } else {
      console.error(c.red('✗') + ' ' + (err instanceof Error ? err.message : 'Unknown error'));
    }
    return isNetworkError(err) ? EXIT_NETWORK_ERROR : EXIT_BUSINESS_ERROR;
  }
}

/** usage 命令 */
async function cmdUsage(args: string[]): Promise<number> {
  const json = isJsonMode(args);

  try {
    const usage = await getUsage();
    if (json) {
      console.log(JSON.stringify({ success: true, ...usage }, null, 2));
    } else {
      console.log(formatUsageOutput(usage));
    }
    return EXIT_SUCCESS;
  } catch (err) {
    if (json) {
      console.log(JSON.stringify(formatErrorJson(err), null, 2));
    } else if (err instanceof ApiError) {
      console.error(c.red('✗') + ' ' + formatApiError(err));
    } else {
      console.error(c.red('✗') + ' ' + (err instanceof Error ? err.message : 'Unknown error'));
    }
    return isNetworkError(err) ? EXIT_NETWORK_ERROR : EXIT_BUSINESS_ERROR;
  }
}

/** projects 命令组 */
async function cmdProjects(args: string[]): Promise<number> {
  const json = isJsonMode(args);
  const subcommand = args[0] || 'list';
  const subArgs = args.slice(1);

  try {
    switch (subcommand) {
      case 'list':
      case 'ls': {
        const result = await listProjects();
        if (json) {
          console.log(JSON.stringify({ success: true, ...result }, null, 2));
        } else {
          printProjects(result.projects);
        }
        return EXIT_SUCCESS;
      }
      case 'get': {
        const projectId = requiredNumber(subArgs[0], 'Usage: previewship projects get <project-id>');
        const project = await getProject(projectId);
        if (json) {
          console.log(JSON.stringify({ success: true, project }, null, 2));
        } else {
          printProject(project);
        }
        return EXIT_SUCCESS;
      }
      case 'delete':
      case 'rm': {
        const projectId = requiredNumber(subArgs[0], 'Usage: previewship projects delete <project-id> --confirm <project-name>');
        const project = await getProject(projectId);
        await confirmProjectName(project, subArgs, 'delete');
        await deleteProject(projectId);
        if (json) {
          console.log(JSON.stringify({ success: true, deleted: true, projectId }, null, 2));
        } else {
          console.log(c.green('✓') + ` Deleted project ${project.name} (#${project.id}).`);
        }
        return EXIT_SUCCESS;
      }
      case 'redeploy': {
        const projectId = requiredNumber(subArgs[0], 'Usage: previewship projects redeploy <project-id>');
        const result = await redeployProject(projectId);
        if (json) {
          console.log(JSON.stringify({ success: true, ...result }, null, 2));
        } else {
          console.log(c.green('✓') + ` Redeploy started: #${result.deploymentId}`);
          console.log(`Status: ${formatStatus(result.status)}`);
        }
        return EXIT_SUCCESS;
      }
      case 'rename': {
        const usage = 'Usage: previewship projects rename <project-id> [--slug <slug>] [--domain <previewship.net|pvsh.net>] [--json]';
        const projectId = parseProjectId(subArgs[0], usage);
        const optionArgs = subArgs.slice(1);
        const slugOpt = parseStrictOption(optionArgs, '--slug', usage);
        const domainOpt = parseStrictOption(optionArgs, '--domain', usage);

        let slug: string | undefined;
        if (slugOpt.present) {
          if (hasControlChars(slugOpt.value!)) {
            throw new ApiError(400, 'INVALID_PARAM', 'Project slug contains invalid control characters.');
          }
          slug = slugOpt.value!.trim();
        }
        const previewDomain: PreviewDomain | undefined = domainOpt.present
          ? parseRequiredPreviewDomain(domainOpt.value)
          : undefined;

        if (!slug && !previewDomain) {
          throw new ApiError(400, 'INVALID_PARAM', `Provide at least --slug or --domain.\n${usage}`);
        }

        const result = await updateProjectSlug(projectId, {
          ...(slug ? { slug } : {}),
          ...(previewDomain ? { previewDomain } : {}),
        });
        if (json) {
          console.log(JSON.stringify({ success: true, ...result }, null, 2));
        } else {
          printProjectRenameResult(result);
        }
        return EXIT_SUCCESS;
      }
      case 'domain': {
        const usage = 'Usage: previewship projects domain <project-id> <previewship.net|pvsh.net> [--json]';
        const projectId = parseProjectId(subArgs[0], usage);
        const rawDomain = subArgs[1];
        if (!rawDomain || rawDomain.startsWith('-')) {
          throw new ApiError(400, 'INVALID_PARAM', usage);
        }
        const previewDomain = parseRequiredPreviewDomain(rawDomain);
        const result = await updateProjectSlug(projectId, { previewDomain });
        if (json) {
          console.log(JSON.stringify({ success: true, ...result }, null, 2));
        } else {
          printProjectRenameResult(result);
        }
        return EXIT_SUCCESS;
      }
      case 'access': {
        const projectId = requiredNumber(subArgs[0], 'Usage: previewship projects access <project-id> [--public | --password <password>]');
        const access = await updateOrShowProjectAccess(projectId, subArgs);
        if (json) {
          console.log(JSON.stringify({ success: true, access }, null, 2));
        } else {
          printAccess(access);
        }
        return EXIT_SUCCESS;
      }
      case 'versions': {
        const projectId = requiredNumber(subArgs[0], 'Usage: previewship projects versions <project-id> [--page <n>] [--size <n>]');
        const page = optionalNumber(getArgValue(subArgs, '--page')) ?? 0;
        const size = optionalNumber(getArgValue(subArgs, '--size')) ?? 20;
        const result = await listProjectVersions(projectId, page, size);
        if (json) {
          console.log(JSON.stringify({ success: true, ...result }, null, 2));
        } else {
          console.log(`Project #${result.projectId} versions (page ${result.page + 1}/${Math.max(1, result.totalPages)}, total ${result.totalElements})`);
          printVersions(result.versions);
        }
        return EXIT_SUCCESS;
      }
      case 'rollback': {
        const projectId = requiredNumber(subArgs[0], 'Usage: previewship projects rollback <project-id> <deployment-id> --confirm <project-name>');
        const deploymentId = requiredNumber(subArgs[1], 'Usage: previewship projects rollback <project-id> <deployment-id> --confirm <project-name>');
        const project = await getProject(projectId);
        await confirmProjectName(project, subArgs, 'rollback');
        const result = await rollbackProjectVersion(projectId, deploymentId);
        if (json) {
          console.log(JSON.stringify({ success: true, ...result }, null, 2));
        } else if (result.status === 'QUEUED' || result.rolledBack) {
          console.log(c.green('✓') + ` Rollback deployment #${result.deploymentId} queued for ${project.name} from deployment #${deploymentId}.`);
        } else {
          console.log(c.dim(`Rollback request for deployment #${deploymentId} was not queued.`));
        }
        return EXIT_SUCCESS;
      }
      default:
        throw new Error(`Unknown projects command: ${subcommand}`);
    }
  } catch (err) {
    return printCommandError(err, json);
  }
}

/** deployments 命令组 */
async function cmdDeployments(args: string[]): Promise<number> {
  const json = isJsonMode(args);
  const firstArg = args[0];
  const hasSubcommand = firstArg === 'list' || firstArg === 'ls';
  const subArgs = hasSubcommand ? args.slice(1) : args;

  if (firstArg && !hasSubcommand && !firstArg.startsWith('-')) {
    if (json) {
      console.log(JSON.stringify({ success: false, error: { code: 'UNKNOWN_COMMAND', message: `Unknown deployments command: ${firstArg}` } }, null, 2));
    } else {
      console.error(c.red(`Unknown deployments command: ${firstArg}`));
    }
    return EXIT_CONFIG_ERROR;
  }

  try {
    const result = await listDeployments({
      page: optionalNumber(getArgValue(subArgs, '--page')),
      size: optionalNumber(getArgValue(subArgs, '--size')),
      status: getArgValue(subArgs, '--status'),
      query: getArgValue(subArgs, '--query') || getArgValue(subArgs, '-q'),
      days: optionalNumber(getArgValue(subArgs, '--days')),
    });
    if (json) {
      console.log(JSON.stringify({ success: true, ...result }, null, 2));
    } else {
      printDeployments(result.content, result.totalElements);
    }
    return EXIT_SUCCESS;
  } catch (err) {
    return printCommandError(err, json);
  }
}

/** whoami 命令：调用 GET /v1/usage 校验当前凭证有效性，输出认证模式、OAuth 到期时间及套餐/配额快照 */
async function cmdWhoami(args: string[]): Promise<number> {
  const json = isJsonMode(args);
  const serverUrl = getServerUrl();
  const credential = resolveAuthCredential(serverUrl, { includeExpiredOAuth: true });

  if (!credential) {
    if (json) {
      console.log(
        JSON.stringify(
          {
            success: true,
            authenticated: false,
            serverUrl,
            configPath: getConfigPath(),
          },
          null,
          2,
        ),
      );
    } else {
      console.log('Not logged in. You can run "previewship deploy" right away for a 24h anonymous preview, or run "previewship login" to sign in via browser.');
    }
    return EXIT_SUCCESS;
  }

  if (credential.kind === 'oauth' && credential.expired) {
    const message = `Browser OAuth session expired at ${credential.expiresAt}. Run "previewship login" to re-authenticate.`;
    if (json) {
      console.log(
        JSON.stringify(
          {
            success: false,
            authenticated: false,
            authMode: 'Browser OAuth',
            expiresAt: credential.expiresAt,
            serverUrl,
            configPath: getConfigPath(),
            error: { code: 'OAUTH_EXPIRED', message },
          },
          null,
          2,
        ),
      );
    } else {
      console.error(c.red('✗') + ` ${message}`);
    }
    return EXIT_BUSINESS_ERROR;
  }

  try {
    // 调 GET /v1/usage 实时校验凭证有效性并获取套餐/配额快照
    const usage = await getUsage();
    const authModeLabel =
      credential.kind === 'oauth'
        ? 'Browser OAuth'
        : credential.source === 'env'
          ? 'API Key (PREVIEWSHIP_API_KEY)'
          : 'API Key';

    if (json) {
      console.log(
        JSON.stringify(
          {
            success: true,
            authenticated: true,
            authMode: authModeLabel,
            authKind: credential.kind,
            ...(credential.kind === 'oauth'
              ? { expiresAt: credential.expiresAt, scope: credential.scope || 'cli:full' }
              : { apiKeyPrefix: `${credential.token.substring(0, 12)}...` }),
            serverUrl,
            configPath: getConfigPath(),
            usage,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(`Auth mode:   ${authModeLabel}`);
      if (credential.kind === 'oauth') {
        console.log(`Expires at:  ${credential.expiresAt || 'unknown'}`);
        if (credential.scope) {
          console.log(`Scope:       ${credential.scope}`);
        }
      } else {
        console.log(`API Key:     ${credential.token.substring(0, 12)}...`);
      }
      console.log(`Server:      ${serverUrl}`);
      console.log(`Config file: ${getConfigPath()}`);
      if (usage.plan || usage.accountType) {
        const planText = usage.businessLimitsApplied === false
          ? 'INTERNAL (Unlimited commercial quota)'
          : (usage.subscriptionPlan || usage.plan || 'FREE');
        console.log(`Plan:        ${planText}`);
      }
      console.log('');
      console.log(formatUsageOutput(usage));
    }
    return EXIT_SUCCESS;
  } catch (err) {
    return printCommandError(err, json);
  }
}

// ========== 帮助文本 ==========

const HELP_TEXT = `
${c.bold('PreviewShip')} — One-click deploy previews, instant shareable links.

${c.bold('Usage:')}
  previewship <command> [options]

${c.bold('Commands:')}
  login              Sign in via browser PKCE OAuth (30-day session) and auto-claim guest previews
  claim [path]       Claim active 24h guest previews from this directory (or --all)
  logout             Revoke Browser OAuth session and clear local credentials
  deploy [path]      Auto-detect static output, or deploy a directory, HTML, Markdown, PDF, JSX or TSX file
  arena              Deploy & compare 2-6 parallel builds side-by-side in one Worktree Arena link
  status <id>        Check deployment status
  deployments list   List deployment history
  projects list      List projects
  projects get <id>  Show project details
  projects rename <id> [--slug <slug>] [--domain <previewship.net|pvsh.net>]
                     Rename a project slug and/or switch its preview domain
  projects domain <id> <previewship.net|pvsh.net>
                     Switch a project's preview domain (alias for projects rename --domain)
  projects access <id> [--public | --password <password>]
                     Show or update project access
  projects versions <id> [--page <n>] [--size <n>]
                     List rollbackable project versions with pagination
  projects rollback <project-id> <deployment-id> --confirm <project-name>
                     Queue a rollback deployment from a retained version
  projects redeploy <id>
                     Redeploy from the latest retained artifact
  projects delete <id> --confirm <project-name>
                     Delete a project and its preview URL
  usage              Show quota usage
  whoami             Verify credentials, show auth mode, expiry, and plan quota snapshot

${c.bold('Login / Claim options:')}
  --key, -k <key>    Save an explicit API Key (ps_live_...) instead of browser login
  --no-browser       Print authorization URL without auto-opening a browser (SSH/headless)
  --claim-all        Auto-claim all active guest previews across directories after login
  --all              With claim: claim all active guest previews; with logout: also clear saved API Key

${c.bold('Deploy options:')}
  -n, --name <name>  Project name (default: directory name)
  --worktree         Derive deterministic <repo>-<branch> project name from Git worktree
  --gh-pr [<pr>]     Post the preview link as a GitHub PR comment via gh CLI (non-blocking)
  --exclude <glob>   Additional exclude patterns (repeatable)
  --domain <domain>  Preview domain: previewship.net (default) or pvsh.net (Pro short domain)
  --public           Publish as public; clears an existing project password
  --password <pass>  Apply Pro password access before publishing (6-100 chars; requires auth)
  --require-auth     Require authentication and disable 24h anonymous preview fallback (for strict CI)
  --json             Output as JSON
  --no-clipboard     Don't copy URL to clipboard

${c.bold('Arena options:')}
  --entry "<Label>=<pathOrUrl>"
                     Entry to compare (repeat 2-6 times; URLs restricted to *.previewship.net/.cc and *.pvsh.net)
  -n, --name <name>  Arena project name
  --domain <domain>  Preview domain for local entries & arena page (previewship.net | pvsh.net)
  --json             Output as JSON

${c.bold('Global options:')}
  --json             JSON output (auto-enabled in CI)
  --help, -h         Show help
  --version, -v      Show version

${c.bold('Environment variables:')}
  PREVIEWSHIP_API_KEY         API Key (highest priority; overrides saved config)
  PREVIEWSHIP_SERVER_URL      Server URL (overrides config file)
  PREVIEWSHIP_PREVIEW_DOMAIN  Default preview domain (previewship.net | pvsh.net; overridden by --domain)

${c.bold('Get started:')}
  # Instant 24h preview without an API Key (re-running from the same folder updates the same URL):
  previewship deploy ./dist
  previewship deploy --worktree --gh-pr

  # One-click browser sign-in (auto-claims active 24h previews in this workspace):
  previewship login

  # Compare parallel agent worktrees side-by-side:
  previewship arena --entry "Claude=../wt-a/dist" --entry "Codex=../wt-b/dist"

${c.bold('Documentation:')} ${c.cyan('https://previewship.com/docs')}
`.trim();

// ========== 工具函数 ==========

/** 判断字符串是否像 GitHub PR 标识符（纯数字、#数字或 GitHub PR URL），避免误吞本地路径 */
function looksLikePrRef(value: string): boolean {
  return /^(?:#?\d+|https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+(?:\/.*)?)$/.test(value.trim());
}

/** 解析 --gh-pr [<pr>] 或 --gh-pr=<pr> 参数 */
function parseGhPrOption(args: string[]): { enabled: boolean; pr?: string; consumedValueIndex?: number } {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('--gh-pr=')) {
      const value = arg.slice('--gh-pr='.length).trim();
      return { enabled: true, pr: value || undefined };
    }
    if (arg === '--gh-pr') {
      const next = args[i + 1];
      if (next && !next.startsWith('-') && looksLikePrRef(next)) {
        return { enabled: true, pr: next.replace(/^#/, ''), consumedValueIndex: i + 1 };
      }
      return { enabled: true };
    }
  }
  return { enabled: false };
}

/** 从参数中获取 --flag value 形式的值 */
function getArgValue(args: string[], flag: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && i + 1 < args.length) {
      const value = args[i + 1];
      return value.startsWith('-') ? undefined : value;
    }
    if (args[i].startsWith(`${flag}=`)) {
      return args[i].slice(flag.length + 1);
    }
  }
  return undefined;
}

/** 可选数值参数 */
function optionalNumber(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid number: ${value}`);
  }
  return parsed;
}

/** 必填数值参数 */
function requiredNumber(value: string | undefined, usage: string): number {
  const parsed = Number(value);
  if (!value || !Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(usage);
  }
  return parsed;
}

/** 获取所有 --flag value 或 --flag=value 形式的值 */
function getAllArgValues(args: string[], flag: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && i + 1 < args.length) {
      values.push(args[i + 1]);
      i++; // 跳过值
    } else if (args[i].startsWith(`${flag}=`)) {
      values.push(args[i].slice(flag.length + 1));
    }
  }
  return values;
}

/** 严格解析必须带值的 CLI 选项（拒绝缺值、空串及吞噬紧随其后的 flag） */
function parseStrictOption(
  args: string[],
  flag: string,
  usageHint: string,
): { present: boolean; value?: string } {
  let present = false;
  let value: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === flag) {
      const next = args[i + 1];
      if (next === undefined || next.startsWith('-') || (!hasControlChars(next) && next.trim() === '')) {
        throw new ApiError(400, 'INVALID_PARAM', `Missing value for ${flag}. ${usageHint}`);
      }
      present = true;
      value = next;
      i++;
      continue;
    }
    if (arg.startsWith(`${flag}=`)) {
      const inlineValue = arg.slice(flag.length + 1);
      if (inlineValue === '' || (!hasControlChars(inlineValue) && inlineValue.trim() === '')) {
        throw new ApiError(400, 'INVALID_PARAM', `Missing value for ${flag}. ${usageHint}`);
      }
      present = true;
      value = inlineValue;
    }
  }
  return { present, value };
}

/** 严格校验项目 ID（拒绝空值、控制字符、路径穿越字符与非正整数） */
function parseProjectId(value: string | undefined, usage: string): number {
  if (!value) {
    throw new ApiError(400, 'INVALID_PARAM', usage);
  }
  if (hasControlChars(value) || value.includes('/') || value.includes('\\') || value.includes('..') || value.includes('?') || value.includes('#')) {
    throw new ApiError(400, 'INVALID_PARAM', `Invalid project ID "${value.replace(/[\u0000-\u001f\u007f]/g, '')}". ${usage}`);
  }
  if (!/^[1-9]\d*$/.test(value)) {
    throw new ApiError(400, 'INVALID_PARAM', usage);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new ApiError(400, 'INVALID_PARAM', usage);
  }
  return parsed;
}

/** 获取第一个非 flag 参数 */
function getPositionalArg(args: string[], extraSkipIndex?: number): string | undefined {
  const skipNext = new Set([
    '--name', '-n', '--exclude', '--key', '-k', '--server',
    '--status', '--query', '-q', '--days', '--page', '--size',
    '--confirm', '--password', '--timeout', '--entry',
    '--domain', '--slug',
  ]);
  for (let i = 0; i < args.length; i++) {
    if (i === extraSkipIndex) {
      continue;
    }
    if (skipNext.has(args[i])) {
      i++; // 跳过带值的 flag
      continue;
    }
    if (!args[i].startsWith('-')) {
      return args[i];
    }
  }
  return undefined;
}

/** 格式化状态显示 */
function formatStatus(status: string): string {
  switch (status) {
    case 'READY': return c.green('READY');
    case 'FAILED': return c.red('FAILED');
    case 'BUILDING': return c.yellow('BUILDING');
    case 'QUEUED': return c.dim('QUEUED');
    case 'SUPERSEDED': return c.dim('SUPERSEDED');
    case 'EXPIRED': return c.yellow('EXPIRED');
    case 'BLOCKED': return c.red('BLOCKED');
    default: return status;
  }
}

function formatDomainLine(project: {
  previewDomain?: PreviewDomain;
  effectivePreviewDomain?: PreviewDomain;
  shortDomainUnlocked?: boolean;
}): string | undefined {
  const active = project.effectivePreviewDomain || project.previewDomain;
  if (!active) return undefined;
  if (project.previewDomain && project.effectivePreviewDomain && project.previewDomain !== project.effectivePreviewDomain) {
    return `${project.effectivePreviewDomain} (configured: ${project.previewDomain}, Pro required)`;
  }
  return active;
}

function printProjects(projects: ProjectItem[]): void {
  if (projects.length === 0) {
    console.log(c.dim('No projects yet. Run "previewship deploy ./dist" to create one.'));
    return;
  }
  for (const project of projects) {
    const access = project.passwordProtected ? 'PASSWORD' : project.projectVisibility;
    const domain = formatDomainLine(project);
    console.log(`#${project.id} ${c.bold(project.name)}  ${formatStatus(project.latestDeploymentStatus || project.urlStatus)}  ${access}`);
    console.log(`  URL: ${project.previewUrl ? c.cyan(project.previewUrl) : '-'}`);
    if (domain) {
      console.log(`  Domain: ${domain}`);
    }
    console.log(`  Deployments: ${project.deploymentCount}  Updated: ${formatDate(project.updatedAt)}`);
  }
}

function printProject(project: ProjectItem): void {
  const domain = formatDomainLine(project);
  console.log(`#${project.id} ${c.bold(project.name)}`);
  console.log(`Status: ${formatStatus(project.urlStatus)} / ${project.projectStatus}`);
  console.log(`Access: ${project.passwordProtected ? 'PASSWORD' : project.projectVisibility}`);
  console.log(`Preview URL: ${project.previewUrl ? c.cyan(project.previewUrl) : '-'}`);
  if (domain) {
    console.log(`Domain: ${domain}`);
  }
  if (typeof project.shortDomainUnlocked === 'boolean') {
    console.log(`Short domain (pvsh.net): ${project.shortDomainUnlocked ? 'unlocked' : 'Pro required'}`);
  }
  console.log(`Latest deployment: ${project.latestDeploymentId ? `#${project.latestDeploymentId}` : '-'}`);
  console.log(`Deployments: ${project.deploymentCount}`);
  console.log(`Can redeploy expired link: ${project.canRedeploy ? 'yes' : 'no'}`);
  console.log(`Updated: ${formatDate(project.updatedAt)}`);
}

function printProjectRenameResult(result: UpdateProjectSlugResponse): void {
  console.log(c.green('✓') + ` Updated project #${result.projectId}`);
  console.log(`Slug: ${result.slug}${result.previousSlug && result.previousSlug !== result.slug ? ` (was ${result.previousSlug})` : ''}`);
  const domain = formatDomainLine(result);
  if (domain) {
    console.log(`Domain: ${domain}`);
  }
  console.log(`Preview URL: ${c.cyan(result.previewUrl)}`);
}

function printDeployments(deployments: DeploymentListItem[], total: number): void {
  console.log(`Deployments: ${deployments.length}/${total}`);
  if (deployments.length === 0) return;
  for (const deployment of deployments) {
    const markers = [
      deployment.current ? 'current' : null,
      deployment.canRollback ? 'rollbackable' : null,
    ].filter(Boolean).join(', ');
    console.log(`#${deployment.deploymentId} ${c.bold(deployment.projectName)}  ${formatStatus(deployment.status)}${markers ? ` (${markers})` : ''}`);
    console.log(`  URL: ${deployment.previewUrl ? c.cyan(deployment.previewUrl) : '-'}`);
    console.log(`  Source: ${deployment.deploymentSource}  Created: ${formatDate(deployment.createdAt)}`);
  }
}

function printAccess(access: ProjectAccessResponse): void {
  console.log(`Project #${access.projectId}`);
  console.log(`Access: ${access.visibility}`);
  console.log(`Password protected: ${access.passwordProtected ? 'yes' : 'no'}`);
  if (access.proOnly) {
    console.log(c.dim('Password access is a Pro feature.'));
  }
}

function printVersions(versions: ProjectVersion[]): void {
  if (versions.length === 0) {
    console.log(c.dim('No versions found.'));
    return;
  }
  for (const version of versions) {
    const markers = [
      version.current ? 'current' : null,
      version.canRollback ? 'rollbackable' : null,
      version.retained ? 'retained' : 'artifact removed',
    ].filter(Boolean).join(', ');
    console.log(`#${version.deploymentId} ${formatStatus(version.status)} (${markers})`);
    console.log(`  URL: ${version.previewUrl ? c.cyan(version.previewUrl) : '-'}`);
    console.log(`  Created: ${formatDate(version.createdAt)}`);
  }
}

async function updateOrShowProjectAccess(projectId: number, args: string[]): Promise<ProjectAccessResponse> {
  if (args.includes('--public')) {
    return updateProjectAccess(projectId, { visibility: 'PUBLIC' });
  }
  if (args.includes('--password')) {
    let password = getArgValue(args, '--password');
    if (!password) {
      if (!process.stdin.isTTY) {
        throw new Error('Usage: previewship projects access <project-id> --password <password>');
      }
      password = await prompt('Project password: ', true);
    }
    return updateProjectAccess(projectId, { visibility: 'PASSWORD', password });
  }
  return getProjectAccess(projectId);
}

async function confirmProjectName(project: ProjectItem, args: string[], action: string): Promise<void> {
  const confirmedName = getArgValue(args, '--confirm');
  if (confirmedName === project.name) {
    return;
  }
  if (confirmedName) {
    throw new Error(`Confirmation mismatch. Expected --confirm "${project.name}".`);
  }
  if (!process.stdin.isTTY) {
    throw new Error(`Use --confirm "${project.name}" to ${action} project #${project.id}.`);
  }
  const answer = await prompt(`Type project name "${project.name}" to ${action}: `);
  if (answer !== project.name) {
    throw new Error('Confirmation mismatch. No changes were made.');
  }
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toISOString().replace('T', ' ').slice(0, 16);
}

function printCommandError(err: unknown, json: boolean): number {
  if (json) {
    console.log(JSON.stringify(formatErrorJson(err), null, 2));
  } else if (err instanceof ApiError) {
    console.error(c.red('✗') + ' ' + formatApiError(err));
  } else {
    console.error(c.red('✗') + ' ' + (err instanceof Error ? err.message : 'Unknown error'));
  }
  if (err instanceof ApiError && err.code === 'NO_API_KEY') {
    return EXIT_CONFIG_ERROR;
  }
  return isNetworkError(err) ? EXIT_NETWORK_ERROR : EXIT_BUSINESS_ERROR;
}

/** 判断是否为网络错误 */
function isNetworkError(err: unknown): boolean {
  if (err instanceof TypeError && (err as Error).message?.includes('fetch')) return true;
  if (err instanceof Error && err.message.includes('timed out')) return true;
  return false;
}

/** 复制文本到剪贴板 */
async function copyToClipboard(text: string): Promise<void> {
  const { execFile } = await import('node:child_process');
  return new Promise((resolve, reject) => {
    const proc = process.platform === 'darwin'
      ? execFile('pbcopy', [], (err) => (err ? reject(err) : resolve()))
      : process.platform === 'win32'
        ? execFile('clip', [], (err) => (err ? reject(err) : resolve()))
        : execFile('xclip', ['-selection', 'clipboard'], (err) => (err ? reject(err) : resolve()));
    proc.stdin?.write(text);
    proc.stdin?.end();
  });
}

// ========== 主入口 ==========

async function main() {
  const rawArgs = process.argv.slice(2);
  const command = rawArgs[0];
  const args = rawArgs.slice(1);

  // 版本号
  if (!command || command === '--version' || command === '-v') {
    if (!command) {
      console.log(HELP_TEXT);
      process.exit(EXIT_SUCCESS);
    }
    console.log(CLI_VERSION);
    process.exit(EXIT_SUCCESS);
  }

  // 帮助
  if (command === '--help' || command === '-h' || command === 'help') {
    console.log(HELP_TEXT);
    process.exit(EXIT_SUCCESS);
  }

  let exitCode: number;

  switch (command) {
    case 'login':
      exitCode = await cmdLogin(args);
      break;
    case 'claim':
      exitCode = await cmdClaim(args);
      break;
    case 'logout':
      exitCode = await cmdLogout(args);
      break;
    case 'deploy':
      exitCode = await cmdDeploy(args);
      break;
    case 'arena':
      exitCode = await cmdArena(args);
      break;
    case 'status':
      exitCode = await cmdStatus(args);
      break;
    case 'deployments':
      exitCode = await cmdDeployments(args);
      break;
    case 'projects':
      exitCode = await cmdProjects(args);
      break;
    case 'usage':
      exitCode = await cmdUsage(args);
      break;
    case 'whoami':
      exitCode = await cmdWhoami(args);
      break;
    default:
      console.error(c.red(`Unknown command: ${command}`));
      console.error('Run "previewship --help" for usage.');
      exitCode = EXIT_CONFIG_ERROR;
  }

  process.exit(exitCode);
}

main().catch((err) => {
  console.error(err);
  process.exit(EXIT_BUSINESS_ERROR);
});
