import * as vscode from 'vscode';
import { RedmineClient } from './redmineClient';
import { buildState } from './state';
import { detectBranch } from './git';
import { formatHours, validHours } from './time';
import { IssueDto } from './protocol';

const SOURCE_LABEL: Record<string, string> = {
  branch: 'ブランチから検出',
  assigned: '担当中',
  recent: '最近の記録',
};

type PickItem = vscode.QuickPickItem & { issue?: IssueDto; direct?: boolean };

export async function runLogTimeQuickPick(
  client: RedmineClient,
  onRecorded: () => Promise<unknown>,
): Promise<void> {
  if (!(await client.isConfigured())) {
    const choice = await vscode.window.showWarningMessage(
      'Redmineが未設定です。APIキーとURLを設定してください。',
      'APIキーを設定',
    );
    if (choice) await vscode.commands.executeCommand('redmineTime.setApiKey');
    return;
  }

  let state;
  try {
    const branch = await detectBranch();
    state = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: 'Redmine: チケットを取得中…' },
      () => buildState(client, branch),
    );
  } catch (e) {
    vscode.window.showErrorMessage(e instanceof Error ? e.message : String(e));
    return;
  }

  const items: PickItem[] = [];
  let lastSource: string | null = null;
  for (const c of state.candidates) {
    if (c.source !== lastSource) {
      items.push({ label: SOURCE_LABEL[c.source] ?? c.source, kind: vscode.QuickPickItemKind.Separator });
      lastSource = c.source;
    }
    items.push({ label: `#${c.issue.id} ${c.issue.subject}`, description: c.issue.project, issue: c.issue });
  }
  items.push({ label: '', kind: vscode.QuickPickItemKind.Separator });
  items.push({ label: '$(search) 番号で指定…', direct: true });

  const picked = await vscode.window.showQuickPick(items, {
    title: `Redmine: 工数を記録（今日 ${formatHours(state.todayTotal)} / ${formatHours(state.targetHours)} h）`,
    placeHolder: 'チケットを選択',
    matchOnDescription: true,
  });
  if (!picked) return;

  let issue = picked.issue;
  if (picked.direct) {
    issue = await pickIssueByNumber(client);
  }
  if (!issue) return;

  const timeInput = await vscode.window.showInputBox({
    title: `#${issue.id} ${issue.subject}`,
    prompt: '時間を入力',
    placeHolder: '1.5 / 1:30 / 45m',
    validateInput: (v) => {
      if (!v.trim()) return '時間を入力してください';
      return validHours(v) ? undefined : '形式: 1.5 / 1:30 / 45m';
    },
  });
  if (timeInput === undefined) return;
  const hours = validHours(timeInput);
  if (hours === null) return;

  const cfg = vscode.workspace.getConfiguration('redmineTime');
  const defaultActivityId = cfg.get<number | null>('defaultActivityId', null);
  // 設定値が activities に存在する場合のみスキップ。不正IDや空一覧は選択へ落とす。
  const knownDefault =
    defaultActivityId != null && state.activities.some((a) => a.id === defaultActivityId)
      ? defaultActivityId
      : undefined;
  let activityId: number | undefined = knownDefault;
  if (activityId == null) {
    if (!state.activities.length) {
      vscode.window.showErrorMessage(
        '作業分類が取得できませんでした。Redmine側で時間管理モジュールと作業分類を確認してください。',
      );
      return;
    }
    const activityPick = await vscode.window.showQuickPick(
      state.activities.map((a) => ({ label: a.name, id: a.id, picked: a.isDefault })),
      { title: '作業分類を選択', placeHolder: '作業分類' },
    );
    if (!activityPick) return;
    activityId = activityPick.id;
  }

  const comment = await vscode.window.showInputBox({
    title: 'コメント（任意）',
    prompt: '255文字まで',
    validateInput: (v) => (v.length > 255 ? '255文字以内で入力してください' : undefined),
  });
  if (comment === undefined) return;

  try {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: 'Redmine: 記録中…' },
      () =>
        client.createTimeEntry({
          issueId: issue!.id,
          hours,
          activityId: activityId!,
          comments: comment.slice(0, 255),
        }),
    );
  } catch (e) {
    vscode.window.showErrorMessage(e instanceof Error ? e.message : String(e));
    return;
  }

  await onRecorded();
}

async function pickIssueByNumber(client: RedmineClient): Promise<IssueDto | undefined> {
  const raw = await vscode.window.showInputBox({
    title: 'チケット番号',
    prompt: '#1234 の 1234 の部分を入力してください',
    placeHolder: '1234',
    validateInput: (v) => (/^\d+$/.test(v.trim()) ? undefined : '数字で入力してください'),
  });
  if (!raw) return undefined;
  try {
    return await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: 'Redmine: チケットを取得中…' },
      () => client.getIssue(Number(raw.trim())),
    );
  } catch (e) {
    vscode.window.showErrorMessage(e instanceof Error ? e.message : String(e));
    return undefined;
  }
}
