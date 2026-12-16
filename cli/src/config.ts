import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import type { AuthCredential, CliConfig, OAuthConfig } from './types.js';

const DEFAULT_SERVER_URL = 'https://api.previewship.com';

/** 归一化服务端地址（去除末尾斜杠，确保 OAuth 凭证与目标服务端精确匹配） */
function normalizeServerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

/** 获取配置目录（动态读取 homedir，便于隔离测试与跨用户环境） */
export function getConfigDir(): string {
  return path.join(os.homedir(), '.previewship');
}

/** 获取配置文件路径 */
export function getConfigPath(): string {
  return path.join(getConfigDir(), 'config.json');
}

/** 读取配置文件 */
export function loadConfig(): CliConfig {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf-8');
    return JSON.parse(raw) as CliConfig;
  } catch {
    return {};
  }
}

/** 保存配置文件（收紧目录 0700 与文件 0600 权限保护凭据） */
export function saveConfig(config: CliConfig): void {
  const dir = getConfigDir();
  const file = getConfigPath();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // 部分挂载文件系统不支持 chmod，忽略以免阻断配置保存
    }
  }
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n', { encoding: 'utf-8', mode: 0o600 });
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(file, 0o600);
    } catch {
      // 同上，尽力收紧权限
    }
  }
}

/** 判断 OAuth 配置是否已超过本地记录的到期时间 */
export function isOAuthExpired(oauth: OAuthConfig | undefined, nowMs = Date.now()): boolean {
  if (!oauth?.expiresAt) return false;
  const expiresMs = Date.parse(oauth.expiresAt);
  if (!Number.isFinite(expiresMs)) return false;
  return expiresMs <= nowMs;
}

/**
 * 解析当前唯一生效的认证凭证（确保 X-API-Key 与 Authorization: Bearer 严格互斥）：
 * 1. 环境变量 PREVIEWSHIP_API_KEY 始终具有最高优先级；
 * 2. 若配置文件中 authMode === 'oauth'，优先使用匹配当前 serverUrl 的 OAuth Bearer；
 * 3. 若配置文件中 authMode === 'api_key'，优先使用已保存的 apiKey；
 * 4. 兼容旧版未写 authMode 的配置文件：存在有效 OAuth 时优先 OAuth，否则回退 apiKey。
 */
export function resolveAuthCredential(
  serverUrl = getServerUrl(),
  options: { includeExpiredOAuth?: boolean; nowMs?: number } = {},
): AuthCredential | undefined {
  const envKey = process.env.PREVIEWSHIP_API_KEY?.trim();
  if (envKey) {
    return {
      kind: 'api_key',
      token: envKey,
      source: 'env',
    };
  }

  const config = loadConfig();
  const normalizedServer = normalizeServerUrl(serverUrl);
  const oauth = config.oauth;
  const oauthMatchesServer =
    Boolean(oauth?.accessToken) &&
    (!oauth?.serverUrl || normalizeServerUrl(oauth.serverUrl) === normalizedServer);
  const oauthExpired = oauthMatchesServer ? isOAuthExpired(oauth, options.nowMs) : false;

  const buildOAuthCredential = (): AuthCredential | undefined => {
    if (!oauthMatchesServer || !oauth?.accessToken) return undefined;
    if (oauthExpired && !options.includeExpiredOAuth) return undefined;
    return {
      kind: 'oauth',
      token: oauth.accessToken,
      source: 'config',
      expiresAt: oauth.expiresAt,
      scope: oauth.scope,
      expired: oauthExpired,
    };
  };

  const buildApiKeyCredential = (): AuthCredential | undefined => {
    const savedKey = config.apiKey?.trim();
    if (!savedKey) return undefined;
    return {
      kind: 'api_key',
      token: savedKey,
      source: 'config',
    };
  };

  if (config.authMode === 'oauth') {
    return buildOAuthCredential();
  }
  if (config.authMode === 'api_key') {
    return buildApiKeyCredential();
  }
  return buildOAuthCredential() ?? buildApiKeyCredential();
}

/** 获取 API Key（环境变量优先于配置文件；保留向后兼容导出） */
export function getApiKey(): string | undefined {
  return process.env.PREVIEWSHIP_API_KEY || loadConfig().apiKey;
}

/** 获取已持久化的浏览器 OAuth 配置 */
export function getOAuthConfig(): OAuthConfig | undefined {
  return loadConfig().oauth;
}

/** 判断当前是否具备可用认证凭证（环境变量 API Key、浏览器 OAuth 或配置文件 API Key） */
export function hasAuthCredential(serverUrl = getServerUrl()): boolean {
  return Boolean(resolveAuthCredential(serverUrl));
}

/** 保存浏览器 PKCE OAuth 会话并切换默认认证模式为 oauth（保留历史 apiKey 字段不破坏既有配置） */
export function saveOAuthSession(oauth: OAuthConfig): void {
  const config = loadConfig();
  config.authMode = 'oauth';
  config.oauth = {
    accessToken: oauth.accessToken,
    tokenType: 'Bearer',
    scope: oauth.scope || 'cli:full',
    expiresAt: oauth.expiresAt,
    clientId: oauth.clientId,
    serverUrl: oauth.serverUrl ? normalizeServerUrl(oauth.serverUrl) : normalizeServerUrl(getServerUrl()),
  };
  saveConfig(config);
}

/** 保存 API Key 并显式切换默认认证模式为 api_key */
export function saveApiKey(apiKey: string): void {
  const config = loadConfig();
  config.authMode = 'api_key';
  config.apiKey = apiKey;
  saveConfig(config);
}

/** 清理本地 OAuth 凭证（可选一并清理配置文件中的 apiKey） */
export function clearOAuthSession(options: { clearApiKey?: boolean } = {}): {
  clearedOAuth: boolean;
  clearedApiKey: boolean;
  remainingApiKey: boolean;
} {
  const config = loadConfig();
  const clearedOAuth = Boolean(config.oauth?.accessToken);
  const clearedApiKey = Boolean(options.clearApiKey && config.apiKey);

  delete config.oauth;
  if (options.clearApiKey) {
    delete config.apiKey;
  }
  if (config.authMode === 'oauth' || options.clearApiKey) {
    delete config.authMode;
  }
  saveConfig(config);

  return {
    clearedOAuth,
    clearedApiKey,
    remainingApiKey: Boolean(config.apiKey),
  };
}

/**
 * 获取服务器地址（环境变量优先于配置文件）
 */
export function getServerUrl(): string {
  return normalizeServerUrl(
    process.env.PREVIEWSHIP_SERVER_URL ||
      loadConfig().serverUrl ||
      DEFAULT_SERVER_URL,
  );
}
