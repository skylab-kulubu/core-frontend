import { ProblemError, coreFetch, coreFetchResponse } from './core';
import { dispositionName, saveBlob } from './exports';

/**
 * core-backend docs/competitions.md "Importing results": the results of a contest held elsewhere,
 * from a file into a Competition's ledger. core tries the file first and keeps none of it, so the
 * same file goes twice.
 */
export type ImportFormat = 'csv' | 'ctfd' | 'codeforces_gym';

/** What of the file cannot be written: `line` in the file, `source` whom it names there. */
export type RefusedResult = {
  code: string;
  source: string;
  /** The question it is of. */
  item?: string;
  line: number;
  rows: number;
};

export type ImportWarning = {
  code: string;
  count?: number;
  importId?: string;
  importedAt?: string;
};

/** What the file would write to one Entrant: a total, or how many submissions. */
export type ImportedEntrant = {
  entrantId: string;
  kind: string;
  displayName: string;
  /** What the file calls it; an e-mail is masked. */
  source: string;
  rows: number;
  accepted?: number;
  points?: number;
  externalRank?: number;
};

export type ImportPreview = {
  stageId: string;
  format: ImportFormat;
  fileSha256: string;
  /** The digest of all this: importing anything else is 409 `import_changed`. */
  basedOn: string;
  /** The results in the file, and how many of them would be written. */
  rows: number;
  written: number;
  entrants: ImportedEntrant[];
  refused: RefusedResult[];
  skipped: Array<{ code: string; rows: number }>;
  warnings: ImportWarning[];
};

export type ResultImport = {
  id: string;
  competitionId: string;
  stageId: string;
  format: ImportFormat;
  rows: number;
  written: number;
  /** How many of the written ones still count. */
  live: number;
  recordedAt: string;
  revertedAt?: string;
  revertReason?: string;
};

export type ImportInput = {
  stageId: string;
  format: ImportFormat;
  file: File;
  mapping: File | null;
};

const imports = (id: string) => `/v1/competitions/${encodeURIComponent(id)}/imports`;

function form({ stageId, format, file, mapping }: ImportInput): FormData {
  const body = new FormData();
  body.set('stageId', stageId);
  body.set('format', format);
  body.set('file', file);
  if (mapping) body.set('mapping', mapping);
  return body;
}

export const importsApi = {
  /** Latest first, those taken back too; null from a core that imports nothing. */
  list: (id: string): Promise<ResultImport[] | null> =>
    coreFetch<ResultImport[]>(imports(id), { cache: 'no-store' }).catch((err: unknown) => {
      if (err instanceof ProblemError && [404, 405].includes(err.status)) return null;
      throw err;
    }),
  /** What importing the file would write; nothing is written. */
  preview: (id: string, input: ImportInput) =>
    coreFetch<ImportPreview>(`${imports(id)}/preview`, { method: 'POST', body: form(input) }),
  /** Writes what the preview of `basedOn` showed, once for the same `key`. */
  write: (
    id: string,
    input: ImportInput,
    { basedOn, skipRefused, key }: { basedOn: string; skipRefused: boolean; key: string },
  ) => {
    const body = form(input);
    body.set('basedOn', basedOn);
    if (skipRefused) body.set('skipRefused', 'true');
    return coreFetch<ResultImport>(imports(id), {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body,
    });
  },
  /** Revokes every live row it wrote; its results may be imported again. */
  revert: (id: string, importId: string, reason: string) =>
    coreFetch<ResultImport>(`${imports(id)}/${encodeURIComponent(importId)}/revert`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  /** Saves the ranking as a CSV file; with the e-mails core notes it in the history. */
  async leaderboard(id: string, withEmail: boolean, stageId?: string): Promise<void> {
    const params = new URLSearchParams();
    if (stageId) params.set('stageId', stageId);
    if (withEmail) params.set('withEmail', 'true');
    const query = params.toString();
    const res = await coreFetchResponse(
      `/v1/competitions/${encodeURIComponent(id)}/leaderboard.csv${query ? `?${query}` : ''}`,
    );
    saveBlob(
      await res.blob(),
      dispositionName(res.headers.get('Content-Disposition')) ?? 'siralama.csv',
    );
  },
};
