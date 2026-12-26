import type { Stage } from './competition-questions';
import type { Competition, Composite, LeaderboardRow } from './competitions';
import { ProblemError, coreFetch } from './core';

/**
 * core-backend docs/competitions.md "Several Stages": the Stages after a Competition's first one,
 * and who goes on from one to the next. Everybody is in the first; a later one has who advanced to
 * it, and the result ranks who is in the last.
 */
export type AdvanceRule = 'top_n' | 'threshold' | 'manual';

/** Who went on from a Stage: a ledger row, taken back but never edited. */
export type Advancement = {
  id: string;
  stageId: string;
  toStageId: string;
  rule: AdvanceRule;
  /** The last place that goes on, by `top_n`. */
  n?: number;
  /** The lowest score that does, by `threshold`. */
  threshold?: number;
  entrantIds: string[];
  reason: string;
  recordedAt: string;
  revokedAt?: string;
  /**
   * The rule would take others now. The Stage it went to keeps who it has. Absent where the reader
   * may not see what the judges gave: not known then.
   */
  outdated?: boolean;
};

export type AdvanceInput = Pick<Advancement, 'rule' | 'n' | 'threshold' | 'reason'> & {
  /** Whom the organizer picked or saw meet the rule. Others by then: 409 `advance_changed`. */
  entrantIds: string[];
};

/** The whole rule each time; the weights in percent, one for each Stage, 100 together. */
export type CompositeInput = Composite & {
  weights?: Array<{ stageId: string; weight: number }>;
  reason?: string;
};

/** The most Stages a Competition has at one time. */
export const STAGES_MAX = 10;

const stages = (id: string) => `/v1/competitions/${encodeURIComponent(id)}/stages`;
const stagePath = (id: string, stageId: string) => `${stages(id)}/${encodeURIComponent(stageId)}`;
const advancements = (id: string) => `/v1/competitions/${encodeURIComponent(id)}/advancements`;

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export const stagesApi = {
  /**
   * After the others, with nobody in it and its table hidden. The same `id` again adds no second
   * one. 409 `stage_overlap`: it starts before the one ahead of it ends.
   */
  add: (id: string, body: { id: string; name: string; startsAt?: string; endsAt?: string }) =>
    coreFetch<Competition>(stages(id), post(body)),
  /** For good: its scores are kept and count nowhere. 409 `first_stage`, `stage_advanced`. */
  archive: (id: string, stageId: string, reason: string) =>
    coreFetch<Competition>(`${stagePath(id, stageId)}/archive`, post({ reason })),
  /** Latest first, those taken back too; null from a core with one Stage alone. */
  advancements: (id: string): Promise<Advancement[] | null> =>
    coreFetch<Advancement[]>(advancements(id), { cache: 'no-store' }).catch((err: unknown) => {
      if (err instanceof ProblemError && [404, 405].includes(err.status)) return null;
      throw err;
    }),
  /** To the next Stage. One at a time: 409 `stage_advanced` while there is one. */
  advance: (id: string, stageId: string, body: AdvanceInput) =>
    coreFetch<Advancement>(`${stagePath(id, stageId)}/advance`, post(body)),
  /** The last one first (409 `stage_advanced`); one taken back already: `competition_conflict`. */
  revoke: (id: string, advancementId: string, reason: string) =>
    coreFetch<Advancement>(
      `${advancements(id)}/${encodeURIComponent(advancementId)}/revoke`,
      post({ reason }),
    ),
  /** 400 `reason_required` once somebody may have seen a result that changes with it. */
  setComposite: (id: string, body: CompositeInput) =>
    coreFetch<Competition>(`/v1/competitions/${encodeURIComponent(id)}/composite`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
};

/** The advancement from the Stage that counts now. */
export const advancedFrom = (list: Advancement[], stageId: string | undefined) =>
  list.find((one) => one.stageId === stageId && !one.revokedAt);

/** Who of the ranking meets the rule, as core tells it: whoever shares the last place goes on too. */
export function meets(
  rows: LeaderboardRow[],
  { rule, n = 0, threshold = Infinity, entrantIds }: Omit<AdvanceInput, 'reason'>,
): LeaderboardRow[] {
  if (rule === 'manual') return rows.filter((row) => entrantIds.includes(row.entrantId));
  return rule === 'top_n'
    ? rows.filter((row) => row.rank !== null && row.rank <= n)
    : rows.filter((row) => row.score !== null && row.score >= threshold);
}

/** "Final", or its place where it has no name: "1. aşama". */
export const stageName = (all: Stage[], stage: Stage) =>
  stage.name || `${all.findIndex(({ id }) => id === stage.id) + 1}. aşama`;

const CASES = {
  to: ['aşamasına', 'aşamaya'],
  in: ['aşamasında', 'aşamada'],
  of: ['aşamasının', 'aşamanın'],
} as const;

/** The Stage in a sentence: "Final aşamasına", "1. aşamaya". */
export function stageIn(all: Stage[], stage: Stage, as: keyof typeof CASES): string {
  const [named, unnamed] = CASES[as];
  return stage.name
    ? `${stage.name} ${named}`
    : `${all.findIndex(({ id }) => id === stage.id) + 1}. ${unnamed}`;
}
