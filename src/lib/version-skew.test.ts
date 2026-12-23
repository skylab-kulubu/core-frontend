import { UnrecognizedActionError } from 'next/dist/client/components/unrecognized-action-error';
import { waitFor } from '@testing-library/react';
import { holdsWork, trackWork } from '@/lib/ui/unsent-work';
import { isVersionSkew, recoverFromVersionSkew, reloadSafely } from '@/lib/version-skew';

const named = (name: string, message: string) => Object.assign(new Error(message), { name });
const GONE = named('ChunkLoadError', 'Failed to load chunk /_next/static/chunks/0a1b.js');

const health = jest.fn();
const realFetch = global.fetch;

beforeEach(() => {
  window.sessionStorage.clear();
  health.mockReset().mockResolvedValue({ ok: true });
  global.fetch = health;
});
afterEach(() => {
  global.fetch = realFetch;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('isVersionSkew', () => {
  it("knows a missing file of the page's own build and an unknown Server Action", () => {
    expect(isVersionSkew(GONE)).toBe(true);
    expect(
      isVersionSkew(
        Object.assign(new Error('Loading CSS chunk 7 failed.\n(/_next/static/css/7.css)'), {
          code: 'CSS_CHUNK_LOAD_FAILED',
        }),
      ),
    ).toBe(true);
    // Next's own class: its name is what the check reads
    expect(isVersionSkew(new UnrecognizedActionError('Server Action "x" was not found'))).toBe(
      true,
    );
  });

  it('leaves every other error alone', () => {
    expect(
      isVersionSkew(
        named('ChunkLoadError', 'Loading chunk 7 failed. (error: https://x/_mf/notify/sha-1/7.js)'),
      ),
    ).toBe(false);
    expect(isVersionSkew(named('ChunkLoadError', 'Loading chunk 7 failed.'))).toBe(false);
    expect(isVersionSkew(new Error('/_next/static/chunks/0a1b.js'))).toBe(false);
    expect(isVersionSkew(null)).toBe(false);
    expect(isVersionSkew('ChunkLoadError')).toBe(false);
  });
});

describe('recoverFromVersionSkew', () => {
  it('loads the page once; a failure right after keeps the error screen, one much later loads again', async () => {
    jest.useFakeTimers();
    const reload = jest.fn();
    expect(await recoverFromVersionSkew(GONE, reload)).toBe(true);
    expect(health).toHaveBeenCalledWith(
      '/api/health',
      expect.objectContaining({ cache: 'no-store' }),
    );
    expect(await recoverFromVersionSkew(GONE, reload)).toBe(false);
    jest.advanceTimersByTime(4 * 60_000);
    expect(await recoverFromVersionSkew(GONE, reload)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(60_000);
    expect(await recoverFromVersionSkew(GONE, reload)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('does not load again when the tab cannot remember it, has no connection, or for another error', async () => {
    const reload = jest.fn();
    const closed = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('closed');
    });
    expect(await recoverFromVersionSkew(GONE, reload)).toBe(false);
    closed.mockRestore();
    const offline = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await recoverFromVersionSkew(GONE, reload)).toBe(false);
    offline.mockRestore();
    expect(await recoverFromVersionSkew(new Error('boom'), reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(health).not.toHaveBeenCalled();
  });

  it('stays while the server does not answer, and may still load once it does', async () => {
    const reload = jest.fn();
    health.mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new TypeError('Failed'));
    expect(await recoverFromVersionSkew(GONE, reload)).toBe(false);
    expect(await recoverFromVersionSkew(GONE, reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(await recoverFromVersionSkew(GONE, reload)).toBe(true);
  });

  it('gives the health check up after five seconds', async () => {
    jest.useFakeTimers();
    health.mockImplementation(
      (_url, { signal }: { signal: AbortSignal }) =>
        new Promise((_answer, refuse) =>
          signal.addEventListener('abort', () => refuse(new Error('aborted'))),
        ),
    );
    const reload = jest.fn();
    const recovering = recoverFromVersionSkew(GONE, reload);
    await jest.advanceTimersByTimeAsync(5_000);
    expect(await recovering).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('leaves the page alone when the person went on meanwhile', async () => {
    const reload = jest.fn();
    expect(await recoverFromVersionSkew(GONE, reload, () => false)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(await recoverFromVersionSkew(GONE, reload)).toBe(true);
  });
});

describe('a write waiting on the page', () => {
  it('reaches core before the reload', async () => {
    let answered: () => void = () => undefined;
    const send = jest.fn(() => trackWork(new Promise<void>((resolve) => (answered = resolve))));
    const release = holdsWork(send);
    const reload = jest.fn();
    const loading = reloadSafely(reload);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(reload).not.toHaveBeenCalled();
    answered();
    expect(await loading).toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
    release();
  });

  it('keeps the page when it failed, also before the server answered the health check', async () => {
    const reload = jest.fn();
    let answer: (value: { ok: boolean }) => void = () => undefined;
    health.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const loading = reloadSafely(reload);
    const failed = Promise.reject(new Error('409'));
    trackWork(failed);
    await failed.catch(() => undefined);
    answer({ ok: true });
    expect(await loading).toBe('work');
    expect(reload).not.toHaveBeenCalled();
    // Said once: the next one is not held by it
    expect(await reloadSafely(reload)).toBeNull();
  });

  it('keeps the page when core does not answer it in time', async () => {
    jest.useFakeTimers();
    const reload = jest.fn();
    let answered: () => void = () => undefined;
    trackWork(new Promise<void>((resolve) => (answered = resolve)));
    const loading = reloadSafely(reload);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(await loading).toBe('work');
    expect(reload).not.toHaveBeenCalled();
    answered();
  });
});
