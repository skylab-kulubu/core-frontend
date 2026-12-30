import type { StatusChipKind } from '@/lib/status-chip';
import { ProblemError, coreFetch } from './core';
import { dropCoreReads } from './core-read-cache';

/** core-backend docs/competitions.md (ADR-0068): a Competition of one Event, scored from a ledger. */
export type CompetitionStatus = 'draft' | 'open' | 'running' | 'closed' | 'cancelled';

export type Competition = {
  id: string;
  eventId: string;
  ownerTeam: string;
  name: string;
  description: string;
  /** Who enters: `individual`, `team` or `both`. */
  entrantMode: string;
  /**
   * How many members a team should have, null without a limit. They stop nothing; the result
   * preview warns. Absent from a core without teams.
   */
  teamMin?: number | null;
  teamMax?: number | null;
  status: CompetitionStatus;
  cancelReason?: string;
  /** One, or several that follow each other (`competition-stages.ts`). */
  stages: Array<{
    id: string;
    position: number;
    /** Absent until it is given one: only the first may go without. */
    name?: string;
    /** Its dates go outside the Event's: said, not refused. Only where there are several. */
    outsideEvent?: boolean;
    /** Its percent of a weighted result; absent by any other rule. */
    weight?: number;
    /** `manual` takes scores typed in, `problems` verdicts on its questions, `rubric` judges'. */
    strategy: string;
    /** The strategy's settings (`GET /v1/competition-strategies`). */
    config?: Record<string, unknown>;
    /** Counts the changes of the settings and of the Stage's questions. */
    configVersion?: number;
    startsAt?: string;
    endsAt?: string;
    /** Who sees the table until the result is published; absent from a core that shows it to none. */
    visibility?: TableVisibility;
    /** When a `frozen` one stands still. */
    freezeAt?: string;
    /** Of any change of the Stage; sent back as it was read (`basedOn`). */
    updatedAt?: string;
  }>;
  /** Only where there are several Stages. */
  composite?: Composite;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
  /** Its address on the club's site: `lib/competition-table.ts`. */
  slug?: string;
  /** Whether the public pages may show the published result. Absent from a core that publishes none. */
  publicResults?: boolean;
  /** The last published version; null before one. */
  latestResult?: { version: number; publishedAt: string } | null;
  /** The places, scores, awards or names are no longer the last published version's. */
  unpublishedChanges?: boolean;
  /**
   * What the reader may do, whatever the status is. `publish` is anyone's who manages it, its
   * staff's too; `attachSeries` asks the Series it is in too. `assignStaff` and `archive` are the
   * organizers' and absent from a core without staff.
   */
  can?: {
    publish: boolean;
    attachSeries?: boolean;
    assignStaff?: boolean;
    /** Absent while core has no judging. */
    assignJudges?: boolean;
    archive?: boolean;
  };
  /** The Series its published result counts in; null in none, absent from a core without Series. */
  seriesId?: string | null;
  /** The scores the Series offers for its score cells. */
  scorePresets?: number[];
};

export type CompetitionMember = {
  ticketId: string;
  ticketType: string;
  displayName: string;
  /** Of a team: the published results do not show this member's name, for good. */
  nameHidden?: boolean;
};

export type Entrant = {
  id: string;
  competitionId: string;
  /** `team`, or a person. */
  kind?: string;
  status: string;
  /** The person's name, or the team's. */
  displayName: string;
  members: CompetitionMember[];
  createdAt: string;
  /** Of the last change of `status`; absent without one. */
  statusReason?: string;
  statusChangedAt?: string;
  /** The published results do not show the name, for good. */
  nameHidden?: boolean;
  /** The Series it is in shows the name in none of its public results, until it is shown again. */
  nameHiddenInSeries?: boolean;
};

/** Out of the ranking (`withdrawn`, `disqualified`) and back into it. */
export type EntrantMove = 'withdraw' | 'disqualify' | 'reinstate';

