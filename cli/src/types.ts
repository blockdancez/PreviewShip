/**
 * API 请求/响应类型定义
 * 与后端 PluginApiController 契约对齐
 */

/** 允许配置的预览域名（与后端 PreviewDomainPolicy 对齐） */
export type PreviewDomain = 'previewship.net' | 'pvsh.net';

// POST /v1/deployments 响应
export interface CreateDeploymentResponse {
  deploymentId: number;
  status: string;
  deploymentSource?: string;
  createdAt: string;
  visibility?: ProjectVisibility;
  previewDomain?: PreviewDomain;
  effectivePreviewDomain?: PreviewDomain;
  shortDomainUnlocked?: boolean;
}

// POST /public/guest/deployments 响应
export interface CreateGuestDeploymentResponse {
  projectId: number;
  projectName: string;
  slug?: string;
  deploymentId: number;
  status: string;
  claimToken: string;
  claimUrl?: string;
  previewUrl: string;
  expiresAt: string;
  isGuest?: boolean;
}

// GET /v1/deployments/{id} 与 POST /public/guest/deployments/lookup 响应
export interface DeploymentDetail {
  deploymentId: number;
  projectId?: number;
  projectName: string;
  slug?: string;
  deploymentSource?: string;
  status: DeploymentStatus;
  urlStatus?: 'READY' | 'BLOCKED' | 'EXPIRED' | 'UNAVAILABLE';
  contentRestricted?: boolean;
  previewUrl: string | null;
  previewDomain?: PreviewDomain;
  effectivePreviewDomain?: PreviewDomain;
  shortDomainUnlocked?: boolean;
  previewExpiresAt?: string | null;
  errorMessage?: string | null;
  failureCode?: string | null;
  contentRisk?: ContentRiskReview | null;
  contentCheckRetryAvailable?: boolean;
  contentCheckRetryExpiresAt?: string | null;
  visibility?: ProjectVisibility;
  createdAt: string;
  updatedAt: string;
}

export type DeploymentStatus = 'QUEUED' | 'BUILDING' | 'READY' | 'SUPERSEDED' | 'FAILED' | 'EXPIRED' | 'BLOCKED';
export interface ContentRiskReview {
  status: 'PENDING' | 'CHECKING' | 'RETRYING' | 'COMPLETED';
  attempt?: number;
  maxAttempts?: number;
  nextRetryAt?: string | null;
  /** 后端确认完整高置信安全复核；缺字段时不推断可恢复。 */
  verifiedSafeRecheck?: boolean;
  decision: 'PASS' | 'HOLD' | 'UNKNOWN';
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'UNKNOWN';
  score: number | null;
  policyVersion: string;
  contentHash: string;
  findings: { reasonCode: string; file: string; line: number; reason: string; suggestion: string }[];
  notificationStatus: 'PENDING' | 'ACCEPTED' | 'RETRYING' | 'SKIPPED_NO_RECIPIENT' | 'SKIPPED' | 'SUPERSEDED';
}
export type ProjectVisibility = 'PUBLIC' | 'PASSWORD' | 'PRIVATE';

