import assert from 'node:assert/strict';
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

test('MCP 1.2.0: ui://previewship/deploy-card 资源契约、OAuth Bearer 互斥鉴权与游客防吞强指令', { timeout: 20000 }, async () => {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'previewship-mcp-230-'));
  const fakeHome = path.join(rootDir, 'home');
  const siteDir = path.join(rootDir, 'site');
  const originalHome = process.env.HOME;
  const originalKey = process.env.PREVIEWSHIP_API_KEY;
  const originalServer = process.env.PREVIEWSHIP_SERVER_URL;

  const seenHeaders = [];
  const server = createServer(async (req, res) => {
    await readBody(req);
    const url = new URL(req.url, 'http://127.0.0.1');
    seenHeaders.push({
      method: req.method,
      path: url.pathname,
      auth: req.headers['authorization'],
      apiKey: req.headers['x-api-key'],
    });
    res.setHeader('Content-Type', 'application/json');

    if (req.headers['authorization'] && req.headers['x-api-key']) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: { code: 'DUAL_AUTH_HEADERS', message: 'Forbidden dual auth headers' } }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/public/guest/deployments') {
      res.statusCode = 201;
      res.end(JSON.stringify({
        projectId: 11,
        projectName: 'site',
        slug: 'site-guest-1',
        deploymentId: 111,
        status: 'QUEUED',
        claimToken: 'tok_mcp_card_secret_12345',
        claimUrl: 'https://previewship.com/try#claim=tok_mcp_card_secret_12345',
        previewUrl: 'https://site-guest-1.previewship.net',
        expiresAt: '2099-01-01T00:00:00Z',
        isGuest: true,
      }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/public/guest/deployments/lookup') {
      res.statusCode = 200;
      res.end(JSON.stringify({
        deploymentId: 111,
        projectId: 11,
        projectName: 'site',
        slug: 'site-guest-1',
        status: 'READY',
        urlStatus: 'READY',
        previewUrl: 'https://site-guest-1.previewship.net',
        previewExpiresAt: '2099-01-01T00:00:00Z',
        visibility: 'PUBLIC',
        createdAt: '2026-12-16T00:00:00Z',
        updatedAt: '2026-12-16T00:00:00Z',
      }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/projects') {
      res.statusCode = 200;
      res.end(JSON.stringify({ projects: [] }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/v1/deployments') {
      res.statusCode = 201;
      res.end(JSON.stringify({ deploymentId: 222, status: 'QUEUED', visibility: 'PUBLIC', createdAt: '2026-12-16T00:00:00Z' }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/v1/deployments/222') {
      res.statusCode = 200;
      res.end(JSON.stringify({
        deploymentId: 222,
        projectName: 'site',
        status: 'READY',
        urlStatus: 'READY',
        previewUrl: 'https://site-oauth.previewship.net',
        visibility: 'PUBLIC',
        createdAt: '2026-12-16T00:00:00Z',
        updatedAt: '2026-12-16T00:00:00Z',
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
    await writeFile(path.join(siteDir, 'index.html'), '<h1>MCP 2.3.0</h1>');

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
      alias: { previewship: path.resolve('../cli/src/index.ts') },
      logLevel: 'silent',
    });

    const { registerTools } = await import(pathToFileURL(outfile).href);
    const toolDefs = new Map();
    const toolHandlers = new Map();
    const resourceDefs = new Map();

    registerTools({
      registerTool: (name, config, handler) => {
        toolDefs.set(name, config);
        toolHandlers.set(name, handler);
      },
      registerResource: (name, uri, config, handler) => {
        resourceDefs.set(uri, { name, config, handler });
      },
    });

    // 1. 校验 deploy_preview _meta.ui.resourceUri 与 ui://previewship/deploy-card 资源契约
    assert.deepEqual(toolDefs.get('deploy_preview')._meta, {
      ui: { resourceUri: 'ui://previewship/deploy-card' },
    });
    const cardRes = resourceDefs.get('ui://previewship/deploy-card');
    assert.ok(cardRes, '必须注册 ui://previewship/deploy-card 资源');
    assert.equal(cardRes.config.mimeType, 'text/html;profile=mcp-app');

    const readOut = await cardRes.handler(new URL('ui://previewship/deploy-card'));
    const cardHtml = readOut.contents[0].text;
    assert.equal(readOut.contents[0].mimeType, 'text/html;profile=mcp-app');
    const cardByteLen = Buffer.byteLength(cardHtml, 'utf8');
    assert.ok(cardByteLen < 32768, `deploy-card 超出 32 KiB 限制: ${cardByteLen}`);
    assert.doesNotMatch(cardHtml, /<script[^>]+src=|<link[^>]+href=|api\.qrserver\.com|chart\.googleapis\.com/i);
    assert.match(cardHtml, /ui\/initialize/);
    assert.match(cardHtml, /protocolVersion/);
    assert.match(cardHtml, /appInfo/);
    assert.match(cardHtml, /appCapabilities/);
    assert.match(cardHtml, /hostCapabilities/);
    assert.match(cardHtml, /openLinks/);
    assert.match(cardHtml, /ui\/open-link/);
    assert.match(cardHtml, /Copy failed/);
    assert.match(cardHtml, /ui\/notifications\/initialized/);
    assert.match(cardHtml, /ui\/notifications\/host-context-changed/);
    assert.match(cardHtml, /ui\/notifications\/tool-result/);

    // 1b. 在隔离 VM 中直接执行 deploy-card 内联脚本，验证官方握手状态机、ui/open-link 双分支与复制真实反馈
    const scriptMatch = /<script>([\s\S]*?)<\/script>/.exec(cardHtml);
    assert.ok(scriptMatch, 'deploy-card 必须包含内联脚本');

    /** 构建用于 VM 沙箱验证卡片脚本的轻量 DOM / 宿主桩环境 */
    function mountCardInVm({ clipboard = undefined, execCommand = undefined } = {}) {
      const postedToHost = [];
      const messageListeners = [];
      const docAttrs = new Map();
      const bodyChildren = [];
      const timers = [];
      let timerIdSeq = 0;

      const makeElement = (tag, attrs = {}) => {
        const attrMap = new Map(Object.entries(attrs));
        const listeners = new Map();
        return {
          tagName: tag.toUpperCase(),
          value: '',
          textContent: '',
          className: attrs.class || '',
          style: {},
          parentNode: null,
          attrs: attrMap,
          getAttribute(k) {
            return attrMap.has(k) ? attrMap.get(k) : null;
          },
          setAttribute(k, v) {
            attrMap.set(k, String(v));
          },
          removeAttribute(k) {
            attrMap.delete(k);
          },
          addEventListener(type, fn) {
            const arr = listeners.get(type) || [];
            arr.push(fn);
            listeners.set(type, arr);
          },
          focus() {},
          select() {},
          setSelectionRange() {},
          click() {
            let defaultPrevented = false;
            const ev = {
              preventDefault() {
                defaultPrevented = true;
              },
            };
            for (const fn of listeners.get('click') || []) {
              fn(ev);
            }
            return { defaultPrevented };
          },
        };
      };

      let copyBtn = null;
      let noticeEl = null;
      let externalLinks = [];
      let rawInnerHtml = '';
      const rootNode = {
        attrs: new Map([['data-card-state', 'skeleton']]),
        get innerHTML() {
          return rawInnerHtml;
        },
        set innerHTML(html) {
          rawInnerHtml = String(html);
          externalLinks = [];
          const anchorRe = /<a\s+([^>]*data-external-link="1"[^>]*)>([\s\S]*?)<\/a>/g;
          let m;
          while ((m = anchorRe.exec(rawInnerHtml)) !== null) {
            const attrStr = m[1];
            const attrs = {};
            const attrRe = /([a-zA-Z0-9_-]+)="([^"]*)"/g;
            let am;
            while ((am = attrRe.exec(attrStr)) !== null) {
              attrs[am[1]] = am[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
            }
            const aEl = makeElement('a', attrs);
            aEl.textContent = m[2].replace(/<[^>]+>/g, '');
            externalLinks.push(aEl);
          }
          copyBtn = rawInnerHtml.includes('id="copy-url-btn"')
            ? Object.assign(makeElement('button', { id: 'copy-url-btn', class: 'copy-btn' }), { textContent: 'Copy' })
            : null;
          noticeEl = rawInnerHtml.includes('id="card-notice"')
            ? makeElement('div', { id: 'card-notice', class: 'notice' })
            : null;
        },
        setAttribute(k, v) {
          this.attrs.set(k, v);
        },
        querySelectorAll(selector) {
          return selector === 'a[data-external-link]' ? externalLinks : [];
        },
      };

      const fakeParent = {
        postMessage(payload) {
          // 经 JSON 往返验证载荷可序列化并消除 VM realm 原型差异
          postedToHost.push(JSON.parse(JSON.stringify(payload)));
        },
      };
      const fakeWindow = {
        parent: fakeParent,
        addEventListener(type, fn) {
          if (type === 'message') messageListeners.push(fn);
        },
      };
      const fakeBody = {
        children: bodyChildren,
        appendChild(node) {
          node.parentNode = fakeBody;
          bodyChildren.push(node);
          return node;
        },
        removeChild(node) {
          const idx = bodyChildren.indexOf(node);
          if (idx >= 0) bodyChildren.splice(idx, 1);
          node.parentNode = null;
          return node;
        },
      };
      const fakeDocument = {
        documentElement: {
          setAttribute(k, v) {
            docAttrs.set(k, v);
          },
        },
        body: fakeBody,
        createElement(tag) {
          return makeElement(tag);
        },
        execCommand,
        getElementById(id) {
          if (id === 'root') return rootNode;
          if (id === 'copy-url-btn') return copyBtn;
          if (id === 'card-notice') return noticeEl;
          return null;
        },
      };

      const fakeSetTimeout = (fn, delay) => {
        const id = ++timerIdSeq;
        timers.push({ id, fn, delay, cleared: false });
        return id;
      };
      const fakeClearTimeout = (id) => {
        const t = timers.find((item) => item.id === id);
        if (t) t.cleared = true;
      };

      vm.runInNewContext(scriptMatch[1], {
        window: fakeWindow,
        document: fakeDocument,
        navigator: clipboard ? { clipboard } : {},
        URL,
        TextEncoder,
        Uint8Array,
        Math,
        Promise,
        setTimeout: fakeSetTimeout,
        clearTimeout: fakeClearTimeout,
      });

      const sendFromHost = (data) => {
        for (const fn of messageListeners) {
          fn({ source: fakeParent, data });
        }
      };

      return {
        postedToHost,
        docAttrs,
        rootNode,
        bodyChildren,
        timers,
        sendFromHost,
        getCopyBtn: () => copyBtn,
        getNoticeEl: () => noticeEl,
        getExternalLinks: () => externalLinks,
      };
    }

    // 1b-1. 支持 openLinks 的现代宿主：握手记录 hostCapabilities，外链走 ui/open-link 并处理宿主拒绝/isError 反馈
    {
      const vmCard = mountCardInVm({
        clipboard: { writeText: async () => undefined },
      });
      assert.equal(vmCard.postedToHost.length, 1, 'iframe 加载后必须立即主动发送 ui/initialize');
      const initMsg = vmCard.postedToHost[0];
      assert.equal(initMsg.jsonrpc, '2.0');
      assert.equal(initMsg.method, 'ui/initialize');
      assert.equal(initMsg.params.protocolVersion, '2026-01-26');
      assert.equal(initMsg.params.appInfo.name, 'previewship-deploy-card');
      assert.deepEqual(initMsg.params.appCapabilities.availableDisplayModes, ['inline']);

      vmCard.sendFromHost({
        jsonrpc: '2.0',
        id: initMsg.id,
        result: {
          protocolVersion: '2026-01-26',
          hostInfo: { name: 'strict-test-host', version: '1.0.0' },
          hostCapabilities: { openLinks: {} },
          hostContext: { theme: 'dark', displayMode: 'inline' },
        },
      });
      assert.equal(vmCard.docAttrs.get('data-theme'), 'dark', '收到 ui/initialize result 后必须消费 hostContext.theme');
      assert.equal(vmCard.postedToHost.length, 2, '收到 ui/initialize result 后必须立即发送 ui/notifications/initialized');
      assert.deepEqual(vmCard.postedToHost[1], {
        jsonrpc: '2.0',
        method: 'ui/notifications/initialized',
        params: {},
      });

      vmCard.sendFromHost({
        jsonrpc: '2.0',
        method: 'ui/notifications/host-context-changed',
        params: { theme: 'light' },
      });
      vmCard.sendFromHost({
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-result',
        params: {
          structuredContent: {
            success: true,
            isGuest: true,
            previewUrl: 'https://vm-check.previewship.net',
            claimUrl: 'https://previewship.com/try#claim=tok_vm_1',
            visibility: 'PUBLIC',
            fileCount: 2,
            zipSizeBytes: 8192,
          },
        },
      });
      assert.equal(vmCard.docAttrs.get('data-theme'), 'light');
      assert.equal(vmCard.rootNode.attrs.get('data-card-state'), 'guest-ready');
      assert.match(vmCard.rootNode.innerHTML, /<svg[^>]+viewBox=/);

      const links = vmCard.getExternalLinks();
      assert.equal(links.length, 2, '游客 READY 卡片应包含 Open Preview 与 Claim Project 两个外链 CTA');
      const openPreviewClick = links[0].click();
      const claimClick = links[1].click();
      assert.equal(openPreviewClick.defaultPrevented, true, '支持 openLinks 的宿主必须 preventDefault');
      assert.equal(claimClick.defaultPrevented, true, '支持 openLinks 的宿主必须 preventDefault');

      const openLinkReqs = vmCard.postedToHost.filter((m) => m.method === 'ui/open-link');
      assert.equal(openLinkReqs.length, 2);
      assert.deepEqual(openLinkReqs[0], {
        jsonrpc: '2.0',
        id: 2,
        method: 'ui/open-link',
        params: { url: 'https://vm-check.previewship.net' },
      });
      assert.deepEqual(openLinkReqs[1], {
        jsonrpc: '2.0',
        id: 3,
        method: 'ui/open-link',
        params: { url: 'https://previewship.com/try#claim=tok_vm_1' },
      });

      // 宿主返回成功空 result 不显示错误提示
      vmCard.sendFromHost({ jsonrpc: '2.0', id: 2, result: {} });
      assert.equal(vmCard.getNoticeEl().className, 'notice');

      // 宿主返回 JSON-RPC error 时展示非阻塞提示，不静默假装成功
      vmCard.sendFromHost({
        jsonrpc: '2.0',
        id: 3,
        error: { code: -32000, message: 'Link opening denied by user' },
      });
      assert.equal(vmCard.getNoticeEl().className, 'notice show');
      assert.match(vmCard.getNoticeEl().textContent, /Link opening denied by user/);

      // 宿主返回 result.isError: true 时同样展示非阻塞提示（并覆盖登录态 Review Feedback 外链）
      vmCard.sendFromHost({
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-result',
        params: {
          structuredContent: {
            success: true,
            isGuest: false,
            deploymentId: 42,
            previewUrl: 'https://auth-check.previewship.net',
            visibility: 'PUBLIC',
          },
        },
      });
      const authLinks = vmCard.getExternalLinks();
      assert.equal(authLinks.length, 2, '登录态 READY 卡片应包含 Open Preview 与 Review Feedback 两个外链 CTA');
      assert.equal(authLinks[1].click().defaultPrevented, true);
      const reviewReq = vmCard.postedToHost.at(-1);
      assert.equal(reviewReq.method, 'ui/open-link');
      assert.equal(reviewReq.params.url, 'https://previewship.com/deploy?deploymentId=42');
      vmCard.sendFromHost({ jsonrpc: '2.0', id: reviewReq.id, result: { isError: true } });
      assert.equal(vmCard.getNoticeEl().className, 'notice show');
      assert.match(vmCard.getNoticeEl().textContent, /Unable to open link/i);

      // 复制成功路径（Clipboard API resolve）：显示 Copied ✓，并在 ~1.5s 后恢复 Copy
      const copyBtn = vmCard.getCopyBtn();
      copyBtn.click();
      await new Promise((r) => setImmediate(r));
      assert.equal(copyBtn.textContent, 'Copied ✓');
      assert.equal(copyBtn.getAttribute('data-copy-state'), 'copied');
      const resetTimer = vmCard.timers.find((t) => !t.cleared && t.delay === 1500);
      assert.ok(resetTimer, '复制成功后应调度 1500ms 恢复定时器');
      resetTimer.fn();
      assert.equal(copyBtn.textContent, 'Copy');
    }

    // 1b-2. 旧宿主（hostCapabilities: {} 不含 openLinks）：保留原生 target="_blank" 降级，绝不拦截或发 ui/open-link
    {
      const legacyCard = mountCardInVm({
        clipboard: { writeText: async () => { throw new Error('NotAllowedError'); } },
        execCommand: () => true,
      });
      const initMsg = legacyCard.postedToHost[0];
      legacyCard.sendFromHost({
        jsonrpc: '2.0',
        id: initMsg.id,
        result: {
          protocolVersion: '2026-01-26',
          hostInfo: { name: 'legacy-host', version: '0.9.0' },
          hostCapabilities: {},
          hostContext: { theme: 'light' },
        },
      });
      legacyCard.sendFromHost({
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-result',
        params: {
          structuredContent: {
            success: true,
            isGuest: true,
            previewUrl: 'https://legacy-check.previewship.net',
            claimUrl: 'https://previewship.com/try#claim=tok_legacy_1',
          },
        },
      });
      const links = legacyCard.getExternalLinks();
      assert.equal(links.length, 2);
      assert.equal(links[0].getAttribute('target'), '_blank');
      assert.equal(links[1].getAttribute('target'), '_blank');
      assert.equal(links[0].click().defaultPrevented, false, '旧宿主不应强拦截 Open Preview 原生跳转');
      assert.equal(links[1].click().defaultPrevented, false, '旧宿主不应强拦截 Claim Project 原生跳转');
      assert.equal(legacyCard.postedToHost.filter((m) => m.method === 'ui/open-link').length, 0);

      // Clipboard API reject 时回退 textarea + execCommand('copy') 返回 true：显示 Copied ✓ 且清理临时节点
      const copyBtn = legacyCard.getCopyBtn();
      copyBtn.click();
      await new Promise((r) => setImmediate(r));
      assert.equal(copyBtn.textContent, 'Copied ✓');
      assert.equal(legacyCard.bodyChildren.length, 0, '回退复制结束后必须清理临时 textarea');
    }

    // 1b-3. 双路复制失败路径：Clipboard API reject 且 execCommand 返回 false，绝不显示 Copied，显示 Copy failed 并在 ~2s 后恢复
    {
      const failedCopyCard = mountCardInVm({
        clipboard: { writeText: async () => { throw new Error('Clipboard blocked'); } },
        execCommand: () => false,
      });
      failedCopyCard.sendFromHost({
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-result',
        params: {
          structuredContent: {
            success: true,
            isGuest: true,
            previewUrl: 'https://copy-fail.previewship.net',
            claimUrl: 'https://previewship.com/try#claim=tok_copy_fail',
          },
        },
      });
      const copyBtn = failedCopyCard.getCopyBtn();
      copyBtn.click();
      await new Promise((r) => setImmediate(r));
      assert.equal(copyBtn.textContent, 'Copy failed');
      assert.doesNotMatch(copyBtn.textContent, /Copied/i);
      assert.equal(copyBtn.getAttribute('data-copy-state'), 'failed');
      assert.equal(failedCopyCard.bodyChildren.length, 0, '复制失败后同样必须清理临时 textarea');
      const resetTimer = failedCopyCard.timers.find((t) => !t.cleared && t.delay === 2000);
      assert.ok(resetTimer, '复制失败后应调度 2000ms 恢复定时器');
      resetTimer.fn();
      assert.equal(copyBtn.textContent, 'Copy');
    }

    // 2. 游客部署纯文本输出与 structuredContent 均包含防吞 Claim URL 强指令
    const guestOut = await toolHandlers.get('deploy_preview')({ path: siteDir });
    assert.equal(guestOut.isError, undefined);
    assert.match(guestOut.content[0].text, /IMPORTANT FOR AI AGENTS/i);
    assert.match(guestOut.content[0].text, /Claim URL: https:\/\/previewship\.com\/try#claim=tok_mcp_card_secret_12345/);
    assert.match(guestOut.structuredContent.agentHint, /Claim URL/i);

    // 3. 写入 config.json Browser OAuth 凭证后，MCP 工具与 deploy_preview 自动使用 Authorization: Bearer（零 X-API-Key）
    await mkdir(path.join(fakeHome, '.previewship'), { recursive: true });
    await writeFile(
      path.join(fakeHome, '.previewship', 'config.json'),
      JSON.stringify({
        authMode: 'oauth',
        apiKey: 'ps_live_old_key_should_not_be_sent',
        oauth: {
          accessToken: 'ps_oauth_mcp_bearer_xyz',
          tokenType: 'Bearer',
          scope: 'cli:full',
          expiresAt: '2099-01-01T00:00:00Z',
          serverUrl,
        },
      }),
      { mode: 0o600 },
    );

    const projectsOut = await toolHandlers.get('list_projects')({});
    assert.equal(projectsOut.isError, undefined);
    const listCall = seenHeaders.find((h) => h.path === '/v1/projects');
    assert.equal(listCall.auth, 'Bearer ps_oauth_mcp_bearer_xyz');
    assert.equal(listCall.apiKey, undefined);

    const oauthDeploy = await toolHandlers.get('deploy_preview')({ path: siteDir });
    assert.equal(oauthDeploy.isError, undefined);
    assert.equal(oauthDeploy.structuredContent.previewUrl, 'https://site-oauth.previewship.net');
    const deployCall = seenHeaders.find((h) => h.path === '/v1/deployments');
    assert.equal(deployCall.auth, 'Bearer ps_oauth_mcp_bearer_xyz');
    assert.equal(deployCall.apiKey, undefined);

    // 4. PREVIEWSHIP_API_KEY 显式覆盖 OAuth，仅发 X-API-Key
    process.env.PREVIEWSHIP_API_KEY = 'ps_live_env_wins_1234567890';
    await toolHandlers.get('list_projects')({});
    const envCall = seenHeaders.at(-1);
    assert.equal(envCall.apiKey, 'ps_live_env_wins_1234567890');
    assert.equal(envCall.auth, undefined);
  } finally {
    if (originalHome === undefined) delete process.env.HOME; else process.env.HOME = originalHome;
    if (originalKey === undefined) delete process.env.PREVIEWSHIP_API_KEY; else process.env.PREVIEWSHIP_API_KEY = originalKey;
    if (originalServer === undefined) delete process.env.PREVIEWSHIP_SERVER_URL; else process.env.PREVIEWSHIP_SERVER_URL = originalServer;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(rootDir, { recursive: true, force: true });
  }
});
