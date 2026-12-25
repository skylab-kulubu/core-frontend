/** @jest-environment node */

import { newsApi } from '@/lib/api/news';

type Sent = { method: string; url: string; headers: Headers; body: string };

function answering(body: unknown, sent: Sent[]) {
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    // The page calls core through the panel's server (/api/bff/core, ADR-0058): kept as core's path
    const url = String(input).replace(/^\/api\/bff\/core\//, 'https://core.test/');
    sent.push({
      method: init?.method ?? 'GET',
      url,
      headers: new Headers(init?.headers),
      body: String(init?.body ?? ''),
    });
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
}

describe('newsApi', () => {
  const view = { id: 'n1', revision: 5 };

  it('asks who an e-mail reaches and sends the decisions about it', async () => {
    const sent: Sent[] = [];
    answering(view, sent);
    await newsApi.emailCount('n1', 'pending');
    await newsApi.emailCount('n1', 'latest', { all: true });
    await newsApi.emailCount('n1', 'latest', { teamIds: ['a', 'b'] });
    await newsApi.emailCount('n1', 'latest', { yearMembers: true, seasonId: 's1' });
    await newsApi.emailTest('n1', 'pending');
    await newsApi.forward('n1', 'v1', undefined, { teamIds: ['a'] });
    await newsApi.forward('n1', 'v1');
    await newsApi.approve('n1', { versionId: 'v1', email: { approved: false } });
    expect(sent.map((s) => `${s.method} ${s.url.replace('https://core.test', '')}`)).toEqual([
      'GET /v1/news/n1/email/count?version=pending',
      'GET /v1/news/n1/email/count?version=latest&all=true',
      'GET /v1/news/n1/email/count?version=latest&teams=a,b',
      'GET /v1/news/n1/email/count?version=latest&yearMembers=true&seasonId=s1',
      'POST /v1/news/n1/email/test?version=pending',
      'POST /v1/news/n1/review/forward',
      'POST /v1/news/n1/review/forward',
      'POST /v1/news/n1/approve',
    ]);
    expect(sent.slice(5).map((s) => JSON.parse(s.body))).toEqual([
      { versionId: 'v1', email: { audience: { teamIds: ['a'] } } },
      { versionId: 'v1' },
      { versionId: 'v1', email: { approved: false } },
    ]);
  });

  it('answers for a Team’s site, reads it and pins on it', async () => {
    const sent: Sent[] = [];
    answering({ items: [] }, sent);
    await newsApi.siteRequests();
    await newsApi.siteRequestPreview('n1', 'artlab');
    await newsApi.acceptForSite('n1', 'artlab', 'v1');
    await newsApi.declineForSite('n1', 'artlab', 'v1', 'Konu dışı');
    await newsApi.siteNews('artlab');
    await newsApi.siteNews('artlab', 'a+b');
    await newsApi.removeFromSite('n1', 'artlab');
    await newsApi.removeFromSite('n1', 'artlab', 'Eskidi');
    await newsApi.pinOnSite('n1', 'artlab', '2026-12-30T09:00:00.000Z');
    await newsApi.unpinOnSite('n1', 'artlab');
    expect(sent.map((s) => `${s.method} ${s.url.replace('https://core.test', '')}`)).toEqual([
      'GET /v1/news/surface-requests',
      'GET /v1/news/n1/surface-requests/artlab/preview',
      'POST /v1/news/n1/surface-requests/artlab/accept',
      'POST /v1/news/n1/surface-requests/artlab/decline',
      'GET /v1/news/sites/artlab?limit=100',
      'GET /v1/news/sites/artlab?limit=100&cursor=a%2Bb',
      'POST /v1/news/n1/surfaces/artlab/remove',
      'POST /v1/news/n1/surfaces/artlab/remove',
      'PUT /v1/news/n1/surfaces/artlab/pin',
      'DELETE /v1/news/n1/surfaces/artlab/pin',
    ]);
    expect(sent.map((s) => s.body)).toEqual([
      '',
      '',
      '{"versionId":"v1"}',
      '{"versionId":"v1","note":"Konu dışı"}',
      '',
      '',
      '{}',
      '{"note":"Eskidi"}',
      '{"until":"2026-12-30T09:00:00.000Z"}',
      '',
    ]);
  });

  it('names the revision it read as core’s strong entity tag', async () => {
    const sent: Sent[] = [];
    answering(view, sent);
    await newsApi.patchDraft('n1', 4, { title: 'Yeni', eventId: null });
    await newsApi.submit('n1', 5);
    await newsApi.trash('n1', 6);
    expect(sent.map((s) => [s.method, new URL(s.url).pathname, s.headers.get('If-Match')])).toEqual(
      [
        ['PATCH', '/v1/news/n1/draft', '"4"'],
        ['POST', '/v1/news/n1/submit', '"5"'],
        ['POST', '/v1/news/n1/trash', '"6"'],
      ],
    );
    // A merge patch: null clears; JSON, as core takes it
    expect(JSON.parse(sent[0].body)).toEqual({ title: 'Yeni', eventId: null });
    expect(sent[0].headers.get('Content-Type')).toBe('application/json');
  });

  it('decides a version by its id, with YK’s terms', async () => {
    const sent: Sent[] = [];
    answering(view, sent);
    await newsApi.approve('n1', { versionId: 'v2', surfaces: ['ana-site'], featuredUntil: null });
    await newsApi.return('n1', 'v2', 'Görseli değiştir');
    expect(sent.map((s) => new URL(s.url).pathname)).toEqual([
      '/v1/news/n1/approve',
      '/v1/news/n1/return',
    ]);
    expect(JSON.parse(sent[0].body)).toEqual({
      versionId: 'v2',
      surfaces: ['ana-site'],
      featuredUntil: null,
    });
    expect(sent[0].headers.get('If-Match')).toBeNull();
    expect(JSON.parse(sent[1].body)).toEqual({ versionId: 'v2', note: 'Görseli değiştir' });
  });

  it('lists a kind in a view, page by page', async () => {
    const sent: Sent[] = [];
    answering({ items: [], nextCursor: null }, sent);
    await newsApi.list({ view: 'team', kind: 'duyuru', limit: 100, cursor: 'c2' });
    expect(new URL(sent[0].url).search).toBe('?view=team&kind=duyuru&limit=100&cursor=c2');
  });

  it('reaches the history, the narrowing, the archive and the consistency check at core’s routes', async () => {
    const sent: Sent[] = [];
    answering(view, sent);
    await newsApi.restoreVersion('n1', 2, 7);
    await newsApi.restrict('n1', { surfaces: ['ana-site'], note: 'yanlış' });
    await newsApi.archive('n1');
    await newsApi.unarchive('n1', 'geri');
    await newsApi.versions('n1');
    await newsApi.diff('n1', 1, 2);
    await newsApi.events('n1');
    await newsApi.consistencyReport();
    await newsApi.runConsistencyCheck(true);
    expect(
      sent.map((s) => [
        s.method,
        new URL(s.url).pathname + new URL(s.url).search,
        s.headers.get('If-Match'),
      ]),
    ).toEqual([
      ['POST', '/v1/news/n1/versions/2/restore', '"7"'],
      ['POST', '/v1/news/n1/restrict', null],
      ['POST', '/v1/news/n1/archive', null],
      ['POST', '/v1/news/n1/unarchive', null],
      ['GET', '/v1/news/n1/versions', null],
      ['GET', '/v1/news/n1/diff?from=1&to=2', null],
      ['GET', '/v1/news/n1/events', null],
      ['GET', '/v1/news/consistency-check', null],
      ['POST', '/v1/news/consistency-check', null],
    ]);
    expect(JSON.parse(sent[1].body)).toEqual({ surfaces: ['ana-site'], note: 'yanlış' });
    expect(JSON.parse(sent[2].body)).toEqual({});
    expect(JSON.parse(sent[3].body)).toEqual({ note: 'geri' });
    expect(JSON.parse(sent[8].body)).toEqual({ reapply: true });
  });
});
