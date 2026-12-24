import { ApiError } from './types.js';

/** 明确属于商业配额超限的后端错误码集合；仅命中这些错误码时才附加升级引导，绝不按 403 状态码盲目追加。 */
const COMMERCIAL_QUOTA_ERROR_CODES = new Set([
  'DAILY_QUOTA_EXCEEDED',
  'MONTHLY_QUOTA_EXCEEDED',
  'MONTHLY_UPLOAD_EXCEEDED',
  'MAX_PROJECTS_EXCEEDED',
  'MAX_ACTIVE_PREVIEWS_EXCEEDED',
]);

function isPositiveLimit(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * 错误码 → 用户友好提示
 */
const ERROR_MESSAGES: Record<string, (details?: Record<string, unknown>, rawMessage?: string) => string> = {
  INVALID_API_KEY: () => 'API Key is invalid or has been revoked. Run "previewship login" to set a new one.',
  DAILY_QUOTA_EXCEEDED: (d) => `Daily deploy limit reached (${d?.used ?? '?'}/${d?.limit ?? '?'}). Resets tomorrow.`,
  MONTHLY_QUOTA_EXCEEDED: (d) => `Monthly deploy limit reached (${d?.used ?? '?'}/${d?.limit ?? '?'}). Resets next month.`,
  MONTHLY_UPLOAD_EXCEEDED: () => 'Monthly upload limit reached. Resets next month.',
  MAX_PROJECTS_EXCEEDED: (d) => `Project limit reached (${d?.limit ?? '?'}). Upgrade to Pro or delete an existing project.`,
  ZIP_TOO_LARGE: (d, raw) =>
    isPositiveLimit(d?.limit)
      ? `File too large. Upload limit is ${d.limit}MB. Check your exclude patterns.`
      : (raw || 'File too large. Check your exclude patterns or reduce archive size.'),
  RATE_LIMITED: (d, raw) => {
    const base = raw || 'Too many requests. Please try again later.';
    const retrySeconds = typeof d?.retryAfterSeconds === 'number' && d.retryAfterSeconds > 0
      ? Math.ceil(d.retryAfterSeconds)
      : undefined;
    const retryHint = retrySeconds ? ` Retry after ${retrySeconds}s.` : '';
    const apiKeysUrl = typeof d?.apiKeysUrl === 'string' && d.apiKeysUrl
      ? d.apiKeysUrl
      : 'https://previewship.com/api-keys';
    const authHint = d?.apiKeysUrl || d?.signInUrl
      ? `\nGet an API Key for higher limits: ${apiKeysUrl}`
      : '';
    return `${base}${retryHint}${authHint}`;
  },
  GUEST_PREVIEW_EXPIRED: (_d, raw) => raw || 'Anonymous preview has expired. Run deploy again to create a new preview.',
  DEPLOYMENT_NOT_FOUND: () => 'Deployment not found.',
  DOWNGRADE_NOT_ALLOWED: (_d, raw) => {
    const base = raw || 'The short preview domain "pvsh.net" is available on Pro plans.';
    return base.includes('previewship.com/pricing') ? base : `${base}\nUpgrade to Pro: https://previewship.com/pricing`;
  },
};

const BILLING_URL = 'https://previewship.com/billing';

/** 格式化 API 错误为用户友好文本 */
export function formatApiError(err: ApiError): string {
  const formatter = ERROR_MESSAGES[err.code];
  const msg = formatter ? formatter(err.details, err.message) : err.message;

  // 仅明确商业配额超限码附加升级链接；403 ACCOUNT_BLOCKED 等非商业拒绝保留原服务端文案，不误导升级。
  if (COMMERCIAL_QUOTA_ERROR_CODES.has(err.code)) {
    return `${msg}\nUpgrade to Pro: ${BILLING_URL}`;
  }

  return msg;
}

/** 格式化错误为 JSON 结构 */
export function formatErrorJson(err: unknown): { success: false; error: { code: string; message: string; details?: Record<string, unknown> } } {
  if (err instanceof ApiError) {
    const formatter = ERROR_MESSAGES[err.code];
    return {
      success: false,
      error: {
        code: err.code,
        message: formatter ? formatter(err.details, err.message) : err.message,
        details: err.details,
      },
    };
  }

  return {
    success: false,
    error: {
      code: 'UNKNOWN',
      message: err instanceof Error ? err.message : 'An unknown error occurred',
    },
  };
}
