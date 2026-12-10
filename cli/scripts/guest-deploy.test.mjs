import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, readFile, stat, rm, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';

/** 解析 multipart/form-data 请求中的文本字段（用于契约测试断言） */
function parseMultipartFields(contentType, bodyBuffer) {
  const match = /boundary=([^\s;]+)/i.exec(contentType || '');
  assert.ok(match, `Expected multipart boundary in Content-Type: ${contentType}`);
  const boundary = match[1].replace(/^"|"$/g, '');
  const raw = bodyBuffer.toString('latin1');
  const parts = raw.split(`--${boundary}`);
  const fields = {};
  for (const part of parts) {
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd === -1) continue;
    const headers = part.slice(0, headerEnd);
    const nameMatch = /name="([^"]+)"/.exec(headers);
    if (!nameMatch) continue;
    const isFile = /filename="/.test(headers);
    const value = part.slice(headerEnd + 4).replace(/\r\n$/, '');
    fields[nameMatch[1]] = isFile ? `<file:${value.length}>` : Buffer.from(value, 'latin1').toString('utf-8');
  }
  return fields;
}

/** 读取请求体为 Buffer */
async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

/** 启动可控本地测试 HTTP 服务 */
async function startMockServer(handler) {
  const server = createServer(async (req, res) => {
    try {
      const body = await readRequestBody(req);
      await handler(req, res, body);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: { code: 'TEST_SERVER_ERROR', message: String(err) } }));
    }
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

/** 运行子进程并收集 stdout/stderr/exitCode */
function runNode(scriptPath, args, env) {
  return new Promise((resolve) => {
    execFile(process.execPath, [scriptPath, ...args], { env }, (error, stdout, stderr) => {
      resolve({
        code: error && typeof error.code === 'number' ? error.code : 0,
        stdout,
        stderr,
      });
    });
  });
}

