import type { Judge, JudgeCandidate, Judging } from '@/lib/api/competition-judging';
import type { Question } from '@/lib/api/competition-questions';
import type { Competition, LeaderboardRow } from '@/lib/api/competitions';
import { refuse } from './competition-core';
import { MANUAL, PROBLEMS, RUBRIC } from './competition-strategies';
import { submissionCore } from './submission-core';

/** As an answer has it: what is undefined is not there. */
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

type Stage = Competition['stages'][number];

/** What a judge gave a version: the points of each criterion by its id, or the place. */
export type Given = {
  judgeId: string;
  submissionId: string;
  points?: Record<string, number>;
  pick?: number;
  comment?: string;
};

export const judgeOf = (id: string, name: string, values: Partial<Judge> = {}): Judge => ({
  id,
  userId: `u-${id}`,
  name,
  stageIds: [],
  assignedAt: '2026-12-20T09:00:00Z',
  assignedByName: 'Deniz Örnek',
  ...values,
});

export const criterionOf = (
  id: string,
  position: number,
  name: string,
  values: Partial<Question> = {},
): Question => ({ id, position, key: id, name, config: {}, ...values });

/**
 * A stand-in core of a Stage (`st1`) that judges score, over `submissionCore`, for Jest and the
 * browser, with who judges and how far they are. As in core (docs/competition-judging.md): the
 * method and the criteria are changed with a reason once it runs or somebody is scored, and the order of the criteria too; a rule without
 * criteria takes none; the table of a judged Stage is hidden; the last version alone counts, and
 * not one that was refused; the ranking is kept from an organizer who competes.
 *
 * A point outside its criterion's scale counts for nothing and makes the score partial. Where the
 * judges pick, a place past `picks` and points from before count for nothing and are not missed.
 * The score is rounded once from the exact averages, and `higher_item` tells equal ones apart.
 *
 * Not in it: a normalization and the other ways than the mean to put the judges' points together,
 * penalties, publishing.
 */
