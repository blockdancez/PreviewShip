import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, writeFile, readFile, stat, rm, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';

/** 解析 multipart/form-data 文本字段 */
function parseMultipartFields(contentType, bodyBuffer) {
  const match = /boundary=([^\s;]+)/i.exec(contentType || '');
  assert.ok(match, `Expected multipart boundary in Content-Type: ${contentType}`);
  const boundary = match[1].replace(/^"|"$/g, '');
  const raw = bodyBuffer.toString('latin1');
  const fields = {};
  for (const part of raw.split(`--${boundary}`)) {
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

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

test('MCP deploy_preview 支持无 Key 24h 秒发、同目录覆写、#claim= 认领输出与权限/错误边界', { timeout: 20000 }, async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'previewship-mcp-guest-'));
  const fakeHome = path.join(rootDir, 'home');
  const siteDir = path.join(rootDir, 'agent-demo');
  const originalHome = process.env.HOME;
  const originalKey = process.env.PREVIEWSHIP_API_KEY;
  const originalServer = process.env.PREVIEWSHIP_SERVER_URL;

  const futureExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const postCalls = [];
  const lookupCalls = [];
  let mode = 'guest_ok';
  let seq = 0;

  const server = createServer(async (req, res) => {
    const body = await readBody(req);
    const parsedUrl = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Content-Type', 'application/json');

    if (req.method === 'POST' && parsedUrl.pathname === '/public/guest/deployments') {
      const fields = parseMultipartFields(req.headers['content-type'], body);
      postCalls.push({
        path: parsedUrl.pathname,
        apiKey: req.headers['x-api-key'],
        fields,
      });

      if (mode === 'rate_limited') {
        res.statusCode = 429;
        res.setHeader('Retry-After', '90');
        res.end(JSON.stringify({
          error: {
            code: 'RATE_LIMITED',
            message: 'Anonymous publish rate limit reached.',
            details: { scope: 'IP_HOURLY', limit: 15, apiKeysUrl: 'https://previewship.com/api-keys' },
          },
        }));
        return;
      }

      seq += 1;
      const token = fields.claimToken || `tok_mcp_${seq}_1234567890abcdef`;
      res.statusCode = 201;
      res.end(JSON.stringify({
        projectId: 501,
        projectName: fields.projectName,
        slug: 'agent-demo-mcp1',
        deploymentId: 5000 + seq,
        status: 'QUEUED',
        claimToken: token,
        claimUrl: `https://previewship.com/try#claim=${token}`,
        previewUrl: 'https://agent-demo-mcp1.previewship.net',
        expiresAt: futureExpiry,
        isGuest: true,
      }));
      return;
    }

    if (req.method === 'POST' && parsedUrl.pathname === '/public/guest/deployments/lookup') {
      const jsonBody = JSON.parse(body.toString('utf-8'));
      lookupCalls.push({
        method: req.method,
        path: parsedUrl.pathname,
        search: parsedUrl.search,
        rawUrl: req.url,
        contentType: req.headers['content-type'],
        apiKey: req.headers['x-api-key'],
        body: jsonBody,
      });
      res.statusCode = 200;
      res.end(JSON.stringify({
        deploymentId: 5000 + seq,
        projectId: 501,
        projectName: 'agent-demo',
        slug: 'agent-demo-mcp1',
        status: 'READY',
        urlStatus: 'READY',
        previewUrl: 'https://agent-demo-mcp1.previewship.net',
        previewExpiresAt: futureExpiry,
        visibility: 'PUBLIC',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      return;
    }

    if (req.method === 'POST' && parsedUrl.pathname === '/v1/deployments') {
      const fields = parseMultipartFields(req.headers['content-type'], body);
      postCalls.push({
        path: parsedUrl.pathname,
        apiKey: req.headers['x-api-key'],
        fields,
      });
      res.statusCode = 201;
      res.end(JSON.stringify({ deploymentId: 6001, status: 'QUEUED', visibility: 'PUBLIC', createdAt: new Date().toISOString() }));
      return;
    }

    if (req.method === 'GET' && parsedUrl.pathname === '/v1/deployments/6001') {
      res.statusCode = 200;
      res.end(JSON.stringify({
        deploymentId: 6001,
        projectName: 'agent-demo',
        status: 'READY',
        urlStatus: 'READY',
        previewUrl: 'https://agent-demo-auth.previewship.net',
        visibility: 'PUBLIC',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'unexpected route' } }));
  });

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const serverUrl = `http://127.0.0.1:${server.address().port}`;
    await mkdir(fakeHome, { recursive: true });
    await mkdir(siteDir, { recursive: true });
    await writeFile(path.join(siteDir, 'index.html'), '<html><body>MCP guest v1</body></html>');

    process.env.HOME = fakeHome;
    delete process.env.PREVIEWSHIP_API_KEY;
    process.env.PREVIEWSHIP_SERVER_URL = serverUrl;

    const outfile = path.join(rootDir, 'tools.cjs');
    await build({
      entryPoints: ['src/tools.ts'],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      alias: {
        previewship: path.resolve('../cli/src/index.ts'),
      },
      logLevel: 'silent',
    });

    const { registerTools } = await import(pathToFileURL(outfile).href);
    const callbacks = new Map();
    registerTools({ registerTool: (name, _meta, handler) => callbacks.set(name, handler) });
    const deployTool = callbacks.get('deploy_preview');

    // 1. 无 Key 首次调用 deploy_preview：传 clientType=mcp，返回 #claim= 认领链接与 structuredContent
    const first = await deployTool({ path: siteDir });
    assert.equal(first.isError, undefined);
    assert.equal(first.structuredContent.success, true);
    assert.equal(first.structuredContent.isGuest, true);
    assert.equal(first.structuredContent.expiresAt, futureExpiry);
    assert.equal(first.structuredContent.claimUrl, 'https://previewship.com/try#claim=tok_mcp_1_1234567890abcdef');
    assert.equal('claimToken' in first.structuredContent, false, 'structuredContent 不应暴露额外裸 claimToken');
    assert.match(first.content[0].text, /Preview URL: https:\/\/agent-demo-mcp1\.previewship\.net/);
    assert.match(first.content[0].text, /Expires at:/);
    assert.match(first.content[0].text, /Claim URL: https:\/\/previewship\.com\/try#claim=tok_mcp_1_1234567890abcdef/);
    assert.doesNotMatch(first.content[0].text, /\?claim=/);
    assert.equal(postCalls[0].path, '/public/guest/deployments');
    assert.equal(postCalls[0].apiKey, undefined);
    assert.equal(postCalls[0].fields.clientType, 'mcp');
    assert.equal(postCalls[0].fields.claimToken, undefined);

    // 严格断言 MCP 状态轮询走 POST /public/guest/deployments/lookup，URL 无 query，凭据仅在 JSON body.token
    assert.equal(lookupCalls.length, 1);
    assert.equal(lookupCalls[0].method, 'POST');
    assert.equal(lookupCalls[0].path, '/public/guest/deployments/lookup');
    assert.equal(lookupCalls[0].search, '', 'MCP 轮询 URL 不得含 query 参数');
    assert.equal(lookupCalls[0].rawUrl, '/public/guest/deployments/lookup');
    assert.equal(lookupCalls[0].apiKey, undefined);
    assert.match(lookupCalls[0].contentType || '', /application\/json/i);
    assert.deepEqual(lookupCalls[0].body, { token: 'tok_mcp_1_1234567890abcdef' });

    // 校验 0600 凭证落盘
    const sessionsFile = path.join(fakeHome, '.previewship', 'guest-sessions.json');
    if (process.platform !== 'win32') {
      const fileMode = (await stat(sessionsFile)).mode & 0o777;
      assert.equal(fileMode, 0o600);
    }

    // 2. 同目录二次调用：携带缓存 claimToken 覆写同一 URL，且二次轮询同样走 POST lookup 无 query
    await writeFile(path.join(siteDir, 'index.html'), '<html><body>MCP guest v2</body></html>');
    const second = await deployTool({ path: siteDir });
    assert.equal(second.structuredContent.success, true);
    assert.equal(second.structuredContent.previewUrl, 'https://agent-demo-mcp1.previewship.net');
    assert.equal(postCalls[1].fields.clientType, 'mcp');
    assert.equal(postCalls[1].fields.claimToken, 'tok_mcp_1_1234567890abcdef');
    assert.equal(lookupCalls.length, 2);
    assert.equal(lookupCalls[1].method, 'POST');
    assert.equal(lookupCalls[1].search, '');
    assert.deepEqual(lookupCalls[1].body, { token: 'tok_mcp_1_1234567890abcdef' });

    // 3. 无 Key + requireAuth=true 或 visibility=PASSWORD 返回错误与 API Key 配置指引
    const reqAuth = await deployTool({ path: siteDir, requireAuth: true });
    assert.equal(reqAuth.isError, true);
    assert.match(reqAuth.content[0].text, /PREVIEWSHIP_API_KEY/);

    const pwdNoKey = await deployTool({ path: siteDir, visibility: 'PASSWORD', password: 'secret-password' });
    assert.equal(pwdNoKey.isError, true);
    assert.match(pwdNoKey.content[0].text, /PREVIEWSHIP_API_KEY/);

    // 4. 429 RATE_LIMITED 清晰返回重试秒数与 API Key 链接
    mode = 'rate_limited';
    const limited = await deployTool({ path: siteDir });
    assert.equal(limited.isError, true);
    assert.match(limited.content[0].text, /Anonymous publish rate limit reached/);
    assert.match(limited.content[0].text, /Retry after 90s/);
    assert.match(limited.content[0].text, /https:\/\/previewship\.com\/api-keys/);

    // 5. 配置 API Key 后回归原 /v1/deployments 路径
    mode = 'guest_ok';
    process.env.PREVIEWSHIP_API_KEY = 'ps_live_mcp_test_key_1234567890';
    const authed = await deployTool({ path: siteDir });
    assert.equal(authed.isError, undefined);
    assert.equal(authed.structuredContent.success, true);
    assert.equal(authed.structuredContent.isGuest, undefined);
    assert.equal(authed.structuredContent.claimUrl, undefined);
    assert.equal(authed.structuredContent.previewUrl, 'https://agent-demo-auth.previewship.net');
    const lastPost = postCalls[postCalls.length - 1];
    assert.equal(lastPost.path, '/v1/deployments');
    assert.equal(lastPost.apiKey, 'ps_live_mcp_test_key_1234567890');
    assert.equal(lastPost.fields.source, 'MCP');
  } finally {
    if (originalHome === undefined) delete process.env.HOME; else process.env.HOME = originalHome;
    if (originalKey === undefined) delete process.env.PREVIEWSHIP_API_KEY; else process.env.PREVIEWSHIP_API_KEY = originalKey;
    if (originalServer === undefined) delete process.env.PREVIEWSHIP_SERVER_URL; else process.env.PREVIEWSHIP_SERVER_URL = originalServer;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('MCP package.json 与 server.json 版本及可选 API Key 契约校验', async () => {
  const pkg = JSON.parse(await readFile(path.resolve('package.json'), 'utf-8'));
  const serverJson = JSON.parse(await readFile(path.resolve('server.json'), 'utf-8'));

  assert.equal(pkg.version, '1.2.0');
  assert.equal(pkg.devDependencies.previewship, 'file:../cli');
  assert.equal(serverJson.version, pkg.version);
  assert.equal(serverJson.packages[0].version, pkg.version);
  assert.equal(serverJson.packages[0].transport.type, 'stdio');
  assert.equal(serverJson.remotes, undefined);

  const apiKeyEnv = serverJson.packages[0].environmentVariables.find((e) => e.name === 'PREVIEWSHIP_API_KEY');
  assert.ok(apiKeyEnv, 'server.json 必须保留 PREVIEWSHIP_API_KEY 声明');
  assert.equal(apiKeyEnv.isRequired, false, 'PREVIEWSHIP_API_KEY 必须标记为可选 (isRequired: false)');
});
