import { compile } from './engine.mjs';

self.onmessage = async ({ data }) => {
  self.postMessage(await compile(data, async name => {
    const response = await fetch(new URL(name, import.meta.url), {credentials:'omit',redirect:'error'});
    if (!response.ok) throw new Error('Compiler asset unavailable');
    return name === 'esbuild.wasm' ? WebAssembly.compile(await response.arrayBuffer()) : response.text();
  }));
};
