import * as vscode from 'vscode';
import { renderHtml } from './webviewHtml';
import { ExtToWebview, IssueDto, StatePayload, WebviewToExt } from './protocol';

/**
 * サイドバーの常設Webview。状態の正はextension側が持ち、Webviewは表示のみ
 * （IMPLEMENTATION_PLAN (1).md「方針判断」）。retainContextWhenHidden は使わず、
 * 表示のたびにWebview側から `ready` を受けて `state` を全量再送する。
 */
export class PanelProvider implements vscode.WebviewViewProvider {
  static readonly viewId = 'redmineTime.panel';

  private view: vscode.WebviewView | null = null;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly handleMessage: (msg: WebviewToExt) => void | Promise<void>,
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media')],
    };
    webviewView.webview.html = renderHtml(webviewView.webview, this.extensionUri);
    webviewView.webview.onDidReceiveMessage((msg: WebviewToExt) => this.handleMessage(msg));
    webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible) void this.handleMessage({ type: 'ready' });
    });
    webviewView.onDidDispose(() => {
      if (this.view === webviewView) this.view = null;
    });
  }

  private post(msg: ExtToWebview): void {
    void this.view?.webview.postMessage(msg);
  }

  pushState(payload: StatePayload): void {
    this.post({ type: 'state', payload });
  }

  pushError(message: string): void {
    this.post({ type: 'error', message });
  }

  pushLookupResult(issueId: number, result: { ok: true; issue: IssueDto } | { ok: false; error: string }): void {
    this.post({ type: 'lookupResult', issueId, result });
  }

  pushSubmitResult(result: { ok: true; newTotal: number } | { ok: false; error: string }): void {
    this.post({ type: 'submitResult', result });
  }
}
