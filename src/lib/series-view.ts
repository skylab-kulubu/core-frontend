import { parsePoints, pointsProblem, pointsText } from '@/lib/api/competitions';
import type { Series, SeriesAggregation, SeriesPeriod, SeriesTieRule } from '@/lib/api/series';
import type { PublicTeam } from '@/lib/api/teams';
import type { CapabilitiesState } from '@/lib/capabilities-context';

/** Every Team scope of core's capabilities. */
const scopes = (state: CapabilitiesState) =>
  state.status === 'ready'
    ? [state.data.otherTeams, state.data.noOwnerTeam, ...(state.data.teams ?? [])]
    : [];

/**
 * Whether this core has Series: it then sends `series.manage`, yes or no, in every Team scope.
 * An older one answers their routes 404, so nothing of them is drawn.
 */
export const knowsSeries = (state: CapabilitiesState) =>
  scopes(state).some((scope) => 'series.manage' in (scope?.can ?? {}));

/**
 * Whether the person works with some Team's Competitions, so with its Series (core docs "Who"):
 * its Leaders, and its members where the Team's setting gives them Competitions. The Privileged
 * read every Series; the menu adds them by their group.
 */
export const worksWithSeries = (state: CapabilitiesState) =>
  knowsSeries(state) &&
  scopes(state).some(
    (scope) => scope?.can?.['competition.manage'] || scope?.can?.['series.manage'],
  );

/** The Teams whose Series the person may set up; `everyTeam`: any (ADMIN, YK). */
export function seriesTeams(state: CapabilitiesState): { everyTeam: boolean; teams: string[] } {
  if (state.status !== 'ready') return { everyTeam: false, teams: [] };
  return {
    everyTeam: state.data.otherTeams?.can?.['series.manage'] === true,
    teams: (state.data.teams ?? [])
      .filter((row) => row.can?.['series.manage'])
      .map((row) => row.team),
  };
}

/**
 * Whether core takes an Event of `eventTeam` into a Series of `seriesTeam`: the same Team, or one
 * of its Sub-teams by their paths in `teams`.
 */
export function seriesTakes(
  seriesTeam: string,
  eventTeam: string,
  teams: readonly PublicTeam[],
): boolean {
  if (seriesTeam === eventTeam) return true;
  const pathOf = (code: string) => teams.find((one) => one.team === code)?.path;
  const [above, its] = [pathOf(seriesTeam), pathOf(eventTeam)];
  return Boolean(above && its?.startsWith(`${above}/`));
}

export type SeriesSection = 'tablo' | 'donemler' | 'ayarlar';

export const seriesSection = (value: string | null): SeriesSection =>
  value === 'donemler' || value === 'ayarlar' ? value : 'tablo';

export function seriesHref(id: string, section: SeriesSection = 'tablo'): string {
  const base = `/series/${encodeURIComponent(id)}`;
  return section === 'tablo' ? base : `${base}?bolum=${section}`;
}

/** The Competition itself, open on its Event's Yarışma tab. */
export const competitionHref = (eventId: string, competitionId: string) =>
  `/events/${encodeURIComponent(eventId)}/competition?yarisma=${encodeURIComponent(competitionId)}`;

export const AGGREGATION_LABELS: Record<SeriesAggregation, string> = {
  sum: 'Puanların toplamı',
  best_n: 'En iyi sonuçların toplamı',
  rank_points: 'Sıraya göre puan',
  count_awards: 'Ödül sayısı',
};

export const TIE_LABELS: Record<SeriesTieRule, string> = {
  shared: 'Aynı sırayı paylaşır',
  more_rounds: 'Daha çok yarışmaya katılan önde',
};

/** The rule in a few words: "En iyi 5 sonucun toplamı". */
export const ruleText = ({ aggregation, bestN }: Pick<Series, 'aggregation' | 'bestN'>) =>
  aggregation === 'best_n' && bestN
    ? `En iyi ${bestN} sonucun toplamı`
    : AGGREGATION_LABELS[aggregation];

const DAY = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
/** Today in Istanbul as YYYY-MM-DD, as core reads a period's days. */
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' });

const dayText = (day: string) => {
  const at = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(at) ? '' : DAY.format(at);
};

/** "15 Eyl 2026 – 31 Oca 2027", both days in it. */
export const periodRange = ({ startsOn, endsOn }: Pick<SeriesPeriod, 'startsOn' | 'endsOn'>) =>
  `${dayText(startsOn)} – ${dayText(endsOn)}`;

