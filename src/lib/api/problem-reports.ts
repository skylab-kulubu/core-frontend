import { coreFetch, coreFetchBlob } from './core';

export type ProblemReportKind = 'bug' | 'suggestion' | 'other';
export type ProblemReportStatus = 'open' | 'closed';

/** A report in the team's list; `preview` is the first 160 characters of its text. */
export type ProblemReportSummary = {
  id: string;
  app: string;
  kind: ProblemReportKind;
  preview: string;
  appVersion: string;
  platform: string;
  status: ProblemReportStatus;
  createdAt: string;
};

export type ProblemReport = {
  id: string;
  app: string;
  kind: ProblemReportKind;
  description: string;
  context: {
    appVersion: string;
    platform: string;
    osVersion: string;
    device: string;
    locale: string;
    screen: string;
  };
  status: ProblemReportStatus;
  answer: string | null;
  createdAt: string;
  /** Sent back as it came: core compares it to the fraction of a second. */
  updatedAt: string;
  /** Left out when the reader is the reporter. */
  reporter?: { id: string; displayName: string };
};

/** At least one of the two; a closed report's answer changes only with `status: 'open'`. */
export type ProblemReportChange = { status?: ProblemReportStatus; answer?: string };

export type ProblemReportImageLink = { url: string; expiresAt: string };

const one = (id: string) => `/v1/problem-reports/${encodeURIComponent(id)}`;

/** core docs/problem-reports.md; without PROBLEM_REPORTS core has none of these routes (404). */
export const problemReportsApi = {
  list: (params: { status?: ProblemReportStatus; cursor?: string; limit: number }) => {
    const query = new URLSearchParams({ limit: String(params.limit) });
    if (params.status) query.set('status', params.status);
    if (params.cursor) query.set('cursor', params.cursor);
    return coreFetch<{ items: ProblemReportSummary[]; nextCursor: string }>(
      `/v1/problem-reports?${query}`,
    );
  },
  /** Always core's own answer: the revision an answer is written on. */
  get: (id: string) => coreFetch<ProblemReport>(one(id), { cache: 'no-store' }),
  update: (id: string, updatedAt: string, change: ProblemReportChange) =>
    coreFetch<ProblemReport>(one(id), {
      method: 'PATCH',
      body: JSON.stringify({ updatedAt, ...change }),
    }),
  /** Links for this reader alone, five minutes each; `[]` for a report without screenshots. */
  imageLinks: (id: string) =>
    coreFetch<ProblemReportImageLink[]>(`${one(id)}/images/links`, { method: 'POST' }),
  /** A link opens only with the session's token too, so the panel's server fetches it. */
  image: (link: ProblemReportImageLink) => {
    const url = new URL(link.url, 'https://core.invalid');
    const route = url.pathname.slice(url.pathname.indexOf('/v1/'));
    return coreFetchBlob(`${route}${url.search}`, { cache: 'no-store' });
  },
};
