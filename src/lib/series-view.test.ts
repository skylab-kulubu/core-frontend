import type { SeriesPeriod } from '@/lib/api/series';
import { SERIES_ROLES } from '@/test/series';
import {
  currentPeriod,
  knowsSeries,
  overlapping,
  parsePointList,
  periodRows,
  pointListProblem,
  pointListText,
  rebasePeriods,
  ruleText,
  samePeriods,
  seriesTakes,
  seriesTeams,
  worksWithSeries,
} from './series-view';

const ready = (role: keyof typeof SERIES_ROLES) =>
  ({ status: 'ready', data: SERIES_ROLES[role] }) as const;

const bahar: SeriesPeriod = {
  slug: 'bahar',
  name: '2026 Bahar',
  startsOn: '2026-02-15',
  endsOn: '2026-06-30',
};
const guz: SeriesPeriod = {
  slug: 'guz',
  name: '2026 Güz',
  startsOn: '2026-09-15',
  endsOn: '2027-01-31',
};

describe('who sees Series', () => {
  it.each([
    ['yk', true, true, { everyTeam: true, teams: [] }],
    ['dk', true, false, { everyTeam: false, teams: [] }],
    ['leader', true, true, { everyTeam: false, teams: ['AGC'] }],
    ['member', true, true, { everyTeam: false, teams: [] }],
    ['older', false, false, { everyTeam: false, teams: [] }],
  ] as const)('%s: core has them %s, works with them %s', (role, knows, works, teams) => {
    expect(knowsSeries(ready(role))).toBe(knows);
    expect(worksWithSeries(ready(role))).toBe(works);
    expect(seriesTeams(ready(role))).toEqual(teams);
  });

  it('draws nothing of them before core has answered', () => {
    expect(knowsSeries({ status: 'loading' })).toBe(false);
    expect(knowsSeries({ status: 'failed' })).toBe(false);
  });
});

describe('the Events a Series takes', () => {
  const team = (code: string, path: string) => ({ team: code, path, displayName: { tr: code } });
  const teams = [
    team('ARGELAB', '/UYELER/ARGELAB'),
    team('WEBLAB', '/UYELER/ARGELAB/WEBLAB'),
    team('WEBLAB2', '/UYELER/WEBLAB2'),
    team('WEB', '/UYELER/WEB'),
  ];

  it.each([
    ['WEBLAB', 'WEBLAB', true],
    ['ARGELAB', 'WEBLAB', true],
    // Not of a Team above it, nor of one whose name merely begins alike
    ['WEBLAB', 'ARGELAB', false],
    ['WEB', 'WEBLAB2', false],
    ['WEBLAB2', 'WEBLAB', false],
    ['YOK', 'WEBLAB', false],
  ])('a Series of %s, an Event of %s: %s', (series, event, takes) => {
    expect(seriesTakes(series, event, teams)).toBe(takes);
  });

  it('takes its own Team’s while the others are not read', () => {
    expect(seriesTakes('WEBLAB', 'WEBLAB', [])).toBe(true);
    expect(seriesTakes('ARGELAB', 'WEBLAB', [])).toBe(false);
  });
});

describe('points typed in one box', () => {
  it.each([
    ['30 50 60', [30, 50, 60]],
    ['30, 50, 60', [30, 50, 60]],
    [' 12,5  -3;7 ', [12.5, -3, 7]],
    ['', []],
    ['1250 1.250,5', [1250, 1250.5]],
    ['30 1.250', null],
    ['30,50,60', null],
    ['otuz', null],
  ])('reads "%s"', (raw, points) => {
    expect(parsePointList(raw)).toEqual(points);
  });

  it('writes them back as they are typed', () => {
    expect(pointListText([30, 12.5, 1.255, 1250])).toBe('30 12,5 1,255 1250');
    expect(parsePointList(pointListText([30, 12.5, 1.255, 1250]))).toEqual([30, 12.5, 1.255, 1250]);
  });

  it('says which one is not taken, and how to write it', () => {
    expect(pointListProblem('30 1.250 otuz')).toBe('"1.250": Binlikse 1250, ondalıksa 1,250 yaz.');
    expect(pointListProblem('30 otuz')).toBe('"otuz": En çok üç ondalıklı bir sayı yaz.');
    expect(pointListProblem('30 12,5')).toBeNull();
  });
});