/** A ledger row: a score as written, or a verdict on a question; revoked rows kept. */
/** How the result is made of several Stages. */
export type Composite = {
  /** `last_stage`: the last one's ranking; `rank_points`: what each place in each Stage gives. */
  kind: 'last_stage' | 'weighted_sum' | 'rank_points';
  /**
   * A weighted sum's: `max` counts a Stage's highest score as 100, `minmax` its lowest as 0 too,
   * `none` adds the scores as they are.
   */
  normalization?: 'none' | 'max' | 'minmax';
  /** The first place first; 0 past its end. */
  rankPoints?: number[];
};

/** The rule and the Stages of one result, as they were at the time; absent under `last_stage`. */
export type ResultComposite = Composite & {
  stages: Array<{ stageId: string; position: number; name: string; weight?: number }>;
};

/** What a Stage gave to a row of a composite result; no score there gives 0. */
export type StageScore = {
  stageId: string;
  rank: number | null;
  score: number | null;
  points: number;
};

export type CompetitionEntry = {
  id: string;
  /** Absent from an older core. */
  stageId?: string;
  entrantId: string;
  /** Null on a verdict. */
  points: number | null;
  /** The question and what became of the submission to it; absent on a score. */
  itemId?: string;
  verdict?: string;
  /** What a rejected one got from each part of the question, by the IOI rules. */
  subtasks?: number[];
  /** The contest's time of it. */
  occurredAt?: string;
  /** The revoked row it brought back. */
  restoresId?: string;
  recordedAt: string;
  replacesId?: string;
  revokedAt?: string;
  revokeReason?: string;
  /** The import of a file it came with, and its place there; absent on one typed in. */
  importId?: string;
  externalRank?: number;
};

export type LeaderboardRow = {
  /** Null for an Entrant without a score, listed after the ranked ones. */
  rank: number | null;
  entrantId: string;
  /** `team`, or a person; absent from a core without teams. */
  kind?: string;
  displayName: string;
  members?: CompetitionMember[];
  /** With the penalties and bonuses in it. */
  score: number | null;
  /** The score without them: what the score cell shows and corrects. Absent from an older core. */
  rawScore?: number | null;
  /**
   * Its best public score, which the table shows while the contest runs; `score` is the private one
   * then. Only in a Stage scored by files of predictions.
   */
  publicScore?: number;
  /** What the live penalties and bonuses add up to; absent without any. */
  adjustments?: number;
  /**
   * It shares its rank in a tie whose decision no longer counts: it has to be decided again.
   * Absent from an older core.
   */
  tieReopened?: boolean;
  /** Not every judge has scored it on every criterion; only in a Stage judges score. */
  partiallyJudged?: boolean;
  /** The live score's Entry: what a correction replaces; null in a Stage scored by verdicts. */
  entryId: string | null;
} & QuestionScore;

/** What a score is made of in a Stage with questions; both absent in any other. */
export type QuestionScore = {
  /** The minutes the solved questions and their rejected submissions cost; ICPC's rules alone. */
  penaltyTime?: number;
  /** The same in seconds, by the AtCoder rules alone. */
  penaltySeconds?: number;
  /** On each question, in their order. */
  items?: Array<{
    itemId: string;
    key: string;
    solved: boolean;
    /** The accepted submission and the rejected ones before it, or every rejected one. */
    attempts: number;
    points: number;
    /** The best of each part, by the IOI rules; there every submission counts in `attempts`. */
    subtasks?: number[];
    /** Whole minutes from the Stage's start to the accepted one. */
    minute?: number;
    /** A solved one's share of the row's `penaltyTime`, in minutes. */
    penaltyTime?: number;
    acceptedAt?: string;
    /** How many judges' points `points` is made of; only on a criterion. */
    judges?: number;
  }>;
};

/** What a score is made of. */
export type ScoreParts = Pick<LeaderboardRow, 'score' | 'rawScore' | 'adjustments'>;

