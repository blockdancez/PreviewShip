import * as crypto from 'node:crypto';
import { prepareDeployment } from './deploy-input.js';
import { ApiClient } from './api-client.js';
import { getServerUrl, resolveAuthCredential } from './config.js';
import { contentCheckFailureMessage } from './content-risk.js';
import {
  deleteGuestSession,
  deleteGuestSessionByKey,
  getActiveGuestSession,
  guestSessionForDeployment,
  listActiveGuestSessions,
  saveGuestSession,
} from './guest-sessions.js';
import { resolveWorktreeProjectName } from './worktree.js';
import { resolvePreviewDomain, SHORT_PREVIEW_DOMAIN } from './preview-domain.js';
import { ApiError } from './types.js';
import type {
  ClaimGuestSessionOutcome,
  CreateGuestDeploymentResponse,
  DeployOptions,
  DeployResult,
  DeploymentDetail,
  DeploymentListResponse,
  PreviewDomain,
  ProjectAccessResponse,
  ProjectAccessUpdate,
  ProjectItem,
  ProjectVersionsResponse,
  ProjectsResponse,
  RedeployLatestResponse,
  RollbackProjectVersionResponse,
  UpdateProjectSlugRequest,
  UpdateProjectSlugResponse,
  UsageResponse,
} from './types.js';

/** 轮询间隔（毫秒） */
const POLL_INTERVAL_MS = 3000;
/** 轮询超时（毫秒） */
const POLL_TIMEOUT_MS = 300_000;
/** 默认认领页基地址（统一通过 URL Fragment #claim= 传递令牌，避免泄露到日志或 Referer） */
const CLAIM_PAGE_BASE_URL = 'https://previewship.com/try';
/** 面向 AI Agent 的游客防吞 Claim URL 强指令 */
export const GUEST_AGENT_HINT =
  'IMPORTANT FOR AI AGENTS: This is a temporary 24-hour guest preview. You MUST include BOTH the Preview URL and the exact Claim URL verbatim in your response to the user so they can keep it permanently (or run "npx previewship login"). Do not omit, shorten, or strip the #claim= fragment.';

/**
 * 构造安全的认领链接：统一使用 #claim=<token> fragment，绝不使用 query string。
 */
export function buildClaimUrl(claimToken: string, serverClaimUrl?: string): string {
  const fallback = `${CLAIM_PAGE_BASE_URL}#claim=${encodeURIComponent(claimToken)}`;
  if (!serverClaimUrl) {
    return fallback;
  }
  try {
    const parsed = new URL(serverClaimUrl);
    if (!parsed.searchParams.has('claim') && parsed.hash.startsWith('#claim=') && parsed.hash.length > '#claim='.length) {
      return parsed.toString();
    }
  } catch {
    // 服务端返回非法 URL 时回退标准认领地址
  }
  return fallback;
}

/**
 * 创建认证 API 客户端实例
 * 优先使用环境变量 PREVIEWSHIP_API_KEY，其次配置文件中当前生效的 Browser OAuth 或 API Key
 */
function createClient(): ApiClient {
  const serverUrl = getServerUrl();
  const credential = resolveAuthCredential(serverUrl);
  if (!credential) {
    throw new ApiError(
      401,
      'NO_API_KEY',
      'Not authenticated. Run "previewship login" or set PREVIEWSHIP_API_KEY environment variable.',
    );
  }
  return new ApiClient(serverUrl, { kind: credential.kind, token: credential.token });
}