export interface ProjectItem {
  id: number;
  name: string;
  slug?: string;
  latestDeploymentId: number | null;
  latestDeploymentStatus: DeploymentStatus | null;
  latestDeploymentSource: string | null;
  latestDeployedAt: string | null;
  deploymentCount: number;
  previewUrl: string | null;
  previewDomain?: PreviewDomain;
  effectivePreviewDomain?: PreviewDomain;
  shortDomainUnlocked?: boolean;
  previewExpiresAt: string | null;
  projectStatus: string;
  projectVisibility: ProjectVisibility;
  passwordProtected: boolean;
  abuseBlockedAt: string | null;
  abuseBlockedReason: string | null;
  urlStatus: string;
  canRedeploy: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectsResponse {
  projects: ProjectItem[];
}

export interface DeploymentListItem {
  deploymentId: number;
  projectId: number;
  projectName: string;
  status: DeploymentStatus;
  deploymentSource: string;
  previewUrl: string | null;
  previewExpiresAt: string | null;
  current: boolean;
  canRollback: boolean;
  createdAt: string;
}

export interface DeploymentListResponse {
  content: DeploymentListItem[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  statusCounts: Record<string, number>;
}

export interface ProjectAccessResponse {
  projectId: number;
  visibility: ProjectVisibility;
  passwordProtected: boolean;
  proOnly: boolean;
}

export interface ProjectAccessUpdate {
  visibility: 'PUBLIC' | 'PASSWORD';
  password?: string;
}

/** PATCH /v1/projects/{id}/slug 请求体（至少提供 slug 或 previewDomain 之一） */
export interface UpdateProjectSlugRequest {
  slug?: string;
  previewDomain?: PreviewDomain;
}

/** PATCH /v1/projects/{id}/slug 响应体 */
export interface UpdateProjectSlugResponse {
  projectId: number;
  slug: string;
  previousSlug?: string;
  previewDomain?: PreviewDomain;
  effectivePreviewDomain?: PreviewDomain;
  shortDomainUnlocked?: boolean;
  previewUrl: string;
}

export interface ProjectVersion {
  deploymentId: number;
  deploymentSource?: string;
  status: DeploymentStatus;
  current: boolean;
  canRollback: boolean;
  retained: boolean;
  previewUrl: string | null;
  previewExpiresAt: string | null;
  artifactExpiresAt?: string | null;
  artifactDeletedAt?: string | null;
  createdAt: string;
}

export interface ProjectVersionsResponse {
  projectId: number;
  latestDeploymentId: number | null;
  limit: number;
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  versions: ProjectVersion[];
}

export interface RollbackProjectVersionResponse {
  rolledBack?: boolean;
  deploymentId: number;
  previewUrl: string | null;
  status?: DeploymentStatus;
  deploymentSource?: string;
}

export interface RedeployLatestResponse {
  deploymentId: number;
  projectId: number;
  status: DeploymentStatus;
  deploymentSource?: string;
  createdAt: string;
}

// 用量信息（2.2.2 内部账号商业上限显式返回 null）
export interface QuotaInfo {
  used: number;
  limit: number | null;
  resetAt: string;
}

// GET /v1/usage 响应（兼容旧版商业占位数值与 2.2.2 内部账号显式 null 商业限额）
export interface UsageResponse {
  accountType?: 'CUSTOMER' | 'INTERNAL';
  plan?: string;
  subscriptionPlan?: 'FREE' | 'PRO_MONTHLY' | 'PRO_YEARLY' | null;
  subscriptionStatus?: 'FREE' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | null;
  paidThrough?: string | null;
  autoRenews?: boolean;
  businessLimitsApplied?: boolean;
  maxUploadMb?: number;
  daily: QuotaInfo;
  monthly: QuotaInfo;
  monthlyUpload?: {
    usedMb: number;
    limitMb: number | null;
    resetAt: string;
  };
  concurrentBuilds?: {
    current: number;
    limit: number;
  };
  projects?: {
    used: number;
    limit: number | null;
  };
}

/**
 * API 错误，包含 HTTP 状态码和后端错误码
 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** 部署选项 */
export interface DeployOptions {
  /** 要部署的目录路径、单个 HTML、Markdown 或 PDF 文件路径（默认当前目录） */
  path?: string;
  /** MCP 内存直发，和本地路径互斥。 */
  inline?: { format: 'html' | 'markdown' | 'tsx'; source: string };
  /** 项目名称（默认为目录名或单文件名） */
  projectName?: string;
  /** 额外排除模式 */
  excludePatterns?: string[];
  /** 部署入口（CLI/MCP 等），用于后台统计 */
  source?: 'CLI' | 'MCP';
  /** 发布时的访问方式；不传时新项目为 PUBLIC，已有项目保持原设置 */
  visibility?: Extract<ProjectVisibility, 'PUBLIC' | 'PASSWORD'>;
  /** PASSWORD 发布所需密码，长度 6～100 */
  password?: string;
  /** 可选预览域名（previewship.net 或 pvsh.net）；不传时保持已有项目域名不覆盖 */
  previewDomain?: string;
  /** 强制要求配置 API Key 或登录态，禁用无凭证时的 24h 匿名发布降级（适用于严格 CI） */
  requireAuth?: boolean;
  /** 未显式传 projectName 时，按当前 Git 仓库名 + 分支/worktree 生成确定性项目名 */
  worktree?: boolean;
}

/** GitHub PR 回帖结果（降级失败时不阻塞部署成功） */
export interface GhPrCommentResult {
  posted: boolean;
  pr?: string;
  url?: string;
  reason?: string;
}

/** 部署结果 */
export interface DeployResult {
  success: boolean;
  deploymentId?: number;
  projectId?: number;
  projectName?: string;
  slug?: string;
  previewUrl?: string;
  previewDomain?: PreviewDomain;
  effectivePreviewDomain?: PreviewDomain;
  shortDomainUnlocked?: boolean;
  status?: DeploymentStatus;
  urlStatus?: 'READY' | 'BLOCKED' | 'EXPIRED' | 'UNAVAILABLE';
  fileCount?: number;
  zipSizeBytes?: number;
  visibility?: ProjectVisibility;
  /** 是否为免登录 24h 匿名预览 */
  isGuest?: boolean;
  /** 匿名预览到期时间（ISO-8601） */
  expiresAt?: string;
  /** 浏览器一键认领链接（使用 #claim=<token> fragment，避免 Referer 与日志泄露） */
  claimUrl?: string;
  /** 面向 AI Agent 的防吞 Claim URL 强指令提示（游客态填充） */
  agentHint?: string;
  /** --gh-pr 回帖执行结果 */
  ghPrComment?: GhPrCommentResult;
  contentRisk?: ContentRiskReview | null;
  error?: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

/** POST /v1/guest-projects/claim 认领响应 */
export interface ClaimGuestProjectResponse {
  projectId: number;
  projectName: string;
  slug?: string;
  previewUrl: string;
  deploymentId?: number;
  status?: string;
}

/** 单条游客会话认领结果 */
export interface ClaimGuestSessionOutcome {
  sessionKey: string;
  projectName: string;
  previewUrl: string;
  status: 'claimed' | 'quota_exceeded' | 'stale' | 'failed';
  projectId?: number;
  slug?: string;
  claimUrl?: string;
  expiresAt?: string;
  errorCode?: string;
  errorMessage?: string;
}

/** 本地持久化的匿名会话记录（仅存 0600 权限文件） */
export interface GuestSessionRecord {
  deploymentId?: number;
  projectId: number;
  projectName: string;
  previewUrl: string;
  claimToken: string;
  expiresAt: string;
  serverUrl: string;
  /** 归一化后的本地部署路径，便于 login/claim 精准匹配当前目录及子构建目录 */
  deployPath?: string;
}

/** CLI 鉴权模式 */
export type AuthMode = 'oauth' | 'api_key';

/** 浏览器 PKCE OAuth 持久化配置（有效期 30 天，不触碰 api_keys 表） */
export interface OAuthConfig {
  accessToken: string;
  tokenType?: 'Bearer';
  scope?: string;
  expiresAt?: string;
  clientId?: string;
  serverUrl?: string;
}

/** 运行时解析出的唯一生效凭证（X-API-Key 与 Authorization: Bearer 严格互斥） */
export interface AuthCredential {
  kind: 'api_key' | 'oauth';
  token: string;
  source: 'env' | 'config';
  expiresAt?: string;
  scope?: string;
  expired?: boolean;
}

/** CLI 配置 */
export interface CliConfig {
  authMode?: AuthMode;
  apiKey?: string;
  oauth?: OAuthConfig;
  serverUrl?: string;
}
