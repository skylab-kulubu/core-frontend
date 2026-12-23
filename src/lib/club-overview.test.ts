import {
  alertText,
  attendanceBars,
  daysAgo,
  deliveryBars,
  readClubFilters,
  statusAuthor,
  statusFacts,
  toggleCompared,
  trendRows,
} from './club-overview';
import { clubOverview } from '@/test/club-overview';

const alert = (code: string, value: number | null = null, since: string | null = null) =>
  alertText({ code, value, threshold: null, since });

it('writes each alert with the figure that raised it', () => {
  expect(alert('no_recent_meeting', 25)).toBe('25 gündür toplantı yok');
  expect(alert('no_recent_meeting')).toBe('Toplantı yok');
  expect(alert('low_attendance', 0.55)).toBe('Son 4 haftada devam %55');
  expect(alert('attendance_drop', 0.2)).toBe('Devam 20 puan düştü');
  expect(alert('low_on_time', 0.4)).toBe('Son 4 haftada zamanında teslim %40');
  expect(alert('no_leader')).toBe('Lider yok');
  expect(alert('no_leader', null, '2026-11-30T21:00:00Z')).toBe('Liderin süresi doldu');
  expect(alert('no_status', 34)).toBe('Durum 34 gündür yazılmadı');
  expect(alert('no_status')).toBe('Durum yazılmadı');
  expect(alert('later')).toBe('Uyarı var');
});

it('names a status and its writer', () => {
  expect(statusFacts({ status: 'off_track' })).toEqual({ label: 'Yolunda değil', chip: 'passive' });
  expect(statusFacts(null).label).toBe('Yazılmadı');
  expect(statusAuthor({ author: null })).toBe('Silinmiş kullanıcı');
});

it('counts days by the club’s calendar', () => {
  const now = new Date('2026-12-02T09:00:00Z');
  expect(daysAgo('2026-12-01T21:30:00Z', now)).toBe('bugün');
  expect(daysAgo('2026-12-01T20:30:00Z', now)).toBe('dün');
  expect(daysAgo('2026-11-26T09:00:00Z', now)).toBe('6 gün önce');
});

it('reads the filters of the address, an unknown length as core’s own', () => {
  expect(readClubFilters(new URLSearchParams('weeks=7&area=arge&compare=a,,c,d'))).toEqual({
    season: '',
    weeks: 12,
    area: 'arge',
    compare: ['a', '', 'c'],
  });
});

it('keeps a compared Team’s place, so its colour, when another leaves', () => {
  expect(toggleCompared([], 'a')).toEqual(['a']);
  expect(toggleCompared(['a', 'b', 'c'], 'a')).toEqual(['', 'b', 'c']);
  expect(toggleCompared(['', 'b', 'c'], 'd')).toEqual(['d', 'b', 'c']);
  expect(toggleCompared(['d', 'b', 'c'], 'e')).toEqual(['d', 'b', 'c']);
  expect(toggleCompared(['a'], 'a')).toEqual([]);
});

it('draws only what there is a figure for', () => {
  const overview = clubOverview();
  expect(attendanceBars(overview.teams).map((bar) => [bar.name, bar.rate])).toEqual([
    ['AIRLAB', 0.9],
    ['WEBLAB', 0.5],
  ]);
  expect(deliveryBars(overview.teams)).toEqual([
    { team: 'AIRLAB', onTime: 90, late: 10, missing: 0 },
    { team: 'WEBLAB', onTime: 50, late: 10, missing: 40 },
  ]);
  expect(trendRows(overview, [undefined, overview.teams[1]])).toEqual([
    { week: '16 Kas', club: 70, t1: 90 },
    { week: '23 Kas', club: null, t1: null },
    { week: '30 Kas', club: 70, t1: 90 },
  ]);
});
