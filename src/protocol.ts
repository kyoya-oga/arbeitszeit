/**
 * Message protocol between the extension host and the Webview panel.
 * Mirrors IMPLEMENTATION_PLAN (1).md「メッセージプロトコル」, extended with a
 * few display-only fields (branch, redmineUrl, activityName) the design needs.
 */

export interface IssueDto {
  id: number;
  subject: string;
  project: string;
}

export type CandidateSource = 'branch' | 'assigned' | 'recent';

export interface Candidate {
  issue: IssueDto;
  source: CandidateSource;
}

export interface ActivityDto {
  id: number;
  name: string;
  isDefault: boolean;
}

export interface TodayEntryDto {
  id: number;
  issueId: number;
  issueSubject: string;
  activityName: string;
  hours: number;
  comments: string;
}

export interface StatePayload {
  todayTotal: number;
  targetHours: number;
  branch: string | null;
  redmineUrl: string;
  candidates: Candidate[];
  todayEntries: TodayEntryDto[];
  activities: ActivityDto[];
}

export type WebviewToExt =
  | { type: 'ready' }
  | { type: 'refresh' }
  | { type: 'lookupIssue'; issueId: number }
  | {
      type: 'submit';
      payload: {
        issueId: number;
        hours: number;
        activityId: number;
        comments: string;
      };
    };

export type ExtToWebview =
  | { type: 'state'; payload: StatePayload }
  | {
      type: 'lookupResult';
      issueId: number;
      result: { ok: true; issue: IssueDto } | { ok: false; error: string };
    }
  | {
      type: 'submitResult';
      result: { ok: true; newTotal: number } | { ok: false; error: string };
    }
  | { type: 'error'; message: string };
