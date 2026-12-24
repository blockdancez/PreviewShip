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
  previewDomain?: PreviewDomain;
  effectivePreviewDomain?: PreviewDomain;
  shortDomainUnlocked?: boolean;
  createdAt: string;
}

// GET /v1/deployments/{id} 响应
export interface DeploymentDetail {
  deploymentId: number;
  projectName: string;
  deploymentSource?: string;
  status: 'QUEUED' | 'BUILDING' | 'READY' | 'SUPERSEDED' | 'FAILED' | 'EXPIRED' | 'BLOCKED';
  urlStatus?: 'READY' | 'BLOCKED' | 'EXPIRED' | 'UNAVAILABLE';
  contentRestricted?: boolean;
  previewUrl: string | null;
  previewDomain?: PreviewDomain;
  effectivePreviewDomain?: PreviewDomain;
  shortDomainUnlocked?: boolean;
  errorMessage: string | null;
  failureCode?: string | null;
  contentRisk?: ContentRiskReview | null;
  contentCheckRetryAvailable?: boolean;
  contentCheckRetryExpiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContentRiskReview {
  status: 'PENDING' | 'CHECKING' | 'RETRYING' | 'COMPLETED';
  attempt?: number;
  maxAttempts?: number;
  nextRetryAt?: string | null;
  /** 后端确认完整高置信安全复核；旧接口缺字段时不推断可恢复。 */
  verifiedSafeRecheck?: boolean;
  decision: 'PASS' | 'HOLD' | 'UNKNOWN';
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'UNKNOWN';
  score: number | null;
  policyVersion: string;
  contentHash: string;
  findings: { reasonCode: string; file: string; line: number; reason: string; suggestion: string }[];
  notificationStatus: 'PENDING' | 'ACCEPTED' | 'RETRYING' | 'SKIPPED_NO_RECIPIENT' | 'SKIPPED' | 'SUPERSEDED';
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

// 后端错误响应
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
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