/** The period today is in, else the last one that ended, as core picks the table's. */
export const currentPeriod = (periods: readonly SeriesPeriod[], now: Date) =>
  periods.filter((period) => period.startsOn <= TODAY.format(now)).at(-1);

const pointTexts = (raw: string) => raw.split(/[;\s]+|,\s+/).filter(Boolean);

/**
 * Points as typed in one box, blanks between them: "30 50 60"; null when one is not taken
 * (`pointListProblem`).
 */
export function parsePointList(raw: string): number[] | null {
  const points = pointTexts(raw).map(parsePoints);
  return points.some((value) => value === null) ? null : (points as number[]);
}

/** Which of the points typed is not taken, and how to write it; null when all are. */
export function pointListProblem(raw: string): string | null {
  const wrong = pointTexts(raw).find((text) => parsePoints(text) === null);
  return wrong === undefined ? null : `"${wrong}": ${pointsProblem(wrong)}`;
}

export const pointListText = (points: readonly number[]) => points.map(pointsText).join(' ');

/** A period being edited: without a `slug` until core has written it. */
export type PeriodRow = {
  /** Of the row on the page alone. */
  key: string;
  slug?: string;
  name: string;
  startsOn: string;
  endsOn: string;
  /** What another manager did to it meanwhile (rebasePeriods). */
  note?: string;
};

type PeriodValues = Pick<SeriesPeriod, 'name' | 'startsOn' | 'endsOn'>;

export const periodRows = (periods: readonly SeriesPeriod[]): PeriodRow[] =>
  periods.map((period) => ({ key: period.slug, ...period }));

const samePeriod = (a: PeriodValues, b: PeriodValues) =>
  a.name.trim() === b.name.trim() && a.startsOn === b.startsOn && a.endsOn === b.endsOn;

/** Whether the rows are the Series' periods as they were read. */
export const samePeriods = (
  rows: readonly (PeriodValues & { slug?: string })[],
  periods: readonly SeriesPeriod[],
) =>
  rows.length === periods.length &&
  rows.every((row) => {
    const period = periods.find((one) => one.slug === row.slug);
    return period !== undefined && samePeriod(row, period);
  });

const periodText = (period: SeriesPeriod) => `"${period.name}", ${periodRange(period)}`;

/**
 * What was typed over `base`, brought onto the periods another manager saved meanwhile: theirs
 * where the row was not touched, the typed one where it was, with a note saying what theirs is.
 * Nothing either of them wrote goes unseen.
 */
export function rebasePeriods(
  base: readonly SeriesPeriod[],
  mine: readonly PeriodRow[],
  latest: readonly SeriesPeriod[],
): PeriodRow[] {
  const bySlug = (list: readonly SeriesPeriod[], slug: string) =>
    list.find((period) => period.slug === slug);
  const theirs = latest.flatMap((period): PeriodRow[] => {
    const before = bySlug(base, period.slug);
    const row = mine.find((one) => one.slug === period.slug);
    const plain = { key: row?.key ?? period.slug, ...period };
    if (!row) {
      if (!before) return [plain];
      return samePeriod(before, period)
        ? []
        : [{ ...plain, note: 'Silmiştin; bu arada değiştiği için geri geldi.' }];
    }
    if (samePeriod(row, period) || (before && samePeriod(row, before))) return [plain];
    return [
      {
        ...row,
        // Without `before` it was removed and written again meanwhile
        note:
          before && samePeriod(before, period)
            ? undefined
            : `Bu arada değişti: ${periodText(period)}. Kaydedersen seninki kalır.`,
      },
    ];
  });
  const kept = mine.flatMap((row): PeriodRow[] => {
    if (!row.slug) return latest.some((period) => samePeriod(period, row)) ? [] : [row];
    if (bySlug(latest, row.slug)) return [];
    const before = bySlug(base, row.slug);
    return before && samePeriod(row, before)
      ? []
      : [{ ...row, note: 'Bu arada silindi; kaydedersen geri gelir.' }];
  });
  return [...theirs, ...kept];
}

/** Another row whose days meet this one's: the one core refused it for. */
export const overlapping = (rows: readonly PeriodRow[], at: number) =>
  rows.find(
    (row, i) =>
      i !== at &&
      Boolean(row.startsOn && row.endsOn) &&
      row.startsOn <= rows[at].endsOn &&
      row.endsOn >= rows[at].startsOn,
  );
