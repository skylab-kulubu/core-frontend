import type { Capabilities } from '@/lib/api/capabilities';
import type { Series, SeriesLeaderboard } from '@/lib/api/series';

/** core's `publicPage` (series.go seriesPage): the first of the reasons there are. */
export const seriesPage = (
  { public: open, archivedAt }: { public?: boolean; archivedAt?: string },
  pagesOn = true,
): NonNullable<Series['publicPage']> => {
  const reason = archivedAt
    ? 'archived'
    : !open
      ? 'not_public'
      : pagesOn
        ? null
        : 'public_pages_off';
  return { audience: reason ? 'nobody' : 'everyone', reason };
};

/** What the Series tests share: a Series of AGC, its table, and core's answer to each role. */
export const seriesFixture = (values: Partial<Series> = {}): Series => ({
  id: 's1',
  slug: 'agc',
  name: 'AGC',
  ownerTeam: 'AGC',
  aggregation: 'sum',
  bestN: null,
  rankPoints: [],
  tieRule: 'shared',
  scorePresets: [30, 50, 60],
  public: true,
  publicPage: seriesPage({ public: true, ...values }),
  periods: [
    { slug: '2026-bahar', name: '2026 Bahar', startsOn: '2026-02-15', endsOn: '2026-06-30' },
    { slug: '2026-guz', name: '2026 Güz', startsOn: '2026-09-15', endsOn: '2027-01-31' },
  ],
  can: { manage: true, attach: true },
  createdAt: '2026-09-01T09:00:00Z',
  updatedAt: '2026-12-01T10:00:00.123456Z',
  ...values,
});

export const seriesTable = (values: Partial<SeriesLeaderboard> = {}): SeriesLeaderboard => ({
  seriesId: 's1',
  period: seriesFixture().periods[1],
  seasonId: null,
  rows: [
    { rank: 1, displayName: 'Ada Lovelace', nameState: 'shown', total: 140.5, rounds: 3 },
    { rank: 2, displayName: 'Adı gizli yarışmacı', nameState: 'hidden', total: 60, rounds: 1 },
  ],
  competitions: [
    {
      competitionId: 'c1',
      eventId: 'e1',
      name: 'Hafta 1',
      startsAt: '2026-10-02T15:00:00Z',
      version: 2,
      publishedAt: '2026-10-03T10:00:00Z',
      publicResults: true,
    },
    {
      competitionId: 'c2',
      eventId: 'e2',
      name: 'Hafta 2',
      startsAt: '2026-10-09T15:00:00Z',
      version: 1,
      publishedAt: '2026-10-10T10:00:00Z',
      publicResults: false,
    },
  ],
  ...values,
});

const can = (competitions: boolean, series: boolean) => ({
  'competition.manage': competitions,
  'series.manage': series,
});
const none = can(false, false);

/** core's capabilities by role: `series.manage` comes in every Team scope, yes or no. */
export const SERIES_ROLES = {
  yk: { otherTeams: { can: can(true, true) }, noOwnerTeam: { can: can(true, true) }, teams: [] },
  dk: { otherTeams: { can: none }, noOwnerTeam: { can: none }, teams: [] },
  leader: {
    otherTeams: { can: none },
    noOwnerTeam: { can: none },
    teams: [{ team: 'AGC', levels: ['LEADER', 'MEMBER'], can: can(true, true) }],
  },
  /** A member of a Team whose setting gives all its members the Competitions. */
  member: {
    otherTeams: { can: none },
    noOwnerTeam: { can: none },
    teams: [{ team: 'AGC', levels: ['MEMBER'], can: can(true, false) }],
  },
  /** A core before Series. */
  older: {
    otherTeams: { can: { 'competition.manage': true } },
    noOwnerTeam: { can: { 'competition.manage': true } },
    teams: [],
  },
} satisfies Record<string, Capabilities>;