export function judgingCore({
  items: start = [],
  given = [],
  judges = [],
  accounts: directory = [],
  apart = [],
  closed = null,
  tellsAll = false,
  ended = false,
  off = false,
  stage: stageStart = {},
  ...options
}: Parameters<typeof submissionCore>[0] & {
  items?: Question[];
  given?: Given[];
  judges?: Judge[];
  /** Who has an account; those with a `guest` address are found by it alone. */
  accounts?: Array<Omit<JudgeCandidate, 'judge'> & { guest?: string }>;
  /** Whom a judge does not score. */
  apart?: Array<{ judgeId: string; entrantId: string; state: 'recused' | 'own_entrant' }>;
  /** Why the reader gets no ranking. */
  closed?: 'competes_here' | 'judges_here' | null;
  /** core from before it kept from who competes whose scores are left out. */
  tellsAll?: boolean;
  /** The Event is long over: core takes no judge. */
  ended?: boolean;
  /** core with the judging turned off. */
  off?: boolean;
  stage?: Partial<Stage>;
}) {
  let stage: Stage = {
    id: 'st1',
    position: 1,
    strategy: 'rubric',
    config: RUBRIC.presets[1].config,
    configVersion: 1,
    visibility: 'hidden',
    updatedAt: '2026-12-01T09:00:00Z',
    ...stageStart,
  };
  const base = submissionCore({
    ...options,
    competition: {
      ...options.competition,
      stages: [stage, ...(options.competition?.stages ?? []).slice(1)],
    },
  });
  const first = base.answer('GET', new URL('http://core/v1/competitions/c1'), null)
    .json as Competition;
  let items = copy(start);
  let made = 0;

  const judged = () => stage.strategy === 'rubric';
  const live = () => items.filter((one) => !one.archivedAt);
  const picks = () => (stage.config?.preset === 'mlh-stack' ? Number(stage.config.picks) : null);
  const countsOf = (entrantId: string) => {
    const [last] = base.versions(entrantId);
    if (!last || !['pending', 'accepted'].includes(last.status) || last.contentRemoved) return [];
    return given.filter(
      (one) =>
        one.submissionId === last.id &&
        !judges.some(({ id, scoresExcludedAt }) => id === one.judgeId && scoresExcludedAt),
    );
  };
  const scored = () => judged() && options.people.some(({ id }) => countsOf(id).length > 0);
  const competition = () =>
    copy({
      ...first,
      can: { ...(off ? {} : { assignJudges: true }), ...first.can },
      stages: [stage, ...(first.stages ?? []).slice(1)],
    } as Competition);

  const invalid = (reason: string) => refuse(400, 'competition_invalid', reason);
  const reasoned = (reason?: string) => {
    if ((['running', 'closed'].includes(first.status) || scored()) && !reason?.trim())
      refuse(400, 'reason_required');
  };
  /** What the Stage's rule does not take of an Item. */
  const fits = (one: Question, by = stage) => {
    if (by.strategy !== 'rubric') return;
    const extra = by.config?.preset === 'weighted' ? ['points', 'subtasks'] : null;
    if (
      by.config?.preset === 'mlh-stack' ||
      Object.keys(one.config).some((name) => !extra || extra.includes(name))
    )
      invalid('item_config_invalid');
  };

  /** Whether a point is on the criterion's scale as it is now. */
  const onScale = (points: number, { config }: Question) => {
    const [low, high] = stage.config?.preset === 'devpost' ? [1, 5] : (config.scale ?? [1, 10]);
    return points >= low && points <= high;
  };
  /** Whether what a judge gave is of the picks as they are now; a version seen and not picked too. */
  const picked = ({ pick = 0, points }: Given) => !points && pick <= (picks() ?? 0);
  const rows = (): LeaderboardRow[] => {
    const { tieChain = ['higher_item'] } = stage.config ?? {};
    const byItem = !picks() && (tieChain as string[]).includes('higher_item');
    const table = options.people
      .filter(({ status }) => (status ?? 'active') === 'active')
      .map(({ id, displayName }) => {
        const most = picks();
        // By judge, what counts of the last version
        const cards = countsOf(id).filter((one) => !most || picked(one));
        const all = cards.map(({ pick = 0, points }) => ({
          pick,
          points: live().flatMap((one) => {
            const value = points?.[one.id];
            return value === undefined || !onScale(value, one) ? [] : [[one.id, value]];
          }) as Array<[string, number]>,
        }));
        const scores = live().map(({ id: itemId, key, config }) => {
          const got = all.flatMap(({ points }) =>
            points.filter(([of]) => of === itemId).map(([, value]) => value),
          );
          const sum = got.reduce((total, one) => total + one, 0);
          return { itemId, key, config, sum, judges: got.length };
        });
        // Of 1 to 12 judges a thousandth of the exact score is a whole number of these
        const whole = 27720 * 1000;
        const exact = scores.reduce(
          (total, { sum, judges, config }) =>
            total + (judges ? (sum * (config.weight ?? 1) * whole) / judges : 0),
          0,
        );
        const places = all.reduce((total, { pick }) => total + (pick ? most! + 1 - pick : 0), 0);
        const score = !(most ? all.length : scores.some(({ judges }) => judges))
          ? null
          : most
            ? places
            : Math.floor(Math.round(exact) / 27720 + 0.5) / 1000;
        return {
          entrantId: id,
          displayName,
          score,
          rawScore: score,
          entryId: null,
          partiallyJudged:
            all.length < Number(stage.config?.minJudges ?? 1) ||
            (!most && scores.some(({ judges }) => judges < all.length)),
          ...(most || score === null
            ? {}
            : {
                items: scores.map(({ itemId, key, sum, judges }) => ({
                  itemId,
                  key,
                  solved: false,
                  attempts: 0,
                  points: judges ? Math.round((sum / judges) * 1000) / 1000 : 0,
                  judges,
                })),
              }),
        };
      });
    type Row = (typeof table)[number];
    const ahead = (a: Row, b: Row) => {
      const by = (b.score ?? -Infinity) - (a.score ?? -Infinity);
      if (by || a.score === null || !byItem) return by || 0;
      const at = a.items!.findIndex(({ points }, one) => points !== b.items![one].points);
      return at < 0 ? 0 : b.items![at].points - a.items![at].points;
    };
    return [...table].sort(ahead).map((row) => ({
      ...row,
      rank:
        row.score === null
          ? null
          : table.filter((one) => one.score !== null && ahead(one, row) < 0).length + 1,
    }));
  };

  const listed = () =>
    judges
      .filter((one) => !one.revokedAt || given.some(({ judgeId }) => judgeId === one.id))
      .sort((a, b) => Number(Boolean(a.revokedAt)) - Number(Boolean(b.revokedAt)));
  /** A judge as the reader is told of them. */
  const told = ({ scoresExcludedAt, ...judge }: Judge): Judge =>
    copy({
      ...judge,
      ...(closed === 'competes_here' && !tellsAll ? {} : { scoresExcludedAt }),
    });
  const judgeAt = (id: string) => judges.find((one) => one.id === id);
  const change = (id: string, values: Partial<Judge>) => {
    judges = judges.map((one) => (one.id === id ? { ...one, ...values } : one));
  };
  const progress = (): Judging => {
    if (!judged()) refuse(404, 'stage_not_found');
    if (closed === 'competes_here') refuse(403, closed);
    const judgesHere = ({ stageIds, revokedAt }: Judge) =>
      !revokedAt && (!stageIds.length || stageIds.includes('st1'));
    // Who no longer judges the Stage is there for what they gave
    const here = listed().filter(
      (judge) =>
        judgesHere(judge) ||
        options.people.some(({ id }) =>
          given.some(
            (one) => one.judgeId === judge.id && one.submissionId === base.versions(id)[0]?.id,
          ),
        ),
    );
    return copy({
      stage: {
        id: 'st1',
        name: stage.name ?? '',
        ...(picks() ? { picks: picks()! } : {}),
        criteria: live().map(({ id: itemId, key, name }) => ({ itemId, key, name: name ?? '' })),
      },
      judges: here,
      submissions: options.people.flatMap(({ id, displayName }) => {
        const [last] = base.versions(id);
        if (!last || !['pending', 'accepted'].includes(last.status) || last.contentRemoved)
          return [];
        return {
          id: last.id,
          entrantId: id,
          entrantName: displayName,
          version: last.version,
          submittedAt: last.submittedAt,
          judges: here.flatMap((judge) => {
            const got = given.find(
              (one) => one.judgeId === judge.id && one.submissionId === last.id,
            );
            const not = apart.find((one) => one.judgeId === judge.id && one.entrantId === id);
            if (!judgesHere(judge) && !got) return [];
            const whole =
              got &&
              (picks()
                ? picked(got)
                : live().every((one) => {
                    const value = got.points?.[one.id];
                    return value !== undefined && onScale(value, one);
                  }));
            return {
              judgeId: judge.id,
              state: not?.state ?? (whole ? 'scored' : got ? 'incomplete' : 'pending'),
              ...(got && first.latestResult
                ? {
                    given: {
                      scores: Object.entries(got.points ?? {}).map(([itemId, points]) => ({
                        itemId,
                        points,
                      })),
                      pick: got.pick,
                      comment: got.comment,
                      recordedAt: '2026-12-25T09:00:00Z',
                    },
                  }
                : {}),
            };
          }),
        };
      }),
    });
  };

  const core = {
    ...base,
    /** What a judge gives meanwhile. */
    gives: (one: Given) => {
      given = [...given, one];
    },
    stage: () => copy(stage),
    items: () => copy(items),
    updateStage: (body: any) => {
      if (body.configVersion !== undefined && body.configVersion !== stage.configVersion)
        refuse(409, 'stage_changed');
      if (off && body.strategy === 'rubric') invalid('strategy_unknown');
      const next: Stage = {
        ...stage,
        strategy: body.strategy ?? stage.strategy,
        config: body.config ?? (body.strategy ? {} : stage.config),
        visibility: body.visibility ?? stage.visibility,
      };
      const cleared = body.clearItemConfigs
        ? items.map((one) => (one.archivedAt ? one : { ...one, config: {} }))
        : items;
      if (next.strategy === 'rubric' && next.visibility !== 'hidden')
        invalid('stage_visibility_judged');
      cleared.filter((one) => !one.archivedAt).forEach((one) => fits(one, next));
      reasoned(body.reason);
      base.wrote('updated', {
        fields: ['strategy', 'config'],
        changes: [
          { field: 'strategy', from: stage.strategy, to: next.strategy },
          { field: 'config', from: stage.config, to: next.config },
        ].filter(({ from, to }) => JSON.stringify(from) !== JSON.stringify(to)),
        ...(body.reason ? { reason: body.reason } : {}),
      });
      stage = { ...next, configVersion: (stage.configVersion ?? 0) + 1 };
      items = cleared;
      return competition();
    },
    addItem: (body: any): Question => {
      if (items.some((one) => !one.archivedAt && one.key === body.key)) invalid('item_key_taken');
      const one = criterionOf(`k${++made}-yeni`, items.length + 1, body.name ?? '', {
        key: body.key,
        config: body.config ?? {},
      });
      fits(one);
      items = [...items, one];
      return copy(one);
    },
    updateItem: (id: string, body: any): Question => {
      const old = items.find((one) => one.id === id) ?? refuse(404, 'item_not_found');
      const { archived, position, reason, ...values } = body;
      const next: Question = { ...old, ...values };
      if (archived !== undefined) next.archivedAt = archived ? '2026-12-26T10:00:00Z' : undefined;
      if (!next.archivedAt) fits(next);
      const rescored =
        values.config !== undefined || archived !== undefined || (position && judged());
      if (rescored) reasoned(reason);
      items = items.map((one) => (one.id === id ? next : one));
      if (position) {
        const rest = items.filter((one) => one.id !== id);
        items = [...rest.slice(0, position - 1), next, ...rest.slice(position - 1)];
      }
      items = items.map((one, at) => ({ ...one, position: at + 1 }));
      if (rescored) stage = { ...stage, configVersion: (stage.configVersion ?? 0) + 1 };
      return copy(next);
    },
    judges: () => copy(judges),
    candidates: (query: string): JudgeCandidate[] => {
      const typed = query.toLocaleLowerCase('tr-TR');
      return directory
        .filter(({ name, guest }) =>
          typed.includes('@')
            ? guest === typed
            : !guest && name.toLocaleLowerCase('tr-TR').includes(typed),
        )
        .map(({ guest: _guest, ...one }) => ({
          ...one,
          judge: judges.some(({ userId, revokedAt }) => userId === one.userId && !revokedAt),
        }));
    },
    assignJudge: ({ userId, stageIds = [] }: { userId: string; stageIds?: string[] }): Judge => {
      if (first.status === 'cancelled') refuse(409, 'competition_status');
      if (ended) refuse(409, 'judging_ended');
      const had = judges.find((one) => one.userId === userId);
      if (had && !had.revokedAt) refuse(409, 'judge_assigned');
      const name = had?.name ?? directory.find((one) => one.userId === userId)?.name;
      if (!name) return invalid('judge_no_account') as never;
      const id = had?.id ?? `j-${userId}`;
      if (had) change(id, { stageIds, revokedAt: undefined });
      else judges = [...judges, judgeOf(id, name, { userId, stageIds })];
      base.wrote('judge_assigned', { stageId: undefined, judgeId: id }, name);
      return told(judgeAt(id)!);
    },
    revokeJudge: (id: string) => {
      const found = judgeAt(id);
      if (!found || found.revokedAt) refuse(404, 'judge_not_found');
      change(id, { revokedAt: '2026-12-26T10:00:00Z' });
      base.wrote('judge_revoked', { stageId: undefined, judgeId: id }, judgeAt(id)?.name);
    },
    leaveOutJudge: (id: string, body: { scoresExcluded: boolean; reason?: string }) => {
      if (body.scoresExcluded && !body.reason?.trim()) refuse(400, 'reason_required');
      const found = judgeAt(id) ?? (refuse(404, 'judge_not_found') as never);
      if (body.scoresExcluded && !found.revokedAt) refuse(409, 'judge_assigned');
      if (first.latestResult) refuse(409, 'result_published');
      if (closed === 'competes_here') refuse(403, closed);
      change(id, { scoresExcludedAt: body.scoresExcluded ? '2026-12-26T11:00:00Z' : undefined });
      base.wrote(
        body.scoresExcluded ? 'judge_scores_excluded' : 'judge_scores_restored',
        { stageId: undefined, judgeId: id, reason: body.reason },
        found.name,
      );
    },
    leaderboard: () => {
      if (closed && judged()) refuse(403, closed);
      return {
        competitionId: 'c1',
        stageId: 'st1',
        strategy: stage.strategy,
        public: { state: 'hidden', audience: 'nobody', asOf: null },
        aheadOfPublic: true,
        rows: rows(),
      };
    },
    preview: () => {
      if (closed && judged()) refuse(403, closed);
      const table = rows();
      const named = (code: string, of: LeaderboardRow[]) =>
        of.length ? [{ code, entrantIds: of.map((row) => row.entrantId) }] : [];
      const ranked = table.filter((row) => row.score !== null);
      return {
        basedOn: `v${stage.configVersion}`,
        version: 1,
        nothingToPublish: !ranked.length,
        rows: ranked.map((row) => ({ ...row, nameState: 'shown' })),
        warnings: [
          ...named(
            'unscored_entrants',
            table.filter((row) => row.score === null),
          ),
          ...named(
            'partially_judged',
            ranked.filter((row) => row.partiallyJudged),
          ),
        ],
      };
    },
    answer: (method: string, url: URL, body: any): { status: number; json: unknown } => {
      const [, , kind, , what = '', id = '', part = '', itemId = ''] = url.pathname.split('/');
      const judging = {
        'GET judges': [200, () => listed().map(told)],
        'POST judges': [201, () => core.assignJudge(body)],
        'DELETE judges': [204, () => core.revokeJudge(id)],
        'PATCH judges': [204, () => core.leaveOutJudge(id, body)],
        'GET judge-candidates': [200, () => core.candidates(url.searchParams.get('q') ?? '')],
        'GET stages/judging': [200, progress],
      } satisfies Record<string, [number, () => unknown]>;
      const route = [
        method,
        [what, part].filter(Boolean).join('/'),
        what === 'stages' && itemId && ':id',
      ]
        .filter(Boolean)
        .join(' ');
      const routes: Record<string, [number, () => unknown]> = {
        ...(off ? {} : judging),
        GET: [200, competition],
        'GET leaderboard': [200, core.leaderboard],
        'GET results/preview': [200, core.preview],
        'PATCH stages': [200, () => core.updateStage(body)],
        'GET stages/items': [200, core.items],
        'POST stages/items': [201, () => core.addItem(body)],
        'PATCH stages/items :id': [200, () => core.updateItem(itemId, body)],
      };
      try {
        if (kind === 'competition-strategies')
          return { status: 200, json: [MANUAL, PROBLEMS, ...(off ? [] : [RUBRIC])] };
        if (kind === 'events')
          return { status: 200, json: url.search.includes('inactive') ? [] : [competition()] };
        const found =
          kind === 'competitions' &&
          routes[what === 'results' && id === 'preview' ? 'GET results/preview' : route];
        if (!found) return base.answer(method, url, body);
        return { status: found[0], json: found[1]() };
      } catch (refused) {
        const { status } = refused as { status?: number };
        if (!status) throw refused;
        return { status, json: { title: 'Refused', ...(refused as object) } };
      }
    },
  };
  return core;
}
