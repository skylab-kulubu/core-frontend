import type { DoorStaffRow, DoorStaffStats } from '@/lib/api/door-staff';

const TIME_ZONE = 'Europe/Istanbul';

const dayKey = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const clock = new Intl.DateTimeFormat('tr-TR', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
});
const dayClock = new Intl.DateTimeFormat('tr-TR', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** "16:02 – 21:40" on one day, "27 Kas 16:02 – 28 Kas 01:10" across days; "—" without marks. */
export function doorSpan(first: string | null, last: string | null): string {
  if (!first || !last) return '—';
  const a = new Date(first);
  const b = new Date(last);
  if (!Number.isFinite(a.getTime()) || !Number.isFinite(b.getTime())) return '—';
  if (dayKey.format(a) === dayKey.format(b)) {
    const from = clock.format(a);
    const to = clock.format(b);
    return from === to ? from : `${from} – ${to}`;
  }
  return `${dayClock.format(a)} – ${dayClock.format(b)}`;
}

/** The hours of a row for a bar chart: "19:00" (or "27 Kas 19:00" across days) and the count. */
export function doorHourRows(row: DoorStaffRow): { hour: string; count: number }[] {
  const days = new Set(row.hours.map((h) => dayKey.format(new Date(h.hour))));
  return row.hours.map((h) => ({
    hour: days.size > 1 ? dayClock.format(new Date(h.hour)) : clock.format(new Date(h.hour)),
    count: h.count,
  }));
}

/** The busiest hour of a row, "19:00 (31)"; "" without marks. */
export function doorPeakHour(row: DoorStaffRow): string {
  let best: DoorStaffRow['hours'][number] | null = null;
  for (const h of row.hours) if (!best || h.count > best.count) best = h;
  return best ? `${clock.format(new Date(best.hour))} (${best.count})` : '';
}

/**
 * The people a row let in (core's DoorPeople): its entries, and its Walk-ins that wrote no entry
 * (the per-session mode's). A scan that wrote a check-in and the day's entry is one person.
 */
export function doorPeople(row: DoorStaffRow): number {
  return row.entries.total + row.walkIns - row.entries.walkIn;
}

/** A nameless account still needs a label; never its e-mail. */
export function doorStaffName(row: DoorStaffRow): string {
  return row.name.trim() || 'Adsız hesap';
}

/** The event's totals over the staff rows, and the people's own and the unattributed. */
export function doorTotals(stats: DoorStaffStats) {
  const sum = (pick: (row: DoorStaffRow) => number) =>
    stats.staff.reduce((total, row) => total + pick(row), 0);
  const others = stats.others;
  return {
    staff: stats.staff.filter((row) => row.entries.total + row.checkIns.total + row.walkIns > 0)
      .length,
    entries: sum((row) => row.entries.total),
    walkIns: sum((row) => row.walkIns),
    checkIns: sum((row) => row.checkIns.total),
    undone: sum((row) => row.undone),
    selfEntries: others?.selfEntries ?? 0,
    selfCheckIns: others?.selfCheckIns ?? 0,
    unattributedEntries: others?.unattributedEntries ?? 0,
    unattributedCheckIns: others?.unattributedCheckIns ?? 0,
  };
}
