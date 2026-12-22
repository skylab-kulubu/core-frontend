/** @jest-environment node */

import { cookies, headers } from 'next/headers';
import { fakeCookieStore } from '@/test/server/cookie-store';
import { accessToken } from '@/test/server/jwt';
import { readModuleAt } from './server';

jest.mock('next/headers', () => ({ cookies: jest.fn(), headers: jest.fn() }));

const MODULE = {
  prefix: '/notify',
  contract: 1,
  version: 'sha-1b2c3d4',
  entry: '/_mf/notify/sha-1b2c3d4/remoteEntry.js',
  integrity: `sha384-${'A'.repeat(64)}`,
};
const shell = (module_?: unknown) => ({
  apps: [{ id: 'notify', name: 'Notify', url: 'https://notify.example.com', module: module_ }],
});

describe('readModuleAt', () => {
  const core = jest.fn();
  const visit = (request: { token?: string | null; destination?: string } = {}) => {
    const { token = accessToken(), destination = 'document' } = request;
    (cookies as jest.Mock).mockResolvedValue(
      fakeCookieStore(token ? { auth_token: token } : {}).store,
    );
    (headers as jest.Mock).mockResolvedValue(
      new Headers(destination ? { 'sec-fetch-dest': destination } : {}),
    );
    return readModuleAt('/notify');
  };

  const secure = process.env.AUTH_COOKIE_SECURE;
  beforeEach(() => {
    process.env.AUTH_COOKIE_SECURE = 'false';
    core.mockReset();
    global.fetch = core;
  });
  afterAll(() => {
    process.env.AUTH_COOKIE_SECURE = secure;
  });

  it('asks core with the session’s token and finds the module', async () => {
    const token = accessToken();
    core.mockResolvedValue(Response.json(shell(MODULE)));
    expect(await visit({ token })).toMatchObject({ id: 'notify', prefix: '/notify' });
    const [url, init] = core.mock.calls[0];
    expect(url).toMatch(/\/v1\/users\/me\/shell$/);
    expect(init.headers).toEqual({ Authorization: `Bearer ${token}` });
  });

  it('is null when core lists none, whatever the reason', async () => {
    core.mockResolvedValueOnce(Response.json(shell()));
    expect(await visit()).toBeNull();
    core.mockResolvedValueOnce(Response.json({ apps: [] }));
    expect(await visit()).toBeNull();
    core.mockResolvedValueOnce(new Response('', { status: 404 }));
    expect(await visit()).toBeNull();
  });

  it('is not null when core left out an app whose rule it could not read', async () => {
    core.mockResolvedValueOnce(Response.json({ ...shell(), incomplete: true }));
    expect(await visit()).toBe('unknown');
    core.mockResolvedValueOnce(Response.json({ ...shell(MODULE), incomplete: true }));
    expect(await visit()).toMatchObject({ id: 'notify' });
  });

  it('leaves it to the browser when core did not answer', async () => {
    core.mockResolvedValueOnce(new Response('', { status: 503 }));
    expect(await visit()).toBe('unknown');
    core.mockResolvedValueOnce(new Response('', { status: 401 }));
    expect(await visit()).toBe('unknown');
    core.mockResolvedValueOnce(Response.json({}));
    expect(await visit()).toBe('unknown');
    core.mockRejectedValueOnce(new Error('timeout'));
    expect(await visit()).toBe('unknown');
  });

  it('does not ask for a move inside the panel, or with a token that has run out', async () => {
    expect(await visit({ destination: 'empty' })).toBe('unknown');
    expect(await visit({ token: accessToken(-60) })).toBe('unknown');
    expect(await visit({ token: null })).toBe('unknown');
    expect(core).not.toHaveBeenCalled();
  });
});
