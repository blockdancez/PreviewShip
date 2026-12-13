import { parse } from '@babel/parser';
import { initialize, build } from 'esbuild-wasm/esm/browser.js';
import modules from 'artifact:exports';

const utf8 = new TextEncoder();
export const bundleVersion = '2.2.0';
const index = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Artifact</title><link rel="stylesheet" href="./styles.css"></head><body><div id="root"></div><script src="./runtime.js"></script><script src="./app.js"></script></body></html>';

function location(loc) {
  return loc ? { line: loc.line, column: loc.column + 1 } : {};
}

function checkSource(source, format) {
  const ast = parse(source, { sourceType: 'module', plugins: format === 'tsx' ? ['jsx', 'typescript'] : ['jsx'] });
  let hasDefault = false;
  // 检查原始语法树，类型擦除和死代码消除之前也执行相同的依赖策略。
  const pending = [ast.program];
  while (pending.length) {
    const node = pending.pop();
    if (node.type === 'ExportDefaultDeclaration' && node.declaration.type !== 'TSInterfaceDeclaration') hasDefault = true;
    if (node.type === 'ExportNamedDeclaration' && node.exportKind !== 'type' &&
        node.specifiers.some(s => s.exportKind !== 'type' && s.exported?.name === 'default')) hasDefault = true;
    if (['Import', 'ImportExpression', 'TSImportType', 'TSImportEqualsDeclaration'].includes(node.type) ||
        (node.type === 'Identifier' && node.name === 'require')) {
      return { code: 'UNSUPPORTED_IMPORT', ...location(node.loc?.start) };
    }
    if (node.source && ['ImportDeclaration','ExportAllDeclaration','ExportNamedDeclaration'].includes(node.type)) {
      const name = node.source.value;
      if (!Object.hasOwn(modules, name) || (node.importKind !== 'type' && node.exportKind !== 'type' && node.specifiers?.some(s =>
        s.importKind !== 'type' && s.exportKind !== 'type' && (s.imported || s.local) &&
        (s.type === 'ImportSpecifier' || s.type === 'ExportSpecifier') &&
        !modules[name].includes((s.imported || s.local).name ?? (s.imported || s.local).value)))) {
        return { code: 'UNSUPPORTED_IMPORT', package: name, ...location(node.source.loc.start) };
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) {
        for (const item of child) if (item?.type) pending.push(item);
      } else if (child?.type) pending.push(child);
    }
  }
  if (!hasDefault) return { code: 'MISSING_DEFAULT_EXPORT' };
}

export async function compile(input, load) {
  if (typeof input?.source !== 'string' || !['tsx','jsx'].includes(input.format)) return { code: 'TSX_SYNTAX' };
  if (utf8.encode(input.source).length > 1048576) return { code: 'INPUT_TOO_LARGE' };
  try {
    const diagnostic = checkSource(input.source, input.format);
    if (diagnostic) return diagnostic;
  } catch (e) {
    return { code: 'TSX_SYNTAX', ...location(e.loc) };
  }
  try {
    const [wasmModule, runtime, css] = await Promise.all([load('esbuild.wasm'), load('runtime.js'), load('styles.css')]);
    await initialize({ wasmModule, worker: false });
    // 无文件系统的 WASM 只接受内存入口，插件还检查 JSX 转换新引入的依赖。
    const result = await build({
      stdin: { contents: 'export {default} from "component";', sourcefile: 'entry.js' },
      bundle: true, write: false, jsx: 'automatic', target: 'es2020', format: 'cjs', logLevel: 'silent',
      treeShaking: false, ignoreAnnotations: true, tsconfigRaw: '{}',
      plugins: [{ name: 'fixed-modules', setup(api) {
        api.onResolve({filter:/^component$/}, args =>
          args.importer === 'entry.js' ? {path:'artifact.' + input.format,namespace:'source'} : undefined);
        api.onLoad({filter:/.*/,namespace:'source'}, () => ({contents:input.source,loader:input.format}));
        api.onResolve({ filter: /.*/ }, ({path,kind}) => {
          if (kind === 'import-statement' && Object.hasOwn(modules, path)) return { path, external: true };
          return { errors: [{ text: 'Unsupported import', detail: { code: 'UNSUPPORTED_IMPORT', package: path } }] };
        });
      }}],
    });
    // 独立保存可读组件代码，第三方固定运行库只提供白名单模块和同一份 React。
    const js = '(function (require, module) {\n(function(module, exports) {\n' + result.outputFiles[0].text +
      '\n})(module, module.exports);\nrequire("react-dom/client").createRoot(document.getElementById("root")).render(require("react").createElement(module.exports.default));\n})(name => PreviewShipModules[name], {exports:{}});\n';
    const files = { 'index.html': index, 'app.js': js, 'runtime.js': runtime, 'styles.css': css };
    const bytes = Object.values(files).reduce((sum, file) => sum + utf8.encode(file).length, 0);
    return { files, entry: 'index.html', bundleVersion, bytes };
  } catch (e) {
    const error = e.errors?.[0];
    if (error?.location?.file === 'entry.js' && error.text.includes('for import "default"')) {
      return { code:'MISSING_DEFAULT_EXPORT' };
    }
    if (error?.detail?.code === 'UNSUPPORTED_IMPORT') return { ...error.detail, ...location(error.location) };
    return error ? { code: 'TSX_SYNTAX', ...location(error.location) } : { code: 'COMPILER_UNAVAILABLE' };
  }
}
