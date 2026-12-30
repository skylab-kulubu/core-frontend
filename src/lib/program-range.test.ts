import { outsideProgram, outsideProgramLine } from './program-range';

const event = { startDate: '2027-05-17T18:00', endDate: '2027-05-17T20:00' };
const session = (startTime?: string, endTime?: string, cancelled?: boolean) => ({
  startTime,
  endTime,
  cancelled,
});
const day = (startDate?: string, endDate?: string) => ({ startDate, endDate });

describe('outsideProgram', () => {
  it('counts the day and the session left on the old date', () => {
    expect(
      outsideProgram(
        event,
        [day('2027-05-10T00:00', '2027-05-10T23:59')],
        [session('2027-05-10T18:00', '2027-05-10T20:00')],
      ),
    ).toEqual({ days: 1, sessions: 1 });
  });

  it('counts a session left on the old hour of the same day', () => {
    expect(
      outsideProgram(event, [], [session('2027-05-17T16:00', '2027-05-17T18:00')]).sessions,
    ).toBe(1);
  });

  it.each([
    ['inside', session('2027-05-17T18:30', '2027-05-17T19:00')],
    ['reaching past the end', session('2027-05-17T19:00', '2027-05-17T21:00')],
    ['without a time', session()],
    ['with only a start, on the day', session('2027-05-17T09:00')],
    ['cancelled', session('2027-05-10T18:00', '2027-05-10T20:00', true)],
  ])('leaves out a session %s', (_name, row) => {
    expect(outsideProgram(event, [], [row]).sessions).toBe(0);
  });

  it('goes by the calendar day of a row with one time', () => {
    expect(outsideProgram(event, [day('2027-05-10T00:00')], []).days).toBe(1);
    expect(outsideProgram(event, [day('2027-05-17T00:00')], []).days).toBe(0);
  });

  it('leaves out a whole day around the event, and an event that starts and ends at once', () => {
    const whole = [day('2027-05-17T00:00', '2027-05-17T23:59')];
    expect(outsideProgram(event, whole, []).days).toBe(0);
    expect(outsideProgram({ ...event, endDate: event.startDate }, whole, []).days).toBe(0);
  });

  it('takes an event without an end to last a day', () => {
    const open = { startDate: event.startDate };
    expect(
      outsideProgram(open, [], [session('2027-05-18T10:00', '2027-05-18T11:00')]).sessions,
    ).toBe(0);
    expect(
      outsideProgram(open, [], [session('2027-05-19T10:00', '2027-05-19T11:00')]).sessions,
    ).toBe(1);
  });

  it.each([
    ['no start', { endDate: event.endDate }],
    ['an end before the start', { startDate: event.startDate, endDate: '2027-05-16T20:00' }],
  ])('says nothing with %s', (_name, dates) => {
    expect(
      outsideProgram(dates, [], [session('2027-05-10T18:00', '2027-05-10T20:00')]).sessions,
    ).toBe(0);
  });
});

describe('outsideProgramLine', () => {
  it.each([
    [{ days: 1, sessions: 2 }, '1 gün ve 2 oturum etkinlik zamanının dışında.'],
    [{ days: 0, sessions: 3 }, '3 oturum etkinlik zamanının dışında.'],
    [{ days: 1, sessions: 0 }, '1 gün etkinlik zamanının dışında.'],
    [{ days: 0, sessions: 0 }, ''],
  ])('%j', (counts, line) => {
    expect(outsideProgramLine(counts)).toBe(line);
  });
});
