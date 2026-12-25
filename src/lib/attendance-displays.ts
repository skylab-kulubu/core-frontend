import type { AttendanceDisplayState } from '@/lib/api/attendance-displays';
import { ProblemError } from '@/lib/api/core';
import type { EventSession } from '@/lib/api/sessions';
import { coreProblemMessage, eventClosedMessage } from '@/lib/core-problems';
import { eventEndsAt, eventStatusOf, type DatedEvent } from '@/lib/events-view';
import type { StatusChipKind } from '@/lib/status-chip';

/** The longest name core takes for a link. */
export const DISPLAY_LABEL_MAX = 80;
/** How long each QR lives, in seconds: core's default first, then its bounds' steps. */
export const DISPLAY_TTLS = [60, 90, 120, 180] as const;

export const DISPLAY_STATES: Readonly<
  Record<AttendanceDisplayState, { kind: StatusChipKind; label: string }>
> = {
  active: { kind: 'live', label: 'QR gösteriyor' },
  between_sessions: { kind: 'upcoming', label: 'Oturum arası' },
  overlap_pick_needed: { kind: 'pending', label: 'Oturumlar çakışıyor' },
  not_started: { kind: 'upcoming', label: 'Başlamadı' },
  ended: { kind: 'ended', label: 'Bitti' },
  revoked: { kind: 'cancelled', label: 'İptal edildi' },
};

/** Whether a link can be pinned to the session: core wants its start and end, and it live. */
export function canPinDisplay(session: EventSession): boolean {
  return Boolean(!session.cancelled && session.startTime && session.endTime);
}

/** Why no link can be made for the event now, or null: core makes one only for an open event. */
export function displayCreateBlock(
  event: Pick<DatedEvent, 'status' | 'startDate' | 'endDate'>,
  now = new Date(),
): string | null {
  const status = eventStatusOf(event);
  if (status === 'draft') return 'Etkinlik yayımlanınca bağlantı oluşturabilirsin.';
  if (status === 'cancelled') return 'Etkinlik iptal edilmiş; yeni bağlantı oluşturulmaz.';
  const end = eventEndsAt(event);
  if (end === null) return 'Bağlantı için önce etkinliğin tarihini gir.';
  if (end <= now.getTime()) return 'Etkinlik bitmiş; yeni bağlantı oluşturulmaz.';
  return null;
}

/** Whether core serves no links to this reader: a core without the feature, or a refusal. */
export function displaysAbsent(error: unknown): boolean {
  return error instanceof ProblemError && [403, 404, 405].includes(error.status);
}

/** Why core made no link. */
export function displayCreateFailure(error: unknown): string {
  if (error instanceof ProblemError) {
    if (error.code === 'attendance_display_invalid') {
      const fields = Array.isArray(error.fields.fields) ? error.fields.fields : [];
      if (fields.includes('sessionId')) {
        return 'Oturum artık yok ya da iptal edilmiş; sayfayı yenileyip yeniden seç.';
      }
      if (fields.includes('label')) return `Ad 1–${DISPLAY_LABEL_MAX} karakter olmalı.`;
      return 'QR süresi geçersiz; yeniden seç.';
    }
    if (error.code === 'session_times_required') {
      return 'Oturumun başlangıç ve bitiş saati olmalı.';
    }
    if (error.code === 'event_dates_required') return 'Önce etkinliğin tarihini gir.';
    if (error.code === 'event_closed') {
      return eventClosedMessage(error) ?? 'Etkinlik açık değil; yeni bağlantı oluşturulmaz.';
    }
  }
  return coreProblemMessage(error, 'Bağlantı oluşturulamadı.');
}
