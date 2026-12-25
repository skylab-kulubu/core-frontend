import { ProblemError } from '@/lib/api/core';
import { lira, membershipProblem, recordLeftOpen, yearName } from '@/lib/club-membership';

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
