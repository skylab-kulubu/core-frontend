import type { EventDay } from '@/lib/api/eventDays';
import type { EventSession } from '@/lib/api/sessions';
import { eventEndsAt } from '@/lib/events-view';
import { istanbulDay } from '@/lib/management-terms';

function at(value?: string | null): number {
  return value ? Date.parse(value) : NaN;
}

/** The club's calendar day, whatever zone the browser is in. */
const dayOf = (moment: number) => istanbulDay(new Date(moment).toISOString());

/** How many of the event's days and live sessions fall outside its own time. */
export type OutsideProgram = { days: number; sessions: number };

/**
 * The days and sessions left outside the event's start and end, as after the event was
 * postponed: those with no moment in common with it. One with a single time goes by its
 * calendar day, one without a time is not counted, nor is a cancelled session.
 */
export function outsideProgram(
  event: { startDate?: string; endDate?: string },
  days: readonly Pick<EventDay, 'startDate' | 'endDate'>[],
  sessions: readonly Pick<EventSession, 'startTime' | 'endTime' | 'cancelled'>[],
): OutsideProgram {
  const start = at(event.startDate);
  const end = eventEndsAt(event);
  if (Number.isNaN(start) || end === null || end < start) return { days: 0, sessions: 0 };

  const outside = (fromValue?: string, toValue?: string): boolean => {
    const from = at(fromValue);
    const to = at(toValue);
    if (Number.isNaN(from) && Number.isNaN(to)) return false;
    if (Number.isNaN(from) || Number.isNaN(to)) {
      const day = dayOf(Number.isNaN(from) ? to : from);
      return day < dayOf(start) || day > dayOf(end);
    }
    const overlaps = Math.max(from, start) < Math.min(to, end);
    // Something without a length has no overlap, only a place inside
    const inside = (from >= start && to <= end) || (start >= from && end <= to);
    return !overlaps && !inside;
  };

  return {
    days: days.filter((day) => outside(day.startDate, day.endDate)).length,
    sessions: sessions.filter(
      (session) => !session.cancelled && outside(session.startTime, session.endTime),
    ).length,
  };
}

/** "1 gün ve 2 oturum etkinlik zamanının dışında."; empty when nothing is outside. */
export function outsideProgramLine({ days, sessions }: OutsideProgram): string {
  const parts = [days ? `${days} gün` : '', sessions ? `${sessions} oturum` : ''].filter(Boolean);
  return parts.length ? `${parts.join(' ve ')} etkinlik zamanının dışında.` : '';
}
