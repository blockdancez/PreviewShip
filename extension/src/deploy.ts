import * as vscode from 'vscode';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { ApiClient } from './api-client';
import { StatusBar } from './status-bar';
import { ApiError, type PreviewDomain } from './types';
import { showApiError } from './errors';
import {
  formatPreviewDomainResetFailureMessage,
  normalizePreviewDomainSetting,
  resetPreviewDomainConfiguration,
} from './preview-domain';
import { packHtmlFile, packMarkdownFile, packPdfFile, packWorkspace } from './zipper';
import { deploymentFailure, isDeploymentTerminal } from './deployment-result';

/** 常见构建产物目录，按优先级排列 */
const BUILD_OUTPUT_DIRS = ['dist', 'build', 'out', '.output'];

interface ExecuteDeployOptions {
  activeFileOnly?: boolean;
  targetUri?: vscode.Uri;
}

type DeployKind = 'directory' | 'html' | 'markdown' | 'pdf';
type DeployableFileKind = 'html' | 'markdown' | 'pdf';

function isHtmlFile(filePath: string): boolean {
  return /\.html?$/i.test(filePath);
}

function isMarkdownFile(filePath: string): boolean {
  return /\.(md|markdown)$/i.test(filePath);
}

function isPdfFile(filePath: string): boolean {
  return /\.pdf$/i.test(filePath);
}

function getFileKind(filePath: string): DeployableFileKind | null {
  if (isHtmlFile(filePath)) return 'html';
  if (isMarkdownFile(filePath)) return 'markdown';
  if (isPdfFile(filePath)) return 'pdf';
  return null;
}

function fileKindLabel(kind: DeployableFileKind | null): string {
  if (kind === 'markdown') return 'Markdown';
  if (kind === 'pdf') return 'PDF';
  return 'HTML';
}

function getActiveDeployableDocument(): vscode.TextDocument | null {
  const activeDocument = vscode.window.activeTextEditor?.document;
  if (!activeDocument || activeDocument.isUntitled || activeDocument.uri.scheme !== 'file') {
    return null;
  }

  const activePath = activeDocument.uri.fsPath;
  if (!getFileKind(activePath)) {
    return null;
  }

  return activeDocument;
}

function getDeployableDocumentByPath(filePath: string): vscode.TextDocument | null {
  const normalized = path.resolve(filePath);
  return vscode.workspace.textDocuments.find((document) => (
    document.uri.scheme === 'file'
    && path.resolve(document.uri.fsPath) === normalized
    && !!getFileKind(document.uri.fsPath)
  )) ?? null;
}

function getDeployablePathFromUri(uri?: vscode.Uri): string | null {
  if (!uri || uri.scheme !== 'file') return null;
  return getFileKind(uri.fsPath) ? uri.fsPath : null;
}

function getActiveTabDeployablePath(): string | null {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (!input || typeof input !== 'object' || !('uri' in input)) return null;
  const uri = (input as { uri?: vscode.Uri }).uri;
  return getDeployablePathFromUri(uri);
}

function findRootDeployableFiles(workspacePath: string): string[] {
  try {
    return fs.readdirSync(workspacePath, { withFileTypes: true })
      .filter((entry) => entry.isFile() && !!getFileKind(entry.name))
      .map((entry) => path.join(workspacePath, entry.name));
  } catch {
    return [];
  }
}

async function ensureDeployableDocumentSaved(document: vscode.TextDocument): Promise<boolean> {
  if (!document.isDirty) return true;

  const action = await vscode.window.showWarningMessage(
    'The active file has unsaved changes.',
    'Save and Deploy',
    'Deploy Saved Version',
    'Cancel',
  );
  if (action === 'Cancel' || !action) return false;
  if (action === 'Deploy Saved Version') return true;

  const saved = await document.save();
  if (!saved) {
    vscode.window.showErrorMessage('Could not save the active file before deployment.');
  }
  return saved;
}

/**
 * 检测工作区中是否存在构建产物目录
 * 返回找到的目录列表
 */
