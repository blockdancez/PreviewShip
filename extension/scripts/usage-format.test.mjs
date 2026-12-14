import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

test('VS Code 扩展 formatUsageMessage 覆盖新内部 false+null、旧内部 false+数字、客户满额与缺标志四组场景', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'previewship-extension-usage-'));
  try {
    const outfile = path.join(directory, 'usage-format.mjs');
    await build({
      entryPoints: ['src/usage-format.ts'],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      logLevel: 'silent',
    });
    const { formatUsageMessage } = await import(pathToFileURL(outfile).href);

    // 1. 新内部响应：businessLimitsApplied=false + 显式 null 商业限额
    const newInternal = formatUsageMessage({
      accountType: 'INTERNAL',
      plan: 'INTERNAL',
      subscriptionPlan: null,
      subscriptionStatus: null,
      paidThrough: null,
      autoRenews: false,
      businessLimitsApplied: false,
      projects: { used: 5039, limit: null },
      daily: { used: 0, limit: null, resetAt: '2026-12-15T00:00:00Z' },
      monthly: { used: 0, limit: null, resetAt: '2027-01-01T00:00:00Z' },
      monthlyUpload: { usedMb: 0, limitMb: null, resetAt: '2027-01-01T00:00:00Z' },
      maxUploadMb: 100,
      concurrentBuilds: { current: 0, limit: 3 },
    });
    assert.equal(
      newInternal,
      'Commercial limits: Unlimited | Projects: 5039 (Unlimited) | Max upload: 100 MiB | Concurrent builds: 0/3',
    );
    assert.doesNotMatch(newInternal, /Today:|This month:|null|NaN|Infinity|limit reached|Upgrade/i);

    // 2. 旧内部响应：businessLimitsApplied=false + 占位数字（1 / 5 / 20 / 200）
    const legacyInternal = formatUsageMessage({
      plan: 'FREE',
      subscriptionPlan: 'FREE',
      subscriptionStatus: 'FREE',
      paidThrough: null,
      autoRenews: false,
      businessLimitsApplied: false,
      projects: { used: 5039, limit: 1 },
      daily: { used: 0, limit: 5, resetAt: '2026-12-15T00:00:00Z' },
      monthly: { used: 0, limit: 20, resetAt: '2027-01-01T00:00:00Z' },
      monthlyUpload: { usedMb: 0, limitMb: 200, resetAt: '2027-01-01T00:00:00Z' },
      maxUploadMb: 100,
      concurrentBuilds: { current: 0, limit: 3 },
    });
    assert.equal(legacyInternal, newInternal);

    // 3. 普通客户 Free 满额（CUSTOMER + true + 1/1）
    const customerFree = formatUsageMessage({
      accountType: 'CUSTOMER',
      plan: 'FREE',
      businessLimitsApplied: true,
      projects: { used: 1, limit: 1 },
      daily: { used: 2, limit: 5, resetAt: '2026-12-15T00:00:00Z' },
      monthly: { used: 12, limit: 20, resetAt: '2027-01-01T00:00:00Z' },
      maxUploadMb: 15,
      concurrentBuilds: { current: 0, limit: 1 },
    });
    assert.equal(customerFree, 'Today: 2/5 | This month: 12/20 | Projects: 1/1 (limit reached)');
    assert.doesNotMatch(customerFree, /Unlimited|null|NaN/);

    // 4a. 缺少 businessLimitsApplied 标志 + 有界数字：严禁自授内部资格
    const missingBounded = formatUsageMessage({
      daily: { used: 5, limit: 5, resetAt: '2026-12-15T00:00:00Z' },
      monthly: { used: 20, limit: 20, resetAt: '2027-01-01T00:00:00Z' },
      projects: { used: 1, limit: 1 },
    });
    assert.equal(missingBounded, 'Today: 5/5 | This month: 20/20 | Projects: 1/1 (limit reached)');
    assert.doesNotMatch(missingBounded, /Unlimited/);

    // 4b. 缺少 businessLimitsApplied 标志 + null 限额：不自授内部资格且严禁 "/null" 或 null 算术
    const missingNull = formatUsageMessage({
      daily: { used: 2, limit: null, resetAt: '2026-12-15T00:00:00Z' },
      monthly: { used: 4, limit: null, resetAt: '2027-01-01T00:00:00Z' },
      projects: { used: 5039, limit: null },
    });
    assert.equal(
      missingNull,
      'Today: 2 (limit unavailable) | This month: 4 (limit unavailable) | Projects: 5039 (limit unavailable)',
    );
    assert.doesNotMatch(missingNull, /Unlimited|\/null|NaN|Infinity|limit reached/);

    for (const invalid of [null, undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const guarded = formatUsageMessage({
        daily: { used: 1, limit: invalid, resetAt: '2026-12-15T00:00:00Z' },
        monthly: { used: 2, limit: invalid, resetAt: '2027-01-01T00:00:00Z' },
      });
      assert.equal(guarded, 'Today: 1 (limit unavailable) | This month: 2 (limit unavailable)');
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('VS Code 扩展 showApiError：403 ACCOUNT_BLOCKED 零 View Plans、商业额度码保留 View Plans、ZIP_TOO_LARGE 缺 limit 零 ?MB', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'previewship-extension-errors-'));
  try {
    const typesOut = path.join(directory, 'types.mjs');
    await build({
      entryPoints: ['src/types.ts'],
      outfile: typesOut,
      bundle: true,
      platform: 'node',
      format: 'esm',
      logLevel: 'silent',
    });
    const trackedOut = path.join(directory, 'errors-tracked.mjs');
    await build({
      entryPoints: ['src/errors.ts'],
      outfile: trackedOut,
      bundle: true,
      platform: 'node',
      format: 'esm',
      logLevel: 'silent',
      plugins: [{
        name: 'vscode-mock-tracked',
        setup(builder) {
          builder.onResolve({ filter: /^vscode$/ }, () => ({ path: 'vscode-mock', namespace: 'vscode-mock' }));
          builder.onLoad({ filter: /.*/, namespace: 'vscode-mock' }, () => ({
            contents: `
              export const window = {
                showErrorMessage: async (msg, ...actions) => { globalThis.__VSCODE_CALLS__.push({ level: 'error', msg, actions }); return undefined; },
                showWarningMessage: async (msg, ...actions) => { globalThis.__VSCODE_CALLS__.push({ level: 'warning', msg, actions }); return undefined; },
              };
              export const commands = { executeCommand: async () => undefined };
              export const workspace = { getConfiguration: () => ({ get: (_k, d) => d }) };
              export const env = { openExternal: async () => true };
              export const Uri = { parse: (u) => u };
            `,
          }));
        },
      }],
    });

    const { showApiError } = await import(pathToFileURL(trackedOut).href);
    const { ApiError } = await import(pathToFileURL(typesOut).href);
    globalThis.__VSCODE_CALLS__ = [];

    // 1. 403 ACCOUNT_BLOCKED 与非商业 403：保留真实拒绝、零 View Plans
    await showApiError(new ApiError(403, 'ACCOUNT_BLOCKED', 'Account is blocked'));
    await showApiError(new ApiError(403, 'MAX_KEYS_EXCEEDED', 'API key limit reached'));
    await showApiError(new ApiError(403, 'UNKNOWN_403', 'Forbidden by policy'));
    assert.deepEqual(globalThis.__VSCODE_CALLS__, [
      { level: 'error', msg: 'Account is blocked', actions: [] },
      { level: 'error', msg: 'API key limit reached', actions: [] },
      { level: 'error', msg: 'Forbidden by policy', actions: [] },
    ]);

    // 2. 明确商业额度超限码：保留 View Plans 引导
    globalThis.__VSCODE_CALLS__ = [];
    await showApiError(new ApiError(403, 'MAX_PROJECTS_EXCEEDED', 'Project limit reached', { limit: 1 }));
    await showApiError(new ApiError(402, 'DAILY_QUOTA_EXCEEDED', 'Daily quota exceeded', { used: 5, limit: 5 }));
    assert.equal(globalThis.__VSCODE_CALLS__.length, 2);
    assert.deepEqual(globalThis.__VSCODE_CALLS__[0].actions, ['View Plans']);
    assert.deepEqual(globalThis.__VSCODE_CALLS__[1].actions, ['View Plans']);

    // 3. ZIP_TOO_LARGE 缺失 details.limit 或 null：严禁渲染 ?MB；有数值时正常展示
    globalThis.__VSCODE_CALLS__ = [];
    await showApiError(new ApiError(413, 'ZIP_TOO_LARGE', 'Archive exceeds 100 MiB safety limit'));
    await showApiError(new ApiError(413, 'ZIP_TOO_LARGE', '', { limit: null }));
    await showApiError(new ApiError(413, 'ZIP_TOO_LARGE', 'Too large', { limit: 100 }));
    assert.equal(globalThis.__VSCODE_CALLS__[0].msg, 'Archive exceeds 100 MiB safety limit');
    assert.doesNotMatch(globalThis.__VSCODE_CALLS__[0].msg, /\?MB/);
    assert.deepEqual(globalThis.__VSCODE_CALLS__[0].actions, ['Open Exclude Settings']);
    assert.doesNotMatch(globalThis.__VSCODE_CALLS__[1].msg, /\?MB|nullMB/);
    assert.match(globalThis.__VSCODE_CALLS__[2].msg, /100MB/);
  } finally {
    delete globalThis.__VSCODE_CALLS__;
    await rm(directory, { recursive: true, force: true });
  }
});