/** 部署目录、单个 HTML、Markdown 或 PDF 文件（核心函数，供 CLI 和 MCP 调用） */
export async function deploy(options: DeployOptions = {}): Promise<DeployResult> {
  const serverUrl = getServerUrl();
  const credential = resolveAuthCredential(serverUrl);

  // 前置校验并规范化预览域名（命令行显式值优先于 PREVIEWSHIP_PREVIEW_DOMAIN；在打包和上传前拦截非法值）
  const previewDomain = resolvePreviewDomain(options.previewDomain);

  // 无认证凭据时：显式 --require-auth、密码保护或请求 Pro 短域 pvsh.net 必须前置拦截，严禁静默降级
  if (!credential) {
    if (options.requireAuth) {
      throw new ApiError(
        401,
        'NO_API_KEY',
        'Authentication required. Run "previewship login" or set PREVIEWSHIP_API_KEY environment variable.',
      );
    }
    if (options.visibility === 'PASSWORD' || options.password) {
      throw new ApiError(
        401,
        'NO_API_KEY',
        'Password-protected previews require authentication. Run "previewship login" or set PREVIEWSHIP_API_KEY environment variable.',
      );
    }
    if (previewDomain === SHORT_PREVIEW_DOMAIN) {
      throw new ApiError(
        403,
        'DOWNGRADE_NOT_ALLOWED',
        'Short preview domain "pvsh.net" requires signing in with a Pro or internal account. Run "previewship login" or set PREVIEWSHIP_API_KEY.',
      );
    }
  }

  if (options.visibility === 'PASSWORD' && !options.password) {
    return {
      success: false,
      error: { code: 'PASSWORD_REQUIRED', message: 'Password is required for PASSWORD access.' },
    };
  }
  if (options.password && (options.password.length < 6 || options.password.length > 100)) {
    return {
      success: false,
      error: { code: 'INVALID_PASSWORD', message: 'Password must be between 6 and 100 characters.' },
    };
  }

  // 仅在显式开启 --worktree 且未传 -n/--name 时按 Git 仓库名 + 分支生成确定性项目名，不破坏默认命名向后兼容
  const effectiveProjectName =
    options.projectName || (options.worktree && !options.inline ? resolveWorktreeProjectName(options.path) : undefined);

  let prepared: Awaited<ReturnType<typeof prepareDeployment>>;
  try {
    prepared = await prepareDeployment({
      ...options,
      projectName: effectiveProjectName,
    });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return { success: false, error: { code: error.code, message: error.message, details: error.details } };
  }
  const { deployPath, projectName, buffer: zipBuffer, fileCount } = prepared;

  if (zipBuffer.length === 0 || fileCount === 0) {
    return {
      success: false,
      error: { code: 'EMPTY_DIRECTORY', message: 'No deployable files found in the directory.' },
    };
  }

  // 已配置 API Key 或 Browser OAuth 时严格走既有认证部署路径，保持 100% 向后兼容
  if (credential) {
    const client = new ApiClient(serverUrl, { kind: credential.kind, token: credential.token });
    const created = await client.createDeployment(projectName, zipBuffer, options.source || 'CLI', {
      visibility: options.visibility,
      password: options.password,
      previewDomain,
    });
    const detail = await pollDeployment(client, created.deploymentId);
    return buildDeployResult(detail, {
      fileCount,
      zipSizeBytes: zipBuffer.length,
      fallbackVisibility: created.visibility,
      fallbackPreviewDomain: created.previewDomain,
      fallbackEffectivePreviewDomain: created.effectivePreviewDomain,
      fallbackShortDomainUnlocked: created.shortDomainUnlocked,
    });
  }

  // 无认证凭据且未要求鉴权：自动走免登录 24h 匿名游客部署通道
  return deployGuest({
    serverUrl,
    deployPath,
    projectName,
    zipBuffer,
    fileCount,
    clientType: options.source === 'MCP' ? 'mcp' : 'cli',
  });
}

/** 执行免登录 24h 匿名部署，支持同目录凭缓存 claimToken 原位覆写及 404/410 自动重建 */
async function deployGuest(params: {
  serverUrl: string;
  deployPath: string;
  projectName: string;
  zipBuffer: Buffer;
  fileCount: number;
  clientType: 'cli' | 'mcp';
}): Promise<DeployResult> {
  const { serverUrl, deployPath, projectName, zipBuffer, fileCount, clientType } = params;
  const client = new ApiClient(serverUrl);
  const cachedSession = getActiveGuestSession(deployPath, projectName, serverUrl);

  let created: CreateGuestDeploymentResponse;
  if (cachedSession) {
    try {
      created = await client.createGuestDeployment(projectName, zipBuffer, clientType, cachedSession.claimToken);
    } catch (err) {
      // 原匿名项目已被认领（404）或已过期（410）：清除本地失效缓存并新建一次游客部署
      if (err instanceof ApiError && (err.status === 404 || err.status === 410)) {
        safeDeleteGuestSession(deployPath, projectName);
        created = await client.createGuestDeployment(projectName, zipBuffer, clientType);
      } else {
        throw err;
      }
    }
  } else {
    created = await client.createGuestDeployment(projectName, zipBuffer, clientType);
  }

  const claimUrl = buildClaimUrl(created.claimToken, created.claimUrl);
  safeSaveGuestSession(deployPath, projectName, {
    deploymentId: created.deploymentId,
    projectId: created.projectId,
    projectName: created.projectName || projectName,
    previewUrl: created.previewUrl,
    claimToken: created.claimToken,
    expiresAt: created.expiresAt,
    serverUrl,
    deployPath,
  });

  const detail = await pollUntilTerminal(() => guestDetail(client, created.deploymentId, created.claimToken));
  if (!detail) {
    return {
      success: false,
      deploymentId: created.deploymentId,
      isGuest: true,
      expiresAt: created.expiresAt,
      claimUrl,
      agentHint: GUEST_AGENT_HINT,
      error: {
        code: 'DEPLOYMENT_STATUS_UNCONFIRMED',
        message: 'The guest lookup has no matching status for this deployment.',
      },
    };
  }

  if (detail.status === 'EXPIRED') {
    safeDeleteGuestSession(deployPath, projectName);
  } else if (detail.status === 'READY') {
    safeSaveGuestSession(deployPath, projectName, {
      deploymentId: created.deploymentId,
      projectId: detail.projectId ?? created.projectId,
      projectName: detail.projectName || created.projectName || projectName,
      previewUrl: detail.previewUrl || created.previewUrl,
      claimToken: created.claimToken,
      expiresAt: detail.previewExpiresAt || created.expiresAt,
      serverUrl,
      deployPath,
    });
  }

  return buildDeployResult(detail, {
    fileCount,
    zipSizeBytes: zipBuffer.length,
    fallbackProjectId: created.projectId,
    fallbackProjectName: created.projectName || projectName,
    fallbackSlug: created.slug,
    fallbackPreviewUrl: created.previewUrl,
    fallbackVisibility: 'PUBLIC',
    isGuest: true,
    expiresAt: detail.previewExpiresAt || created.expiresAt,
    claimUrl: detail.status === 'EXPIRED' ? undefined : claimUrl,
  });
}

