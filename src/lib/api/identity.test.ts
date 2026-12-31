/** @jest-environment node */

import { coreCallUrl } from '@/test/core-call';
import { identityApi } from '@/lib/api/identity';

describe('identity member add calls', () => {
  const realFetch = global.fetch;
  afterAll(() => {
    global.fetch = realFetch;
  });

  function record() {
    const calls: { method: string; path: string; body?: unknown }[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        method: init?.method ?? 'GET',
        path: coreCallUrl(input).pathname,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (init?.method === 'POST') return new Response(null, { status: 204 });
      return Response.json({ privileged: true, ytuLinked: false, warnings: ['not_ytu_verified'] });
    }) as typeof fetch;
    return calls;
  }

  it('asks core what adding the person would warn of', async () => {
    const calls = record();
    await expect(identityApi.memberCheck('g1', 'u-ada')).resolves.toEqual({
      privileged: true,
      ytuLinked: false,
      warnings: ['not_ytu_verified'],
    });
    expect(calls).toEqual([{ method: 'GET', path: '/v1/groups/g1/member-check/u-ada' }]);
  });

  it('searches the Group’s member candidates with the trimmed query', async () => {
    const calls: string[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = coreCallUrl(input);
      calls.push(`${url.pathname}${url.search}`);
      return Response.json([]);
    }) as typeof fetch;
    await expect(identityApi.memberCandidates('g 1', ' ada@x.test ')).resolves.toEqual([]);
    expect(calls).toEqual(['/v1/groups/g%201/member-candidates?q=ada%40x.test']);
  });

  it('sends unverifiedAck only when the warning was confirmed', async () => {
    const calls = record();
    await identityApi.addMember('g1', 'u-ada');
    await identityApi.addMember('g1', 'u-ada', { unverifiedAck: true });
    expect(calls.map((call) => call.body)).toEqual([
      { userId: 'u-ada' },
      { userId: 'u-ada', unverifiedAck: true },
    ]);
  });
});

describe('identity Team structure calls (ekip yetki devri 11)', () => {
  const realFetch = global.fetch;
  afterAll(() => {
    global.fetch = realFetch;
  });

  it('sends each Sub-team and Leader write to core’s route', async () => {
    const calls: { method: string; path: string; body?: unknown }[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = coreCallUrl(input);
      calls.push({
        method: init?.method ?? 'GET',
        path: `${url.pathname}${url.search}`,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return Response.json({});
    }) as typeof fetch;
    await identityApi.createSubTeam('g1', { code: 'FE', displayNameTr: 'Ön yüz' });
    await identityApi.changeTeamCode('g2', 'UI');
    await identityApi.teamLeaders('g2');
    await identityApi.addTeamLeader('g2', 'u-ada', 'KOORDINATORLER');
    await identityApi.removeTeamLeader('g2', 'u-ada');
    await identityApi.movePreview('g2', 'g 3');
    await identityApi.moveTeam('g2', 'g3');
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/v1/groups/g1/children',
        body: { code: 'FE', displayNameTr: 'Ön yüz' },
      },
      { method: 'PUT', path: '/v1/groups/g2/code', body: { code: 'UI' } },
      { method: 'GET', path: '/v1/groups/g2/leaders' },
      {
        method: 'POST',
        path: '/v1/groups/g2/leaders',
        body: { userId: 'u-ada', kind: 'KOORDINATORLER' },
      },
      { method: 'DELETE', path: '/v1/groups/g2/leaders/u-ada' },
      { method: 'GET', path: '/v1/groups/g2/move-preview?parentId=g%203' },
      { method: 'POST', path: '/v1/groups/g2/move', body: { parentId: 'g3' } },
    ]);
  });
});

describe('identity Team profile calls', () => {
  const realFetch = global.fetch;
  afterAll(() => {
    global.fetch = realFetch;
  });

  it('sends only the fields given, null to empty one', async () => {
    const fetchMock = jest.fn(async () => Response.json({}));
    global.fetch = fetchMock as unknown as typeof fetch;
    await identityApi.setTeamProfile('g 1', { displayNameTr: 'Web', logoMediaId: null });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [RequestInfo, RequestInit];
    expect(coreCallUrl(url).pathname).toBe('/v1/groups/g%201/profile');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(String(init.body))).toEqual({ displayNameTr: 'Web', logoMediaId: null });
  });

  it.each([
    [405, true],
    [404, false],
    [403, false],
    [503, false],
  ])('reads a %s on the route as there: %s', async (status, there) => {
    global.fetch = jest.fn(async () =>
      Response.json({ title: 'x', status }, { status }),
    ) as unknown as typeof fetch;
    await expect(identityApi.hasTeamProfile('g1')).resolves.toBe(there);
  });
});

describe('searchPeople', () => {
  const realFetch = global.fetch;
  afterAll(() => {
    global.fetch = realFetch;
  });

  const person = (firstName: string, lastName: string) => ({
    id: `${firstName}-${lastName}`,
    email: `${firstName}@example.com`,
    firstName,
    lastName,
  });
  const names = (people: { firstName: string }[]) => people.map((one) => one.firstName);
  const answer = (directory: { items: unknown[]; total: number }, all: unknown[] = []) => {
    const asked: string[] = [];
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = coreCallUrl(input);
      asked.push(url.pathname + url.search);
      const body =
        url.pathname === '/v1/users/directory' ? { page: 1, size: 100, ...directory } : all;
      return Response.json(body);
    }) as typeof fetch;
    return asked;
  };

  it('answers from the directory, by name, when it has everyone', async () => {
    const asked = answer({ items: [person('Çağrı', 'Can'), person('Ayşe', 'Can')], total: 2 });
    expect(names(await identityApi.searchPeople(' can '))).toEqual(['Ayşe', 'Çağrı']);
    expect(asked).toEqual(['/v1/users/directory?page=1&size=100&q=can']);
  });

  it('asks the full search when the directory finds nobody: core may have no row yet', async () => {
    const asked = answer({ items: [], total: 0 }, [person('Yeni', 'Üye')]);
    expect(names(await identityApi.searchPeople('yeni'))).toEqual(['Yeni']);
    expect(asked).toEqual(['/v1/users/directory?page=1&size=100&q=yeni', '/v1/users?q=yeni']);
  });

  it('asks the full search when a page does not hold everyone', async () => {
    answer({ items: [person('Ali', 'Can')], total: 2 }, [
      person('Ali', 'Can'),
      person('Veli', 'Can'),
    ]);
    expect(names(await identityApi.searchPeople('can'))).toEqual(['Ali', 'Veli']);
  });

  it('is content with the first few when only they are shown', async () => {
    const asked = answer({ items: [person('Ali', 'Can')], total: 40 });
    expect(names(await identityApi.searchPeople('can', 7))).toEqual(['Ali']);
    expect(asked).toEqual(['/v1/users/directory?page=1&size=7&q=can']);
  });
});
