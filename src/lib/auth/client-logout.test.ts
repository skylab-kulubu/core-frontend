import { performClientLogout } from '@/lib/auth/client-logout';
import { eventDraftStorageKey } from '@/lib/event-draft';
import { uploadKey } from '@/lib/uploads/direct-upload';

describe('performClientLogout', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('clears client state and lands on the signed-out login screen', async () => {
    window.localStorage.setItem('auth_token', 'access');
    window.localStorage.setItem('user', 'cached-user');
    window.sessionStorage.setItem('auth_user', 'session-user');
    const request = jest.fn().mockResolvedValue({ ok: true } as Response);
    const navigate = jest.fn();

    await performClientLogout({ request, navigate });

    expect(request).toHaveBeenCalledWith('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    });
    expect(window.localStorage.getItem('auth_token')).toBeNull();
    expect(window.localStorage.getItem('user')).toBeNull();
    expect(window.sessionStorage.getItem('auth_user')).toBeNull();
    expect(navigate).toHaveBeenCalledWith('/login?logout=1');
  });

  it('leaves nothing a module wrote in the tab, only the panel’s unsaved work', async () => {
    const draft = eventDraftStorageKey('https://admin.example/events/new');
    const upload = uploadKey('club_file', new File(['x'], 'afis.png'));
    const store = window.sessionStorage;
    store.setItem('a-module.last-search', 'uye@example.com');
    store.setItem('skylab.admin.roster.e1', '{"query":"Ada"}');
    store.setItem('another-module', '1');
    store.setItem(draft, '{}');
    store.setItem(upload, 'u1');

    await performClientLogout({
      request: jest.fn().mockResolvedValue({ ok: true } as Response),
      navigate: jest.fn(),
    });

    expect(Object.keys(store).sort()).toEqual([draft, upload].sort());
  });

  it.each([
    [
      'the server refuses it',
      () => jest.fn().mockResolvedValue({ ok: false, status: 403 } as Response),
    ],
    [
      'the server cannot be reached',
      () => jest.fn().mockRejectedValue(new TypeError('fetch failed')),
    ],
  ])('says the sign-out failed when %s', async (_name, makeRequest) => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const navigate = jest.fn();

    await performClientLogout({ request: makeRequest(), navigate });

    expect(navigate).toHaveBeenCalledWith('/login?logout=failed');
    expect(navigate).not.toHaveBeenCalledWith('/login?logout=1');
  });
});
