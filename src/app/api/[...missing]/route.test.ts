/** @jest-environment node */

import { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } from '@/app/api/[...missing]/route';

describe('/api/… without a route', () => {
  it.each([
    ['GET', GET],
    ['HEAD', HEAD],
    ['POST', POST],
    ['PUT', PUT],
    ['PATCH', PATCH],
    ['DELETE', DELETE],
    ['OPTIONS', OPTIONS],
  ])('answers %s with a 404 problem that is never cached', async (_method, handle) => {
    const response = handle();
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(await response.json()).toEqual({ type: 'about:blank', title: 'Not Found', status: 404 });
  });
});
