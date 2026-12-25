import { coreFetch } from './core';
import type { WorkNotice } from './workspace-notices';

/**
 * core's Team workspace (e-skylab ADR 0096; core docs/team-workspace.md): a top Team's meetings,
 * their series, attendance and minutes, its tasks with their submissions and reviews, "İşlerim".
 * Every type and route the panel uses is here, so a change in core's contract is made in one file.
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

export type WorkspaceSettings = {
  lateAfterMinutes: number;
  absenceNoticeExcused: boolean;
  /** Members add to the resource library too; left out by a core before it. */
  memberResources?: boolean;
};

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

/**
 * GET …/meetings/{id}/attendance/changes (managers and Privileged readers): each mark a manager
 * wrote, oldest first. `oldStatus` null for a person's first row; `basis` `leader` or `privileged`.
 */
export type AttendanceChange = {
  userId: string | null;
  oldStatus: AttendanceStatus | null;
  newStatus: AttendanceStatus;
  changedBy: string | null;
  basis: string;
  changedAt: string;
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
  /** This is the Season of now (core #505); left out by an older core. */
  current?: boolean;
};

export type WorkMeeting = Meeting & { team: TeamRef };

/** A task's state of work: a draft (its managers' and Privileged readers' only) or published. */
export type TaskStatus = 'draft' | 'published';

/** What a submission carries: files, links, a text, or nothing ("Tamamladım"). */
export type SubmissionType = 'file' | 'link' | 'text' | 'none';

/** An assignment as stored. */
export type AssignmentStatus = 'assigned' | 'submitted' | 'returned' | 'accepted' | 'excused';

/**
 * What an assignment shows, computed by core at each answer: `missing` is no submission past the
 * person's due, `late` the last version came after it.
 */
export type AssignmentState =
  | 'assigned'
  | 'missing'
  | 'submitted'
  | 'late'
  | 'returned'
  | 'accepted'
  | 'excused';

/** Why the person may not send a version now (their own assignment only). */
export type SubmitRefusal =
  | 'task_not_open'
  | 'assignment_excused'
  | 'assignment_accepted'
  | 'submission_closed'
  | 'not_in_scope';

/** One person's assignment of a task. */
export type Assignment = {
  id: string;
  taskId: string;
  /** null once the person's account is erased. */
  userId: string | null;
  status: AssignmentStatus;
  state: AssignmentState;
  /** The person's due: the later of the task's and their own extension. */
  dueAt: string;
  /** Their extension as stored; it may be earlier than the task's due once the task moved. */
  extendedDueAt: string | null;
  /** When they can no longer submit; null without a close. */
  closeAt: string | null;
  /** Left the scope after the task was published: kept, not counted. */
  outOfScope: boolean;
  submittedAt: string | null;
  /** The last version came past the person's due (frozen at the submission). */
  late: boolean;
  versions: number;
  score: number | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** The caller's own assignment only: whether they may send a version now, else why not. */
  canSubmit?: boolean;
  submitRefusal?: SubmitRefusal | string;
};

/** One person's line in a task's table (its reviewers and Privileged readers). */
export type AssignmentLine = Assignment & {
  firstName: string;
  lastName: string;
  erased: boolean;
  /** The caller reviews this person (extends, excuses, accepts, returns). */
  canReview: boolean;
};

/** `pending` while the malware scan runs, `rejected` when it found something (the file is gone). */
export type FileScan = 'pending' | 'clean' | 'rejected';

export type SubmissionFile = {
  mediaId: string;
  name: string;
  type: string;
  size: number;
  scan: FileScan;
};

/** One version a person sent; none is deleted. */
export type Submission = {
  id: string;
  version: number;
  kind: SubmissionType;
  files: SubmissionFile[];
  links: string[];
  text: string;
  late: boolean;
  submittedAt: string;
  /** Retention removed its files, links and text; the version stays. */
  contentRemoved: boolean;
};

/** GET …/assignments/{userId}: the person's assignment with every version, newest first. */
export type AssignmentDetail = AssignmentLine & {
  submissions: Submission[];
  can: { submit?: boolean; review?: boolean; comment?: boolean };
};

/** A task's assignments by state (out-of-scope ones only in `outOfScope`); `total` the rest. */
export type TaskCounts = Record<AssignmentState | 'outOfScope' | 'total', number>;

