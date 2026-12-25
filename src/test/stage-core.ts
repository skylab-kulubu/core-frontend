import type { AdvanceInput, Advancement, CompositeInput } from '@/lib/api/competition-stages';
import type {
  Competition,
  CompetitionEntry,
  Leaderboard,
  LeaderboardRow,
  TableView,
} from '@/lib/api/competitions';
import { refuse } from './competition-core';

/** 409 `advance_changed`: whom the rule takes now comes with it. */
export type AdvanceChanged = { status: 409; code: 'advance_changed'; entrantIds: string[] };

/** As an answer has it: what is undefined is not there. */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const MINUTE = 60_000;

/**
 * A stand-in core of a Competition of several Stages scored by hand, for Jest and the browser
 * specs. As in core (advancement.go, stage.go): everybody is in the first Stage and who advanced in
 * a later one; one live advancement of a Stage at a time, taken back from the last; whoever shares
 * the last place goes on too, and nobody goes when others than sent meet the rule; a Stage's scores
 * stay when it is left or archived, and count for who is in it; the `id` of a new Stage makes the
 * same request again the same Stage.
 *
 * Not in it: who may do it but for `own`, the Entrant the writer is in; the lengths and forms of
 * what is sent; penalties, questions, and what a composite result comes to; freezing, publishing
 * and the Event: the table outside is live, or nobody's.
 */
