/** @jest-environment ./src/test/setup/berlin-environment.ts */
import { toDatetimeLocal, toRfc3339 } from '@/lib/datetime-local';
import { copyEnd, defaultCopyStart } from '@/lib/event-copy';
import { formatEventWhen, formatEventWhenShort } from '@/lib/events-view';
import { formatApplicantWhen } from '@/lib/tickets-ui';
import { getInclusiveLocalCalendarDates } from '@/lib/utils/eventCalendar';

describe('the panel’s times in a browser abroad', () => {
  it('runs on Berlin’s clock', () => {
    expect(new Date('2026-07-01T12:00:00Z').getHours()).toBe(14);
  });

  it('takes a typed time as Istanbul’s, in winter and in summer', () => {
    expect(toRfc3339('2026-12-04T18:00')).toBe('2026-12-04T15:00:00.000Z');
    expect(toRfc3339('2026-07-04T18:00')).toBe('2026-07-04T15:00:00.000Z');
    expect(toRfc3339('')).toBeUndefined();
  });

  it('fills a form with Istanbul’s time, and saves it back unchanged', () => {
    expect(toDatetimeLocal('2026-12-04T15:00:00Z')).toBe('2026-12-04T18:00');
    expect(toDatetimeLocal('2026-12-04T21:30:00Z')).toBe('2026-12-05T00:30');
    expect(toRfc3339(toDatetimeLocal('2026-07-04T15:00:00Z'))).toBe('2026-07-04T15:00:00.000Z');
    expect(toDatetimeLocal(undefined)).toBe('');
  });

  it('shows the event on the days that were typed', () => {
    const event = {
      id: 'e1',
      name: 'Kamp',
      startDate: toRfc3339('2026-12-04T00:00'),
      endDate: toRfc3339('2026-12-05T23:59'),
    };
    expect(formatEventWhen(event)).toBe('4 Ara 2026 – 5 Ara 2026');
    expect(formatEventWhenShort(event)).toBe('4–5 Ara 2026');
    expect(
      getInclusiveLocalCalendarDates(event.startDate, event.endDate).map((day) => day.getDate()),
    ).toEqual([4, 5]);
  });

  it('says today and yesterday by Istanbul’s day', () => {
    const now = new Date('2026-12-31T22:30:00Z');
    expect(formatApplicantWhen('2026-12-31T21:15:00Z', now)).toBe('Bugün, 00:15');
    expect(formatApplicantWhen('2026-12-31T20:15:00Z', now)).toBe('Dün, 23:15');
    expect(formatApplicantWhen('2026-12-29T21:30:00Z', now)).toBe('30 Ara 2026');
  });

  it('copies an event at its own hour, over a clock change too', () => {
    // Berlin goes to summer time on 28 March 2027, between the two days
    const source = { startDate: '2026-03-27T18:00:00Z', endDate: '2026-03-28T18:00:00Z' };
    expect(defaultCopyStart(source.startDate, new Date('2026-10-25T12:00:00Z'))).toBe(
      '2027-03-27T21:00',
    );
    expect(copyEnd(source, '2027-03-27T21:00')).toBe('2027-03-28T21:00');
  });
});