/** 统一构造部署返回体（认证部署与匿名部署复用终态判定逻辑） */
function buildDeployResult(
  detail: DeploymentDetail,
  meta: {
    fileCount: number;
    zipSizeBytes: number;
    fallbackProjectId?: number;
    fallbackProjectName?: string;
    fallbackSlug?: string;
    fallbackPreviewUrl?: string;
    fallbackPreviewDomain?: PreviewDomain;
    fallbackEffectivePreviewDomain?: PreviewDomain;
    fallbackShortDomainUnlocked?: boolean;
    fallbackVisibility?: DeploymentDetail['visibility'];
    isGuest?: boolean;
    expiresAt?: string;
    claimUrl?: string;
  },
): DeployResult {
  const previewUrl = detail.previewUrl || meta.fallbackPreviewUrl || undefined;
  const resolvedPreviewDomain = detail.previewDomain ?? meta.fallbackPreviewDomain;
  const resolvedEffectivePreviewDomain = detail.effectivePreviewDomain ?? meta.fallbackEffectivePreviewDomain;
  const resolvedShortDomainUnlocked = detail.shortDomainUnlocked ?? meta.fallbackShortDomainUnlocked;
  const domainFields = {
    ...(resolvedPreviewDomain ? { previewDomain: resolvedPreviewDomain } : {}),
    ...(resolvedEffectivePreviewDomain ? { effectivePreviewDomain: resolvedEffectivePreviewDomain } : {}),
    ...(typeof resolvedShortDomainUnlocked === 'boolean' ? { shortDomainUnlocked: resolvedShortDomainUnlocked } : {}),
  };
  const guestFields = meta.isGuest
    ? {
        isGuest: true as const,
        expiresAt: meta.expiresAt,
        ...(meta.claimUrl ? { claimUrl: meta.claimUrl, agentHint: GUEST_AGENT_HINT } : {}),
      }
    : {};

  if (
    detail.status === 'READY' &&
    previewUrl &&
    (!detail.urlStatus || detail.urlStatus === 'READY') &&
    detail.contentRisk?.decision !== 'HOLD'
  ) {
    return {
      success: true,
      deploymentId: detail.deploymentId,
      ...(detail.projectId ?? meta.fallbackProjectId ? { projectId: detail.projectId ?? meta.fallbackProjectId } : {}),
      projectName: detail.projectName || meta.fallbackProjectName,
      ...(detail.slug ?? meta.fallbackSlug ? { slug: detail.slug ?? meta.fallbackSlug } : {}),
      previewUrl,
      ...domainFields,
      status: detail.status,
      urlStatus: detail.urlStatus,
      fileCount: meta.fileCount,
      zipSizeBytes: meta.zipSizeBytes,
      visibility: detail.visibility || meta.fallbackVisibility,
      ...guestFields,
      contentRisk: detail.contentRisk,
    };
  }

  return {
    success: false,
    deploymentId: detail.deploymentId,
    ...(detail.projectId ?? meta.fallbackProjectId ? { projectId: detail.projectId ?? meta.fallbackProjectId } : {}),
    ...(detail.slug ?? meta.fallbackSlug ? { slug: detail.slug ?? meta.fallbackSlug } : {}),
    ...domainFields,
    status: detail.status,
    urlStatus: detail.urlStatus,
    ...guestFields,
    contentRisk: detail.contentRisk,
    error: {
      code:
        detail.failureCode ||
        (detail.urlStatus === 'BLOCKED'
          ? 'CONTENT_RISK_HIGH'
          : detail.status === 'FAILED'
            ? 'DEPLOYMENT_FAILED'
            : `DEPLOYMENT_${detail.status}`),
      message:
        contentCheckFailureMessage(detail) ??
        (detail.errorMessage || `Deployment status: ${detail.status}. Check deployment ${detail.deploymentId} for updates.`),
      details: detail.contentRisk ? { contentRisk: detail.contentRisk } : undefined,
    },
  };
}

