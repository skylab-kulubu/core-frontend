/** @jest-environment node */

import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { GET, POST } from '@/app/api/module-reports/route';
import {
  forgetModuleEvents,
  MAX_EVENTS_PER_MINUTE,
  MAX_EVENTS_PER_PERSON,
  MAX_KEPT,
  moduleHealth,
  noteModuleEvent,
} from '@/lib/modules/health';

jest.mock('next/headers', () => ({ cookies: jest.fn() }));

const ORIGIN = 'http://localhost:3000';
const REPORT = { module: 'notify', version: 'sha-1b2c3d4', stage: 'app', ms: 412.6 };

const NOTIFY = { id: 'notify', name: 'Notify', url: 'https://notify.example.com' };
const SHELL = { apps: [{ ...NOTIFY, module: { prefix: '/notify' } }] };

const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);

function signIn(groups: string[] | null, sub = 'person-1') {
  const values: Record<string, string> = groups
    ? {
        session_auth_time: String(now() - 60),
        auth_token: `${encoded({ alg: 'none' })}.${encoded({ sub, groups, exp: now() + 300 })}.s`,
      }
    : {};
  (cookies as jest.Mock).mockResolvedValue({
    get: (name: string) => (name in values ? { name, value: values[name] } : undefined),
    set: jest.fn(),
    delete: jest.fn(),
  });
}

