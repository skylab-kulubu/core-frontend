import type { Season } from '@/lib/api/seasons';
import {
  clicksOf,
  measureText,
  monthsSoFar,
  previousLabel,
  summaryTeamName,
  teamsBy,
  untilText,
  yearOptions,
} from '@/lib/news-summary';
import { FEW_YEAR, LEADER_YEAR, NO_YEAR, PAST_YEAR, TODAY, YEAR } from '@/test/news-summary';

describe('the Season before', () => {
  it('is named by its days while this one goes on, by its name once it is over', () => {
    expect(previousLabel(YEAR, TODAY)).toBe("Geçen yıl 25 Aralık'a kadar yayımlananlar");
    expect(previousLabel(PAST_YEAR, TODAY)).toBe('2024-2025 yılında yayımlananlar');
    expect(previousLabel(FEW_YEAR, TODAY)).toBeNull();
    expect(previousLabel(NO_YEAR, TODAY)).toBeNull();
  });

  it('that was shorter was counted whole; one from longer ago is not last year', () => {
    const previous = { ...YEAR.previous!, through: '2026-06-30' };
    expect(previousLabel({ ...YEAR, previous }, TODAY)).toBe('Geçen yıl yayımlananlar');
    const older = {
      ...YEAR.previous!,
      season: { ...PAST_YEAR.previous!.season },
      through: '2024-12-25',
    };
    expect(previousLabel({ ...YEAR, previous: older }, TODAY)).toBe(
      "2024-2025 yılında 25 Aralık'a kadar yayımlananlar",
    );
  });

  it('without any News is not set against', () => {
    const totals = { ...YEAR.previous!.totals, haber: 0, duyuru: 0 };
    const empty = { ...YEAR, previous: { ...YEAR.previous!, totals } };
    expect(previousLabel(empty, TODAY)).toBeNull();
  });

  it.each([
    ['2025-09-03', "3 Eylül'e kadar"],
    ['2025-10-31', "31 Ekim'e kadar"],
    ['2026-01-01', "1 Ocak'a kadar"],
    ['2026-04-10', "10 Nisan'a kadar"],
    ['2026-07-09', "9 Temmuz'a kadar"],
  ])('%s: %s', (day, text) => expect(untilText(day)).toBe(text));
});

it('draws the months up to now, of a year over all of them', () => {
  expect(monthsSoFar(YEAR, TODAY).map((row) => row.month)).toEqual(['Eyl', 'Eki', 'Kas', 'Ara']);
  expect(monthsSoFar(PAST_YEAR, TODAY)).toHaveLength(10);
  const long = Array.from({ length: 13 }, (_, i) => ({
    ...YEAR.byMonth[0],
    month: new Date(Date.UTC(2025, 8 + i)).toISOString().slice(0, 7),
  }));
  const names = monthsSoFar({ ...YEAR, byMonth: long }, TODAY).map((row) => row.month);
  expect([names[0], names[12]]).toEqual(['Eyl 25', 'Eyl 26']);
});

it('puts the Teams in the order of the measure, those without a number last', () => {
  const names = (measure: Parameters<typeof teamsBy>[1]) =>
    teamsBy(YEAR.byTeam, measure).map(summaryTeamName);
  expect(names('published')).toEqual(['AIRLAB', 'SKY LAB', 'WEBLAB']);
  expect(names('clickers')).toEqual(['SKY LAB', 'AIRLAB', 'WEBLAB']);
  expect(summaryTeamName({ ownerTeamId: 'g-old', ownerTeam: null })).toBe('Silinmiş ekip');
});

it('says why a number is not there', () => {
  const [airlab, club, weblab] = YEAR.byTeam;
  expect(measureText(club, 'linkClicks')).toBe('1.204');
  expect(measureText(airlab, 'published')).toBe('14');
  expect(measureText(weblab, 'clickers')).toBe('Gösterilmiyor');
  expect(measureText({ ...weblab, sent: 0, excluded: 0 }, 'clickers')).toBe('E-posta yok');
  const unread = LEADER_YEAR.byTeam[1];
  expect([measureText(unread, 'sent'), measureText(unread, 'clickers')]).toEqual([
    'Bilinmiyor',
    'Bilinmiyor',
  ]);
});

it('adds up a News’s clicks, saying what is withheld', () => {
  expect(YEAR.top.map(clicksOf)).toEqual([
    { total: 736, text: 'Kısa link 640 · e-posta 96' },
    { total: 388, text: 'Kısa link 388' },
    { total: 57, text: 'Kısa link 57 · e-posta gösterilmiyor' },
  ]);
});

it('offers the years begun by now, and the one answered', () => {
  const season = (id: string, startDate?: string, endDate?: string) =>
    ({ id, name: id, startDate, endDate, active: true }) as Season;
  const seasons = [
    season('old', '2024-09-01', '2025-06-30'),
    season('now', '2026-09-01', '2027-06-30'),
    season('next', '2027-09-01', '2028-06-30'),
    season('open', '2026-09-01'),
    season('undated'),
  ];
  const ids = (answered: { id: string; name: string } | null) =>
    yearOptions(seasons, answered, TODAY).map((row) => row.id);
  expect(ids(null)).toEqual(['now', 'old']);
  expect(ids({ id: 'now', name: 'now' })).toEqual(['now', 'old']);
  expect(ids({ id: 'archived', name: 'archived' })).toEqual(['archived', 'now', 'old']);
});
