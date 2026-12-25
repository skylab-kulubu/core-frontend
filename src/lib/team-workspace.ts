import { ProblemError } from '@/lib/api/core';
import type {
  AttendanceLine,
  AttendanceRate,
  AttendanceStatus,
  CheckInMeeting,
  Meeting,
  MeetingStatus,
  TeamRef,
  WorkspaceRole,
  WorkspaceSummary,
  WorkspaceTeam,
} from '@/lib/api/workspaces';
import { WORKSPACE_PROBLEMS as P } from '@/lib/api/workspaces';
import type { CapabilitiesState } from '@/lib/capabilities-context';
import { coreProblemMessage } from '@/lib/core-problems';
import type { StatusChipKind } from '@/lib/status-chip';

/** The club's clock: meetings and their series are in Istanbul (UTC+3 all year since 2016). */
export const TEAM_TIME_ZONE = 'Europe/Istanbul';
const ISTANBUL_OFFSET = '+03:00';

/** How long before its start a meeting's attendance may be opened (core: 15 minutes). */
export const OPEN_BEFORE_MS = 15 * 60_000;

/** The pages of the panel the workspace adds. */
export const MY_WORK_HREF = '/my-work';
export const CHECK_IN_HREF = '/my-work/check-in';

export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  leader: 'Lider',
  subteam_leader: 'Alt ekip lideri',
  privileged: 'Yönetim',
  member: 'Ekip üyesi',
  reader: 'Okuyucu',
};

export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: 'Var',
  late: 'Geç',
  excused: 'Mazeretli',
  absent: 'Yok',
  pending: 'Bekleniyor',
};

const SOURCE_LABELS: Record<string, string> = {
  code: 'Kod',
  qr: 'QR',
  manual: 'Elle',
  notice: 'Önceden bildirdi',
  close: 'Kapanışta',
  import: 'Aktarım',
};

export function sourceLabel(source: string | undefined): string {
  if (!source) return '—';
  return SOURCE_LABELS[source] ?? source;
}

/** The person's workspaces from core's capabilities; none while the switch is off or unread. */
export function workspaceTeams(capabilities: CapabilitiesState): WorkspaceTeam[] {
  if (capabilities.status !== 'ready') return [];
  const workspace = capabilities.data.workspace;
  if (!workspace || workspace.mode === 'off') return [];
  return workspace.teams ?? [];
}

/**
 * Whether core lets the person read every Team side by side (ADMIN, YK, DK) while the switch is
 * on, and serves it: a core before the overview already gave its readers `workspace.clubOverview`.
 */
export function readsClubOverview(capabilities: CapabilitiesState): boolean {
  if (capabilities.status !== 'ready') return false;
  const { workspace, features } = capabilities.data;
  return Boolean(
    workspace && workspace.mode !== 'off' && workspace.clubOverview && features?.clubOverview,
  );
}

/** A Team by its Turkish name, else its code. */
export function workspaceTeamName(team: Pick<TeamRef, 'code' | 'displayName'>): string {
  return team.displayName?.tr?.trim() || team.code;
}

/** The chip a status is drawn with; none for a person still awaited. */
export function attendanceChipKind(status: AttendanceStatus): StatusChipKind | null {
  switch (status) {
    case 'present':
      return 'checked-in';
    case 'late':
      return 'pending';
    case 'excused':
      return 'neutral';
    case 'absent':
      return 'passive';
    default:
      return null;
  }
}

/** "18:04", Istanbul time. */
export function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TEAM_TIME_ZONE,
  });
}

/** "Var · 18:04" for a check-in, else the status alone. */
export function attendanceLabel(status: AttendanceStatus, markedAt?: string): string {
  const label = ATTENDANCE_LABELS[status];
  return (status === 'present' || status === 'late') && markedAt
    ? `${label} · ${timeOf(markedAt)}`
    : label;
}

