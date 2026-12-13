import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {bundleArtifact} from '../dist/artifact/node.mjs';

test('固定白名单、原始语法与默认导出的诊断不执行组件', async () => {
  const fixtures = JSON.parse(await readFile('artifact/fixtures/diagnostics.json','utf8'));
  for (const testCase of fixtures) {
    const result = await bundleArtifact({source:testCase.source,format:'tsx'});
    assert.equal(result.code,testCase.code);
    if (testCase.package) assert.equal(result.package,testCase.package);
    if (testCase.code !== 'MISSING_DEFAULT_EXPORT') assert.ok(result.line > 0 && result.column > 0);
  }
  for (const source of ["import type {T} from './types'; export default () => <b/>",
      "export default function App(){ return import('react') }",
      "import React = require('react'); export default () => <b/>"]) {
    assert.equal((await bundleArtifact({source,format:'tsx'})).code,'UNSUPPORTED_IMPORT');
  }
  for (const source of [
    "import type { ReactNode } from 'react'; export default function App(): ReactNode { return <b/> }",
    "const App = () => <b/>; export default App as typeof App"
  ]) assert.equal((await bundleArtifact({source,format:'tsx'})).entry,'index.html');
  const typeOnly = await bundleArtifact({source:'type App={label:string}; export {App as default}',format:'tsx'});
  assert.equal(typeOnly.code,'MISSING_DEFAULT_EXPORT');
  assert.equal((await bundleArtifact({source:'x'.repeat(1048577),format:'jsx'})).code,'INPUT_TOO_LARGE');
  const controller = new AbortController();
  const job = bundleArtifact({source:'export default () => <b/>',format:'jsx'}, {signal:controller.signal});
  controller.abort();
  await assert.rejects(job,{name:'AbortError'});
});

test('两个分发清单覆盖同一版本的代码、WASM、许可和静态资源', async () => {
  for (const dir of ['dist/artifact','dist/artifact/browser']) {
    const manifest = JSON.parse(await readFile(dir + '/manifest.json','utf8'));
    assert.equal(manifest.bundleVersion,'2.2.0');
    for (const [name,entry] of Object.entries(manifest.files)) {
      const bytes = await readFile(dir + '/' + name);
      assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256);
      assert.equal(bytes.length,entry.bytes);
    }
  }
});
