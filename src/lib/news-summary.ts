import type {
  NewsSummaryCounts,
  NewsSummaryTeam,
  NewsSummaryTop,
  NewsYearSummary,
} from '@/lib/api/news-summary';
import type { Season } from '@/lib/api/seasons';
import { teamLabel } from '@/lib/news-ui';

/** The address's and core's word for the News in no Season. */
export const NO_SEASON = 'none';

const NUMBER = new Intl.NumberFormat('tr-TR');
const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' });
const MONTHS = 'Ocak Şubat Mart Nisan Mayıs Haziran Temmuz Ağustos Eylül Ekim Kasım Aralık'.split(
  ' ',
);

/** Istanbul's day, "2026-12-25". */
export const istanbulDay = (at: Date) => DAY.format(at);

export const published = (counts: NewsSummaryCounts) => counts.haber + counts.duyuru;

/** "25 Aralık'a kadar", "3 Ekim'e kadar". */
export function untilText(day: string): string {
  const month = MONTHS[Number(day.slice(5, 7)) - 1] ?? '';
  return `${Number(day.slice(8, 10))} ${month}'${month === 'Eylül' || month === 'Ekim' ? 'e' : 'a'} kadar`;
}

/**
 * What a card's number is set against, before that number: "Geçen yıl 25 Aralık'a kadar
 * yayımlananlar", "2024-2025 yılında yayımlananlar". It is what came of those News up to now,
 * not what had by that day. Null when there is no Season before, or no News of it: a Season
 * nobody recorded is not a poor one.
 */
export function previousLabel(summary: NewsYearSummary, today: string): string | null {
  const { season, previous } = summary;
  if (!season || !previous || !published(previous.totals)) return null;
  const going = !season.endsOn || season.endsOn >= today;
  const starts = [previous.season.startsOn, season.startsOn].map((day) => Number(day?.slice(0, 4)));
  const whole = !previous.season.endsOn || previous.through >= previous.season.endsOn;
  const year =
    going && starts[1] - starts[0] === 1 ? 'Geçen yıl' : `${previous.season.name} yılında`;
  return [year, whole ? '' : untilText(previous.through), 'yayımlananlar']
    .filter(Boolean)
    .join(' ');
}

/** The months up to now, "Eyl"; a year of more than twelve names each month's year too. */
export function monthsSoFar(summary: NewsYearSummary, today: string) {
  const long = summary.byMonth.length > 12;
  return summary.byMonth
    .filter((row) => row.month <= today.slice(0, 7))
    .map(({ month, haber, duyuru, linkClicks }) => {
      const name = (MONTHS[Number(month.slice(5, 7)) - 1] ?? month).slice(0, 3);
      return { month: long ? `${name} ${month.slice(2, 4)}` : name, haber, duyuru, linkClicks };
    });
}

/** What the Teams are drawn by. */
export const MEASURES = [
  { value: 'published', label: 'Yayımlanan' },
  { value: 'sent', label: 'Giden e-posta' },
  { value: 'clickers', label: 'Bağlantıya tıklayan' },
  { value: 'linkClicks', label: 'Kısa link tıklaması' },
] as const;
export type Measure = (typeof MEASURES)[number]['value'];

export const measureOf = (counts: NewsSummaryCounts, measure: Measure): number | null =>
  measure === 'published' ? published(counts) : counts[measure];

/** Why there is no number of who clicked: withheld, no mail to click in, or not known. */
export function noClickersText(counts: NewsSummaryCounts): string {
  if (counts.excluded > 0) return 'Gösterilmiyor';
  return counts.sent === 0 ? 'E-posta yok' : 'Bilinmiyor';
}

/** A set's number as it is read; one that is not there says why, and is never 0. */
export function measureText(counts: NewsSummaryCounts, measure: Measure): string {
  const value = measureOf(counts, measure);
  if (value !== null) return NUMBER.format(value);
  return measure === 'clickers' ? noClickersText(counts) : 'Bilinmiyor';
}

export const summaryTeamName = (row: Pick<NewsSummaryTeam, 'ownerTeamId' | 'ownerTeam'>) =>
  row.ownerTeamId && !row.ownerTeam ? 'Silinmiş ekip' : teamLabel(row.ownerTeam);

/** The Teams, the most first; those without a number last. */
export function teamsBy(rows: readonly NewsSummaryTeam[], measure: Measure): NewsSummaryTeam[] {
  return [...rows].sort(
    (a, b) =>
      (measureOf(b, measure) ?? -1) - (measureOf(a, measure) ?? -1) ||
      summaryTeamName(a).localeCompare(summaryTeamName(b), 'tr'),
  );
}

/** A News's clicks as they add up, and what they are of. */
export function clicksOf(row: NewsSummaryTop): { total: number; text: string } {
  const parts = [`Kısa link ${NUMBER.format(row.linkClicks)}`];
  if (row.clickers !== null) parts.push(`e-posta ${NUMBER.format(row.clickers)}`);
  else if (row.smallGroup) parts.push('e-posta gösterilmiyor');
  return { total: row.linkClicks + (row.clickers ?? 0), text: parts.join(' · ') };
}

/**
 * The years to choose from, the latest first: those with both days (core counts no other), begun by
 * now. The one answered is always there, though the list could not be read.
 */
export function yearOptions(
  seasons: readonly Season[],
  answered: { id: string; name: string } | null,
  today: string,
): { id: string; name: string }[] {
  const rows = seasons
    .filter((row) => row.startDate && row.endDate && row.startDate.slice(0, 10) <= today)
    .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''))
    .map(({ id, name }) => ({ id, name }));
  return !answered || rows.some((row) => row.id === answered.id) ? rows : [answered, ...rows];
}