/** Who shares the row's rank. */
export const tiedWith = (rows: LeaderboardRow[], row: LeaderboardRow) =>
  row.rank === null
    ? []
    : rows.filter((other) => other.rank === row.rank && other.entrantId !== row.entrantId);

/** The score as it was given, before penalties and bonuses. */
export const rawScoreOf = (row: ScoreParts) =>
  row.rawScore === undefined ? row.score : row.rawScore;

/** `hint`: what a hint cost whoever opened it; core writes it. */
export type AdjustmentKind = 'penalty' | 'bonus' | 'tiebreak' | 'hint';

/** An organizer's correction of a result with its reason: a ledger row, revoked but never edited. */
export type Adjustment = {
  id: string;
  /** Absent from an older core. */
  stageId?: string;
  entrantId: string;
  kind: AdjustmentKind;
  /** Above zero, what a penalty takes off or a bonus adds; absent on a tiebreak. */
  points?: number;
  /** The Entrants a tiebreak puts its own ahead of. */
  aheadOf?: string[];
  /**
   * A tiebreak that no longer counts though not revoked: somebody else reached the tie, or a later
   * one replaced it. Worked out at each read; absent from an older core, and where the reader may
   * not see what the judges gave: not known then.
   */
  lapsed?: boolean;
  reason: string;
  recordedAt: string;
  revokedAt?: string;
  revokeReason?: string;
};

export type AdjustmentInput = {
  entrantId: string;
  /** The first Stage's without it, as of every write below. */
  stageId?: string;
  kind: AdjustmentKind;
  points?: number;
  reason: string;
  /** A tiebreak's: whom the organizer saw tied. Others by then: 409 `tie_changed`. */
  aheadOf?: string[];
};

/** A change of the Competition itself (not of a score); `kind` may be one the panel does not know. */
export type CompetitionEvent = {
  id: string;
  kind: string;
  at: string;
  actorName: string;
  /** Whom it is about: who became staff, or no longer is. */
  personName?: string;
  data: Record<string, unknown>;
};

/** Whether the right of a member of staff holds now; `unknown`: their membership could not be read. */
export type StaffStatus = 'active' | 'expired' | 'not_member' | 'unknown';

/** Who manages this one Competition without any right on its Event. */
export type CompetitionStaff = {
  userId: string;
  name: string;
  grantedAt: string;
  grantedByName: string;
  /** Absent for an Event without a date: the right has no end of its own. */
  expiresAt?: string;
  status: StaffStatus;
};

/** A Member an organizer may make staff; the e-mail is masked, to tell namesakes apart. */
export type StaffCandidate = { userId: string; name: string; email?: string; staff: boolean };

/** A Competition the reader is staff of; its Event is not theirs to open. */
export type StaffedCompetition = {
  competition: { id: string; name: string; status: CompetitionStatus };
  event: { id: string; name: string; startDate?: string; endDate?: string };
  grantedAt: string;
};

/** Whom the organizers show the table to: `participants` are the signed-in people who are in it. */
export type TableVisibility = 'hidden' | 'live' | 'frozen' | 'participants';

/** The table outside the organizers' screens. */
export type TableView = {
  /** `ended`: closed and its result not published, the table as it was last seen. */
  state: 'hidden' | 'live' | 'frozen' | 'ended' | 'published';
  audience: 'nobody' | 'participants' | 'everyone';
  /** The last moment it shows, once it stands still. */
  asOf?: string | null;
  /** The Stage it is of, where there are several and until the result is published. */
  stageId?: string;
};

export type Leaderboard = {
  competitionId: string;
  stageId: string;
  strategy: string;
  /** Absent from a core that shows no table before the result is published. */
  public?: TableView;
  /** The rows may hold what not everyone sees: never on a screen others see. */
  aheadOfPublic?: boolean;
  rows: LeaderboardRow[];
};

/** Who was in a team at a publication; the name goes as the row's own does. */
export type ResultMember = { ticketId: string; displayName: string; nameState: string };

