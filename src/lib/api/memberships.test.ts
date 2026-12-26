/** @jest-environment node */

import { membershipsApi } from '@/lib/api/memberships';

type Sent = { method: string; path: string; key: string | null; body?: unknown };

let sent: Sent[];
beforeEach(() => {
  sent = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({
      method: init?.method ?? 'GET',
      path: String(input).replace(/^\/api\/bff\/core/, ''),
      key: new Headers(init?.headers).get('Idempotency-Key'),
      ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}),
    });
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
});

describe('membershipsApi', () => {
  it('reads a year’s list with the search trimmed, and without an empty one', async () => {
    const page = { seasonId: 's 1', state: 'active', page: 2, size: 25 } as const;
    await membershipsApi.list({ ...page, q: ' ayşe & can ' });
    await membershipsApi.list({ ...page, q: ' ' });
    await membershipsApi.people('ayş');
    expect(sent.map((call) => call.path)).toEqual([
      '/v1/memberships?seasonId=s+1&state=active&page=2&size=25&q=ay%C5%9Fe+%26+can',
      '/v1/memberships?seasonId=s+1&state=active&page=2&size=25',
      '/v1/memberships/people?q=ay%C5%9F',
    ]);
  });

  it('records with the key it is given', async () => {
    const entry = { seasonId: 's1', userId: 'u1', method: 'cash' } as const;
    await membershipsApi.record(entry, 'k1');
    await membershipsApi.record(entry, 'k1');
    const once = { method: 'POST', path: '/v1/memberships', key: 'k1', body: entry };
    expect(sent).toEqual([once, once]);
  });

  it('writes a year on its season, and cancels a record without a body', async () => {
    const settings = { startsOn: '2026-10-01', endsOn: '2027-08-31', feeKurus: 2000 };
    await membershipsApi.setYear('s1', settings);
    await membershipsApi.cancel('m1');
    expect(sent).toEqual([
      { method: 'PUT', path: '/v1/seasons/s1/membership', key: null, body: settings },
      { method: 'POST', path: '/v1/memberships/m1/cancel', key: null },
    ]);
  });

  it('sends the mail of one record again', async () => {
    await membershipsApi.resendMail('m1');
    expect(sent).toEqual([{ method: 'POST', path: '/v1/memberships/m1/resend-mail', key: null }]);
  });

  it('sends the renewal mail with its key and the last sending seen, none for the first', async () => {
    await membershipsApi.renewal();
    await membershipsApi.sendRenewal('2026-09-03T09:00:00.123456+03:00', 'k1');
    await membershipsApi.sendRenewal(undefined, 'k2');
    const path = '/v1/memberships/renewal-mail';
    expect(sent).toEqual([
      { method: 'GET', path, key: null },
      { method: 'POST', path, key: 'k1', body: { lastSentAt: '2026-09-03T09:00:00.123456+03:00' } },
      { method: 'POST', path, key: 'k2', body: {} },
    ]);
  });
});
