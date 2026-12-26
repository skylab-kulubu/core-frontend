import { ProblemError } from '@/lib/api/core';
import type { RenewalMail } from '@/lib/api/memberships';
import {
  renewalClosed,
  renewalMail,
  renewalProblem,
  renewalQuestion,
  sentOn,
} from '@/lib/membership-renewal';
import { LAST_YEAR, renewalCounts, THIS_YEAR } from '@/test/club-memberships';

const problem = (status: number, code?: string, fields: Record<string, unknown> = {}) =>
  new ProblemError(status, 'x', { code, fields });

const mail = (over: Partial<RenewalMail> = {}): RenewalMail => ({
  year: THIS_YEAR,
  previousYear: LAST_YEAR,
  ...renewalCounts(),
  ...over,
});
const nobody = (skipped: Partial<RenewalMail['skipped']>) =>
  renewalQuestion(
    mail({
      recipients: 0,
      withoutAccount: 0,
      skipped: { renewed: 0, optedOut: 0, waiting: 0, unreachable: 0, ...skipped },
    }),
  );

describe('renewalQuestion', () => {
  it('names the reason nobody is left', () => {
    expect(nobody({}).description).toBe('2025–2026 yılının üyesi yok.');
    expect(nobody({ renewed: 9 }).description).toBe('2025–2026 yılının bütün üyeleri yeniledi.');
    expect(nobody({ renewed: 9, waiting: 2 }).description).toBe(
      'Son gönderimin postaları hâlâ sırada.',
    );
    expect(nobody({ renewed: 9, optedOut: 2 }).description).toBe(
      '2025–2026 yılı üyelerinden posta gidebilecek kimse kalmadı.',
    );
    expect(nobody({}).blocked).toBe(true);
    expect(renewalQuestion(mail()).blocked).toBe(false);
  });
});

it('takes the day of a sending in Turkey', () => {
  expect(sentOn('2026-09-02T22:30:00Z')).toBe('3 Eylül 2026');
});

it('writes no way to pay when the year has none', () => {
  expect(renewalMail(mail()).payment).toBeUndefined();
  expect(renewalMail(mail({ year: { ...THIS_YEAR, paymentNote: 'Elden' } })).payment).toBe('Elden');
});

it('knows when core has nothing to send, from when it could not say', () => {
  for (const error of [
    problem(404),
    problem(403),
    problem(422, 'membership_renewal_no_year'),
    problem(422, 'membership_renewal_no_previous_year'),
  ]) {
    expect(renewalClosed(error)).toBe(true);
  }
  for (const error of [
    problem(503, 'membership_unavailable'),
    problem(500),
    problem(422, 'membership_renewal_no_recipients'),
    new TypeError('Failed to fetch'),
  ]) {
    expect(renewalClosed(error)).toBe(false);
  }
});

describe('renewalProblem', () => {
  it('leaves open whether it was sent only when nobody knows', () => {
    for (const error of [
      new TypeError('x'),
      problem(408),
      problem(500),
      problem(502),
      problem(504),
    ]) {
      expect(renewalProblem(error)).toMatch(/gönderilmiş olabilir/);
    }
    expect(renewalProblem(problem(503, 'audit_unavailable'))).toBe(
      'Şu an gönderilemedi. Yeniden dene.',
    );
    expect(renewalProblem(problem(403))).toBe('Buna yetkin yok.');
    expect(renewalProblem(problem(404))).toBe('Yenileme postası kapalı.');
  });
});
