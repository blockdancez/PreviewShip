// 每次调用独占一个 Worker，换稿或超时时可回收整个 WASM 实例。
export async function bundleArtifact(input, {signal} = {}) {
  const unavailable = { code: 'COMPILER_UNAVAILABLE' };
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  let worker;
  let timer;
  let abort;
  try {
    worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
    return await new Promise((resolve, reject) => {
      abort = () => reject(new DOMException('Cancelled', 'AbortError'));
      signal?.addEventListener('abort', abort, {once:true});
      timer = setTimeout(() => resolve(unavailable), 30000);
      worker.onerror = worker.onmessageerror = () => resolve(unavailable);
      worker.onmessage = event => resolve(event.data);
      worker.postMessage(input);
    });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    return unavailable;
  } finally {
    clearTimeout(timer);
    if (abort) signal?.removeEventListener('abort', abort);
    worker?.terminate();
  }
}
