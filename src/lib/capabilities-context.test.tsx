import { act, renderHook, waitFor } from '@testing-library/react';
import React, { type ReactNode } from 'react';
import { capabilitiesApi, type Capabilities } from '@/lib/api/capabilities';
import { SESSION_RENEWED_EVENT } from '@/lib/auth/session-renewal';
import {
  CapabilitiesProvider,
  useCapabilities,
  useCorrectPendingAccessRequests,
  useCorrectPendingReviewItems,
} from '@/lib/capabilities-context';
import { OPEN_REFRESH_INTERVAL_MS } from '@/lib/use-refresh-on-return';

jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn() },
}));

const get = capabilitiesApi.get as jest.Mock;

const MEMBER: Capabilities = { can: { 'event.create': false }, editableSites: [] };
const LEADER: Capabilities = {
  can: { 'event.create': false },
  teams: [{ team: 'WEBLAB', can: { 'event.create': true } }],
  editableSites: [],
};

function wrapper({ children }: { children: ReactNode }) {
  return <CapabilitiesProvider userId="user-1">{children}</CapabilitiesProvider>;
}

function renewToken() {
  act(() => {
    window.dispatchEvent(new Event(SESSION_RENEWED_EVENT));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('CapabilitiesProvider', () => {
  it('reads again when the token is renewed and shows a team joined meanwhile', async () => {
    get.mockResolvedValueOnce(MEMBER).mockResolvedValueOnce(LEADER);
    const { result } = renderHook(() => useCapabilities(), { wrapper });
    await waitFor(() => expect(result.current).toEqual({ status: 'ready', data: MEMBER }));

    renewToken();

    // The old answer stays on screen while the new one comes.
    expect(result.current.status).toBe('ready');
    await waitFor(() => expect(result.current).toEqual({ status: 'ready', data: LEADER }));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('keeps the answer when the new read fails: a failed read would open every gate', async () => {
    get.mockResolvedValueOnce(MEMBER).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => useCapabilities(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));

    renewToken();

    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(result.current).toEqual({ status: 'ready', data: MEMBER });
  });

  it('keeps the same answer object when nothing changed', async () => {
    get.mockResolvedValue(MEMBER);
    const { result } = renderHook(() => useCapabilities(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const before = result.current;

    renewToken();

    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(result.current).toBe(before);
  });

  it('reads again after the interval in a tab left open', async () => {
    jest.useFakeTimers();
    try {
      get.mockResolvedValueOnce(MEMBER).mockResolvedValueOnce(LEADER);
      const { result } = renderHook(() => useCapabilities(), { wrapper });
      await waitFor(() => expect(result.current).toEqual({ status: 'ready', data: MEMBER }));

      act(() => {
        jest.advanceTimersByTime(OPEN_REFRESH_INTERVAL_MS);
      });

      await waitFor(() => expect(result.current).toEqual({ status: 'ready', data: LEADER }));
      expect(get).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('follows the page’s count of review items, and stays null without an open review', async () => {
    const open = { id: 'r', closesAt: '2027-06-30T20:59:59Z', pendingItems: 5 };
    const useBoth = () => ({ state: useCapabilities(), correct: useCorrectPendingReviewItems() });
    for (const accessReview of [open, null]) {
      get.mockResolvedValue({ ...MEMBER, accessReview });
      const { result, unmount } = renderHook(useBoth, { wrapper });
      await waitFor(() => expect(result.current.state.status).toBe('ready'));
      act(() => result.current.correct(2));
      expect(result.current.state).toEqual({
        status: 'ready',
        data: { ...MEMBER, accessReview: accessReview && { ...open, pendingItems: 2 } },
      });
      unmount();
    }
  });

  describe('the count of waiting access requests', () => {
    const useBoth = () => ({
      state: useCapabilities(),
      correct: useCorrectPendingAccessRequests(),
    });

    it('follows the list without another read, until core answers again', async () => {
      get
        .mockResolvedValueOnce({ ...MEMBER, pendingAccessRequests: 3 })
        .mockResolvedValueOnce({ ...MEMBER, pendingAccessRequests: 4 });
      const { result } = renderHook(useBoth, { wrapper });
      await waitFor(() => expect(result.current.state.status).toBe('ready'));

      act(() => result.current.correct(2));
      expect(result.current.state).toEqual({
        status: 'ready',
        data: { ...MEMBER, pendingAccessRequests: 2 },
      });
      expect(get).toHaveBeenCalledTimes(1);

      renewToken();
      await waitFor(() =>
        expect(result.current.state).toEqual({
          status: 'ready',
          data: { ...MEMBER, pendingAccessRequests: 4 },
        }),
      );
    });

    it('stays absent while core leaves it out', async () => {
      get.mockResolvedValue(MEMBER);
      const { result } = renderHook(useBoth, { wrapper });
      await waitFor(() => expect(result.current.state.status).toBe('ready'));
      act(() => result.current.correct(2));
      expect(result.current.state).toEqual({ status: 'ready', data: MEMBER });
    });
  });
});
