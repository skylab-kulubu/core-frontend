import { coreFetch } from './core';

/**
 * What came of a News, as core counts it. A section is null while it has no source or was never
 * read. In a section a null count with `smallGroup` is not given (of people: fewer than ten; of
 * clicks: it, or what is left without it, is fewer than ten), a null count without it is not
 * known, and 0 is really none.
 */
export type NewsMeasures = {
  newsId: string;
  email: NewsEmailMeasure | null;
  links: NewsLinkMeasure | null;
};

export type NewsEmailMeasure = {
  /** 0: the News was never e-mailed. */
  sends: number;
  recipients: number;
  sent: number;
  undelivered: number | null;
  /** The recipients whose clicks are counted; `openers` and `clickers` are of them. */
  tracked: number | null;
  openers: number | null;
  clickers: number | null;
  smallGroup: boolean;
  readAt: string;
};

export type NewsLinkMeasure = {
  total: number;
  scans: number | null;
  /** Clicks of programs, not in `total`. */
  automated: number;
  smallGroup: boolean;
  /** Left out of the list's answer; a withheld day's count is null. */
  daily?: { day: string; count: number | null }[] | null;
  /** Left out of the list's answer. */
  sources?: { source: string; count: number }[] | null;
};

export const newsMeasuresApi = {
  /** At most 100 News; one the caller may not read is left out. */
  list: (ids: readonly string[]) =>
    coreFetch<{ items: NewsMeasures[] }>(`/v1/news/measures?ids=${ids.join(',')}`, {
      cache: 'no-store',
    }),
  get: (id: string) =>
    coreFetch<NewsMeasures>(`/v1/news/${encodeURIComponent(id)}/measures`, { cache: 'no-store' }),
};
