import * as crypto from 'node:crypto';
import * as http from 'node:http';
import { spawn } from 'node:child_process';
import { ApiError } from './types.js';
import type { OAuthConfig } from './types.js';

const OAUTH_CLIENT_NAME = 'PreviewShip CLI';
const OAUTH_SCOPE = 'cli:full';
const DEFAULT_OAUTH_TIMEOUT_MS = 180_000;
const REQUEST_TIMEOUT_MS = 15_000;
const PKG_VERSION = '1.2.0';

/** 浏览器 PKCE OAuth 登录选项 */
export interface BrowserOAuthOptions {
  serverUrl: string;
  noBrowser?: boolean;
  timeoutMs?: number;
  /** 当本地回环服务就绪并生成完整授权 URL 时回调（便于 CLI 终端输出） */
  onAuthorizeUrl?: (authorizeUrl: string, openedBrowser: boolean) => void;
}

/** 浏览器 PKCE OAuth 登录结果 */
export interface BrowserOAuthResult {
  oauth: OAuthConfig;
  expiresIn: number;
}

/** 生成符合 RFC 7636 的 PKCE code_verifier 与 S256 code_challenge */
export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

/** 尝试在本地打开系统默认浏览器；在无头或 SSH 环境失败时静默降级返回 false */
export function tryOpenBrowser(url: string): boolean {
  try {
    let command: string;
    let args: string[];
    if (process.platform === 'darwin') {
      command = 'open';
      args = [url];
    } else if (process.platform === 'win32') {
      command = 'cmd';
      args = ['/c', 'start', '', url];
    } else {
      command = 'xdg-open';
      args = [url];
    }
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', () => {
      // 无浏览器二进制或无桌面会话时忽略异步 error 事件，交由终端 URL 降级完成授权
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** 带超时的 JSON/表单请求辅助函数 */
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error(`Request timed out (${timeoutMs / 1000}s). Please check your network connection.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** 渲染本地回环回调页 HTML（纯文本安全，零外链） */
function renderCallbackPage(title: string, message: string, isError = false): string {
  const accent = isError ? '#b91c1c' : '#047857';
  const bg = isError ? '#fef2f2' : '#ecfdf5';
  const border = isError ? '#fecaca' : '#a7f3d0';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; background:#fbfbfa; color:#09090b; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; }
    .card { max-width:440px; width:100%; background:#fff; border:1px solid rgba(15,23,42,.12); border-radius:10px; padding:24px; box-shadow:0 10px 28px rgba(0,0,0,.05); }
    .pill { display:inline-block; font-size:12px; font-weight:600; padding:3px 10px; border-radius:999px; color:${accent}; background:${bg}; border:1px solid ${border}; margin-bottom:12px; }
    h1 { margin:0 0 8px; font-size:18px; }
    p { margin:0; font-size:14px; color:#52525b; line-height:1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="pill">${isError ? 'Authorization Failed' : 'PreviewShip CLI'}</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
  </div>
</body>
</html>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 执行完整浏览器 PKCE OAuth 授权流程（复用 /mcp-oauth/{register,authorize,token}，受众 <server>/v1）：
 * 1. 启动 127.0.0.1 随机端口回环回调服务；
 * 2. 动态注册公开客户端拿到 client_id；
 * 3. 生成 PKCE S256 与随机 state，构造 /mcp-oauth/authorize 链接并尝试打开浏览器；
 * 4. 等待回调并严格校验 state / error；
 * 5. 使用 application/x-www-form-urlencoded 换取 30 天 Bearer Token，全程禁止打印明文 token 或 verifier。
 */
export async function loginWithBrowserOAuth(options: BrowserOAuthOptions): Promise<BrowserOAuthResult> {
  const serverUrl = options.serverUrl.trim().replace(/\/+$/, '');
  const envTimeout = Number(process.env.PREVIEWSHIP_OAUTH_TIMEOUT_MS);
  const timeoutMs =
    options.timeoutMs ??
    (Number.isFinite(envTimeout) && envTimeout > 0 ? envTimeout : DEFAULT_OAUTH_TIMEOUT_MS);

  const resource = `${serverUrl}/v1`;
  const { codeVerifier, codeChallenge } = generatePkcePair();
  const expectedState = crypto.randomBytes(24).toString('base64url');

  let resolveCallback!: (code: string) => void;
  let rejectCallback!: (err: Error) => void;
  const callbackPromise = new Promise<string>((resolve, reject) => {
    resolveCallback = resolve;
    rejectCallback = reject;
  });

  let settled = false;
  const finishResolve = (code: string) => {
    if (settled) return;
    settled = true;
    resolveCallback(code);
  };
  const finishReject = (err: Error) => {
    if (settled) return;
    settled = true;
    rejectCallback(err);
  };

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    if (reqUrl.pathname !== '/callback') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const oauthError = reqUrl.searchParams.get('error');
    const oauthErrorDesc = reqUrl.searchParams.get('error_description');
    if (oauthError) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        renderCallbackPage(
          'Authorization was cancelled',
          oauthErrorDesc || `The authorization server returned "${oauthError}". You can close this tab.`,
          true,
        ),
      );
      finishReject(
        new ApiError(
          400,
          oauthError === 'access_denied' ? 'OAUTH_DENIED' : 'OAUTH_ERROR',
          oauthErrorDesc || `Authorization failed: ${oauthError}`,
        ),
      );
      return;
    }

    const returnedState = reqUrl.searchParams.get('state');
    if (!returnedState || returnedState !== expectedState) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        renderCallbackPage(
          'Invalid authorization state',
          'State verification failed. Please retry "previewship login" from your terminal.',
          true,
        ),
      );
      finishReject(new ApiError(400, 'OAUTH_STATE_MISMATCH', 'OAuth state mismatch. Refusing to store credentials.'));
      return;
    }

    const code = reqUrl.searchParams.get('code');
    if (!code) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        renderCallbackPage(
          'Missing authorization code',
          'No authorization code was returned. Please retry "previewship login".',
          true,
        ),
      );
      finishReject(new ApiError(400, 'OAUTH_MISSING_CODE', 'Authorization callback did not contain a code.'));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(
      renderCallbackPage(
        'PreviewShip CLI authorized',
        'You are signed in. You can close this browser tab and return to your terminal.',
        false,
      ),
    );
    finishResolve(code);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Failed to start local OAuth callback server.');
  }
  const redirectUri = `http://127.0.0.1:${addr.port}/callback`;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // 1. 动态注册 CLI 公开客户端（token_endpoint_auth_method=none）
    const registerResp = await fetchWithTimeout(`${serverUrl}/mcp-oauth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': `previewship-cli/${PKG_VERSION}`,
      },
      body: JSON.stringify({
        client_name: OAUTH_CLIENT_NAME,
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      }),
    });

    const registerText = await registerResp.text();
    if (!registerResp.ok) {
      throw parseOAuthError(registerResp.status, registerText, 'OAUTH_REGISTER_FAILED', 'Failed to register CLI OAuth client');
    }
    const registered = JSON.parse(registerText) as { client_id?: string };
    const clientId = registered.client_id;
    if (!clientId) {
      throw new ApiError(502, 'OAUTH_REGISTER_FAILED', 'OAuth client registration did not return a client_id.');
    }

    // 2. 构造授权页 URL（显式声明 resource=<server>/v1 与 scope=cli:full）
    const authorizeUrl = new URL('/mcp-oauth/authorize', serverUrl);
    authorizeUrl.searchParams.set('response_type', 'code');
    authorizeUrl.searchParams.set('client_id', clientId);
    authorizeUrl.searchParams.set('redirect_uri', redirectUri);
    authorizeUrl.searchParams.set('code_challenge', codeChallenge);
    authorizeUrl.searchParams.set('code_challenge_method', 'S256');
    authorizeUrl.searchParams.set('state', expectedState);
    authorizeUrl.searchParams.set('resource', resource);
    authorizeUrl.searchParams.set('scope', OAUTH_SCOPE);

    const opened = options.noBrowser ? false : tryOpenBrowser(authorizeUrl.toString());
    options.onAuthorizeUrl?.(authorizeUrl.toString(), opened);

    // 3. 等待浏览器回调（超时优雅退出，默认 180 秒）
    timer = setTimeout(() => {
      finishReject(
        new ApiError(
          408,
          'OAUTH_TIMEOUT',
          `Login timed out after ${Math.round(timeoutMs / 1000)}s waiting for browser authorization.`,
        ),
      );
    }, timeoutMs);

    const code = await callbackPromise;

    // 4. 用 authorization_code + PKCE code_verifier 换取 30 天 Bearer Token
    const form = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      redirect_uri: redirectUri,
      resource,
      code,
      code_verifier: codeVerifier,
    });
    const tokenResp = await fetchWithTimeout(`${serverUrl}/mcp-oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': `previewship-cli/${PKG_VERSION}`,
      },
      body: form.toString(),
    });

    const tokenText = await tokenResp.text();
    if (!tokenResp.ok) {
      throw parseOAuthError(tokenResp.status, tokenText, 'OAUTH_TOKEN_FAILED', 'Failed to exchange authorization code for token');
    }
    const tokenJson = JSON.parse(tokenText) as {
      access_token?: string;
      token_type?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!tokenJson.access_token) {
      throw new ApiError(502, 'OAUTH_TOKEN_FAILED', 'Token endpoint did not return an access_token.');
    }

    const expiresIn =
      typeof tokenJson.expires_in === 'number' && Number.isFinite(tokenJson.expires_in) && tokenJson.expires_in > 0
        ? tokenJson.expires_in
        : 2_592_000;
    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

    return {
      expiresIn,
      oauth: {
        accessToken: tokenJson.access_token,
        tokenType: 'Bearer',
        scope: tokenJson.scope || OAUTH_SCOPE,
        expiresAt,
        clientId,
        serverUrl,
      },
    };
  } finally {
    if (timer) clearTimeout(timer);
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

/** 调用 POST /mcp-oauth/revoke 撤销远端 OAuth Bearer 令牌（绝不暴露明文 token 到错误文本） */
export async function revokeOAuthToken(serverUrl: string, accessToken: string): Promise<void> {
  const normalized = serverUrl.trim().replace(/\/+$/, '');
  const form = new URLSearchParams({ token: accessToken });
  const resp = await fetchWithTimeout(`${normalized}/mcp-oauth/revoke`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': `previewship-cli/${PKG_VERSION}`,
    },
    body: form.toString(),
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw parseOAuthError(resp.status, text, 'OAUTH_REVOKE_FAILED', 'Failed to revoke OAuth token');
  }
}

/** 统一解析 OAuth 端点错误，避免把原始响应中的敏感内容透传到终端 */
function parseOAuthError(status: number, bodyText: string, fallbackCode: string, fallbackMessage: string): ApiError {
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: string | { code?: string; message?: string };
      error_description?: string;
      message?: string;
    };
    if (parsed.error && typeof parsed.error === 'object' && parsed.error.code) {
      return new ApiError(status, parsed.error.code, parsed.error.message || fallbackMessage);
    }
    if (typeof parsed.error === 'string') {
      return new ApiError(status, parsed.error.toUpperCase(), parsed.error_description || parsed.message || fallbackMessage);
    }
    if (parsed.message) {
      return new ApiError(status, fallbackCode, parsed.message);
    }
  } catch {
    // 非 JSON 响应回退通用错误消息
  }
  return new ApiError(status, fallbackCode, `${fallbackMessage} (HTTP ${status})`);
}