export function stageCore(
  start: Competition,
  people: { entrantId: string; displayName: string }[],
  { own }: { own?: string } = {},
) {
  let competition = copy(start);
  let entries: CompetitionEntry[] = [];
  let past: Advancement[] = [];
  let clock = Date.parse('2026-10-02T18:00:00Z');
  const now = () => new Date((clock += MINUTE)).toISOString();

  const live = () => past.filter((one) => !one.revokedAt);
  const at = (stageId: string) => {
    const found = competition.stages.findIndex((stage) => stage.id === stageId);
    return found < 0 ? refuse(404, 'stage_not_found') : found;
  };
  const inStage = (stageId: string) => {
    const into = live().find((one) => one.toStageId === stageId);
    return people.filter(
      ({ entrantId }) => at(stageId) === 0 || into?.entrantIds.includes(entrantId),
    );
  };
  const rows = (stageId: string): LeaderboardRow[] => {
    const scored = inStage(stageId).map((person) => ({
      ...person,
      entry: entries.find(
        (one) => one.stageId === stageId && one.entrantId === person.entrantId && !one.revokedAt,
      ),
    }));
    const above = (points: number) =>
      scored.filter(({ entry }) => entry && entry.points > points).length;
    return scored
      .map(({ entry, ...person }) => ({
        ...person,
        rank: entry ? above(entry.points) + 1 : null,
        score: entry?.points ?? null,
        rawScore: entry?.points ?? null,
        entryId: entry?.id ?? null,
      }))
      .sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity));
  };
  const meets = (stageId: string, { rule, n = 0, threshold = 0 }: Omit<AdvanceInput, 'reason'>) =>
    rows(stageId)
      .filter(({ rank, score }) =>
        rule === 'top_n' ? rank !== null && rank <= n : score !== null && score >= threshold,
      )
      .map((row) => row.entrantId);
  const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();
  /** The last Stage somebody is in: the one before gives way with the advancement to it. */
  const outside = () =>
    competition.stages.findLast(
      (stage, i) => i === 0 || live().some((one) => one.toStageId === stage.id),
    )!;
  const view = (): TableView => {
    const stage = outside();
    const shown =
      competition.status === 'running' && competition.publicResults && stage.visibility === 'live';
    return {
      ...(shown
        ? { state: 'live', audience: 'everyone' }
        : { state: 'hidden', audience: 'nobody' }),
      ...(competition.stages.length > 1 ? { stageId: stage.id } : {}),
    };
  };
  const answer = (one: Advancement) => ({
    ...copy(one),
    outdated:
      !one.revokedAt &&
      one.rule !== 'manual' &&
      competition.stages.some((stage) => stage.id === one.stageId) &&
      !same(meets(one.stageId, one), one.entrantIds),
  });
  /** No Stage before the one ahead of it ends. */
  const inOrder = (stages: Competition['stages']) => {
    let after: number | null = null;
    for (const { startsAt, endsAt } of stages) {
      const from = startsAt ?? endsAt;
      const to = endsAt ?? startsAt;
      if (!from || !to) continue;
      if (after !== null && Date.parse(from) < after) refuse(409, 'stage_overlap');
      after = Date.parse(to);
    }
  };
  const save = (stages: Competition['stages']) => {
    competition = {
      ...competition,
      stages: stages.map((stage, i) => ({ ...stage, position: i + 1 })),
    };
    return copy(competition);
  };
  const reasoned = (reason?: string) => {
    if (!reason?.trim()) refuse(400, 'reason_required');
  };
  const writable = () => {
    if (competition.status === 'cancelled') refuse(409, 'competition_status');
  };

  return {
    get: () => copy(competition),
    entries: () => copy(entries),
    leaderboard: (stageId = competition.stages[0].id): Leaderboard => {
      const table = rows(stageId);
      const stage = competition.stages[at(stageId)];
      const shown = view();
      return {
        competitionId: competition.id,
        stageId,
        strategy: stage.strategy,
        public: shown,
        aheadOfPublic:
          shown.state !== 'live' || stage !== outside() || table.some(({ rank }) => rank === null),
        rows: table,
      };
    },
    /** `POST …/scores`, and another organizer's. */
    score: (body: { entrantId: string; stageId?: string; points: number; replacesId?: string }) => {
      writable();
      const stageId = body.stageId ?? competition.stages[0].id;
      if (!inStage(stageId).some((one) => one.entrantId === body.entrantId))
        refuse(400, 'competition_invalid', 'entrant_not_in_stage');
      const old = entries.find(
        (one) => one.stageId === stageId && one.entrantId === body.entrantId && !one.revokedAt,
      );
      if (old?.id !== body.replacesId) refuse(409, 'score_changed');
      const entry = {
        id: `p${entries.length + 1}`,
        stageId,
        entrantId: body.entrantId,
        points: body.points,
        recordedAt: now(),
      };
      entries = [
        ...entries.map((one) => (one === old ? { ...one, revokedAt: entry.recordedAt } : one)),
        entry,
      ];
      return copy(entry);
    },
    add: (body: { id?: string; name: string; startsAt?: string; endsAt?: string }) => {
      if (!body.name.trim()) refuse(400, 'competition_invalid', 'name_required');
      if (!['draft', 'open', 'running'].includes(competition.status))
        refuse(409, 'competition_status');
      if (competition.stages.some((stage) => stage.id === body.id)) return copy(competition);
      if (competition.stages.length >= 10) refuse(400, 'competition_invalid', 'too_many_stages');
      const stages = [
        ...competition.stages,
        {
          id: `st${competition.stages.length + 1}`,
          ...body,
          position: competition.stages.length + 1,
          strategy: 'manual',
          config: {},
          configVersion: 1,
          visibility: 'hidden' as const,
          updatedAt: now(),
        },
      ];
      inOrder(stages);
      return save(stages);
    },
    updateStage: (
      stageId: string,
      body: {
        name?: string;
        startsAt?: string | null;
        endsAt?: string | null;
        basedOn?: string;
        reason?: string;
      },
    ) => {
      writable();
      const old = competition.stages[at(stageId)];
      if (body.basedOn !== undefined && body.basedOn !== old.updatedAt)
        refuse(409, 'stage_changed');
      const moves = body.startsAt !== undefined || body.endsAt !== undefined;
      const next = {
        ...old,
        name: body.name ?? old.name,
        startsAt: body.startsAt === undefined ? old.startsAt : (body.startsAt ?? undefined),
        endsAt: body.endsAt === undefined ? old.endsAt : (body.endsAt ?? undefined),
        updatedAt: now(),
      };
      const stages = competition.stages.map((stage) => (stage === old ? next : stage));
      inOrder(stages);
      if (
        moves &&
        (['running', 'closed'].includes(competition.status) ||
          entries.some((one) => one.stageId === stageId && !one.revokedAt))
      )
        reasoned(body.reason);
      return save(stages);
    },
    archive: (stageId: string, reason?: string) => {
      writable();
      if (at(stageId) === 0) refuse(409, 'first_stage');
      if (live().some((one) => [one.stageId, one.toStageId].includes(stageId)))
        refuse(409, 'stage_advanced');
      if (competition.status !== 'draft' && competition.status !== 'open') reasoned(reason);
      return save(competition.stages.filter((stage) => stage.id !== stageId));
    },
    /** The rule alone: what it makes of the scores is not in it. */
    compose: ({ weights = [], reason, ...rule }: CompositeInput) => {
      writable();
      const { stages } = competition;
      const invalid = (why: string) => refuse(400, 'competition_invalid', why);
      if (weights.some(({ stageId }) => !stages.some((stage) => stage.id === stageId)))
        refuse(400, 'unknown_stage');
      if (stages.length < 2) invalid('composite_needs_stages');
      const weightOf = (id: string) => weights.find((one) => one.stageId === id)?.weight;
      if (rule.kind === 'weighted_sum') {
        const kinds = stages.map(({ strategy, config }) => `${strategy} ${config?.preset}`);
        if (rule.normalization === 'none' && new Set(kinds).size > 1)
          invalid('normalization_required');
        const sum = weights.reduce((total, { weight }) => total + weight, 0);
        if (stages.some(({ id }) => weightOf(id) === undefined) || Math.abs(sum - 100) > 1e-6)
          invalid('stage_weights_invalid');
      }
      if (['running', 'closed'].includes(competition.status) || entries.some((e) => !e.revokedAt))
        reasoned(reason);
      competition = { ...competition, composite: rule };
      return save(stages.map((stage) => ({ ...stage, weight: weightOf(stage.id) })));
    },
    advancements: () => past.map(answer).reverse(),
    advance: (stageId: string, body: AdvanceInput) => {
      reasoned(body.reason);
      writable();
      const next = competition.stages[at(stageId) + 1];
      if (!next) refuse(409, 'no_next_stage');
      if (live().some((one) => one.stageId === stageId)) refuse(409, 'stage_advanced');
      const manual = body.rule === 'manual';
      if (manual && body.entrantIds.includes(own ?? '')) refuse(403, 'own_entrant');
      const entrantIds = manual ? body.entrantIds : meets(stageId, body);
      if (!same(entrantIds, body.entrantIds))
        throw { status: 409, code: 'advance_changed', entrantIds } satisfies AdvanceChanged;
      if (!entrantIds.length) refuse(409, 'nobody_advances');
      const made: Advancement = {
        ...body,
        id: `g${past.length + 1}`,
        stageId,
        toStageId: next.id,
        recordedAt: now(),
        outdated: false,
      };
      past = [...past, made];
      return answer(made);
    },
    revoke: (id: string, reason?: string) => {
      reasoned(reason);
      writable();
      const old = past.find((one) => one.id === id) ?? refuse(404, 'not_found');
      if (old.revokedAt) refuse(409, 'competition_conflict');
      if (live().some((one) => one.stageId === old.toStageId)) refuse(409, 'stage_advanced');
      const taken = { ...old, revokedAt: now() };
      past = past.map((one) => (one === old ? taken : one));
      return answer(taken);
    },
  };
}

