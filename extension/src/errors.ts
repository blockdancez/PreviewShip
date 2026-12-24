import * as vscode from 'vscode';
import { ApiError } from './types';
import { presentApiError } from './error-actions';

/** 解析错误恢复应绑定的目标资源 URI（优先部署目标资源，其次活动编辑器所属文件夹，其次单根工作区） */
function resolveErrorResourceUri(resourceUri?: vscode.Uri): vscode.Uri | undefined {
  if (resourceUri) {
    return vscode.workspace.getWorkspaceFolder(resourceUri)?.uri ?? resourceUri;
  }
  const activeUri = vscode.window.activeTextEditor?.document?.uri;
  if (activeUri) {
    const activeFolder = vscode.workspace.getWorkspaceFolder(activeUri);
    if (activeFolder) {
      return activeFolder.uri;
    }
  }
  if (vscode.workspace.workspaceFolders?.length === 1) {
    return vscode.workspace.workspaceFolders[0].uri;
  }
  return undefined;
}

/**
 * 展示 API 错误，根据错误类型提供不同的交互操作
 */
export async function showApiError(err: ApiError, resourceUri?: vscode.Uri): Promise<void> {
  const effectiveUri = resolveErrorResourceUri(resourceUri);
  const hasWorkspaceFolder = Boolean(effectiveUri && vscode.workspace.getWorkspaceFolder(effectiveUri));
  const hasWorkspace = Boolean(
    vscode.workspace.workspaceFile ||
    (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0),
  );

  await presentApiError(err, {
    showErrorMessage: (message, ...items) => vscode.window.showErrorMessage(message, ...items),
    showWarningMessage: (message, ...items) => vscode.window.showWarningMessage(message, ...items),
    showInformationMessage: (message, ...items) => vscode.window.showInformationMessage(message, ...items),
    executeCommand: (command, ...rest) => vscode.commands.executeCommand(command, ...rest),
    openExternalUrl: (url) => vscode.env.openExternal(vscode.Uri.parse(url)),
    getConfig: () => vscode.workspace.getConfiguration('previewship', effectiveUri),
    scopeOptions: { hasWorkspaceFolder, hasWorkspace },
  });
}

/**
 * 展示网络错误
 */
export function showNetworkError(): void {
  vscode.window.showErrorMessage('Network connection failed. Please check your network and PreviewShip server URL.');
}
