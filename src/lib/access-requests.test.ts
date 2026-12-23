import {
  decisionProblem,
  decisionQuestion,
  pendingRequestCount,
  requestTimeLeft,
  showsAccessRequests,
} from '@/lib/access-requests';
import type { AccessRequest } from '@/lib/api/access-requests';
import type { Capabilities } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import type { CapabilitiesState } from '@/lib/capabilities-context';

const ready = (data: Capabilities): CapabilitiesState => ({ status: 'ready', data });
const TEAM = { id: 'g1', path: '/UYELER/ARGE/WEBLAB', code: 'WEBLAB' };

const row = (name: string, ytuLinked = true): AccessRequest => ({
  id: name,
  groupId: 'g1',
  teamName: 'WEBLAB',
  requester: { name, email: 'a***@example.com', ytuLinked },
  createdAt: '2026-12-20T09:00:00Z',
  expiresAt: '2027-01-19T20:59:59Z',
  canDecide: true,
});

describe('showsAccessRequests', () => {
  it.each([
    ['off for everyone while core leaves the count out', { can: { 'group.read': true } }, false],
    ['on for a reader of Groups', { can: { 'group.read': true }, pendingAccessRequests: 0 }, true],
    ['on for a Leader', { managedTeams: [TEAM], pendingAccessRequests: 0 }, true],
    ['off for anyone else', { managedTeams: [], pendingAccessRequests: 0 }, false],
  ])('is %s', (_what, data, shown) => {
    expect(showsAccessRequests(ready(data))).toBe(shown);
  });

  it('stays off until core answers, and when it cannot be read', () => {
    expect(showsAccessRequests({ status: 'loading' })).toBe(false);
    expect(showsAccessRequests({ status: 'failed' })).toBe(false);
    expect(pendingRequestCount({ status: 'failed' })).toBeUndefined();
  });
});

describe('requestTimeLeft', () => {
  it('counts Istanbul days, the last one included', () => {
    const end = '2026-12-31T20:59:59Z';
    expect(requestTimeLeft(end, '2026-12-23')).toBe('8 gün kaldı');
    expect(requestTimeLeft(end, '2026-12-31')).toBe('Son gün');
    expect(requestTimeLeft(end, '2027-01-01')).toBe('Son gün');
  });
});

describe('decisionQuestion', () => {
  it('names the person and the Team, and says when the account is not verified', () => {
    expect(decisionQuestion([row('Ada K')], 'approve')).toEqual({
      title: 'Ada K WEBLAB ekibine eklensin mi?',
      description: 'Bu ona e-postayla bildirilir.',
    });
    expect(decisionQuestion([row('Ada K', false)], 'approve').description).toContain(
      'YTÜ ile doğrulanmamış',
    );
  });

  it('names the first three of many and counts the rest', () => {
    const rows = ['Ada', 'Bora', 'Cem', 'Defne', 'Ece'].map((name) => row(name, name !== 'Ece'));
    const approve = decisionQuestion(rows, 'approve');
    expect(approve.title).toBe('5 talep onaylansın mı?');
    expect(approve.description).toMatch(/^Ada, Bora, Cem ve 2 kişi daha\. 1 kişinin hesabı YTÜ/);
    expect(decisionQuestion(rows, 'deny').description).toContain('30 gün');
  });
});

describe('decisionProblem', () => {
  it.each([
    [403, 'access_request_own', 'Kendi talebine karar veremezsin.'],
    [409, 'access_request_closed', 'Bu talep sonuçlanmış.'],
    [410, 'access_request_void', 'Bu talep artık geçerli değil.'],
    [409, 'group_limit', 'Kişi çok sayıda grupta; bu ekleme yapılamaz.'],
    [503, 'access_request_unavailable', 'Talepler şu an okunamıyor. Biraz sonra tekrar dene.'],
  ])('words %i %s', (status, code, text) => {
    expect(decisionProblem(new ProblemError(status, 'x', { code }))).toBe(text);
  });
});
