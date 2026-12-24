import * as fs from 'node:fs';
import * as path from 'node:path';
import { deploy, GUEST_AGENT_HINT } from './deployer.js';
import { getServerUrl, resolveAuthCredential } from './config.js';
import { resolvePreviewDomain, SHORT_PREVIEW_DOMAIN } from './preview-domain.js';
import { sanitizeSlugPart } from './worktree.js';
import { ApiError } from './types.js';
import type { DeployResult, PreviewDomain } from './types.js';

/** Arena 最小与最大对比分支数 */
export const MIN_ARENA_ENTRIES = 2;
export const MAX_ARENA_ENTRIES = 6;

/** 允许嵌套的 PreviewShip 自托管预览域名白名单（严禁嵌套任意外部第三方域名防钓鱼） */
const ALLOWED_PREVIEW_HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:previewship\.net|previewship\.cc|pvsh\.net)$/i;

/** 解析后的单条 Arena 输入参数 */
export interface ParsedArenaInput {
  label: string;
  target: string;
  isUrl: boolean;
}

/** 已解析并完成托管的 Arena 对比项 */
export interface ResolvedArenaEntry {
  label: string;
  previewUrl: string;
  sourceType: 'local' | 'url';
  deploymentId?: number;
}

/** Arena 执行结果 */
export interface ArenaResult {
  success: boolean;
  projectName?: string;
  deploymentId?: number;
  previewUrl?: string;
  previewDomain?: PreviewDomain;
  effectivePreviewDomain?: PreviewDomain;
  shortDomainUnlocked?: boolean;
  isGuest?: boolean;
  expiresAt?: string;
  claimUrl?: string;
  agentHint?: string;
  entries?: ResolvedArenaEntry[];
  html?: string;
  error?: {
    code: string;
    message: string;
  };
}

/** 判断目标字符串是否按 URL 语义解析（含 http/https/协议相对路径/任意 scheme） */
function looksLikeUrl(target: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(target) || target.startsWith('//');
}

/**
 * 严格校验 Arena 外部 URL 仅允许 https://*.previewship.net、https://*.previewship.cc 或 https://*.pvsh.net：
 * 拒绝 http://、裸域、任意第三方域名、IP 地址、userinfo 绕过（user@host）与非标准端口。
 */
