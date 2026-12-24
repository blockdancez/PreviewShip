import * as vscode from 'vscode';
import { ApiClient } from './api-client';
import { StatusBar } from './status-bar';
import { ApiError } from './types';
import { showApiError } from './errors';
import { executeDeploy } from './deploy';
import { formatUsageMessage } from './usage-format';
import {
  applyPreviewDomainSelection,
  buildDomainQuickPickItems,
  formatEffectivePreviewDomainValue,
} from './preview-domain';

/** 通用错误处理：所有命令共用（显式 await showApiError，防止异步恢复流程泄漏 unhandledRejection） */
async function handleError(err: unknown, resourceUri?: vscode.Uri): Promise<void> {
  console.error('[PreviewShip]', err);
  try {
    if (err instanceof ApiError) {
      await showApiError(err, resourceUri);
    } else {
      const msg = err instanceof Error ? err.message : String(err);
      // 网络相关错误关键词判断（instanceof 在 esbuild 打包后可能不可靠）
      if (msg.includes('fetch') || msg.includes('ECONNREFUSED') || msg.includes('ENOTFOUND') || msg.includes('network') || msg.includes('abort')) {
        await vscode.window.showErrorMessage(`Network connection failed: ${msg}. Please check previewship.serverUrl and your network.`);
      } else {
        await vscode.window.showErrorMessage(`Operation failed: ${msg}`);
      }
    }
  } catch (displayErr) {
    console.error('[PreviewShip] Failed to present error dialog:', displayErr);
  }
}

/**
 * 解析 previewship.selectDomain 命令对应的目标资源 URI（适配单根与多根工作区，保持单次 QuickPick 体验）：
 * 1. 显式传入 resourceUri 时优先定位其所属 WorkspaceFolder；
 * 2. 否则定位当前活动编辑器所属 WorkspaceFolder；
 * 3. 单根工作区定位唯一文件夹；
 * 4. 多根工作区无显式目标与活动编辑器时，若恰有唯一文件夹配置了 folder 级 previewDomain 则定位该文件夹，否则留空作用于 Workspace/Global。
 */
function resolveSelectDomainResourceUri(resourceUri?: vscode.Uri): vscode.Uri | undefined {
  if (resourceUri && typeof resourceUri.fsPath === 'string') {
    return vscode.workspace.getWorkspaceFolder(resourceUri)?.uri ?? resourceUri;
  }
  const activeUri = vscode.window.activeTextEditor?.document?.uri;
  if (activeUri) {
    const activeFolder = vscode.workspace.getWorkspaceFolder(activeUri);
    if (activeFolder) {
      return activeFolder.uri;
    }
  }
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return undefined;
  }
  if (folders.length === 1) {
    return folders[0].uri;
  }
  const foldersWithOverride = folders.filter((folder) => {
    const inspected = vscode.workspace.getConfiguration('previewship', folder.uri).inspect<string>('previewDomain');
    return inspected?.workspaceFolderValue !== undefined;
  });
  return foldersWithOverride.length === 1 ? foldersWithOverride[0].uri : undefined;
}

