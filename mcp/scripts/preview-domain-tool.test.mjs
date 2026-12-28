import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import test from 'node:test';
import { build } from 'esbuild';

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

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

test('MCP 1.3.1: deploy_preview / update_project_slug / list_projects / get_project / deploy-card 短域契约全覆盖', { timeout: 25000 }, async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'previewship-mcp-domain-'));
  const fakeHome = path.join(rootDir, 'home');
  const siteDir = path.join(rootDir, 'site');
  const originalHome = process.env.HOME;
  const originalKey = process.env.PREVIEWSHIP_API_KEY;
  const originalServer = process.env.PREVIEWSHIP_SERVER_URL;
  const originalPreviewDomain = process.env.PREVIEWSHIP_PREVIEW_DOMAIN;

  let totalRequests = 0;
  let force403 = false;
  const deployCalls = [];
  const patchCalls = [];
  let depSeq = 0;
  const deployments = new Map();

  const server = createServer(async (req, res) => {
    totalRequests += 1;
    const body = await readBody(req);
    const url = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Content-Type', 'application/json');

    if (req.method === 'POST' && url.pathname === '/v1/deployments') {
      const fields = parseMultipartFields(req.headers['content-type'], body);
      deployCalls.push({ fields });
      if (force403 && fields.previewDomain === 'pvsh.net') {
        res.statusCode = 403;
        res.end(JSON.stringify({
          error: {
            code: 'DOWNGRADE_NOT_ALLOWED',
            message: '极简短域名 pvsh.net 仅限 Pro 订阅使用，请升级后启用',
          },
        }));
        return;
      }
      depSeq += 1;
      const domain = fields.previewDomain || 'previewship.net';
      const depId = 7000 + depSeq;
      deployments.set(depId, {
        deploymentId: depId,
        projectId: 77,
        projectName: fields.projectName,
        slug: `mcp-demo-${depSeq}`,
        previewDomain: domain,
        effectivePreviewDomain: domain,
        shortDomainUnlocked: domain === 'pvsh.net',
        previewUrl: `https://mcp-demo-${depSeq}.${domain}`,
      });
      res.statusCode = 201;
      res.end(JSON.stringify({
        deploymentId: depId,
        status: 'QUEUED',
        visibility: 'PUBLIC',
        previewDomain: domain,
        effectivePreviewDomain: domain,
        shortDomainUnlocked: domain === 'pvsh.net',
        createdAt: '2026-12-24T00:00:00Z',
      }));
      return;
    }

    if (req.method === 'GET' && url.pathname.startsWith('/v1/deployments/')) {
      const id = Number(url.pathname.split('/').pop());
      res.statusCode = 200;
      res.end(JSON.stringify({
        ...deployments.get(id),
        status: 'READY',
        urlStatus: 'READY',
        visibility: 'PUBLIC',
        createdAt: '2026-12-24T00:00:00Z',
        updatedAt: '2026-12-24T00:00:00Z',
      }));
      return;
    }

    if (req.method === 'PATCH' && /^\/v1\/projects\/\d+\/slug$/.test(url.pathname)) {
      const json = JSON.parse(body.toString('utf-8'));
      patchCalls.push({ path: url.pathname, body: json });
      if (force403 && json.previewDomain === 'pvsh.net') {
        res.statusCode = 403;
        res.end(JSON.stringify({
          error: {
            code: 'DOWNGRADE_NOT_ALLOWED',
            message: '极简短域名 pvsh.net 仅限 Pro 订阅使用，请升级后启用',
          },
        }));
        return;
      }
      const projectId = Number(url.pathname.split('/')[3]);
      const slug = json.slug || 'clean-demo';
      const domain = json.previewDomain || 'previewship.net';
      res.statusCode = 200;
      res.end(JSON.stringify({
        projectId,
        slug,
        previousSlug: 'clean-demo',
        previewDomain: domain,
        effectivePreviewDomain: domain,
        shortDomainUnlocked: domain === 'pvsh.net',
        previewUrl: `https://${slug}.${domain}`,
      }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/projects') {
      res.statusCode = 200;
      res.end(JSON.stringify({
        projects: [{
          id: 77,
          name: 'clean-demo',
          slug: 'clean-demo',
          latestDeploymentId: 7001,
          latestDeploymentStatus: 'READY',
          latestDeployedAt: '2026-12-24T00:00:00Z',
          deploymentCount: 3,
          previewUrl: 'https://clean-demo.pvsh.net',
          previewDomain: 'pvsh.net',
          effectivePreviewDomain: 'pvsh.net',
          shortDomainUnlocked: true,
          previewExpiresAt: null,
          projectStatus: 'ACTIVE',
          projectVisibility: 'PUBLIC',
          passwordProtected: false,
          urlStatus: 'READY',
          canRedeploy: false,
          updatedAt: '2026-12-24T00:00:00Z',
        }],
      }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/projects/77') {
      res.statusCode = 200;
      res.end(JSON.stringify({
        id: 77,
        name: 'clean-demo',
        slug: 'clean-demo',
        latestDeploymentId: 7001,
        latestDeploymentStatus: 'READY',
        latestDeployedAt: '2026-12-24T00:00:00Z',
        deploymentCount: 3,
        previewUrl: 'https://clean-demo.pvsh.net',
        previewDomain: 'pvsh.net',
        effectivePreviewDomain: 'pvsh.net',
        shortDomainUnlocked: true,
        previewExpiresAt: null,
        projectStatus: 'ACTIVE',
        projectVisibility: 'PUBLIC',
        passwordProtected: false,
        urlStatus: 'READY',
        canRedeploy: false,
        updatedAt: '2026-12-24T00:00:00Z',
      }));
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'unexpected' } }));
  });

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const serverUrl = `http://127.0.0.1:${server.address().port}`;
    await mkdir(fakeHome, { recursive: true });
    await mkdir(siteDir, { recursive: true });
    await writeFile(path.join(siteDir, 'index.html'), '<h1>MCP Short Domain</h1>');

    process.env.HOME = fakeHome;
    process.env.PREVIEWSHIP_SERVER_URL = serverUrl;
    delete process.env.PREVIEWSHIP_PREVIEW_DOMAIN;
    delete process.env.PREVIEWSHIP_API_KEY;

    const outfile = path.join(rootDir, 'tools.cjs');
    await build({
      entryPoints: ['src/tools.ts'],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      alias: { previewship: path.resolve('../cli/src/index.ts') },
      logLevel: 'silent',
    });

    const { registerTools } = await import(pathToFileURL(outfile).href);
    const toolHandlers = new Map();
    const resourceDefs = new Map();
    registerTools({
      registerTool: (name, _meta, handler) => toolHandlers.set(name, handler),
      registerResource: (_name, uri, _config, handler) => resourceDefs.set(uri, handler),
    });

    const deployPreview = toolHandlers.get('deploy_preview');
    const updateSlug = toolHandlers.get('update_project_slug');
    const listProjects = toolHandlers.get('list_projects');
    const getProject = toolHandlers.get('get_project');

    // 1. 游客态传入 previewDomain="pvsh.net" 必须前置拒绝且 0 次网络请求
    const guestShort = await deployPreview({ path: siteDir, previewDomain: 'pvsh.net' });
    assert.equal(guestShort.isError, true);
    assert.match(guestShort.content[0].text, /pvsh\.net/);
    assert.match(guestShort.content[0].text, /https:\/\/previewship\.com\/pricing/);
    assert.equal(totalRequests, 0);

    // 2. 配置 API Key 后验证非法 previewDomain 拦截（0 次网络请求）
    process.env.PREVIEWSHIP_API_KEY = 'ps_live_mcp_domain_test_1234567890';
    for (const bad of ['evil.com', 'sub.pvsh.net', 'pvsh.net\n']) {
      const badRes = await deployPreview({ path: siteDir, previewDomain: bad });
      assert.equal(badRes.isError, true, `应拦截非法 previewDomain: ${bad}`);
    }
    assert.equal(totalRequests, 0);

    // 3. deploy_preview 传 "PVSH.NET"（大小写规范化）与省略 previewDomain
    const shortDep = await deployPreview({ path: siteDir, previewDomain: 'PVSH.NET' });
    assert.equal(shortDep.isError, undefined);
    assert.equal(deployCalls.at(-1).fields.previewDomain, 'pvsh.net');
    assert.equal(shortDep.structuredContent.previewDomain, 'pvsh.net');
    assert.equal(shortDep.structuredContent.effectivePreviewDomain, 'pvsh.net');
    assert.equal(shortDep.structuredContent.shortDomainUnlocked, true);
    assert.match(shortDep.structuredContent.previewUrl, /\.pvsh\.net$/);
    assert.match(shortDep.content[0].text, /Domain: pvsh\.net/);

    const omitDep = await deployPreview({ path: siteDir });
    assert.equal(omitDep.isError, undefined);
    assert.equal('previewDomain' in deployCalls.at(-1).fields, false, '省略 previewDomain 时不得发送该表单字段');

    // 4. update_project_slug：仅改域名、仅改 slug、两者同改、双空拒绝、非法域名拒绝
    const beforePatchReqs = totalRequests;
    const bothEmpty = await updateSlug({ projectId: 77 });
    assert.equal(bothEmpty.isError, true);
    const badDomainPatch = await updateSlug({ projectId: 77, previewDomain: 'bad.example.com' });
    assert.equal(badDomainPatch.isError, true);
    assert.equal(totalRequests, beforePatchReqs, 'update_project_slug 参数非法时不得发起网络请求');

    const onlyDomain = await updateSlug({ projectId: 77, previewDomain: 'PVSH.NET' });
    assert.equal(onlyDomain.isError, undefined);
    assert.deepEqual(patchCalls.at(-1).body, { previewDomain: 'pvsh.net' });
    assert.equal(onlyDomain.structuredContent.previewDomain, 'pvsh.net');
    assert.equal(onlyDomain.structuredContent.effectivePreviewDomain, 'pvsh.net');
    assert.equal(onlyDomain.structuredContent.shortDomainUnlocked, true);
    assert.equal(onlyDomain.structuredContent.previewUrl, 'https://clean-demo.pvsh.net');

    const onlySlug = await updateSlug({ projectId: 77, slug: 'my-slug' });
    assert.equal(onlySlug.isError, undefined);
    assert.deepEqual(patchCalls.at(-1).body, { slug: 'my-slug' });

    const bothChanged = await updateSlug({ projectId: 77, slug: 'clean-v2', previewDomain: 'pvsh.net' });
    assert.equal(bothChanged.isError, undefined);
    assert.deepEqual(patchCalls.at(-1).body, { slug: 'clean-v2', previewDomain: 'pvsh.net' });
    assert.equal(bothChanged.structuredContent.previewUrl, 'https://clean-v2.pvsh.net');

    // 5. 服务端 403 DOWNGRADE_NOT_ALLOWED 返回清晰错误与定价链接
    force403 = true;
    const deniedUpdate = await updateSlug({ projectId: 77, previewDomain: 'pvsh.net' });
    assert.equal(deniedUpdate.isError, true);
    assert.equal(deniedUpdate.structuredContent.error.code, 'DOWNGRADE_NOT_ALLOWED');
    assert.match(deniedUpdate.content[0].text, /https:\/\/previewship\.com\/pricing/);

    // 6. list_projects 与 get_project 透出 previewDomain / effectivePreviewDomain / shortDomainUnlocked
    const listed = await listProjects({});
    assert.equal(listed.isError, undefined);
    assert.match(listed.content[0].text, /Domain: pvsh\.net/);
    assert.match(listed.content[0].text, /Short domain \(pvsh\.net\): unlocked/);
    assert.equal(listed.structuredContent.projects[0].previewDomain, 'pvsh.net');
    assert.equal(listed.structuredContent.projects[0].effectivePreviewDomain, 'pvsh.net');
    assert.equal(listed.structuredContent.projects[0].shortDomainUnlocked, true);

    const detail = await getProject({ projectId: 77 });
    assert.equal(detail.isError, undefined);
    assert.match(detail.content[0].text, /Domain: pvsh\.net/);
    assert.equal(detail.structuredContent.previewDomain, 'pvsh.net');
    assert.equal(detail.structuredContent.effectivePreviewDomain, 'pvsh.net');
    assert.equal(detail.structuredContent.shortDomainUnlocked, true);

    // 7. deploy-card 渲染 *.pvsh.net 短域链接、离线 SVG 二维码与体积 < 32,768 B
    const cardRes = await resourceDefs.get('ui://previewship/deploy-card')(new URL('ui://previewship/deploy-card'));
    const cardHtml = cardRes.contents[0].text;
    const cardBytes = Buffer.byteLength(cardHtml, 'utf8');
    assert.ok(cardBytes < 32768, `deploy-card 超过 32 KiB: ${cardBytes}`);
    assert.doesNotMatch(cardHtml, /<script[^>]+src=|<link[^>]+href=/i);
    assert.match(cardHtml, /version:'1\.3\.1'/);

    const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(cardHtml);
    assert.ok(scriptMatch);
    const listeners = [];
    const posted = [];
    let renderedHtml = '';
    const rootNode = {
      attrs: new Map(),
      setAttribute(k, v) { this.attrs.set(k, v); },
      get innerHTML() { return renderedHtml; },
      set innerHTML(v) { renderedHtml = String(v); },
      querySelectorAll() { return []; },
    };
    vm.runInNewContext(scriptMatch[1], {
      window: {
        parent: { postMessage: (p) => posted.push(JSON.parse(JSON.stringify(p))) },
        addEventListener: (_t, fn) => listeners.push(fn),
      },
      document: {
        documentElement: { setAttribute() {} },
        body: { appendChild() {}, removeChild() {} },
        createElement: () => ({ style: {} }),
        getElementById: (id) => (id === 'root' ? rootNode : null),
      },
      navigator: {},
      URL,
      TextEncoder,
      Uint8Array,
      Math,
      Promise,
      setTimeout,
      clearTimeout,
    });
    for (const fn of listeners) {
      fn({
        data: {
          jsonrpc: '2.0',
          method: 'ui/notifications/tool-result',
          params: {
            structuredContent: {
              success: true,
              isGuest: false,
              deploymentId: 7001,
              previewUrl: 'https://clean-demo.pvsh.net',
              previewDomain: 'pvsh.net',
              effectivePreviewDomain: 'pvsh.net',
              visibility: 'PUBLIC',
              fileCount: 3,
              zipSizeBytes: 2048,
            },
          },
        },
      });
    }
    assert.equal(rootNode.attrs.get('data-card-state'), 'auth-public-ready');
    assert.match(renderedHtml, /https:\/\/clean-demo\.pvsh\.net/);
    assert.match(renderedHtml, /<svg[^>]+viewBox=/);
  } finally {
    if (originalHome === undefined) delete process.env.HOME; else process.env.HOME = originalHome;
    if (originalKey === undefined) delete process.env.PREVIEWSHIP_API_KEY; else process.env.PREVIEWSHIP_API_KEY = originalKey;
    if (originalServer === undefined) delete process.env.PREVIEWSHIP_SERVER_URL; else process.env.PREVIEWSHIP_SERVER_URL = originalServer;
    if (originalPreviewDomain === undefined) delete process.env.PREVIEWSHIP_PREVIEW_DOMAIN; else process.env.PREVIEWSHIP_PREVIEW_DOMAIN = originalPreviewDomain;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('MCP dist/index.js 真实 stdio 握手、schema 与 tools/call update_project_slug 空 slug 回归', { timeout: 20000 }, async () => {
  const patchCalls = [];
  const mockServer = createServer(async (req, res) => {
    const body = await readBody(req);
    const url = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'PATCH' && /^\/v1\/projects\/\d+\/slug$/.test(url.pathname)) {
      const json = JSON.parse(body.toString('utf-8'));
      patchCalls.push({ path: url.pathname, body: json });
      const projectId = Number(url.pathname.split('/')[3]);
      const slug = json.slug || 'kept-slug';
      const domain = json.previewDomain || 'previewship.net';
      res.statusCode = 200;
      res.end(JSON.stringify({
        projectId,
        slug,
        previousSlug: 'kept-slug',
        previewDomain: domain,
        effectivePreviewDomain: domain,
        shortDomainUnlocked: domain === 'pvsh.net',
        previewUrl: `https://${slug}.${domain}`,
      }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'unexpected' } }));
  });

  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const serverUrl = `http://127.0.0.1:${mockServer.address().port}`;
  const fakeHome = await mkdtemp(path.join(os.tmpdir(), 'previewship-mcp-stdio-'));

  const child = spawn(process.execPath, [path.resolve('dist/index.js')], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      HOME: fakeHome,
      PREVIEWSHIP_SERVER_URL: serverUrl,
      PREVIEWSHIP_API_KEY: 'ps_live_stdio_real_test_1234567890',
    },
  });
  let buffer = '';
  const pending = new Map();

  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf-8');
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });

  const rpc = (id, method, params) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), 8000);
    pending.set(id, (msg) => {
      clearTimeout(timer);
      resolve(msg);
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });

  try {
    const init = await rpc(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    assert.equal(init.result.serverInfo.version, '1.3.1');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }) + '\n');

    const listed = await rpc(2, 'tools/list', {});
    const toolsByName = new Map(listed.result.tools.map((t) => [t.name, t]));
    assert.equal(listed.result.tools.length, 13, '13 个既有 MCP 工具必须全部保留');

    const deploySchema = toolsByName.get('deploy_preview').inputSchema;
    assert.equal(deploySchema.properties.previewDomain.type, 'string');

    const updateSchema = toolsByName.get('update_project_slug').inputSchema;
    assert.equal(updateSchema.properties.previewDomain.type, 'string');
    assert.equal(updateSchema.properties.slug.type, 'string');
    assert.equal(updateSchema.properties.slug.minLength, undefined, 'slug schema 不得设 minLength 拦截空串');
    assert.deepEqual(updateSchema.required, ['projectId']);

    // 1. 显式空串 slug: "" + previewDomain: "pvsh.net" -> 必须成功（非 -32602）且仅发 { previewDomain: "pvsh.net" }
    const emptySlugRes = await rpc(3, 'tools/call', {
      name: 'update_project_slug',
      arguments: { projectId: 77, slug: '', previewDomain: 'pvsh.net' },
    });
    assert.equal(emptySlugRes.error, undefined, `不应返回 JSON-RPC 错误: ${JSON.stringify(emptySlugRes.error)}`);
    assert.equal(emptySlugRes.result.isError, undefined);
    assert.deepEqual(patchCalls.at(-1), { path: '/v1/projects/77/slug', body: { previewDomain: 'pvsh.net' } });
    assert.equal(emptySlugRes.result.structuredContent.previewDomain, 'pvsh.net');
    assert.equal(emptySlugRes.result.structuredContent.previewUrl, 'https://kept-slug.pvsh.net');

    // 2. 纯空格 slug: "   " + previewDomain: "PVSH.NET" -> 成功且仅发 { previewDomain: "pvsh.net" }
    const blankSlugRes = await rpc(4, 'tools/call', {
      name: 'update_project_slug',
      arguments: { projectId: 77, slug: '   ', previewDomain: 'PVSH.NET' },
    });
    assert.equal(blankSlugRes.error, undefined);
    assert.equal(blankSlugRes.result.isError, undefined);
    assert.deepEqual(patchCalls.at(-1), { path: '/v1/projects/77/slug', body: { previewDomain: 'pvsh.net' } });

    const callsBeforeInvalid = patchCalls.length;

    // 3. slug: "" + previewDomain: "" -> 返回业务工具错误 isError: true（非 -32602），且 0 次 PATCH
    const bothEmptyRes = await rpc(5, 'tools/call', {
      name: 'update_project_slug',
      arguments: { projectId: 77, slug: '', previewDomain: '' },
    });
    assert.equal(bothEmptyRes.error, undefined, '双空应由 handler 返回业务工具错误而非 -32602');
    assert.equal(bothEmptyRes.result.isError, true);
    assert.equal(bothEmptyRes.result.structuredContent.error.code, 'INVALID_PARAM');
    assert.equal(patchCalls.length, callsBeforeInvalid, '双空必须 0 次 HTTP 请求');

    // 4. 超长 slug（>100 字符）-> 返回业务工具错误 isError: true，且 0 次 PATCH
    const longSlugRes = await rpc(6, 'tools/call', {
      name: 'update_project_slug',
      arguments: { projectId: 77, slug: 'a'.repeat(101) },
    });
    assert.equal(longSlugRes.error, undefined);
    assert.equal(longSlugRes.result.isError, true);
    assert.equal(longSlugRes.result.structuredContent.error.code, 'INVALID_PARAM');
    assert.equal(patchCalls.length, callsBeforeInvalid, '超长 slug 必须 0 次 HTTP 请求');
  } finally {
    child.kill('SIGTERM');
    mockServer.closeAllConnections();
    await new Promise((resolve) => mockServer.close(resolve));
    await rm(fakeHome, { recursive: true, force: true });
  }
});
