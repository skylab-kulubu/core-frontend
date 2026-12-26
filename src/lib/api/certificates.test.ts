/** @jest-environment node */

import { certificatesApi } from '@/lib/api/certificates';

it("sends one certificate's mail again with the key it is given", async () => {
  const sent: { url: string; method?: string; key: string | null }[] = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({
      url: String(input),
      method: init?.method,
      key: new Headers(init?.headers).get('Idempotency-Key'),
    });
    return new Response('{"queued":1,"alreadyQueued":0}', { status: 202 });
  }) as typeof fetch;
  await certificatesApi.resendMail('S1', 'k1');
  expect(sent).toEqual([
    { url: '/api/bff/core/v1/certificates/S1/mail/resend', method: 'POST', key: 'k1' },
  ]);
});
