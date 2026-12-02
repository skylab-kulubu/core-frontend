import { coreFetch } from './core';

/**
 * core's Team workspace (e-skylab ADR 0096; core docs/team-workspace.md): a top Team's meetings,
 * their series and attendance, "Benim işlerim". Every type and route the panel uses is here, so a
 * change in core's contract is made in one file.
 */

/** `TEAM_WORKSPACE`: off (every route 404), pilot (the Teams named), on. */
export type WorkspaceMode = 'off' | 'pilot' | 'on';

/**
 * The person's place in a workspace: `leader` manages the whole Team, `subteam_leader` a
 * Sub-team, `privileged` is ADMIN or YK, `reader` DK or `global:read` (reads, writes nothing).
 */
export type WorkspaceRole = 'leader' | 'subteam_leader' | 'privileged' | 'member' | 'reader';

export type TeamRef = {
  id: string;
  code: string;
  path: string;
  displayName?: { tr?: string; en?: string };
};

/** A Team with a workspace the person is in or leads, and their role there. */
export type WorkspaceTeam = TeamRef & { role: WorkspaceRole };

/** The capabilities' `workspace`: the switch, the person's workspaces, the club overview. */
export type WorkspaceCapabilities = {
  mode: WorkspaceMode;
  teams: WorkspaceTeam[];
  clubOverview: boolean;
};

export type WorkspaceSettings = { lateAfterMinutes: number; absenceNoticeExcused: boolean };

/** GET /v1/workspaces/{groupId}. */
export type WorkspaceSummary = {
  team: TeamRef;
  role: WorkspaceRole;
  /** `manage`: the whole Team; `manageSome`: at least one Sub-team. */
  can: { read?: boolean; manage?: boolean; manageSome?: boolean };
  subTeams: Array<TeamRef & { canManage: boolean }>;
  settings: WorkspaceSettings;
};

export type MeetingStatus = 'scheduled' | 'open' | 'closed' | 'cancelled';

/** Var, Geç, Mazeretli, Yok; `pending` while the attendance is not closed and no row is there. */
export type AttendanceStatus = 'present' | 'late' | 'excused' | 'absent' | 'pending';

/** The four statuses a manager writes. */
export type MarkStatus = Exclude<AttendanceStatus, 'pending'>;

/** How a row came: `code`, `qr`, `manual`, `notice`, `close`, `import`. */
export type AttendanceSource = string;

export type AbsenceNotice = { note: string; at: string };

/** The person's own attendance at a meeting. */
export type MyAttendance = {
  status: AttendanceStatus;
  source?: AttendanceSource;
  markedAt?: string;
  notice: AbsenceNotice | null;
  /** The attendance is open and they have no row yet: the code field waits for them. */
  awaitingCode: boolean;
};

export type Meeting = {
  id: string;
  teamId: string;
  seriesId: string | null;
  occurrenceDate?: string;
  seasonId: string | null;
  title: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  location: string;
  onlineUrl: string;
  agenda: string;
  status: MeetingStatus;
  lateAfterMinutes: number;
  leadersIncluded: boolean;
  /** Changed on its own: its series' changes no longer reach it. */
  detached: boolean;
  /** Group ids; empty: the whole Team. */
  scope: string[];
  openedAt?: string;
  closedAt?: string;
  cancelledAt?: string;
  archivedAt?: string;
  /** `manage`: the caller manages it; `self`: the caller is in its scope. */
  can: { manage?: boolean; self?: boolean };
  /** null outside its scope. */
  mine: MyAttendance | null;
};

/** A weekly series: weekday 1 Monday … 7 Sunday, `startTime` "18:00", Europe/Istanbul. */
export type MeetingSeries = {
  id: string;
  teamId: string;
  title: string;
  weekday: number;
  startTime: string;
  durationMinutes: number;
  location: string;
  onlineUrl: string;
  startsOn: string;
  endsOn: string | null;
  leadersIncluded: boolean;
  scope: string[];
  archivedAt?: string;
};

export type SeriesInput = {
  title?: string;
  weekday?: number;
  startTime?: string;
  durationMinutes?: number;
  location?: string;
  onlineUrl?: string;
  startsOn?: string;
  /** `""` clears the end on a change. */
  endsOn?: string;
  leadersIncluded?: boolean;
  scope?: string[];
};

export type MeetingInput = {
  title?: string;
  startsAt?: string;
  durationMinutes?: number;
  location?: string;
  onlineUrl?: string;
  agenda?: string;
  leadersIncluded?: boolean;
  scope?: string[];
};

export type MeetingQuery = {
  from?: string;
  to?: string;
  status?: MeetingStatus[];
  season?: string;
  series?: string;
  scope?: string;
  archived?: boolean;
};

/** One person's line in a meeting's list (its managers and Privileged readers only). */
export type AttendanceLine = {
  userId: string | null;
  firstName: string;
  lastName: string;
  erased: boolean;
  status: AttendanceStatus;
  source?: AttendanceSource;
  markedAt?: string;
  notice: AbsenceNotice | null;
};

export type AttendanceCounts = Record<AttendanceStatus | 'notices', number>;

/** GET …/meetings/{id}/attendance: everyone the counts; a member `rows: null` and `mine`. */
export type AttendanceList = {
  meetingId: string;
  status: MeetingStatus;
  counts: AttendanceCounts;
  rows: AttendanceLine[] | null;
  mine: MyAttendance | null;
};

/** GET …/meetings/{id}/code (managers): six digits, renewed every `slotSeconds`. */
export type MeetingCode = {
  meetingId: string;
  code: string;
  slotSeconds: number;
  validUntil: string;
  secondsLeft: number;
};

