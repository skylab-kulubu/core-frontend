import type { AwardCertificate, AwardCertificates } from '@/lib/api/competition-awards';
import type { Entrant, Result } from '@/lib/api/competitions';
import { awardFailures, issueLines, issuePlan, issueQuestion } from './competition-certificates';

const ENTRANTS = [
  {
    id: 'n1',
    displayName: 'Ada Lovelace',
    members: [{ ticketId: 't1', ticketType: 'REGISTERED', displayName: 'Ada Lovelace' }],
  },
] as Entrant[];
const result = (rank = 1, title = 'Birincilik') =>
  ({
    version: 2,
    rows: [
      {
        rank,
        entrantId: 'n1',
        displayName: 'Ada Lovelace',
        nameState: 'shown',
        awards: [{ id: 'a1', title }],
      },
    ],
  }) as Result;
const certificate = (values: Partial<AwardCertificate> = {}): AwardCertificate => ({
  serial: 'S1',
  ticketId: 't1',
  recipientName: 'Ada Lovelace',
  award: { awardId: 'a1', title: 'Birincilik', rank: 1 },
  status: 'valid',
  issuedAt: '2026-12-24T10:00:00Z',
  ...values,
});
const state = (values: Partial<AwardCertificates> = {}): AwardCertificates => ({
  latestVersion: 2,
  issuedVersion: 2,
  canIssue: true,
  mailOn: true,
  awards: [],
  batches: [],
  certificates: [certificate()],
  ...values,
});
const batch = (values = {}) => ({
  id: 'b1',
  awardId: 'a1',
  reason: 'award' as const,
  status: 'queued' as const,
  queuedCount: 1,
  failedCount: 0,
  createdAt: '2026-12-24T11:00:00Z',
  ...values,
});

describe('what asking would do', () => {
  it('leaves one that stands as the version has it', () => {
    const plan = issuePlan(state(), result(), ENTRANTS);
    expect(plan).toMatchObject({ certificates: 0, people: 0, revoked: 0 });
    expect(issueQuestion(plan, { mailOn: true, again: true })).toBe(
      'Eksik sertifika ya da gidemeyen posta görünmüyor. Adını değiştirmiş kişilerin sertifikası yenilenir.',
    );
  });

  it.each([
    ['place', result(2)],
    ['title', result(1, 'Büyük ödül')],
  ])('makes one of another %s anew', (_, version) => {
    expect(issuePlan(state(), version, ENTRANTS)).toMatchObject({ certificates: 1, people: 1 });
  });

  it('revokes one the version does not give', () => {
    const none = { ...result(), rows: [] };
    const plan = issuePlan(state(), none, ENTRANTS);
    expect(plan).toMatchObject({ certificates: 0, revoked: 1 });
    expect(issueQuestion(plan, { mailOn: true, again: false })).toBe(
      'Ödülü son sürümde olmayan 1 sertifika iptal edilir.',
    );
  });

  it('counts one being made once, but no reissue as a missing one', () => {
    const making = state({ certificates: [], batches: [batch()] });
    expect(issuePlan(making, result(), ENTRANTS)).toMatchObject({ certificates: 0, waiting: 1 });
    const reissued = state({ certificates: [], batches: [batch({ reason: 'reissue' })] });
    expect(issuePlan(reissued, result(), ENTRANTS)).toMatchObject({ certificates: 1, waiting: 0 });
  });

  it('counts the jobs of an earlier version anew', () => {
    const earlier = state({ issuedVersion: 1, certificates: [], batches: [batch()] });
    expect(issuePlan(earlier, result(), ENTRANTS)).toMatchObject({ certificates: 1, waiting: 0 });
  });
});

it('says every number of the answer that is not zero', () => {
  const zero = {
    queued: 0,
    pending: 0,
    unchanged: 0,
    revoked: 0,
    withoutRecipient: 0,
    revokedByHand: 0,
    mailsQueued: 0,
  };
  expect(issueLines(zero)).toEqual(['Verilecek sertifika yok.']);
  const all = Object.fromEntries(Object.keys(zero).map((key, at) => [key, at + 1]));
  const lines = issueLines(all as typeof zero);
  expect(lines.map((line) => parseInt(line, 10)).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
});

describe('a certificate that could not be made', () => {
  const failed = batch({
    failedCount: 1,
    jobs: [{ id: 'j1', ticketId: 't1', status: 'failed', attemptCount: 5 }],
  });

  it('is told until a later one is made', () => {
    expect(awardFailures([failed], [], ENTRANTS)).toEqual([
      expect.objectContaining({ name: 'Ada Lovelace', reason: 'Üretim sırasında hata oldu' }),
    ]);
    expect(awardFailures([failed], [certificate()], ENTRANTS)).toHaveLength(1);
    const later = certificate({ serial: 'S2', issuedAt: '2026-12-24T12:00:00Z' });
    expect(awardFailures([failed], [certificate(), later], ENTRANTS)).toEqual([]);
  });
});
