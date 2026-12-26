import { ProblemError, coreFetch } from './core';

/**
 * core-backend docs/competition-submissions.md: what an Entrant hands in for a Stage, links and
 * private files. Sending again adds a version; the last one counts. Nothing here is a score.
 */
export type SubmissionSettings = {
  opensAt: string | null;
  closesAt: string;
  acceptsLinks: boolean;
  acceptsFiles: boolean;
  maxFiles: number;
  maxFileMib: number;
  /** Content types. */
  fileTypes: string[];
  /** Sent back as it was read (`basedOn`). */
  updatedAt: string;
};

export type SubmissionStatus = 'pending' | 'accepted' | 'rejected' | 'hidden' | 'disqualified';

export type SubmissionFile = {
  mediaId: string;
  name: string;
  type: string;
  size: number;
  /** It opens only once it is `clean`. */
  scan: 'pending' | 'clean' | 'rejected';
};

export type StageSubmission = {
  id: string;
  entrantId: string;
  version: number;
  links: string[];
  files: SubmissionFile[];
  /** `organizer`: one sent it for them. */
  submittedAs: 'entrant' | 'organizer';
  submittedAt: string;
  /** After the close, as only an organizer's may be. */
  late: boolean;
  status: SubmissionStatus;
  /** The last decision's; the Entrant reads it. */
  statusReason?: string;
  statusAt?: string;
  /** Its links and files are gone for good. */
  contentRemoved: boolean;
};

const stage = (id: string, stageId: string) =>
  `/v1/competitions/${encodeURIComponent(id)}/stages/${encodeURIComponent(stageId)}`;
const submissions = (id: string, stageId: string) => `${stage(id, stageId)}/submissions`;
const one = (id: string, stageId: string, submissionId: string) =>
  `${submissions(id, stageId)}/${encodeURIComponent(submissionId)}`;

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

/** Never from the read cache: a decision is on what is there now. */
const FRESH: RequestInit = { cache: 'no-store' };

export const submissionsApi = {
  /**
   * `settings` null: the Stage takes nothing yet. Null altogether: core takes no submissions, or
   * does not tell this reader.
   */
  settings: async (id: string, stageId: string) => {
    try {
      return await coreFetch<{ settings: SubmissionSettings | null }>(
        `${stage(id, stageId)}/submission-settings`,
        FRESH,
      );
    } catch (err) {
      if (err instanceof ProblemError && (err.status === 404 || err.status === 403)) return null;
      throw err;
    }
  },
  /** The whole of them each time. 409 `stage_changed`: others were saved since `basedOn`. */
  setSettings: (
    id: string,
    stageId: string,
    body: Omit<SubmissionSettings, 'updatedAt'> & { basedOn: string | null },
  ) =>
    coreFetch<{ settings: SubmissionSettings }>(`${stage(id, stageId)}/submission-settings`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  /**
   * Every Entrant's last version, the latest sent first; who sent none is not in it. 403
   * `competes_here` to an organizer who competes.
   */
  list: (id: string, stageId: string) =>
    coreFetch<StageSubmission[]>(submissions(id, stageId), FRESH),
  /** Every version of one Entrant, the last one first. */
  versions: (id: string, stageId: string, entrantId: string) =>
    coreFetch<StageSubmission[]>(
      `${submissions(id, stageId)}?entrantId=${encodeURIComponent(entrantId)}`,
      FRESH,
    ),
  /**
   * For an Entrant, after the close too. The last version sent again is that version. 409
   * `submission_changed` with `lastVersion`: another came after `basedOnVersion`, 0 for none.
   */
  send: (
    id: string,
    stageId: string,
    body: { entrantId: string; links: string[]; files: string[]; basedOnVersion: number },
  ) => coreFetch<StageSubmission>(submissions(id, stageId), post(body)),
  /**
   * On the last version. 409 `submission_changed`: a newer one came, its content is gone, or it is
   * not `basedOnStatus` any more.
   */
  decide: (
    id: string,
    stageId: string,
    submissionId: string,
    body: { status: SubmissionStatus; reason?: string; basedOnStatus: SubmissionStatus },
  ) => coreFetch<StageSubmission>(`${one(id, stageId, submissionId)}/status`, post(body)),
  /** For good, and one version alone; who may archive the Competition. */
  removeContent: (id: string, stageId: string, submissionId: string) =>
    coreFetch<void>(`${one(id, stageId, submissionId)}/content`, { method: 'DELETE' }),
  /** Five minutes to read a clean file; core records each. */
  fileLink: (id: string, stageId: string, submissionId: string, mediaId: string) =>
    coreFetch<{ url: string; expiresAt: string }>(
      `${one(id, stageId, submissionId)}/files/${encodeURIComponent(mediaId)}/link`,
      { method: 'POST' },
    ),
};
