import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { chmod, mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { ApiError, parseArenaEntries, validateArenaPreviewUrl } from '../dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliBin = path.resolve(__dirname, '../bin/previewship.mjs');

/** 读取 HTTP 请求体 */
async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

/** 解析 multipart/form-data 文本字段与 zip 大小 */
function parseMultipartFields(contentType, bodyBuffer) {
  const match = /boundary=([^\s;]+)/i.exec(contentType || '');
  assert.ok(match, `Expected multipart boundary in ${contentType}`);
  const boundary = match[1].replace(/^"|"$/g, '');
  const raw = bodyBuffer.toString('latin1');
  const fields = {};
  for (const part of raw.split(`--${boundary}`)) {
    const idx = part.indexOf('\r\n\r\n');
    if (idx === -1) continue;
    const headers = part.slice(0, idx);
    const nameMatch = /name="([^"]+)"/.exec(headers);
    if (!nameMatch) continue;
    const value = part.slice(idx + 4).replace(/\r\n$/, '');
    fields[nameMatch[1]] = /filename="/.test(headers) ? Buffer.from(value, 'latin1') : Buffer.from(value, 'latin1').toString('utf-8');
  }
  return fields;
}

/** 运行 CLI 同步等待结束 */
function runCli(args, options = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [cliBin, ...args], {
      cwd: options.cwd,
      env: options.env,
      timeout: 20_000,
    }, (error, stdout, stderr) => {
      resolve({
        code: error && typeof error.code === 'number' ? error.code : 0,
        stdout,
        stderr,
      });
    });
  });
}