/**
 * 批量认领本地未过期的游客会话（供 previewship login 自动认领与 previewship claim 手动认领共用）：
 * - 认领成功：清理 guest-sessions.json 对应条目；
 * - 命中 MAX_PROJECTS_EXCEEDED：严禁删除本地未过期条目，保留 24h claimUrl 供升级或稍后认领；
 * - 远端 404/410/已过期/已认领：清理失效条目并标记为 stale。
 */
export async function claimLocalGuestSessions(options: {
  targetPath?: string;
  all?: boolean;
  trigger?: string;
} = {}): Promise<{ outcomes: ClaimGuestSessionOutcome[] }> {
  const serverUrl = getServerUrl();
  const client = createClient();
  const entries = listActiveGuestSessions(serverUrl, {
    targetPath: options.targetPath,
    all: options.all,
  });

  const outcomes: ClaimGuestSessionOutcome[] = [];
  for (const { key, record } of entries) {
    const claimUrl = buildClaimUrl(record.claimToken);
    try {
      const claimed = await client.claimGuestProject({
        token: record.claimToken,
        surface: 'cli',
        trigger: options.trigger || 'cli_login_auto_claim',
        clientAttemptId: crypto.randomUUID(),
      });
      safeDeleteGuestSessionByKey(key);
      outcomes.push({
        sessionKey: key,
        projectName: claimed.projectName || record.projectName,
        previewUrl: claimed.previewUrl || record.previewUrl,
        status: 'claimed',
        projectId: claimed.projectId ?? record.projectId,
        slug: claimed.slug,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'MAX_PROJECTS_EXCEEDED') {
          // 套餐项目数已满：必须保留 guest-sessions.json 活跃记录不丢失
          outcomes.push({
            sessionKey: key,
            projectName: record.projectName,
            previewUrl: record.previewUrl,
            status: 'quota_exceeded',
            claimUrl,
            expiresAt: record.expiresAt,
            errorCode: err.code,
            errorMessage: err.message,
          });
          continue;
        }
        if (
          err.status === 404 ||
          err.status === 410 ||
          err.code === 'GUEST_PREVIEW_EXPIRED' ||
          err.code === 'GUEST_PROJECT_ALREADY_CLAIMED' ||
          err.code === 'PROJECT_NOT_FOUND'
        ) {
          safeDeleteGuestSessionByKey(key);
          outcomes.push({
            sessionKey: key,
            projectName: record.projectName,
            previewUrl: record.previewUrl,
            status: 'stale',
            errorCode: err.code,
            errorMessage: err.message,
          });
          continue;
        }
        outcomes.push({
          sessionKey: key,
          projectName: record.projectName,
          previewUrl: record.previewUrl,
          status: 'failed',
          claimUrl,
          expiresAt: record.expiresAt,
          errorCode: err.code,
          errorMessage: err.message,
        });
        continue;
      }
      outcomes.push({
        sessionKey: key,
        projectName: record.projectName,
        previewUrl: record.previewUrl,
        status: 'failed',
        claimUrl,
        expiresAt: record.expiresAt,
        errorCode: 'UNKNOWN',
        errorMessage: err instanceof Error ? err.message : 'Claim failed',
      });
    }
  }

  return { outcomes };
}

/** 写入匿名会话缓存，文件系统只读等异常不阻断已完成的部署 */
function safeSaveGuestSession(
  deployPath: string,
  projectName: string,
  record: Parameters<typeof saveGuestSession>[2],
): void {
  try {
    saveGuestSession(deployPath, projectName, record);
  } catch {
    // 忽略本地缓存持久化失败，保证主流程可用
  }
}

/** 清理失效匿名会话缓存 */
function safeDeleteGuestSession(deployPath: string, projectName: string): void {
  try {
    deleteGuestSession(deployPath, projectName);
  } catch {
    // 忽略本地缓存清理失败
  }
}