export function activate(context: vscode.ExtensionContext) {
  console.log('[PreviewShip] Extension activated');

  const statusBar = new StatusBar();
  context.subscriptions.push(statusBar);

  // API Key 存取
  const getApiKey = () => Promise.resolve(context.secrets.get('previewship.apiKey'));
  const setApiKey = (key: string) => Promise.resolve(context.secrets.store('previewship.apiKey', key));

  // 首次安装欢迎引导
  const isFirstTime = !context.globalState.get<boolean>('previewship.welcomed');
  if (isFirstTime) {
    context.globalState.update('previewship.welcomed', true);
    getApiKey().then((key) => {
      if (key) return; // 已有 Key，无需引导
      vscode.window
        .showInformationMessage(
          'Welcome to PreviewShip! Set up your API Key to start deploying.',
          'Get Free API Key',
          'I Have a Key',
        )
        .then((action) => {
          if (action === 'Get Free API Key') {
            vscode.env.openExternal(vscode.Uri.parse('https://previewship.com/register'));
          } else if (action === 'I Have a Key') {
            vscode.commands.executeCommand('previewship.setApiKey');
          }
        });
    });
  }

  // 配置读取
  const getServerUrl = () =>
    vscode.workspace.getConfiguration('previewship').get<string>('serverUrl', 'https://api.previewship.com');

  const apiClient = new ApiClient(getServerUrl, getApiKey);

  const ensureApiKey = async (): Promise<boolean> => {
    const key = await getApiKey();
    if (key) return true;

    const action = await vscode.window.showWarningMessage(
      'Please set your API Key first',
      'Set API Key',
    );
    if (action === 'Set API Key') {
      vscode.commands.executeCommand('previewship.setApiKey');
    }
    return false;
  };

  // Command 1: Set API Key
  context.subscriptions.push(
    vscode.commands.registerCommand('previewship.setApiKey', async () => {
      const key = await vscode.window.showInputBox({
        prompt: 'Enter your PreviewShip API Key',
        placeHolder: 'ps_live_...',
        password: true,
        ignoreFocusOut: true,
        validateInput: (val) => {
          if (!val.startsWith('ps_live_')) return 'API Key should start with ps_live_';
          if (val.length < 20) return 'Invalid API Key format';
          return null;
        },
      });
      if (key) {
        await setApiKey(key);
        vscode.window.showInformationMessage('API Key saved');
      }
    }),
  );

  // Command 2: Deploy current workspace
  context.subscriptions.push(
    vscode.commands.registerCommand('previewship.deploy', async (uri?: vscode.Uri) => {
      if (!await ensureApiKey()) return;
      await executeDeploy(apiClient, statusBar, { targetUri: uri });
    }),
  );

  // Command 3: Deploy active HTML/Markdown/PDF file
  context.subscriptions.push(
    vscode.commands.registerCommand('previewship.deployActiveHtml', async (uri?: vscode.Uri) => {
      if (!await ensureApiKey()) return;
      await executeDeploy(apiClient, statusBar, { activeFileOnly: true, targetUri: uri });
    }),
  );

  // Command 4: Show usage
  context.subscriptions.push(
    vscode.commands.registerCommand('previewship.showUsage', async () => {
      if (!await ensureApiKey()) return;
      try {
        const serverUrl = getServerUrl();
        console.log(`[PreviewShip] Fetching usage: ${serverUrl}/v1/usage`);
        const usage = await apiClient.getUsage();
        vscode.window.showInformationMessage(formatUsageMessage(usage));
      } catch (err) {
        await handleError(err);
      }
    }),
  );

  // Command 5: Select Preview Domain（独立切换配置，不打断常规一键部署，完整支持多根工作区 resource 作用域）
  context.subscriptions.push(
    vscode.commands.registerCommand('previewship.selectDomain', async (resourceUri?: vscode.Uri) => {
      const targetUri = resolveSelectDomainResourceUri(resourceUri);
      const config = vscode.workspace.getConfiguration('previewship', targetUri);
      const current = config.get<string>('previewDomain', '');
      const items = buildDomainQuickPickItems(current);
      const picked = await vscode.window.showQuickPick(items, {
        title: 'PreviewShip: Select Preview Domain',
        placeHolder: 'Choose default preview domain for future deployments',
      });
      if (!picked) return;

      const scopeOptions = {
        hasWorkspaceFolder: Boolean(targetUri && vscode.workspace.getWorkspaceFolder(targetUri)),
        hasWorkspace: Boolean(
          vscode.workspace.workspaceFile ||
          (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0),
        ),
      };

      try {
        await applyPreviewDomainSelection(config, picked.value, scopeOptions);
        const label = picked.value || 'Auto (keep existing project domain)';
        await vscode.window.showInformationMessage(`PreviewShip preview domain set to: ${label}`);
      } catch (writeErr) {
        const detail = writeErr instanceof Error ? writeErr.message : String(writeErr);
        // 重新按 targetUri 拉取最新配置快照，准确呈现当前生效值
        const effectiveDesc = formatEffectivePreviewDomainValue(
          vscode.workspace.getConfiguration('previewship', targetUri).get<unknown>('previewDomain', ''),
        );
        await vscode.window.showErrorMessage(
          `Failed to update PreviewShip preview domain (${detail}). Effective previewDomain for this target is ${effectiveDesc} — please update it manually in Settings.`,
        );
      }
    }),
  );

  // 初始化状态栏
  statusBar.idle();
}

export function deactivate() {}
