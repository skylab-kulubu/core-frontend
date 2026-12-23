import type { TeamAlert } from './club-overview';
import { coreFetch, coreFetchResponse } from './core';
import { dispositionName, saveBlob, type ExportFormat } from './exports';
import type { AssignmentState, MarkStatus, TeamRef } from './workspaces';

/**
 * A Team's report and a person's card (core docs/team-workspace.md, "Report"): counts of the
 * closed meetings and the published tasks of a period, for the whole Team or one Sub-team.
 */

/** Rates are 0..1, (Var + Geç) / (Var + Geç + Yok); null with nothing to divide. */
export type AttendanceTally = {
  present: number;
  late: number;
  excused: number;
  absent: number;
  rate: number | null;
};

/** `recent`: the period's last four weeks; `previous`: the four before; `change` their difference. */
export type AttendanceTrend = AttendanceTally & {
  recent: AttendanceTally;
  previous: AttendanceTally;
  change: number | null;
};

/** `rate` = onTime / (onTime + late + missing). */
export type TaskTally = {
  onTime: number;
  late: number;
  missing: number;
  pending: number;
  excused: number;
  outOfScope: number;
  rate: number | null;
};

export type ReportPeriod = {
  seasonId: string | null;
  from: string | null;
  to: string | null;
  asOf: string;
  /** No Season holds today and none was asked for: nothing was counted. */
  noSeason: boolean;
};

/** A week by its Monday (YYYY-MM-DD), Istanbul's. */
export type ReportWeek = AttendanceTally & { week: string; meetings: number };

export type ReportMeeting = AttendanceTally & {
  id: string;
  title: string;
  startsAt: string;
  scope: string[];
};

export type ReportTask = TaskTally & {
  id: string;
  title: string;
  dueAt: string;
  archived: boolean;
  scope: string[];
};

export type Attention = { reason: 'absent_in_a_row' | 'missing_tasks' | string; count: number };

export type ReportPerson = {
  userId: string;
  firstName: string;
  lastName: string;
  /** Has a record, but is no longer in the report's scope. */
  former: boolean;
  active: boolean;
  attendance: AttendanceTrend;
  /** Their status by meeting id; a meeting they were not expected at is left out. */
  meetings: Record<string, MarkStatus>;
  tasks: TaskTally;
  attention: Attention[];
};

/** GET /v1/workspaces/{groupId}/report. */
export type TeamReport = {
  team: TeamRef;
  scope: TeamRef | null;
  period: ReportPeriod;
  members: { total: number; active: number; activeSince: string };
  attendance: AttendanceTrend & { weeks: ReportWeek[] };
  tasks: TaskTally & { open: number; items: ReportTask[] };
  meetings: ReportMeeting[];
  people: ReportPerson[];
  /** The whole Team's, of now; null in a Sub-team's report, left out by a core before them. */
  alerts?: TeamAlert[] | null;
  /**
   * The club's rates of the Season, without a Team's name; a rate is null while too few other
   * Teams have one, the whole null in a Sub-team's report and over days.
   */
  clubAverage?: { attendance: number | null; onTime: number | null } | null;
};

/** GET /v1/workspaces/{groupId}/members/{userId}/progress. */
export type MemberProgress = {
  team: TeamRef;
  period: ReportPeriod;
  person: {
    userId: string;
    firstName: string;
    lastName: string;
    former: boolean;
    active: boolean;
  };
  attendance: AttendanceTrend;
  meetings: { id: string; title: string; startsAt: string; status: MarkStatus }[];
  tasks: TaskTally;
  assignments: {
    taskId: string;
    title: string;
    dueAt: string;
    state: AssignmentState;
    late: boolean;
    score: number | null;
    maxScore: number | null;
    submittedAt: string | null;
    outOfScope: boolean;
  }[];
};

/** `from` inclusive, `to` exclusive, both RFC 3339; none of the three: the Season of now. */
export type PeriodQuery = { season?: string; from?: string; to?: string };
/** `scope`: a Sub-team's id; a Sub-team's Leader has to name theirs. */
export type ReportQuery = PeriodQuery & { scope?: string };

export type TeamExport = 'attendance' | 'tasks';

const base = (groupId: string) => `/v1/workspaces/${encodeURIComponent(groupId)}`;

function queryText(query: ReportQuery): string {
  const params = new URLSearchParams();
  for (const key of ['season', 'from', 'to', 'scope'] as const) {
    const value = query[key];
    if (value) params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : '';
}

export const workspaceReportApi = {
  report: (groupId: string, query: ReportQuery = {}) =>
    coreFetch<TeamReport>(`${base(groupId)}/report${queryText(query)}`, { cache: 'no-store' }),
  progress: (groupId: string, userId: string, query: PeriodQuery = {}) =>
    coreFetch<MemberProgress>(
      `${base(groupId)}/members/${encodeURIComponent(userId)}/progress${queryText(query)}`,
      { cache: 'no-store' },
    ),
  /** Makes the file in core and saves it; core records each download (Team audit). */
  async download(
    groupId: string,
    what: TeamExport,
    format: ExportFormat,
    query: ReportQuery = {},
  ): Promise<string> {
    const res = await coreFetchResponse(
      `${base(groupId)}/exports/${what}.${format}${queryText(query)}`,
    );
    const name = dispositionName(res.headers.get('Content-Disposition')) ?? `${what}.${format}`;
    saveBlob(await res.blob(), name);
    return name;
  },
};