function detectBuildDirs(workspacePath: string): string[] {
  return BUILD_OUTPUT_DIRS.filter((dir) => {
    const fullPath = path.join(workspacePath, dir);
    try {
      // 目录存在且包含 index.html
      return fs.statSync(fullPath).isDirectory()
        && fs.existsSync(path.join(fullPath, 'index.html'));
    } catch {
      return false;
    }
  });
}

/**
 * 检测是否为未构建的前端项目
 * 有 package.json 含 build 脚本，但没有构建产物目录
 */
function detectUnbuiltProject(workspacePath: string): { needsBuild: boolean; buildScript?: string } {
  const pkgPath = path.join(workspacePath, 'package.json');
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    const hasBuildScript = !!pkg.scripts?.build;
    if (!hasBuildScript) return { needsBuild: false };

    // 检查是否有任何构建产物目录（不要求含 index.html，只要目录存在就算构建过）
    const hasAnyOutputDir = BUILD_OUTPUT_DIRS.some((dir) => {
      try {
        return fs.statSync(path.join(workspacePath, dir)).isDirectory();
      } catch {
        return false;
      }
    });

    return { needsBuild: !hasAnyOutputDir, buildScript: pkg.scripts.build };
  } catch {
    return { needsBuild: false };
  }
}

/**
 * 检测可用的包管理器
 * 优先级：lock 文件 > 系统安装的命令
 */
function detectPackageManager(workspacePath: string): string {
  // 1. 按 lock 文件判断
  const lockFiles: [string, string][] = [
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['package-lock.json', 'npm'],
  ];
  for (const [lockFile, manager] of lockFiles) {
    if (fs.existsSync(path.join(workspacePath, lockFile))) {
      return manager;
    }
  }

  // 2. 没有 lock 文件，检测系统上安装了哪个
  for (const cmd of ['pnpm', 'yarn', 'bun', 'npm']) {
    try {
      execFileSync('which', [cmd], { stdio: 'ignore' });
      return cmd;
    } catch {
      // 未安装，继续检测下一个
    }
  }

  return 'npm'; // 最终兜底
}

/**
 * 执行构建命令并等待完成
 */
async function runBuild(workspacePath: string): Promise<boolean> {
  const pm = detectPackageManager(workspacePath);
  const buildCmd = pm === 'npm' ? 'npm run build' : `${pm} run build`;

  return await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'PreviewShip',
      cancellable: false,
    },
    async (progress) => {
      progress.report({ message: `Running ${buildCmd}...` });

      try {
        // 使用 shell 执行构建命令，继承用户环境变量
        await new Promise<void>((resolve, reject) => {
          const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
          const args = process.platform === 'win32' ? ['/c', buildCmd] : ['-c', buildCmd];

          const proc = execFile(shell, args, {
            cwd: workspacePath,
            maxBuffer: 10 * 1024 * 1024, // 10MB
            timeout: 300000, // 5 min timeout
          }, (error, stdout, stderr) => {
            if (error) {
              console.error('[PreviewShip] Build failed:', error);
              console.error('[PreviewShip] stderr:', stderr);
              reject(new Error(`Build failed: ${error.message}`));
            } else {
              console.log('[PreviewShip] Build succeeded');
              console.log('[PreviewShip] stdout:', stdout);
              resolve();
            }
          });

          // 实时输出日志到 console
          proc.stdout?.on('data', (data) => console.log('[Build]', data.toString()));
          proc.stderr?.on('data', (data) => console.error('[Build]', data.toString()));
        });

        vscode.window.showInformationMessage('Build completed');
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Build failed';
        vscode.window.showErrorMessage(msg);
        return false;
      }
    },
  );
}

/**
 * 执行部署命令的完整流程
 * 打包 → 上传 → 轮询 → 通知
 */
