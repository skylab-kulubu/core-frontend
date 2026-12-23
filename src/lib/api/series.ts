import type { Competition } from './competitions';
import { coreFetch } from './core';

/**
 * core-backend docs/competitions.md "Series": a standing table over the published results of one
 * Owner team's Competitions, computed whenever it is read.
 */
export type SeriesAggregation = 'sum' | 'best_n' | 'rank_points' | 'count_awards';
export type SeriesTieRule = 'shared' | 'more_rounds';

/** A named range of days, both ends in; a Competition is in it by the day its Event starts. */
export type SeriesPeriod = { slug: string; name: string; startsOn: string; endsOn: string };

export type Series = {
  id: string;
  slug: string;
  name: string;
  /** Given once, it does not change. */
  ownerTeam: string;
  aggregation: SeriesAggregation;
  /** How many of a person's best scores `best_n` adds. */
  bestN: number | null;
  /** The points `rank_points` gives for the first, second, ... place. */
  rankPoints: number[];
  tieRule: SeriesTieRule;
  /** The scores its Competitions' score cells offer. */
  scorePresets: number[];
  public: boolean;
  /**
   * Whether the club's site shows it, and why not: `not_public`, `public_pages_off` (it is `public`,
   * the site's competition pages are not open yet) or `archived`. Absent from an older core.
   */
  publicPage?: { audience: string; reason: string | null };
  /** The earliest first. */
  periods: SeriesPeriod[];
  /**
   * `manage`: settings, periods, archive. `attach`: putting Competitions in and taking them out.
   * `hideNames`: hiding a person's name in it and showing it again; absent from an older core.
   */
  can: { manage: boolean; attach: boolean; hideNames?: boolean };
  archivedAt?: string;
  createdAt: string;
  /** Kept as core wrote it: `setPeriods` sends it back to the microsecond, which a Date drops. */
  updatedAt: string;
};

export type SeriesSettings = Pick<
  Series,
  'name' | 'aggregation' | 'rankPoints' | 'tieRule' | 'scorePresets' | 'public'
> & { bestN: number };

/**
 * A person's total. Someone whose name is gone, or hidden in one result alone, has a row for each
 * Competition.
 */
export type SeriesRow = {
  rank: number;
  /** The person's latest Entrant, which `hideName` takes; absent from an older core. */
  entrantId?: string;
  /** `team`, or a person; absent from an older core. */
  kind?: string;
  displayName: string;
  /** `shown`, `erased` or `hidden`, as in a published result. */
  nameState: string;
  /** Hidden from the public in the whole Series (`hideName`); the organizers read it on. */
  nameHiddenInSeries?: boolean;
  total: number;
  /** How many of the Competitions they were in. */
  rounds: number;
};

/** A Competition the table counts. */
export type SeriesRound = {
  competitionId: string;
  eventId: string;
  name: string;
  /** The Event's start; without one the round is in no period. */
  startsAt: string | null;
  version: number;
  publishedAt: string;
  publicResults: boolean;
};

export type SeriesLeaderboard = {
  seriesId: string;
  /** What the table is of; both null for every Competition of the Series. */
  period: SeriesPeriod | null;
  seasonId: string | null;
  rows: SeriesRow[];
  /** The earliest first. */
  competitions: SeriesRound[];
  /**
   * How many of the Series' counted Competitions no period takes (an Event without a start, or one
   * between two periods), the same whichever table is asked; 0 for a Series without periods.
   */
  outsidePeriods?: number;
};

/** Neither: the current period, or the last one begun; every Competition while none has. */
export type SeriesTable = { period?: string; season?: string };

const series = (id: string) => `/v1/series/${encodeURIComponent(id)}`;

export const seriesApi = {
  /** Those the reader may read, by name; `all`: the archived ones too. */
  list: (lifecycle?: 'all') =>
    coreFetch<Series[]>(`/v1/series${lifecycle ? `?lifecycle=${lifecycle}` : ''}`),
  /** As it is now, past the read cache: another manager may have changed it. An archived one: 404. */
  get: (id: string) => coreFetch<Series>(series(id), { cache: 'no-store' }),
  create: (body: { ownerTeam: string; name: string }) =>
    coreFetch<Series>('/v1/series', { method: 'POST', body: JSON.stringify(body) }),
  /** Changes what is given; the table follows at once. */
  update: (id: string, body: Partial<SeriesSettings>) =>
    coreFetch<Series>(series(id), { method: 'PATCH', body: JSON.stringify(body) }),
  /**
   * The whole list. `basedOn` is the `updatedAt` it was made from: changed since, core writes
   * nothing (409 `series_changed`). A refused period comes with its `index` in the list.
   */
  setPeriods: (
    id: string,
    body: { periods: (Omit<SeriesPeriod, 'slug'> & { slug?: string })[]; basedOn: string },
  ) => coreFetch<Series>(`${series(id)}/periods`, { method: 'PUT', body: JSON.stringify(body) }),
  /** Hidden from the reads, its Competitions kept in it (204); restore brings it back. */
  archive: (id: string) => coreFetch<void>(`${series(id)}/archive`, { method: 'POST' }),
  restore: (id: string) => coreFetch<Series>(`${series(id)}/restore`, { method: 'POST' }),
  /** Always from core: a result published meanwhile is in it. */
  leaderboard: (id: string, { period, season }: SeriesTable = {}) => {
    const query = season
      ? `?season=${encodeURIComponent(season)}`
      : period
        ? `?period=${encodeURIComponent(period)}`
        : '';
    return coreFetch<SeriesLeaderboard>(`${series(id)}/leaderboard${query}`, {
      cache: 'no-store',
    });
  },
  /**
   * Hides the Entrant's person in every public result of the Series and in its public table, those
   * to come too (204); `showName` takes it back.
   */
  hideName: (id: string, entrantId: string) =>
    coreFetch<void>(`${series(id)}/names/${encodeURIComponent(entrantId)}/hide`, {
      method: 'POST',
    }),
  showName: (id: string, entrantId: string) =>
    coreFetch<void>(`${series(id)}/names/${encodeURIComponent(entrantId)}/show`, {
      method: 'POST',
    }),
  /** A new draft Competition of the Event, in the Series. */
  openCompetition: (id: string, body: { eventId: string; name: string }) =>
    coreFetch<Competition>(`${series(id)}/competitions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
