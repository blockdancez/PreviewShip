import {build} from 'esbuild';
import tailwindcss from 'tailwindcss';
import postcss from 'postcss';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {mkdir, writeFile, readFile, readdir, copyFile} from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
const out = 'dist/artifact';
const web = out + '/browser';
await mkdir(web, {recursive:true});
const modules = ['react','react/jsx-runtime','react-dom','react-dom/client','lucide-react','recharts'];
const symbols = Object.fromEntries(modules.map(name => [name, [...Object.keys(require(name)), 'default']]));
const runtime = await build({
  stdin: { contents: 'module.exports = {' + modules.map(name =>
    JSON.stringify(name) + ':require(' + JSON.stringify(name) + ')').join(',') + '}', resolveDir: process.cwd() },
  bundle:true, write:false, minify:true, metafile:true, globalName:'PreviewShipModules',
  define:{'process.env.NODE_ENV':'"production"'}, legalComments:'inline', target:'es2020'
});
const compiler = await build({
  entryPoints:['artifact/engine.mjs'], bundle:true, write:false, format:'esm', target:'es2020', minify:true, metafile:true,
  // WASM 仅获得浏览器计算必需的内建对象，Node 也复用该内存编译器。
  define:{self:'compilerHost','process.env.NODE_ENV':'"production"','process.env.BABEL_8_BREAKING':'false'},
  banner:{js:'const compilerHost = { crypto: globalThis.crypto, performance, TextEncoder, TextDecoder, Uint8Array, Uint8ClampedArray, Array, Object, Date, Error };'},
  plugins:[{name:'fixed-export-table',setup(api) {
    api.onResolve({filter:/^artifact:exports$/}, () => ({path:'exports',namespace:'fixed'}));
    api.onLoad({filter:/.*/,namespace:'fixed'}, () => ({contents:JSON.stringify(symbols),loader:'json'}));
  }}],
});
const lock = JSON.parse(await readFile('package-lock.json','utf8'));
async function notices(inputs, extra = []) {
  const roots = new Set(extra);
  for (const file of Object.keys(inputs)) {
    let dir = path.dirname(file);
    while (dir.startsWith('node_modules/')) {
      if (lock.packages[dir]) { roots.add(dir); break; }
      dir = path.dirname(dir);
    }
  }
  const entries = [];
  for (const root of [...roots].sort()) {
    const pkg = JSON.parse(await readFile(root + '/package.json','utf8'));
    const names = (await readdir(root)).filter(x => /^(licen[sc]e|copying|notice)([.-]|$)/i.test(x)).sort();
    if (!names.length) throw Error('Missing license for ' + pkg.name);
    const texts = await Promise.all(names.map(name => readFile(root + '/' + name,'utf8')));
    entries.push([pkg.name + '@' + pkg.version + ' (' + pkg.license + ')', ...texts].join('\n'));
  }
  return entries.join('\n\n');
}
const vendorNotices = await notices(runtime.metafile.inputs);
const compilerNotices = await notices(compiler.metafile.inputs,['node_modules/tailwindcss','node_modules/postcss']);
await writeFile(web + '/runtime.js',runtime.outputFiles[0].text + '\n/*!\n' + vendorNotices.replaceAll('*/','* /') + '\n*/\n');
await writeFile(web + '/engine.mjs',compiler.outputFiles[0].contents);
await writeFile(web + '/THIRD-PARTY.txt',compilerNotices + '\n\n' + await readFile('artifact/Go-LICENSE.txt','utf8') + '\n\n' + vendorNotices);
const css = await postcss([tailwindcss({
  content:[{raw:'',extension:'html'}], safelist:[
    'block','inline-block','flex','inline-flex','grid','hidden','flex-col','flex-wrap','items-center','justify-center',
    'justify-between','min-h-screen','w-full','h-full','mx-auto','text-center','rounded','rounded-lg','shadow','shadow-md',
    'text-sm','text-lg','text-xl','text-2xl','font-medium','font-semibold','font-bold','border','relative','absolute',
    {pattern:/^(p[xytrbl]?|m[xytrbl]?|gap|space-[xy])-(0|1|2|3|4|6|8|12|16)$/},
    {pattern:/^(bg|text|border)-(black|white|(slate|gray|red|blue|green|indigo)-(50|100|200|400|500|600|700|800|900))$/},
    {pattern:/^grid-cols-[1-6]$/,variants:['sm','md','lg']}
  ]
})]).process('@tailwind base; @tailwind utilities;',{from:undefined});
await writeFile(web + '/styles.css',css.css + '\n/*!\n' + await readFile('node_modules/tailwindcss/LICENSE','utf8') + '\n*/\n');
await copyFile('node_modules/esbuild-wasm/esbuild.wasm',web + '/esbuild.wasm');
const browserFiles = ['browser.mjs','worker.mjs','index.d.ts'];
for (const name of browserFiles) await copyFile('artifact/' + name,web + '/' + name);
for (const name of ['convert.mjs','node.mjs','index.d.ts']) await copyFile('artifact/' + name,out + '/' + name);
async function manifest(dir,names) {
  const files = {};
  for (const name of names.sort()) {
    const data = await readFile(dir + '/' + name);
    files[name] = {sha256:createHash('sha256').update(data).digest('hex'),bytes:data.length};
  }
  await writeFile(dir + '/manifest.json', JSON.stringify({bundleVersion:'2.2.0',compiler:lock.packages['node_modules/esbuild-wasm'].version,files},null,2) + '\n');
}
const assets = [...browserFiles,'esbuild.wasm','engine.mjs','runtime.js','styles.css','THIRD-PARTY.txt'];
await manifest(web,assets);
await manifest(out,['convert.mjs','node.mjs','index.d.ts',...assets.concat('manifest.json').map(name => 'browser/'+name)]);
