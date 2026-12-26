/** @jest-environment node */

import { DEFAULT_RAFFLE_CRITERIA, rafflesApi } from '@/lib/api/raffles';

it('draws with the key it is given', async () => {
  const sent: { url: string; method?: string; key: string | null; body: unknown }[] = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({
      url: String(input),
      method: init?.method,
      key: new Headers(init?.headers).get('Idempotency-Key'),
      body: JSON.parse(String(init?.body)),
    });
    return new Response('{}', { status: 201 });
  }) as typeof fetch;
  const body = { title: '', criteria: DEFAULT_RAFFLE_CRITERIA, winners: 3, alternates: 2 };
  await rafflesApi.draw('e1', body, 'k1');
  expect(sent).toEqual([
    { url: '/api/bff/core/v1/events/e1/raffles', method: 'POST', key: 'k1', body },
  ]);
});
