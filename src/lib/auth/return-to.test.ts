import { loginFromHere, safeReturnTo, withReturnTo } from '@/lib/auth/return-to';

const PANEL = 'https://admin.yildizskylab.com';
const EVENT = '/events/0b5c8a51-6f0e-4c1a-9d8e-1f2a3b4c5d01';

describe('safeReturnTo', () => {
  it.each([
    '/dashboard',
    `${EVENT}/door`,
    '/my-teams/requests',
    '/news/queue',
    '/forms/a.b_c~d/edit',
    '/events/',
    '/events?view=calendar&status=draft&page=3&size=50',
    '/club?season=s-1&compare=a-1%2C%2Cb-2',
    '/events?ownerTeam=YAPAY+ZEK%C3%82',
    '/my-work/check-in?code=482913',
    `${EVENT}/door?session=5d1c9e0a-2b7f-4e55-8a3c-9f0e1d2c3b4a`,
    `${EVENT}/door?session=`,
    `${EVENT}/participants?gorunum=girdi&kayit=t-1`,
    `${EVENT}/competition?yarisma=c-1&asama=s-2`,
    '/memberships?yil=2026',
    '/series?ekip=WEBLAB',
    '/notify/mail-tasks/create?draft=d-1',
    '/notify/mail-tasks/create?from_send=s-1',
    '/notify/mail-tasks/create?from_approval=a-1',
    '/notify/mail-tasks?kind=bulk%2Csingle&mine=1',
    '/apidocs',
    '/login-history',
  ])('keeps the page %s', (address) => {
    expect(safeReturnTo(address)).toBe(address);
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an empty value', ''],
    ['the front door, which has its own redirect', '/'],
    ['a path without its slash', 'events'],
    ['another site', 'https://evil.example/events'],
    ['another site over a scheme without slashes', 'https:evil.example'],
    ['a script', 'javascript:alert(1)'],
    ['a script behind a slash', '/javascript:alert(1)'],
    ['data', 'data:text/html,x'],
    ['two slashes', '//evil.example'],
    ['three slashes', '///evil.example'],
    ['two slashes inside', '/events//evil.example'],
    ['a backslash after the slash', '/\\evil.example'],
    ['two backslashes', '\\\\evil.example'],
    ['a backslash inside', '/events\\..\\api'],
    ['an encoded slash', '/%2Fevil.example'],
    ['an encoded slash, lower case', '/%2f%2fevil.example'],
    ['an encoded backslash', '/%5Cevil.example'],
    ['a slash encoded twice', '/%252Fevil.example'],
    ['an encoded newline', '/events%0d%0aLocation:%20https://evil.example'],
    ['an encoded letter of the API', '/%61pi/auth/logout'],
    ['a broken encoding', '/events/%'],
    ['a newline', '/events\nx'],
    ['a carriage return', '/events\r\nLocation: https://evil.example'],
    ['a tab between the slashes, which browsers drop', '/\t/evil.example'],
    ['a newline between the slashes', '/\n/evil.example'],
    ['a newline at the end', '/events\n'],
    ['a newline in the query', '/events?view=a\nb'],
    ['a leading space', ' /events'],
    ['a leading tab', '\t//evil.example'],
    ['a null character', '/events\u0000'],
    ['a letter outside ASCII', '/etkinliği'],
    ['a full-width slash', '/\uff0fevil.example'],
    ['a user name before a host', '/@evil.example'],
    ['an e-mail in the path', '/users/ayse@example.test'],
    ['a host after credentials', 'https://admin.yildizskylab.com@evil.example/'],
    ['a dot segment', '/./events'],
    ['a dot segment up to the API', '/events/../api/auth/logout'],
    ['a dot segment at the end', '/events/..'],
    ['an API route', '/api/bff/core/v1/users'],
    ['the sign-in route', '/api/auth/login'],
    ['the sign-in route with a way back of its own', '/api/auth/login?returnTo=/events'],
    ['the callback', '/api/auth/callback?code=c&state=s'],
    ['the sign-out', '/api/auth/logout'],
    ['the API in capitals', '/API/auth/logout'],
    ['the API itself', '/api'],
    ['the login page', '/login'],
    ['the login page with a state', '/login?logout=1'],
    ['a page under the login', '/login/x'],
    ["the dev server's proxy", '/sandbox-api/v1/events'],
    ["Next's own files", '/_next/data/x.json'],
    ['a too long path', `/${'a'.repeat(1024)}`],
    ['a too long query', `/events?view=${'a'.repeat(1024)}`],
  ])('refuses %s', (_name, address) => {
    expect(safeReturnTo(address)).toBeNull();
  });

  it.each([
    ['a search, which may be a person', '/users?q=Ay%C5%9Fe&view=all', '/users?view=all'],
    ['an e-mail under a kept name', '/users?panel=ayse%40example.test', '/users'],
    ['a code that is not six digits', '/my-work/check-in?code=ABC123', '/my-work/check-in'],
    ['a longer number under code', '/my-work/check-in?code=4829134', '/my-work/check-in'],
    ['a code given twice', '/my-work/check-in?code=482913&code=111111', '/my-work/check-in'],
    [
      "Forms' address and title",
      '/events/e-1?formUrl=https%3A%2F%2Fevil.example&formSlot=apply&title=Ay&fromForm=f',
      '/events/e-1',
    ],
    [
      'tokens',
      '/events?access_token=a&id_token=b&state=c&session_state=d&page=2',
      '/events?page=2',
    ],
    ['a way back of its own', '/events?returnTo=https://evil.example', '/events'],
    ['an address under a kept name', '/events?view=https://evil.example', '/events'],
    ['an encoded newline under a kept name', '/events?view=a%0d%0ab', '/events'],
    ['a value given twice', '/events?view=a&view=b&page=2', '/events?page=2'],
    ['a value too long for an id', `/events?panel=${'a'.repeat(129)}`, '/events'],
    ['the address of a page part', '/events?page=2#access_token=x', '/events?page=2'],
    ['a page part before a question mark', '/events#a?page=2', '/events'],
    ["Next's own parameter", '/events?_rsc=abc&view=week', '/events?view=week'],
  ])('drops %s from the query and keeps the page', (_name, address, kept) => {
    expect(safeReturnTo(address)).toBe(kept);
  });

  it('gives an address that stays on the panel and passes again unchanged', () => {
    for (const address of [
      `${EVENT}?bolum=ekip&x=//evil.example`,
      '/club?compare=,,a',
      '/events/',
    ]) {
      const safe = safeReturnTo(address)!;
      expect(new URL(safe, PANEL).origin).toBe(PANEL);
      expect(safeReturnTo(safe)).toBe(safe);
    }
  });
});

describe('withReturnTo', () => {
  it('carries a safe address, encoded, beside what the path already has', () => {
    expect(withReturnTo('/login', '/events?view=week&page=2')).toBe(
      '/login?returnTo=%2Fevents%3Fview%3Dweek%26page%3D2',
    );
    expect(withReturnTo('/login?error=no_code', '/events')).toBe(
      '/login?error=no_code&returnTo=%2Fevents',
    );
  });

  it('leaves the path as it is for any other address', () => {
    expect(withReturnTo('/login', '//evil.example')).toBe('/login');
    expect(withReturnTo('/login', null)).toBe('/login');
  });
});

describe('loginFromHere', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('comes back to the page on screen, without its search', () => {
    window.history.replaceState(null, '', `${EVENT}/participants?gorunum=girdi&q=ay%C5%9Fe#liste`);
    expect(loginFromHere()).toBe(
      `/login?returnTo=${encodeURIComponent(`${EVENT}/participants?gorunum=girdi`)}`,
    );
  });
});
