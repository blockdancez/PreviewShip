import type { UsageResponse } from './types';

/** 判断单个配额上限是否为有限正数，严格拒绝 null / undefined / NaN / Infinity / <= 0。 */
function isBoundedLimit(limit: number | null | undefined): limit is number {
  return typeof limit === 'number' && Number.isFinite(limit) && limit > 0;
}

/**
 * 格式化 VS Code 扩展 `PreviewShip: Show Usage` 提示文案：
 * - 优先判断 businessLimitsApplied === false（兼容旧版 false+占位数字与新版 false+null），
 *   不展示未扣量的商业计数器（daily.used / monthly.used / monthlyUpload.usedMb），仅展示商业不限、真实项目数与技术保护上限；
 * - 普通客户及缺少 businessLimitsApplied 标志的响应严禁自授内部资格，并严格阻止 null 算术或拼接 "/null"。
 */
export function formatUsageMessage(usage: UsageResponse): string {
  if (usage.businessLimitsApplied === false) {
    const parts = ['Commercial limits: Unlimited'];
    if (typeof usage.projects?.used === 'number' && Number.isFinite(usage.projects.used)) {
      parts.push(`Projects: ${usage.projects.used} (Unlimited)`);
    }
    if (isBoundedLimit(usage.maxUploadMb)) {
      parts.push(`Max upload: ${usage.maxUploadMb} MiB`);
    }
    if (usage.concurrentBuilds && isBoundedLimit(usage.concurrentBuilds.limit)) {
      parts.push(`Concurrent builds: ${usage.concurrentBuilds.current}/${usage.concurrentBuilds.limit}`);
    }
    return parts.join(' | ');
  }

  const formatMetric = (used: number, limit: number | null | undefined): string => {
    const safeUsed = typeof used === 'number' && Number.isFinite(used) ? used : 0;
    return isBoundedLimit(limit) ? `${safeUsed}/${limit}` : `${safeUsed} (limit unavailable)`;
  };

  const parts = [
    `Today: ${formatMetric(usage.daily.used, usage.daily.limit)}`,
    `This month: ${formatMetric(usage.monthly.used, usage.monthly.limit)}`,
  ];
  if (usage.projects) {
    const reached = isBoundedLimit(usage.projects.limit) && usage.projects.used >= usage.projects.limit
      ? ' (limit reached)'
      : '';
    parts.push(`Projects: ${formatMetric(usage.projects.used, usage.projects.limit)}${reached}`);
  }
  return parts.join(' | ');
}