/** An Entrant's place in a published version, or in the one a publication would write now. */
export type ResultRow = {
  rank: number;
  entrantId: string;
  /** The name at the publication; core's words for one that is gone (`nameState`). */
  displayName: string;
  /** `shown`, `erased` (the account is deleted) or `hidden` (`hideName`). */
  nameState: string;
  /** As the Entrant's: the public reads "Gizli yarışmacı" where the organizers read the name. */
  nameHiddenInSeries?: boolean;
  /** A team's; absent for a person. */
  members?: ResultMember[];
  score: number;
  rawScore: number;
  adjustments?: number;
  /** What it gets, with the titles of the publication; absent from a core without Awards. */
  awards?: Array<{ id: string; title: string }>;
  /** Of a composite result: each Stage's part. */
  stages?: StageScore[];
} & QuestionScore;

/** One publication of the result, without its rows. */
export type ResultVersion = {
  competitionId: string;
  version: number;
  publishedAt: string;
  publishedByName: string;
  /** Why the version before was corrected. */
  reason?: string;
  /** How many Entrants it ranks. */
  entrants: number;
};

export type Result = ResultVersion & { composite?: ResultComposite; rows: ResultRow[] };

/** What a publication would write now. */
export type ResultPreview = {
  /** Sent back with the publication, so core writes this result or none (409 `result_changed`). */
  basedOn: string;
  /** The version it would be; from 2 on it needs a reason. */
  version: number;
  nothingToPublish: boolean;
  composite?: ResultComposite;
  rows: ResultRow[];
  /**
   * `last_stage_empty` (nobody has gone on to the last Stage: refused, nothing to publish),
   * `unscored_entrants` (left out), `missing_stage_scores` (0 from a Stage of a composite result),
   * `shared_ranks`, `partially_judged` (not all of its judges have scored it), the teams outside the limits (`team_too_small`, `team_too_large`), and of the
   * Awards `ranks_without_award`, `awards_without_entrant` (its `awardIds`),
   * `recipients_not_in_result` and `organizer_awards`; none of those stops a publication.
   */
  warnings: Array<{ code: string; entrantIds: string[]; awardIds?: string[] }>;
};

export type EntrantCandidate = {
  ticketId: string;
  displayName: string;
  ticketType: string;
  checkedIn: boolean;
  /** Already an Entrant of this Competition. */
  entrant: boolean;
};

/** Whom `addArrivals` adds: who came in, or every registration. */
export type ArrivalScope = 'checked_in' | 'all';

/** One score core refused in `scoreMany`: `index` is its place in the items. */
export type ScoreRefusal = {
  index: number;
  code: string;
  /** With `score_changed`: the live Entry another organizer wrote meanwhile, null without one. */
  current?: CompetitionEntry | null;
};

/** The most scores core takes in one request. */
export const SCORES_MAX = 500;

/** What a list of teams makes, or would make: its teams, and the rows that refuse it. */
export type TeamImport = {
  dryRun: boolean;
  teams: Array<{
    teamName: string;
    /** `line`: the row of the list that names them, the column names' being 1. */
    members: Array<{ line: number; ticketId: string; displayName: string }>;
  }>;
  errors: TeamImportError[];
};

export type TeamImportError = { line: number; code: string };

/** What may be said of a Competition's Entrants when it is made or edited; a limit of 0 is none. */
export type EntrantSettings = { entrantMode?: string; teamMin?: number; teamMax?: number };

const competition = (id: string) => `/v1/competitions/${encodeURIComponent(id)}`;

/**
 * The next reads of the competition (its ranking, entrants, scores, history) ask core again, and
 * those of its Event's list, which has it too.
 */
export const forgetReads = ({ id, eventId }: Pick<Competition, 'id' | 'eventId'>) => {
  dropCoreReads(competition(id));
  dropCoreReads(`/v1/events/${encodeURIComponent(eventId)}/competitions`);
};

export type CompetitionMove = 'open' | 'start' | 'close' | 'reopen';