test('CLI 无 Key 默认 24h 匿名秒发、0600 凭证存储、同目录覆写与 404/410 降级重建', { timeout: 20000 }, async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'previewship-cli-guest-'));
  const fakeHome = path.join(rootDir, 'home');
  const siteDir = path.join(rootDir, 'demo-site');
  const originalHome = process.env.HOME;
  const originalKey = process.env.PREVIEWSHIP_API_KEY;
  const originalServer = process.env.PREVIEWSHIP_SERVER_URL;

  const requests = [];
  const lookupRequests = [];
  const latestByToken = new Map();
  let createCounter = 0;
  let forceNextOverwriteError = null;
  const futureExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const mock = await startMockServer((req, res, body) => {
    const parsedUrl = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Content-Type', 'application/json');

    if (req.method === 'POST' && parsedUrl.pathname === '/public/guest/deployments') {
      const fields = parseMultipartFields(req.headers['content-type'], body);
      requests.push({
        method: req.method,
        path: parsedUrl.pathname,
        apiKeyHeader: req.headers['x-api-key'],
        userAgent: req.headers['user-agent'],
        fields,
      });

      if (fields.claimToken && forceNextOverwriteError) {
        const errSpec = forceNextOverwriteError;
        forceNextOverwriteError = null;
        res.statusCode = errSpec.status;
        res.end(JSON.stringify({ error: { code: errSpec.code, message: errSpec.message } }));
        return;
      }

      createCounter += 1;
      const isOverwrite = Boolean(fields.claimToken);
      const token = isOverwrite ? fields.claimToken : `tok_guest_${createCounter}_abcdef1234567890`;
      const projectId = isOverwrite ? 700 : 700 + createCounter;
      const slug = isOverwrite ? 'demo-site-abc123' : `demo-site-v${createCounter}`;
      const previewUrl = `https://${slug}.previewship.net`;
      const deploymentId = 1000 + createCounter;

      latestByToken.set(token, {
        deploymentId,
        projectId,
        projectName: fields.projectName,
        slug,
        previewUrl,
      });

      res.statusCode = 201;
      res.end(JSON.stringify({
        projectId,
        projectName: fields.projectName,
        slug,
        deploymentId,
        status: 'QUEUED',
        claimToken: token,
        claimUrl: `https://previewship.com/try#claim=${token}`,
        previewUrl,
        expiresAt: futureExpiry,
        isGuest: true,
      }));
      return;
    }

    if (req.method === 'POST' && parsedUrl.pathname === '/public/guest/deployments/lookup') {
      const jsonBody = JSON.parse(body.toString('utf-8'));
      lookupRequests.push({
        method: req.method,
        path: parsedUrl.pathname,
        search: parsedUrl.search,
        rawUrl: req.url,
        contentType: req.headers['content-type'],
        apiKeyHeader: req.headers['x-api-key'],
        body: jsonBody,
      });
      const current = latestByToken.get(jsonBody.token);
      if (!current) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: { code: 'PROJECT_NOT_FOUND', message: 'not found' } }));
        return;
      }
      res.statusCode = 200;
      res.end(JSON.stringify({
        deploymentId: current.deploymentId,
        projectId: current.projectId,
        projectName: current.projectName,
        slug: current.slug,
        status: 'READY',
        urlStatus: 'READY',
        previewUrl: current.previewUrl,
        previewExpiresAt: futureExpiry,
        visibility: 'PUBLIC',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: `unexpected route: ${req.method} ${req.url}` } }));
  });

  try {
    await writeFile(path.join(rootDir, 'placeholder.txt'), 'ok');
    const fsPromises = await import('node:fs/promises');
    await fsPromises.mkdir(fakeHome, { recursive: true });
    await fsPromises.mkdir(siteDir, { recursive: true });
    await writeFile(path.join(siteDir, 'index.html'), '<html><body><h1>v1</h1></body></html>');

    process.env.HOME = fakeHome;
    delete process.env.PREVIEWSHIP_API_KEY;
    process.env.PREVIEWSHIP_SERVER_URL = mock.url;

    const libOutfile = path.join(rootDir, 'index.cjs');
    await build({ entryPoints: ['src/index.ts'], outfile: libOutfile, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' });
    const { deploy, buildClaimUrl, getGuestSessionsPath } = await import(pathToFileURL(libOutfile).href);

    // 1. 首次无 Key 发布：走 /public/guest/deployments，clientType=cli，返回 #claim= 认领链接且不暴露裸 claimToken
    const first = await deploy({ path: siteDir });
    assert.equal(first.success, true);
    assert.equal(first.isGuest, true);
    assert.equal(first.expiresAt, futureExpiry);
    assert.equal(first.previewUrl, 'https://demo-site-v1.previewship.net');
    assert.equal(first.claimUrl, 'https://previewship.com/try#claim=tok_guest_1_abcdef1234567890');
    assert.equal('claimToken' in first, false, 'DeployResult 不应暴露多余明文 claimToken 字段');

    const firstPost = requests.find((r) => r.method === 'POST');
    assert.equal(firstPost.apiKeyHeader, undefined, '匿名请求不得携带 X-API-Key');
    assert.equal(firstPost.userAgent, 'previewship-cli/1.0.14');
    assert.equal(firstPost.fields.clientType, 'cli');
    assert.equal(firstPost.fields.claimToken, undefined);

    // 1b. 严格断言状态轮询走 POST /public/guest/deployments/lookup，URL 零 query/token，凭据仅位于 JSON body.token
    assert.equal(lookupRequests.length, 1);
    assert.equal(lookupRequests[0].method, 'POST');
    assert.equal(lookupRequests[0].path, '/public/guest/deployments/lookup');
    assert.equal(lookupRequests[0].search, '', '轮询 URL 严禁包含任何 query 参数');
    assert.equal(lookupRequests[0].rawUrl, '/public/guest/deployments/lookup');
    assert.equal(lookupRequests[0].apiKeyHeader, undefined);
    assert.match(lookupRequests[0].contentType || '', /application\/json/i);
    assert.deepEqual(lookupRequests[0].body, { token: 'tok_guest_1_abcdef1234567890' });

    // 2. 验证本地凭证文件存在、权限为 0600、目录权限为 0700、Key 与 Value 结构符合契约
    const sessionsPath = getGuestSessionsPath();
    assert.equal(sessionsPath, path.join(fakeHome, '.previewship', 'guest-sessions.json'));
    if (process.platform !== 'win32') {
      const dirMode = (await stat(path.dirname(sessionsPath))).mode & 0o777;
      const fileMode = (await stat(sessionsPath)).mode & 0o777;
      assert.equal(dirMode, 0o700, '~/.previewship 目录权限必须为 0700');
      assert.equal(fileMode, 0o600, 'guest-sessions.json 文件权限必须为 0600');
    }

    const storedSessions = JSON.parse(await readFile(sessionsPath, 'utf-8'));
    const realSiteDir = await realpath(siteDir);
    const expectedKey = crypto.createHash('sha256').update(`${realSiteDir}::demo-site`).digest('hex');
    assert.ok(storedSessions[expectedKey], '必须使用 SHA-256(normalizedDeployPath + "::" + projectName) 作为缓存键');
    assert.equal(storedSessions[expectedKey].claimToken, 'tok_guest_1_abcdef1234567890');
    assert.equal(storedSessions[expectedKey].serverUrl, mock.url);
    assert.equal(storedSessions[expectedKey].expiresAt, futureExpiry);

    // 3. 同目录二次发布：自动携带缓存 claimToken 执行同 URL 覆写
    await writeFile(path.join(siteDir, 'index.html'), '<html><body><h1>v2</h1></body></html>');
    const second = await deploy({ path: siteDir });
    assert.equal(second.success, true);
    assert.equal(second.isGuest, true);
    assert.equal(second.claimUrl, 'https://previewship.com/try#claim=tok_guest_1_abcdef1234567890');
    const postCalls = requests.filter((r) => r.method === 'POST');
    assert.equal(postCalls.length, 2);
    assert.equal(postCalls[1].fields.claimToken, 'tok_guest_1_abcdef1234567890');

    // 4. 服务端返回 404（已认领）→ 清除失效缓存并自动新建游客项目
    forceNextOverwriteError = { status: 404, code: 'PROJECT_NOT_FOUND', message: 'Guest project already claimed' };
    const third = await deploy({ path: siteDir });
    assert.equal(third.success, true);
    assert.equal(third.isGuest, true);
    assert.match(third.claimUrl, /^https:\/\/previewship\.com\/try#claim=tok_guest_3_/);
    const postCallsAfter404 = requests.filter((r) => r.method === 'POST');
    assert.equal(postCallsAfter404.length, 4, '404 后应自动重发一次不带 claimToken 的请求');
    assert.equal(postCallsAfter404[2].fields.claimToken, 'tok_guest_1_abcdef1234567890');
    assert.equal(postCallsAfter404[3].fields.claimToken, undefined);

    // 5. 服务端返回 410（24h 已过期）→ 清除失效缓存并自动新建游客项目
    forceNextOverwriteError = { status: 410, code: 'GUEST_PREVIEW_EXPIRED', message: 'Guest preview expired' };
    const fourth = await deploy({ path: siteDir });
    assert.equal(fourth.success, true);
    assert.match(fourth.claimUrl, /^https:\/\/previewship\.com\/try#claim=tok_guest_4_/);
    const postCallsAfter410 = requests.filter((r) => r.method === 'POST');
    assert.equal(postCallsAfter410.length, 6);
    assert.equal(postCallsAfter410[5].fields.claimToken, undefined);

    // 6. 本地缓存已过期时，直接跳过旧 token 新建
    const expiredSessions = JSON.parse(await readFile(sessionsPath, 'utf-8'));
    expiredSessions[expectedKey].expiresAt = new Date(Date.now() - 60_000).toISOString();
    await writeFile(sessionsPath, JSON.stringify(expiredSessions), { mode: 0o600 });
    const fifth = await deploy({ path: siteDir });
    assert.equal(fifth.success, true);
    const postCallsAfterLocalExpiry = requests.filter((r) => r.method === 'POST');
    assert.equal(postCallsAfterLocalExpiry.length, 7);
    assert.equal(postCallsAfterLocalExpiry[6].fields.claimToken, undefined);

    // 7. buildClaimUrl 绝不放行 ?claim= query string，且所有轮询请求均走无 query 的 POST lookup
    assert.ok(lookupRequests.length >= 5);
    for (const req of lookupRequests) {
      assert.equal(req.method, 'POST');
      assert.equal(req.search, '');
      assert.equal(Object.keys(req.body).length, 1);
      assert.equal(typeof req.body.token, 'string');
    }
    assert.equal(
      buildClaimUrl('tok_abc', 'https://previewship.com/try?claim=tok_abc'),
      'https://previewship.com/try#claim=tok_abc',
    );
    assert.equal(
      buildClaimUrl('tok_abc', 'https://previewship.com/try#claim=tok_abc'),
      'https://previewship.com/try#claim=tok_abc',
    );
  } finally {
    if (originalHome === undefined) delete process.env.HOME; else process.env.HOME = originalHome;
    if (originalKey === undefined) delete process.env.PREVIEWSHIP_API_KEY; else process.env.PREVIEWSHIP_API_KEY = originalKey;
    if (originalServer === undefined) delete process.env.PREVIEWSHIP_SERVER_URL; else process.env.PREVIEWSHIP_SERVER_URL = originalServer;
    await mock.close();
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('CLI 已配置 API Key 保持原 /v1/deployments 路径回归，且不写入匿名缓存', { timeout: 15000 }, async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'previewship-cli-auth-'));
  const fakeHome = path.join(rootDir, 'home');
  const htmlPath = path.join(rootDir, 'report.html');
  const originalHome = process.env.HOME;
  const originalKey = process.env.PREVIEWSHIP_API_KEY;
  const originalServer = process.env.PREVIEWSHIP_SERVER_URL;

  const hitPaths = [];
  const mock = await startMockServer((req, res) => {
    const parsedUrl = new URL(req.url, 'http://127.0.0.1');
    hitPaths.push({ method: req.method, path: parsedUrl.pathname, apiKey: req.headers['x-api-key'] });
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'POST' && parsedUrl.pathname === '/v1/deployments') {
      res.statusCode = 201;
      res.end(JSON.stringify({ deploymentId: 88, status: 'QUEUED', visibility: 'PUBLIC', createdAt: new Date().toISOString() }));
      return;
    }
    if (req.method === 'GET' && parsedUrl.pathname === '/v1/deployments/88') {
      res.statusCode = 200;
      res.end(JSON.stringify({
        deploymentId: 88,
        projectName: 'report',
        status: 'READY',
        urlStatus: 'READY',
        previewUrl: 'https://report.previewship.net',
        visibility: 'PUBLIC',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'unexpected' } }));
  });

  try {
    const fsPromises = await import('node:fs/promises');
    await fsPromises.mkdir(fakeHome, { recursive: true });
    await writeFile(htmlPath, '<html><body>Authenticated report</body></html>');

    process.env.HOME = fakeHome;
    process.env.PREVIEWSHIP_API_KEY = 'ps_live_test_key_1234567890';
    process.env.PREVIEWSHIP_SERVER_URL = mock.url;

    const libOutfile = path.join(rootDir, 'index.cjs');
    await build({ entryPoints: ['src/index.ts'], outfile: libOutfile, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' });
    const { deploy, getGuestSessionsPath } = await import(pathToFileURL(libOutfile).href);

    const result = await deploy({ path: htmlPath });
    assert.equal(result.success, true);
    assert.equal(result.isGuest, undefined);
    assert.equal(result.claimUrl, undefined);
    assert.equal(result.previewUrl, 'https://report.previewship.net');
    assert.deepEqual(
      hitPaths.map((h) => `${h.method} ${h.path}`),
      ['POST /v1/deployments', 'GET /v1/deployments/88'],
    );
    assert.equal(hitPaths[0].apiKey, 'ps_live_test_key_1234567890');
    await assert.rejects(() => stat(getGuestSessionsPath()), { code: 'ENOENT' });
  } finally {
    if (originalHome === undefined) delete process.env.HOME; else process.env.HOME = originalHome;
    if (originalKey === undefined) delete process.env.PREVIEWSHIP_API_KEY; else process.env.PREVIEWSHIP_API_KEY = originalKey;
    if (originalServer === undefined) delete process.env.PREVIEWSHIP_SERVER_URL; else process.env.PREVIEWSHIP_SERVER_URL = originalServer;
    await mock.close();
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('CLI 二进制 --require-auth / --password 退出码 2、429 限流提示与 --version 1.0.14', { timeout: 20000 }, async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'previewship-cli-bin-'));
  const fakeHome = path.join(rootDir, 'home');
  const htmlPath = path.join(rootDir, 'page.html');
  const futureExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const binLookupCalls = [];
  let mode = 'ok';

  const mock = await startMockServer((req, res, body) => {
    const parsedUrl = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Content-Type', 'application/json');
    if (mode === 'rate_limited' && req.method === 'POST') {
      res.statusCode = 429;
      res.setHeader('Retry-After', '120');
      res.end(JSON.stringify({
        error: {
          code: 'RATE_LIMITED',
          message: 'Anonymous publish rate limit reached.',
          details: {
            scope: 'IP_HOURLY',
            limit: 15,
            apiKeysUrl: 'https://previewship.com/api-keys',
          },
        },
      }));
      return;
    }
    if (req.method === 'POST' && parsedUrl.pathname === '/public/guest/deployments') {
      res.statusCode = 201;
      res.end(JSON.stringify({
        projectId: 901,
        projectName: 'page',
        slug: 'page-guest-1',
        deploymentId: 9001,
        status: 'QUEUED',
        claimToken: 'tok_cli_bin_1234567890abcdef',
        claimUrl: 'https://previewship.com/try#claim=tok_cli_bin_1234567890abcdef',
        previewUrl: 'https://page-guest-1.previewship.net',
        expiresAt: futureExpiry,
        isGuest: true,
      }));
      return;
    }
    if (req.method === 'POST' && parsedUrl.pathname === '/public/guest/deployments/lookup') {
      const jsonBody = JSON.parse(body.toString('utf-8'));
      binLookupCalls.push({ method: req.method, rawUrl: req.url, search: parsedUrl.search, body: jsonBody });
      res.statusCode = 200;
      res.end(JSON.stringify({
        deploymentId: 9001,
        projectId: 901,
        projectName: 'page',
        slug: 'page-guest-1',
        status: 'READY',
        urlStatus: 'READY',
        previewUrl: 'https://page-guest-1.previewship.net',
        previewExpiresAt: futureExpiry,
        visibility: 'PUBLIC',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'unexpected' } }));
  });

  try {
    const fsPromises = await import('node:fs/promises');
    await fsPromises.mkdir(fakeHome, { recursive: true });
    await writeFile(htmlPath, '<html><body>Hello CLI</body></html>');

    const cliOutfile = path.join(rootDir, 'cli.cjs');
    await build({
      entryPoints: ['src/cli.ts'],
      outfile: cliOutfile,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent',
    });

    const baseEnv = {
      ...process.env,
      HOME: fakeHome,
      NO_COLOR: '1',
      PREVIEWSHIP_SERVER_URL: mock.url,
    };
    delete baseEnv.PREVIEWSHIP_API_KEY;
    delete baseEnv.CI;

    // 1. --version 返回 1.0.14
    const ver = await runNode(cliOutfile, ['--version'], baseEnv);
    assert.equal(ver.code, 0);
    assert.equal(ver.stdout.trim(), '1.0.14');

    // 2. --require-auth 无 Key 返回退出码 2 与 NO_API_KEY
    const reqAuth = await runNode(cliOutfile, ['deploy', htmlPath, '--require-auth', '--json'], baseEnv);
    assert.equal(reqAuth.code, 2);
    const reqAuthJson = JSON.parse(reqAuth.stdout);
    assert.equal(reqAuthJson.success, false);
    assert.equal(reqAuthJson.error.code, 'NO_API_KEY');

    // 3. --password 无 Key 返回退出码 2 与 NO_API_KEY
    const pwdNoKey = await runNode(cliOutfile, ['deploy', htmlPath, '--password', 'secret123', '--json'], baseEnv);
    assert.equal(pwdNoKey.code, 2);
    const pwdJson = JSON.parse(pwdNoKey.stdout);
    assert.equal(pwdJson.error.code, 'NO_API_KEY');

    // 4. 人类可读匿名发布输出包含 Preview URL / Expires at / Claim URL (#claim=)，且轮询走 POST lookup 无 query
    const human = await runNode(cliOutfile, ['deploy', htmlPath, '--no-clipboard'], baseEnv);
    assert.equal(human.code, 0);
    assert.equal(binLookupCalls.length, 1);
    assert.equal(binLookupCalls[0].method, 'POST');
    assert.equal(binLookupCalls[0].search, '');
    assert.equal(binLookupCalls[0].rawUrl, '/public/guest/deployments/lookup');
    assert.deepEqual(binLookupCalls[0].body, { token: 'tok_cli_bin_1234567890abcdef' });
    assert.match(human.stdout, /Preview URL:\s+https:\/\/page-guest-1\.previewship\.net/);
    assert.match(human.stdout, /Expires at:/);
    assert.match(human.stdout, /Claim URL:\s+https:\/\/previewship\.com\/try#claim=tok_cli_bin_1234567890abcdef/);
    assert.doesNotMatch(human.stdout, /\?claim=|\?token=/);

    // 5. 429 RATE_LIMITED 输出清晰重试秒数与 API Key 引导链接
    mode = 'rate_limited';
    const limited = await runNode(cliOutfile, ['deploy', htmlPath, '--no-clipboard'], baseEnv);
    assert.equal(limited.code, 1);
    assert.match(limited.stderr, /Anonymous publish rate limit reached/);
    assert.match(limited.stderr, /Retry after 120s/);
    assert.match(limited.stderr, /https:\/\/previewship\.com\/api-keys/);
  } finally {
    await mock.close();
    await rm(rootDir, { recursive: true, force: true });
  }
});