export async function executeDeploy(
  apiClient: ApiClient,
  statusBar: StatusBar,
  options: ExecuteDeployOptions = {},
): Promise<void> {
  // 多根工作区下优先匹配目标 URI 或活动编辑器所属的工作区文件夹，未命中时回落首个工作区文件夹
  const explicitFolder = options.targetUri
    ? vscode.workspace.getWorkspaceFolder(options.targetUri)
    : undefined;
  const activeEditorUri = vscode.window.activeTextEditor?.document?.uri;
  const activeEditorFolder = activeEditorUri
    ? vscode.workspace.getWorkspaceFolder(activeEditorUri)
    : undefined;
  const workspaceFolder = explicitFolder ?? activeEditorFolder ?? vscode.workspace.workspaceFolders?.[0];
  const workspacePath = workspaceFolder?.uri.fsPath;
  const targetFilePath = getDeployablePathFromUri(options.targetUri);
  const activeFileDocument = targetFilePath ? getDeployableDocumentByPath(targetFilePath) : getActiveDeployableDocument();
  const activeFilePath = targetFilePath ?? activeFileDocument?.uri.fsPath ?? getActiveTabDeployablePath();
  let deployKind: DeployKind = 'directory';
  let deployPath = workspacePath ?? '';

  if (options.activeFileOnly) {
    if (!activeFilePath) {
      const deployableFiles = workspacePath ? findRootDeployableFiles(workspacePath) : [];
      if (deployableFiles.length === 1) {
        deployKind = getFileKind(deployableFiles[0]) ?? 'html';
        deployPath = deployableFiles[0];
      } else {
        vscode.window.showErrorMessage('Open or select a saved HTML, Markdown, or PDF file before running this command.');
        return;
      }
    } else {
      deployKind = getFileKind(activeFilePath) ?? 'html';
      deployPath = activeFilePath;
    }
  } else if (!workspacePath) {
    if (!activeFilePath) {
      vscode.window.showErrorMessage('Please open a workspace or a saved HTML/Markdown/PDF file first.');
      return;
    }
    deployKind = getFileKind(activeFilePath) ?? 'html';
    deployPath = activeFilePath;
  } else if (activeFilePath) {
    const activeKind = fileKindLabel(getFileKind(activeFilePath));
    const action = await vscode.window.showInformationMessage(
      `Deploy active ${activeKind} file "${path.basename(activeFilePath)}" or the workspace?`,
      `Deploy ${activeKind} File`,
      'Deploy Workspace',
      'Cancel',
    );
    if (action === 'Cancel' || !action) return;
    if (action.startsWith('Deploy ') && action.endsWith(' File')) {
      deployKind = getFileKind(activeFilePath) ?? 'html';
      deployPath = activeFilePath;
    }
  } else {
    const deployableFiles = findRootDeployableFiles(workspacePath);
    const hasRootIndex = fs.existsSync(path.join(workspacePath, 'index.html'))
      || fs.existsSync(path.join(workspacePath, 'index.htm'));
    const buildDirs = detectBuildDirs(workspacePath);
    if (!hasRootIndex && buildDirs.length === 0 && deployableFiles.length === 1) {
      deployKind = getFileKind(deployableFiles[0]) ?? 'html';
      deployPath = deployableFiles[0];
    }
  }

  if (deployKind !== 'directory' && activeFileDocument) {
    const saved = await ensureDeployableDocumentSaved(activeFileDocument);
    if (!saved) return;
  }

  if (deployKind === 'directory') {
    if (!workspacePath) {
      vscode.window.showErrorMessage('Please open a workspace first');
      return;
    }

    // 2. 检测是否为未构建的前端项目
    const { needsBuild } = detectUnbuiltProject(workspacePath);
    if (needsBuild) {
      const action = await vscode.window.showWarningMessage(
        'Frontend project not built yet (no dist/build directory found)',
        'Build Now',
        'Deploy Anyway',
        'Cancel',
      );
      if (action === 'Cancel' || !action) return;
      if (action === 'Build Now') {
        const ok = await runBuild(workspacePath);
        if (!ok) return;
      }
    }

    // 4. 检测部署目录：构建产物子目录 or 整个工作区
    const buildDirs = detectBuildDirs(workspacePath);

    if (buildDirs.length > 0) {
      // 有构建产物目录 → 优先使用（即使根目录也有 index.html）
      if (buildDirs.length === 1) {
        deployPath = path.join(workspacePath, buildDirs[0]);
        console.log(`[PreviewShip] Auto-detected build output: ${buildDirs[0]}/`);
      } else {
        // 多个候选，让用户选
        const picked = await vscode.window.showQuickPick(
          buildDirs.map((d) => ({ label: `${d}/`, description: 'Build output directory' })),
          { placeHolder: 'Multiple build directories detected. Select one to deploy.' },
        );
        if (!picked) return;
        deployPath = path.join(workspacePath, picked.label.replace('/', ''));
      }
    }
    // 如果没有构建产物目录，直接部署整个工作区
  }

  // 5. 提示输入项目名
  const defaultName = deployKind !== 'directory'
    ? path.basename(deployPath, path.extname(deployPath))
    : path.basename(workspacePath ?? deployPath);
  const projectName = await vscode.window.showInputBox({
    prompt: 'Enter project name',
    value: defaultName,
    placeHolder: 'e.g. my-app',
    ignoreFocusOut: true,
    validateInput: (val) => {
      if (!val.trim()) return 'Project name cannot be empty';
      if (val.trim().length > 180) return 'Project name is too long. Use a shorter name, for example: my-html-preview.';
      return null;
    },
  });
  if (!projectName) return;

  // 5b. 绑定部署目标资源 URI，在打包前前置校验 previewship.previewDomain，非法设置值立即拦截并给出恢复入口
  const targetFileUri = vscode.Uri.file(deployPath);
  const targetWorkspaceFolder = vscode.workspace.getWorkspaceFolder(targetFileUri);
  const resourceUri = targetWorkspaceFolder?.uri ?? targetFileUri;
  const preflightConfig = vscode.workspace.getConfiguration('previewship', resourceUri);
  const scopeOptions = {
    hasWorkspaceFolder: Boolean(targetWorkspaceFolder),
    hasWorkspace: Boolean(
      vscode.workspace.workspaceFile ||
      (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0),
    ),
  };
  let previewDomain: PreviewDomain | undefined;
  try {
    previewDomain = normalizePreviewDomainSetting(preflightConfig.get<string>('previewDomain', ''));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid previewship.previewDomain setting.';
    const action = await vscode.window.showErrorMessage(msg, 'Select Preview Domain', 'Reset to Default Domain');
    if (action === 'Select Preview Domain') {
      await vscode.commands.executeCommand('previewship.selectDomain', resourceUri);
    } else if (action === 'Reset to Default Domain') {
      try {
        await resetPreviewDomainConfiguration(preflightConfig, scopeOptions);
        vscode.window.showInformationMessage('PreviewShip preview domain reset to default (auto).');
      } catch (resetErr) {
        // 重新按 resourceUri 拉取最新配置快照，避免复用旧 preflightConfig 导致部分重置状态失真
        const failureMsg = formatPreviewDomainResetFailureMessage(
          resetErr,
          () => vscode.workspace.getConfiguration('previewship', resourceUri),
          scopeOptions,
        );
        await vscode.window.showErrorMessage(failureMsg);
      }
    }
    return;
  }

  const deployDirName = deployKind !== 'directory'
    ? path.basename(deployPath)
    : deployPath === workspacePath ? 'root' : path.basename(deployPath) + '/';
  console.log(`[PreviewShip] Deploy path: ${deployPath}`);

  // 6. 执行部署（带进度条）
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: 'PreviewShip',
      cancellable: true,
    },
    async (progress, token) => {
      try {
        // 6a. 打包
        statusBar.packing();
        progress.report({ message: `Packing ${deployDirName} ...` });

        const config = vscode.workspace.getConfiguration('previewship', resourceUri);
        const excludePatterns = config.get<string[]>('excludePatterns', []);
        const zipBuffer = deployKind === 'html'
          ? await packHtmlFile(deployPath)
          : deployKind === 'markdown'
            ? await packMarkdownFile(deployPath)
            : deployKind === 'pdf'
              ? await packPdfFile(deployPath)
              : await packWorkspace(deployPath, excludePatterns);
        const sizeMb = (zipBuffer.length / 1024 / 1024).toFixed(1);

        if (token.isCancellationRequested) return;

        // 6b. 上传
        statusBar.uploading();
        progress.report({ message: `Uploading (${sizeMb}MB)...` });

        const created = await apiClient.createDeployment(projectName.trim(), zipBuffer, 'EXTENSION', previewDomain);

        if (token.isCancellationRequested) return;

        // 6c. 轮询
        statusBar.building();
        progress.report({ message: 'Preparing publish...' });

        const intervalMs = config.get<number>('pollIntervalMs', 3000);
        const timeoutMs = config.get<number>('pollTimeoutMs', 300000);
        const detail = await pollDeployment(apiClient, created.deploymentId, intervalMs, timeoutMs, token, progress);

        // 7. 结果处理
        if (detail.status === 'READY' && detail.previewUrl && (!detail.urlStatus || detail.urlStatus === 'READY')
          && detail.contentRisk?.decision !== 'HOLD') {
          statusBar.ready();
          await vscode.env.clipboard.writeText(detail.previewUrl);
          const reviewStatus = detail.contentRisk?.status;
          const action = await vscode.window.showInformationMessage(
            reviewStatus === 'PENDING' || reviewStatus === 'CHECKING' || reviewStatus === 'RETRYING'
              ? `Deployment successful! Preview URL copied (${detail.previewUrl}). Background safety check is still running.`
              : detail.contentRisk?.decision === 'UNKNOWN'
                ? `Deployment successful! Preview URL copied (${detail.previewUrl}). Background safety check is incomplete; this is not a violation finding.`
                : `Deployment successful! Preview URL copied to clipboard: ${detail.previewUrl}`,
            'Open Link',
          );
          if (action === 'Open Link') {
            vscode.env.openExternal(vscode.Uri.parse(detail.previewUrl));
          }
        } else {
          statusBar.failed();
          const failure = deploymentFailure(detail);
          const action = await vscode.window.showErrorMessage(failure.message, {
            modal: true,
            detail: failure.detail,
          }, 'Open Console', 'Copy Findings');
          if (action === 'Open Console') await vscode.env.openExternal(vscode.Uri.parse(failure.consoleUrl));
          if (action === 'Copy Findings') await vscode.env.clipboard.writeText(`${failure.message}\n\n${failure.detail}`);
        }
      } catch (err) {
        statusBar.failed();
        console.error('[PreviewShip] Deploy failed:', err);
        if (err instanceof ApiError) {
          // 必须 await，确保 403 重置流程内的异步结果被完整捕获，杜绝未处理 Promise rejection
          await showApiError(err, resourceUri);
        } else {
          const msg = err instanceof Error ? err.message : 'An unknown error occurred during deployment';
          await vscode.window.showErrorMessage(msg);
        }
      }
    },
  );
}