/** What the core answers a request under `/v1/competitions/{id}` with, as it goes over the wire. */
export function stageAnswer(
  core: ReturnType<typeof stageCore>,
  method: string,
  url: URL,
  // Each route's own; the panel's types say what they take
  body: any,
): { status: number; json: unknown } {
  const [, , , , ...parts] = url.pathname.split('/');
  const [what, id = '', action] = parts;
  const route = `${method} ${[what, id && ':id', action].filter(Boolean).join('/')}`.trimEnd();
  const answers: Record<string, [number, () => unknown]> = {
    GET: [200, core.get],
    'GET entries': [200, core.entries],
    'GET leaderboard': [200, () => core.leaderboard(url.searchParams.get('stageId') ?? undefined)],
    'GET advancements': [200, core.advancements],
    ...Object.fromEntries(
      ['adjustments', 'entrants', 'history', 'imports', 'results', 'staff'].map((list) => [
        `GET ${list}`,
        [200, () => []],
      ]),
    ),
    'POST scores': [201, () => core.score(body)],
    'PUT composite': [200, () => core.compose(body)],
    'POST stages': [201, () => core.add(body)],
    'PATCH stages/:id': [200, () => core.updateStage(id, body)],
    'POST stages/:id/archive': [200, () => core.archive(id, body.reason)],
    'POST stages/:id/advance': [201, () => core.advance(id, body)],
    'POST advancements/:id/revoke': [200, () => core.revoke(id, body.reason)],
  };
  try {
    const [status, answer] = answers[route] ?? refuse(404, 'route_not_found');
    return { status, json: answer() };
  } catch (refused) {
    const { status } = refused as { status?: number };
    if (!status) throw refused;
    return { status, json: { title: 'Refused', ...(refused as object) } };
  }
}