function istanbulDay(date: Date): string {
  return date.toLocaleDateString('en-CA', { timeZone: TEAM_TIME_ZONE });
}

/** "Perşembe 4 Aralık" (with `year`, "Perşembe 4 Aralık 2026"), Istanbul's day. */
function longDay(date: Date, year = false): string {
  const part = (options: Intl.DateTimeFormatOptions) =>
    date.toLocaleDateString('tr-TR', { ...options, timeZone: TEAM_TIME_ZONE });
  const words = [part({ weekday: 'long' }), part({ day: 'numeric', month: 'long' })];
  if (year) words.push(part({ year: 'numeric' }));
  return words.join(' ');
}

/** "Bugün", "Yarın" or "Perşembe 4 Aralık", Istanbul's day. */
export function dayLabel(iso: string, now: Date): string {
  const day = istanbulDay(new Date(iso));
  if (day === istanbulDay(now)) return 'Bugün';
  if (day === istanbulDay(new Date(now.getTime() + 86_400_000))) return 'Yarın';
  return longDay(new Date(iso));
}

/** "Bugün 18:00", "Yarın 18:00" or "3 Aralık 15:00": a start in few words, for a phone's row. */
export function shortWhen(iso: string, now: Date): string {
  const day = dayLabel(iso, now);
  const short =
    day === 'Bugün' || day === 'Yarın'
      ? day
      : new Date(iso).toLocaleDateString('tr-TR', {
          day: 'numeric',
          month: 'long',
          timeZone: TEAM_TIME_ZONE,
        });
  return `${short} ${timeOf(iso)}`;
}

/** "Salı 2 Aralık 2026", Istanbul's day. */
export function dateLabel(iso: string): string {
  return longDay(new Date(iso), true);
}

/** "18:00–19:30". */
export function timeRange(meeting: Pick<Meeting, 'startsAt' | 'endsAt'>): string {
  return `${timeOf(meeting.startsAt)}–${timeOf(meeting.endsAt)}`;
}

/** "YYYY-MM-DDTHH:mm" (a form's day and time, Istanbul's) as an RFC 3339 instant. */
export function istanbulLocalToIso(local: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return undefined;
  const date = new Date(`${local}:00${ISTANBUL_OFFSET}`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

/** An instant as a form's "YYYY-MM-DDTHH:mm", Istanbul's. */
export function isoToIstanbulLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = istanbulDay(date);
  const time = date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: TEAM_TIME_ZONE,
  });
  return `${day}T${time}`;
}

/** The six digits typed, spaces and dashes left out; null when they are not six digits. */
export function normalizeCheckInCode(text: string): string | null {
  const digits = text.replace(/[\s-]/g, '');
  return /^\d{6}$/.test(digits) ? digits : null;
}

/** "482 913": the code as a room reads it. */
export function formatCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

