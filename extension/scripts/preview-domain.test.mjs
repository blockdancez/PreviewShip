import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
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
    const value = part.slice(headerEnd + 4).replace(/\r\n$/, '');
    fields[nameMatch[1]] = /filename="/.test(headers)
      ? `<file:${value.length}>`
      : Buffer.from(value, 'latin1').toString('utf-8');
  }
  return fields;
}

test('Extension package.json 1.1.0 配置项（含 scope: resource）、命令声明与 .vscodeignore 排除契约校验', async () => {
  const pkg = JSON.parse(await readFile(path.resolve('package.json'), 'utf-8'));
  assert.equal(pkg.version, '1.1.0');

  const selectCmd = pkg.contributes.commands.find((c) => c.command === 'previewship.selectDomain');
  assert.ok(selectCmd, '必须注册 previewship.selectDomain 命令');
  assert.equal(selectCmd.title, 'PreviewShip: Select Preview Domain');

  const domainProp = pkg.contributes.configuration.properties['previewship.previewDomain'];
  assert.ok(domainProp, '必须声明 previewship.previewDomain 配置项');
  assert.equal(domainProp.type, 'string');
  assert.equal(domainProp.scope, 'resource', 'previewship.previewDomain 必须声明 scope: "resource" 以支持多根工作区文件夹级配置');
  assert.equal(domainProp.default, '');
  assert.deepEqual(domainProp.enum, ['', 'previewship.net', 'pvsh.net']);
  assert.equal(domainProp.enumDescriptions.length, 3);

  const vscodeignore = await readFile(path.resolve('.vscodeignore'), 'utf-8');
  assert.match(vscodeignore, /^scripts\/\*\*$/m, '.vscodeignore 必须排除 scripts/** 防止测试脚本打入 VSIX');
  assert.match(vscodeignore, /^\*\*\/\*\.test\.\*$/m, '.vscodeignore 必须排除 **/*.test.*');
});

