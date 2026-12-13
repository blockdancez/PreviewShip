import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getConfigDir } from './config.js';
import type { GuestSessionRecord } from './types.js';

const GUEST_SESSIONS_FILENAME = 'guest-sessions.json';

type GuestSessionMap = Record<string, GuestSessionRecord>;

/** 仅凭当前本机保存且未过期的会话查询指定部署，不把认领凭据交给工具调用者。 */
export function guestSessionForDeployment(id: number, serverUrl: string): GuestSessionRecord | undefined {
  return Object.values(readSessionsFile(getGuestSessionsPath())).find(record =>
    isValidActiveSession(record, serverUrl) && record.deploymentId === id);
}

/** 获取本地匿名会话缓存文件路径（~/.previewship/guest-sessions.json） */
export function getGuestSessionsPath(): string {
  return path.join(getConfigDir(), GUEST_SESSIONS_FILENAME);
}

/** 归一化服务端地址（去除末尾斜杠，确保跨部署匹配一致） */
function normalizeServerUrl(serverUrl: string): string {
  return serverUrl.trim().replace(/\/+$/, '');
}

/** 归一化部署路径：优先解析真实路径，避免相对路径或软链导致同目录缓存未命中 */
export function normalizeDeployPath(deployPath: string): string {
  const resolved = path.resolve(deployPath);
  try {
    return fs.realpathSync(resolved);
  } catch {
    return resolved;
  }
}

/** 计算会话缓存键：SHA-256(normalizedDeployPath + "::" + projectName) */
export function computeGuestSessionKey(deployPath: string, projectName: string): string {
  // 内联输入使用独立的逻辑键，不解析用户工作区中的同名路径。
  const normalizedPath = deployPath.startsWith('inline\0') ? deployPath : normalizeDeployPath(deployPath);
  return crypto
    .createHash('sha256')
    .update(`${normalizedPath}::${projectName}`)
    .digest('hex');
}

/** 判断单条匿名会话记录是否结构合法且仍在有效期内 */
function isValidActiveSession(
  record: unknown,
  expectedServerUrl?: string,
  nowMs = Date.now(),
): record is GuestSessionRecord {
  if (!record || typeof record !== 'object') return false;
  const candidate = record as Partial<GuestSessionRecord>;
  if (typeof candidate.projectId !== 'number' || !Number.isFinite(candidate.projectId)) return false;
  if (typeof candidate.projectName !== 'string' || !candidate.projectName) return false;
  if (typeof candidate.previewUrl !== 'string' || !candidate.previewUrl) return false;
  if (typeof candidate.claimToken !== 'string' || !candidate.claimToken) return false;
  if (typeof candidate.expiresAt !== 'string' || !candidate.expiresAt) return false;
  if (typeof candidate.serverUrl !== 'string' || !candidate.serverUrl) return false;

  const expiresMs = Date.parse(candidate.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) return false;

  if (expectedServerUrl !== undefined) {
    return normalizeServerUrl(candidate.serverUrl) === normalizeServerUrl(expectedServerUrl);
  }
  return true;
}

/** 读取本地全部匿名会话映射；文件不存在或损坏时安全回退为空对象 */
function readSessionsFile(filePath: string): GuestSessionMap {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as GuestSessionMap;
  } catch {
    return {};
  }
}

/**
 * 原子写入匿名会话文件并严格保证目录 0700 / 文件 0600 权限，
 * 防止同机其他用户读取明文 claimToken。
 */
function writeSessionsAtomic(filePath: string, sessions: GuestSessionMap): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') {
    fs.chmodSync(dir, 0o700);
  }

  const tmpPath = path.join(
    dir,
    `.${GUEST_SESSIONS_FILENAME}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );
  const serialized = JSON.stringify(sessions, null, 2) + '\n';
  try {
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf-8', mode: 0o600 });
    if (process.platform !== 'win32') {
      fs.chmodSync(tmpPath, 0o600);
    }
    fs.renameSync(tmpPath, filePath);
    if (process.platform !== 'win32') {
      fs.chmodSync(filePath, 0o600);
    }
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // 临时文件清理失败不掩盖原始错误
    }
    throw err;
  }
}

/** 查询当前部署目录与项目名对应的有效匿名会话（校验未过期且 serverUrl 一致） */
export function getActiveGuestSession(
  deployPath: string,
  projectName: string,
  serverUrl: string,
  nowMs = Date.now(),
): GuestSessionRecord | undefined {
  const sessions = readSessionsFile(getGuestSessionsPath());
  const key = computeGuestSessionKey(deployPath, projectName);
  const record = sessions[key];
  if (!isValidActiveSession(record, serverUrl, nowMs)) {
    return undefined;
  }
  return record;
}

/** 保存或更新匿名会话记录，同时顺带剔除已过期条目防止文件膨胀 */
export function saveGuestSession(
  deployPath: string,
  projectName: string,
  record: GuestSessionRecord,
  nowMs = Date.now(),
): void {
  const filePath = getGuestSessionsPath();
  const existing = readSessionsFile(filePath);
  const next: GuestSessionMap = {};

  for (const [entryKey, entry] of Object.entries(existing)) {
    if (isValidActiveSession(entry, undefined, nowMs)) {
      next[entryKey] = entry;
    }
  }

  const key = computeGuestSessionKey(deployPath, projectName);
  next[key] = {
    ...(record.deploymentId ? { deploymentId: record.deploymentId } : {}),
    projectId: record.projectId,
    projectName: record.projectName,
    previewUrl: record.previewUrl,
    claimToken: record.claimToken,
    expiresAt: record.expiresAt,
    serverUrl: normalizeServerUrl(record.serverUrl),
  };

  writeSessionsAtomic(filePath, next);
}

/** 删除指定部署目录与项目名对应的匿名会话记录（服务端 404/410 失效时调用） */
export function deleteGuestSession(deployPath: string, projectName: string): void {
  const filePath = getGuestSessionsPath();
  if (!fs.existsSync(filePath)) return;

  const existing = readSessionsFile(filePath);
  const key = computeGuestSessionKey(deployPath, projectName);
  if (!(key in existing)) return;

  delete existing[key];
  writeSessionsAtomic(filePath, existing);
}