/** The address a meeting's QR carries: the panel's check-in page with the code (no person). */
export function checkInUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}${CHECK_IN_HREF}?code=${encodeURIComponent(code)}`;
}

/** Why a check-in was refused, in the member's words; `options` when the code is open twice. */
export type CheckInFailure = {
  message: string;
  options?: CheckInMeeting[];
  retryAfterSeconds?: number;
};

function waitWords(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `${minutes} dakika`;
}

export function checkInFailure(error: unknown): CheckInFailure {
  if (!(error instanceof ProblemError)) {
    return { message: coreProblemMessage(error, 'Yoklama alınamadı') };
  }
  switch (error.code) {
    case P.codeInvalid:
      return { message: 'Bu kod açık bir toplantının değil. Ekrandaki kodu yaz.' };
    case P.codeExpired:
      return { message: 'Kodun süresi geçti. Ekrandaki yeni kodu yaz.' };
    case P.meetingClosed:
      return { message: 'Bu toplantının yoklaması kapandı.' };
    case P.notInScope:
      return { message: 'Bu toplantı senin ekibinin ya da alt ekibinin değil.' };
    case P.notExpected:
      return { message: 'Bu toplantıda yoklaman alınamıyor.' };
    case P.ambiguous: {
      const options = Array.isArray(error.fields.options)
        ? (error.fields.options as CheckInMeeting[])
        : [];
      return { message: 'Bu kod iki toplantıda açık. Hangisindesin?', options };
    }
    case P.rateLimited: {
      const seconds = Number(error.fields.retryAfterSeconds);
      const retryAfterSeconds = Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
      return {
        message: `Çok fazla yanlış kod. ${waitWords(retryAfterSeconds ?? 600)} sonra yeniden dene.`,
        retryAfterSeconds,
      };
    }
    default:
      if (error.status === 404) return { message: 'Yoklama şu an kapalı.' };
      return { message: coreProblemMessage(error, 'Yoklama alınamadı') };
  }
}

/** A manager's command refused by core, in the panel's words. */
export function meetingProblemMessage(error: unknown, fallback: string): string {
  if (error instanceof ProblemError) {
    switch (error.code) {
      case P.attendanceNotYet:
        return 'Yoklama başlangıçtan en çok 15 dakika önce açılır.';
      case P.meetingNotScheduled:
        return 'Toplantı planlı değil; yeniden yükle.';
      case P.meetingNotOpen:
        return 'Yoklama açık değil; yeniden yükle.';
      case P.meetingNotEditable:
        return 'Kapanmış ya da iptal edilmiş toplantı değiştirilemez.';
      case P.meetingNotCancelled:
        return 'Toplantı iptal edilmemiş.';
      case P.notExpected:
        return 'Bu kişi bu toplantıda işaretlenemez.';
      case P.scopeInvalid:
        return 'Kapsam yalnız bu ekip ya da alt ekipleri olabilir.';
    }
  }
  return coreProblemMessage(error, fallback);
}

/**
 * The meeting as its people know it. One its series dropped is archived with the state it had:
 * it is off like a cancelled one.
 */
export function asKnown<T extends Pick<Meeting, 'status' | 'archivedAt'>>(meeting: T): T {
  return meeting.archivedAt && meeting.status !== 'closed'
    ? { ...meeting, status: 'cancelled' }
    : meeting;
}

/** How the meeting stands, in a few words. */
export function meetingStateLabel(status: MeetingStatus): string {
  switch (status) {
    case 'open':
      return 'Yoklama açık';
    case 'closed':
      return 'Yoklama kapandı';
    case 'cancelled':
      return 'İptal';
    default:
      return 'Planlandı';
  }
}

export function meetingStateChip(status: MeetingStatus): StatusChipKind {
  switch (status) {
    case 'open':
      return 'live';
    case 'closed':
      return 'ended';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'upcoming';
  }
}

/** Whether a scheduled meeting's attendance may be opened now (from 15 minutes before it). */
export function attendanceOpensNow(meeting: Pick<Meeting, 'status' | 'startsAt'>, now: Date) {
  return (
    meeting.status === 'scheduled' &&
    now.getTime() >= new Date(meeting.startsAt).getTime() - OPEN_BEFORE_MS
  );
}

/** "Bütün ekip", or the Sub-teams the meeting is for. */
export function scopeLabel(
  scope: readonly string[],
  summary: Pick<WorkspaceSummary, 'team' | 'subTeams'> | null | undefined,
): string {
  const named = scope.filter((id) => id !== summary?.team.id);
  if (!named.length) return 'Bütün ekip';
  return named
    .map((id) => {
      const sub = summary?.subTeams.find((team) => team.id === id);
      return sub ? workspaceTeamName(sub) : 'Alt ekip';
    })
    .join(', ');
}

/** What the rate's choice reads of a Season (core GET /v1/seasons, open to every signed-in person). */
export type SeasonFacts = { id: string; active: boolean; startDate?: string };

/**
 * The person's rate at a Team this Season. core marks it (`current`, core #505): that rate, or
 * none when the person has no closed meeting this Season yet (not the last Season's). An older
 * core without the mark: the Season of the Team's meetings in "İşlerim", else the active one;
 * with neither, the Season that started last, and with no Seasons to read the only rate there is.
 */
export function rateFor(
  teamId: string,
  rates: readonly AttendanceRate[],
  meetings: readonly Pick<Meeting, 'teamId' | 'seasonId'>[],
  seasons: readonly SeasonFacts[] = [],
): AttendanceRate | undefined {
  const own = rates.filter((rate) => rate.teamId === teamId);
  if (own.some((rate) => typeof rate.current === 'boolean')) {
    return own.find((rate) => rate.current === true);
  }
  const of = (id: string | null | undefined) =>
    id ? own.find((rate) => rate.seasonId === id) : undefined;
  const meetingSeason = meetings.find((m) => m.teamId === teamId && m.seasonId)?.seasonId;
  const active = seasons.find((season) => season.active)?.id;
  const latest = own
    .map((rate) => ({ rate, start: seasons.find((s) => s.id === rate.seasonId)?.startDate }))
    .filter((row): row is { rate: AttendanceRate; start: string } => Boolean(row.start))
    .sort((a, b) => b.start.localeCompare(a.start))[0]?.rate;
  const now = meetingSeason ?? active;
  if (now) return of(now);
  return latest ?? (own.length === 1 ? own[0] : undefined);
}

/** The rate as a whole percent; null with nothing to divide. */
export function ratePercent(rate: Pick<AttendanceRate, 'rate'> | undefined): number | null {
  if (!rate || rate.rate === null || !Number.isFinite(rate.rate)) return null;
  return Math.round(rate.rate * 100);
}

/**
 * A person's name in a record. Two reasons leave it without one, each said in its own words: the
 * account was erased, or the record is too old to name anyone (`removed`).
 */
export function lineName(
  line: Pick<AttendanceLine, 'firstName' | 'lastName' | 'erased'> & { removed?: boolean },
): string {
  if (line.erased) return 'Silinmiş kullanıcı';
  if (line.removed) return 'Adı artık saklanmıyor';
  return `${line.firstName ?? ''} ${line.lastName ?? ''}`.trim() || 'Adsız';
}

/** Weekdays as core numbers them: 1 Monday … 7 Sunday. */
export const WEEKDAYS = [
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
  'Pazar',
] as const;

export function weekdayName(weekday: number): string {
  return WEEKDAYS[weekday - 1] ?? String(weekday);
}

/**
 * Whether the reader manages every Group of a scope, as core decides a series' change: the whole
 * Team's managers any scope; a Sub-team's Leader a scope of their Sub-teams alone (`[]`, the
 * whole Team, is not theirs).
 */
export function managesScope(
  summary: Pick<WorkspaceSummary, 'team' | 'can' | 'subTeams'> | null | undefined,
  scope: readonly string[],
): boolean {
  if (!summary) return false;
  if (summary.can.manage) return true;
  const named = scope.filter((id) => id !== summary.team.id);
  return (
    named.length > 0 &&
    named.every((id) => summary.subTeams.some((team) => team.id === id && team.canManage))
  );
}

/** Whether the role writes anything in the workspace (a reader writes nothing). */
export function managesSomething(summary: Pick<WorkspaceSummary, 'can'> | null | undefined) {
  return Boolean(summary?.can.manage || summary?.can.manageSome);
}

/** The workspace's pages under a Team's page. */
/** A Team's overview: its workspace, or its Group's pages. */
export function teamHref(teamId: string): string {
  return `/my-teams/${encodeURIComponent(teamId)}`;
}

export function meetingsHref(teamId: string): string {
  return `/my-teams/${encodeURIComponent(teamId)}/meetings`;
}

export function meetingHref(teamId: string, meetingId: string): string {
  return `${meetingsHref(teamId)}/${encodeURIComponent(meetingId)}`;
}