export type Task = {
  id: string;
  teamId: string;
  seasonId: string | null;
  title: string;
  /** Markdown the panel draws as text (no HTML). */
  description: string;
  dueAt: string;
  closeAt: string | null;
  submissionType: SubmissionType;
  /** null: no score. */
  maxScore: number | null;
  /** People only in the scope's Leader groups get an assignment too. */
  leadersIncluded: boolean;
  status: TaskStatus;
  publishedAt: string | null;
  /** Group ids; empty: the whole Team. */
  scope: string[];
  /** Named people (the task is for them alone); `[]` for a member. */
  people: string[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
  /**
   * `manage`: edits, publishes, archives, extends everyone; `review`: reviews somebody;
   * `readAssignments`: reads the table; `self`: has an assignment.
   */
  can: { manage?: boolean; review?: boolean; self?: boolean; readAssignments?: boolean };
  counts: TaskCounts;
  /** The caller's own assignment; null without one. */
  mine: Assignment | null;
  /** The meeting whose minutes the task came from; left out by a core before minutes. */
  sourceMeeting?: { id: string; title: string; startsAt: string } | null;
  /** The course module it belongs to; left out by a core before courses. */
  moduleId?: string | null;
};

/** A task written: a draft changes every field; a published one title, description, due, close. */
export type TaskInput = {
  title?: string;
  description?: string;
  dueAt?: string;
  /** null clears the close. */
  closeAt?: string | null;
  submissionType?: SubmissionType;
  /** null: no score. */
  maxScore?: number | null;
  leadersIncluded?: boolean;
  scope?: string[];
  people?: string[];
  /** null unlinks the module; a published task's changes too. */
  moduleId?: string | null;
};

export type TaskQuery = {
  status?: TaskStatus[];
  season?: string;
  scope?: string;
  /** The archived ones too. */
  archived?: boolean;
};

/** A version: a file task's Media ids, a link task's links, a text (a note beside the others). */
export type SubmissionInput = { files?: string[]; links?: string[]; text?: string };

export type ReviewDecision = 'accept' | 'return';

export type ReviewInput = {
  /** The version the reviewer opened (core: 409 submission_changed when a newer came). */
  version: number;
  decision: ReviewDecision;
  comment?: string;
  score?: number | null;
  /** With `return` only: the person's own new due in the same step. */
  dueAt?: string;
};

/** One person's due (null takes the extension back) and/or their excuse. */
export type AssignmentChange = { dueAt?: string | null; excused?: boolean };

/** POST …/extensions: how many people got the new due. */
export type ExtensionResult = { updated: number; dueAt: string };

/** An entry under an assignment: a message, or a review with its decision (and score). */
export type TaskComment = {
  id: string;
  authorId: string | null;
  firstName: string;
  lastName: string;
  erased: boolean;
  body: string;
  decision: ReviewDecision | null;
  score: number | null;
  createdAt: string;
};

/** A read link to a submission's file, open for five minutes without a token. */
export type ReadLink = { url: string; expiresAt: string };

/** An open assignment in "İşlerim", with its task and Team. */
export type WorkTask = {
  id: string;
  title: string;
  dueAt: string;
  closeAt: string | null;
  submissionType: SubmissionType;
  maxScore: number | null;
  team: TeamRef;
  assignment: Assignment;
};

/**
 * GET /v1/users/me/work: the workspaces, today's and the next 14 days' meetings, the rates, the
 * open assignments (assigned, submitted, returned) by the person's own due.
 */
export type MyWork = {
  teams: WorkspaceTeam[];
  meetings: WorkMeeting[];
  attendanceRates: AttendanceRate[];
  /** Left out by a core before tasks. */
  tasks?: WorkTask[];
  /** Left out by a core before polls. */
  polls?: WorkPoll[];
  /** The pinned and the last two weeks' notices; left out by a core before them, empty while off. */
  notices?: WorkNotice[];
};

/**
 * A person named in a record: `erased` once their account is, `removed` once the record is too
 * old to name anyone. Either way the id and the names are gone.
 */
export type PersonName = {
  userId: string | null;
  firstName: string;
  lastName: string;
  erased: boolean;
  removed: boolean;
};

export type MinutesState = 'none' | 'draft' | 'published';

/** A task made from the minutes. */
export type ActionItem = {
  taskId: string;
  title: string;
  dueAt: string;
  assignee: PersonName;
  /** Archived after the minutes were published. */
  archived: boolean;
};

/** GET …/meetings/{id}/minutes; 404 `minutes_not_published` for who may not read a draft. */
export type Minutes = {
  meetingId: string;
  state: MinutesState;
  /** What a write names as the version it read; 0 while there are none. */
  version: number;
  /** Markdown the panel draws as text (no HTML). */
  notes: string;
  decisions: string[];
  createdAt: string | null;
  updatedAt: string | null;
  publishedAt: string | null;
  /** The last change after the publication, and who made it. */
  correctedAt: string | null;
  correctedBy: PersonName | null;
  author: PersonName | null;
  chair: PersonName | null;
  /** `people` (who came): the managers and Privileged readers only. */
  participants: {
    counts: AttendanceCounts;
    people: Array<PersonName & { status: AttendanceStatus }> | null;
  };
  actionItems: ActionItem[];
  can: { manage?: boolean };
};

/** The whole text again: a `chairId` left out names nobody. */
export type MinutesInput = {
  version: number;
  notes: string;
  decisions: string[];
  chairId?: string;
};

export type ActionItemInput = {
  title: string;
  userId: string;
  dueAt: string;
  description?: string;
};

/** One of GET …/minutes?q=: `excerpt` is the first line that holds the text. */
export type FoundMinutes = {
  meetingId: string;
  title: string;
  startsAt: string;
  seasonId: string | null;
  scope: string[];
  state: MinutesState;
  publishedAt: string | null;
  excerpt: string;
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
  peopleInvalid: 'people_invalid',
  notAssigned: 'not_assigned',
  taskNotDraft: 'task_not_draft',
  taskDuePassed: 'task_due_passed',
  taskNotEditable: 'task_not_editable',
  taskArchived: 'task_archived',
  taskNotArchived: 'task_not_archived',
  taskNotOpen: 'task_not_open',
  submissionClosed: 'submission_closed',
  assignmentExcused: 'assignment_excused',
  assignmentAccepted: 'assignment_accepted',
  notSubmitted: 'not_submitted',
  submissionChanged: 'submission_changed',
  fileInvalid: 'file_invalid',
  mediaScanning: 'media_scanning',
  mediaRejected: 'media_rejected',
  directoryUnavailable: 'directory_unavailable',
  // A meeting's minutes
  minutesNotPublished: 'minutes_not_published',
  minutesPublished: 'minutes_published',
  minutesEmpty: 'minutes_empty',
  minutesChanged: 'minutes_changed',
  meetingNotBegun: 'meeting_not_begun',
  meetingCancelled: 'meeting_cancelled',
  tooManyDecisions: 'too_many_decisions',
  idempotencyConflict: 'idempotency_conflict',
  // Polls
  pollClosed: 'poll_closed',
  pollNotClosed: 'poll_not_closed',
  pollArchived: 'poll_archived',
  pollNotArchived: 'poll_not_archived',
  pollHasVotes: 'poll_has_votes',
  optionsClosed: 'options_closed',
  optionUnknown: 'option_unknown',
  optionHasTask: 'option_has_task',
  tooFewOptions: 'too_few_options',
  tooManyOptions: 'too_many_options',
  tooManyOwnOptions: 'too_many_own_options',
  // Courses and resources
  courseArchived: 'course_archived',
  moduleArchived: 'module_archived',
  moduleByTask: 'module_by_task',
  moduleInvalid: 'module_invalid',
  tooManyCourses: 'too_many_courses',
  tooManyModules: 'too_many_modules',
  resourcesClosed: 'resources_closed',
  resourceArchived: 'resource_archived',
  tooManyResources: 'too_many_resources',
  tooManyOwnResources: 'too_many_own_resources',
  // Notices
  noticeArchived: 'notice_archived',
  tooManyNotices: 'too_many_notices',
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

const task = (groupId: string, id: string) => `${ws(groupId)}/tasks/${encodeURIComponent(id)}`;
const poll = (groupId: string, id: string) => `${ws(groupId)}/polls/${encodeURIComponent(id)}`;
const assignment = (groupId: string, id: string, userId: string) =>
  `${task(groupId, id)}/assignments/${encodeURIComponent(userId)}`;

function taskQuery(q: TaskQuery): string {
  const params = new URLSearchParams();
  if (q.status?.length) params.set('status', q.status.join(','));
  if (q.season) params.set('season', q.season);
  if (q.scope) params.set('scope', q.scope);
  if (q.archived) params.set('archived', 'true');
  const text = params.toString();
  return text ? `?${text}` : '';
}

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

/** An opinion on each idea of a board, or a choice of one or of several options. */
export type PollKind = 'ideas' | 'single' | 'multi';

/** One's own vote: 1 support (or chosen), 0 neutral, −1 against; null takes it back. */
export type VoteValue = 1 | 0 | -1 | null;

export type PollWeights = { support: number; neutral: number; against: number };

export type PollOption = {
  id: string;
  title: string;
  description: string;
  link: string;
  proposedBy: PersonName;
  mine: VoteValue;
  /** Null while the results are not shown. */
  result: { support: number; neutral: number; against: number; score: number } | null;
  /** The task made from it, to the poll's managers and Privileged readers only. */
  taskId: string | null;
};

/** A Team's poll. Nobody is told who voted or how: only the counts and one's own vote. */
export type Poll = {
  id: string;
  teamId: string;
  seasonId: string | null;
  title: string;
  description: string;
  kind: PollKind;
  /** An idea board's; null for a choice. */
  weights: PollWeights | null;
  membersMayAdd: boolean;
  resultVisibility: 'live' | 'after_close';
  closesAt: string;
  status: 'open' | 'closed';
  closedAt: string | null;
  outcome: string;
  scope: string[];
  archivedAt?: string;
  voters: number;
  resultsVisible: boolean;
  /** The highest score first while the results are shown. */
  options: PollOption[];
  can: { manage: boolean; vote: boolean; addOption: boolean };
};

export type PollOptionInput = { title: string; description?: string; link?: string };

/** A new poll, or the settings changed: what is left out stays as it is. */
export type PollInput = {
  title?: string;
  description?: string;
  kind?: PollKind;
  closesAt?: string;
  membersMayAdd?: boolean;
  resultVisibility?: Poll['resultVisibility'];
  weights?: Partial<PollWeights>;
  scope?: string[];
  options?: PollOptionInput[];
  /** A closed poll's, on its own. */
  outcome?: string;
};

/** An open poll in İşlerim. */
export type WorkPoll = {
  id: string;
  title: string;
  kind: PollKind;
  closesAt: string;
  voted: boolean;
  team: TeamRef;
};

export const workspacesApi = {
  myWork: () => coreFetch<MyWork>('/v1/users/me/work', live),
  /** `fresh`: past the read kept a moment for the whole page (core-read-cache). */
  summary: (groupId: string, fresh = false) =>
    coreFetch<WorkspaceSummary>(ws(groupId), fresh ? live : {}),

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
  attendanceChanges: (groupId: string, id: string) =>
    coreFetch<AttendanceChange[]>(`${meeting(groupId, id)}/attendance/changes`, live),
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

  // Tasks change as people submit and get reviewed: every read skips the shared read cache
  listTasks: (groupId: string, query: TaskQuery = {}) =>
    coreFetch<Task[]>(`${ws(groupId)}/tasks${taskQuery(query)}`, live),
  getTask: (groupId: string, id: string) => coreFetch<Task>(task(groupId, id), live),
  createTask: (groupId: string, body: TaskInput) =>
    coreFetch<Task>(`${ws(groupId)}/tasks`, json('POST', body)),
  updateTask: (groupId: string, id: string, body: TaskInput) =>
    coreFetch<Task>(task(groupId, id), json('PATCH', body)),
  publishTask: (groupId: string, id: string) =>
    coreFetch<Task>(`${task(groupId, id)}/publish`, json('POST')),
  archiveTask: (groupId: string, id: string) =>
    coreFetch<Task>(`${task(groupId, id)}/archive`, json('POST')),
  restoreTask: (groupId: string, id: string) =>
    coreFetch<Task>(`${task(groupId, id)}/restore`, json('POST')),
  /** Everyone still without a submission whose due is earlier gets `dueAt`. */
  extendTask: (groupId: string, id: string, dueAt: string) =>
    coreFetch<ExtensionResult>(`${task(groupId, id)}/extensions`, json('POST', { dueAt })),

  submit: (groupId: string, id: string, body: SubmissionInput) =>
    coreFetch<AssignmentDetail>(`${task(groupId, id)}/submission`, json('POST', body)),
  assignments: (groupId: string, id: string) =>
    coreFetch<AssignmentLine[]>(`${task(groupId, id)}/assignments`, live),
  assignment: (groupId: string, id: string, userId: string) =>
    coreFetch<AssignmentDetail>(assignment(groupId, id, userId), live),
  updateAssignment: (groupId: string, id: string, userId: string, body: AssignmentChange) =>
    coreFetch<AssignmentDetail>(assignment(groupId, id, userId), json('PATCH', body)),
  review: (groupId: string, id: string, userId: string, body: ReviewInput) =>
    coreFetch<AssignmentDetail>(`${assignment(groupId, id, userId)}/review`, json('POST', body)),
  comments: (groupId: string, id: string, userId: string) =>
    coreFetch<TaskComment[]>(`${assignment(groupId, id, userId)}/comments`, live),
  addComment: (groupId: string, id: string, userId: string, body: string) =>
    coreFetch<TaskComment>(`${assignment(groupId, id, userId)}/comments`, json('POST', { body })),
  fileLink: (groupId: string, id: string, userId: string, mediaId: string) =>
    coreFetch<ReadLink>(
      `${assignment(groupId, id, userId)}/files/${encodeURIComponent(mediaId)}/link`,
      json('POST'),
    ),
  // A meeting's minutes: two people may write them, so every read is core's own
  getMinutes: (groupId: string, id: string) =>
    coreFetch<Minutes>(`${meeting(groupId, id)}/minutes`, live),
  putMinutes: (groupId: string, id: string, body: MinutesInput) =>
    coreFetch<Minutes>(`${meeting(groupId, id)}/minutes`, json('PUT', body)),
  publishMinutes: (groupId: string, id: string, version: number) =>
    coreFetch<Minutes>(`${meeting(groupId, id)}/minutes/publish`, json('POST', { version })),
  /** One published task for one person; the same key and body never make a second. */
  addActionItem: (groupId: string, id: string, body: ActionItemInput, idempotencyKey: string) =>
    coreFetch<Task>(`${meeting(groupId, id)}/minutes/action-items`, {
      ...json('POST', body),
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  findMinutes: (groupId: string, query: { q?: string; season?: string } = {}) => {
    const params = new URLSearchParams();
    if (query.q) params.set('q', query.q);
    if (query.season) params.set('season', query.season);
    const text = params.toString();
    return coreFetch<FoundMinutes[]>(`${ws(groupId)}/minutes${text ? `?${text}` : ''}`, live);
  },

  // Polls: the counts move as people vote, so every read is core's own
  listPolls: (groupId: string, query: { status?: Poll['status']; archived?: boolean } = {}) => {
    const params = new URLSearchParams();
    if (query.status) params.set('status', query.status);
    if (query.archived) params.set('archived', 'true');
    const text = params.toString();
    return coreFetch<Poll[]>(`${ws(groupId)}/polls${text ? `?${text}` : ''}`, live);
  },
  getPoll: (groupId: string, id: string) => coreFetch<Poll>(poll(groupId, id), live),
  createPoll: (groupId: string, body: PollInput) =>
    coreFetch<Poll>(`${ws(groupId)}/polls`, json('POST', body)),
  updatePoll: (groupId: string, id: string, body: PollInput) =>
    coreFetch<Poll>(poll(groupId, id), json('PATCH', body)),
  closePoll: (groupId: string, id: string, outcome: string) =>
    coreFetch<Poll>(`${poll(groupId, id)}/close`, json('POST', { outcome })),
  archivePoll: (groupId: string, id: string) =>
    coreFetch<Poll>(`${poll(groupId, id)}/archive`, json('POST')),
  restorePoll: (groupId: string, id: string) =>
    coreFetch<Poll>(`${poll(groupId, id)}/restore`, json('POST')),
  /** The option goes in the body: request logs keep addresses, and a vote is secret. */
  vote: (groupId: string, id: string, optionId: string, value: VoteValue) =>
    coreFetch<Poll>(`${poll(groupId, id)}/vote`, json('PUT', { optionId, value })),
  addPollOption: (groupId: string, id: string, body: PollOptionInput) =>
    coreFetch<Poll>(`${poll(groupId, id)}/options`, json('POST', body)),
  removePollOption: (groupId: string, id: string, optionId: string) =>
    coreFetch<void>(`${poll(groupId, id)}/options/${encodeURIComponent(optionId)}`, json('DELETE')),
  /** A draft task from a closed poll's option. */
  optionToTask: (groupId: string, id: string, optionId: string, dueAt: string) =>
    coreFetch<Task>(
      `${poll(groupId, id)}/options/${encodeURIComponent(optionId)}/to-task`,
      json('POST', { dueAt }),
    ),
};