/**
 * 轮询部署状态直到终态、超时或取消
 */
async function pollDeployment(
  apiClient: ApiClient,
  deploymentId: number,
  intervalMs: number,
  timeoutMs: number,
  token: vscode.CancellationToken,
  progress: vscode.Progress<{ message: string }>,
) {
  const deadline = Date.now() + timeoutMs;
  let attempt = 0;

  while (Date.now() < deadline) {
    if (token.isCancellationRequested) {
      throw new Error('Deployment wait canceled');
    }

    attempt++;
    try {
      const detail = await apiClient.getDeployment(deploymentId);
      console.log(`[PreviewShip] Poll #${attempt}: deploymentId=${deploymentId}, status=${detail.status}`);

      if (isDeploymentTerminal(detail.status)) {
        return detail;
      }

      progress.report({
        message: detail.status === 'BUILDING' ? 'Preparing publish...' : 'Queued...',
      });
    } catch (err) {
      console.error(`[PreviewShip] Poll #${attempt} failed:`, err);
      // 轮询失败不立即退出，继续重试
      progress.report({ message: 'Checking status...' });
    }

    // 等待间隔，支持取消
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, intervalMs);
      const disposable = token.onCancellationRequested(() => {
        clearTimeout(timer);
        disposable.dispose();
        resolve();
      });
    });
  }

  throw new Error('Deployment timed out (over 5 minutes). Please check the console for details.');
}
