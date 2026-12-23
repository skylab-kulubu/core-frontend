import type {
  Attention,
  AttendanceTrend,
  ReportPeriod,
  ReportPerson,
  ReportQuery,
  ReportTask,
  ReportWeek,
} from '@/lib/api/workspace-report';
import type { WorkspaceRole, WorkspaceSummary } from '@/lib/api/workspaces';
import { TEAM_TIME_ZONE, istanbulLocalToIso } from '@/lib/team-workspace';

/** Whoever reads the whole Team's report; a Sub-team's Leader reads their Sub-teams' alone. */
export function readsWholeReport(role: WorkspaceRole): boolean {
  return role === 'leader' || role === 'privileged' || role === 'reader';
}

/** The Sub-teams the reader may narrow the report to. */
export function reportScopes(
  role: WorkspaceRole,
  summary: Pick<WorkspaceSummary, 'subTeams'> | null,
): WorkspaceSummary['subTeams'] {
  const all = summary?.subTeams ?? [];
  return readsWholeReport(role) ? all : all.filter((team) => team.canManage);
}

/** The board's filters as the address keeps them: the days "YYYY-MM-DD", both included. */
export type BoardFilters = { season: string; from: string; to: string; scope: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function readBoardFilters(params: Pick<URLSearchParams, 'get'>): BoardFilters {
  const day = (key: string) => {
    const value = params.get(key) ?? '';
    return DAY.test(value) ? value : '';
  };
  const from = day('from');
  const to = day('to');
  return {
    // Days stand in place of a Season: both would count only what is in the two
    season: from || to ? '' : (params.get('season') ?? ''),
    from,
    to,
    scope: params.get('scope') ?? '',
  };
}

/** The filters as core asks: the last day is included, so `to` is the next day's midnight. */
export function reportQuery(filters: BoardFilters): ReportQuery {
  const next = (day: string) => {
    const date = new Date(`${day}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return '';
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
  };
  const midnight = (day: string) => (day ? istanbulLocalToIso(`${day}T00:00`) : undefined);
  return {
    season: filters.season || undefined,
    from: midnight(filters.from),
    to: filters.to ? midnight(next(filters.to)) : undefined,
    scope: filters.scope || undefined,
  };
}

/** Whether a report read for `held` already answers `asked`: the Season of now, then by its id. */
export function answersQuery(
  held: { query: ReportQuery; period: Pick<ReportPeriod, 'seasonId'> },
  asked: ReportQuery,
): boolean {
  const { query } = held;
  if (query.scope !== asked.scope || query.from !== asked.from || query.to !== asked.to) {
    return false;
  }
  if (query.season === asked.season) return true;
  // With days alone the report is not narrowed to a Season
  return (
    !query.season &&
    !query.from &&
    !query.to &&
    Boolean(asked.season) &&
    asked.season === held.period.seasonId
  );
}

/** "%84"; a dash with nothing to divide. */
export function percentText(rate: number | null | undefined): string {
  return typeof rate === 'number' && Number.isFinite(rate) ? `%${Math.round(rate * 100)}` : '—';
}

/**
 * "+5 puan", "−5 puan": the last four weeks against the four before, the difference of the two
 * figures as written beside it (trendText); none without both.
 */
export function changeText(
  trend: Pick<AttendanceTrend, 'recent' | 'previous'>,
): { text: string; tone: 'positive' | 'negative' | 'neutral' } | null {
  const { recent, previous } = trend;
  if (recent.rate === null || previous.rate === null) return null;
  const points = Math.round(recent.rate * 100) - Math.round(previous.rate * 100);
  if (points === 0) return { text: 'değişmedi', tone: 'neutral' };
  return points > 0
    ? { text: `+${points} puan`, tone: 'positive' }
    : { text: `−${-points} puan`, tone: 'negative' };
}

/** Whether the period is over: core counts it as of its end, not of now (an hour for the clocks). */
export function isPast(period: Pick<ReportPeriod, 'asOf'>, now: Date): boolean {
  return now.getTime() - new Date(period.asOf).getTime() > 3_600_000;
}

/** "Son 4 hafta %90, önceki 4 hafta %85"; of a period that is over, its last four weeks. */
export function trendText(
  trend: Pick<AttendanceTrend, 'recent' | 'previous'>,
  past = false,
): string | null {
  if (trend.recent.rate === null) return null;
  const recent = `${past ? 'Dönemin son 4 haftası' : 'Son 4 hafta'} ${percentText(trend.recent.rate)}`;
  return trend.previous.rate === null
    ? recent
    : `${recent}, önceki 4 hafta ${percentText(trend.previous.rate)}`;
}

function shortDay(date: Date): string {
  return date.toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'short',
    timeZone: TEAM_TIME_ZONE,
  });
}

/** "4 Ara": a meeting's column in the matrix. */
export function columnDay(iso: string): string {
  return shortDay(new Date(iso));
}

/** The weeks with a meeting that counts, as the line's points in whole percents. */
export function weekPoints(weeks: readonly ReportWeek[]): { week: string; rate: number }[] {
  return weeks.flatMap((row) =>
    row.rate === null
      ? []
      : [{ week: shortDay(new Date(`${row.week}T12:00:00Z`)), rate: Math.round(row.rate * 100) }],
  );
}

/** How many tasks the deliveries chart draws. */
export const TASK_BARS = 8;
const LABEL_MAX = 24;

/** The latest tasks with a delivery to count, by due; long titles are cut for the axis. */
export function taskBars(items: readonly ReportTask[]) {
  return items
    .filter((task) => task.onTime + task.late + task.missing > 0)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
    .slice(-TASK_BARS)
    .map((task) => ({
      task:
        task.title.length > LABEL_MAX
          ? `${task.title.slice(0, LABEL_MAX - 1).trimEnd()}…`
          : task.title,
      onTime: task.onTime,
      late: task.late,
      missing: task.missing,
    }));
}

export function personName(person: Pick<ReportPerson, 'firstName' | 'lastName'>): string {
  return `${person.firstName} ${person.lastName}`.trim() || 'Adsız';
}

export function attentionText(attention: Attention): string {
  switch (attention.reason) {
    case 'absent_in_a_row':
      return `Son ${attention.count} toplantıya gelmedi`;
    case 'missing_tasks':
      return `Son 4 haftada ${attention.count} görevi eksik`;
    default:
      return 'İlgi bekliyor';
  }
}
