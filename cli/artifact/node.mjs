import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFile } from 'node:fs/promises';
import { compile } from './browser/engine.mjs';

// 固定资源路径；编译线程不继承进程环境或启动参数，输入仅作为消息传递。
if (!isMainThread && workerData?.artifactCompiler === true) {
  parentPort.once('message', async input => {
    const result = await compile(input, async name => {
      const file = new URL('./browser/' + name, import.meta.url);
      return name === 'esbuild.wasm' ? WebAssembly.compile(await readFile(file)) : readFile(file, 'utf8');
    });
    parentPort.postMessage(result);
  });
}

export async function bundleArtifact(input, {signal} = {}) {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const worker = new Worker(new URL(import.meta.url), {
    env: {}, execArgv: [], stdout: true, stderr: true, workerData: { artifactCompiler: true }, resourceLimits: { maxOldGenerationSizeMb: 160 }
  });
  worker.stdout.resume();
  worker.stderr.resume();
  let timer;
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      const unavailable = () => resolve({ code:'COMPILER_UNAVAILABLE' });
      abort = () => reject(new DOMException('Cancelled', 'AbortError'));
      signal?.addEventListener('abort', abort, {once:true});
      timer = setTimeout(unavailable, 30000);
      worker.once('error', unavailable);
      worker.once('exit', unavailable);
      worker.once('message', resolve);
      worker.postMessage(input);
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    await worker.terminate();
  }
}
