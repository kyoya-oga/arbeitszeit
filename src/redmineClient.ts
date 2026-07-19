import * as vscode from 'vscode';
import { ActivityDto, IssueDto } from './protocol';
import { todayLocalIso } from './time';

export class RedmineError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

interface RedmineIssueApi {
  id: number;
  subject: string;
  project: { id: number; name: string };
}

export interface RawTodayEntry {
  id: number;
  issueId: number;
  activityName: string;
  hours: number;
  comments: string;
}

export class RedmineClient {
  constructor(private readonly getApiKey: () => Promise<string | undefined>) {}

  private baseUrl(): string {
    const url = vscode.workspace.getConfiguration('redmineTime').get<string>('url', '');
    return (url || '').trim().replace(/\/+$/, '');
  }

  async isConfigured(): Promise<boolean> {
    const key = await this.getApiKey();
    return !!this.baseUrl() && !!key;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const base = this.baseUrl();
    if (!base) {
      throw new RedmineError('Redmine URLが未設定です（設定 redmineTime.url を確認してください）');
    }
    const key = await this.getApiKey();
    if (!key) {
      throw new RedmineError('APIキーが未設定です（コマンド「Redmine: APIキーを設定」を実行してください）');
    }

    let res: Response;
    try {
      res = await fetch(base + path, {
        ...init,
        headers: {
          'X-Redmine-API-Key': key,
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
      });
    } catch {
      throw new RedmineError('Redmineサーバーに接続できません。URL・ネットワーク・証明書を確認してください。');
    }

    if (!res.ok) {
      let detail = '';
      try {
        const body: unknown = await res.json();
        const errors = (body as { errors?: unknown } | null)?.errors;
        if (Array.isArray(errors)) detail = errors.join(', ');
      } catch {
        // レスポンスボディがJSONでない場合は無視する
      }
      if (res.status === 401 || res.status === 403) {
        throw new RedmineError('認証に失敗しました。APIキーを確認してください。', res.status);
      }
      if (res.status === 404) {
        throw new RedmineError('チケットが見つかりません、または権限がありません。', res.status);
      }
      throw new RedmineError(detail || `Redmine APIエラー（HTTP ${res.status}）`, res.status);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  async getIssue(id: number): Promise<IssueDto> {
    const data = await this.request<{ issue: RedmineIssueApi }>(`/issues/${id}.json`);
    return { id: data.issue.id, subject: data.issue.subject, project: data.issue.project.name };
  }

  async getAssignedIssues(limit = 5): Promise<IssueDto[]> {
    const data = await this.request<{ issues: RedmineIssueApi[] }>(
      `/issues.json?assigned_to_id=me&status_id=open&sort=updated_on:desc&limit=${limit}`,
    );
    return data.issues.map((i) => ({ id: i.id, subject: i.subject, project: i.project.name }));
  }

  /** 直近の工数記録から重複を除いたチケットIDを新しい順に返す（件名などは呼び出し側で解決）。 */
  async getRecentIssueIds(scanLimit = 50): Promise<number[]> {
    const data = await this.request<{ time_entries: Array<{ issue?: { id: number } }> }>(
      `/time_entries.json?user_id=me&sort=spent_on:desc,created_on:desc&limit=${scanLimit}`,
    );
    const ids: number[] = [];
    const seen = new Set<number>();
    for (const e of data.time_entries) {
      const id = e.issue?.id;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    return ids;
  }

  async getTodayEntries(): Promise<{ entries: RawTodayEntry[]; total: number }> {
    const spentOn = todayLocalIso();
    const data = await this.request<{
      time_entries: Array<{
        id: number;
        issue?: { id: number };
        activity?: { name?: string };
        hours: number;
        comments?: string;
      }>;
    }>(`/time_entries.json?user_id=me&spent_on=${spentOn}&limit=100`);
    const entries = data.time_entries.map((e) => ({
      id: e.id,
      issueId: e.issue?.id ?? 0,
      activityName: e.activity?.name ?? '',
      hours: e.hours,
      comments: e.comments ?? '',
    }));
    const total = entries.reduce((a, e) => a + e.hours, 0);
    return { entries, total };
  }

  async getActivities(): Promise<ActivityDto[]> {
    const data = await this.request<{
      time_entry_activities: Array<{ id: number; name: string; is_default?: boolean }>;
    }>('/enumerations/time_entry_activities.json');
    return data.time_entry_activities.map((a) => ({ id: a.id, name: a.name, isDefault: !!a.is_default }));
  }

  async createTimeEntry(input: {
    issueId: number;
    hours: number;
    activityId: number;
    comments: string;
  }): Promise<void> {
    await this.request('/time_entries.json', {
      method: 'POST',
      body: JSON.stringify({
        time_entry: {
          issue_id: input.issueId,
          hours: input.hours,
          activity_id: input.activityId,
          comments: input.comments,
          spent_on: todayLocalIso(),
        },
      }),
    });
  }
}
