/** @jest-environment node */

import { safePath, upstreamFor } from '@/lib/bff/upstreams';

const CORE = 'https://api.yildizskylab.com';

describe('upstreamFor: core', () => {
  it('passes a core path and its query on unchanged', () => {
    expect(upstreamFor('GET', '/api/bff/core/v1/events', '?status=draft&q=a%20b', CORE)).toEqual({
      api: 'core',
      url: 'https://api.yildizskylab.com/v1/events?status=draft&q=a%20b',
    });
    expect(upstreamFor('PATCH', '/api/bff/core/v1/news/n1/draft', '', CORE)).toEqual({
      api: 'core',
      url: 'https://api.yildizskylab.com/v1/news/n1/draft',
    });
  });

  it('keeps an id the page encoded as it was encoded', () => {
    const answer = upstreamFor(
      'GET',
      '/api/bff/core/v1/urls/availability',
      '?alias=a%20b%26c',
      CORE,
    );
    expect(answer).toEqual({
      api: 'core',
      url: 'https://api.yildizskylab.com/v1/urls/availability?alias=a%20b%26c',
    });
    expect(upstreamFor('GET', '/api/bff/core/v1/teams/%C3%A7ay/members', '', CORE)).toEqual({
      api: 'core',
      url: 'https://api.yildizskylab.com/v1/teams/%C3%A7ay/members',
    });
  });

  it('builds on a base with a path of its own (local development through /sandbox-api)', () => {
    expect(
      upstreamFor('GET', '/api/bff/core/v1/events', '', 'http://localhost:3000/sandbox-api'),
    ).toEqual({ api: 'core', url: 'http://localhost:3000/sandbox-api/v1/events' });
  });

  it.each(['/api/bff/core/v2/events', '/api/bff/core/health', '/api/bff/core/api/forms/f1/meta'])(
    'refuses %s: only /v1/ is core’s API',
    (path) => {
      expect(upstreamFor('GET', path, '', CORE)).toEqual({ refused: 404 });
    },
  );

  it.each([
    '/api/bff/core/v1/metrics',
    '/api/bff/core/v1/metrics/',
    '/api/bff/core/v1/metrics/x',
    '/api/bff/core/v1/METRICS',
    '/api/bff/core/v1/Metrics',
    '/api/bff/core/v1/%6detrics',
    '/api/bff/core/v1/%6Detrics',
    '/api/bff/core/v1/metrics;x',
  ])('refuses %s: internal only, however it is spelled', (path) => {
    expect(upstreamFor('GET', path, '', CORE)).toEqual({ refused: 404 });
  });

  it.each(['OPTIONS', 'TRACE', 'CONNECT', 'PROPFIND'])('refuses the method %s', (method) => {
    expect(upstreamFor(method, '/api/bff/core/v1/events', '', CORE)).toEqual({
      refused: 405,
      allow: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    });
  });

  it.each(['/api/bff/cms/api/news', '/api/bff/keycloak/x', '/api/bff', '/api/bffcore/v1/x'])(
    'refuses %s: no such API',
    (path) => {
      expect(upstreamFor('GET', path, '', CORE)).toEqual({ refused: 404 });
    },
  );
});

describe('upstreamFor: forms', () => {
  it.each([
    ['GET', '/api/forms/3f2a-11/meta', '/api/forms/3f2a-11/meta'],
    ['GET', '/api/admin/forms/3f2a-11', '/api/admin/forms/3f2a-11'],
    ['PUT', '/api/admin/forms/3f2a-11', '/api/admin/forms/3f2a-11'],
    ['GET', '/api/admin/forms/3f2a-11/metrics', '/api/admin/forms/3f2a-11/metrics'],
  ])('passes %s %s on', (method, path, upstreamPath) => {
    expect(upstreamFor(method, `/api/bff/forms${path}`, '', CORE)).toEqual({
      api: 'forms',
      url: `${CORE}${upstreamPath}`,
    });
  });

  it('sends the list on with the trailing slash Forms has always been called with', () => {
    expect(upstreamFor('GET', '/api/bff/forms/api/admin/forms', '?Page=1&Search=x', CORE)).toEqual({
      api: 'forms',
      url: `${CORE}/api/admin/forms/?Page=1&Search=x`,
    });
  });

  it.each([
    ['DELETE', '/api/admin/forms/f1', ['GET', 'HEAD', 'PUT']],
    ['POST', '/api/admin/forms', ['GET', 'HEAD']],
    ['PUT', '/api/forms/f1/meta', ['GET', 'HEAD']],
    ['POST', '/api/admin/forms/f1/metrics', ['GET', 'HEAD']],
  ])('refuses %s %s: the panel never sends it', (method, path, allow) => {
    expect(upstreamFor(method, `/api/bff/forms${path}`, '', CORE)).toEqual({ refused: 405, allow });
  });

  it.each([
    '/api/admin/forms/f1/responses',
    '/api/admin/forms/f1/collaborators',
    '/api/admin/users',
    '/api/forms/f1/responses',
    '/v1/events',
  ])('refuses %s: not a shape the panel calls', (path) => {
    expect(upstreamFor('GET', `/api/bff/forms${path}`, '', CORE)).toEqual({ refused: 404 });
  });
});

describe('safePath', () => {
  it.each(['/v1/events', '/v1/events/e1/', '/v1/urls/a%20b', "/v1/x/a!$&'()*+,;=:@~"])(
    'accepts %s',
    (path) => {
      expect(safePath(path)).toBe(true);
    },
  );

  it.each([
    ['a dot segment', '/v1/events/../metrics'],
    ['a single dot segment', '/v1/./events'],
    ['an encoded slash', '/v1/events/a%2F..%2Fmetrics'],
    ['an encoded slash, lower case', '/v1/events/a%2f'],
    ['an encoded backslash', '/v1/events/a%5C'],
    ['an encoded dot', '/v1/events/%2E%2E'],
    ['an encoded NUL', '/v1/events/a%00'],
    ['a backslash', '/v1/events\\..\\metrics'],
    ['an empty segment', '/v1//events'],
    ['broken percent-encoding', '/v1/events/%zz'],
    ['a lone percent sign', '/v1/events/100%'],
    ['invalid UTF-8', '/v1/events/%C3'],
    ['a space', '/v1/events/a b'],
    ['a question mark', '/v1/events?x'],
    ['no leading slash', 'v1/events'],
  ])('refuses %s', (_, path) => {
    expect(safePath(path)).toBe(false);
  });

  it('makes upstreamFor answer 400 for such a path', () => {
    expect(upstreamFor('GET', '/api/bff/core/v1/events/a%2F..%2Fmetrics', '', CORE)).toEqual({
      refused: 400,
    });
  });
});
