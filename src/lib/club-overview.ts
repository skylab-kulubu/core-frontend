import type {
  ClubOverview,
  ClubQuery,
  StatusUpdate,
  TeamAlert,
  TeamOverview,
  TeamStatus,
} from '@/lib/api/club-overview';
import type { StatusChipKind } from '@/lib/status-chip';
import { columnDay, percentText } from '@/lib/team-report';
import { TEAM_TIME_ZONE, workspaceTeamName } from '@/lib/team-workspace';

/** Ekip panosu's address: every open Team side by side. */
export const CLUB_OVERVIEW_HREF = '/teams/overview';

export const TEAM_STATUSES: readonly TeamStatus[] = ['on_track', 'at_risk', 'off_track'];

const STATUS: Record<TeamStatus, { label: string; chip: StatusChipKind }> = {
  on_track: { label: 'Yolunda', chip: 'active' },
  at_risk: { label: 'Riskli', chip: 'pending' },
  off_track: { label: 'Yolunda değil', chip: 'passive' },
};

/** A status as its chip; a Team that never wrote one has a quiet "Yazılmadı". */
export function statusFacts(update: Pick<StatusUpdate, 'status'> | null): {
  label: string;
  chip: StatusChipKind;
} {
  return (update && STATUS[update.status]) || { label: 'Yazılmadı', chip: 'neutral' };
}

export function statusAuthor(update: Pick<StatusUpdate, 'author'>): string {
  if (!update.author) return 'Silinmiş kullanıcı';
  return `${update.author.firstName} ${update.author.lastName}`.trim() || 'Adsız';
}

/** An alert in a few words, with the figure that raised it: the last four weeks', not the period's. */
export function alertText({ code, value, since }: TeamAlert): string {
  switch (code) {
    case 'no_recent_meeting':
      return value === null ? 'Toplantı yok' : `${value} gündür toplantı yok`;
    case 'low_attendance':
      return `Son 4 haftada devam ${percentText(value)}`;
    case 'attendance_drop':
      return value === null ? 'Devam düştü' : `Devam ${Math.round(value * 100)} puan düştü`;
    case 'low_on_time':
      return `Son 4 haftada zamanında teslim ${percentText(value)}`;
    case 'no_leader':
      return since ? 'Liderin süresi doldu' : 'Lider yok';
    case 'no_status':
      return value === null ? 'Durum yazılmadı' : `Durum ${value} gündür yazılmadı`;
    default:
      return 'Uyarı var';
  }
}

const day = (date: Date) => date.toLocaleDateString('sv-SE', { timeZone: TEAM_TIME_ZONE });

/** "bugün", "dün", "6 gün önce", by the club's calendar days. */
export function daysAgo(iso: string, now: Date): string {
  const days = Math.round((Date.parse(day(now)) - Date.parse(day(new Date(iso)))) / 86_400_000);
  if (days <= 0) return 'bugün';
  return days === 1 ? 'dün' : `${days} gün önce`;
}

/** The lengths of the weekly series the board offers; the first is core's own. */
export const CLUB_WEEKS = [12, 4, 8, 26] as const;

/** How many Teams the trend draws beside the club. */
export const COMPARED = 3;

/** The board's filters as the address keeps them. */
export type ClubFilters = {
  season: string;
  weeks: number;
  area: string;
  /** The compared Teams by slot: a Team keeps its place, so its colour, when another leaves. */
  compare: readonly string[];
};

export function readClubFilters(params: Pick<URLSearchParams, 'get'>): ClubFilters {
  const weeks = Number(params.get('weeks'));
  return {
    season: params.get('season') ?? '',
    weeks: (CLUB_WEEKS as readonly number[]).includes(weeks) ? weeks : CLUB_WEEKS[0],
    area: params.get('area') ?? '',
    compare: (params.get('compare') ?? '').split(',').slice(0, COMPARED),
  };
}

export function clubQuery({ season, weeks, area }: Omit<ClubFilters, 'compare'>): ClubQuery {
  return { season: season || undefined, weeks, area: area || undefined };
}

/** Puts a Team in the first free slot, or takes it out of its own; full, nothing changes. */
export function toggleCompared(slots: readonly string[], id: string): string[] {
  const out = Array.from({ length: COMPARED }, (_, i) => slots[i] ?? '');
  const at = out.includes(id) ? out.indexOf(id) : out.indexOf('');
  if (at >= 0) out[at] = out[at] === id ? '' : id;
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}

const points = (rate: number | null) => (rate === null ? null : Math.round(rate * 100));

/** "30 Kas": a week by its Monday. */
export const weekLabel = (week: string) => columnDay(`${week}T12:00:00Z`);

/** The Teams with a rate, the highest first, as the bars beside the club's average. */
export function attendanceBars(teams: readonly TeamOverview[]) {
  return teams
    .filter((row) => row.attendance.rate !== null)
    .sort((a, b) => (b.attendance.rate ?? 0) - (a.attendance.rate ?? 0))
    .map((row) => ({
      id: row.team.id,
      name: workspaceTeamName(row.team),
      rate: row.attendance.rate ?? 0,
      came: row.attendance.present + row.attendance.late,
      of: row.attendance.present + row.attendance.late + row.attendance.absent,
    }));
}

/** The club's weekly rate with each compared Team's under its slot (`t0`…), a row per week. */
export function trendRows(
  overview: Pick<ClubOverview, 'club'>,
  compared: readonly (TeamOverview | undefined)[],
) {
  return overview.club.attendance.weeks.map((row) => {
    const out: Record<string, string | number | null> = {
      week: weekLabel(row.week),
      club: points(row.rate),
    };
    compared.forEach((team, slot) => {
      if (!team) return;
      const own = team.attendance.weeks.find((w) => w.week === row.week);
      out[`t${slot}`] = points(own?.rate ?? null);
    });
    return out;
  });
}

/** How each Team's due assignments went, as shares of 100, the most on time first. */
export function deliveryBars(teams: readonly TeamOverview[]) {
  return teams
    .filter((row) => row.tasks.rate !== null)
    .sort((a, b) => (b.tasks.rate ?? 0) - (a.tasks.rate ?? 0))
    .map(({ team, tasks }) => {
      const all = tasks.onTime + tasks.late + tasks.missing;
      const onTime = (tasks.onTime / all) * 100;
      const late = (tasks.late / all) * 100;
      return { team: workspaceTeamName(team), onTime, late, missing: 100 - onTime - late };
    });
}
