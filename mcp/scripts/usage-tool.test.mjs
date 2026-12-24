import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

test('MCP show_usage 覆盖新内部 false+null、旧内部 false+数字、客户满额与缺标志四组场景', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'previewship-mcp-usage-'));
  try {
    const outfile = path.join(directory, 'tools.cjs');
    await build({
      entryPoints: ['src/tools.ts'],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent',
      plugins: [{
        name: 'usage-cli-fixture',
        setup(builder) {
          const usageFormatPath = path.resolve('../cli/src/usage-format.ts');
          const errorsPath = path.resolve('../cli/src/errors.ts');
          const typesPath = path.resolve('../cli/src/types.ts');
          const previewDomainPath = path.resolve('../cli/src/preview-domain.ts');
          builder.onResolve({ filter: /^previewship$/ }, () => ({ path: 'fixture', namespace: 'fixture' }));
          builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({
            resolveDir: process.cwd(),
            contents: `
              export { formatUsageOutput } from ${JSON.stringify(usageFormatPath)};
              export { formatApiError } from ${JSON.stringify(errorsPath)};
              export { normalizePreviewDomain, hasControlChars } from ${JSON.stringify(previewDomainPath)};
              import { ApiError } from ${JSON.stringify(typesPath)};
              export { ApiError };
              export const deploy = async () => ({ success: false });
              export const getStatus = async () => ({});
              export const updateProjectSlug = async () => ({});
              export const getServerUrl = () => 'https://api.previewship.com';
              export const resolveAuthCredential = () => undefined;
              export const getUsage = async () => {
                if (globalThis.__MCP_USAGE_ERROR__) {
                  const e = globalThis.__MCP_USAGE_ERROR__;
                  throw new ApiError(e.status, e.code, e.message, e.details);
                }
                return globalThis.__MCP_USAGE_FIXTURE__;
              };
            `,
          }));
        },
      }],
    });

    const { registerTools } = await import(pathToFileURL(outfile).href);
    const callbacks = new Map();
    registerTools({ registerTool: (name, _meta, handler) => callbacks.set(name, handler) });
    const showUsage = callbacks.get('show_usage');

    // 1. 新内部响应：false + null + 5039 项目 + 100 MiB + 并发 3
    globalThis.__MCP_USAGE_FIXTURE__ = {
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
    };
    const newInternal = await showUsage({});
    assert.equal(newInternal.isError, undefined);
    const newText = newInternal.content[0].text;
    assert.match(newText, /PreviewShip Internal Deployment Safety:/);
    assert.match(newText, /Business deployment limits: not applied \(Unlimited\)/);
    assert.match(newText, /Projects:\s+5039 \(Unlimited\)/);
    assert.match(newText, /Upload safety limit:\s+100 MiB/);
    assert.match(newText, /Concurrent build safety:\s+0\/3/);
    assert.doesNotMatch(newText, /Daily deploys|Monthly deploys|null|NaN|Infinity|limit reached|Upgrade/i);

    // 2. 旧内部响应：false + 占位数字（1 / 5 / 20 / 200）
    globalThis.__MCP_USAGE_FIXTURE__ = {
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
    };
    const legacyInternal = await showUsage({});
    const legacyText = legacyInternal.content[0].text;
    assert.equal(legacyText, newText);

    // 3. 普通客户 Free 满额（CUSTOMER + true + 1/1）
    globalThis.__MCP_USAGE_FIXTURE__ = {
      accountType: 'CUSTOMER',
      plan: 'FREE',
      businessLimitsApplied: true,
      projects: { used: 1, limit: 1 },
      daily: { used: 2, limit: 5, resetAt: '2026-12-15T00:00:00Z' },
      monthly: { used: 12, limit: 20, resetAt: '2027-01-01T00:00:00Z' },
      maxUploadMb: 15,
      concurrentBuilds: { current: 0, limit: 1 },
    };
    const customerText = (await showUsage({})).content[0].text;
    assert.match(customerText, /Daily deploys:\s+2\/5 \(3 remaining\)/);
    assert.match(customerText, /Monthly deploys:\s+12\/20 \(8 remaining\)/);
    assert.match(customerText, /Projects:\s+1\/1 \(limit reached\)/);
    assert.doesNotMatch(customerText, /Unlimited|not applied|null|NaN/);

    // 4a. 缺少 businessLimitsApplied 标志 + 有界数字：严禁自授内部资格
    globalThis.__MCP_USAGE_FIXTURE__ = {
      plan: 'FREE',
      projects: { used: 1, limit: 1 },
      daily: { used: 5, limit: 5, resetAt: '2026-12-15T00:00:00Z' },
      monthly: { used: 20, limit: 20, resetAt: '2027-01-01T00:00:00Z' },
    };
    const missingBoundedText = (await showUsage({})).content[0].text;
    assert.match(missingBoundedText, /Daily deploys:\s+5\/5 \(0 remaining\)/);
    assert.match(missingBoundedText, /Projects:\s+1\/1 \(limit reached\)/);
    assert.doesNotMatch(missingBoundedText, /Unlimited|not applied/);

    // 4b. 缺少 businessLimitsApplied 标志 + null 限额：不自授内部资格且零 null 算术
    globalThis.__MCP_USAGE_FIXTURE__ = {
      plan: 'FREE',
      projects: { used: 5039, limit: null },
      daily: { used: 3, limit: null, resetAt: '2026-12-15T00:00:00Z' },
      monthly: { used: 7, limit: null, resetAt: '2027-01-01T00:00:00Z' },
    };
    const missingNullText = (await showUsage({})).content[0].text;
    assert.match(missingNullText, /Daily deploys:\s+3 \(limit unavailable\)/);
    assert.match(missingNullText, /Monthly deploys:\s+7 \(limit unavailable\)/);
    assert.match(missingNullText, /Projects:\s+5039 \(limit unavailable\)/);
    assert.doesNotMatch(missingNullText, /Unlimited|not applied|\/null|NaN|Infinity|-3 remaining|limit reached/);

    // 5. 403 ACCOUNT_BLOCKED 保留真实拒绝且严禁追加 Upgrade to Pro；商业额度码仍保留升级引导
    globalThis.__MCP_USAGE_ERROR__ = { status: 403, code: 'ACCOUNT_BLOCKED', message: 'Account is blocked' };
    const blockedRes = await showUsage({});
    assert.equal(blockedRes.isError, true);
    assert.match(blockedRes.content[0].text, /Account is blocked/);
    assert.doesNotMatch(blockedRes.content[0].text, /Upgrade to Pro|\/billing/i);

    globalThis.__MCP_USAGE_ERROR__ = { status: 403, code: 'MAX_PROJECTS_EXCEEDED', message: 'Project limit reached', details: { limit: 1 } };
    const quotaRes = await showUsage({});
    assert.equal(quotaRes.isError, true);
    assert.match(quotaRes.content[0].text, /Upgrade to Pro: https:\/\/previewship\.com\/billing/);
  } finally {
    delete globalThis.__MCP_USAGE_FIXTURE__;
    delete globalThis.__MCP_USAGE_ERROR__;
    await rm(directory, { recursive: true, force: true });
  }
});
