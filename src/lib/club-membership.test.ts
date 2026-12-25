import { ProblemError } from '@/lib/api/core';
import {
  lira,
  liraText,
  membershipProblem,
  missingNextYear,
  onDay,
  outsideSeason,
  parseLira,
  recordLeftOpen,
  suggestedYear,
  yearName,
  yearProblem,
} from '@/lib/club-membership';

const problem = (status: number, code?: string, fields: Record<string, unknown> = {}) =>
  new ProblemError(status, 'x', { code, fields });

describe('recordLeftOpen', () => {
  it('is open while nobody knows whether core has the payment', () => {
    expect(recordLeftOpen(new TypeError('Failed to fetch'), false)).toBe(true);
    for (const status of [408, 500, 502, 504]) {
      expect(recordLeftOpen(problem(status), false)).toBe(true);
    }
    expect(recordLeftOpen(problem(503, 'membership_unavailable'), false)).toBe(false);
    for (const status of [400, 401, 403, 404, 409, 422, 429]) {
      expect(recordLeftOpen(problem(status), false)).toBe(false);
    }
  });

  it('stays open on a retry until core answers about that key', () => {
    // These come before core looks the key up: the first try may still be written
    for (const status of [401, 403, 404, 408, 500, 503]) {
      expect(recordLeftOpen(problem(status, 'membership_unavailable'), true)).toBe(true);
    }
    for (const status of [400, 409, 422, 429]) {
      expect(recordLeftOpen(problem(status), true)).toBe(false);
    }
  });
});

describe('membershipProblem', () => {
  it('names the field core does', () => {
    expect(
      membershipProblem(
        problem(400, 'membership_invalid', { field: 'userId', reason: 'account' }),
        'x',
      ),
    ).toEqual({ field: 'person', message: 'Bu hesap kapalı; üye yazılamaz.' });
    expect(membershipProblem(problem(422, 'membership_received_outside_year'), 'x').field).toBe(
      'receivedOn',
    );
    expect(membershipProblem(problem(403), 'x')).toEqual({ message: 'Buna yetkin yok.' });
  });
});

it('writes a fee and a year as people say them', () => {
  expect([2000, 2050, 123456].map(lira)).toEqual(['20 TL', '20,50 TL', '1.234,56 TL']);
  expect(yearName({ label: '2026–2027' })).toBe('2026–2027 yılı');
});

it('reads a fee as it is typed, and nothing else as one', () => {
  expect(['20', ' 20,5 ', '20.50 TL', '0,5'].map(parseLira)).toEqual([2000, 2050, 2050, 50]);
  // 1.250 is a thousand or one and a quarter: not guessed
  expect(['', '0', '1.250', '-5', '20,505', 'yirmi'].map(parseLira)).toEqual(Array(6).fill(null));
  expect([2000, 2050, 5].map(liraText)).toEqual(['20', '20,50', '0,05']);
});

it('says a day with the ending its year is read with', () => {
  expect(['2026-08-31', '2027-09-01', '2030-01-05', '2033-06-30'].map(onDay)).toEqual([
    "31 Ağustos 2026'da",
    "1 Eylül 2027'de",
    "5 Ocak 2030'da",
    "30 Haziran 2033'te",
  ]);
});

describe('suggestedYear', () => {
  const year = {
    seasonId: 's1',
    label: '2026–2027',
    startsOn: '2026-10-01',
    endsOn: '2027-08-31',
    feeKurus: 2050,
    paymentNote: 'Elden',
    state: 'current',
  } as const;

  it('goes on from the last year to the next 31 August', () => {
    expect(suggestedYear([year], '2026-12-25')).toEqual({
      startsOn: '2027-09-01',
      endsOn: '2028-08-31',
      fee: '20,50',
      note: 'Elden',
    });
    // Asked for late: the last day offered is still ahead
    expect(suggestedYear([year], '2028-10-05')).toMatchObject({
      startsOn: '2027-09-01',
      endsOn: '2029-08-31',
    });
    expect(suggestedYear([], '2026-12-25')).toEqual({
      startsOn: '',
      endsOn: '2027-08-31',
      fee: '',
      note: '',
    });
  });

  it('is asked for in the last 30 days, until a year follows', () => {
    expect(missingNextYear([year], '2027-07-31')).toBeNull();
    expect(missingNextYear([year], '2027-08-01')).toBe('2027–2028 yılı');
    const next = { ...year, startsOn: '2027-09-01', endsOn: '2028-08-31', state: 'upcoming' };
    expect(missingNextYear([next as never, year], '2027-08-01')).toBeNull();
    // Cut short in the winter: what is left until August is no "2027–2028"
    expect(missingNextYear([{ ...year, endsOn: '2027-01-14' }], '2026-12-25')).toBe(
      'Sonraki üyelik yılı',
    );
  });
});

describe('outsideSeason', () => {
  const days = { startsOn: '2026-09-01', endsOn: '2027-08-31' };

  it('reads the record’s own days, a school year inside the membership’s too', () => {
    const season = (startDate: string, endDate: string) => ({ name: 'Kayıt', startDate, endDate });
    expect(
      outsideSeason(season('2026-09-28T00:00:00+03:00', '2027-05-31T23:59:00+03:00'), days),
    ).toBe(false);
    // An old one, though it ends in the new year's first days
    expect(
      outsideSeason(season('2025-09-15T00:00:00+03:00', '2026-09-14T00:00:00+03:00'), days),
    ).toBe(true);
  });

  it('reads the name where the record has no days, and says nothing of what it cannot read', () => {
    expect(outsideSeason({ name: '2026-2027' }, days)).toBe(false);
    expect(outsideSeason({ name: '2024-2025' }, days)).toBe(true);
    expect(outsideSeason({ name: 'Yeni' }, days)).toBe(false);
    expect(outsideSeason({ name: '2024-2025' }, { startsOn: '', endsOn: '2027-08-31' })).toBe(
      false,
    );
    // Opened in the middle of the year
    expect(
      outsideSeason({ name: '2026-2027' }, { startsOn: '2026-12-25', endsOn: '2027-08-31' }),
    ).toBe(false);
  });
});

it('puts a refusal of the year at its field', () => {
  const at = (status: number, code: string, fields = {}) =>
    yearProblem(problem(status, code, fields)).field;
  expect(at(409, 'membership_year_closed')).toBe('endsOn');
  expect(at(409, 'membership_year_has_payments')).toBe('startsOn');
  expect(at(409, 'membership_year_overlap')).toBe('startsOn');
  expect(at(400, 'membership_invalid', { field: 'feeKurus', reason: 'range' })).toBe('feeKurus');
  expect(yearProblem(problem(503, 'audit_unavailable')).message).toMatch(/değişiklik yapılmadı/);
  expect(yearProblem(new TypeError('x')).message).toBe('Yanıt gelmedi. Yeniden dene.');
});
