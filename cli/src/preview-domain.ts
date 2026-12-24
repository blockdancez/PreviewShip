import { ApiError } from './types.js';
import type { PreviewDomain } from './types.js';

/** 默认官方预览主域名 */
export const DEFAULT_PREVIEW_DOMAIN: PreviewDomain = 'previewship.net';

/** Pro 专属短预览域名 */
export const SHORT_PREVIEW_DOMAIN: PreviewDomain = 'pvsh.net';

/** 允许配置的预览域名白名单（与后端 PreviewDomainPolicy 对齐） */
export const PREVIEW_DOMAINS: readonly PreviewDomain[] = [
  DEFAULT_PREVIEW_DOMAIN,
  SHORT_PREVIEW_DOMAIN,
];

/** Pro 升级定价页地址 */
export const PRICING_URL = 'https://previewship.com/pricing';

/** 匹配任意 ASCII/ISO 控制字符（含 CR/LF/TAB/NUL/DEL） */
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

/** 判断字符串是否包含控制字符 */
export function hasControlChars(value: string): boolean {
  return CONTROL_CHAR_RE.test(value);
}

/**
 * 校验并规范化可选预览域名：
 * - undefined / null / 纯空白（不含控制字符）返回 undefined（保持已有项目域名不覆盖）；
 * - 含控制字符或不在 {previewship.net, pvsh.net} 白名单内时抛出 400 INVALID_PREVIEW_DOMAIN；
 * - 大小写不敏感，统一规范化为小写。
 */
export function normalizePreviewDomain(raw: string | undefined | null): PreviewDomain | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (hasControlChars(raw)) {
    throw new ApiError(
      400,
      'INVALID_PREVIEW_DOMAIN',
      'Preview domain contains invalid control characters. Allowed domains: previewship.net or pvsh.net.',
    );
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }
  const normalized = trimmed.toLowerCase();
  if (normalized === DEFAULT_PREVIEW_DOMAIN || normalized === SHORT_PREVIEW_DOMAIN) {
    return normalized;
  }
  throw new ApiError(
    400,
    'INVALID_PREVIEW_DOMAIN',
    `Unsupported preview domain "${trimmed}". Allowed domains: previewship.net or pvsh.net.`,
  );
}

/** 校验并规范化必填预览域名（空值同样抛出 400 INVALID_PREVIEW_DOMAIN） */
export function parseRequiredPreviewDomain(raw: string | undefined | null): PreviewDomain {
  const normalized = normalizePreviewDomain(raw);
  if (!normalized) {
    throw new ApiError(
      400,
      'INVALID_PREVIEW_DOMAIN',
      'Preview domain is required. Allowed domains: previewship.net or pvsh.net.',
    );
  }
  return normalized;
}

/**
 * 解析最终生效的预览域名：
 * 1. 显式传入的参数（如命令行 --domain 或 MCP previewDomain）优先级最高；
 * 2. 未显式传入时回退读取环境变量 PREVIEWSHIP_PREVIEW_DOMAIN；
 * 3. 两者均未设置或为空白时返回 undefined（请求时不附带 previewDomain 字段）。
 */
export function resolvePreviewDomain(
  explicitDomain?: string,
  env: NodeJS.ProcessEnv = process.env,
): PreviewDomain | undefined {
  if (explicitDomain !== undefined) {
    return normalizePreviewDomain(explicitDomain);
  }
  return normalizePreviewDomain(env.PREVIEWSHIP_PREVIEW_DOMAIN);
}