export function validateArenaPreviewUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ApiError(
      400,
      'INVALID_ARENA_URL',
      `Invalid preview URL "${rawUrl}". Only https://*.previewship.net, https://*.previewship.cc, or https://*.pvsh.net URLs are allowed.`,
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new ApiError(
      400,
      'INVALID_ARENA_URL',
      `Rejected URL "${rawUrl}": protocol must be https:// and host must belong to *.previewship.net, *.previewship.cc, or *.pvsh.net.`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new ApiError(
      400,
      'INVALID_ARENA_URL',
      `Rejected URL "${rawUrl}": embedded credentials are not allowed in Arena preview URLs.`,
    );
  }

  if (parsed.port) {
    throw new ApiError(
      400,
      'INVALID_ARENA_URL',
      `Rejected URL "${rawUrl}": custom ports are not allowed in Arena preview URLs.`,
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_PREVIEW_HOST_RE.test(hostname)) {
    throw new ApiError(
      400,
      'INVALID_ARENA_URL',
      `Rejected URL "${rawUrl}": host "${hostname}" is not allowed. Worktree Arena only embeds https://*.previewship.net, https://*.previewship.cc, or https://*.pvsh.net URLs.`,
    );
  }

  return parsed.toString();
}

/** 解析并校验 --entry "<Label>=<localPathOrPreviewUrl>" 列表（要求 2～6 项） */
export function parseArenaEntries(rawEntries: string[]): ParsedArenaInput[] {
  if (rawEntries.length < MIN_ARENA_ENTRIES || rawEntries.length > MAX_ARENA_ENTRIES) {
    throw new ApiError(
      400,
      'INVALID_ARENA_ENTRIES',
      `Worktree Arena requires between ${MIN_ARENA_ENTRIES} and ${MAX_ARENA_ENTRIES} --entry items (received ${rawEntries.length}).`,
    );
  }

  const parsed: ParsedArenaInput[] = [];
  for (const raw of rawEntries) {
    const eqIndex = raw.indexOf('=');
    if (eqIndex <= 0 || eqIndex === raw.length - 1) {
      throw new ApiError(
        400,
        'INVALID_ARENA_ENTRY',
        `Invalid --entry "${raw}". Expected format: --entry "<Label>=<localPathOrPreviewUrl>".`,
      );
    }
    const label = raw.slice(0, eqIndex).trim();
    const target = raw.slice(eqIndex + 1).trim();
    if (!label || !target) {
      throw new ApiError(
        400,
        'INVALID_ARENA_ENTRY',
        `Invalid --entry "${raw}". Both label and path/URL must be non-empty.`,
      );
    }

    if (looksLikeUrl(target)) {
      const safeUrl = validateArenaPreviewUrl(target);
      parsed.push({ label, target: safeUrl, isUrl: true });
    } else {
      const resolvedPath = path.resolve(target);
      if (!fs.existsSync(resolvedPath)) {
        throw new ApiError(
          400,
          'INVALID_ARENA_PATH',
          `Entry "${label}" points to a missing local path: ${target}`,
        );
      }
      parsed.push({ label, target: resolvedPath, isUrl: false });
    }
  }
  return parsed;
}

/** HTML 实体转义 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 提取预览链接短主机名展示（严禁输出本机路径） */
function displayHost(previewUrl: string): string {
  try {
    return new URL(previewUrl).host;
  } catch {
    return previewUrl;
  }
}

/**
 * 生成 100% 自包含、零外链 CDN、零本机绝对路径泄露的 Worktree Arena 对比页 HTML：
 * - Split View（2～6 栏并排）/ Focus Tab（单栏切换）
 * - Desktop (100%) / Tablet (768px) / Mobile (390px) 视口切换
 * - 独立新窗口打开按钮与底部 https://previewship.com?ref=badge_agent 署名
 */
export function buildArenaHtml(title: string, entries: ResolvedArenaEntry[]): string {
  const safeTitle = escapeHtml(title);
  const count = entries.length;
  const colsDesktop = Math.min(count, 3);

  const tabsHtml = entries
    .map(
      (entry, index) =>
        `<button type="button" class="pill${index === 0 ? ' active' : ''}" data-focus-tab="${index}">${index + 1}. ${escapeHtml(entry.label)}</button>`,
    )
    .join('');

  const panesHtml = entries
    .map((entry, index) => {
      const safeLabel = escapeHtml(entry.label);
      const safeUrl = escapeHtml(entry.previewUrl);
      const host = escapeHtml(displayHost(entry.previewUrl));
      return `
      <section class="arena-pane" data-pane-index="${index}">
        <div class="pane-head">
          <div class="pane-title-wrap">
            <span class="pane-index">${index + 1}</span>
            <strong class="pane-title">${safeLabel}</strong>
          </div>
          <a class="pane-link" href="${safeUrl}" target="_blank" rel="noopener noreferrer" title="Open ${safeLabel} in new tab">${host} ↗</a>
        </div>
        <div class="pane-stage">
          <div class="frame-shell vp-desktop">
            <iframe
              class="preview-frame"
              src="${safeUrl}"
              title="${safeLabel}"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-downloads"
              referrerpolicy="no-referrer"
            ></iframe>
          </div>
        </div>
      </section>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} — Worktree Arena · PreviewShip</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --bar: #09090b;
      --bar-fg: #f4f4f5;
      --border: rgba(15, 23, 42, 0.12);
      --text: #09090b;
      --muted: #52525b;
      --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "Inter", "PingFang SC", sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; font-family: var(--font-sans); background: var(--bg); color: var(--text); }
    body { display: flex; flex-direction: column; min-height: 100vh; }
    .arena-header {
      background: var(--bar);
      color: var(--bar-fg);
      padding: 10px 16px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px 16px;
      border-bottom: 1px solid rgba(255,255,255,0.12);
    }
    .brand-group { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .brand-dot { width: 9px; height: 9px; border-radius: 999px; background: #10b981; flex-shrink: 0; }
    .arena-name { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .arena-meta { font-family: var(--font-mono); font-size: 11px; color: #a1a1aa; }
    .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .control-group { display: inline-flex; align-items: center; gap: 4px; background: rgba(255,255,255,0.08); padding: 3px; border-radius: 8px; }
    .pill {
      border: 0;
      background: transparent;
      color: #d4d4d8;
      font-size: 12px;
      font-weight: 500;
      padding: 5px 10px;
      border-radius: 6px;
      cursor: pointer;
      white-space: nowrap;
    }
    .pill:hover { color: #ffffff; background: rgba(255,255,255,0.08); }
    .pill.active { background: #ffffff; color: #09090b; }
    .focus-bar {
      display: none;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      padding: 8px 16px;
      background: #18181b;
      border-bottom: 1px solid rgba(255,255,255,0.1);
    }
    .focus-bar.visible { display: flex; }
    .arena-main {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: repeat(${colsDesktop}, minmax(0, 1fr));
      gap: 1px;
      background: var(--border);
    }
    .arena-main.mode-focus { grid-template-columns: 1fr; }
    .arena-pane {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      background: var(--bg);
    }
    .arena-pane.hidden { display: none; }
    .pane-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      font-size: 12.5px;
    }
    .pane-title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .pane-index {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      border-radius: 999px;
      background: #09090b;
      color: #ffffff;
      font-family: var(--font-mono);
      font-size: 11px;
      flex-shrink: 0;
    }
    .pane-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pane-link {
      color: var(--muted);
      font-family: var(--font-mono);
      font-size: 11px;
      text-decoration: none;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .pane-link:hover { color: var(--text); text-decoration: underline; }
    .pane-stage {
      flex: 1;
      min-height: 520px;
      padding: 12px;
      overflow: auto;
      display: flex;
      justify-content: center;
      align-items: stretch;
    }
    .frame-shell {
      width: 100%;
      min-height: 100%;
      background: #ffffff;
      border: 1px solid var(--border);
      border-radius: 8px;
      overflow: hidden;
      box-shadow: 0 4px 16px rgba(15,23,42,0.06);
      transition: width 0.18s ease, max-width 0.18s ease;
      display: flex;
    }
    .frame-shell.vp-desktop { width: 100%; max-width: 100%; }
    .frame-shell.vp-tablet { width: 768px; max-width: 100%; }
    .frame-shell.vp-mobile { width: 390px; max-width: 100%; }
    .preview-frame { width: 100%; height: 100%; min-height: 500px; border: 0; background: #ffffff; }
    .arena-footer {
      padding: 8px 16px;
      background: var(--surface);
      border-top: 1px solid var(--border);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      color: var(--muted);
    }
    .arena-footer a { color: var(--text); font-weight: 500; text-decoration: none; }
    .arena-footer a:hover { text-decoration: underline; }
    @media (max-width: 900px) {
      .arena-main { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header class="arena-header">
    <div class="brand-group">
      <span class="brand-dot" aria-hidden="true"></span>
      <span class="arena-name">${safeTitle} — Worktree Arena</span>
      <span class="arena-meta">${count} parallel builds</span>
    </div>
    <div class="controls">
      <div class="control-group" role="group" aria-label="Layout Mode">
        <button type="button" class="pill active" data-layout="split">Split View</button>
        <button type="button" class="pill" data-layout="focus">Focus Tab</button>
      </div>
      <div class="control-group" role="group" aria-label="Viewport Simulation">
        <button type="button" class="pill active" data-viewport="desktop">Desktop (100%)</button>
        <button type="button" class="pill" data-viewport="tablet">Tablet (768px)</button>
        <button type="button" class="pill" data-viewport="mobile">Mobile (390px)</button>
      </div>
    </div>
  </header>

  <nav id="focus-bar" class="focus-bar" aria-label="Build Tabs">
    ${tabsHtml}
  </nav>

  <main id="arena-main" class="arena-main" data-mode="split" data-viewport="desktop">
    ${panesHtml}
  </main>

  <footer class="arena-footer">
    <span>Compare parallel AI agent builds side-by-side in one link.</span>
    <a href="https://previewship.com?ref=badge_agent" target="_blank" rel="noopener noreferrer">Hosted on PreviewShip ↗</a>
  </footer>

  <script>
    (function () {
      var main = document.getElementById('arena-main');
      var focusBar = document.getElementById('focus-bar');
      var panes = Array.prototype.slice.call(document.querySelectorAll('.arena-pane'));
      var shells = Array.prototype.slice.call(document.querySelectorAll('.frame-shell'));
      var layoutBtns = Array.prototype.slice.call(document.querySelectorAll('[data-layout]'));
      var vpBtns = Array.prototype.slice.call(document.querySelectorAll('[data-viewport]'));
      var tabBtns = Array.prototype.slice.call(document.querySelectorAll('[data-focus-tab]'));
      var state = { mode: 'split', focusIndex: 0, viewport: 'desktop' };

      function apply() {
        main.setAttribute('data-mode', state.mode);
        main.setAttribute('data-viewport', state.viewport);
        main.classList.toggle('mode-focus', state.mode === 'focus');
        focusBar.classList.toggle('visible', state.mode === 'focus');

        panes.forEach(function (pane, idx) {
          var hide = state.mode === 'focus' && idx !== state.focusIndex;
          pane.classList.toggle('hidden', hide);
        });

        shells.forEach(function (shell) {
          shell.classList.remove('vp-desktop', 'vp-tablet', 'vp-mobile');
          shell.classList.add('vp-' + state.viewport);
        });

        layoutBtns.forEach(function (btn) {
          btn.classList.toggle('active', btn.getAttribute('data-layout') === state.mode);
        });
        vpBtns.forEach(function (btn) {
          btn.classList.toggle('active', btn.getAttribute('data-viewport') === state.viewport);
        });
        tabBtns.forEach(function (btn) {
          btn.classList.toggle('active', Number(btn.getAttribute('data-focus-tab')) === state.focusIndex);
        });
      }

      layoutBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.mode = btn.getAttribute('data-layout') || 'split';
          apply();
        });
      });

      vpBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.viewport = btn.getAttribute('data-viewport') || 'desktop';
          apply();
        });
      });

      tabBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.focusIndex = Number(btn.getAttribute('data-focus-tab')) || 0;
          apply();
        });
      });

      apply();
    })();
  </script>
</body>
</html>
`;
}

/**
 * 执行 previewship arena 端到端编排：
 * 1. 先全量校验 2～6 个 --entry 参数与域名白名单/本地路径存在性；
 * 2. 对本地目录/文件项逐一调用既有 deploy 上传拿到真实预览 URL；若任一项失败立即报错中止，绝不发布残缺 Arena 页；
 * 3. 生成零外链、零本机路径泄露的自包含对比 HTML 并通过 deploy 发布返回最终 Arena URL。
 */
export async function deployArena(options: {
  entries: string[];
  projectName?: string;
  previewDomain?: string;
  requireAuth?: boolean;
  onProgress?: (message: string) => void;
}): Promise<ArenaResult> {
  // 前置校验域名与游客短域限制，避免在部分本地条目上传后才失败
  const previewDomain = resolvePreviewDomain(options.previewDomain);
  if (!resolveAuthCredential(getServerUrl()) && previewDomain === SHORT_PREVIEW_DOMAIN) {
    throw new ApiError(
      403,
      'DOWNGRADE_NOT_ALLOWED',
      'Short preview domain "pvsh.net" requires signing in with a Pro or internal account. Run "previewship login" or set PREVIEWSHIP_API_KEY.',
    );
  }

  const parsedEntries = parseArenaEntries(options.entries);
  const arenaName =
    options.projectName?.trim() || `${sanitizeSlugPart(path.basename(process.cwd()), 40) || 'worktree'}-arena`;
  const entryBaseSlug = sanitizeSlugPart(arenaName, 36) || 'arena';

  const resolved: ResolvedArenaEntry[] = [];
  for (let i = 0; i < parsedEntries.length; i += 1) {
    const item = parsedEntries[i];
    if (item.isUrl) {
      resolved.push({
        label: item.label,
        previewUrl: item.target,
        sourceType: 'url',
      });
      continue;
    }

    const labelSlug = sanitizeSlugPart(item.label, 22) || `entry-${i + 1}`;
    const entryProjectName = `${entryBaseSlug}-${labelSlug}-${i + 1}`.slice(0, 63);
    options.onProgress?.(`Deploying "${item.label}"...`);

    let subResult: DeployResult;
    try {
      subResult = await deploy({
        path: item.target,
        projectName: entryProjectName,
        source: 'CLI',
        previewDomain,
        requireAuth: options.requireAuth,
      });
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 400;
      const reason = err instanceof Error ? err.message : 'Unknown error';
      throw new ApiError(
        status,
        'ARENA_ENTRY_DEPLOY_FAILED',
        `Arena aborted: failed to deploy entry "${item.label}" (${reason}). No partial Arena page was published.`,
        err instanceof ApiError ? { entryLabel: item.label, causeCode: err.code } : { entryLabel: item.label },
      );
    }

    if (!subResult.success || !subResult.previewUrl) {
      const reason = subResult.error?.message || `status ${subResult.status || 'UNKNOWN'}`;
      throw new ApiError(
        400,
        'ARENA_ENTRY_DEPLOY_FAILED',
        `Arena aborted: failed to deploy entry "${item.label}" (${reason}). No partial Arena page was published.`,
        { entryLabel: item.label, ...(subResult.error?.code ? { causeCode: subResult.error.code } : {}) },
      );
    }

    // 二次校验上传后返回的预览 URL 同样属于 PreviewShip 托管域
    const verifiedUrl = validateArenaPreviewUrl(subResult.previewUrl);
    resolved.push({
      label: item.label,
      previewUrl: verifiedUrl,
      sourceType: 'local',
      deploymentId: subResult.deploymentId,
    });
  }

  const arenaHtml = buildArenaHtml(arenaName, resolved);
  options.onProgress?.(`Publishing Worktree Arena "${arenaName}"...`);

  const arenaDeploy = await deploy({
    inline: { format: 'html', source: arenaHtml },
    projectName: arenaName,
    source: 'CLI',
    previewDomain,
    requireAuth: options.requireAuth,
  });

  if (!arenaDeploy.success || !arenaDeploy.previewUrl) {
    return {
      success: false,
      projectName: arenaName,
      entries: resolved,
      error: {
        code: arenaDeploy.error?.code || 'ARENA_DEPLOY_FAILED',
        message: arenaDeploy.error?.message || 'Failed to publish Worktree Arena page.',
      },
    };
  }

  return {
    success: true,
    projectName: arenaDeploy.projectName || arenaName,
    deploymentId: arenaDeploy.deploymentId,
    previewUrl: arenaDeploy.previewUrl,
    ...(arenaDeploy.previewDomain ? { previewDomain: arenaDeploy.previewDomain } : {}),
    ...(arenaDeploy.effectivePreviewDomain ? { effectivePreviewDomain: arenaDeploy.effectivePreviewDomain } : {}),
    ...(typeof arenaDeploy.shortDomainUnlocked === 'boolean' ? { shortDomainUnlocked: arenaDeploy.shortDomainUnlocked } : {}),
    ...(arenaDeploy.isGuest
      ? {
          isGuest: true,
          expiresAt: arenaDeploy.expiresAt,
          ...(arenaDeploy.claimUrl ? { claimUrl: arenaDeploy.claimUrl, agentHint: arenaDeploy.agentHint || GUEST_AGENT_HINT } : {}),
        }
      : {}),
    entries: resolved,
  };
}
