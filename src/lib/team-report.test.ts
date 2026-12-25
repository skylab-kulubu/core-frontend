import {
  answersQuery,
  changeText,
  percentText,
  readBoardFilters,
  reportQuery,
  reportScopes,
  taskBars,
  trendText,
  weekPoints,
} from '@/lib/team-report';
import { report, tally, tasks } from '@/test/team-report';
import { summaryFor } from '@/test/team-tasks';

it('asks core for whole days in Istanbul, the last one included', () => {
  expect(reportQuery({ season: '', from: '2026-11-01', to: '2026-11-30', scope: 'cv' })).toEqual({
    season: undefined,
    from: '2026-10-31T21:00:00.000Z',
    to: '2026-11-30T21:00:00.000Z',
    scope: 'cv',
  });
});

it('leaves out a day it cannot read, and the Season beside a day it can', () => {
  expect(readBoardFilters(new URLSearchParams('from=dün&to=2026-11-30&season=s1'))).toEqual({
    season: '',
    from: '',
    to: '2026-11-30',
    scope: '',
  });
});

it('knows the Season of now by its id as the report already read', () => {
  const held = { query: {}, period: { seasonId: 's1' } };
  expect(answersQuery(held, { season: 's1' })).toBe(true);
  expect(answersQuery(held, { season: 's0' })).toBe(false);
  expect(answersQuery(held, { scope: 'cv' })).toBe(false);
  expect(
    answersQuery({ query: { from: 'a' }, period: { seasonId: 's1' } }, { season: 's1', from: 'a' }),
  ).toBe(false);
});

it('offers a Sub-team’s Leader their own Sub-teams alone', () => {
  const ids = (role: 'leader' | 'reader' | 'subteam_leader') =>
    reportScopes(role, summaryFor(role)).map((team) => team.id);
  expect(ids('leader')).toEqual(['cv', 'rl']);
  expect(ids('reader')).toEqual(['cv', 'rl']);
  expect(ids('subteam_leader')).toEqual(['cv']);
});

it('says rates and their change in points', () => {
  expect(percentText(0.839)).toBe('%84');
  expect(percentText(null)).toBe('—');
  const change = (recent: number | null, previous: number | null) =>
    changeText({
      recent: { ...tally(), rate: recent },
      previous: { ...tally(), rate: previous },
    });
  expect(change(0.9, 0.85)).toEqual({ text: '+5 puan', tone: 'positive' });
  expect(change(0.7, 0.82)).toEqual({ text: '−12 puan', tone: 'negative' });
  // %78 and %78 are written beside it, though the difference itself rounds to a point
  expect(change(0.784, 0.776)).toEqual({ text: 'değişmedi', tone: 'neutral' });
  expect(change(0.9, null)).toBeNull();
  expect(trendText({ recent: tally(9, 0, 0, 1), previous: tally(1, 0, 0, 1) })).toBe(
    'Son 4 hafta %90, önceki 4 hafta %50',
  );
  expect(trendText({ recent: tally(), previous: tally(1) })).toBeNull();
});

it('draws no point for a week without a rate', () => {
  expect(weekPoints(report().attendance.weeks)).toEqual([
    { week: '16 Kas', rate: 83 },
    { week: '30 Kas', rate: 100 },
  ]);
});

it('draws the latest tasks with a delivery, long titles cut', () => {
  const item = (n: number, over = {}) => ({
    ...tasks({ onTime: 1 }),
    id: `t${n}`,
    title: `Görev ${n}`,
    dueAt: `2026-11-${String(n).padStart(2, '0')}T20:59:00Z`,
    archived: false,
    scope: [],
    ...over,
  });
  const bars = taskBars([
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => item(n)),
    item(10, { ...tasks({ pending: 3 }) }),
    item(11, { title: 'Evrişimli sinir ağıyla sınıflandırma ödevi' }),
  ]);
  expect(bars).toHaveLength(8);
  expect(bars[0].task).toBe('Görev 3');
  expect(bars[7].task).toBe('Evrişimli sinir ağıyla…');
});
