import { ProblemError, coreFetch } from './core';

/**
 * core-backend docs/competition-flags.md: the tasks of a Stage the `ctf` strategy scores. An
 * Entrant solves one by its flag, which core never tells again once it is saved.
 */
export type FlagType = 'static' | 'regex';

/** What is known of a flag that is set. */
export type TaskFlag = { type: FlagType; caseInsensitive: boolean };

export type FlagInput = { type: FlagType; flag: string; caseInsensitive?: true };

export type TaskHint = {
  id: string;
  /** What opening it takes off the score, in whole points. */
  cost: number;
  text: string;
  /** How many Entrants opened it. From the first on its text and cost stay, and it with them. */
  openedBy: number;
};

/** One without an `id` is new. */
export type HintInput = { id?: string; cost: number; text: string };

export type Task = {
  itemId: string;
  /** Whether it can be solved: it has a flag, stored with the key core has now. */
  ready: boolean;
  flags: TaskFlag[];
  hints: TaskHint[];
};

export type EntrantAttempts = {
  /** Kept when the attempts themselves are deleted, 90 days after the Event. */
  wrong: Array<{ itemId: string; wrong: number }>;
  /** The last one first; what was typed is not kept. */
  attempts: Array<{ id: string; itemId: string; submittedAt: string; correct: boolean }>;
};

export const MAX_FLAGS = 10;
export const MAX_FLAG_LENGTH = 500;
export const MAX_HINTS = 10;
export const MAX_HINT_LENGTH = 2000;
export const MAX_HINT_COST = 1_000_000;

const stage = (id: string, stageId: string) =>
  `/v1/competitions/${encodeURIComponent(id)}/stages/${encodeURIComponent(stageId)}`;

/** Never from the read cache: the Entrants open hints and try flags while an organizer looks. */
const FRESH: RequestInit = { cache: 'no-store' };

export const flagsApi = {
  /**
   * Of the questions in the scoring. Null: core has no flags, or does not tell this reader; one
   * who competes is refused (403 `competes_here`) until a result is published.
   */
  tasks: async (id: string, stageId: string) => {
    try {
      return await coreFetch<Task[]>(`${stage(id, stageId)}/tasks`, FRESH);
    } catch (err) {
      if (
        err instanceof ProblemError &&
        (err.status === 404 || (err.status === 403 && err.code !== 'competes_here'))
      )
        return null;
      throw err;
    }
  },
  /** In place of all the task had. */
  setFlags: (id: string, stageId: string, itemId: string, flags: FlagInput[]) =>
    coreFetch<Task>(`${stage(id, stageId)}/items/${encodeURIComponent(itemId)}/flags`, {
      method: 'PUT',
      body: JSON.stringify({ flags }),
    }),
  /** All of the task's, in their order. */
  setHints: (id: string, stageId: string, itemId: string, hints: HintInput[]) =>
    coreFetch<Task>(`${stage(id, stageId)}/items/${encodeURIComponent(itemId)}/hints`, {
      method: 'PUT',
      body: JSON.stringify({ hints }),
    }),
  attempts: (id: string, stageId: string, entrantId: string) =>
    coreFetch<EntrantAttempts>(
      `${stage(id, stageId)}/attempts?${new URLSearchParams({ entrantId })}`,
      FRESH,
    ),
};
