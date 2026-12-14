import type { UsageResponse } from './types.js';

/** 判断单个配额上限是否为有限正数，严格拒绝 null / undefined / NaN / Infinity / <= 0。 */
function isBoundedLimit(limit: number | null | undefined): limit is number {
  return typeof limit === 'number' && Number.isFinite(limit) && limit > 0;
}

/**
 * 格式化 CLI `previewship usage` 人类可读输出：
 * - 优先判断 businessLimitsApplied === false（兼容旧版 false+占位数字与新版 false+null），
 *   不展示未扣量的商业计数器（daily.used / monthly.used / monthlyUpload.usedMb），仅展示商业不限、真实项目数与技术保护上限；
 * - 商业限额生效或缺少 businessLimitsApplied 标志时，严禁自授内部资格，也不对 null 做算术或拼接 "/null"。
 */
export function formatUsageOutput(usage: UsageResponse): string {
  if (usage.businessLimitsApplied === false) {
    const lines = ['Business deployment limits: not applied (Unlimited)'];
    if (typeof usage.projects?.used === 'number' && Number.isFinite(usage.projects.used)) {
      lines.push(`Projects:                   ${usage.projects.used} (Unlimited)`);
    }
    if (isBoundedLimit(usage.maxUploadMb)) {
      lines.push(`Upload safety limit:        ${usage.maxUploadMb} MiB`);
    }
    if (usage.concurrentBuilds && isBoundedLimit(usage.concurrentBuilds.limit)) {
      lines.push(`Concurrent build safety:    ${usage.concurrentBuilds.current}/${usage.concurrentBuilds.limit}`);
    }
    return lines.join('\n');
  }

  const lines: string[] = [];
  const d = usage.daily;
  const m = usage.monthly;
  lines.push(formatQuotaLine('Daily deploys:  ', d.used, d.limit));
  lines.push(formatQuotaLine('Monthly deploys:', m.used, m.limit));

  if (usage.projects) {
    if (isBoundedLimit(usage.projects.limit)) {
      const suffix = usage.projects.used >= usage.projects.limit ? ' (limit reached)' : '';
      lines.push(`Projects:        ${usage.projects.used}/${usage.projects.limit}${suffix}`);
    } else {
      lines.push(`Projects:        ${usage.projects.used} (limit unavailable)`);
    }
  }
  return lines.join('\n');
}

function formatQuotaLine(label: string, used: number, limit: number | null | undefined): string {
  const safeUsed = typeof used === 'number' && Number.isFinite(used) ? used : 0;
  if (isBoundedLimit(limit)) {
    const remaining = Math.max(0, limit - safeUsed);
    return `${label} ${safeUsed}/${limit} (${remaining} remaining)`;
  }
  return `${label} ${safeUsed} (limit unavailable)`;
}
