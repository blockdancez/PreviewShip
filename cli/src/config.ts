import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import type { CliConfig } from './types.js';

const DEFAULT_SERVER_URL = 'https://api.previewship.com';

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

/** 保存配置文件（收紧目录与文件权限保护凭据） */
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

/**
 * 获取 API Key（环境变量优先于配置文件）
 */
export function getApiKey(): string | undefined {
  return process.env.PREVIEWSHIP_API_KEY || loadConfig().apiKey;
}

/**
 * 获取服务器地址（环境变量优先于配置文件）
 */
export function getServerUrl(): string {
  return (
    process.env.PREVIEWSHIP_SERVER_URL ||
    loadConfig().serverUrl ||
    DEFAULT_SERVER_URL
  ).replace(/\/+$/, '');
}
