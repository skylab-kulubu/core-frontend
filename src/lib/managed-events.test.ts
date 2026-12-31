import { eventsApi } from '@/lib/api/events';
import { managesEvents } from '@/lib/managed-events';
import { OPEN_REFRESH_INTERVAL_MS } from '@/lib/use-refresh-on-return';

jest.mock('@/lib/api/events', () => ({ eventsApi: { list: jest.fn() } }));
const list = eventsApi.list as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  window.sessionStorage.clear();
  jest.useFakeTimers({ now: new Date('2026-12-31T09:00:00Z') });
});
afterEach(() => jest.useRealTimers());

it('asks core for the list Etkinlikler opens with, and says whether it holds any', async () => {
  list.mockResolvedValueOnce([{ id: 'e1' }]).mockResolvedValueOnce([]);
  await expect(managesEvents('u1')).resolves.toBe(true);
  await expect(managesEvents('u2')).resolves.toBe(false);
  expect(list).toHaveBeenCalledWith(undefined, undefined, { drafts: true, managed: true });
});

it.each([true, false])('keeps the answer (%s) five minutes, for the same person', async (any) => {
  list.mockResolvedValue(any ? [{ id: 'e1' }] : []);
  await managesEvents('u1');
  jest.advanceTimersByTime(OPEN_REFRESH_INTERVAL_MS - 1);
  await expect(managesEvents('u1')).resolves.toBe(any);
  expect(list).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(1);
  await managesEvents('u1');
  expect(list).toHaveBeenCalledTimes(2);
  await managesEvents('u2');
  expect(list).toHaveBeenCalledTimes(3);
});

it('keeps no failed read', async () => {
  list.mockRejectedValueOnce(new Error('HTTP 503')).mockResolvedValueOnce([{ id: 'e1' }]);
  await expect(managesEvents('u1')).rejects.toThrow('HTTP 503');
  await expect(managesEvents('u1')).resolves.toBe(true);
});
