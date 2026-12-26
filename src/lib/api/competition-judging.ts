import { ProblemError, coreFetch } from './core';

/**
 * core-backend docs/competition-judging.md: who judges a Competition, and how far they are. A judge
 * is a club member or a guest with an account, and may do nothing else with the Competition.
 */
export type Judge = {
  /** The assignment's, one for a person. */
  id: string;
  /** Absent once the account is deleted. */
  userId?: string;
  name: string;
  /** The Stages they judge; empty: every one that judges score, those added later too. */
  stageIds: string[];
  assignedAt: string;
  assignedByName: string;
  /** Taken off; they are still listed for the scores they gave. */
  revokedAt?: string;
  /** Since when their scores are left out. It stays when they are assigned again. */
  scoresExcludedAt?: string;
};

/** `judge`: already one. `email` is masked. */
export type JudgeCandidate = { userId: string; name: string; email?: string; judge: boolean };

/** `incomplete`: a criterion was added or rescaled since they scored it. */
export type JudgeState = 'scored' | 'incomplete' | 'pending' | 'recused' | 'own_entrant';

/** What a judge gave; core tells it once the first result is published. */
export type JudgeGiven = {
  scores: Array<{ itemId: string; points: number }>;
  /** The place, where the judges put the best in order; absent for one they did not pick. */
  pick?: number;
  comment?: string;
  recordedAt: string;
};

export type JudgedSubmission = {
  id: string;
  entrantId: string;
  entrantName: string;
  version: number;
  submittedAt: string;
  /** One taken off is here for what they scored alone. */
  judges: Array<{ judgeId: string; state: JudgeState; given?: JudgeGiven }>;
};

/** How far the judges of a Stage are. */
export type Judging = {
  stage: {
    id: string;
    name: string;
    /** How many each judge puts in order, where they do. */
    picks?: number;
    criteria: Array<{ itemId: string; key: string; name: string }>;
  };
  judges: Judge[];
  submissions: JudgedSubmission[];
};

const competition = (id: string) => `/v1/competitions/${encodeURIComponent(id)}`;
const judge = (id: string, judgeId: string) =>
  `${competition(id)}/judges/${encodeURIComponent(judgeId)}`;

/** Never from the read cache: the judges score while an organizer looks. */
const FRESH: RequestInit = { cache: 'no-store' };

export const judgingApi = {
  /**
   * The longest assigned first, then those taken off who gave a score. Null: core has no judging,
   * or does not tell this reader.
   */
  judges: async (id: string) => {
    try {
      return await coreFetch<Judge[]>(`${competition(id)}/judges`, FRESH);
    } catch (err) {
      if (err instanceof ProblemError && (err.status === 404 || err.status === 403)) return null;
      throw err;
    }
  },
  /** 403 `competes_here` to an organizer who competes. */
  progress: (id: string, stageId: string) =>
    coreFetch<Judging>(`${competition(id)}/stages/${encodeURIComponent(stageId)}/judging`, FRESH),
  /** Members by name; with an `@`, whoever has an account with exactly that address. */
  candidates: (id: string, query: string) =>
    coreFetch<JudgeCandidate[]>(
      `${competition(id)}/judge-candidates?q=${encodeURIComponent(query.trim())}`,
      FRESH,
    ),
  /**
   * `stageIds` empty: every Stage judges score. 409 `judge_assigned`, `judging_ended`; 400
   * `judge_no_account`. Somebody taken off is the same judge again, with what they gave.
   */
  assign: (id: string, body: { userId: string; stageIds: string[] }) =>
    coreFetch<Judge>(`${competition(id)}/judges`, { method: 'POST', body: JSON.stringify(body) }),
  /** 404 `judge_not_found`: no longer one. */
  revoke: (id: string, judgeId: string) =>
    coreFetch<void>(judge(id, judgeId), { method: 'DELETE' }),
  /**
   * Whether what a judge gave is left out of the scores, until the first result. Leaving it out is
   * for one who was taken off (409 `judge_assigned`), with its reason.
   */
  leaveOut: (id: string, judgeId: string, body: { scoresExcluded: boolean; reason?: string }) =>
    coreFetch<void>(judge(id, judgeId), { method: 'PATCH', body: JSON.stringify(body) }),
};
