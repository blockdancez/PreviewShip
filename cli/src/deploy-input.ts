import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DeployOptions } from './types.js';
import { ApiError } from './types.js';
import { packDirectory, packHtmlFile, packMarkdownFile, packPdfFile, packStaticText, hasPdfSignature, DEFAULT_EXCLUDE_PATTERNS } from './zipper.js';
import type { ArtifactInput, ArtifactBundle, ArtifactDiagnostic } from '../artifact/index.js';

const sourceLimit = 1024 * 1024;
const outputDirs = ['dist', 'build', 'out', '.output/public'];

function fail(code: string, message: string): never {
  throw new ApiError(400, code, message);
}

function staticEntry(dir: string): boolean {
  if (!fs.lstatSync(dir, {throwIfNoEntry:false})?.isDirectory()) return false;
  const names = fs.readdirSync(dir, {withFileTypes:true})
    .filter(entry => entry.isFile() && !entry.name.startsWith('.')).map(entry => entry.name.toLowerCase());
  return names.some(name => /^index\.(html?|md|markdown)$/.test(name))
    || names.filter(name => /\.html?$/.test(name)).length === 1;
}

function detectOutput(cwd: string): string {
  const root = fs.realpathSync(cwd);
  const found = outputDirs.filter(dir => {
    const candidate = path.join(root, dir);
    if (!fs.existsSync(candidate)) return false;
    if (fs.realpathSync(candidate) !== candidate) fail('INVALID_PATH', 'Build output must not be a symbolic link.');
    return staticEntry(candidate);
  });
  if (found.length) {
    if (found.length > 1) process.stderr.write(`Selected ${found[0]} from ${found.join(', ')}. Use previewship deploy <path> to choose another output.\n`);
    return path.join(root, found[0]);
  }
  // 省略路径时只允许明确的静态根，开发工程须先导出静态文件。
  const sourceTree = fs.readdirSync(root).some(name =>
    ['package.json', 'src', 'node_modules'].includes(name) || /\.(tsx?|jsx|vue|svelte|astro)$/.test(name));
  if (!sourceTree && staticEntry(root)) return root;
  return fail('MISSING_ENTRY_FILE', 'Export your static site first, then run previewship deploy <output-directory>.');
}

async function packComponent(input: ArtifactInput) {
  if (Buffer.byteLength(input.source) > sourceLimit) fail('INPUT_TOO_LARGE', 'Single components are limited to 1 MiB.');
  // 编译器随两种本地包一同分发，普通 HTML/Markdown 上传无需加载 WASM。
  const url = new URL('./artifact/node.mjs', import.meta.url);
  const { bundleArtifact } = await import(url.href) as {
    bundleArtifact(input: ArtifactInput): Promise<ArtifactBundle | ArtifactDiagnostic>
  };
  const result = await bundleArtifact(input);
  if ('code' in result) {
    const messages = {
      TSX_SYNTAX: 'Check the JSX or TypeScript syntax.',
      MISSING_DEFAULT_EXPORT: 'Export the component as the default export.',
      UNSUPPORTED_IMPORT: 'Use a bundled dependency or deploy an existing static build.',
      INPUT_TOO_LARGE: 'Single components are limited to 1 MiB.',
      COMPILER_UNAVAILABLE: 'The local compiler is unavailable. Retry or deploy an existing static build.'
    };
    throw new ApiError(400, result.code, messages[result.code], { ...result });
  }
  return packStaticText(result.files);
}

export async function prepareDeployment(options: DeployOptions) {
  let projectName: string;
  let deployPath: string;
  let pack: () => Promise<{ buffer: Buffer; fileCount: number }>;
  if (options.inline) {
    if (options.path !== undefined) fail('INVALID_INPUT', 'Choose one content input or local path.');
    const { format, source } = options.inline;
    if (!['tsx', 'html', 'markdown'].includes(format) || typeof source !== 'string') fail('INVALID_INPUT', 'Choose HTML, Markdown or TSX content.');
    if (!source.trim()) fail('INVALID_INPUT', 'Inline content is empty.');
    if (Buffer.byteLength(source) > 2 * 1024 * 1024) fail('INPUT_TOO_LARGE', 'Inline content exceeds 2 MiB.');
    projectName = options.projectName || 'inline-' + randomUUID();
    deployPath = 'inline\0' + process.cwd();
    pack = () => format === 'tsx' ? packComponent({format, source})
      : packStaticText({[format === 'html' ? 'index.html' : 'index.md']:source});
  } else {
    deployPath = options.path === undefined ? detectOutput(process.cwd()) : path.resolve(options.path);
    const cwd = fs.realpathSync(process.cwd());
    const withinWorkspace = deployPath.startsWith(cwd + path.sep);
    if (withinWorkspace && fs.existsSync(deployPath) && fs.realpathSync(deployPath) !== deployPath) {
      fail('INVALID_PATH', 'Select a path without symbolic links.');
    }
    if (deployPath.split(path.sep).some(part => ['.git', '.ssh', '.aws', '.kube', '.gnupg'].includes(part))) {
      fail('INVALID_PATH', 'Select a public static file or directory.');
    }
    const stat = fs.lstatSync(deployPath, {throwIfNoEntry:false});
    if (!stat || stat.isSymbolicLink()) fail('INVALID_PATH', 'Select an existing local file or directory without symbolic links.');
    const ext = path.extname(deployPath).toLowerCase();
    projectName = options.projectName || (options.path === undefined ? path.basename(process.cwd()) : path.basename(deployPath, path.extname(deployPath)));
    if (stat.isDirectory()) {
      pack = () => packDirectory(deployPath, [...DEFAULT_EXCLUDE_PATTERNS, ...(options.excludePatterns || [])]);
    } else if (!stat.isFile() || path.basename(deployPath).startsWith('.')) {
      return fail('INVALID_PATH', 'Select a public static file.');
    } else if (/^\.html?$/.test(ext)) pack = () => packHtmlFile(deployPath);
    else if (ext === '.md' || ext === '.markdown') pack = () => packMarkdownFile(deployPath);
    else if (ext === '.pdf') {
      if (!hasPdfSignature(deployPath)) fail('INVALID_PDF_FILE', 'PDF file is invalid or corrupted.');
      pack = () => packPdfFile(deployPath);
    } else if (ext === '.tsx' || ext === '.jsx') {
      if (stat.size > sourceLimit) fail('INPUT_TOO_LARGE', 'Single components are limited to 1 MiB.');
      pack = () => packComponent({format:ext === '.tsx' ? 'tsx' : 'jsx', source:fs.readFileSync(deployPath,'utf8')});
    } else return fail('INVALID_PATH', 'Select a static directory or an HTML, Markdown, PDF, JSX or TSX file.');
  }
  projectName = projectName.trim();
  if (!projectName || projectName.length > 180) fail('INVALID_PROJECT_NAME', 'Project name must contain 1 to 180 characters.');
  // 自动识别只改变打包目录；沿用旧版以当前目录建立的游客会话。
  const sessionPath = !options.inline && options.path === undefined ? process.cwd() : deployPath;
  return { deployPath: sessionPath, projectName, ...await pack() };
}