function request(method: 'GET' | 'POST', body?: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${ORIGIN}/api/module-reports`, {
    method,
    headers: { 'X-Admin-Request': '1', origin: ORIGIN, ...headers },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

const post = async (body: unknown, headers?: Record<string, string>) =>
  (await POST(request('POST', body, headers))).status;

const realFetch = global.fetch;
const redirectUri = process.env.OAUTH2_REDIRECT_URI;
let core: jest.Mock;
let info: jest.SpyInstance;
let warn: jest.SpyInstance;

beforeEach(() => {
  delete process.env.OAUTH2_REDIRECT_URI;
  forgetModuleEvents();
  signIn(['/UYELER/YK']);
  core = jest.fn(async () => Response.json(SHELL));
  global.fetch = core as typeof fetch;
  info = jest.spyOn(console, 'info').mockImplementation(() => undefined);
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  global.fetch = realFetch;
  jest.restoreAllMocks();
  if (redirectUri !== undefined) process.env.OAUTH2_REDIRECT_URI = redirectUri;
});

const logged = () => [...info.mock.calls, ...warn.mock.calls].map(([line]) => String(line));

describe('POST /api/module-reports', () => {
  it('logs the module, build, step, time and kind, and nothing else it was sent', async () => {
    expect(
      await post({
        ...REPORT,
        error: 'script',
        message: 'Ayşe ayse@example.com',
        page: '/notify/people?q=ayse',
      }),
    ).toBe(204);
    expect(logged()).toEqual([
      'panel-module {"module":"notify","version":"sha-1b2c3d4","stage":"app","ms":413,"error":"script"}',
    ]);
  });

  it('writes a version it cannot read as unknown', async () => {
    expect(await post({ ...REPORT, version: 'ayse@example.com', error: 'refused' })).toBe(204);
    expect(logged()[0]).toContain('"version":"unknown"');
  });

  it.each([
    ['not JSON', 'nope'],
    ['no module', { ...REPORT, module: undefined }],
    ['a module name with free text', { ...REPORT, module: 'Ayşe Yılmaz' }],
    ['an unknown step', { ...REPORT, stage: 'x' }],
    ['an unknown kind', { ...REPORT, error: 'Ayşe' }],
    ['drawing without an error', { ...REPORT, stage: 'draw' }],
  ])('refuses %s', async (_what, body) => {
    expect(await post(body)).toBe(400);
    expect(logged()).toEqual([]);
    expect(core).not.toHaveBeenCalled();
  });

  it('refuses more than 1 KB', async () => {
    expect(await post({ ...REPORT, pad: 'x'.repeat(1024) })).toBe(413);
  });

  it('takes a report only from the panel’s own page', async () => {
    expect(await post(REPORT, { origin: 'https://evil.example' })).toBe(403);
    expect(await post(REPORT, { 'X-Admin-Request': '' })).toBe(403);
    expect(logged()).toEqual([]);
  });

  it('takes a report only from a session core accepts', async () => {
    signIn(null);
    expect(await post(REPORT)).toBe(401);
    signIn(['/ADMIN']);
    core.mockResolvedValueOnce(new Response('', { status: 401 }));
    expect(await post(REPORT)).toBe(401);
    core.mockRejectedValueOnce(new TypeError('unreachable'));
    expect(await post(REPORT)).toBe(503);
    expect(logged()).toEqual([]);
  });

  it.each([
    ['a made-up module', SHELL, { ...REPORT, module: 'uydurma' }, 400],
    ['an app without a module', { apps: [NOTIFY] }, REPORT, 400],
    ['any module when the list cannot be read', { nope: 1 }, REPORT, 503],
  ])('neither logs nor sums up %s', async (_what, shell, body, status) => {
    core.mockImplementation(async () => Response.json(shell));
    expect(await post(body)).toBe(status);
    expect(logged()).toEqual([]);
    expect(moduleHealth().modules).toEqual([]);
  });

  it('takes so many a minute of one person, and still another’s', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-25T10:00:00Z'), doNotFake: ['nextTick'] });
    try {
      signIn(['/UYELER/YK']);
      for (let i = 0; i < MAX_EVENTS_PER_PERSON; i += 1) await post(REPORT);
      expect(await post(REPORT)).toBe(429);
      expect(core).toHaveBeenCalledTimes(MAX_EVENTS_PER_PERSON);
      signIn(['/UYELER/YK'], 'person-2');
      expect(await post(REPORT)).toBe(204);
      jest.setSystemTime(new Date('2026-12-25T10:01:01Z'));
      expect(await post(REPORT)).toBe(204);
      expect(logged()).toContain('panel-module dropped=1');
      expect(logged().join()).not.toContain('person-');
    } finally {
      jest.useRealTimers();
    }
  });

  it('takes so many a minute of everyone', async () => {
    for (let i = 0; i < MAX_EVENTS_PER_MINUTE; i += 1) {
      signIn(['/UYELER/YK'], `person-${i}`);
      await post(REPORT);
    }
    signIn(['/UYELER/YK'], 'one-more');
    expect(await post(REPORT)).toBe(429);
  });
});

describe('GET /api/module-reports', () => {
  it('sums up each module for ADMIN', async () => {
    for (const ms of [200, 400, 900]) await post({ ...REPORT, ms });
    await post({ ...REPORT, stage: 'menu', ms: 15_000, error: 'timeout' });
    await post({ ...REPORT, stage: 'draw', ms: undefined, error: 'code' });
    signIn(['/UYELER/ADMIN']);
    const answer = await GET(request('GET'));
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      since: expect.any(String),
      modules: [
        {
          module: 'notify',
          loads: 4,
          failedLoads: 1,
          errors: 1,
          medianMs: 400,
          last: {
            at: expect.any(String),
            version: 'sha-1b2c3d4',
            stage: 'draw',
            error: 'code',
          },
        },
      ],
    });
  });

  it('forgets what is older than a day', async () => {
    jest.useFakeTimers({ now: Date.now(), doNotFake: ['nextTick'] });
    try {
      await post(REPORT);
      jest.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);
      signIn(['/ADMIN']);
      expect(await (await GET(request('GET'))).json()).toMatchObject({ modules: [] });
    } finally {
      jest.useRealTimers();
    }
  });

  it('counts from the oldest event left once there are too many', () => {
    const start = Date.now();
    const event = { module: 'notify', version: 'sha-1b2c3d4', stage: 'app' } as const;
    for (let i = 0; i < MAX_KEPT + 3; i += 1) noteModuleEvent(event, start + i);
    const { since, modules } = moduleHealth(start + MAX_KEPT + 3);
    expect(since).toBe(new Date(start + 3).toISOString());
    expect(modules[0].loads).toBe(MAX_KEPT);
  });

  it.each([['/YK'], ['/DK'], ['/UYELER/ARGE/ADMIN']])('is not for %s', async (group) => {
    signIn([group]);
    expect((await GET(request('GET'))).status).toBe(403);
  });
});
