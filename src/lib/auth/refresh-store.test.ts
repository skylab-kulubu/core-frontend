/** @jest-environment node */

import { createRefreshStore, SHARED_RESULT_MS } from '@/lib/auth/refresh-store';

describe('createRefreshStore', () => {
  it('runs one refresh for the requests that need the same one at once', async () => {
    const store = createRefreshStore();
    let release: (value: string) => void = () => {};
    const attempt = jest.fn(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );
    const results = Promise.all([
      store.run('refresh-1', attempt),
      store.run('refresh-1', attempt),
      store.run('refresh-1', attempt),
    ]);
    release('tokens-2');
    expect(await results).toEqual(['tokens-2', 'tokens-2', 'tokens-2']);
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('hands the result to a request still carrying the spent refresh token, for a while', async () => {
    const store = createRefreshStore();
    let now = 1_000;
    const clock = () => now;
    let issued = 0;
    const attempt = jest.fn(async () => `tokens-${(issued += 1)}`);
    expect(await store.run('refresh-1', attempt, clock)).toBe('tokens-1');
    now += SHARED_RESULT_MS - 1;
    expect(await store.run('refresh-1', attempt, clock)).toBe('tokens-1');
    now += 1;
    expect(await store.run('refresh-1', attempt, clock)).toBe('tokens-2');
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('keeps refreshes of different sessions apart', async () => {
    const store = createRefreshStore();
    const attempt = jest.fn(async () => 'tokens');
    await store.run('refresh-a', attempt);
    await store.run('refresh-b', attempt);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('gives a failure to the requests waiting on it, then lets the next one try again', async () => {
    const store = createRefreshStore();
    const refused = new Error('invalid_grant');
    const attempt = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(refused)
      .mockResolvedValueOnce('tokens-2');
    const first = store.run('refresh-1', attempt);
    const second = store.run('refresh-1', attempt);
    await expect(first).rejects.toBe(refused);
    await expect(second).rejects.toBe(refused);
    expect(await store.run('refresh-1', attempt)).toBe('tokens-2');
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('forgets everything on clear', async () => {
    const store = createRefreshStore();
    const attempt = jest.fn(async () => 'tokens');
    await store.run('refresh-1', attempt);
    store.clear();
    await store.run('refresh-1', attempt);
    expect(attempt).toHaveBeenCalledTimes(2);
  });
});