export type CheckInMeeting = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  team: TeamRef;
};

export type CheckInResult = {
  meeting: CheckInMeeting;
  status: AttendanceStatus;
  markedAt: string;
  /** The person had a row already (their own or a manager's): it stays. */
  already: boolean;
};

/** The person's rate in one Team and Season: (Var + Geç) / (Var + Geç + Yok). */
export type AttendanceRate = {
  teamId: string;
  seasonId: string | null;
  present: number;
  late: number;
  excused: number;
  absent: number;
  rate: number | null;
};

export type WorkMeeting = Meeting & { team: TeamRef };

/** GET /v1/users/me/work: the workspaces, today's and the next 14 days' meetings, the rates. */
export type MyWork = {
  teams: WorkspaceTeam[];
  meetings: WorkMeeting[];
  attendanceRates: AttendanceRate[];
};

/** core's problem codes on these routes. */
export const WORKSPACE_PROBLEMS = {
  codeInvalid: 'code_invalid',
  codeExpired: 'code_expired',
  meetingClosed: 'meeting_closed',
  notInScope: 'not_in_scope',
  ambiguous: 'ambiguous',
  rateLimited: 'rate_limited',
  attendanceNotYet: 'attendance_not_yet',
  meetingNotScheduled: 'meeting_not_scheduled',
  meetingNotOpen: 'meeting_not_open',
  meetingNotEditable: 'meeting_not_editable',
  meetingNotCancelled: 'meeting_not_cancelled',
  notExpected: 'not_expected',
  scopeInvalid: 'scope_invalid',
} as const;

const ws = (groupId: string) => `/v1/workspaces/${encodeURIComponent(groupId)}`;
const meeting = (groupId: string, id: string) =>
  `${ws(groupId)}/meetings/${encodeURIComponent(id)}`;
const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
// Reads that change by the second (the code, the live list, a meeting's state) skip the
// shared read cache
const live: RequestInit = { cache: 'no-store' };

function meetingQuery(q: MeetingQuery): string {
  const params = new URLSearchParams();
  if (q.from) params.set('from', q.from);
  if (q.to) params.set('to', q.to);
  if (q.status?.length) params.set('status', q.status.join(','));
  if (q.season) params.set('season', q.season);
  if (q.series) params.set('series', q.series);
  if (q.scope) params.set('scope', q.scope);
  if (q.archived) params.set('archived', 'true');
  const text = params.toString();
  return text ? `?${text}` : '';
}

export const workspacesApi = {
  myWork: () => coreFetch<MyWork>('/v1/users/me/work', live),
  summary: (groupId: string) => coreFetch<WorkspaceSummary>(ws(groupId)),

  listMeetings: (groupId: string, query: MeetingQuery = {}) =>
    coreFetch<Meeting[]>(`${ws(groupId)}/meetings${meetingQuery(query)}`, live),
  getMeeting: (groupId: string, id: string) => coreFetch<Meeting>(meeting(groupId, id), live),
  createMeeting: (groupId: string, body: MeetingInput) =>
    coreFetch<Meeting>(`${ws(groupId)}/meetings`, json('POST', body)),
  updateMeeting: (groupId: string, id: string, body: MeetingInput) =>
    coreFetch<Meeting>(meeting(groupId, id), json('PATCH', body)),
  cancelMeeting: (groupId: string, id: string) =>
    coreFetch<Meeting>(`${meeting(groupId, id)}/cancel`, json('POST')),
  restoreMeeting: (groupId: string, id: string) =>
    coreFetch<Meeting>(`${meeting(groupId, id)}/restore`, json('POST')),

  listSeries: (groupId: string) =>
    coreFetch<MeetingSeries[]>(`${ws(groupId)}/meeting-series`, live),
  createSeries: (groupId: string, body: SeriesInput) =>
    coreFetch<MeetingSeries>(`${ws(groupId)}/meeting-series`, json('POST', body)),
  updateSeries: (groupId: string, id: string, body: SeriesInput) =>
    coreFetch<MeetingSeries>(
      `${ws(groupId)}/meeting-series/${encodeURIComponent(id)}`,
      json('PATCH', body),
    ),
  archiveSeries: (groupId: string, id: string) =>
    coreFetch<void>(`${ws(groupId)}/meeting-series/${encodeURIComponent(id)}`, json('DELETE')),

  openAttendance: (groupId: string, id: string) =>
    coreFetch<Meeting>(`${meeting(groupId, id)}/open`, json('POST')),
  closeAttendance: (groupId: string, id: string) =>
    coreFetch<Meeting>(`${meeting(groupId, id)}/close`, json('POST')),
  code: (groupId: string, id: string) =>
    coreFetch<MeetingCode>(`${meeting(groupId, id)}/code`, live),
  attendance: (groupId: string, id: string) =>
    coreFetch<AttendanceList>(`${meeting(groupId, id)}/attendance`, live),
  mark: (groupId: string, id: string, userId: string, status: MarkStatus) =>
    coreFetch<unknown>(
      `${meeting(groupId, id)}/attendance/${encodeURIComponent(userId)}`,
      json('PUT', { status }),
    ),
  putNotice: (groupId: string, id: string, note: string) =>
    coreFetch<AbsenceNotice>(`${meeting(groupId, id)}/absence-notice`, json('PUT', { note })),
  deleteNotice: (groupId: string, id: string) =>
    coreFetch<void>(`${meeting(groupId, id)}/absence-notice`, json('DELETE')),

  checkIn: (body: { code: string; via?: 'code' | 'qr'; meetingId?: string }) =>
    coreFetch<CheckInResult>('/v1/workspaces/check-in', json('POST', body)),
};
