import { coreFetch } from './core';
import type { NewsKind, NewsTeamRef } from './news';

/**
 * What came of the News first published in a set, all in one answer. `clickers` are of `tracked`,
 * never of `sent`; both are null when no News of the set has ten people tracked, and `excluded`
 * counts those left out for it. `sent` is null while no mail of the set was read.
 */
export type NewsSummaryCounts = {
  haber: number;
  duyuru: number;
  /** E-mails gone: a person who got five News is counted five times. */
  sent: number | null;
  tracked: number | null;
  clickers: number | null;
  excluded: number;
  /** Clicks of the short links, not people. */
  linkClicks: number;
};

/** A Season as core counts it: its first and last day, both in it, Istanbul's. */
export type NewsSummarySeason = {
  id: string;
  name: string;
  startsOn: string | null;
  endsOn: string | null;
};

export type NewsSummaryTeam = NewsSummaryCounts & {
  /** Null: the club's own. With an id and no `ownerTeam` the Team is gone. */
  ownerTeamId: string | null;
  ownerTeam: NewsTeamRef | null;
};

export type NewsSummaryTop = {
  id: string;
  kind: NewsKind;
  title: string;
  ownerTeamId: string | null;
  ownerTeam: NewsTeamRef | null;
  publishedAt: string;
  sent: number | null;
  tracked: number | null;
  clickers: number | null;
  /** Fewer than ten tracked: `clickers` is withheld, not 0. */
  smallGroup: boolean;
  linkClicks: number;
};

export type NewsYearSummary = {
  /** Null: the News in no Season. */
  season: NewsSummarySeason | null;
  totals: NewsSummaryCounts;
  /** The Season before, up to `through`: as many of its days as have passed of this one. */
  previous: { season: NewsSummarySeason; through: string; totals: NewsSummaryCounts } | null;
  byTeam: NewsSummaryTeam[];
  /** By the month the News were first published in ("2026-10"), not the month of the click. */
  byMonth: (NewsSummaryCounts & { month: string })[];
  /** At most ten, the most clicked first; none that nobody clicked. */
  top: NewsSummaryTop[];
};

export const newsSummaryApi = {
  /** `season`: a Season's id, or `none` for the News in no Season; left out, the one of now. */
  get: (season?: string) =>
    coreFetch<NewsYearSummary>(
      `/v1/news/measures/summary${season ? `?season=${encodeURIComponent(season)}` : ''}`,
      { cache: 'no-store' },
    ),
};
