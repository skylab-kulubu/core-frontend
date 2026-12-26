import type { NewsSummaryCounts, NewsSummarySeason, NewsYearSummary } from '@/lib/api/news-summary';

/** core's answers of a year's results, on 25 December 2026: a usual one, few people, a Leader's. */
export const TODAY = '2026-12-25';
export const NOW = '2026-12-25T09:00:00Z';

export const THIS_YEAR: NewsSummarySeason = {
  id: 's-2627',
  name: '2026-2027',
  startsOn: '2026-09-01',
  endsOn: '2027-06-30',
};
export const LAST_YEAR: NewsSummarySeason = {
  id: 's-2526',
  name: '2025-2026',
  startsOn: '2025-09-01',
  endsOn: '2026-06-30',
};

/** [haber, duyuru, sent, tracked, clickers, excluded, linkClicks] */
type Row = [number, number, number | null, number | null, number | null, number, number];
const counts = ([haber, duyuru, sent, tracked, clickers, excluded, linkClicks]: Row) =>
  ({ haber, duyuru, sent, tracked, clickers, excluded, linkClicks }) satisfies NewsSummaryCounts;

const team = (code: string, displayName = code) => ({
  ownerTeamId: `g-${code}`,
  ownerTeam: { id: `g-${code}`, code, path: `/ARGE/${code}`, displayName: { tr: displayName } },
});
const CLUB = { ownerTeamId: null, ownerTeam: null };

/** September to June, the months to come with zeros. */
const months = (rows: Row[]) =>
  Array.from({ length: 10 }, (_, i) => ({
    month: new Date(Date.UTC(2026, 8 + i)).toISOString().slice(0, 7),
    ...counts(rows[i] ?? [0, 0, 0, null, null, 0, 0]),
  }));

export const YEAR: NewsYearSummary = {
  season: THIS_YEAR,
  totals: counts([14, 15, 8106, 5115, 743, 3, 2203]),
  previous: {
    season: LAST_YEAR,
    through: '2025-12-25',
    totals: counts([9, 21, 6020, 3890, 512, 4, 0]),
  },
  byTeam: [
    { ...team('AIRLAB'), ...counts([5, 9, 3210, 2010, 342, 1, 812]) },
    { ...CLUB, ...counts([6, 4, 4800, 3105, 401, 0, 1204]) },
    { ...team('WEBLAB'), ...counts([3, 2, 96, null, null, 2, 187]) },
  ],
  byMonth: months([
    [3, 4, 1610, 1090, 151, 0, 430],
    [5, 6, 3204, 1977, 288, 1, 901],
    [4, 3, 2480, 1604, 243, 2, 612],
    [2, 2, 812, 498, 73, 0, 260],
  ]),
  top: [
    {
      id: 'n1',
      kind: 'haber',
      title: 'Yapay Zekâ Zirvesi kayıtları açıldı',
      ...CLUB,
      publishedAt: '2026-10-12T09:00:00Z',
      sent: 412,
      tracked: 298,
      clickers: 96,
      smallGroup: false,
      linkClicks: 640,
    },
    {
      id: 'n2',
      kind: 'duyuru',
      title: 'Hackathon takım başvurusu',
      ...team('AIRLAB'),
      publishedAt: '2026-11-03T15:30:00Z',
      sent: 0,
      tracked: null,
      clickers: null,
      smallGroup: false,
      linkClicks: 388,
    },
    {
      id: 'n3',
      kind: 'haber',
      title: 'Drone atölyesinden kareler',
      ...team('WEBLAB'),
      publishedAt: '2026-10-28T08:00:00Z',
      sent: 14,
      tracked: null,
      clickers: null,
      smallGroup: true,
      linkClicks: 57,
    },
  ],
};

/** One Team, every News of fewer than ten tracked, no Season before. */
export const FEW_YEAR: NewsYearSummary = {
  season: THIS_YEAR,
  totals: counts([1, 2, 21, null, null, 3, 14]),
  previous: null,
  byTeam: [{ ...team('WEBLAB'), ...counts([1, 2, 21, null, null, 3, 14]) }],
  byMonth: months([
    [0, 0, 0, null, null, 0, 0],
    [1, 1, 14, null, null, 2, 14],
    [0, 1, 7, null, null, 1, 0],
  ]),
  top: [{ ...YEAR.top[2], linkClicks: 14 }],
};

/** A Leader's: their Team and one below, whose mail was not read yet; not the club's own. */
export const LEADER_YEAR: NewsYearSummary = {
  ...YEAR,
  totals: counts([6, 9, 3210, 2010, 342, 1, 835]),
  byTeam: [
    { ...team('AIRLAB'), ...counts([5, 9, 3210, 2010, 342, 1, 812]) },
    { ...team('CV', 'Bilgisayarlı Görü'), ...counts([1, 0, null, null, null, 0, 23]) },
  ],
  top: [YEAR.top[1]],
};

/** The News in no Season: no months, no Season before. */
export const NO_YEAR: NewsYearSummary = {
  season: null,
  totals: counts([2, 1, 310, 204, 31, 0, 18]),
  previous: null,
  byTeam: [{ ...CLUB, ...counts([2, 1, 310, 204, 31, 0, 18]) }],
  byMonth: [],
  top: [{ ...YEAR.top[0], title: 'Yaz okulu başvuruları', clickers: 31, linkClicks: 18 }],
};

/** Last year whole, as chosen from the years. */
export const PAST_YEAR: NewsYearSummary = {
  ...YEAR,
  season: LAST_YEAR,
  previous: {
    season: { id: 's-2425', name: '2024-2025', startsOn: '2024-09-01', endsOn: '2025-06-30' },
    through: '2025-06-30',
    totals: counts([4, 7, 1200, 800, 90, 0, 0]),
  },
  byMonth: YEAR.byMonth.map((row, i) => ({
    ...row,
    month: new Date(Date.UTC(2025, 8 + i)).toISOString().slice(0, 7),
  })),
};

export const EMPTY_YEAR: NewsYearSummary = {
  ...YEAR,
  totals: counts([0, 0, 0, null, null, 0, 0]),
  byTeam: [],
  byMonth: months([]),
  top: [],
};
