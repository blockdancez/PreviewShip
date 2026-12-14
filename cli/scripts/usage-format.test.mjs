import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApiError, formatApiError, formatUsageOutput } from '../dist/index.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cliBin = path.resolve(__dirname, '../bin/previewship.mjs');

const newInternalUsage = {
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

const legacyInternalUsage = {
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

const customerFreeFull = {
  accountType: 'CUSTOMER',
  plan: 'FREE',
  subscriptionPlan: 'FREE',
  subscriptionStatus: 'FREE',
  paidThrough: null,
  autoRenews: false,
  businessLimitsApplied: true,
  projects: { used: 1, limit: 1 },
  daily: { used: 2, limit: 5, resetAt: '2026-12-15T00:00:00Z' },
  monthly: { used: 4, limit: 20, resetAt: '2027-01-01T00:00:00Z' },
  monthlyUpload: { usedMb: 12, limitMb: 200, resetAt: '2027-01-01T00:00:00Z' },
  maxUploadMb: 15,
  concurrentBuilds: { current: 0, limit: 1 },
};

const missingFlagBounded = {
  plan: 'FREE',
  projects: { used: 1, limit: 1 },
  daily: { used: 5, limit: 5, resetAt: '2026-12-15T00:00:00Z' },
  monthly: { used: 20, limit: 20, resetAt: '2027-01-01T00:00:00Z' },
  maxUploadMb: 15,
};

const missingFlagNullLimit = {
  plan: 'FREE',
  projects: { used: 5039, limit: null },
  daily: { used: 2, limit: null, resetAt: '2026-12-15T00:00:00Z' },
  monthly: { used: 4, limit: null, resetAt: '2027-01-01T00:00:00Z' },
};

test('CLI formatUsageOutput：四组对照（新内部 false+null / 旧内部 false+数字 / 客户满额 / 缺标志）', () => {
  for (const payload of [newInternalUsage, legacyInternalUsage]) {
    const out = formatUsageOutput(payload);
    assert.match(out, /Business deployment limits: not applied \(Unlimited\)/);
    assert.match(out, /Projects:\s+5039 \(Unlimited\)/);
    assert.match(out, /Upload safety limit:\s+100 MiB/);
    assert.match(out, /Concurrent build safety:\s+0\/3/);
    assert.doesNotMatch(out, /Daily deploys|Monthly deploys|null|NaN|Infinity|limit reached|upgrade|rotate/i);
  }

  const freeOut = formatUsageOutput(customerFreeFull);
  assert.match(freeOut, /Daily deploys:\s+2\/5 \(3 remaining\)/);
  assert.match(freeOut, /Monthly deploys:\s+4\/20 \(16 remaining\)/);
  assert.match(freeOut, /Projects:\s+1\/1 \(limit reached\)/);
  assert.doesNotMatch(freeOut, /Unlimited|not applied|null|NaN/);

  const missingBoundedOut = formatUsageOutput(missingFlagBounded);
  assert.match(missingBoundedOut, /Daily deploys:\s+5\/5 \(0 remaining\)/);
  assert.match(missingBoundedOut, /Monthly deploys:\s+20\/20 \(0 remaining\)/);
  assert.match(missingBoundedOut, /Projects:\s+1\/1 \(limit reached\)/);
  assert.doesNotMatch(missingBoundedOut, /Unlimited|not applied/);

  const missingNullOut = formatUsageOutput(missingFlagNullLimit);
  assert.match(missingNullOut, /Daily deploys:\s+2 \(limit unavailable\)/);
  assert.match(missingNullOut, /Monthly deploys:\s+4 \(limit unavailable\)/);
  assert.match(missingNullOut, /Projects:\s+5039 \(limit unavailable\)/);
  assert.doesNotMatch(missingNullOut, /Unlimited|not applied|\/null|NaN|Infinity|-2 remaining|limit reached/);

  for (const invalid of [null, undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    const guarded = formatUsageOutput({
      daily: { used: 1, limit: invalid, resetAt: '2026-12-15T00:00:00Z' },
      monthly: { used: 2, limit: invalid, resetAt: '2027-01-01T00:00:00Z' },
    });
    assert.match(guarded, /Daily deploys:\s+1 \(limit unavailable\)/);
    assert.match(guarded, /Monthly deploys:\s+2 \(limit unavailable\)/);
  }
});

test('CLI 二进制端到端回环验证：previewship usage 与 --json 覆盖四组契约场景', async () => {
  let currentPayload = newInternalUsage;
  const server = http.createServer((req, res) => {
    if (req.url === '/v1/usage' && req.headers['x-api-key'] === 'ps_test_cli_usage_key') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(currentPayload));
      return;
    }
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'INVALID_API_KEY', message: 'Invalid API key' } }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseEnv = {
    ...process.env,
    PREVIEWSHIP_API_KEY: 'ps_test_cli_usage_key',
    PREVIEWSHIP_SERVER_URL: `http://127.0.0.1:${port}`,
    CI: '',
    NO_COLOR: '1',
  };

  try {
    for (const [label, payload, expectRegex, forbidRegex] of [
      ['new-internal', newInternalUsage, /Business deployment limits: not applied \(Unlimited\)[\s\S]*Projects:\s+5039 \(Unlimited\)[\s\S]*100 MiB[\s\S]*0\/3/, /Daily deploys|Monthly deploys|null|NaN|limit reached/],
      ['legacy-internal', legacyInternalUsage, /Business deployment limits: not applied \(Unlimited\)[\s\S]*Projects:\s+5039 \(Unlimited\)[\s\S]*100 MiB[\s\S]*0\/3/, /Daily deploys|Monthly deploys|\/1\b|limit reached/],
      ['customer-free', customerFreeFull, /Daily deploys:\s+2\/5 \(3 remaining\)[\s\S]*Projects:\s+1\/1 \(limit reached\)/, /Unlimited|not applied/],
      ['missing-flag', missingFlagBounded, /Daily deploys:\s+5\/5 \(0 remaining\)[\s\S]*Projects:\s+1\/1 \(limit reached\)/, /Unlimited|not applied/],
    ]) {
      currentPayload = payload;
      const { stdout } = await execFileAsync(process.execPath, [cliBin, 'usage'], { env: baseEnv });
      assert.match(stdout, expectRegex, label);
      assert.doesNotMatch(stdout, forbidRegex, label);
    }

    // --json 保留显式 null 商业限额与 accountType
    currentPayload = newInternalUsage;
    const { stdout: jsonOut } = await execFileAsync(process.execPath, [cliBin, 'usage', '--json'], { env: baseEnv });
    const parsed = JSON.parse(jsonOut);
    assert.equal(parsed.success, true);
    assert.equal(parsed.accountType, 'INTERNAL');
    assert.equal(parsed.businessLimitsApplied, false);
    assert.equal(parsed.projects.used, 5039);
    assert.equal(parsed.projects.limit, null);
    assert.equal(parsed.daily.limit, null);
    assert.equal(parsed.monthly.limit, null);
    assert.equal(parsed.monthlyUpload.limitMb, null);
    assert.equal(parsed.maxUploadMb, 100);
    assert.equal(parsed.concurrentBuilds.limit, 3);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('CLI formatApiError 与二进制回环：403 ACCOUNT_BLOCKED/非商业拒绝零升级引导，商业额度码保留升级引导', async () => {
  // 非商业 403（ACCOUNT_BLOCKED / MAX_KEYS_EXCEEDED / PROJECT_BLOCKED / 未知码）：保留真实服务端拒绝，严禁追加 Upgrade to Pro
  for (const [code, message] of [
    ['ACCOUNT_BLOCKED', 'Account is blocked by security policy'],
    ['PROJECT_BLOCKED', 'Project is blocked'],
    ['MAX_KEYS_EXCEEDED', 'API key limit reached'],
    ['UNKNOWN_403', 'Access denied by policy'],
  ]) {
    const out = formatApiError(new ApiError(403, code, message));
    assert.equal(out, message);
    assert.doesNotMatch(out, /Upgrade to Pro|\/billing/i);
  }

  // 明确商业额度超限码（402 / 403 MAX_PROJECTS_EXCEEDED）：保留 Upgrade to Pro 引导
  for (const [status, code, details] of [
    [402, 'DAILY_QUOTA_EXCEEDED', { used: 5, limit: 5 }],
    [402, 'MONTHLY_QUOTA_EXCEEDED', { used: 20, limit: 20 }],
    [402, 'MONTHLY_UPLOAD_EXCEEDED', {}],
    [403, 'MAX_PROJECTS_EXCEEDED', { limit: 1 }],
  ]) {
    const out = formatApiError(new ApiError(status, code, 'Quota exceeded', details));
    assert.match(out, /Upgrade to Pro: https:\/\/previewship\.com\/billing/);
  }

  // ZIP_TOO_LARGE 缺失/null limit 不渲染 ?MB 或 nullMB
  const zipMissingLimit = formatApiError(new ApiError(413, 'ZIP_TOO_LARGE', 'Upload exceeds 100 MiB safety limit', {}));
  assert.equal(zipMissingLimit, 'Upload exceeds 100 MiB safety limit');
  assert.doesNotMatch(zipMissingLimit, /\?MB|nullMB|undefinedMB/);
  const zipWithLimit = formatApiError(new ApiError(413, 'ZIP_TOO_LARGE', 'Too large', { limit: 100 }));
  assert.match(zipWithLimit, /100MB/);

  // 真实回环 HTTP：GET /v1/usage 返回 403 ACCOUNT_BLOCKED 时，CLI stderr 保留真实拒绝且零 Upgrade to Pro
  const server = http.createServer((_req, res) => {
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'ACCOUNT_BLOCKED', message: 'Account is blocked' } }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    let stderr = '';
    let exitCode = 0;
    try {
      await execFileAsync(process.execPath, [cliBin, 'usage'], {
        env: {
          ...process.env,
          PREVIEWSHIP_API_KEY: 'ps_test_blocked_key',
          PREVIEWSHIP_SERVER_URL: `http://127.0.0.1:${port}`,
          CI: '',
          NO_COLOR: '1',
        },
      });
    } catch (err) {
      stderr = err.stderr || '';
      exitCode = err.code;
    }
    assert.equal(exitCode, 1);
    assert.match(stderr, /Account is blocked/);
    assert.doesNotMatch(stderr, /Upgrade to Pro|\/billing/i);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