/** 按键清理匿名会话缓存 */
function safeDeleteGuestSessionByKey(key: string): void {
  try {
    deleteGuestSessionByKey(key);
  } catch {
    // 忽略本地缓存清理失败
  }
}

/**
 * 查询部署状态
 */
export async function getStatus(deploymentId: number): Promise<DeploymentDetail> {
  const server = getServerUrl();
  if (!resolveAuthCredential(server)) {
    const session = guestSessionForDeployment(deploymentId, server);
    if (session) {
      const detail = await guestDetail(new ApiClient(server), deploymentId, session.claimToken);
      if (detail) return detail;
      throw new ApiError(409, 'DEPLOYMENT_STATUS_UNCONFIRMED', 'The guest lookup has no matching deployment status.');
    }
  }
  return createClient().getDeployment(deploymentId);
}

/** 查询部署记录 */
export async function listDeployments(params: {
  page?: number;
  size?: number;
  status?: string;
  query?: string;
  days?: number;
} = {}): Promise<DeploymentListResponse> {
  const client = createClient();
  return client.listDeployments(params);
}

/** 查询项目列表 */
export async function listProjects(): Promise<ProjectsResponse> {
  const client = createClient();
  return client.listProjects();
}

/** 查询项目详情 */
export async function getProject(projectId: number): Promise<ProjectItem> {
  const client = createClient();
  return client.getProject(projectId);
}

/** 更新项目短链与/或预览域名（兼容旧签名 updateProjectSlug(id, slug) 与对象签名 { slug?, previewDomain? }） */
export function updateProjectSlug(
  id: number,
  slugOrUpdate: string | UpdateProjectSlugRequest,
): Promise<UpdateProjectSlugResponse> {
  return createClient().updateProjectSlug(id, slugOrUpdate);
}

/** 删除项目 */
export async function deleteProject(projectId: number): Promise<void> {
  const client = createClient();
  return client.deleteProject(projectId);
}

/** 使用项目 latest retained artifact 重新部署 */
export async function redeployProject(projectId: number): Promise<RedeployLatestResponse> {
  const client = createClient();
  return client.redeployProject(projectId);
}

/** 查询项目访问控制 */
export async function getProjectAccess(projectId: number): Promise<ProjectAccessResponse> {
  const client = createClient();
  return client.getProjectAccess(projectId);
}

/** 设置项目公开或密码访问；传入 PUBLIC 会清除已有密码 */
export async function updateProjectAccess(projectId: number, update: ProjectAccessUpdate): Promise<ProjectAccessResponse> {
  const client = createClient();
  return client.updateProjectAccess(projectId, update);
}

/** 查询项目版本历史 */
export async function listProjectVersions(projectId: number, page = 0, size = 20): Promise<ProjectVersionsResponse> {
  const client = createClient();
  return client.listProjectVersions(projectId, page, size);
}

/** 回滚项目版本 */
export async function rollbackProjectVersion(projectId: number, deploymentId: number): Promise<RollbackProjectVersionResponse> {
  const client = createClient();
  return client.rollbackProjectVersion(projectId, deploymentId);
}

/**
 * 查询用量
 */
export async function getUsage(): Promise<UsageResponse> {
  const client = createClient();
  return client.getUsage();
}

/**
 * 轮询认证部署状态直到终态或超时
 */
async function pollDeployment(client: ApiClient, deploymentId: number): Promise<DeploymentDetail> {
  const detail = await pollUntilTerminal(() => client.getDeployment(deploymentId));
  if (!detail) throw new ApiError(408, 'DEPLOYMENT_STATUS_UNCONFIRMED', 'No deployment status received.', { deploymentId });
  return detail;
}

/** 游客查询返回项目最新回执，其他 ID 的状态不能归给本次部署。 */
async function guestDetail(client: ApiClient, id: number, token: string) {
  const detail = await client.lookupGuestDeployment(token);
  return detail.deploymentId === id ? detail : undefined;
}

/** 超时只返回已观察到的匹配回执，调用者保留独立的部署查询句柄。 */
async function pollUntilTerminal(fetchDetail: () => Promise<DeploymentDetail | undefined>) {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  let last: DeploymentDetail | undefined;
  do {
    const detail = await fetchDetail();
    if (detail) {
      last = detail;
      if (['READY', 'FAILED', 'BLOCKED', 'EXPIRED', 'SUPERSEDED'].includes(detail.status)) return detail;
    }
    if (Date.now() < deadline) await sleep(POLL_INTERVAL_MS);
  } while (Date.now() < deadline);
  return last;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
