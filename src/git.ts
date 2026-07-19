import * as vscode from 'vscode';

export interface BranchInfo {
  name: string | null;
  issueId: number | null;
}

/** Redmineのチケット番号らしき数字列をブランチ名から抜き出す（例: feature/4821-rate-limit → 4821）。 */
function extractIssueId(branchName: string): number | null {
  const m = branchName.match(/(\d{2,6})/);
  return m ? Number(m[1]) : null;
}

export async function detectBranch(): Promise<BranchInfo> {
  try {
    const gitExt = vscode.extensions.getExtension('vscode.git');
    if (!gitExt) return { name: null, issueId: null };
    const gitApi = (gitExt.isActive ? gitExt.exports : await gitExt.activate()).getAPI(1);
    const repo = gitApi.repositories[0];
    const name: string | undefined = repo?.state?.HEAD?.name;
    if (!name) return { name: null, issueId: null };
    return { name, issueId: extractIssueId(name) };
  } catch {
    return { name: null, issueId: null };
  }
}
