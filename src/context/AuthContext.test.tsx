import { act, renderHook, waitFor } from '@testing-library/react';
import React, { type ReactNode } from 'react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { SESSION_RENEWED_EVENT } from '@/lib/auth/session-renewal';
import type { UserDto } from '@/types/api';

const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => '/dashboard',
}));

const MEMBER: UserDto = {
  id: 'user-1',
  username: 'ayse',
  email: 'ayse@example.test',
  firstName: 'Ayşe',
  lastName: 'Yılmaz',
  roles: [],
  groups: ['/UYELER'],
};
const LEADER: UserDto = { ...MEMBER, groups: ['/UYELER', '/UYELER/WEBLAB/LIDERLER'] };

/** What fetch resolves to, as far as AuthProvider reads it (jsdom has no Response). */
function answer(body: unknown, status = 200) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body });
}

function wrapper({ children }: { children: ReactNode }) {
  return <AuthProvider initialUser={MEMBER}>{children}</AuthProvider>;
}

function renewToken() {
  act(() => {
    window.dispatchEvent(new Event(SESSION_RENEWED_EVENT));
  });
}

const fetchMock = jest.fn();

beforeAll(() => {
  global.fetch = fetchMock as unknown as typeof fetch;
});

beforeEach(() => {
  fetchMock.mockReset();
  mockReplace.mockReset();
  window.sessionStorage.clear();
});

describe('AuthProvider', () => {
  it('reads the person again when the token is renewed, so the sidebar shows a group joined meanwhile', async () => {
    fetchMock
      .mockReturnValueOnce(answer({ authenticated: true, user: MEMBER }))
      .mockReturnValueOnce(answer({ authenticated: true, user: LEADER }));
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    renewToken();

    await waitFor(() => expect(result.current.user?.groups).toEqual(LEADER.groups));
    expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/me', { credentials: 'include' });
  });

  it('keeps the person shown when that read fails', async () => {
    fetchMock
      .mockReturnValueOnce(answer({ authenticated: true, user: MEMBER }))
      .mockReturnValueOnce(answer({ authenticated: false }, 401))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    renewToken();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    renewToken();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));

    expect(result.current.user).toEqual(MEMBER);
  });

  it.each([
    ['the network drops', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['the server answers 502', () => answer({}, 502)],
    ['Keycloak cannot be reached (503)', () => answer({ authenticated: false }, 503)],
  ])('stays on the page with the person the server named when %s', async (_name, me) => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockImplementationOnce(me);
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.error).not.toBeNull());

    expect(result.current.user).toEqual(MEMBER);
    expect(mockReplace).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  it('leaves for the login when the session is over, and comes back to this page', async () => {
    window.history.replaceState(null, '', '/events/e-1?bolum=ekip&q=ali');
    fetchMock.mockReturnValueOnce(answer({ authenticated: false }, 401));
    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        `/login?returnTo=${encodeURIComponent('/events/e-1?bolum=ekip')}`,
      ),
    );

    expect(result.current.user).toBeNull();
    window.history.replaceState(null, '', '/');
  });
});
