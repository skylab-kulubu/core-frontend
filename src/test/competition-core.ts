import type {
  Competition,
  CompetitionMove,
  Leaderboard,
  LeaderboardRow,
  TableView,
} from '@/lib/api/competitions';

/** What core refuses with: the test makes its own problem of it. */
export type Refusal = { status: number; code: string; reason?: string };
export const refuse = (status: number, code: string, reason?: string): never => {
  throw { status, code, ...(reason ? { reason } : {}) } satisfies Refusal;
};

/** As an answer has it: what is undefined is not there. */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const FROM: Record<CompetitionMove, { from: string[]; to: Competition['status'] }> = {
  open: { from: ['draft'], to: 'open' },
  start: { from: ['draft', 'open'], to: 'running' },
  close: { from: ['draft', 'open', 'running'], to: 'closed' },
  reopen: { from: ['closed'], to: 'running' },
};

/**
 * A stand-in core of one Competition of one Stage, for Jest and the browser specs of who sees its
 * table. As in core (service.go, stage.go, visibility.go): from which status it moves to which; the
 * reason of a cancellation, and of another choice once it runs; the freeze within the contest's
 * time; a Stage changed since it was read; and the table outside, worked out at each read.
 *
 * Not in it: who may do it, the lengths and forms of what is sent, publishing a result (it can only
 * start with one), an archived Event, scores and rules: the rows stay as given, and other times ask
 * for the reason of any running contest, where core asks by its scores.
 */
export function competitionCore(
  start: Competition,
  rows: LeaderboardRow[],
  now: () => number = Date.now,
) {
  let competition = copy(start);
  let closedAt: number | null = null;
  let changes = 0;
  /** Whether its Event is published and the site's pages are on. */
  let shown = true;

  const at = (iso?: string | null) => (iso ? Date.parse(iso) : null);
  const view = (): TableView => {
    const { status, publicResults, latestResult, stages } = competition;
    const { visibility, freezeAt } = stages![0];
    const hidden: TableView = { state: 'hidden', audience: 'nobody', asOf: null };
    if (!shown || (status !== 'running' && status !== 'closed')) return hidden;
    let audience: TableView['audience'] = 'nobody';
    if (visibility === 'participants') audience = 'participants';
    else if (publicResults && visibility !== 'hidden') audience = 'everyone';
    if (latestResult)
      return { state: 'published', audience: publicResults ? 'everyone' : audience, asOf: null };
    if (audience === 'nobody' || (status === 'closed' && closedAt === null)) return hidden;
    let until = visibility === 'frozen' ? at(freezeAt) : null;
    let state: TableView['state'] = until !== null && now() >= until ? 'frozen' : 'live';
    if (status === 'closed') {
      state = 'ended';
      until = Math.min(until ?? Infinity, closedAt!);
    }
    return { state, audience, asOf: state === 'live' ? null : new Date(until!).toISOString() };
  };
  const save = (next: Partial<Competition>) => {
    competition = { ...competition, ...next };
    return copy(competition);
  };

  return {
    get: () => copy(competition),
    leaderboard: (): Leaderboard => {
      const outside = view();
      const same = outside.state === 'live' && outside.audience === 'everyone';
      return {
        competitionId: competition.id,
        stageId: competition.stages![0].id,
        strategy: competition.stages![0].strategy,
        public: outside,
        aheadOfPublic: !same || rows.some(({ rank }) => rank === null),
        rows,
      };
    },
    move: (to: CompetitionMove) => {
      if (!FROM[to].from.includes(competition.status)) refuse(409, 'competition_status');
      closedAt = to === 'close' ? now() : null;
      return save({ status: FROM[to].to });
    },
    cancel: (reason?: string) => {
      if (!reason?.trim()) refuse(400, 'reason_required');
      if (competition.status === 'cancelled') refuse(409, 'competition_status');
      return save({ status: 'cancelled' });
    },
    update: (body: { publicResults?: boolean }) => save(body),
    updateStage: (body: {
      visibility?: string;
      freezeAt?: string;
      startsAt?: string | null;
      endsAt?: string | null;
      basedOn?: string;
      configVersion?: number;
      reason?: string;
    }) => {
      const old = competition.stages![0];
      if (competition.status === 'cancelled') refuse(409, 'competition_status');
      if (body.basedOn !== undefined && body.basedOn !== old.updatedAt)
        refuse(409, 'stage_changed');
      if (body.configVersion !== undefined && body.configVersion !== old.configVersion)
        refuse(409, 'stage_changed');
      const stage = copy(old);
      if (body.startsAt !== undefined) stage.startsAt = body.startsAt ?? undefined;
      if (body.endsAt !== undefined) stage.endsAt = body.endsAt ?? undefined;
      const rescored = stage.startsAt !== old.startsAt || stage.endsAt !== old.endsAt;
      if (body.visibility !== undefined) {
        stage.visibility = body.visibility as typeof stage.visibility;
        if (body.visibility !== 'frozen') stage.freezeAt = undefined;
      }
      if (body.freezeAt !== undefined) stage.freezeAt = body.freezeAt;
      const freeze = at(stage.freezeAt);
      const invalid = (reason: string) => refuse(400, 'competition_invalid', reason);
      if (stage.visibility === 'frozen' && freeze === null) invalid('stage_freeze_required');
      if (freeze !== null) {
        if (stage.visibility !== 'frozen') invalid('stage_freeze_invalid');
        if (freeze < (at(stage.startsAt) ?? -Infinity) || freeze > (at(stage.endsAt) ?? Infinity))
          invalid('stage_freeze_invalid');
      }
      const showsAnother =
        stage.visibility !== old.visibility || at(old.freezeAt) !== at(stage.freezeAt);
      if (!showsAnother && !rescored) return copy(competition);
      if (
        (competition.status === 'running' || competition.status === 'closed') &&
        !body.reason?.trim()
      )
        refuse(400, 'reason_required');
      changes += 1;
      // Microseconds, as core writes them: a Date in between would cut them
      stage.updatedAt = `2026-10-02T17:3${changes}:00.654321Z`;
      if (rescored) stage.configVersion = (stage.configVersion ?? 0) + 1;
      return save({ stages: [stage] });
    },
    /** The Event taken back to a draft, or the site's pages switched off. */
    hide: () => {
      shown = false;
    },
  };
}