export const competitionsApi = {
  /** `inactive`: the archived ones alone (who may archive restores them from there). */
  listByEvent: (eventId: string, lifecycle?: 'inactive', init?: RequestInit) =>
    coreFetch<Competition[]>(
      `/v1/events/${encodeURIComponent(eventId)}/competitions${lifecycle ? `?lifecycle=${lifecycle}` : ''}`,
      init,
    ),
  /**
   * A draft in the Event from a Competition of any Event the caller manages, its stages with it.
   * The same `id`, source and Event again answers the copy it made. 404: the source is archived
   * or out of reach; 409 `event_cancelled`, `competition_conflict` (`id` is another one's).
   */
  copy: (eventId: string, body: { id: string; sourceCompetitionId: string; name?: string }) =>
    coreFetch<Competition>(`/v1/events/${encodeURIComponent(eventId)}/competitions/copy`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  create: (eventId: string, body: { name: string; description?: string } & EntrantSettings) =>
    coreFetch<Competition>(`/v1/events/${encodeURIComponent(eventId)}/competitions`, {
      method: 'POST',
      body: JSON.stringify({ entrantMode: 'individual', ...body }),
    }),
  /** As it is now, past the read cache: a score just written may have changed `unpublishedChanges`. */
  get: (id: string) => coreFetch<Competition>(competition(id), { cache: 'no-store' }),
  /** `entrantMode` only without Entrants (409 `entrants_exist`), all three until it starts. */
  update: (
    id: string,
    body: { name?: string; description?: string; publicResults?: boolean } & EntrantSettings,
  ) => coreFetch<Competition>(competition(id), { method: 'PATCH', body: JSON.stringify(body) }),
  move: (id: string, to: CompetitionMove) =>
    coreFetch<Competition>(`${competition(id)}/${to}`, { method: 'POST' }),
  /** Into the Series, out of the one it was in; null takes it out. */
  setSeries: (id: string, seriesId: string | null) =>
    coreFetch<Competition>(`${competition(id)}/series`, {
      method: 'PUT',
      body: JSON.stringify({ seriesId }),
    }),
  cancel: (id: string, reason: string) =>
    coreFetch<Competition>(`${competition(id)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  /** Hidden from the reads, its status kept (204); restore brings it back (200, the competition). */
  archive: (id: string) => coreFetch<void>(`${competition(id)}/archive`, { method: 'POST' }),
  restore: (id: string) => coreFetch<Competition>(`${competition(id)}/restore`, { method: 'POST' }),
  candidates: (id: string, query = '') => {
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim().slice(0, 100));
    const q = params.toString();
    return coreFetch<EntrantCandidate[]>(
      `${competition(id)}/entrant-candidates${q ? `?${q}` : ''}`,
    );
  },
  addEntrants: (id: string, ticketIds: string[]) =>
    coreFetch<Entrant[]>(`${competition(id)}/entrants`, {
      method: 'POST',
      body: JSON.stringify({ ticketIds }),
    }),
  /**
   * An Entrant for each registration of the scope that is in none yet. `skipped` counts those who
   * are in one (withdrawn and disqualified too) and deleted accounts; sent again it adds nobody
   * twice. 409 `entrant_mode`: only teams enter.
   */
  addArrivals: (id: string, scope: ArrivalScope) =>
    coreFetch<{ added: Entrant[]; skipped: number }>(
      `${competition(id)}/entrants/from-attendance`,
      { method: 'POST', body: JSON.stringify({ scope }) },
    ),
  /** One team of all the tickets. 409 `team_name_taken`, `ticket_taken`, `entrant_mode`. */
  addTeam: (id: string, teamName: string, ticketIds: string[]) =>
    coreFetch<Entrant[]>(`${competition(id)}/entrants`, {
      method: 'POST',
      body: JSON.stringify({ kind: 'team', teamName, ticketIds }),
    }),
  /** Renames a team and moves its members, all or none; nobody their own team (403 `own_entrant`). */
  changeTeam: (
    id: string,
    entrantId: string,
    body: {
      teamName?: string;
      addTicketIds?: string[];
      removeTicketIds?: string[];
      reason?: string;
    },
  ) =>
    coreFetch<Entrant>(`${competition(id)}/entrants/${encodeURIComponent(entrantId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  /**
   * The teams of a list, a CSV file's text or pasted rows; `dryRun` writes nothing. One bad row
   * refuses it all: 400 `team_import_refused` with `errors`. core keeps nothing of the list.
   */
  importTeams: (id: string, text: string, { dryRun }: { dryRun: boolean }) =>
    coreFetch<TeamImport>(`${competition(id)}/entrants/import${dryRun ? '?dryRun=true' : ''}`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),
  /**
   * A score: the first one without `replacesId`; a correction names the live Entry it replaces
   * and says why. 409 `score_changed` carries the live Entry another organizer wrote meanwhile.
   */
  score: (
    id: string,
    body: {
      entrantId: string;
      stageId?: string;
      points: number;
      replacesId?: string;
      reason?: string;
    },
  ) =>
    coreFetch<CompetitionEntry>(`${competition(id)}/scores`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /**
   * First scores of up to `SCORES_MAX` Entrants, all or none: one refused item refuses them all
   * and the problem's `errors` lists every one (`ScoreRefusal`). The same `key` writes once.
   */
  scoreMany: (
    id: string,
    items: Array<{ entrantId: string; points: number }>,
    key: string,
    stageId?: string,
  ) =>
    coreFetch<CompetitionEntry[]>(`${competition(id)}/scores/bulk`, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify({ stageId, items }),
    }),
  /** Takes a live score back with its reason, nothing written instead; already revoked: 409. */
  revoke: (id: string, entryId: string, reason: string) =>
    coreFetch<CompetitionEntry>(
      `${competition(id)}/entries/${encodeURIComponent(entryId)}/revoke`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),
  /**
   * Writes a revoked score or verdict again, as a new row with its reason. 409 `score_changed`: the
   * Entrant has another live score by now (`current`), nothing is written; `competition_conflict`:
   * the verdict is back already.
   */
  restoreEntry: (id: string, entryId: string, reason: string) =>
    coreFetch<CompetitionEntry>(
      `${competition(id)}/entries/${encodeURIComponent(entryId)}/restore`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),
  entries: (id: string) => coreFetch<CompetitionEntry[]>(`${competition(id)}/entries`),
  /** Everyone added, those withdrawn or disqualified too (the leaderboard leaves them out). */
  entrants: (id: string) => coreFetch<Entrant[]>(`${competition(id)}/entrants`),
  /** Past the read cache: who is named what decides whom a mail goes to. */
  entrantsNow: (id: string) =>
    coreFetch<Entrant[]>(`${competition(id)}/entrants`, { cache: 'no-store' }),
  moveEntrant: (id: string, entrantId: string, move: EntrantMove, reason: string) =>
    coreFetch<Entrant>(`${competition(id)}/entrants/${encodeURIComponent(entrantId)}/${move}`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  /** Oldest first, revoked ones too; past the read cache, which would hide another manager's. */
  adjustments: (id: string) =>
    coreFetch<Adjustment[]>(`${competition(id)}/adjustments`, { cache: 'no-store' }),
  /** The same `key` with the same body writes one row, however often it is sent. */
  adjust: (id: string, body: AdjustmentInput, key: string) =>
    coreFetch<Adjustment>(`${competition(id)}/adjustments`, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(body),
    }),
  revokeAdjustment: (id: string, adjustmentId: string, reason: string) =>
    coreFetch<Adjustment>(
      `${competition(id)}/adjustments/${encodeURIComponent(adjustmentId)}/revoke`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),
  /** The longest assigned first; those whose right ended stay until taken back. */
  staff: (id: string) =>
    coreFetch<CompetitionStaff[]>(`${competition(id)}/staff`, { cache: 'no-store' }),
  /** 409 `staff_assigned`, `staff_expired`; 400 `competition_invalid` (`staff_not_member`…). */
  grantStaff: (id: string, userId: string) =>
    coreFetch<CompetitionStaff>(`${competition(id)}/staff`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),
  /** 404 `staff_not_found`: no longer staff. */
  revokeStaff: (id: string, userId: string) =>
    coreFetch<void>(`${competition(id)}/staff/${encodeURIComponent(userId)}`, { method: 'DELETE' }),
  /** Members by name, 3 to 64 characters; at most ten. */
  staffCandidates: (id: string, query: string) =>
    coreFetch<StaffCandidate[]>(
      `${competition(id)}/staff-candidates?q=${encodeURIComponent(query.trim())}`,
      { cache: 'no-store' },
    ),
  /**
   * The Competitions the reader is staff of now, the Event that starts last first. None over a
   * core without staff, which reads `mine-staff` as a Competition's id (400, 404).
   */
  mineStaff: () =>
    coreFetch<StaffedCompetition[]>('/v1/competitions/mine-staff').catch((err: unknown) => {
      if (err instanceof ProblemError && [400, 403, 404].includes(err.status)) return [];
      throw err;
    }),
  /** Who changed the competition, latest first; 404 from a core without it. */
  history: (id: string) => coreFetch<CompetitionEvent[]>(`${competition(id)}/history`),
  /** The first Stage's without `stageId`. */
  leaderboard: (id: string, stageId?: string) =>
    coreFetch<Leaderboard>(
      `${competition(id)}/leaderboard${stageId ? `?stageId=${encodeURIComponent(stageId)}` : ''}`,
    ),
  /** Never from the read cache: what is published is what was seen here. */
  previewResult: (id: string) =>
    coreFetch<ResultPreview>(`${competition(id)}/results/preview`, { cache: 'no-store' }),
  /** Writes the previewed result as a new version, never edited after; closes a running one. */
  publishResult: (id: string, body: { basedOn: string; reason?: string }) =>
    coreFetch<Result>(`${competition(id)}/results`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** Latest first, without their rows. */
  results: (id: string) =>
    coreFetch<ResultVersion[]>(`${competition(id)}/results`, { cache: 'no-store' }),
  result: (id: string, version: number) =>
    coreFetch<Result>(`${competition(id)}/results/${version}`, { cache: 'no-store' }),
  /**
   * Takes the name out of every version, those to come too; for good. Sent again it is 204. With
   * `ticketId` one member's of a team, whose own name stays.
   */
  hideName: (id: string, entrantId: string, reason: string, ticketId?: string) =>
    coreFetch<void>(`${competition(id)}/results/names/${encodeURIComponent(entrantId)}/hide`, {
      method: 'POST',
      body: JSON.stringify({ reason, ticketId }),
    }),
};

/** Whether core publishes results: an older one sends none of their fields. */
export const keepsResults = ({ publicResults }: Competition) => publicResults !== undefined;

/** A Competition's own page, for its staff: the Event's pages are closed to them. */
export const staffedCompetitionHref = (id: string) =>
  `/events/competitions/${encodeURIComponent(id)}`;

/** Whether core has staff: an older one does not say who assigns them. */
export const knowsStaff = ({ can }: Competition) => can?.assignStaff !== undefined;

/** Whether core takes teams: an older one sends no limits. */
export const knowsTeams = ({ teamMin }: Competition) => teamMin !== undefined;

export const isTeam = ({ kind }: { kind?: string }) => kind === 'team';

/** What the Entrants of a Competition are called, by its `entrantMode`. */
export type EntrantWords = { title: string; one: string; of: string; to: string; many: string };

export function entrantWords(mode: string): EntrantWords {
  switch (mode) {
    case 'team':
      return { title: 'Takım', one: 'takım', of: 'takımın', to: 'takıma', many: 'takımlar' };
    case 'both':
      return {
        title: 'Katılımcı',
        one: 'katılımcı',
        of: 'katılımcının',
        to: 'katılımcıya',
        many: 'katılımcılar',
      };
    default:
      return { title: 'Katılımcı', one: 'kişi', of: 'kişinin', to: 'kişiye', many: 'kişiler' };
  }
}

/** `can.publish` is the right alone; the status decides too (docs/competitions.md). */
export const publishable = ({ can, status }: Competition) =>
  can?.publish === true && (status === 'running' || status === 'closed');

export const COMPETITION_STATUS_KIND: Record<CompetitionStatus, StatusChipKind> = {
  draft: 'draft',
  open: 'upcoming',
  running: 'live',
  closed: 'ended',
  cancelled: 'cancelled',
};

export const COMPETITION_STATUS_LABELS: Record<CompetitionStatus, string> = {
  draft: 'Taslak',
  open: 'Katılıma açık',
  running: 'Sürüyor',
  closed: 'Kapandı',
  cancelled: 'İptal',
};

/** Who sees the table until the result is published, in the order offered. */
export const VISIBILITY_LABELS: Record<TableVisibility, string> = {
  hidden: 'Kimse',
  live: 'Herkes, canlı',
  frozen: 'Herkes, bir ana kadar',
  participants: 'Yalnız yarışanlar',
};

/** The next steps a status offers (docs/competitions.md "Status"), in the order shown. */
export function competitionMoves(status: CompetitionStatus): CompetitionMove[] {
  switch (status) {
    case 'draft':
      return ['open', 'start'];
    case 'open':
      return ['start', 'close'];
    case 'running':
      return ['close'];
    case 'closed':
      return ['reopen'];
    default:
      return [];
  }
}

export const MOVE_LABELS: Record<CompetitionMove, string> = {
  open: 'Katılıma aç',
  start: 'Başlat',
  close: 'Kapat',
  reopen: 'Yeniden aç',
};

/**
 * "1.250" is one thousand two hundred and fifty as the panel writes it, and one and a quarter as
 * some keyboards do: it is neither until the reader says which. "0.250" can only be a decimal.
 */
const EITHER = /^-?[1-9]\d{0,2}\.\d{3}$/;

/** What a points box says of a text `parsePoints` does not take. */
export function pointsProblem(raw: string): string {
  const text = raw.trim();
  return EITHER.test(text)
    ? `Binlikse ${text.replace('.', '')}, ondalıksa ${text.replace('.', ',')} yaz.`
    : 'En çok üç ondalıklı bir sayı yaz.';
}

/**
 * Points as core takes them: a number with at most three decimals, after a comma or a dot. Dots
 * group the thousands where they can mean nothing else ("1.250,5", "1.250.000"). null for anything
 * else, a text that may be read two ways too (`pointsProblem`).
 */
export function parsePoints(raw: string): number | null {
  const typed = raw.trim();
  if (EITHER.test(typed)) return null;
  const grouped = /^-?[1-9]\d{0,2}(\.\d{3})+(,\d{1,3})?$/.test(typed);
  const text = (grouped ? typed.replaceAll('.', '') : typed).replace(',', '.');
  if (!/^-?\d{1,10}(\.\d{1,3})?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) && Math.abs(value) <= 1_000_000_000 ? value : null;
}

export const formatPoints = (value: number | null) =>
  value === null ? '—' : new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 3 }).format(value);

/** Points as a box is typed in: the comma, no dots between the thousands (`parsePoints`). */
export const pointsText = (value: number | null) =>
  value === null ? '' : String(value).replace('.', ',');

/** A change of the score with its sign: "−10", "+5". */
export const formatChange = (value: number) =>
  `${value < 0 ? '−' : value > 0 ? '+' : ''}${formatPoints(Math.abs(value))}`;

/** Whether Entrants may still join: not once closed or cancelled. */
export const takesEntrants = (status: CompetitionStatus) =>
  status === 'draft' || status === 'open' || status === 'running';
