import type { PreviewDomain } from './types';

/** 默认官方预览主域名 */
export const DEFAULT_PREVIEW_DOMAIN: PreviewDomain = 'previewship.net';

/** Pro 专属短预览域名 */
export const SHORT_PREVIEW_DOMAIN: PreviewDomain = 'pvsh.net';

/** 定价升级页面地址 */
export const PRICING_URL = 'https://previewship.com/pricing';

/** 扩展配置项允许值（空字符串表示自动/保持已有项目原域名） */
export type PreviewDomainSetting = '' | PreviewDomain;

/** 匹配任意 ASCII/ISO 控制字符（含 CR/LF/TAB/NUL/DEL） */
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

/** VS Code 配置作用域数值常量（与 vscode.ConfigurationTarget 对齐，避免纯单测强耦合 vscode 运行时） */
export const CONFIG_TARGET_GLOBAL = 1;
export const CONFIG_TARGET_WORKSPACE = 2;
export const CONFIG_TARGET_WORKSPACE_FOLDER = 3;

export interface PreviewDomainInspection {
  globalValue?: unknown;
  workspaceValue?: unknown;
  workspaceFolderValue?: unknown;
}

export interface PreviewDomainConfigStore {
  get<T>(section: string, defaultValue?: T): T;
  inspect?<T>(section: string): PreviewDomainInspection | undefined;
  update(section: string, value: unknown, configurationTarget?: number | boolean): PromiseLike<void> | void;
}

export type PreviewDomainScopeName = 'folder' | 'workspace' | 'global';

/**
 * 配置重置写入失败异常：记录已成功清理的作用域与失败作用域，
 * 便于上层重新拉取最新配置快照后准确汇报部分重置状态。
 */
export class PreviewDomainResetError extends Error {
  constructor(
    public readonly failedScope: PreviewDomainScopeName,
    public readonly clearedScopes: readonly PreviewDomainScopeName[],
    public readonly causeMessage: string,
  ) {
    super(causeMessage);
    this.name = 'PreviewDomainResetError';
  }
}

export interface PreviewDomainScopeOptions {
  /** 当前配置是否绑定在有效 WorkspaceFolder 资源作用域上 */
  hasWorkspaceFolder?: boolean;
  /** 当前是否打开了工作区或文件夹（允许写入 ConfigurationTarget.Workspace） */
  hasWorkspace?: boolean;
}

export interface DomainQuickPickOption {
  label: string;
  description: string;
  detail: string;
  value: PreviewDomainSetting;
}

/**
 * 校验并规范化 previewship.previewDomain 设置值：
 * - undefined / null / 纯空白字符串（不含控制字符）返回 undefined（上传时省略 previewDomain，保留已有项目原域名）；
 * - "previewship.net" / "pvsh.net"（大小写不敏感）返回规范化小写值；
 * - 其他值或包含控制字符时在打包和上传前立即抛出清晰错误。
 */
