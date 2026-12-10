import * as path from 'node:path';
import * as fs from 'node:fs';
import { ApiClient } from './api-client.js';
import { getApiKey, getServerUrl } from './config.js';
import { contentCheckFailureMessage } from './content-risk.js';
import { deleteGuestSession, getActiveGuestSession, saveGuestSession } from './guest-sessions.js';
import { packDirectory, packHtmlFile, packMarkdownFile, packPdfFile, hasPdfSignature, DEFAULT_EXCLUDE_PATTERNS } from './zipper.js';
import { ApiError } from './types.js';
import type {
  CreateGuestDeploymentResponse,
  DeployOptions,
  DeployResult,
  DeploymentDetail,
  DeploymentListResponse,
  ProjectAccessResponse,
  ProjectAccessUpdate,
  ProjectItem,
  ProjectVersionsResponse,
  ProjectsResponse,
  RedeployLatestResponse,
  RollbackProjectVersionResponse,
  UsageResponse,
} from './types.js';

/** 轮询间隔（毫秒） */
const POLL_INTERVAL_MS = 3000;
/** 轮询超时（毫秒） */
const POLL_TIMEOUT_MS = 300_000;
/** 默认认领页基地址（统一通过 URL Fragment #claim= 传递令牌，避免泄露到日志或 Referer） */
const CLAIM_PAGE_BASE_URL = 'https://previewship.com/try';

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
 * 优先从环境变量读取，其次配置文件
 */
function createClient(): ApiClient {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new ApiError(401, 'NO_API_KEY', 'API Key not configured. Run "previewship login" or set PREVIEWSHIP_API_KEY environment variable.');
  }
  return new ApiClient(getServerUrl(), apiKey);
}

