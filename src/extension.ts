import * as vscode from 'vscode';
import { RedmineClient } from './redmineClient';
import { PanelProvider } from './panelProvider';
import { StatusBar } from './statusBar';
import { buildState } from './state';
import { detectBranch } from './git';
import { runLogTimeQuickPick } from './quickPick';
import { StatePayload, WebviewToExt } from './protocol';

const SECRET_KEY = 'redmineTime.apiKey';

export function activate(context: vscode.ExtensionContext): void {
  const client = new RedmineClient(() => Promise.resolve(context.secrets.get(SECRET_KEY)));
  const statusBar = new StatusBar();
  context.subscriptions.push(statusBar);

  let panel: PanelProvider | null = null;

  // 状態の正はextension側が持つ。ステータスバーとWebviewはこの関数の結果を
  // 都度受け取るだけ（IMPLEMENTATION_PLAN (1).md「方針判断」）。
  async function refreshAll(): Promise<StatePayload | null> {
    try {
      const branch = await detectBranch();
      const state = await buildState(client, branch);
      statusBar.update(state);
      panel?.pushState(state);
      return state;
    } catch (e) {
      statusBar.showUnavailable();
      panel?.pushError(e instanceof Error ? e.message : String(e));
      return null;
    }
  }

  async function handleWebviewMessage(msg: WebviewToExt): Promise<void> {
    switch (msg.type) {
      case 'ready':
      case 'refresh':
        await refreshAll();
        break;
      case 'lookupIssue': {
        try {
          const issue = await client.getIssue(msg.issueId);
          panel?.pushLookupResult(msg.issueId, { ok: true, issue });
        } catch (e) {
          panel?.pushLookupResult(msg.issueId, {
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          });
        }
        break;
      }
      case 'submit': {
        const { issueId, hours, activityId, comments } = msg.payload;
        if (!(hours > 0 && hours <= 24)) {
          panel?.pushSubmitResult({ ok: false, error: '時間の形式が正しくありません' });
          break;
        }
        if (!Number.isFinite(activityId)) {
          panel?.pushSubmitResult({ ok: false, error: '作業分類を選択してください' });
          break;
        }
        try {
          await client.createTimeEntry({ issueId, hours, activityId, comments: comments.slice(0, 255) });
          const state = await refreshAll();
          panel?.pushSubmitResult({ ok: true, newTotal: state?.todayTotal ?? hours });
        } catch (e) {
          panel?.pushSubmitResult({ ok: false, error: e instanceof Error ? e.message : String(e) });
        }
        break;
      }
    }
  }

  panel = new PanelProvider(context.extensionUri, handleWebviewMessage);
  context.subscriptions.push(vscode.window.registerWebviewViewProvider(PanelProvider.viewId, panel));

  context.subscriptions.push(
    vscode.commands.registerCommand('redmineTime.setApiKey', async () => {
      const value = await vscode.window.showInputBox({
        title: 'Redmine APIキーを設定',
        prompt: 'Redmineの「マイアカウント > APIアクセスキー」から取得したキーを入力してください（空で削除）',
        password: true,
        ignoreFocusOut: true,
      });
      if (value === undefined) return;
      if (!value.trim()) {
        await context.secrets.delete(SECRET_KEY);
        void vscode.window.showInformationMessage('Redmine APIキーを削除しました');
      } else {
        await context.secrets.store(SECRET_KEY, value.trim());
        void vscode.window.showInformationMessage('Redmine APIキーを保存しました');
      }
      await refreshAll();
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('redmineTime.logTime', () => runLogTimeQuickPick(client, refreshAll)),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('redmineTime.statusBarClick', async () => {
      if (!(await client.isConfigured())) {
        await vscode.commands.executeCommand('redmineTime.setApiKey');
        return;
      }
      const clickAction = vscode.workspace.getConfiguration('redmineTime').get<string>('clickAction', 'panel');
      if (clickAction === 'quickPick') {
        await vscode.commands.executeCommand('redmineTime.logTime');
        return;
      }
      try {
        await vscode.commands.executeCommand(`${PanelProvider.viewId}.focus`);
      } catch {
        await vscode.commands.executeCommand('workbench.view.extension.arbeitszeit');
      }
    }),
  );
  statusBar.setCommand('redmineTime.statusBarClick');

  // ポーリングなし。更新は起動時・記録直後・フォーカス復帰時のみ（README「機能」）。
  context.subscriptions.push(
    vscode.window.onDidChangeWindowState((e) => {
      if (e.focused) void refreshAll();
    }),
  );

  void refreshAll();
}

export function deactivate(): void {}