it('says how many results count', () => {
  expect(ruleText({ aggregation: 'best_n', bestN: 5 })).toBe('En iyi 5 sonucun toplamı');
  expect(ruleText({ aggregation: 'sum', bestN: 5 })).toBe('Puanların toplamı');
});

describe('the current period', () => {
  const on = (iso: string) => currentPeriod([bahar, guz], new Date(iso))?.slug;

  it('is the one today is in by the day in Istanbul, else the last one begun', () => {
    expect(on('2026-02-14T20:59:00Z')).toBeUndefined();
    // Already the 15th in Istanbul
    expect(on('2026-02-14T21:01:00Z')).toBe('bahar');
    expect(on('2026-08-01T09:00:00Z')).toBe('bahar');
    expect(on('2026-12-01T09:00:00Z')).toBe('guz');
  });
});

describe('periods two people edit at once', () => {
  const mine = periodRows([bahar, guz]);

  it('takes theirs where nothing was typed, and keeps what was', () => {
    const typed = mine.map((row) => (row.slug === 'guz' ? { ...row, endsOn: '2027-02-07' } : row));
    const added = { key: 'yeni-1', name: '2027 Bahar', startsOn: '2027-02-15', endsOn: '' };
    const renamed = { ...bahar, name: 'Bahar 2026' };
    const yaz = { slug: 'yaz', name: 'Yaz', startsOn: '2026-07-01', endsOn: '2026-08-31' };
    const rows = rebasePeriods([bahar, guz], [...typed, added], [renamed, yaz, guz]);
    expect(rows.map(({ name, endsOn }) => [name, endsOn])).toEqual([
      ['Bahar 2026', '2026-06-30'],
      ['Yaz', '2026-08-31'],
      ['2026 Güz', '2027-02-07'],
      ['2027 Bahar', ''],
    ]);
    expect(rows.some((row) => row.note)).toBe(false);
  });

  it('says what theirs is where both changed one period', () => {
    const typed = mine.map((row) => (row.slug === 'guz' ? { ...row, endsOn: '2027-02-07' } : row));
    const rows = rebasePeriods([bahar, guz], typed, [bahar, { ...guz, name: 'Güz dönemi' }]);
    expect(rows[1]).toMatchObject({ name: '2026 Güz', endsOn: '2027-02-07' });
    expect(rows[1].note).toBe(
      'Bu arada değişti: "Güz dönemi", 15 Eyl 2026 – 31 Oca 2027. Kaydedersen seninki kalır.',
    );
  });

  it('brings back neither what they removed nor what the reader did, unless it changed', () => {
    // They removed Bahar, untouched here; Güz was removed here, untouched there
    expect(rebasePeriods([bahar, guz], [mine[0]], [guz])).toEqual([]);
    const [edited] = rebasePeriods([bahar], [{ ...mine[0], name: 'B' }], []);
    expect(edited.note).toBe('Bu arada silindi; kaydedersen geri gelir.');
    const [returned] = rebasePeriods([bahar], [], [{ ...bahar, name: 'Bahar 2026' }]);
    expect(returned).toMatchObject({
      name: 'Bahar 2026',
      note: 'Silmiştin; bu arada değiştiği için geri geldi.',
    });
  });

  it('says so when one they removed is written again otherwise', () => {
    const [kept] = rebasePeriods([bahar], [{ ...mine[0], name: 'B' }], []);
    const [again] = rebasePeriods([], [kept], [{ ...bahar, endsOn: '2026-07-15' }]);
    expect(again).toMatchObject({ name: 'B', endsOn: '2026-06-30' });
    expect(again.note).toMatch(/^Bu arada değişti: "2026 Bahar", .*Kaydedersen seninki kalır\.$/);
  });

  it('counts one period both added once', () => {
    const { slug: _slug, ...same } = guz;
    const rows = rebasePeriods([bahar], [mine[0], { key: 'yeni-1', ...same }], [bahar, guz]);
    expect(rows).toHaveLength(2);
    expect(samePeriods(rows, [bahar, guz])).toBe(true);
  });

  it('names the period another one meets', () => {
    const rows = [
      ...mine,
      { key: 'yeni-1', name: 'Kış', startsOn: '2027-01-31', endsOn: '2027-02-10' },
    ];
    expect(overlapping(rows, 2)?.name).toBe('2026 Güz');
    expect(overlapping(rows, 0)).toBeUndefined();
  });
});
