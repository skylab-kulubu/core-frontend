import { coreFetch, coreFetchResponse } from './core';
import { dispositionName, saveBlob } from './exports';
import type { AttendanceTrend, ReportPeriod, ReportWeek, TaskTally } from './workspace-report';
import type { TeamRef } from './workspaces';

/**
 * How the Teams stand (core docs/team-workspace.md, "Team status", "Alerts", "Club overview"):
 * a Team's status updates and alerts, and every open Team side by side for ADMIN, YK and DK.
 */

export type TeamStatus = 'on_track' | 'at_risk' | 'off_track';

export type StatusUpdate = {
  id: string;
  seasonId: string | null;
  status: TeamStatus;
  note: string;
  /** null once the writer's account is erased. */
  author: { userId: string; firstName: string; lastName: string } | null;
  writtenAt: string;
};

/** The most characters of a status note (core). */
export const STATUS_NOTE_MAX = 2000;

/** A rule the Team is under now; `value` is a rate, or whole days for the two of time. */
export type TeamAlert = {
  code:
    | 'no_recent_meeting'
    | 'low_attendance'
    | 'attendance_drop'
    | 'low_on_time'
    | 'no_leader'
    | 'no_status'
    | string;
  value: number | null;
  threshold: number | null;
  since: string | null;
};

export type ClubAttendance = AttendanceTrend & { weeks: ReportWeek[] };

/** Members, the last meeting, the status and the alerts are now's; the rest the period's. */
export type TeamOverview = {
  team: TeamRef;
  area: TeamRef;
  members: { total: number; active: number };
  meetings: number;
  /** `weeks`: the same weeks for every Team, oldest first. */
  attendance: ClubAttendance;
  tasks: TaskTally;
  lastMeetingAt: string | null;
  status: StatusUpdate | null;
  alerts: TeamAlert[];
};

/** GET /v1/club/workspaces: `club` counts every open Team, whatever `area` is asked for. */
export type ClubOverview = {
  period: ReportPeriod;
  areas: TeamRef[];
  club: {
    teams: { total: number; active: number; previouslyActive: number; alerted: number };
    members: { total: number; active: number };
    meetings: number;
    attendance: ClubAttendance;
    tasks: TaskTally;
  };
  teams: TeamOverview[];
};

/** `weeks`: how long the weekly series is (core: 1 to 53). */
export type ClubQuery = { season?: string; weeks?: number; area?: string };

function queryText(query: ClubQuery): string {
  const params = new URLSearchParams();
  for (const key of ['season', 'weeks', 'area'] as const) {
    const value = query[key];
    if (value) params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

const updates = (groupId: string) => `/v1/workspaces/${encodeURIComponent(groupId)}/status-updates`;

export const clubOverviewApi = {
  get: (query: ClubQuery = {}) =>
    coreFetch<ClubOverview>(`/v1/club/workspaces${queryText(query)}`, { cache: 'no-store' }),
  /** Makes the file in core and saves it; core records each download (Team audit). */
  async download(query: ClubQuery = {}): Promise<string> {
    const res = await coreFetchResponse(`/v1/club/workspaces.csv${queryText(query)}`);
    const name = dispositionName(res.headers.get('Content-Disposition')) ?? 'ekipler.csv';
    saveBlob(await res.blob(), name);
    return name;
  },
};

export const teamStatusApi = {
  /** Newest first. */
  list: (groupId: string) => coreFetch<StatusUpdate[]>(updates(groupId), { cache: 'no-store' }),
  write: (groupId: string, body: { status: TeamStatus; note: string }) =>
    coreFetch<StatusUpdate>(updates(groupId), { method: 'POST', body: JSON.stringify(body) }),
};
