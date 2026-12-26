import {
  BFF_CORE_PATH,
  coreFetch,
  coreFetchBlob,
  coreFetchResponse,
  problemFromResponse,
  ProblemError,
} from '@/lib/api/core';
import { noteSessionEnded } from '@/lib/auth/session-ended';
import { SESSION_RENEWED_EVENT } from '@/lib/auth/session-renewal';
import { githubActivityPath } from '@/lib/dashboard/github-activity';

jest.mock('@/lib/auth/session-ended', () => ({
  ...jest.requireActual('@/lib/auth/session-ended'),
  noteSessionEnded: jest.fn(),
}));

type Call = { url: string; init: RequestInit };

function answering(answers: Array<{ status?: number; body?: unknown; tag?: string }>) {
  const calls: Call[] = [];
  let i = 0;
  global.fetch = jest.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    const answer = answers[Math.min(i, answers.length - 1)];
    i += 1;
    const status = answer.status ?? 200;
    const text = answer.body === undefined ? '' : JSON.stringify(answer.body);
    const headers = new Map(answer.tag ? [['x-admin-token-tag', answer.tag]] : []);
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => text,
      headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
    } as unknown as Response;
  }) as typeof fetch;
  return calls;
}

describe('core calls through the panel’s server (ADR-0058)', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.mocked(noteSessionEnded).mockClear();
  });

  it.each([
    ['file', coreFetchBlob],
    ['command', coreFetch],
  ])(
    'takes the wait of a refused %s from Retry-After unless the body has its own',
    async (_, call) => {
      const refuse = (body: object) => {
        global.fetch = jest.fn(
          async () =>
            ({
              ok: false,
              status: 503,
              text: async () => JSON.stringify(body),
              headers: { get: (name: string) => (name === 'Retry-After' ? '30' : null) },
            }) as unknown as Response,
        ) as typeof fetch;
        return call('/v1/x', { method: 'POST' }).catch((cause: unknown) => cause);
      };
      expect(await refuse({ code: 'ticket_pdf_unavailable' })).toMatchObject({
        code: 'ticket_pdf_unavailable',
        fields: { retryAfterSeconds: 30 },
      });
      expect(await refuse({ retryAfterSeconds: 5 })).toMatchObject({
        fields: { retryAfterSeconds: 5 },
      });
    },
  );

  it('calls core on this origin, with the BFF header and the session cookies, never a token', async () => {
    const calls = answering([{ body: { id: 'e1' } }]);
    await coreFetch('/v1/events/e1', { method: 'PATCH', body: JSON.stringify({ name: 'x' }) });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${BFF_CORE_PATH}/v1/events/e1`);
    expect(calls[0].init.credentials).toBe('same-origin');
    expect(calls[0].init.headers).toEqual({
      'Content-Type': 'application/json',
      'X-Admin-Request': '1',
    });
  });

  it('keeps a caller’s own headers (If-Match, Idempotency-Key), and the BFF header over them', async () => {
    const calls = answering([{ body: {} }]);
    await coreFetchResponse('/v1/news/n1/submit', {
      method: 'POST',
      headers: { 'If-Match': '"5"', 'X-Admin-Request': 'no' },
    });
    expect(calls[0].init.headers).toEqual({ 'If-Match': '"5"', 'X-Admin-Request': '1' });
  });

  it('turns a 401 from the server into a ProblemError, without trying again', async () => {
    const calls = answering([
      { status: 401, body: { type: 'about:blank', title: 'Unauthorized', status: 401 } },
    ]);
    await expect(coreFetch('/v1/users/me/capabilities')).rejects.toEqual(
      expect.objectContaining({ status: 401 }),
    );
    await expect(coreFetch('/v1/users/me/capabilities')).rejects.toBeInstanceOf(ProblemError);
    expect(calls).toHaveLength(2);
  });

  it('sends the page to the login when the server itself answers 401: the session is over', async () => {
    answering([{ status: 401, body: { type: 'about:blank', title: 'Unauthorized', status: 401 } }]);
    await expect(coreFetch('/v1/events', { cache: 'no-store' })).rejects.toBeInstanceOf(
      ProblemError,
    );
    expect(noteSessionEnded).toHaveBeenCalled();
  });

  it('leaves core’s own 401 (it carries the token’s tag) and a 503 to the screen', async () => {
    answering([
      { status: 401, body: { status: 401, code: 'ticket_qr_invalid' }, tag: 'tag-1' },
      { status: 503, body: { type: 'about:blank', title: 'Service Unavailable', status: 503 } },
    ]);
    await expect(coreFetch('/v1/door/scan', { method: 'POST' })).rejects.toEqual(
      expect.objectContaining({ status: 401, code: 'ticket_qr_invalid' }),
    );
    await expect(coreFetch('/v1/events', { cache: 'no-store' })).rejects.toEqual(
      expect.objectContaining({ status: 503 }),
    );
    expect(noteSessionEnded).not.toHaveBeenCalled();
  });

  it('says the session was renewed when the server names a different token', async () => {
    const renewed = jest.fn();
    window.addEventListener(SESSION_RENEWED_EVENT, renewed);
    try {
      answering([
        { body: {}, tag: 'tag-1' },
        { body: {}, tag: 'tag-1' },
        { body: {}, tag: 'tag-2' },
      ]);
      await coreFetch('/v1/a', { cache: 'no-store' });
      await coreFetch('/v1/b', { cache: 'no-store' });
      expect(renewed).not.toHaveBeenCalled();
      await coreFetch('/v1/c', { cache: 'no-store' });
      expect(renewed).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(SESSION_RENEWED_EVENT, renewed);
    }
  });
});

describe('problemFromResponse', () => {
  const answer = (status: number, code?: string) =>
    problemFromResponse(status, JSON.stringify({ status, title: 'x', code }));

  it.each([
    [400, 'bad_request'],
    [401, 'token_missing'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [404, 'route_not_found'],
    [405, 'method_not_allowed'],
    [500, 'internal_error'],
    [503, 'service_unavailable'],
    [503, 'account_check_unavailable'],
    [503, 'groups_unavailable'],
  ])('reads a %i with only its status’s code (%s) as one without a code', (status, code) => {
    expect(answer(status, code).code).toBeUndefined();
    expect(answer(status, code)).toEqual(answer(status));
  });

  it.each([
    [404, 'event_not_found'],
    [403, 'event_closed'],
    [503, 'busy'],
    // The code of another status is a reason
    [409, 'forbidden'],
  ])('keeps the reason of a %i (%s)', (status, code) => {
    expect(answer(status, code).code).toBe(code);
  });
});

describe('githubActivityPath', () => {
  it('reads core’s path from the configured address', () => {
    expect(
      githubActivityPath(
        'https://api.yildizskylab.com/v1/dashboard/github-activity',
        'https://api.yildizskylab.com',
      ),
    ).toBe('/v1/dashboard/github-activity');
    expect(
      githubActivityPath(
        'http://localhost:3000/sandbox-api/v1/dashboard/github-activity?days=30',
        'http://localhost:3000/sandbox-api',
      ),
    ).toBe('/v1/dashboard/github-activity?days=30');
  });

  it.each([
    ['unset', undefined],
    ['on another host (the BFF passes calls to core only)', 'https://gh.example.test/v1/activity'],
    ['outside core’s API', 'https://api.yildizskylab.com/api/activity'],
    ['not an address', 'github-activity'],
  ])('is null when the address is %s', (_, endpoint) => {
    expect(githubActivityPath(endpoint, 'https://api.yildizskylab.com')).toBeNull();
  });
});
