import { ApiError } from './types';
import {
  PRICING_URL,
  formatPreviewDomainResetFailureMessage,
  resetPreviewDomainConfiguration,
  type PreviewDomainConfigStore,
  type PreviewDomainScopeOptions,
} from './preview-domain';

/** 明确属于商业配额超限的后端错误码集合；仅命中这些错误码时才附加 View Plans 引导，绝不按 403 状态码盲目追加。 */
export const COMMERCIAL_QUOTA_ERROR_CODES = new Set([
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
 * 后端错误码 → 用户友好提示文案
 */
const ERROR_MESSAGES: Record<string, (details?: Record<string, unknown>, rawMessage?: string) => string> = {
  INVALID_API_KEY: () => 'API Key is invalid or has been revoked. Please set a new one.',
  DAILY_QUOTA_EXCEEDED: (d) => `Daily deploy limit reached (${d?.used ?? '?'}/${d?.limit ?? '?'}). Resets tomorrow.`,
  MONTHLY_QUOTA_EXCEEDED: (d) => `Monthly deploy limit reached (${d?.used ?? '?'}/${d?.limit ?? '?'}). Resets next month.`,
  MONTHLY_UPLOAD_EXCEEDED: () => 'Monthly upload limit reached. Resets next month.',
  MAX_PROJECTS_EXCEEDED: (d) => `Project limit reached (${d?.limit ?? '?'}). Upgrade to Pro or delete an existing project.`,
  ZIP_TOO_LARGE: (d, raw) =>
    isPositiveLimit(d?.limit)
      ? `File too large. Upload limit is ${d.limit}MB. Check your exclude patterns.`
      : (raw || 'File too large. Check your exclude patterns or reduce archive size.'),
  RATE_LIMITED: () => 'Too many requests. Please try again later.',
  DEPLOYMENT_NOT_FOUND: () => 'Deployment not found.',
  DOWNGRADE_NOT_ALLOWED: (_d, raw) =>
    raw || 'The short preview domain "pvsh.net" requires a Pro subscription. Upgrade to Pro or reset your preview domain to default.',
};

export interface ErrorPresentationHost {
  showErrorMessage(message: string, ...items: string[]): PromiseLike<string | undefined>;
  showWarningMessage(message: string, ...items: string[]): PromiseLike<string | undefined>;
  showInformationMessage(message: string, ...items: string[]): PromiseLike<string | undefined>;
  executeCommand(command: string, ...rest: unknown[]): PromiseLike<unknown> | void;
  openExternalUrl(url: string): PromiseLike<unknown> | void;
  getConfig(): PreviewDomainConfigStore;
  scopeOptions?: PreviewDomainScopeOptions;
}

/** 格式化后端 ApiError 为展示文案 */
export function formatExtensionApiError(err: ApiError): string {
  const formatter = ERROR_MESSAGES[err.code];
  return formatter ? formatter(err.details, err.message) : err.message;
}

/**
 * 展示 API 错误并处理恢复按钮动作（纯依赖注入，便于离线单测完整覆盖 403 DOWNGRADE_NOT_ALLOWED 双按钮自愈逻辑）。
 */
export async function presentApiError(err: ApiError, host: ErrorPresentationHost): Promise<void> {
  const msg = formatExtensionApiError(err);

  if (err.status === 401) {
    // 鉴权失败 → 引导重新设置 API Key
    const action = await host.showErrorMessage(msg, 'Set API Key');
    if (action === 'Set API Key') {
      await host.executeCommand('previewship.setApiKey');
    }
  } else if (err.code === 'DOWNGRADE_NOT_ALLOWED') {
    // 非 Pro 外部账号请求 pvsh.net 命中 403 DOWNGRADE_NOT_ALLOWED → 提供升级与一键切回默认域双按钮
    const action = await host.showErrorMessage(msg, 'View Pricing', 'Reset to Default Domain');
    if (action === 'View Pricing') {
      await host.openExternalUrl(PRICING_URL);
    } else if (action === 'Reset to Default Domain') {
      try {
        await resetPreviewDomainConfiguration(host.getConfig(), host.scopeOptions);
        await host.showInformationMessage('PreviewShip preview domain reset to default (auto).');
      } catch (resetErr) {
        // 宿主拒绝写入配置时重新拉取最新配置快照，精准区分首步失败与部分重置后的真实生效域，绝不抛未处理 rejection
        const failureMsg = formatPreviewDomainResetFailureMessage(
          resetErr,
          () => host.getConfig(),
          host.scopeOptions,
        );
        await host.showErrorMessage(failureMsg);
      }
    }
  } else if (COMMERCIAL_QUOTA_ERROR_CODES.has(err.code)) {
    // 仅明确商业配额超限码引导查看套餐；403 ACCOUNT_BLOCKED 等非商业拒绝仅展示真实错误，不弹 View Plans。
    const action = await host.showWarningMessage(msg, 'View Plans');
    if (action === 'View Plans') {
      const billingUrl = host.getConfig().get<string>('billingUrl', 'https://previewship.com/billing');
      await host.openExternalUrl(billingUrl);
    }
  } else if (err.status === 413) {
    // 文件过大
    const action = await host.showErrorMessage(msg, 'Open Exclude Settings');
    if (action === 'Open Exclude Settings') {
      await host.executeCommand('workbench.action.openSettings', 'previewship.excludePatterns');
    }
  } else {
    await host.showErrorMessage(msg);
  }
}
