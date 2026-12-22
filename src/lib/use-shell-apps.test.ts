import { act, renderHook } from '@testing-library/react';
import { shellApi } from '@/lib/api/shell';
import {
  forgetShellApps,
  readShellApps,
  SHELL_FAILURE_TTL_MS,
  SHELL_TTL_MS,
  useShellApps,
} from '@/lib/use-shell-apps';

jest.mock('@/lib/api/shell', () => ({ shellApi: { get: jest.fn() } }));

const get = shellApi.get as jest.Mock;
const ANSWER = {
  apps: [{ id: 'admin', name: 'Yönetim', url: 'https://admin.yildizskylab.com' }],
  profilePicture: null,
};

describe('readShellApps', () => {
  beforeEach(() => {
    get.mockReset();
    forgetShellApps();
  });

  it('asks core once a minute per person, and again after', async () => {
    get.mockResolvedValue(ANSWER);
    const at = Date.now();
    await expect(readShellApps('u1', at)).resolves.toEqual({
      apps: ANSWER.apps,
      incomplete: false,
    });
    await readShellApps('u1', at + SHELL_TTL_MS - 1);
    expect(get).toHaveBeenCalledTimes(1);
    await readShellApps('u2', at + 1);
    expect(get).toHaveBeenCalledTimes(2);
    await readShellApps('u1', at + SHELL_TTL_MS);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('shares one question among the sidebars drawn at once', async () => {
    get.mockResolvedValue(ANSWER);
    await Promise.all([readShellApps('u1'), readShellApps('u1'), readShellApps('u1')]);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('answers null when core refuses, fails or answers something else, and asks again soon', async () => {
    get.mockRejectedValueOnce(new Error('HTTP 404'));
    const at = Date.now();
    await expect(readShellApps('u1', at)).resolves.toBeNull();
    await readShellApps('u1', Date.now() + 1);
    expect(get).toHaveBeenCalledTimes(1);
    get.mockResolvedValueOnce({ title: 'bozuk' });
    await expect(readShellApps('u1', Date.now() + SHELL_FAILURE_TTL_MS + 1)).resolves.toBeNull();
    expect(get).toHaveBeenCalledTimes(2);
  });
});

describe('useShellApps', () => {
  const [ADMIN] = ANSWER.apps;
  const NOTIFY = { id: 'notify', name: 'Notify', url: 'https://notify.yildizskylab.com' };
  const names = (apps: { id: string }[] | null) => apps?.map((app) => app.id) ?? null;
  const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

  beforeEach(() => {
    jest.useFakeTimers();
    get.mockReset();
    forgetShellApps();
  });
  afterEach(() => jest.useRealTimers());

  it('asks again until core answers, then stops', async () => {
    get.mockRejectedValueOnce(new Error('timeout')).mockRejectedValueOnce(new Error('HTTP 503'));
    get.mockResolvedValue(ANSWER);
    const { result } = renderHook(() => useShellApps('u1'));
    await wait(0);
    expect(result.current).toBeNull();
    await wait(SHELL_FAILURE_TTL_MS);
    expect(get).toHaveBeenCalledTimes(2);
    expect(result.current).toBeNull();
    // The second failure in a row waits twice as long
    await wait(SHELL_FAILURE_TTL_MS);
    expect(get).toHaveBeenCalledTimes(2);
    await wait(SHELL_FAILURE_TTL_MS);
    expect(names(result.current)).toEqual(['admin']);
    await wait(10 * SHELL_TTL_MS);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('waits a minute at most between failures in a row', async () => {
    get.mockRejectedValue(new Error('timeout'));
    renderHook(() => useShellApps('u1'));
    await wait(0);
    for (const seconds of [10, 20, 40, 60, 60]) {
      const asked = get.mock.calls.length;
      await wait(seconds * 1000 - 1);
      expect(get).toHaveBeenCalledTimes(asked);
      await wait(1);
      expect(get).toHaveBeenCalledTimes(asked + 1);
    }
  });

  it('does not ask while the tab is hidden, and asks once it is shown', async () => {
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    get.mockRejectedValueOnce(new Error('timeout'));
    get.mockResolvedValue(ANSWER);
    const { result } = renderHook(() => useShellApps('u1'));
    await wait(10 * SHELL_TTL_MS);
    expect(get).toHaveBeenCalledTimes(1);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await wait(0);
    expect(names(result.current)).toEqual(['admin']);
    hidden.mockRestore();
  });

  it('shows an answer another part of the page asked for', async () => {
    get.mockRejectedValueOnce(new Error('timeout'));
    const { result } = renderHook(() => useShellApps('u1'));
    await wait(0);
    get.mockResolvedValue(ANSWER);
    forgetShellApps();
    await act(() => readShellApps('u1'));
    expect(names(result.current)).toEqual(['admin']);
  });

  it('shows an incomplete answer and asks again for the rest', async () => {
    get.mockResolvedValueOnce({ apps: [ADMIN], incomplete: true });
    get.mockResolvedValue({ apps: [ADMIN, NOTIFY] });
    const { result } = renderHook(() => useShellApps('u1'));
    await wait(0);
    expect(names(result.current)).toEqual(['admin']);
    await wait(SHELL_FAILURE_TTL_MS);
    expect(names(result.current)).toEqual(['admin', 'notify']);
  });

  it('takes no app away on an incomplete answer, and the one that is gone on a whole one', async () => {
    get.mockResolvedValueOnce({ apps: [ADMIN, NOTIFY] });
    const { result } = renderHook(() => useShellApps('u1'));
    await wait(0);
    const shown = result.current;
    for (const [answer, want] of [
      [{ apps: [ADMIN], incomplete: true }, ['admin', 'notify']],
      [{ apps: [ADMIN, NOTIFY] }, ['admin', 'notify']],
      [{ apps: [ADMIN] }, ['admin']],
    ] as const) {
      if (want.length === 2) expect(result.current).toBe(shown);
      get.mockResolvedValueOnce(answer);
      forgetShellApps();
      await act(() => readShellApps('u1'));
      expect(names(result.current)).toEqual(want);
    }
  });

  it('stops asking once it is off the page', async () => {
    get.mockRejectedValue(new Error('timeout'));
    const { unmount } = renderHook(() => useShellApps('u1'));
    await wait(0);
    unmount();
    await wait(10 * SHELL_FAILURE_TTL_MS);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
