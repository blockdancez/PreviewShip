import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  ApiError,
  normalizePreviewDomain,
  parseRequiredPreviewDomain,
  resolvePreviewDomain,
} from '../dist/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliBin = path.resolve(__dirname, '../bin/previewship.mjs');

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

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
    fields[nameMatch[1]] = /filename="/.test(headers)
      ? `<file:${value.length}>`
      : Buffer.from(value, 'latin1').toString('utf-8');
  }
  return fields;
}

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

test('previewDomain 纯函数规范化、白名单校验、控制字符拦截与优先级', () => {
  assert.equal(normalizePreviewDomain(undefined), undefined);
  assert.equal(normalizePreviewDomain(null), undefined);
  assert.equal(normalizePreviewDomain(''), undefined);
  assert.equal(normalizePreviewDomain('   '), undefined);
  assert.equal(normalizePreviewDomain('previewship.net'), 'previewship.net');
  assert.equal(normalizePreviewDomain('PREVIEWSHIP.NET'), 'previewship.net');
  assert.equal(normalizePreviewDomain('pvsh.net'), 'pvsh.net');
  assert.equal(normalizePreviewDomain('  PVSH.NET  '), 'pvsh.net');

  for (const invalid of [
    'foo.com',
    'sub.pvsh.net',
    '*.pvsh.net',
    'https://pvsh.net',
    'pvsh.net/path',
    'pvsh.net\n',
    'pvsh.net\r\n',
    'pvsh.net\t',
    'pvsh.net\u0000',
    'pvsh.net\u007f',
    '\n',
  ]) {
    assert.throws(
      () => normalizePreviewDomain(invalid),
      (err) => err instanceof ApiError && err.status === 400 && err.code === 'INVALID_PREVIEW_DOMAIN',
      `应拒绝非法域名输入: ${JSON.stringify(invalid)}`,
    );
  }

  assert.throws(
    () => parseRequiredPreviewDomain(''),
    (err) => err instanceof ApiError && err.code === 'INVALID_PREVIEW_DOMAIN',
  );

  // 显式参数优先于 PREVIEWSHIP_PREVIEW_DOMAIN
  assert.equal(resolvePreviewDomain('previewship.net', { PREVIEWSHIP_PREVIEW_DOMAIN: 'pvsh.net' }), 'previewship.net');
  assert.equal(resolvePreviewDomain('PVSH.NET', { PREVIEWSHIP_PREVIEW_DOMAIN: 'invalid.com' }), 'pvsh.net');
  assert.equal(resolvePreviewDomain(undefined, { PREVIEWSHIP_PREVIEW_DOMAIN: 'PVSH.NET' }), 'pvsh.net');
  assert.equal(resolvePreviewDomain(undefined, { PREVIEWSHIP_PREVIEW_DOMAIN: '   ' }), undefined);
  assert.equal(resolvePreviewDomain(undefined, {}), undefined);
  assert.throws(
    () => resolvePreviewDomain(undefined, { PREVIEWSHIP_PREVIEW_DOMAIN: 'evil.com' }),
    (err) => err instanceof ApiError && err.code === 'INVALID_PREVIEW_DOMAIN',
  );
});