/** 部署目录、单个 HTML、Markdown 或 PDF 文件（核心函数，供 CLI 和 MCP 调用） */
export async function deploy(options: DeployOptions = {}): Promise<DeployResult> {
  const apiKey = getApiKey();
  const serverUrl = getServerUrl();

  // 无 API Key 时：显式 --require-auth 或密码保护模式必须保持报错 NO_API_KEY
  if (!apiKey) {
    if (options.requireAuth) {
      throw new ApiError(401, 'NO_API_KEY', 'API Key not configured. Run "previewship login" or set PREVIEWSHIP_API_KEY environment variable.');
    }
    if (options.visibility === 'PASSWORD' || options.password) {
      throw new ApiError(401, 'NO_API_KEY', 'Password-protected previews require an API Key. Run "previewship login" or set PREVIEWSHIP_API_KEY environment variable.');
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

  // 确定部署输入
  const deployPath = path.resolve(options.path || '.');
  if (!fs.existsSync(deployPath)) {
    return {
      success: false,
      error: { code: 'INVALID_PATH', message: `Path not found: ${deployPath}` },
    };
  }

  const stat = fs.statSync(deployPath);
  const isHtmlFile = stat.isFile() && /\.html?$/i.test(deployPath);
  const isMarkdownFile = stat.isFile() && /\.(md|markdown)$/i.test(deployPath);
  const isPdfFile = stat.isFile() && /\.pdf$/i.test(deployPath);
  if (!stat.isDirectory() && !isHtmlFile && !isMarkdownFile && !isPdfFile) {
    return {
      success: false,
      error: { code: 'INVALID_PATH', message: `Deploy path must be a directory, a .html file, a .md file, or a .pdf file: ${deployPath}` },
    };
  }
  if (isPdfFile && !hasPdfSignature(deployPath)) {
    return {
      success: false,
      error: { code: 'INVALID_PDF_FILE', message: `PDF file is invalid or corrupted: ${deployPath}` },
    };
  }

  // 确定项目名
  const projectName = (options.projectName || path.basename(deployPath, path.extname(deployPath))).trim();
  if (!projectName) {
    return {
      success: false,
      error: { code: 'INVALID_PROJECT_NAME', message: 'Project name cannot be empty.' },
    };
  }
  if (projectName.length > 180) {
    return {
      success: false,
      error: { code: 'INVALID_PROJECT_NAME', message: 'Project name is too long. Use a shorter name, for example: my-html-preview.' },
    };
  }

  // 打包
  const packed = isHtmlFile
    ? await packHtmlFile(deployPath)
    : isMarkdownFile
      ? await packMarkdownFile(deployPath)
      : isPdfFile
        ? await packPdfFile(deployPath)
        : await packDirectory(deployPath, [...DEFAULT_EXCLUDE_PATTERNS, ...(options.excludePatterns || [])]);
  const { buffer: zipBuffer, fileCount } = packed;

  if (zipBuffer.length === 0 || fileCount === 0) {
    return {
      success: false,
      error: { code: 'EMPTY_DIRECTORY', message: 'No deployable files found in the directory.' },
    };
  }

  // 已配置 API Key 时严格走既有认证部署路径，保持 100% 向后兼容
  if (apiKey) {
    const client = new ApiClient(serverUrl, apiKey);
    const created = await client.createDeployment(projectName, zipBuffer, options.source || 'CLI', {
      visibility: options.visibility,
      password: options.password,
    });
    const detail = await pollDeployment(client, created.deploymentId);
    return buildDeployResult(detail, {
      fileCount,
      zipSizeBytes: zipBuffer.length,
      fallbackVisibility: created.visibility,
    });
  }

  // 无 API Key 且未要求鉴权：自动走免登录 24h 匿名游客部署通道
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
    projectId: created.projectId,
    projectName: created.projectName || projectName,
    previewUrl: created.previewUrl,
    claimToken: created.claimToken,
    expiresAt: created.expiresAt,
    serverUrl,
  });

  const detail = await pollGuestDeployment(client, created.deploymentId, created.claimToken);

  if (detail.status === 'EXPIRED') {
    safeDeleteGuestSession(deployPath, projectName);
  } else if (detail.status === 'READY') {
    safeSaveGuestSession(deployPath, projectName, {
      projectId: detail.projectId ?? created.projectId,
      projectName: detail.projectName || created.projectName || projectName,
      previewUrl: detail.previewUrl || created.previewUrl,
      claimToken: created.claimToken,
      expiresAt: detail.previewExpiresAt || created.expiresAt,
      serverUrl,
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
    fallbackVisibility?: DeploymentDetail['visibility'];
    isGuest?: boolean;
    expiresAt?: string;
    claimUrl?: string;
  },
): DeployResult {
  const previewUrl = detail.previewUrl || meta.fallbackPreviewUrl || undefined;
  const guestFields = meta.isGuest
    ? {
        isGuest: true as const,
        expiresAt: meta.expiresAt,
        ...(meta.claimUrl ? { claimUrl: meta.claimUrl } : {}),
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
    status: detail.status,
    urlStatus: detail.urlStatus,
    ...guestFields,
    contentRisk: detail.contentRisk,
    error: {
      code: detail.failureCode || (detail.urlStatus === 'BLOCKED' ? 'CONTENT_RISK_HIGH'
        : detail.status === 'FAILED' ? 'DEPLOYMENT_FAILED' : `DEPLOYMENT_${detail.status}`),
      message: contentCheckFailureMessage(detail) ?? (detail.errorMessage || `Deployment ended with status ${detail.status}.`),
      details: detail.contentRisk ? { contentRisk: detail.contentRisk } : undefined,
    },
  };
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

/**
 * 查询部署状态
 */
export async function getStatus(deploymentId: number): Promise<DeploymentDetail> {
  const client = createClient();
  return client.getDeployment(deploymentId);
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
  return pollUntilTerminal(() => client.getDeployment(deploymentId));
}

/**
 * 轮询匿名游客部署状态直到终态或超时（通过 POST /public/guest/deployments/lookup 请求体传递凭据）
 */
async function pollGuestDeployment(client: ApiClient, expectedDeploymentId: number, claimToken: string): Promise<DeploymentDetail> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const detail = await client.lookupGuestDeployment(claimToken);
    // lookup 返回该项目最新一条部署；若短暂读到早于本次创建的旧部署记录则继续等待
    if (
      detail.deploymentId >= expectedDeploymentId &&
      ['READY', 'FAILED', 'BLOCKED', 'EXPIRED', 'SUPERSEDED'].includes(detail.status)
    ) {
      return detail;
    }
    await sleep(POLL_INTERVAL_MS);
  }

  throw new Error('Deployment timed out (over 5 minutes). Check the console for details.');
}

/** 公共终态轮询器 */
async function pollUntilTerminal(fetchDetail: () => Promise<DeploymentDetail>): Promise<DeploymentDetail> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const detail = await fetchDetail();
    if (['READY', 'FAILED', 'BLOCKED', 'EXPIRED', 'SUPERSEDED'].includes(detail.status)) {
      return detail;
    }
    await sleep(POLL_INTERVAL_MS);
  }

  throw new Error('Deployment timed out (over 5 minutes). Check the console for details.');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