/** 启动可控本地回环 Mock 服务端，完整模拟 /mcp-oauth/* 与 /v1/* 与 /public/guest/* */
async function startMockApi(state) {
  const server = createServer(async (req, res) => {
    const body = await readBody(req);
    const url = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Content-Type', 'application/json');

    // 校验绝对互斥红线：任何请求绝不允许同时携带 X-API-Key 与 Authorization
    if (req.headers['x-api-key'] && req.headers['authorization']) {
      state.dualHeaderViolations.push(`${req.method} ${url.pathname}`);
      res.statusCode = 400;
      res.end(JSON.stringify({ error: { code: 'DUAL_AUTH_HEADERS', message: 'Cannot send both X-API-Key and Authorization' } }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/mcp-oauth/register') {
      const json = JSON.parse(body.toString('utf-8'));
      state.oauthRegisterBodies.push(json);
      res.statusCode = 201;
      res.end(JSON.stringify({ client_id: 'ps_cli_test_client_1' }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/mcp-oauth/token') {
      const form = Object.fromEntries(new URLSearchParams(body.toString('utf-8')).entries());
      state.oauthTokenForms.push(form);
      // 校验 PKCE S256
      const challenge = crypto.createHash('sha256').update(form.code_verifier || '').digest('base64url');
      if (state.expectedCodeChallenge && challenge !== state.expectedCodeChallenge) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'PKCE verification failed' }));
        return;
      }
      res.statusCode = 200;
      res.end(JSON.stringify({
        access_token: state.issuedAccessToken,
        token_type: 'Bearer',
        expires_in: 2592000,
        scope: 'cli:full',
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/mcp-oauth/revoke') {
      const form = Object.fromEntries(new URLSearchParams(body.toString('utf-8')).entries());
      state.revokedTokens.push(form.token);
      res.statusCode = 200;
      res.end(JSON.stringify({ revoked: true }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/public/guest/deployments') {
      const fields = parseMultipartFields(req.headers['content-type'], body);
      state.guestDeploys.push({ fields, headers: req.headers });
      if (state.failProjectName && fields.projectName.includes(state.failProjectName)) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: { code: 'MOCK_BRANCH_FAILED', message: 'Simulated branch deploy error' } }));
        return;
      }
      state.seq += 1;
      const slug = `${fields.projectName.toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 32)}-${state.seq}`;
      const token = fields.claimToken || `tok_guest_230_${state.seq}_secret`;
      const previewUrl = `https://${slug}.previewship.net`;
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      state.guestByToken.set(token, {
        deploymentId: 500 + state.seq,
        projectId: 70 + state.seq,
        projectName: fields.projectName,
        slug,
        previewUrl,
        expiresAt,
      });
      res.statusCode = 201;
      res.end(JSON.stringify({
        projectId: 70 + state.seq,
        projectName: fields.projectName,
        slug,
        deploymentId: 500 + state.seq,
        status: 'QUEUED',
        claimToken: token,
        claimUrl: `https://previewship.com/try#claim=${token}`,
        previewUrl,
        expiresAt,
        isGuest: true,
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/public/guest/deployments/lookup') {
      const json = JSON.parse(body.toString('utf-8'));
      const item = state.guestByToken.get(json.token);
      if (!item) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: { code: 'PROJECT_NOT_FOUND', message: 'not found' } }));
        return;
      }
      res.statusCode = 200;
      res.end(JSON.stringify({
        deploymentId: item.deploymentId,
        projectId: item.projectId,
        projectName: item.projectName,
        slug: item.slug,
        status: 'READY',
        urlStatus: 'READY',
        previewUrl: item.previewUrl,
        previewExpiresAt: item.expiresAt,
        visibility: 'PUBLIC',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/guest-projects/claim') {
      const json = JSON.parse(body.toString('utf-8'));
      state.claimCalls.push({ body: json, headers: req.headers });
      if (state.claimMode === 'MAX_PROJECTS_EXCEEDED') {
        res.statusCode = 403;
        res.end(JSON.stringify({
          error: {
            code: 'MAX_PROJECTS_EXCEEDED',
            message: 'Free plan allows 1 permanent project.',
            details: { limit: 1, used: 1 },
          },
        }));
        return;
      }
      const item = state.guestByToken.get(json.token);
      if (!item) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: { code: 'PROJECT_NOT_FOUND', message: 'not found' } }));
        return;
      }
      res.statusCode = 200;
      res.end(JSON.stringify({
        projectId: item.projectId,
        projectName: item.projectName,
        slug: item.slug,
        previewUrl: item.previewUrl,
      }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/usage') {
      state.usageCalls.push({ headers: req.headers });
      res.statusCode = 200;
      res.end(JSON.stringify({
        accountType: 'CUSTOMER',
        plan: 'FREE',
        subscriptionPlan: 'FREE',
        businessLimitsApplied: true,
        projects: { used: 1, limit: 1 },
        daily: { used: 1, limit: 5, resetAt: '2026-12-17T00:00:00Z' },
        monthly: { used: 3, limit: 20, resetAt: '2027-01-01T00:00:00Z' },
        maxUploadMb: 15,
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/deployments') {
      const fields = parseMultipartFields(req.headers['content-type'], body);
      state.authDeploys.push({ fields, headers: req.headers });
      state.seq += 1;
      res.statusCode = 201;
      res.end(JSON.stringify({
        deploymentId: 800 + state.seq,
        status: 'QUEUED',
        visibility: 'PUBLIC',
        createdAt: new Date().toISOString(),
      }));
      return;
    }

    if (req.method === 'GET' && url.pathname.startsWith('/v1/deployments/')) {
      const id = Number(url.pathname.split('/').pop());
      res.statusCode = 200;
      res.end(JSON.stringify({
        deploymentId: id,
        projectName: 'authed-proj',
        status: 'READY',
        urlStatus: 'READY',
        previewUrl: 'https://authed-proj.previewship.net',
        visibility: 'PUBLIC',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: `Unexpected ${req.method} ${url.pathname}` } }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/** 驱动 previewship login --no-browser 并自动回调本地 127.0.0.1:<port>/callback */
async function runBrowserLoginFlow({ args, cwd, env, state, callbackTransform }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliBin, 'login', '--no-browser', ...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let callbackSent = false;

    const maybeTriggerCallback = (chunkText) => {
      if (callbackSent) return;
      const combined = stdout + '\n' + stderr;
      const match = /https?:\/\/[^\s]+\/mcp-oauth\/authorize\?[^\s]+/.exec(combined);
      if (!match) return;
      callbackSent = true;
      const authUrl = new URL(match[0]);
      state.capturedAuthorizeUrls.push(authUrl);
      state.expectedCodeChallenge = authUrl.searchParams.get('code_challenge');
      const redirectUri = authUrl.searchParams.get('redirect_uri');
      const oauthState = authUrl.searchParams.get('state');
      const cbUrl = new URL(redirectUri);
      if (callbackTransform) {
        callbackTransform(cbUrl, oauthState);
      } else {
        cbUrl.searchParams.set('code', 'auth_code_xyz_123');
        cbUrl.searchParams.set('state', oauthState);
      }
      fetch(cbUrl.toString()).catch((err) => reject(err));
    };

    child.stdout.on('data', (d) => {
      const t = d.toString();
      stdout += t;
      maybeTriggerCallback(t);
    });
    child.stderr.on('data', (d) => {
      const t = d.toString();
      stderr += t;
      maybeTriggerCallback(t);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

test('PKCE 浏览器登录 + 自动认领 + MAX_PROJECTS_EXCEEDED exit 0 保留缓存 + Deny/state拦截 + whoami/logout + 头严格互斥', { timeout: 30000 }, async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'previewship-230-oauth-'));
  const fakeHome = path.join(rootDir, 'home');
  const workspace = path.join(rootDir, 'billing-app');
  const distDir = path.join(workspace, 'dist');
  await mkdir(fakeHome, { recursive: true });
  await mkdir(distDir, { recursive: true });
  await writeFile(path.join(distDir, 'index.html'), '<h1>Hello 2.3.0</h1>');

  const state = {
    seq: 0,
    claimMode: 'OK',
    issuedAccessToken: 'ps_oauth_bearer_secret_9876543210',
    expectedCodeChallenge: null,
    capturedAuthorizeUrls: [],
    oauthRegisterBodies: [],
    oauthTokenForms: [],
    revokedTokens: [],
    guestDeploys: [],
    guestByToken: new Map(),
    claimCalls: [],
    usageCalls: [],
    authDeploys: [],
    dualHeaderViolations: [],
  };
  const mock = await startMockApi(state);
  const baseEnv = {
    ...process.env,
    HOME: fakeHome,
    NO_COLOR: '1',
    PREVIEWSHIP_SERVER_URL: mock.url,
    PREVIEWSHIP_OAUTH_TIMEOUT_MS: '10000',
  };
  delete baseEnv.PREVIEWSHIP_API_KEY;
  delete baseEnv.CI;

  try {
    // 1. 先无 Key 游客部署（校验 agentHint 与 guest-sessions.json）
    const guestRes = await runCli(['deploy', './dist', '--json', '--no-clipboard'], { cwd: workspace, env: baseEnv });
    assert.equal(guestRes.code, 0, guestRes.stderr);
    const guestJson = JSON.parse(guestRes.stdout);
    assert.equal(guestJson.success, true);
    assert.equal(guestJson.isGuest, true);
    assert.match(guestJson.claimUrl, /^https:\/\/previewship\.com\/try#claim=/);
    assert.match(guestJson.agentHint, /Claim URL/i);

    // 2. 模拟用户点 Deny（access_denied）：拒绝落盘 config.json 且返回非 0 退出码
    const denied = await runBrowserLoginFlow({
      args: ['--json'],
      cwd: workspace,
      env: baseEnv,
      state,
      callbackTransform: (cbUrl) => {
        cbUrl.searchParams.set('error', 'access_denied');
        cbUrl.searchParams.set('error_description', 'User clicked Deny');
      },
    });
    assert.notEqual(denied.code, 0);
    await assert.rejects(() => stat(path.join(fakeHome, '.previewship', 'config.json')), { code: 'ENOENT' });

    // 3. 模拟 state 不匹配：拒绝落盘 config.json 且返回非 0 退出码
    const badState = await runBrowserLoginFlow({
      args: ['--json'],
      cwd: workspace,
      env: baseEnv,
      state,
      callbackTransform: (cbUrl) => {
        cbUrl.searchParams.set('code', 'forged_code');
        cbUrl.searchParams.set('state', 'wrong_state_value');
      },
    });
    assert.notEqual(badState.code, 0);
    await assert.rejects(() => stat(path.join(fakeHome, '.previewship', 'config.json')), { code: 'ENOENT' });

    // 4. 正常浏览器 PKCE 登录 + 自动认领当前目录游客项目成功
    const okLogin = await runBrowserLoginFlow({
      args: ['--json'],
      cwd: workspace,
      env: baseEnv,
      state,
    });
    assert.equal(okLogin.code, 0, okLogin.stderr);
    const loginJson = JSON.parse(okLogin.stdout);
    assert.equal(loginJson.success, true);
    assert.equal(loginJson.authMode, 'oauth');
    assert.equal(loginJson.autoClaim.claimed.length, 1);
    // 绝不泄露明文 accessToken
    assert.doesNotMatch(okLogin.stdout + okLogin.stderr, /ps_oauth_bearer_secret_9876543210/);

    // 校验 authorize 与 token 契约
    const lastAuthUrl = state.capturedAuthorizeUrls.at(-1);
    assert.equal(lastAuthUrl.searchParams.get('response_type'), 'code');
    assert.equal(lastAuthUrl.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(lastAuthUrl.searchParams.get('resource'), `${mock.url}/v1`);
    assert.equal(lastAuthUrl.searchParams.get('scope'), 'cli:full');
    assert.equal(state.oauthTokenForms.at(-1).grant_type, 'authorization_code');
    assert.equal(state.oauthTokenForms.at(-1).resource, `${mock.url}/v1`);

    // 校验 config.json 权限 0600，且 guest-sessions.json 已清理认领项
    const cfgPath = path.join(fakeHome, '.previewship', 'config.json');
    if (process.platform !== 'win32') {
      assert.equal((await stat(cfgPath)).mode & 0o777, 0o600);
    }
    const remainingAfterClaim = JSON.parse(await readFile(path.join(fakeHome, '.previewship', 'guest-sessions.json'), 'utf-8'));
    assert.equal(Object.keys(remainingAfterClaim).length, 0);

    // 校验自动认领请求头仅带 Authorization: Bearer 且无 X-API-Key
    assert.equal(state.claimCalls.length, 1);
    assert.equal(state.claimCalls[0].headers['authorization'], `Bearer ${state.issuedAccessToken}`);
    assert.equal(state.claimCalls[0].headers['x-api-key'], undefined);
    assert.equal(state.claimCalls[0].body.surface, 'cli');
    assert.equal(state.claimCalls[0].body.trigger, 'cli_login_auto_claim');

    // 5. whoami 校验 /v1/usage 并输出 Browser OAuth + Expires at + 配额快照
    const whoamiRes = await runCli(['whoami'], { cwd: workspace, env: baseEnv });
    assert.equal(whoamiRes.code, 0, whoamiRes.stderr);
    assert.match(whoamiRes.stdout, /Auth mode:\s+Browser OAuth/);
    assert.match(whoamiRes.stdout, /Expires at:/);
    assert.match(whoamiRes.stdout, /Projects:\s+1\/1/);
    assert.doesNotMatch(whoamiRes.stdout, /ps_oauth_bearer_secret_9876543210/);

    // 6. 已登录后 deploy 走 /v1/deployments 且仅携带 Authorization: Bearer
    const authedDeploy = await runCli(['deploy', './dist', '--json', '--no-clipboard'], { cwd: workspace, env: baseEnv });
    assert.equal(authedDeploy.code, 0, authedDeploy.stderr);
    assert.equal(state.authDeploys.at(-1).headers['authorization'], `Bearer ${state.issuedAccessToken}`);
    assert.equal(state.authDeploys.at(-1).headers['x-api-key'], undefined);

    // 7. PREVIEWSHIP_API_KEY 环境变量显式覆盖 OAuth，严格互斥仅发 X-API-Key
    const envKeyOverride = await runCli(['whoami'], {
      cwd: workspace,
      env: { ...baseEnv, PREVIEWSHIP_API_KEY: 'ps_live_env_override_key_999999' },
    });
    assert.equal(envKeyOverride.code, 0, envKeyOverride.stderr);
    assert.match(envKeyOverride.stdout, /API Key \(PREVIEWSHIP_API_KEY\)/);
    assert.equal(state.usageCalls.at(-1).headers['x-api-key'], 'ps_live_env_override_key_999999');
    assert.equal(state.usageCalls.at(-1).headers['authorization'], undefined);

    // 8. logout 撤销远端 OAuth token 并清理本地凭证
    const logoutRes = await runCli(['logout', '--json'], { cwd: workspace, env: baseEnv });
    assert.equal(logoutRes.code, 0, logoutRes.stderr);
    const logoutJson = JSON.parse(logoutRes.stdout);
    assert.equal(logoutJson.revokedRemote, true);
    assert.equal(logoutJson.clearedOAuth, true);
    assert.deepEqual(state.revokedTokens, [state.issuedAccessToken]);

    // 9. 再次无 Key 游客部署，然后模拟 Free 1/1 满额（MAX_PROJECTS_EXCEEDED）登录：
    //    登录必须仍 exit 0，保留 guest-sessions.json 未过期项，并打印 claimUrl + /billing
    const guest2 = await runCli(['deploy', './dist', '--json', '--no-clipboard'], { cwd: workspace, env: baseEnv });
    assert.equal(guest2.code, 0);
    state.claimMode = 'MAX_PROJECTS_EXCEEDED';

    const quotaLogin = await runBrowserLoginFlow({
      args: [],
      cwd: workspace,
      env: baseEnv,
      state,
    });
    assert.equal(quotaLogin.code, 0, `MAX_PROJECTS_EXCEEDED 时 login 仍必须 exit 0: ${quotaLogin.stderr}`);
    assert.match(quotaLogin.stdout, /Authenticated via Browser OAuth/);
    assert.match(quotaLogin.stdout, /https:\/\/previewship\.com\/billing/);
    assert.match(quotaLogin.stdout, /\$3\.90/);
    assert.match(quotaLogin.stdout, /\$8\.10\/mo/);
    assert.match(quotaLogin.stdout, /https:\/\/previewship\.com\/try#claim=/);

    const preservedSessions = JSON.parse(await readFile(path.join(fakeHome, '.previewship', 'guest-sessions.json'), 'utf-8'));
    assert.equal(Object.keys(preservedSessions).length, 1, 'MAX_PROJECTS_EXCEEDED 时必须保留本地活跃游客会话不丢失');

    // 10. 切回可认领模式后执行手动 previewship claim，认领成功并清理缓存
    state.claimMode = 'OK';
    const manualClaim = await runCli(['claim', '--json'], { cwd: workspace, env: baseEnv });
    assert.equal(manualClaim.code, 0, manualClaim.stderr);
    const manualClaimJson = JSON.parse(manualClaim.stdout);
    assert.equal(manualClaimJson.claimed.length, 1);
    assert.equal(state.claimCalls.at(-1).body.trigger, 'cli_manual_claim');

    assert.deepEqual(state.dualHeaderViolations, [], '全程绝不能同时发送 X-API-Key 与 Authorization');
  } finally {
    await mock.close();
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('--worktree 确定性命名、--gh-pr 优雅降级不阻塞 exit 0 与 previewship arena 安全拦截及多分支编排', { timeout: 30000 }, async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'previewship-230-arena-'));
  const fakeHome = path.join(rootDir, 'home');
  const repoDir = path.join(rootDir, 'demo-repo');
  const wtDir = path.join(rootDir, 'wt-claude');
  const branchA = path.join(rootDir, 'branch-a');
  const branchB = path.join(rootDir, 'branch-b');
  const branchC = path.join(rootDir, 'branch-c');

  await mkdir(fakeHome, { recursive: true });
  await mkdir(path.join(repoDir, 'dist'), { recursive: true });
  await mkdir(branchA, { recursive: true });
  await mkdir(branchB, { recursive: true });
  await mkdir(branchC, { recursive: true });
  await writeFile(path.join(repoDir, 'dist', 'index.html'), '<h1>Main</h1>');
  await writeFile(path.join(branchA, 'index.html'), '<h1>Variant A</h1>');
  await writeFile(path.join(branchB, 'index.html'), '<h1>Variant B</h1>');
  await writeFile(path.join(branchC, 'index.html'), '<h1>Variant C</h1>');

  // 初始化真实 Git 仓库并创建一个 worktree
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repoDir, stdio: 'ignore' });
  await writeFile(path.join(repoDir, 'README.md'), '# demo');
  execFileSync('git', ['add', 'README.md'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['worktree', 'add', '-b', 'feat/claude-v1', wtDir], { cwd: repoDir, stdio: 'ignore' });
  await mkdir(path.join(wtDir, 'dist'), { recursive: true });
  await writeFile(path.join(wtDir, 'dist', 'index.html'), '<h1>Worktree Claude</h1>');

  const state = {
    seq: 0,
    claimMode: 'OK',
    issuedAccessToken: 'tok',
    expectedCodeChallenge: null,
    capturedAuthorizeUrls: [],
    oauthRegisterBodies: [],
    oauthTokenForms: [],
    revokedTokens: [],
    guestDeploys: [],
    guestByToken: new Map(),
    claimCalls: [],
    usageCalls: [],
    authDeploys: [],
    dualHeaderViolations: [],
    failProjectName: null,
  };
  const mock = await startMockApi(state);
  const envNoGh = {
    ...process.env,
    HOME: fakeHome,
    NO_COLOR: '1',
    // 仅保留 node 所在目录，模拟本机未安装 gh CLI
    PATH: path.dirname(process.execPath) + ':/usr/bin:/bin',
    PREVIEWSHIP_SERVER_URL: mock.url,
  };
  delete envNoGh.PREVIEWSHIP_API_KEY;
  delete envNoGh.CI;

  try {
    // 1. --worktree 在 git worktree 中生成 <repo>-<branch> 且 --gh-pr 遇 gh 不可用仅降级不阻塞 exit 0
    const wtDeploy = await runCli(['deploy', './dist', '--worktree', '--gh-pr', '--json', '--no-clipboard'], {
      cwd: wtDir,
      env: envNoGh,
    });
    assert.equal(wtDeploy.code, 0, wtDeploy.stderr);
    const wtJson = JSON.parse(wtDeploy.stdout);
    assert.equal(wtJson.success, true);
    assert.equal(wtJson.projectName, 'demo-repo-feat-claude-v1');
    assert.equal(wtJson.ghPrComment.posted, false);
    assert.ok(wtJson.ghPrComment.reason);

    // 1b. --gh-pr 实际调用 gh 回帖时，评论正文包含 previewUrl 与 24h 到期提示，严禁泄露 claimUrl 或 #claim= 认领凭证
    const fakeBinDir = path.join(rootDir, 'fake-bin');
    const capturedGhArgsPath = path.join(rootDir, 'captured-gh-args.json');
    await mkdir(fakeBinDir, { recursive: true });
    const fakeGhPath = path.join(fakeBinDir, 'gh');
    await writeFile(
      fakeGhPath,
      `#!${process.execPath}\n` +
        `const fs = require('node:fs');\n` +
        `fs.writeFileSync(${JSON.stringify(capturedGhArgsPath)}, JSON.stringify(process.argv.slice(2)));\n` +
        `console.log('https://github.com/org/demo-repo/pull/42#issuecomment-23001');\n`,
      'utf-8',
    );
    await chmod(fakeGhPath, 0o755);

    const wtGhDeploy = await runCli(['deploy', './dist', '--worktree', '--gh-pr', '42', '--json', '--no-clipboard'], {
      cwd: wtDir,
      env: { ...envNoGh, PATH: `${fakeBinDir}:${envNoGh.PATH}` },
    });
    assert.equal(wtGhDeploy.code, 0, wtGhDeploy.stderr);
    const wtGhJson = JSON.parse(wtGhDeploy.stdout);
    assert.equal(wtGhJson.success, true);
    assert.equal(wtGhJson.isGuest, true);
    assert.match(wtGhJson.claimUrl, /^https:\/\/previewship\.com\/try#claim=/);
    assert.match(wtGhJson.agentHint, /Claim URL/i);
    assert.equal(wtGhJson.ghPrComment.posted, true);
    assert.equal(wtGhJson.ghPrComment.pr, '42');
    assert.equal(wtGhJson.ghPrComment.url, 'https://github.com/org/demo-repo/pull/42#issuecomment-23001');

    const capturedGhArgs = JSON.parse(await readFile(capturedGhArgsPath, 'utf-8'));
    const bodyIdx = capturedGhArgs.indexOf('--body');
    assert.notEqual(bodyIdx, -1, 'gh pr comment 必须携带 --body 参数');
    const prCommentBody = capturedGhArgs[bodyIdx + 1];
    assert.ok(prCommentBody.includes(wtGhJson.previewUrl), 'PR 评论正文必须包含可分享的 previewUrl');
    assert.match(prCommentBody, /24h Guest Preview/);
    assert.ok(prCommentBody.includes(wtGhJson.expiresAt), 'PR 评论正文应保留 24h 到期时间提示');
    assert.ok(!prCommentBody.includes(wtGhJson.claimUrl), 'PR 评论正文严禁包含 claimUrl');
    assert.doesNotMatch(prCommentBody, /#claim=/i, 'PR 评论正文严禁包含 #claim= 认领凭证片段');
    assert.doesNotMatch(prCommentBody, /tok_guest_230_/i, 'PR 评论正文严禁包含明文 claimToken');

    // 2. 不传 --worktree 保持向后兼容默认目录名
    const plainDeploy = await runCli(['deploy', './dist', '--json', '--no-clipboard'], {
      cwd: wtDir,
      env: envNoGh,
    });
    assert.equal(plainDeploy.code, 0);
    assert.equal(JSON.parse(plainDeploy.stdout).projectName, 'dist');

    // 3. previewship arena 严格拒绝非法外部 URL / http / 裸域 / userinfo / 绕过 / 非法子域 / 少于 2 项
    const beforeRejectCount = state.guestDeploys.length;
    for (const badEntries of [
      ['Evil=https://evil.example.com', 'Ok=https://a.previewship.net'],
      ['Http=http://a.previewship.net', 'Ok=https://b.previewship.net'],
      ['Bypass=https://a.previewship.net@evil.example.com', 'Ok=https://b.previewship.net'],
      ['HttpPvsh=http://a.pvsh.net', 'Ok=https://demo-site.pvsh.net'],
      ['BarePvsh=https://pvsh.net', 'Ok=https://demo-site.pvsh.net'],
      ['EvilPvsh=https://evilpvsh.net', 'Ok=https://demo-site.pvsh.net'],
      ['SuffixBypass=https://a.pvsh.net.evil.com', 'Ok=https://demo-site.pvsh.net'],
      ['UserinfoBypass=https://a.pvsh.net@evil.com', 'Ok=https://demo-site.pvsh.net'],
      ['QueryBypass=https://evil.com/?r=https://a.pvsh.net', 'Ok=https://demo-site.pvsh.net'],
      ['JsScheme=javascript:alert(1)', 'Ok=https://demo-site.pvsh.net'],
      ['BadChar=https://bad_sub.pvsh.net', 'Ok=https://demo-site.pvsh.net'],
      ['LeadingHyphen=https://-bad.pvsh.net', 'Ok=https://demo-site.pvsh.net'],
      ['TrailingHyphen=https://bad-.pvsh.net', 'Ok=https://demo-site.pvsh.net'],
      ['CustomPort=https://a.pvsh.net:8443', 'Ok=https://demo-site.pvsh.net'],
      ['OnlyOne=https://a.previewship.net'],
    ]) {
      const args = ['arena', '--json', ...badEntries.flatMap((e) => ['--entry', e])];
      const badRes = await runCli(args, { cwd: rootDir, env: envNoGh });
      assert.notEqual(badRes.code, 0, `Should reject ${badEntries.join(', ')}`);
      const badJson = JSON.parse(badRes.stdout);
      assert.equal(badJson.success, false);
    }
    assert.equal(state.guestDeploys.length, beforeRejectCount, '拒绝非法 Arena 参数前不得发起任何上传');

    // 3b. previewship arena 放行合法 https://*.pvsh.net（含路径）与既有预览域混合对比
    const pvshArenaRes = await runCli(
      [
        'arena',
        '--entry', 'ShortRoot=https://demo-site.pvsh.net',
        '--entry', 'ShortPath=https://demo-site.pvsh.net/path',
        '--entry', 'Classic=https://demo-site.previewship.net/docs',
        '-n', 'pvsh-url-arena',
        '--json',
        '--no-clipboard',
      ],
      { cwd: rootDir, env: envNoGh },
    );
    assert.equal(pvshArenaRes.code, 0, pvshArenaRes.stderr);
    const pvshArenaJson = JSON.parse(pvshArenaRes.stdout);
    assert.equal(pvshArenaJson.success, true);
    assert.equal(pvshArenaJson.entries.length, 3);
    assert.deepEqual(
      pvshArenaJson.entries.map((e) => e.previewUrl),
      [
        'https://demo-site.pvsh.net/',
        'https://demo-site.pvsh.net/path',
        'https://demo-site.previewship.net/docs',
      ],
    );

    // 3c. --help 文案包含 *.pvsh.net 域名说明
    const helpRes = await runCli(['--help'], { cwd: rootDir, env: envNoGh });
    assert.equal(helpRes.code, 0, helpRes.stderr);
    assert.match(helpRes.stdout, /\*\.pvsh\.net/);

    // 4. previewship arena 3 个本地目录自动部署并生成 Arena URL（含 claimUrl 与 agentHint）
    const arenaRes = await runCli(
      [
        'arena',
        '--entry', `Claude=${branchA}`,
        '--entry', `Codex=${branchB}`,
        '--entry', `Antigravity=${branchC}`,
        '-n', 'pricing-race',
        '--json',
        '--no-clipboard',
      ],
      { cwd: rootDir, env: envNoGh },
    );
    assert.equal(arenaRes.code, 0, arenaRes.stderr);
    const arenaJson = JSON.parse(arenaRes.stdout);
    assert.equal(arenaJson.success, true);
    assert.equal(arenaJson.isGuest, true);
    assert.match(arenaJson.previewUrl, /^https:\/\/pricing-race-\d+\.previewship\.net$/);
    assert.match(arenaJson.claimUrl, /^https:\/\/previewship\.com\/try#claim=/);
    assert.match(arenaJson.agentHint, /Claim URL/i);
    assert.equal(arenaJson.entries.length, 3);

    // 5. 部分分支部署失败时立即报错中止，绝不发布残缺 Arena 页
    state.failProjectName = 'codex';
    const beforeFailCount = state.guestDeploys.length;
    const partialFail = await runCli(
      [
        'arena',
        '--entry', `Claude=${branchA}`,
        '--entry', `Codex=${branchB}`,
        '-n', 'broken-race',
        '--json',
      ],
      { cwd: rootDir, env: envNoGh },
    );
    assert.notEqual(partialFail.code, 0);
    const partialJson = JSON.parse(partialFail.stdout);
    assert.equal(partialJson.success, false);
    assert.equal(partialJson.error.code, 'ARENA_ENTRY_DEPLOY_FAILED');
    assert.match(partialJson.error.message, /Codex/);
    // 仅尝试了 Claude 与 Codex 两次，绝无第 3 次发布残缺 Arena HTML
    assert.equal(state.guestDeploys.length - beforeFailCount, 2);
  } finally {
    await mock.close();
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('validateArenaPreviewUrl 与 parseArenaEntries 1:1 放行 https://*.pvsh.net 并拦截全部绕过与非法输入', () => {
  // 正例：合法 HTTPS 子域（含根路径、子路径、查询串、单字符子域、大小写域名、多级子域与既有域名）
  const allowedUrls = [
    ['https://demo-site.pvsh.net', 'https://demo-site.pvsh.net/'],
    ['https://demo-site.pvsh.net/path', 'https://demo-site.pvsh.net/path'],
    ['https://demo-site.pvsh.net/path?tab=1#section', 'https://demo-site.pvsh.net/path?tab=1#section'],
    ['https://a.pvsh.net', 'https://a.pvsh.net/'],
    ['https://DEMO-Site.PVSH.NET/Preview', 'https://demo-site.pvsh.net/Preview'],
    ['https://sub.demo-site.pvsh.net', 'https://sub.demo-site.pvsh.net/'],
    ['https://demo-site.previewship.net/app', 'https://demo-site.previewship.net/app'],
    ['https://demo-site.previewship.cc', 'https://demo-site.previewship.cc/'],
  ];
  for (const [input, expected] of allowedUrls) {
    assert.equal(validateArenaPreviewUrl(input), expected, `应放行合法预览 URL: ${input}`);
  }

  // parseArenaEntries 应正确解析并标准化 https://*.pvsh.net 条目
  const parsed = parseArenaEntries([
    'Short=https://demo-site.pvsh.net',
    'WithPath=https://demo-site.pvsh.net/path',
  ]);
  assert.deepEqual(parsed, [
    { label: 'Short', target: 'https://demo-site.pvsh.net/', isUrl: true },
    { label: 'WithPath', target: 'https://demo-site.pvsh.net/path', isUrl: true },
  ]);

  // 负例：严防协议降级、裸域、域名前后缀伪造、userinfo、查询串/锚点欺骗、脚本协议、端口与非法子域字符
  const rejectedUrls = [
    'http://a.pvsh.net',
    'https://pvsh.net',
    'https://previewship.net',
    'https://previewship.cc',
    'https://evilpvsh.net',
    'https://a.evilpvsh.net',
    'https://a.pvsh.net.evil.com',
    'https://a.pvsh.net@evil.com',
    'https://user:pass@a.pvsh.net',
    'https://evil.com/?r=https://a.pvsh.net',
    'https://evil.com/#https://a.pvsh.net',
    'javascript:alert(1)',
    '//a.pvsh.net',
    'https://bad_sub.pvsh.net',
    'https://-bad.pvsh.net',
    'https://bad-.pvsh.net',
    'https://a..pvsh.net',
    'https://a.pvsh.net:8443',
    'https://a.pvsh.net.',
    `https://${'a'.repeat(64)}.pvsh.net`,
    'https://bad!char.pvsh.net',
  ];
  for (const badUrl of rejectedUrls) {
    assert.throws(
      () => validateArenaPreviewUrl(badUrl),
      (err) => err instanceof ApiError && err.status === 400 && err.code === 'INVALID_ARENA_URL',
      `必须拦截非法或绕过 URL: ${badUrl}`,
    );
  }
});
