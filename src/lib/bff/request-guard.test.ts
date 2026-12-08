/** @jest-environment node */

import { csrfRefusal } from '@/lib/bff/request-guard';

const PANEL = 'https://admin.yildizskylab.com';

function request(method: string, headers: Record<string, string>) {
  return { method, headers: new Headers(headers) };
}

/** What the panel's own pages send: Chromium, Firefox and Safari all add Sec-Fetch-Site. */
const OWN_PAGE = { 'Sec-Fetch-Site': 'same-origin', 'X-Admin-Request': '1', Origin: PANEL };

describe('csrfRefusal', () => {
  it.each(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'])(
    'lets the panel’s own %s through',
    (method) => {
      expect(csrfRefusal(request(method, OWN_PAGE), PANEL)).toBeNull();
    },
  );

  it('lets a read through without Origin (browsers leave it off a same-origin GET)', () => {
    expect(
      csrfRefusal(
        request('GET', { 'Sec-Fetch-Site': 'same-origin', 'X-Admin-Request': '1' }),
        PANEL,
      ),
    ).toBeNull();
  });

  it('lets a call through from a browser without Fetch Metadata when the other checks hold', () => {
    expect(
      csrfRefusal(request('POST', { 'X-Admin-Request': '1', Origin: PANEL }), PANEL),
    ).toBeNull();
  });

  it.each(['same-site', 'cross-site', 'none'])(
    'refuses Sec-Fetch-Site: %s (a sibling subdomain is the same site)',
    (site) => {
      expect(csrfRefusal(request('GET', { ...OWN_PAGE, 'Sec-Fetch-Site': site }), PANEL)).toBe(
        'fetch_site',
      );
    },
  );

  it.each([
    ['without it', {}],
    ['with another value', { 'X-Admin-Request': 'true' }],
    ['empty', { 'X-Admin-Request': '' }],
  ])('refuses a call %s X-Admin-Request', (_, header) => {
    const { 'X-Admin-Request': _own, ...rest } = OWN_PAGE;
    expect(csrfRefusal(request('GET', { ...rest, ...header }), PANEL)).toBe('admin_header');
  });

  it.each([
    ['another origin', 'https://forms.yildizskylab.com'],
    ['the panel over http', 'http://admin.yildizskylab.com'],
    ['the opaque origin of a sandboxed frame', 'null'],
  ])('refuses a write from %s', (_, origin) => {
    expect(csrfRefusal(request('POST', { ...OWN_PAGE, Origin: origin }), PANEL)).toBe('origin');
  });

  it('refuses a write without Origin', () => {
    const { Origin: _origin, ...rest } = OWN_PAGE;
    expect(csrfRefusal(request('DELETE', rest), PANEL)).toBe('origin');
  });
});
