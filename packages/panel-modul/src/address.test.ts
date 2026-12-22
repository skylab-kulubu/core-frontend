import { addressUnder, pathInside, PanelModuleAddressError } from './address.ts';

const under = (to: string) => addressUnder('/notify', to, true);

describe('addressUnder', () => {
  it.each([
    ['/', '/notify'],
    ['/?tab=opens', '/notify?tab=opens'],
    ['/sends', '/notify/sends'],
    ['/sends/', '/notify/sends/'],
    ['/sends/42?status=failed&page=2#people', '/notify/sends/42?status=failed&page=2#people'],
    [`/people/${encodeURIComponent('ş@x.com')}`, '/notify/people/%C5%9F%40x.com'],
    ['/lists/a..b', '/notify/lists/a..b'],
    // Text about an address is only text in the query
    ['/sends?q=//evil.example/../x', '/notify/sends?q=//evil.example/../x'],
    ['/sends?back=javascript:alert(1)', '/notify/sends?back=javascript:alert(1)'],
  ])('puts %s in the module', (to, expected) => {
    expect(under(to)).toBe(expected);
  });

  it.each([
    ['another host', '//evil.example/x'],
    ['another host behind three slashes', '///evil.example'],
    ['another host behind a backslash', '/\\evil.example'],
    ['another host behind backslashes', '\\\\evil.example'],
    ['another host behind a tab the browser drops', '/\t/evil.example'],
    ['another host behind a newline the browser drops', '/\n/evil.example'],
    ['a whole address', 'https://evil.example/x'],
    ['a script', 'javascript:alert(1)'],
    ['a script in other letters', 'JaVaScRiPt:alert(1)'],
    ['a script after a space', ' javascript:alert(1)'],
    ['data', 'data:text/html,x'],
    ['a parent', '/..'],
    ['a parent of the module', '/../users'],
    ['a parent further on', '/sends/../../users'],
    ['a parent at the end', '/sends/..'],
    ['an encoded parent', '/%2e%2e/users'],
    ['a half-encoded parent', '/.%2E/users'],
    ['a dot segment', '/./sends'],
    ['an encoded slash', '/sends%2f..%2fusers'],
    ['an encoded slash in capitals', '/%2Fevil.example'],
    ['an encoded backslash', '/%5cevil.example'],
    ['an encoded NUL', '/sends%00'],
    ['an empty segment', '/sends//42'],
    ['broken encoding', '/sends/%zz'],
    ['encoding that is no text', '/sends/%ff'],
    ['no leading slash', 'sends'],
    ['a query alone', '?tab=opens'],
    ['nothing', ''],
    ['a space', '/sends/a b'],
  ])('refuses %s', (_, to) => {
    expect(() => under(to)).toThrow(PanelModuleAddressError);
  });

  it('refuses what is not text', () => {
    expect(() => under(undefined as unknown as string)).toThrow(PanelModuleAddressError);
    expect(() => under({ toString: () => '/x' } as unknown as string)).toThrow(
      PanelModuleAddressError,
    );
  });

  it('keeps an encoded percent sign encoded', () => {
    expect(under('/sends/%252e%252e')).toBe('/notify/sends/%252e%252e');
  });
});

describe('pathInside', () => {
  it.each([
    ['/notify', '/'],
    ['/notify/', '/'],
    ['/notify/sends/42', '/sends/42'],
    ['/notifyx', null],
    ['/users', null],
    ['/notify//evil.example', null],
    ['/notify/a%2Fb', null],
  ])('reads %s', (pathname, expected) => {
    expect(pathInside('/notify', pathname)).toBe(expected);
  });
});
