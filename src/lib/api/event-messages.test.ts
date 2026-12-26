import { eventMessagesApi } from '@/lib/api/event-messages';
import { noteServerTime, serverNow } from '@/lib/server-clock';

const before = global.fetch;
afterEach(() => {
  global.fetch = before;
  noteServerTime(new Date().toISOString());
});

function answers(body: unknown, date?: string) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    headers: new Headers(date ? { Date: date } : {}),
    json: async () => body,
  }) as unknown as typeof fetch;
}

it('learns the server’s clock from the list and from a sent message', async () => {
  answers({ items: [{ id: 'm1' }] }, new Date(Date.now() - 3_600_000).toUTCString());
  expect(await eventMessagesApi.list('e1')).toEqual([{ id: 'm1' }]);
  expect(Math.abs(serverNow() - (Date.now() - 3_600_000))).toBeLessThan(2_000);

  answers({ id: 'm2' }, new Date(Date.now() + 60_000).toUTCString());
  await eventMessagesApi.send(
    'e1',
    { title: 'a', body: 'b', audience: ['active'], aboutThisEvent: true },
    'key-1',
  );
  expect(Math.abs(serverNow() - (Date.now() + 60_000))).toBeLessThan(2_000);
  // An answer without the header changes nothing
  answers({ items: [] });
  await eventMessagesApi.list('e1');
  expect(Math.abs(serverNow() - (Date.now() + 60_000))).toBeLessThan(2_000);
});
