/** @jest-environment node */

import {
  createProductTokens,
  FAILURE_KEPT_MS,
  KEPT_AT_MOST_SECONDS,
  REFUSAL_KEPT_MS,
} from '@/lib/bff/product-tokens';
import { saveEnv } from '@/test/server/env';
import { accessToken } from '@/test/server/jwt';

const START = 1_800_000_000_000;

let now = START;
let made = 0;

/** What Keycloak answers for SkyNotify: a token of its own each time. */
function productToken(claims: Record<string, unknown> = {}) {
  made += 1;
  return accessToken(300, { aud: 'skynotify', azp: 'admin', jti: `p${made}`, ...claims });
}

function exchanges(answer: () => Promise<{ accessToken: string; expiresIn: number }>) {
  return jest.fn((...asked: [string, string, string]) => {
    void asked;
    return answer();
  });
}

const good = () => Promise.resolve({ accessToken: productToken(), expiresIn: 300 });

describe('product tokens', () => {
  let restore: () => void;

  beforeEach(() => {
    now = START;
    made = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    restore = saveEnv('OAUTH2_CLIENT_ID');
    process.env.OAUTH2_CLIENT_ID = 'admin';
  });

  afterEach(() => {
    restore();
    jest.restoreAllMocks();
  });

  it('asks Keycloak for SkyNotify alone, with the scopes that bring it in', async () => {
    const exchange = exchanges(good);
    const session = accessToken(300);
    await createProductTokens(exchange).get('skynotify', session);
    expect(exchange.mock.calls).toEqual([
      [
        session,
        'skynotify',
        'openid profile email admin-panel-skynotify-audience admin-panel-skynotify-roles',
      ],
    ]);
  });

  it('makes one exchange for the requests that start together, and keeps its token', async () => {
    const exchange = exchanges(good);
    const tokens = createProductTokens(exchange);
    const session = accessToken(300);
    const all = await Promise.all(
      Array.from({ length: 20 }, () => tokens.get('skynotify', session)),
    );
    expect(new Set(all).size).toBe(1);
    now += 60_000;
    expect(await tokens.get('skynotify', session)).toBe(all[0]);
    expect(exchange).toHaveBeenCalledTimes(1);
  });

  it('never gives one session’s token to another, whatever a forged cookie claims', async () => {
    const claims = { sub: 'admin-1', sid: 's1', jti: 'a' };
    const session = accessToken(300, claims);
    const forged = `${session.split('.').slice(0, 2).join('.')}.forged`;
    const exchange = jest.fn((token: string) =>
      token === forged
        ? Promise.reject(new Error('Token exchange refused: 400 invalid_token'))
        : good(),
    );
    const tokens = createProductTokens(exchange);
    const own = await tokens.get('skynotify', session);
    expect(own).not.toBeNull();
    // The very same claims, another signature: asked anew, and refused
    expect(await tokens.get('skynotify', forged)).toBeNull();
    // Another session of the same person has a token of its own
    const second = await tokens.get('skynotify', accessToken(300, { ...claims, jti: 'b' }));
    expect(second).not.toBe(own);
    expect(await tokens.get('skynotify', session)).toBe(own);
  });

  it('keeps a token no longer than the panel’s own token lasts', async () => {
    const exchange = exchanges(good);
    const tokens = createProductTokens(exchange);
    const session = accessToken(100);
    await tokens.get('skynotify', session);
    now += 84_000;
    await tokens.get('skynotify', session);
    expect(exchange).toHaveBeenCalledTimes(1);
    now += 2_000;
    await tokens.get('skynotify', session);
    expect(exchange).toHaveBeenCalledTimes(2);
  });

  it('keeps a token no longer than Keycloak says', async () => {
    const exchange = exchanges(() =>
      Promise.resolve({ accessToken: productToken(), expiresIn: 60 }),
    );
    const tokens = createProductTokens(exchange);
    const session = accessToken(300);
    await tokens.get('skynotify', session);
    now += 46_000;
    await tokens.get('skynotify', session);
    expect(exchange).toHaveBeenCalledTimes(2);
  });

  it('ends an old right within five minutes even where the realm’s tokens last hours', async () => {
    const exchange = exchanges(() =>
      Promise.resolve({ accessToken: productToken(), expiresIn: 36_000 }),
    );
    const tokens = createProductTokens(exchange);
    const session = accessToken(36_000);
    await tokens.get('skynotify', session);
    now += KEPT_AT_MOST_SECONDS * 1000;
    await tokens.get('skynotify', session);
    expect(KEPT_AT_MOST_SECONDS).toBe(300);
    expect(exchange).toHaveBeenCalledTimes(2);
  });

  it('begins anew with a renewed session', async () => {
    const exchange = exchanges(good);
    const tokens = createProductTokens(exchange);
    const before = await tokens.get('skynotify', accessToken(300, { jti: 'old' }));
    const after = await tokens.get('skynotify', accessToken(300, { jti: 'new' }));
    expect(after).not.toBe(before);
    expect(exchange).toHaveBeenCalledTimes(2);
  });

  it('trades once more for the requests a product refused together', async () => {
    const exchange = exchanges(good);
    const tokens = createProductTokens(exchange);
    const session = accessToken(300);
    const refused = (await tokens.get('skynotify', session))!;
    const renewed = await Promise.all(
      Array.from({ length: 10 }, () => tokens.renew('skynotify', session, refused)),
    );
    // One that hears of the refusal late takes the new token too
    renewed.push(await tokens.renew('skynotify', session, refused));
    expect(new Set(renewed).size).toBe(1);
    expect(renewed[0]).not.toBe(refused);
    expect(exchange).toHaveBeenCalledTimes(2);
  });

  it('asks for no new token for a while once the product refused a fresh one too', async () => {
    const exchange = exchanges(good);
    const tokens = createProductTokens(exchange);
    const session = accessToken(300);
    const first = (await tokens.get('skynotify', session))!;
    const second = (await tokens.renew('skynotify', session, first))!;
    tokens.standRefused('skynotify', session, second);
    now += REFUSAL_KEPT_MS - 1;
    expect(await tokens.renew('skynotify', session, second)).toBe(second);
    expect(exchange).toHaveBeenCalledTimes(2);
    // Another session is not held back
    const other = accessToken(300, { jti: 'other' });
    const others = (await tokens.get('skynotify', other))!;
    expect(await tokens.renew('skynotify', other, others)).not.toBe(others);
    expect(exchange).toHaveBeenCalledTimes(4);
    now += 1;
    expect(await tokens.renew('skynotify', session, second)).not.toBe(second);
    expect(exchange).toHaveBeenCalledTimes(5);
  });

  it('forgets a session at sign-out, an exchange still running included', async () => {
    let finish: () => void = () => {};
    const exchange = jest
      .fn()
      .mockImplementationOnce(good)
      .mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve(good()))))
      .mockImplementation(good);
    const tokens = createProductTokens(exchange);
    const session = accessToken(300, { jti: 'a' });
    const other = accessToken(300, { jti: 'b' });
    await tokens.get('skynotify', session);
    tokens.drop(session);
    expect(tokens.size()).toBe(0);

    const running = tokens.get('skynotify', session);
    tokens.drop(session);
    finish();
    await running;
    expect(tokens.size()).toBe(0);

    await tokens.get('skynotify', other);
    tokens.drop(session);
    expect(tokens.size()).toBe(1);
  });

  it('does not hold on to sessions that are gone', async () => {
    const tokens = createProductTokens(exchanges(good));
    for (let i = 0; i < 50; i += 1)
      await tokens.get('skynotify', accessToken(300, { jti: `s${i}` }));
    now += 301_000;
    await tokens.get('skynotify', accessToken(300, { jti: 'last' }));
    expect(tokens.size()).toBe(1);
  });

  it('answers null when Keycloak refuses, and asks again only after a while', async () => {
    const exchange = exchanges(() =>
      Promise.reject(new Error('Token exchange refused: 400 invalid_request')),
    );
    const tokens = createProductTokens(exchange);
    const session = accessToken(300);
    expect(await Promise.all([1, 2, 3].map(() => tokens.get('skynotify', session)))).toEqual([
      null,
      null,
      null,
    ]);
    expect(await tokens.get('skynotify', session)).toBeNull();
    expect(exchange).toHaveBeenCalledTimes(1);
    now += FAILURE_KEPT_MS;
    exchange.mockImplementation(good);
    expect(await tokens.get('skynotify', session)).not.toBeNull();
  });

  it.each([
    ['for another API too', { aud: ['skynotify', 'core'] }],
    ['for another API', { aud: 'core' }],
    ['for no API', { aud: undefined }],
    ['issued to another client', { azp: 'skymail' }],
    ['of another person', { sub: 'admin-2' }],
  ])('uses no token %s', async (_, claims) => {
    const tokens = createProductTokens(
      exchanges(() => Promise.resolve({ accessToken: productToken(claims), expiresIn: 300 })),
    );
    expect(await tokens.get('skynotify', accessToken(300))).toBeNull();
  });

  it('logs a failure by the product and the reason, never a token or an address', async () => {
    const session = accessToken(300);
    const warn = jest.mocked(console.warn);
    await createProductTokens(
      exchanges(() => Promise.reject(new Error('Token exchange refused: 400 invalid_request'))),
    ).get('skynotify', session);
    await createProductTokens(
      exchanges(() => Promise.reject(new TypeError('connect ECONNREFUSED 10.0.0.5'))),
    ).get('skynotify', session);
    expect(warn.mock.calls).toEqual([
      [
        'BFF: no token for the product:',
        { api: 'skynotify', reason: 'Token exchange refused: 400 invalid_request' },
      ],
      ['BFF: no token for the product:', { api: 'skynotify', reason: 'TypeError' }],
    ]);
  });
});
