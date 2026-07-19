import * as vscode from 'vscode';
import { BranchInfo } from './git';
import { RedmineClient, RedmineError } from './redmineClient';
import { ActivityDto, Candidate, IssueDto, StatePayload, TodayEntryDto } from './protocol';

const ASSIGNED_LIMIT = 5;
const RECENT_LIMIT = 5;

/**
 * 状態の正はextension側が持つ（IMPLEMENTATION_PLAN (1).md「方針判断」）。
 * QuickPickフローとWebviewパネルは両方ともこの関数のスナップショットを使う。
 */
export async function buildState(client: RedmineClient, branch: BranchInfo): Promise<StatePayload> {
  if (!(await client.isConfigured())) {
    throw new RedmineError(
      'Redmineが未設定です。コマンド「Redmine: APIキーを設定」と設定 redmineTime.url を確認してください。',
    );
  }

  const cfg = vscode.workspace.getConfiguration('redmineTime');
  const targetHours = cfg.get<number>('dailyTargetHours', 8);
  const defaultActivityId = cfg.get<number | null>('defaultActivityId', null);
  const redmineUrl = cfg.get<string>('url', '').trim().replace(/\/+$/, '');

  const issueCache = new Map<number, IssueDto | null>();
  const resolveIssue = async (id: number): Promise<IssueDto | null> => {
    if (issueCache.has(id)) return issueCache.get(id) ?? null;
    const issue = await client.getIssue(id).catch(() => null);
    issueCache.set(id, issue);
    return issue;
  };

  const [assigned, recentIds, today, activitiesRaw] = await Promise.all([
    client.getAssignedIssues(ASSIGNED_LIMIT).catch(() => [] as IssueDto[]),
    client.getRecentIssueIds().catch(() => [] as number[]),
    client.getTodayEntries().catch(() => ({ entries: [], total: 0 })),
    client.getActivities().catch(() => [] as ActivityDto[]),
  ]);
  for (const issue of assigned) issueCache.set(issue.id, issue);

  const candidates: Candidate[] = [];
  const used = new Set<number>();

  if (branch.issueId != null) {
    const issue = await resolveIssue(branch.issueId);
    if (issue) {
      candidates.push({ issue, source: 'branch' });
      used.add(issue.id);
    }
  }
  for (const issue of assigned) {
    if (used.has(issue.id)) continue;
    candidates.push({ issue, source: 'assigned' });
    used.add(issue.id);
  }
  let recentAdded = 0;
  for (const id of recentIds) {
    if (recentAdded >= RECENT_LIMIT) break;
    if (used.has(id)) continue;
    const issue = await resolveIssue(id);
    if (!issue) continue;
    candidates.push({ issue, source: 'recent' });
    used.add(id);
    recentAdded++;
  }

  const todayEntries: TodayEntryDto[] = [];
  for (const e of today.entries) {
    const issue = e.issueId ? await resolveIssue(e.issueId) : null;
    todayEntries.push({
      id: e.id,
      issueId: e.issueId,
      issueSubject: issue?.subject ?? `#${e.issueId}`,
      activityName: e.activityName,
      hours: e.hours,
      comments: e.comments,
    });
  }

  // redmineTime.defaultActivityId が設定されていれば、Redmine側のデフォルトより優先する。
  const activities: ActivityDto[] =
    defaultActivityId != null && activitiesRaw.some((a) => a.id === defaultActivityId)
      ? activitiesRaw.map((a) => ({ ...a, isDefault: a.id === defaultActivityId }))
      : activitiesRaw;

  return {
    todayTotal: today.total,
    targetHours,
    branch: branch.name,
    redmineUrl,
    candidates,
    todayEntries,
    activities,
  };
}