test('CLI deploy / --worktree / arena / projects rename & domain / 游客防降级 / 403 DOWNGRADE_NOT_ALLOWED 端到端测试', { timeout: 30000 }, async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'previewship-cli-domain-'));
  const fakeHome = path.join(rootDir, 'home');
  const repoDir = path.join(rootDir, 'domain-repo');
  const distDir = path.join(repoDir, 'dist');
  const wtDir = path.join(rootDir, 'wt-short');
  const branchA = path.join(rootDir, 'branch-a');
  const branchB = path.join(rootDir, 'branch-b');

  await mkdir(fakeHome, { recursive: true });
  await mkdir(distDir, { recursive: true });
  await mkdir(branchA, { recursive: true });
  await mkdir(branchB, { recursive: true });
  await writeFile(path.join(distDir, 'index.html'), '<h1>Domain Test</h1>');
  await writeFile(path.join(branchA, 'index.html'), '<h1>Arena A</h1>');
  await writeFile(path.join(branchB, 'index.html'), '<h1>Arena B</h1>');

  execFileSync('git', ['init', '-b', 'main'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repoDir, stdio: 'ignore' });
  await writeFile(path.join(repoDir, 'README.md'), '# test');
  execFileSync('git', ['add', 'README.md'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['worktree', 'add', '-b', 'feat/short-domain', wtDir], { cwd: repoDir, stdio: 'ignore' });
  await mkdir(path.join(wtDir, 'dist'), { recursive: true });
  await writeFile(path.join(wtDir, 'dist', 'index.html'), '<h1>WT Short</h1>');

  let requestCount = 0;
  let seq = 0;
  let forceDowngrade403 = false;
  const deployCalls = [];
  const guestCalls = [];
  const patchSlugCalls = [];
  const deploymentMeta = new Map();

  const server = createServer(async (req, res) => {
    requestCount += 1;
    const body = await readBody(req);
    const url = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Content-Type', 'application/json');

    if (req.method === 'POST' && url.pathname === '/v1/deployments') {
      const fields = parseMultipartFields(req.headers['content-type'], body);
      deployCalls.push({ fields, headers: req.headers });
      if (forceDowngrade403 && fields.previewDomain === 'pvsh.net') {
        res.statusCode = 403;
        res.end(JSON.stringify({
          error: {
            code: 'DOWNGRADE_NOT_ALLOWED',
            message: '极简短域名 pvsh.net 仅限 Pro 订阅使用，请升级后启用',
          },
        }));
        return;
      }
      seq += 1;
      const domain = fields.previewDomain || 'previewship.net';
      const slug = `${fields.projectName.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}-${seq}`;
      const depId = 1000 + seq;
      deploymentMeta.set(depId, {
        deploymentId: depId,
        projectId: 42,
        projectName: fields.projectName,
        slug,
        previewDomain: domain,
        effectivePreviewDomain: domain,
        shortDomainUnlocked: domain === 'pvsh.net',
        previewUrl: `https://${slug}.${domain}`,
      });
      res.statusCode = 201;
      res.end(JSON.stringify({
        deploymentId: depId,
        status: 'QUEUED',
        visibility: 'PUBLIC',
        previewDomain: domain,
        effectivePreviewDomain: domain,
        shortDomainUnlocked: domain === 'pvsh.net',
        createdAt: new Date().toISOString(),
      }));
      return;
    }

    if (req.method === 'GET' && url.pathname.startsWith('/v1/deployments/')) {
      const id = Number(url.pathname.split('/').pop());
      const meta = deploymentMeta.get(id);
      res.statusCode = 200;
      res.end(JSON.stringify({
        ...meta,
        status: 'READY',
        urlStatus: 'READY',
        visibility: 'PUBLIC',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/public/guest/deployments') {
      const fields = parseMultipartFields(req.headers['content-type'], body);
      guestCalls.push({ fields });
      seq += 1;
      const depId = 2000 + seq;
      const token = `tok_guest_domain_${seq}_abcdef123456`;
      deploymentMeta.set(token, {
        deploymentId: depId,
        projectId: 90,
        projectName: fields.projectName,
        slug: `guest-${seq}`,
        previewUrl: `https://guest-${seq}.previewship.net`,
      });
      res.statusCode = 201;
      res.end(JSON.stringify({
        projectId: 90,
        projectName: fields.projectName,
        slug: `guest-${seq}`,
        deploymentId: depId,
        status: 'QUEUED',
        claimToken: token,
        claimUrl: `https://previewship.com/try#claim=${token}`,
        previewUrl: `https://guest-${seq}.previewship.net`,
        expiresAt: '2099-01-01T00:00:00Z',
        isGuest: true,
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/public/guest/deployments/lookup') {
      const json = JSON.parse(body.toString('utf-8'));
      const meta = deploymentMeta.get(json.token);
      res.statusCode = 200;
      res.end(JSON.stringify({
        ...meta,
        status: 'READY',
        urlStatus: 'READY',
        previewExpiresAt: '2099-01-01T00:00:00Z',
        visibility: 'PUBLIC',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      return;
    }

    if (req.method === 'PATCH' && /^\/v1\/projects\/\d+\/slug$/.test(url.pathname)) {
      const json = JSON.parse(body.toString('utf-8'));
      patchSlugCalls.push({
        method: req.method,
        path: url.pathname,
        apiKey: req.headers['x-api-key'],
        contentType: req.headers['content-type'],
        body: json,
      });
      if (forceDowngrade403 && json.previewDomain === 'pvsh.net') {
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
      const slug = json.slug || 'existing-slug';
      const domain = json.previewDomain || 'previewship.net';
      res.statusCode = 200;
      res.end(JSON.stringify({
        projectId,
        slug,
        previousSlug: 'existing-slug',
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
          id: 42,
          name: 'landing-demo',
          slug: 'landing-demo',
          latestDeploymentId: 1001,
          latestDeploymentStatus: 'READY',
          latestDeploymentSource: 'CLI',
          latestDeployedAt: '2026-12-24T00:00:00Z',
          deploymentCount: 2,
          previewUrl: 'https://landing-demo.pvsh.net',
          previewDomain: 'pvsh.net',
          effectivePreviewDomain: 'pvsh.net',
          shortDomainUnlocked: true,
          previewExpiresAt: null,
          projectStatus: 'ACTIVE',
          projectVisibility: 'PUBLIC',
          passwordProtected: false,
          abuseBlockedAt: null,
          abuseBlockedReason: null,
          urlStatus: 'READY',
          canRedeploy: false,
          createdAt: '2026-12-24T00:00:00Z',
          updatedAt: '2026-12-24T00:00:00Z',
        }],
      }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/projects/42') {
      res.statusCode = 200;
      res.end(JSON.stringify({
        id: 42,
        name: 'landing-demo',
        slug: 'landing-demo',
        latestDeploymentId: 1001,
        latestDeploymentStatus: 'READY',
        latestDeploymentSource: 'CLI',
        latestDeployedAt: '2026-12-24T00:00:00Z',
        deploymentCount: 2,
        previewUrl: 'https://landing-demo.pvsh.net',
        previewDomain: 'pvsh.net',
        effectivePreviewDomain: 'pvsh.net',
        shortDomainUnlocked: true,
        previewExpiresAt: null,
        projectStatus: 'ACTIVE',
        projectVisibility: 'PUBLIC',
        passwordProtected: false,
        abuseBlockedAt: null,
        abuseBlockedReason: null,
        urlStatus: 'READY',
        canRedeploy: false,
        createdAt: '2026-12-24T00:00:00Z',
        updatedAt: '2026-12-24T00:00:00Z',
      }));
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: `Unexpected ${req.method} ${url.pathname}` } }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const serverUrl = `http://127.0.0.1:${server.address().port}`;

  const guestEnv = {
    ...process.env,
    HOME: fakeHome,
    NO_COLOR: '1',
    PREVIEWSHIP_SERVER_URL: serverUrl,
  };
  delete guestEnv.PREVIEWSHIP_API_KEY;
  delete guestEnv.PREVIEWSHIP_PREVIEW_DOMAIN;
  delete guestEnv.CI;

  const authEnv = {
    ...guestEnv,
    PREVIEWSHIP_API_KEY: 'ps_live_domain_test_key_1234567890',
  };

  try {
    // 1. 前置拦截：缺值、吞噬 --json、空串、非法域名、控制字符、非法环境变量 -> 必须非 0 且 0 次 HTTP 请求
    const invalidDeployCases = [
      { args: ['deploy', './dist', '--domain'], env: authEnv },
      { args: ['deploy', './dist', '--domain', '--json'], env: authEnv },
      { args: ['deploy', './dist', '--domain=', '--json'], env: authEnv },
      { args: ['deploy', './dist', '--domain', 'foo.com', '--json'], env: authEnv },
      { args: ['deploy', './dist', '--domain=sub.pvsh.net', '--json'], env: authEnv },
      { args: ['deploy', './dist', '--domain', '*.pvsh.net', '--json'], env: authEnv },
      { args: ['deploy', './dist', '--domain', 'pvsh.net\n', '--json'], env: authEnv },
      { args: ['deploy', './dist', '--json'], env: { ...authEnv, PREVIEWSHIP_PREVIEW_DOMAIN: 'bad.example.com' } },
      { args: ['deploy', './dist', '--json'], env: { ...authEnv, PREVIEWSHIP_PREVIEW_DOMAIN: 'pvsh.net\r' } },
    ];
    for (const c of invalidDeployCases) {
      const res = await runCli(c.args, { cwd: repoDir, env: c.env });
      assert.notEqual(res.code, 0, `应拒绝参数: ${c.args.join(' ')}`);
    }
    assert.equal(requestCount, 0, '前置校验失败时绝不得发起任何 HTTP 请求');

    // 2. 游客模式红线：无凭据时请求 --domain pvsh.net 或 PREVIEWSHIP_PREVIEW_DOMAIN=pvsh.net -> 打包上传前直接拒绝（0 次 HTTP 请求）
    const guestShortFlag = await runCli(['deploy', './dist', '--domain', 'pvsh.net', '--no-clipboard'], {
      cwd: repoDir,
      env: guestEnv,
    });
    assert.notEqual(guestShortFlag.code, 0);
    assert.match(guestShortFlag.stderr, /pvsh\.net/);
    assert.match(guestShortFlag.stderr, /previewship login|PREVIEWSHIP_API_KEY/);
    assert.match(guestShortFlag.stderr, /https:\/\/previewship\.com\/pricing/);

    const guestShortEnv = await runCli(['deploy', './dist', '--json', '--no-clipboard'], {
      cwd: repoDir,
      env: { ...guestEnv, PREVIEWSHIP_PREVIEW_DOMAIN: 'PVSH.NET' },
    });
    assert.notEqual(guestShortEnv.code, 0);
    const guestShortEnvJson = JSON.parse(guestShortEnv.stdout);
    assert.equal(guestShortEnvJson.success, false);
    assert.equal(guestShortEnvJson.error.code, 'DOWNGRADE_NOT_ALLOWED');
    assert.equal(requestCount, 0, '游客模式请求 pvsh.net 必须 0 次 HTTP 请求');

    // 2b. 游客模式显式传 --domain previewship.net 放行并走游客通道
    const guestDefaultDomain = await runCli(['deploy', './dist', '--domain', 'PREVIEWSHIP.NET', '--json', '--no-clipboard'], {
      cwd: repoDir,
      env: guestEnv,
    });
    assert.equal(guestDefaultDomain.code, 0, guestDefaultDomain.stderr);
    assert.equal(guestCalls.length, 1);

    // 3. 认证部署：--domain pvsh.net / --domain=PVSH.NET / PREVIEWSHIP_PREVIEW_DOMAIN / 命令行覆盖环境变量 / 两者均空省略字段
    const depFlag = await runCli(['deploy', '--domain', 'pvsh.net', './dist', '--json', '--no-clipboard'], {
      cwd: repoDir,
      env: authEnv,
    });
    assert.equal(depFlag.code, 0, depFlag.stderr);
    const depFlagJson = JSON.parse(depFlag.stdout);
    assert.equal(depFlagJson.success, true);
    assert.equal(depFlagJson.previewDomain, 'pvsh.net');
    assert.equal(depFlagJson.effectivePreviewDomain, 'pvsh.net');
    assert.equal(depFlagJson.shortDomainUnlocked, true);
    assert.match(depFlagJson.previewUrl, /\.pvsh\.net$/);
    assert.equal(deployCalls.at(-1).fields.previewDomain, 'pvsh.net');

    const depEqUpper = await runCli(['deploy', './dist', '--domain=PVSH.NET', '--json', '--no-clipboard'], {
      cwd: repoDir,
      env: authEnv,
    });
    assert.equal(depEqUpper.code, 0, depEqUpper.stderr);
    assert.equal(deployCalls.at(-1).fields.previewDomain, 'pvsh.net');

    const depEnv = await runCli(['deploy', './dist', '--json', '--no-clipboard'], {
      cwd: repoDir,
      env: { ...authEnv, PREVIEWSHIP_PREVIEW_DOMAIN: 'PVSH.NET' },
    });
    assert.equal(depEnv.code, 0, depEnv.stderr);
    assert.equal(deployCalls.at(-1).fields.previewDomain, 'pvsh.net');

    const depOverride = await runCli(['deploy', './dist', '--domain', 'previewship.net', '--json', '--no-clipboard'], {
      cwd: repoDir,
      env: { ...authEnv, PREVIEWSHIP_PREVIEW_DOMAIN: 'pvsh.net' },
    });
    assert.equal(depOverride.code, 0, depOverride.stderr);
    assert.equal(deployCalls.at(-1).fields.previewDomain, 'previewship.net');

    const depOmit = await runCli(['deploy', './dist', '--json', '--no-clipboard'], {
      cwd: repoDir,
      env: authEnv,
    });
    assert.equal(depOmit.code, 0, depOmit.stderr);
    assert.equal('previewDomain' in deployCalls.at(-1).fields, false, '未指定域名时不得向 /v1/deployments 发送 previewDomain 字段');

    // 4. --worktree 与 arena 透传 --domain pvsh.net
    const wtDeploy = await runCli(['deploy', './dist', '--worktree', '--domain', 'pvsh.net', '--json', '--no-clipboard'], {
      cwd: wtDir,
      env: authEnv,
    });
    assert.equal(wtDeploy.code, 0, wtDeploy.stderr);
    const wtJson = JSON.parse(wtDeploy.stdout);
    assert.equal(wtJson.projectName, 'domain-repo-feat-short-domain');
    assert.equal(deployCalls.at(-1).fields.previewDomain, 'pvsh.net');

    const beforeArenaDeploys = deployCalls.length;
    const arenaRes = await runCli(
      [
        'arena',
        '--entry', `A=${branchA}`,
        '--entry', `B=${branchB}`,
        '-n', 'short-arena',
        '--domain', 'PVSH.NET',
        '--json',
        '--no-clipboard',
      ],
      { cwd: rootDir, env: authEnv },
    );
    assert.equal(arenaRes.code, 0, arenaRes.stderr);
    const arenaJson = JSON.parse(arenaRes.stdout);
    assert.equal(arenaJson.success, true);
    assert.match(arenaJson.previewUrl, /\.pvsh\.net$/);
    assert.equal(arenaJson.previewDomain, 'pvsh.net');
    const arenaCalls = deployCalls.slice(beforeArenaDeploys);
    assert.equal(arenaCalls.length, 3, 'Arena 应部署 2 个本地条目 + 1 个聚合页');
    for (const call of arenaCalls) {
      assert.equal(call.fields.previewDomain, 'pvsh.net');
    }

    // 5. projects rename / projects domain 参数前置校验（0 HTTP 请求）
    const beforePatchReqs = requestCount;
    for (const badArgs of [
      ['projects', 'rename', '42', '--json'],
      ['projects', 'rename', '42', '--slug', '--json'],
      ['projects', 'rename', '42', '--domain', '--json'],
      ['projects', 'rename', '42', '--domain=', '--json'],
      ['projects', 'rename', '42', '--domain', 'evil.com', '--json'],
      ['projects', 'rename', '../42', '--domain', 'pvsh.net', '--json'],
      ['projects', 'rename', '42/evil', '--domain', 'pvsh.net', '--json'],
      ['projects', 'rename', '42?x=1', '--domain', 'pvsh.net', '--json'],
      ['projects', 'rename', '42#frag', '--domain', 'pvsh.net', '--json'],
      ['projects', 'rename', '42\n', '--domain', 'pvsh.net', '--json'],
      ['projects', 'domain', '42', '--json'],
      ['projects', 'domain', '42', 'foo.com', '--json'],
      ['projects', 'domain', '0', 'pvsh.net', '--json'],
    ]) {
      const r = await runCli(badArgs, { cwd: repoDir, env: authEnv });
      assert.notEqual(r.code, 0, `应拒绝非法 projects 命令: ${badArgs.join(' ')}`);
    }
    assert.equal(requestCount, beforePatchReqs, '非法 projects rename/domain 参数必须 0 次 HTTP 请求');

    // 6. projects rename（仅 --slug、仅 --domain、双改）与 projects domain 便捷别名
    const renameSlugOnly = await runCli(['projects', 'rename', '42', '--slug', 'new-launch', '--json'], {
      cwd: repoDir,
      env: authEnv,
    });
    assert.equal(renameSlugOnly.code, 0, renameSlugOnly.stderr);
    assert.equal(patchSlugCalls.at(-1).path, '/v1/projects/42/slug');
    assert.deepEqual(patchSlugCalls.at(-1).body, { slug: 'new-launch' });

    const renameDomainOnly = await runCli(['projects', 'rename', '42', '--domain', 'PVSH.NET', '--json'], {
      cwd: repoDir,
      env: authEnv,
    });
    assert.equal(renameDomainOnly.code, 0, renameDomainOnly.stderr);
    const renameDomainJson = JSON.parse(renameDomainOnly.stdout);
    assert.deepEqual(patchSlugCalls.at(-1).body, { previewDomain: 'pvsh.net' });
    assert.equal(renameDomainJson.projectId, 42);
    assert.equal(renameDomainJson.previewDomain, 'pvsh.net');
    assert.equal(renameDomainJson.effectivePreviewDomain, 'pvsh.net');
    assert.equal(renameDomainJson.shortDomainUnlocked, true);
    assert.equal(renameDomainJson.previewUrl, 'https://existing-slug.pvsh.net');

    const renameBoth = await runCli(['projects', 'rename', '42', '--slug', 'brand-clean', '--domain', 'pvsh.net', '--json'], {
      cwd: repoDir,
      env: authEnv,
    });
    assert.equal(renameBoth.code, 0, renameBoth.stderr);
    assert.deepEqual(patchSlugCalls.at(-1).body, { slug: 'brand-clean', previewDomain: 'pvsh.net' });

    const domainAlias = await runCli(['projects', 'domain', '42', 'pvsh.net', '--json'], {
      cwd: repoDir,
      env: authEnv,
    });
    assert.equal(domainAlias.code, 0, domainAlias.stderr);
    assert.deepEqual(patchSlugCalls.at(-1).body, { previewDomain: 'pvsh.net' });
    assert.equal(JSON.parse(domainAlias.stdout).previewUrl, 'https://existing-slug.pvsh.net');

    // 7. 服务端 403 DOWNGRADE_NOT_ALLOWED 输出清晰升级引导（指向 https://previewship.com/pricing）
    forceDowngrade403 = true;
    const dep403 = await runCli(['deploy', './dist', '--domain', 'pvsh.net', '--no-clipboard'], {
      cwd: repoDir,
      env: authEnv,
    });
    assert.notEqual(dep403.code, 0);
    assert.match(dep403.stderr, /pvsh\.net/);
    assert.match(dep403.stderr, /https:\/\/previewship\.com\/pricing/);

    const patch403 = await runCli(['projects', 'domain', '42', 'pvsh.net'], {
      cwd: repoDir,
      env: authEnv,
    });
    assert.notEqual(patch403.code, 0);
    assert.match(patch403.stderr, /https:\/\/previewship\.com\/pricing/);

    // 8. projects list / get 与 --help 准确展示域名信息
    const listOut = await runCli(['projects', 'list'], { cwd: repoDir, env: authEnv });
    assert.equal(listOut.code, 0, listOut.stderr);
    assert.match(listOut.stdout, /Domain:\s+pvsh\.net/);

    const getOut = await runCli(['projects', 'get', '42'], { cwd: repoDir, env: authEnv });
    assert.equal(getOut.code, 0, getOut.stderr);
    assert.match(getOut.stdout, /Domain:\s+pvsh\.net/);
    assert.match(getOut.stdout, /Short domain \(pvsh\.net\):\s+unlocked/);

    const helpOut = await runCli(['--help'], { cwd: repoDir, env: authEnv });
    assert.equal(helpOut.code, 0);
    assert.match(helpOut.stdout, /--domain/);
    assert.match(helpOut.stdout, /PREVIEWSHIP_PREVIEW_DOMAIN/);
    assert.match(helpOut.stdout, /projects rename/);
    assert.match(helpOut.stdout, /projects domain/);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(rootDir, { recursive: true, force: true });
  }
});
