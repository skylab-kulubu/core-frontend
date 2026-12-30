import type { EventDay } from '@/lib/api/eventDays';
import type { VenueEntryDay } from '@/lib/api/tickets';

/** "Gün 1" when the day is the Event's, else "12 Aralık Cuma". */
export function venueDayLabel(
  row: Pick<VenueEntryDay, 'date' | 'eventDayId'>,
  days: readonly EventDay[],
): string {
  const named = row.eventDayId ? days.find((day) => day.id === row.eventDayId)?.name : undefined;
  if (named) return named;
  const [year, month, date] = row.date.split('-').map(Number);
  return new Date(year, month - 1, date).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    weekday: 'long',
  });
}