test('Extension previewDomain 校验、QuickPick 作用域切换、FormData 透传/省略与 403 DOWNGRADE_NOT_ALLOWED 双按钮自愈', { timeout: 20000 }, async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'previewship-ext-domain-'));
  const receivedCalls = [];
  let force403 = false;

  const server = createServer(async (req, res) => {
    const body = await readBody(req);
    const url = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Content-Type', 'application/json');

    if (req.method === 'POST' && url.pathname === '/v1/deployments') {
      const fields = parseMultipartFields(req.headers['content-type'], body);
      receivedCalls.push({ fields, apiKey: req.headers['x-api-key'] });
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
      res.statusCode = 201;
      res.end(JSON.stringify({
        deploymentId: 3001,
        status: 'QUEUED',
        previewDomain: fields.previewDomain || 'previewship.net',
        effectivePreviewDomain: fields.previewDomain || 'previewship.net',
        shortDomainUnlocked: fields.previewDomain === 'pvsh.net',
        createdAt: '2026-12-24T00:00:00Z',
      }));
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'unexpected' } }));
  });

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const serverUrl = `http://127.0.0.1:${server.address().port}`;

    const previewDomainOut = path.join(tmpDir, 'preview-domain.mjs');
    const apiClientOut = path.join(tmpDir, 'api-client.mjs');
    const errorActionsOut = path.join(tmpDir, 'error-actions.mjs');

    await Promise.all([
      build({ entryPoints: ['src/preview-domain.ts'], outfile: previewDomainOut, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' }),
      build({ entryPoints: ['src/api-client.ts'], outfile: apiClientOut, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' }),
      build({ entryPoints: ['src/error-actions.ts'], outfile: errorActionsOut, bundle: true, platform: 'node', format: 'esm', logLevel: 'silent' }),
    ]);

    const {
      normalizePreviewDomainSetting,
      buildDomainQuickPickItems,
      applyPreviewDomainSelection,
      resetPreviewDomainConfiguration,
      CONFIG_TARGET_GLOBAL,
      CONFIG_TARGET_WORKSPACE,
      CONFIG_TARGET_WORKSPACE_FOLDER,
    } = await import(pathToFileURL(previewDomainOut).href);
    const { ApiClient } = await import(pathToFileURL(apiClientOut).href);
    const { presentApiError } = await import(pathToFileURL(errorActionsOut).href);

    // 1. 配置值规范化与非法值/控制字符拦截
    assert.equal(normalizePreviewDomainSetting(''), undefined);
    assert.equal(normalizePreviewDomainSetting('   '), undefined);
    assert.equal(normalizePreviewDomainSetting(undefined), undefined);
    assert.equal(normalizePreviewDomainSetting('previewship.net'), 'previewship.net');
    assert.equal(normalizePreviewDomainSetting('PVSH.NET'), 'pvsh.net');
    for (const bad of ['foo.com', 'sub.pvsh.net', '*.pvsh.net', 'pvsh.net\n', 'pvsh.net\r\n', 'pvsh.net\u0000', 123]) {
      assert.throws(() => normalizePreviewDomainSetting(bad), /Invalid previewship\.previewDomain/);
    }

    // 2. QuickPick 项高亮当前生效值
    const itemsAuto = buildDomainQuickPickItems('');
    assert.equal(itemsAuto.length, 3);
    assert.equal(itemsAuto[0].description, '(Current)');
    assert.equal(itemsAuto[2].value, 'pvsh.net');

    const itemsShort = buildDomainQuickPickItems('PVSH.NET');
    assert.match(itemsShort[2].description, /\(Current\)/);

    // 3. applyPreviewDomainSelection 尊重工作区覆盖作用域
    const makeStore = (initial) => {
      const updates = [];
      return {
        updates,
        get(_key, def) {
          return initial.workspaceFolderValue ?? initial.workspaceValue ?? initial.globalValue ?? def;
        },
        inspect() {
          return { ...initial };
        },
        async update(key, value, target) {
          updates.push({ key, value, target });
        },
      };
    };

    const wsStore = makeStore({ globalValue: '', workspaceValue: 'pvsh.net' });
    await applyPreviewDomainSelection(wsStore, 'previewship.net');
    assert.deepEqual(wsStore.updates, [
      { key: 'previewDomain', value: 'previewship.net', target: CONFIG_TARGET_WORKSPACE },
    ]);

    const globalStore = makeStore({ globalValue: '' });
    await applyPreviewDomainSelection(globalStore, 'pvsh.net');
    assert.deepEqual(globalStore.updates, [
      { key: 'previewDomain', value: 'pvsh.net', target: CONFIG_TARGET_GLOBAL },
    ]);

    // 4. resetPreviewDomainConfiguration：三层均为短域时全部清理；多根场景仅文件夹 A 为 pvsh.net 而上层为合法 previewship.net 时保留上层不误伤
    const multiScopeStore = makeStore({
      globalValue: 'pvsh.net',
      workspaceValue: 'pvsh.net',
      workspaceFolderValue: 'pvsh.net',
    });
    await resetPreviewDomainConfiguration(multiScopeStore);
    assert.deepEqual(multiScopeStore.updates, [
      { key: 'previewDomain', value: undefined, target: CONFIG_TARGET_WORKSPACE_FOLDER },
      { key: 'previewDomain', value: undefined, target: CONFIG_TARGET_WORKSPACE },
      { key: 'previewDomain', value: '', target: CONFIG_TARGET_GLOBAL },
    ]);

    const folderOnlyStore = makeStore({
      globalValue: undefined,
      workspaceValue: 'previewship.net',
      workspaceFolderValue: 'pvsh.net',
    });
    await resetPreviewDomainConfiguration(folderOnlyStore, { hasWorkspaceFolder: true, hasWorkspace: true });
    assert.deepEqual(folderOnlyStore.updates, [
      { key: 'previewDomain', value: undefined, target: CONFIG_TARGET_WORKSPACE_FOLDER },
    ], '仅文件夹级设 pvsh.net 且上层为合法 previewship.net 时，不得误删上层工作区配置');

    // 5. ApiClient.createDeployment FormData 透传、省略与非法值 0 请求拦截
    const client = new ApiClient(() => serverUrl, async () => 'ps_live_ext_test_1234567890');
    const zipBuf = Buffer.from('PK\x03\x04mockzip');

    await assert.rejects(() => client.createDeployment('demo', zipBuf, 'EXTENSION', 'evil.com'), /Invalid previewship\.previewDomain/);
    assert.equal(receivedCalls.length, 0, '非法 previewDomain 不得发起网络请求');

    await client.createDeployment('demo', zipBuf, 'EXTENSION', '');
    assert.equal('previewDomain' in receivedCalls.at(-1).fields, false, '空字符串配置时 FormData 不得包含 previewDomain');

    await client.createDeployment('demo', zipBuf, 'EXTENSION', 'previewship.net');
    assert.equal(receivedCalls.at(-1).fields.previewDomain, 'previewship.net');

    await client.createDeployment('demo', zipBuf, 'EXTENSION', 'PVSH.NET');
    assert.equal(receivedCalls.at(-1).fields.previewDomain, 'pvsh.net');

    // 6. 服务端 403 DOWNGRADE_NOT_ALLOWED -> 捕获 ApiError 并验证双按钮（View Pricing / Reset to Default Domain）
    force403 = true;
    let caught403;
    try {
      await client.createDeployment('demo', zipBuf, 'EXTENSION', 'pvsh.net');
    } catch (err) {
      caught403 = err;
    }
    assert.ok(caught403, '应抛出 403 ApiError');
    assert.equal(caught403.status, 403);
    assert.equal(caught403.code, 'DOWNGRADE_NOT_ALLOWED');

    // 6a. 点击 View Pricing -> 打开 https://previewship.com/pricing
    const openedUrls = [];
    let capturedButtons = [];
    await presentApiError(caught403, {
      async showErrorMessage(_msg, ...items) {
        capturedButtons = items;
        return 'View Pricing';
      },
      async showWarningMessage() { return undefined; },
      async showInformationMessage() { return undefined; },
      executeCommand() {},
      openExternalUrl(url) { openedUrls.push(url); },
      getConfig: () => makeStore({ globalValue: 'pvsh.net' }),
    });
    assert.deepEqual(capturedButtons, ['View Pricing', 'Reset to Default Domain']);
    assert.deepEqual(openedUrls, ['https://previewship.com/pricing']);

    // 6b. 点击 Reset to Default Domain -> 重置 workspace + global 配置并弹出确认提示
    const resetStore = makeStore({ globalValue: 'pvsh.net', workspaceValue: 'pvsh.net' });
    const infoMessages = [];
    await presentApiError(caught403, {
      async showErrorMessage() { return 'Reset to Default Domain'; },
      async showWarningMessage() { return undefined; },
      async showInformationMessage(msg) { infoMessages.push(msg); return undefined; },
      executeCommand() {},
      openExternalUrl() {},
      getConfig: () => resetStore,
    });
    assert.deepEqual(resetStore.updates, [
      { key: 'previewDomain', value: undefined, target: CONFIG_TARGET_WORKSPACE },
      { key: 'previewDomain', value: '', target: CONFIG_TARGET_GLOBAL },
    ]);
    assert.equal(infoMessages.length, 1);
    assert.match(infoMessages[0], /reset to default/i);

    // 6b-2. 点击 Reset to Default Domain 时若宿主拒绝写入配置：不得抛未处理 rejection，不得弹出成功提示，必须明确报错告知原配置仍生效
    const failingStore = {
      get: () => 'pvsh.net',
      inspect: () => ({ globalValue: 'pvsh.net' }),
      async update() {
        throw new Error('Settings file is read-only');
      },
    };
    const errorDialogs = [];
    const infoDialogsOnFail = [];
    await presentApiError(caught403, {
      async showErrorMessage(msg, ...items) {
        errorDialogs.push({ msg, items });
        return items.includes('Reset to Default Domain') ? 'Reset to Default Domain' : undefined;
      },
      async showWarningMessage() { return undefined; },
      async showInformationMessage(msg) { infoDialogsOnFail.push(msg); return undefined; },
      executeCommand() {},
      openExternalUrl() {},
      getConfig: () => failingStore,
    });
    assert.equal(infoDialogsOnFail.length, 0, '配置写入失败时严禁冒报重置成功');
    assert.equal(errorDialogs.length, 2, '应在 403 提示后再弹出配置重置失败提示');
    assert.match(errorDialogs[1].msg, /Failed to reset PreviewShip preview domain/i);
    assert.match(errorDialogs[1].msg, /Settings file is read-only/);
    assert.match(errorDialogs[1].msg, /No settings were changed/i);
    assert.match(errorDialogs[1].msg, /remains "pvsh\.net"/);
    assert.match(errorDialogs[1].msg, /global \("pvsh\.net"\)/);
    assert.doesNotMatch(errorDialogs[1].msg, /previous previewDomain setting is still active/i);

    // 6c. 非域名 403 ACCOUNT_BLOCKED 不得弹出 View Pricing 或 Reset to Default Domain
    let blockedButtons = [];
    await presentApiError(
      Object.assign(new Error('Account suspended'), { status: 403, code: 'ACCOUNT_BLOCKED' }),
      {
        async showErrorMessage(_msg, ...items) {
          blockedButtons = items;
          return undefined;
        },
        async showWarningMessage() { return undefined; },
        async showInformationMessage() { return undefined; },
        executeCommand() {},
        openExternalUrl() {},
        getConfig: () => makeStore({}),
      },
    );
    assert.deepEqual(blockedButtons, []);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('编译产物 out/extension.js 在严格 resource 作用域多根工作区宿主中完成选域、部署、403 独立重置与拒写 0 unhandledRejection', { timeout: 25000 }, async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'previewship-ext-multiroot-'));
  const folderADir = path.join(rootDir, 'folder-a');
  const folderBDir = path.join(rootDir, 'folder-b');
  await mkdir(folderADir, { recursive: true });
  await mkdir(folderBDir, { recursive: true });
  await writeFile(path.join(folderADir, 'index.html'), '<h1>Folder A</h1>');
  await writeFile(path.join(folderBDir, 'index.html'), '<h1>Folder B</h1>');

  const pkg = JSON.parse(await readFile(path.resolve('package.json'), 'utf-8'));
  const supportsResourceScope = pkg.contributes.configuration.properties['previewship.previewDomain']?.scope === 'resource';
  assert.equal(supportsResourceScope, true);

  const deployRequests = [];
  let force403OnShort = false;
  const apiServer = createServer(async (req, res) => {
    const body = await readBody(req);
    const url = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'POST' && url.pathname === '/v1/deployments') {
      const fields = parseMultipartFields(req.headers['content-type'], body);
      deployRequests.push(fields);
      if (force403OnShort && fields.previewDomain === 'pvsh.net') {
        res.statusCode = 403;
        res.end(JSON.stringify({
          error: { code: 'DOWNGRADE_NOT_ALLOWED', message: '极简短域名 pvsh.net 仅限 Pro 订阅使用' },
        }));
        return;
      }
      res.statusCode = 201;
      res.end(JSON.stringify({ deploymentId: 8801, status: 'QUEUED', createdAt: '2026-12-24T00:00:00Z' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/v1/deployments/8801') {
      res.statusCode = 200;
      res.end(JSON.stringify({
        deploymentId: 8801,
        projectName: 'multiroot',
        status: 'READY',
        urlStatus: 'READY',
        previewUrl: 'https://multiroot.previewship.net',
        createdAt: '2026-12-24T00:00:00Z',
        updatedAt: '2026-12-24T00:00:00Z',
      }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'unexpected' } }));
  });

  await new Promise((resolve) => apiServer.listen(0, '127.0.0.1', resolve));
  const serverUrl = `http://127.0.0.1:${apiServer.address().port}`;

  // 严格模拟多根工作区 VS Code / Cursor 宿主（按 package.json scope 强校验 WorkspaceFolder 读写）
  const makeUri = (fsPath) => ({ scheme: 'file', fsPath, toString: () => `file://${fsPath}` });
  const folderA = { uri: makeUri(folderADir), name: 'folder-a', index: 0 };
  const folderB = { uri: makeUri(folderBDir), name: 'folder-b', index: 1 };
  const folders = [folderA, folderB];

  const settingsState = {
    global: { serverUrl, previewDomain: undefined },
    workspace: { previewDomain: 'previewship.net' },
    folders: new Map([
      [folderADir, { previewDomain: 'pvsh.net' }],
      [folderBDir, {}],
    ]),
  };

  let rejectTargets = new Set();
  let nextQuickPickValue = null;
  let nextErrorDialogChoice = undefined;
  const shownErrors = [];
  const shownInfos = [];
  const commands = new Map();
  let activeEditor = undefined;

  const findFolderForUri = (uri) => {
    if (!uri || !uri.fsPath) return undefined;
    const resolved = path.resolve(uri.fsPath);
    return folders.find((f) => resolved === f.uri.fsPath || resolved.startsWith(f.uri.fsPath + path.sep));
  };

  const vscodeMock = {
    Uri: {
      file: (p) => makeUri(path.resolve(p)),
      parse: (s) => ({ scheme: 'https', toString: () => s }),
    },
    StatusBarAlignment: { Left: 1, Right: 2 },
    ProgressLocation: { Notification: 15 },
    ThemeColor: class ThemeColor { constructor(id) { this.id = id; } },
    workspace: {
      workspaceFolders: folders,
      workspaceFile: makeUri(path.join(rootDir, 'multi.code-workspace')),
      textDocuments: [],
      getWorkspaceFolder: findFolderForUri,
      getConfiguration(_section, resource) {
        // 严格模拟真实 VS Code WorkspaceConfiguration 快照语义：
        // get()/inspect() 读取调用 getConfiguration 时刻的浅拷贝快照，update() 修改底层 settingsState。
        // 若失败回调误复用旧快照对象，将无法看到已清除层后的最新生效域。
        const folder = supportsResourceScope ? findFolderForUri(resource) : undefined;
        const liveFolderBag = folder ? settingsState.folders.get(folder.uri.fsPath) : undefined;
        const snapGlobal = { ...settingsState.global };
        const snapWorkspace = { ...settingsState.workspace };
        const snapFolder = liveFolderBag ? { ...liveFolderBag } : undefined;
        return {
          get(key, defaultValue) {
            if (snapFolder && snapFolder[key] !== undefined) return snapFolder[key];
            if (snapWorkspace[key] !== undefined) return snapWorkspace[key];
            if (snapGlobal[key] !== undefined) return snapGlobal[key];
            return defaultValue;
          },
          inspect(key) {
            return {
              globalValue: snapGlobal[key],
              workspaceValue: snapWorkspace[key],
              workspaceFolderValue: snapFolder ? snapFolder[key] : undefined,
            };
          },
          async update(key, value, target) {
            if (rejectTargets.has(target)) {
              throw new Error(`Read-only settings rejected target ${target}`);
            }
            if (target === 3) {
              if (!supportsResourceScope || !folder || !liveFolderBag) {
                throw new Error('Unable to write to Folder Settings because previewship.previewDomain does not support the folder resource scope.');
              }
              if (value === undefined) delete liveFolderBag[key];
              else liveFolderBag[key] = value;
              return;
            }
            if (target === 2) {
              if (value === undefined) delete settingsState.workspace[key];
              else settingsState.workspace[key] = value;
              return;
            }
            if (value === undefined) delete settingsState.global[key];
            else settingsState.global[key] = value;
          },
        };
      },
    },
    window: {
      get activeTextEditor() { return activeEditor; },
      tabGroups: { activeTabGroup: { activeTab: undefined } },
      createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {}, text: '', tooltip: '', command: '' }),
      showInputBox: async (opts) => opts?.value || 'multiroot-proj',
      showQuickPick: async (items) => items.find((i) => i.value === nextQuickPickValue),
      showErrorMessage: async (msg, ...items) => {
        shownErrors.push({ msg, items });
        return typeof nextErrorDialogChoice === 'function' ? nextErrorDialogChoice(msg, items) : nextErrorDialogChoice;
      },
      showWarningMessage: async () => undefined,
      showInformationMessage: async (msg) => {
        shownInfos.push(msg);
        return undefined;
      },
      withProgress: async (_opts, task) => task({ report() {} }, { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() {} }) }),
    },
    commands: {
      registerCommand: (name, fn) => {
        commands.set(name, fn);
        return { dispose() {} };
      },
      executeCommand: async (name, ...args) => commands.get(name)?.(...args),
    },
    env: {
      clipboard: { writeText: async () => {} },
      openExternal: async () => true,
    },
  };

  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);

  const originalLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'vscode') return vscodeMock;
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    const extPath = path.resolve('out/extension.js');
    const cjsRequire = Module.createRequire(import.meta.url);
    delete cjsRequire.cache[extPath];
    const extModule = cjsRequire(extPath);
    extModule.activate({
      subscriptions: [],
      secrets: {
        get: async () => 'ps_live_multiroot_test_1234567890',
        store: async () => {},
      },
      globalState: {
        get: () => true,
        update: async () => {},
      },
    });

    // 1. 多根工作区部署 Folder A -> 精准读取 Folder A 自己的 pvsh.net，不误读上层 previewship.net
    await commands.get('previewship.deploy')(folderA.uri);
    assert.equal(deployRequests.at(-1).previewDomain, 'pvsh.net', '部署 Folder A 必须读取 Folder A 的 pvsh.net');

    // 2. 多根工作区部署 Folder B -> 精准继承上层 previewship.net，不串味 Folder A 的 pvsh.net
    await commands.get('previewship.deploy')(folderB.uri);
    assert.equal(deployRequests.at(-1).previewDomain, 'previewship.net', '部署 Folder B 必须读取上层工作区的 previewship.net');

    // 3. Folder A 命中 403 DOWNGRADE_NOT_ALLOWED 并点 Reset to Default Domain -> 仅清 Folder A 覆盖，保留上层合法 previewship.net
    force403OnShort = true;
    nextErrorDialogChoice = (_msg, items) => (items.includes('Reset to Default Domain') ? 'Reset to Default Domain' : undefined);
    await commands.get('previewship.deploy')(folderA.uri);
    assert.equal(settingsState.folders.get(folderADir).previewDomain, undefined, 'Folder A 文件夹级 pvsh.net 应被清除');
    assert.equal(settingsState.workspace.previewDomain, 'previewship.net', '上层工作区合法 previewship.net 不应被误删');
    assert.equal(unhandled.length, 0);

    // 3b. 三层全为 pvsh.net 时全部重置 [3, 2, 1] 成功
    settingsState.folders.get(folderADir).previewDomain = 'pvsh.net';
    settingsState.workspace.previewDomain = 'pvsh.net';
    settingsState.global.previewDomain = 'pvsh.net';
    rejectTargets = new Set();
    await commands.get('previewship.deploy')(folderA.uri);
    assert.equal(settingsState.folders.get(folderADir).previewDomain, undefined);
    assert.equal(settingsState.workspace.previewDomain, undefined);
    assert.equal(settingsState.global.previewDomain, '');
    assert.equal(unhandled.length, 0);

    // 4. 在 Folder A 执行 selectDomain 改写文件夹级配置
    settingsState.workspace.previewDomain = 'previewship.net';
    settingsState.folders.get(folderADir).previewDomain = 'pvsh.net';
    nextQuickPickValue = 'previewship.net';
    await commands.get('previewship.selectDomain')(folderA.uri);
    assert.equal(settingsState.folders.get(folderADir).previewDomain, 'previewship.net', 'selectDomain 应精准更新 Folder A 文件夹级配置');

    // 5a. 首步即拒写（folder=pvsh.net，target 3 拒写）-> Failed to reset / No settings were changed / remains "pvsh.net"
    settingsState.folders.get(folderADir).previewDomain = 'pvsh.net';
    settingsState.workspace.previewDomain = 'previewship.net';
    settingsState.global.previewDomain = undefined;
    rejectTargets = new Set([3]);
    let infosBefore = shownInfos.length;
    let errorsBefore = shownErrors.length;
    await commands.get('previewship.deploy')(folderA.uri);
    await new Promise((r) => setImmediate(r));
    assert.equal(unhandled.length, 0, '首步拒写严禁产生 unhandledRejection');
    assert.equal(shownInfos.length, infosBefore, '首步拒写严禁冒报重置成功');
    const firstStepErr = shownErrors.slice(errorsBefore).find((e) => /Failed to reset PreviewShip preview domain/i.test(e.msg));
    assert.ok(firstStepErr, '首步拒写应弹出 Failed to reset 提示');
    assert.match(firstStepErr.msg, /at folder settings/i);
    assert.match(firstStepErr.msg, /No settings were changed/i);
    assert.match(firstStepErr.msg, /remains "pvsh\.net"/);
    assert.match(firstStepErr.msg, /folder \("pvsh\.net"\)/);
    assert.doesNotMatch(firstStepErr.msg, /previous previewDomain setting is still active/i);
    assert.equal(settingsState.folders.get(folderADir).previewDomain, 'pvsh.net');

    // 5b. 末步拒写（QA 二轮精确复现：folder=pvsh.net, workspace=previewship.net, global=pvsh.net；target 3 成功，target 1 拒写）
    //     必须重取最新快照并准确报告：Partially reset、已清 folder、失败 global、当前生效已变为 "previewship.net"、残留 global ("pvsh.net")
    settingsState.folders.get(folderADir).previewDomain = 'pvsh.net';
    settingsState.workspace.previewDomain = 'previewship.net';
    settingsState.global.previewDomain = 'pvsh.net';
    rejectTargets = new Set([1]);
    infosBefore = shownInfos.length;
    errorsBefore = shownErrors.length;
    await commands.get('previewship.deploy')(folderA.uri);
    await new Promise((r) => setImmediate(r));
    assert.equal(unhandled.length, 0);
    assert.equal(shownInfos.length, infosBefore, '部分失败严禁冒报重置成功');
    assert.equal(settingsState.folders.get(folderADir).previewDomain, undefined, 'Folder A 覆盖已被清除');
    assert.equal(settingsState.workspace.previewDomain, 'previewship.net', 'Workspace 合法值保持不变');
    assert.equal(settingsState.global.previewDomain, 'pvsh.net', 'Global 因拒写保留原值');
    const partialGlobalErr = shownErrors.slice(errorsBefore).find((e) => /Partially reset PreviewShip preview domain/i.test(e.msg));
    assert.ok(partialGlobalErr, '部分重置失败必须弹出 Partially reset 提示');
    assert.match(partialGlobalErr.msg, /cleared folder settings/i);
    assert.match(partialGlobalErr.msg, /failed to update global settings/i);
    assert.match(partialGlobalErr.msg, /Effective previewDomain for this target is now "previewship\.net"/);
    assert.match(partialGlobalErr.msg, /Residual setting remains in global \("pvsh\.net"\)/);
    assert.doesNotMatch(partialGlobalErr.msg, /previous previewDomain setting is still active/i);

    // 5c. 中步拒写（folder=pvsh.net, workspace="invalid.example", global=previewship.net；target 3 成功，target 2 拒写）
    settingsState.folders.get(folderADir).previewDomain = 'pvsh.net';
    settingsState.workspace.previewDomain = 'invalid.example';
    settingsState.global.previewDomain = 'previewship.net';
    rejectTargets = new Set([2]);
    infosBefore = shownInfos.length;
    errorsBefore = shownErrors.length;
    await commands.get('previewship.deploy')(folderA.uri);
    await new Promise((r) => setImmediate(r));
    assert.equal(unhandled.length, 0);
    assert.equal(shownInfos.length, infosBefore);
    const partialWsErr = shownErrors.slice(errorsBefore).find((e) => /Partially reset PreviewShip preview domain/i.test(e.msg));
    assert.ok(partialWsErr);
    assert.match(partialWsErr.msg, /cleared folder settings/i);
    assert.match(partialWsErr.msg, /failed to update workspace settings/i);
    assert.match(partialWsErr.msg, /Effective previewDomain for this target is now "invalid\.example" \(invalid\)/);
    assert.match(partialWsErr.msg, /Residual setting remains in workspace \("invalid\.example"\)/);
    assert.doesNotMatch(partialWsErr.msg, /previous previewDomain setting is still active/i);

    // 5d. 双清后末步拒写（folder=pvsh.net, workspace=pvsh.net, global="invalid.example"；target 3/2 成功，target 1 拒写）
    settingsState.folders.get(folderADir).previewDomain = 'pvsh.net';
    settingsState.workspace.previewDomain = 'pvsh.net';
    settingsState.global.previewDomain = 'invalid.example';
    rejectTargets = new Set([1]);
    infosBefore = shownInfos.length;
    errorsBefore = shownErrors.length;
    await commands.get('previewship.deploy')(folderA.uri);
    await new Promise((r) => setImmediate(r));
    assert.equal(unhandled.length, 0);
    assert.equal(shownInfos.length, infosBefore);
    const partialTwoErr = shownErrors.slice(errorsBefore).find((e) => /Partially reset PreviewShip preview domain/i.test(e.msg));
    assert.ok(partialTwoErr);
    assert.match(partialTwoErr.msg, /cleared folder, workspace settings/i);
    assert.match(partialTwoErr.msg, /failed to update global settings/i);
    assert.match(partialTwoErr.msg, /Effective previewDomain for this target is now "invalid\.example" \(invalid\)/);
    assert.match(partialTwoErr.msg, /Residual setting remains in global \("invalid\.example"\)/);
    assert.doesNotMatch(partialTwoErr.msg, /previous previewDomain setting is still active/i);

    // 5e. 打包前非法配置预检点击 Reset to Default Domain 遇部分拒写（folder="bad.example", workspace="previewship.net", global="pvsh.net"；target 1 拒写）
    settingsState.folders.get(folderADir).previewDomain = 'bad.example';
    settingsState.workspace.previewDomain = 'previewship.net';
    settingsState.global.previewDomain = 'pvsh.net';
    rejectTargets = new Set([1]);
    const reqsBeforePreflight = deployRequests.length;
    infosBefore = shownInfos.length;
    errorsBefore = shownErrors.length;
    await commands.get('previewship.deploy')(folderA.uri);
    await new Promise((r) => setImmediate(r));
    assert.equal(deployRequests.length, reqsBeforePreflight, '非法配置预检不得发起上传请求');
    assert.equal(unhandled.length, 0);
    assert.equal(shownInfos.length, infosBefore);
    const preflightPartialErr = shownErrors.slice(errorsBefore).find((e) => /Partially reset PreviewShip preview domain/i.test(e.msg));
    assert.ok(preflightPartialErr, '预检重置部分失败同样必须复用重取快照的精确提示');
    assert.match(preflightPartialErr.msg, /Effective previewDomain for this target is now "previewship\.net"/);
    assert.match(preflightPartialErr.msg, /Residual setting remains in global \("pvsh\.net"\)/);
    assert.doesNotMatch(preflightPartialErr.msg, /previous previewDomain setting is still active/i);

    // 5f. selectDomain 写入被宿主拒绝 -> 重取最新快照呈现真实生效值，0 unhandledRejection、0 假成功
    settingsState.folders.get(folderADir).previewDomain = 'pvsh.net';
    rejectTargets = new Set([1, 2, 3]);
    infosBefore = shownInfos.length;
    errorsBefore = shownErrors.length;
    nextQuickPickValue = '';
    await commands.get('previewship.selectDomain')(folderA.uri);
    await new Promise((r) => setImmediate(r));
    assert.equal(unhandled.length, 0, 'selectDomain 拒写时严禁产生 unhandledRejection');
    assert.equal(shownInfos.length, infosBefore, 'selectDomain 拒写时严禁冒报切换成功');
    const selectErr = shownErrors.slice(errorsBefore).find((e) => /Failed to update PreviewShip preview domain/i.test(e.msg));
    assert.ok(selectErr);
    assert.match(selectErr.msg, /Effective previewDomain for this target is "pvsh\.net"/);
    assert.doesNotMatch(selectErr.msg, /previous previewDomain setting is still active/i);
  } finally {
    Module._load = originalLoad;
    process.off('unhandledRejection', onUnhandled);
    apiServer.closeAllConnections();
    await new Promise((resolve) => apiServer.close(resolve));
    await rm(rootDir, { recursive: true, force: true });
  }
});
