import type { Media } from './media';
import { mediaApi } from './media';
import { ProblemError, coreFetch } from './core';

/**
 * core-backend docs/competition-predictions.md: a Stage the `metric` strategy scores. The Entrants
 * send files of predictions, which core compares with the organizers' answer key: the public score
 * is of a part of its rows, the private one of the rest makes the result.
 */

/** What is known of an answer key: core never gives the file back. */
export type MetricKey = {
  /** Its header, the row's id first. */
  columns: string[];
  rows: number;
  /** How many of them the public scores are of; core draws which. */
  publicRows: number;
  /** False once the Stage has another metric: it takes no predictions until the key is set again. */
  ready: boolean;
  /** A prediction waits or is scored: the key, the metric and the public share stay. */
  locked: boolean;
  updatedAt: string;
};
export type StageKey = { key: MetricKey | null };

export type PredictionFailure =
  | 'unreadable'
  | 'columns'
  | 'row_count'
  | 'row_twice'
  | 'row_unknown'
  | 'value'
  | 'not_scored'
  | 'removed';

/** A file one Entrant sent; what it says is told to nobody. */
export type Prediction = {
  id: string;
  entrantId: string;
  submittedAt: string;
  state: 'queued' | 'scored' | 'failed';
  failure?: PredictionFailure;
  /** The line of the file at fault. */
  failureLine?: number;
  /** Null until it is scored. */
  publicScore: number | null;
  privateScore?: number | null;
  /** The Entrant chose it for the result. */
  final: boolean;
  /** The file is gone, with its sender's account or with time; the scores stay. */
  fileRemoved: boolean;
};

export const KEY_MAX_BYTES = 10 * 1024 * 1024;

const stage = (id: string, stageId: string) =>
  `/v1/competitions/${encodeURIComponent(id)}/stages/${encodeURIComponent(stageId)}`;

/** Never from the read cache: the Entrants send files while an organizer looks. */
const FRESH: RequestInit = { cache: 'no-store' };

export const predictionsApi = {
  /** Null: core takes no predictions, or does not tell this reader. */
  key: async (id: string, stageId: string) => {
    try {
      return await coreFetch<StageKey>(`${stage(id, stageId)}/metric-key`, FRESH);
    } catch (err) {
      if (err instanceof ProblemError && (err.status === 404 || err.status === 403)) return null;
      throw err;
    }
  },
  /** The file for `setKey`: the caller's own, gone by itself when it is not set. */
  uploadKey: (file: File): Promise<Media> => mediaApi.upload(file, 'competition_answer_key'),
  /**
   * In place of the one before. 422 `metric_key_invalid` (`reason`, `line`), 409
   * `predictions_exist`, 403 `competes_here` to an organizer who competes.
   */
  setKey: (id: string, stageId: string, mediaId: string) =>
    coreFetch<StageKey>(`${stage(id, stageId)}/metric-key`, {
      method: 'PUT',
      body: JSON.stringify({ mediaId }),
    }),
  /** An Entrant's, the last one first. */
  list: (id: string, stageId: string, entrantId: string) =>
    coreFetch<Prediction[]>(
      `${stage(id, stageId)}/predictions?${new URLSearchParams({ entrantId })}`,
      FRESH,
    ),
};
