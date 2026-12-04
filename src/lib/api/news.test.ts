/** @jest-environment node */

import { newsApi } from '@/lib/api/news';

type Sent = { method: string; url: string; headers: Headers; body: string };

function answering(body: unknown, sent: Sent[]) {
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/auth/token')) {
      return new Response(JSON.stringify({ token: 'panel-jwt' }), { status: 200 });
    }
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
});