export function normalizePreviewDomainSetting(raw: unknown): PreviewDomain | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new Error(
      'Invalid previewship.previewDomain setting. Allowed values: "", "previewship.net", or "pvsh.net". Run "PreviewShip: Select Preview Domain" to fix it.',
    );
  }
  if (CONTROL_CHAR_RE.test(raw)) {
    throw new Error(
      'Invalid previewship.previewDomain setting: control characters are not allowed. Run "PreviewShip: Select Preview Domain" to fix it.',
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
  throw new Error(
    `Invalid previewship.previewDomain setting "${trimmed}". Allowed values: "", "previewship.net", or "pvsh.net". Run "PreviewShip: Select Preview Domain" to fix it.`,
  );
}

/** 构造 PreviewShip: Select Preview Domain 的 QuickPick 选项列表并高亮当前生效项 */
export function buildDomainQuickPickItems(rawCurrentSetting: unknown): DomainQuickPickOption[] {
  let activeValue: PreviewDomainSetting | undefined;
  try {
    activeValue = normalizePreviewDomainSetting(rawCurrentSetting) ?? '';
  } catch {
    activeValue = undefined;
  }

  const tag = (value: PreviewDomainSetting) => (activeValue === value ? '(Current)' : '');

  return [
    {
      label: 'Auto (Keep existing project domain)',
      description: tag(''),
      detail: 'New projects use previewship.net; existing projects keep their configured domain.',
      value: '',
    },
    {
      label: 'previewship.net',
      description: tag('previewship.net'),
      detail: 'Standard official PreviewShip preview domain.',
      value: 'previewship.net',
    },
    {
      label: 'pvsh.net',
      description: tag('pvsh.net') ? `${tag('pvsh.net')} · Pro` : 'Pro',
      detail: 'Short clean preview domain (requires Pro or internal account).',
      value: 'pvsh.net',
    },
  ];
}

/** 判断配置值是否属于需在 403/预检失败时清理的短域（pvsh.net）或非法值；安全默认域（"" / previewship.net）返回 false。 */
export function isBlockedOrInvalidDomainValue(raw: unknown): boolean {
  if (raw === undefined) {
    return false;
  }
  try {
    return normalizePreviewDomainSetting(raw) === SHORT_PREVIEW_DOMAIN;
  } catch {
    return true;
  }
}

/**
 * 将用户选中的域名写入实际生效的配置作用域：
 * 若工作区或文件夹级 settings.json 已覆盖 previewDomain 且宿主支持对应作用域，则更新该作用域，避免写入 Global 后被下层配置遮盖。
 */
export async function applyPreviewDomainSelection(
  config: PreviewDomainConfigStore,
  value: PreviewDomainSetting,
  options: PreviewDomainScopeOptions = {},
): Promise<void> {
  const hasWorkspaceFolder = options.hasWorkspaceFolder ?? true;
  const hasWorkspace = options.hasWorkspace ?? true;
  const inspected = config.inspect?.('previewDomain');
  if (hasWorkspaceFolder && inspected?.workspaceFolderValue !== undefined) {
    await config.update('previewDomain', value, CONFIG_TARGET_WORKSPACE_FOLDER);
    return;
  }
  if (hasWorkspace && inspected?.workspaceValue !== undefined) {
    await config.update('previewDomain', value, CONFIG_TARGET_WORKSPACE);
    return;
  }
  await config.update('previewDomain', value, CONFIG_TARGET_GLOBAL);
}

/**
 * 一键重置 previewship.previewDomain 至安全默认域：
 * - 若当前资源绑定了文件夹级覆盖，先清理 WorkspaceFolder 作用域；
 * - 若上层 Workspace / Global 本身也是短域（pvsh.net）或非法值，一并清理避免重置被上层继续遮盖；
 * - 若上层已是合法的 "" 或 "previewship.net"，清理下层文件夹覆盖后保留上层合法设置，避免多根工作区误伤其他文件夹；
 * - 任一步写入被宿主拒绝时抛出 PreviewDomainResetError（携带已完成清理列表与失败层）。
 */
export async function resetPreviewDomainConfiguration(
  config: PreviewDomainConfigStore,
  options: PreviewDomainScopeOptions = {},
): Promise<void> {
  const hasWorkspaceFolder = options.hasWorkspaceFolder ?? true;
  const hasWorkspace = options.hasWorkspace ?? true;
  const inspected = config.inspect?.('previewDomain');
  const clearedScopes: PreviewDomainScopeName[] = [];
  let updated = false;

  const runUpdate = async (scope: PreviewDomainScopeName, value: unknown, target: number) => {
    try {
      await config.update('previewDomain', value, target);
      clearedScopes.push(scope);
      updated = true;
    } catch (err) {
      const causeMessage = err instanceof Error ? err.message : String(err);
      throw new PreviewDomainResetError(scope, [...clearedScopes], causeMessage);
    }
  };

  if (hasWorkspaceFolder && inspected?.workspaceFolderValue !== undefined) {
    await runUpdate('folder', undefined, CONFIG_TARGET_WORKSPACE_FOLDER);
  }
  if (
    hasWorkspace &&
    inspected?.workspaceValue !== undefined &&
    (!updated || isBlockedOrInvalidDomainValue(inspected.workspaceValue))
  ) {
    await runUpdate('workspace', undefined, CONFIG_TARGET_WORKSPACE);
  }
  if (
    !updated ||
    (inspected?.globalValue !== undefined && isBlockedOrInvalidDomainValue(inspected.globalValue))
  ) {
    await runUpdate('global', '', CONFIG_TARGET_GLOBAL);
  }
}

/** 将实际生效的 previewDomain 配置值格式化为面向用户的准确描述 */
export function formatEffectivePreviewDomainValue(raw: unknown): string {
  if (raw === undefined || raw === null) {
    return '"" (auto / keep existing project domain)';
  }
  try {
    const normalized = normalizePreviewDomainSetting(raw);
    if (!normalized) {
      return '"" (auto / keep existing project domain)';
    }
    return JSON.stringify(normalized);
  } catch {
    return `${JSON.stringify(raw)} (invalid)`;
  }
}

/**
 * 格式化配置重置失败文案（必须通过 getFreshConfig 重新拉取同一资源 URI 的最新配置快照，避免读取旧快照失真）：
 * - 部分写入成功、后续层被拒时，明确列出已清除层、失败层、当前最新生效值与残留短域/非法层；
 * - 首步写入即被拒时，明确说明未修改任何配置并展示最新生效值与残留层。
 */
export function formatPreviewDomainResetFailureMessage(
  err: unknown,
  getFreshConfig: () => PreviewDomainConfigStore,
  options: PreviewDomainScopeOptions = {},
): string {
  const freshConfig = getFreshConfig();
  const hasWorkspaceFolder = options.hasWorkspaceFolder ?? true;
  const hasWorkspace = options.hasWorkspace ?? true;

  const effectiveDesc = formatEffectivePreviewDomainValue(freshConfig.get<unknown>('previewDomain', ''));
  const inspected = freshConfig.inspect?.('previewDomain');
  const residualScopes: string[] = [];

  if (
    hasWorkspaceFolder &&
    inspected?.workspaceFolderValue !== undefined &&
    isBlockedOrInvalidDomainValue(inspected.workspaceFolderValue)
  ) {
    residualScopes.push(`folder (${JSON.stringify(inspected.workspaceFolderValue)})`);
  }
  if (
    hasWorkspace &&
    inspected?.workspaceValue !== undefined &&
    isBlockedOrInvalidDomainValue(inspected.workspaceValue)
  ) {
    residualScopes.push(`workspace (${JSON.stringify(inspected.workspaceValue)})`);
  }
  if (inspected?.globalValue !== undefined && isBlockedOrInvalidDomainValue(inspected.globalValue)) {
    residualScopes.push(`global (${JSON.stringify(inspected.globalValue)})`);
  }

  const clearedScopes = err instanceof PreviewDomainResetError ? err.clearedScopes : [];
  const failedScope = err instanceof PreviewDomainResetError ? err.failedScope : undefined;
  const causeMsg = err instanceof PreviewDomainResetError
    ? err.causeMessage
    : (err instanceof Error ? err.message : String(err));

  if (clearedScopes.length > 0) {
    const clearedList = clearedScopes.join(', ');
    const residualSuffix = residualScopes.length > 0
      ? ` Residual setting remains in ${residualScopes.join(', ')} — please update it manually in Settings.`
      : ' Please review Settings manually if needed.';
    return (
      `Partially reset PreviewShip preview domain: cleared ${clearedList} settings, ` +
      `but failed to update ${failedScope} settings (${causeMsg}). ` +
      `Effective previewDomain for this target is now ${effectiveDesc}.${residualSuffix}`
    );
  }

  const scopePart = failedScope ? ` at ${failedScope} settings` : '';
  const residualPart = residualScopes.length > 0 ? ` (remaining in ${residualScopes.join(', ')})` : '';
  return (
    `Failed to reset PreviewShip preview domain${scopePart} (${causeMsg}). ` +
    `No settings were changed; effective previewDomain for this target remains ${effectiveDesc}${residualPart} — please update it manually in Settings.`
  );
}
