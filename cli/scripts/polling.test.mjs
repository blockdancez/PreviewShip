import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {deploy, getStatus} from '../dist/index.js';

test('游客轮询超时保留真实状态，迟到或不同 ID 的 READY 不能作为本次成功', async (t) => {
  const home = await mkdtemp(path.join(tmpdir(), 'previewship-poll-'));
  t.after(() => rm(home,{recursive:true,force:true}));
  process.env.HOME = home;
  process.env.PREVIEWSHIP_SERVER_URL = 'http://127.0.0.1:1';
  delete process.env.PREVIEWSHIP_API_KEY;
  let now = Date.now();
  t.mock.method(Date,'now',() => now);
  let id = 0;
  let mismatched = false;
  t.mock.method(globalThis,'fetch',async url => {
    if (url.endsWith('/lookup')) {
      now += 301000;
      return Response.json({deploymentId:mismatched ? id + 1 : id, status:mismatched ? 'READY':'BUILDING',
        projectName:'sample',previewUrl:'https://sample.invalid',createdAt:'fixture',updatedAt:'fixture'});
    }
    assert.ok(url.endsWith('/public/guest/deployments'));
    return Response.json({deploymentId:++id,projectId:1,projectName:'sample',status:'QUEUED',
      previewUrl:'https://sample.invalid',claimToken:'fixture-claim',expiresAt:'2099-01-01T00:00:00Z'});
  });
  const input = {inline:{format:'html',source:'<b>Sample</b>'}, projectName:'sample'};
  const pending = await deploy(input);
  assert.equal(pending.success,false);
  assert.equal(pending.status,'BUILDING');
  assert.equal(pending.previewUrl,undefined);
  assert.equal((await getStatus(pending.deploymentId)).status,'BUILDING');
  mismatched = true;
  const unknown = await deploy(input);
  assert.equal(unknown.success,false);
  assert.equal(unknown.deploymentId,id);
  assert.equal(unknown.status,undefined);
  assert.equal(unknown.previewUrl,undefined);
  assert.equal(unknown.error.code,'DEPLOYMENT_STATUS_UNCONFIRMED');
  await assert.rejects(getStatus(id),{code:'DEPLOYMENT_STATUS_UNCONFIRMED'});
});
