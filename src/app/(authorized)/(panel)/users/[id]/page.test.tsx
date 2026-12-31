import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import UserDetailPage from '@/app/(authorized)/(panel)/users/[id]/page';
import { ProblemError } from '@/lib/api/core';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ticketsApi } from '@/lib/api/tickets';
import { identityApi } from '@/lib/api/identity';
import { userAccountApi } from '@/lib/api/user-account';
import { useAuth } from '@/context/AuthContext';
import {
  clubMembershipsCore,
  dayAt,
  LAST_YEAR,
  membership,
  THIS_YEAR,
} from '@/test/club-memberships';
import { formatDay } from '@/lib/subject-requests';

// The open tab comes from ?tab=; a test opens one by setting mockTab
let mockTab: string | null = null;
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }),
  useSearchParams: () => new URLSearchParams(mockTab ? `tab=${mockTab}` : ''),
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn() },
}));

/** core's `can` for an ADMIN/YK member, a DK member (reads only) and a plain reader. */
const ADMIN_CAN = {
  'user.read': true,
  'user.readFull': true,
  'user.write': true,
  'group.write': true,
};
const DK_CAN = {
  'user.read': true,
  'user.readFull': true,
  'user.write': false,
  'group.write': false,
};
const READER_CAN = { 'user.read': true };

beforeEach(() => {
  mockTab = null;
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: ADMIN_CAN });
});

// The card's Hesap ve güvenlik section reads the Keycloak account on its own (core docs/user-accounts.md):
// a read that answers keeps its load error (an alert) out of the card's other sections.
jest.mock('@/lib/api/user-account', () => ({
  ...jest.requireActual('@/lib/api/user-account'),
  userAccountApi: {
    clearLockout: jest.fn(),
    get: jest.fn().mockResolvedValue({
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      status: 'active',
      enabled: true,
      ytuVerified: false,
      requiredActions: [],
      credentials: [],
      identityProviders: [],
      sessions: [],
      lockout: { locked: false, failures: 0 },
      logins: null,
      can: { manage: false, reason: 'forbidden' },
    }),
  },
}));

jest.mock('@/lib/api/tickets', () => ({
  ...jest.requireActual('@/lib/api/tickets'),
  ticketsApi: { search: jest.fn().mockResolvedValue([]) },
}));

jest.mock('@/lib/api/identity', () => ({
  identityApi: {
    getUser: jest.fn(),
    listGroups: jest.fn(),
    listClientRoles: jest.fn(),
    addMember: jest.fn(),
    memberCheck: jest.fn(),
    logoutUser: jest.fn(),
    removeExtraRole: jest.fn(),
    updateUser: jest.fn(),
    personAudit: jest.fn(),
  },
}));

describe('User detail page', () => {
  it('renders a GET /v1/users/{id} body that omits empty slices and privileged-only fields', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'yk',
        username: 'yk',
        email: 'yk@example.com',
        firstName: 'Y',
        lastName: 'K',
        roles: [],
        groups: ['/UYELER/YK'],
      },
    });
    (identityApi.getUser as jest.Mock).mockResolvedValue({
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
    });
    mockTab = 'gruplar';
    render(<UserDetailPage />);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument(),
    );
    expect(screen.getByText('Grup yok')).toBeInTheDocument();
    expect(screen.getByText('Gruptan gelen rol yok')).toBeInTheDocument();
    expect(screen.queryByText(/^Kişiye verilmiş rol:/)).not.toBeInTheDocument();
    expect(screen.queryByText('Beklenmeyen bir hata oluştu')).not.toBeInTheDocument();
  });

  it('opens the person’s Tickets for who reads Tickets, and hides the tab from anyone else', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: DK_CAN,
      otherTeams: { can: { 'ticket.read': true } },
    });
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'dk',
        username: 'dk',
        email: 'dk@example.com',
        roles: [],
        groups: ['/UYELER/DK'],
      },
    });
    (identityApi.getUser as jest.Mock).mockResolvedValue({
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
    });
    mockTab = 'biletler';
    const { unmount } = render(<UserDetailPage />);
    expect(await screen.findByText('Okuyabildiğin etkinliklerde bileti yok.')).toBeInTheDocument();
    expect(ticketsApi.search).toHaveBeenCalledWith({
      userId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    });
    expect(ticketsApi.search).toHaveBeenCalledWith({ email: 'ada@example.com' });
    unmount();
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: READER_CAN });
    render(<UserDetailPage />);
    await screen.findByRole('heading', { name: 'Ada Lovelace' });
    expect(screen.queryByRole('link', { name: 'Biletler' })).toBeNull();
  });

  it('keeps users:read cards read-only', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: READER_CAN });
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'reader',
        username: 'reader',
        email: 'reader@example.com',
        firstName: 'Read',
        lastName: 'Only',
        roles: ['users:read'],
        groups: ['/SERVICES/FORMS'],
      },
    });
    (identityApi.getUser as jest.Mock).mockResolvedValue({
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
    });
    render(<UserDetailPage />);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument(),
    );
    expect(screen.queryByRole('button', { name: 'Grup ekle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rol ekle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Oturumları kapat/ })).not.toBeInTheDocument();
  });
});

describe('User detail roles and readers', () => {
  const card = {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Lovelace',
    phone: '5551112233',
    extraRoles: [{ clientId: 'forms', role: 'forms:admin' }],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockTab = 'gruplar';
    (identityApi.getUser as jest.Mock).mockResolvedValue(card);
  });

  it('offers no way to give a person a role directly, and keeps removing one', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: ADMIN_CAN });
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
    render(<UserDetailPage />);
    expect(await screen.findByRole('button', { name: 'Kaldır' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grup ekle' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rol ekle' })).not.toBeInTheDocument();
    expect(screen.getByText(/^Kişiye verilmiş rol:/)).toBeInTheDocument();
    expect(identityApi.listClientRoles).not.toHaveBeenCalled();
  });

  it('shows a DK member the full card without a write button', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: DK_CAN });
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'dk', groups: ['/UYELER/DK'] } });
    mockTab = null;
    render(<UserDetailPage />);
    expect(await screen.findByText('5551112233')).toBeInTheDocument();
    expect(screen.getByText('Forms: forms:admin')).toBeInTheDocument();
    for (const name of [
      'Kaydet',
      'Düzenle',
      'Grup ekle',
      'Rol ekle',
      'Kaldır',
      /Oturumları kapat/,
    ]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('shows a DK member the card without a write button when the capabilities cannot be read', async () => {
    (capabilitiesApi.get as jest.Mock).mockRejectedValue(new TypeError('Failed to fetch'));
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'dk', groups: ['/UYELER/DK'] } });
    mockTab = null;
    render(<UserDetailPage />);
    expect(await screen.findByText('5551112233')).toBeInTheDocument();
    for (const name of [
      'Kaydet',
      'Düzenle',
      'Grup ekle',
      'Rol ekle',
      'Kaldır',
      /Oturumları kapat/,
    ]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it.each([
    ['YK', 'a privileged person', 'privileged_target', { logout: 0, remove: 0 }],
    ['YK', 'a service account', 'service_account', { logout: 1, remove: 0 }],
    ['YK', 'their own card', 'own_account', { logout: 1, remove: 1 }],
    ['YK', 'a member', undefined, { logout: 1, remove: 1 }],
    ['ADMIN', 'a service account', 'service_account', { logout: 1, remove: 1 }],
  ])('offers %s what core lets them do to %s', async (root, _who, reason, offered) => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: ADMIN_CAN });
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'me', groups: [root === 'ADMIN' ? '/ADMIN' : '/UYELER/YK'] },
    });
    const active = await userAccountApi.get(card.id);
    let answer: (account: unknown) => void = () => {};
    (userAccountApi.get as jest.Mock).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<UserDetailPage />);
    await screen.findByRole('button', { name: 'Grup ekle' });
    const shown = () => ({
      logout: screen.queryAllByRole('button', { name: /Oturumları kapat/ }).length,
      remove: screen.queryAllByRole('button', { name: 'Kaldır' }).length,
    });
    // Not shown and then taken away
    expect(shown()).toEqual({ logout: 0, remove: 0 });
    await act(async () => answer({ ...active, can: { manage: !reason, reason } }));
    expect(shown()).toEqual(offered);
    // The role itself stays in sight
    expect(screen.getByText(/^Kişiye verilmiş rol:/)).toBeInTheDocument();
  });

  it('keeps both commands when the account cannot be read', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: ADMIN_CAN });
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
    (userAccountApi.get as jest.Mock).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<UserDetailPage />);
    expect(await screen.findByRole('button', { name: /Oturumları kapat/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kaldır' })).toBeInTheDocument();
  });

  it('falls back to the group rule when the capabilities cannot be read', async () => {
    (capabilitiesApi.get as jest.Mock).mockRejectedValue(new TypeError('Failed to fetch'));
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
    render(<UserDetailPage />);
    expect(await screen.findByRole('button', { name: 'Kaldır' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Oturumları kapat/ })).toBeInTheDocument();
  });
});

describe('User detail feedback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTab = 'gruplar';
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'yk',
        username: 'yk',
        email: 'yk@example.com',
        firstName: 'Y',
        lastName: 'K',
        roles: [],
        groups: ['/UYELER/YK'],
      },
    });
    (identityApi.getUser as jest.Mock).mockResolvedValue({
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
      extraRoles: [{ clientId: 'forms', role: 'forms:admin' }],
    });
    (identityApi.listGroups as jest.Mock).mockResolvedValue([
      { id: 'g1', name: 'GECEKODU', path: '/UYELER/ORGANIZASYON/GECEKODU' },
    ]);
    (identityApi.memberCheck as jest.Mock).mockResolvedValue({
      privileged: false,
      ytuLinked: false,
      warnings: [],
    });
  });

  it('says the sessions were closed', async () => {
    const user = userEvent.setup();
    (identityApi.logoutUser as jest.Mock).mockResolvedValue(undefined);
    render(<UserDetailPage />);
    await user.click(await screen.findByRole('button', { name: /Oturumları kapat/ }));
    const confirm = await screen.findByRole('alertdialog', {
      name: 'Ada Lovelace için bütün oturumlar kapatılsın mı?',
    });
    expect(identityApi.logoutUser).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Oturumları kapat' }));
    expect(await screen.findByText('Oturumlar kapatıldı')).toBeInTheDocument();
  });

  it('shows a refused session close inside its dialog, not as the unexpected error', async () => {
    const user = userEvent.setup();
    (identityApi.logoutUser as jest.Mock).mockRejectedValue(
      new ProblemError(403, 'Forbidden', { detail: 'missing role' }),
    );
    render(<UserDetailPage />);
    await user.click(await screen.findByRole('button', { name: /Oturumları kapat/ }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Oturumları kapat' }));
    expect(await within(confirm).findByRole('alert')).toHaveTextContent(
      'Bu işlem için yetkin yok.',
    );
    expect(confirm).not.toHaveTextContent(/Forbidden|missing role/);
    // The card stays behind the open dialog
    expect(screen.getByRole('heading', { name: 'Ada Lovelace', hidden: true })).toBeInTheDocument();
  });

  it('says a role was removed, and shows a refused one inside its dialog', async () => {
    const user = userEvent.setup();
    (identityApi.removeExtraRole as jest.Mock)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ProblemError(403, 'Forbidden', { detail: 'missing role' }));
    render(<UserDetailPage />);
    await user.click(await screen.findByRole('button', { name: 'Kaldır' }));
    const confirm = await screen.findByRole('alertdialog', {
      name: 'Forms: forms:admin rolü Ada Lovelace kişisinden kaldırılsın mı?',
    });
    await user.click(within(confirm).getByRole('button', { name: 'Rolü kaldır' }));
    expect(await screen.findByText('Rol kaldırıldı')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await user.click(await screen.findByRole('button', { name: 'Kaldır' }));
    const again = await screen.findByRole('alertdialog');
    await user.click(within(again).getByRole('button', { name: 'Rolü kaldır' }));
    expect(await within(again).findByRole('alert')).toHaveTextContent('Bu işlem için yetkin yok.');
  });

  it('shows an add-group error inside the open picker and says a success', async () => {
    const user = userEvent.setup();
    (identityApi.addMember as jest.Mock)
      .mockRejectedValueOnce(new ProblemError(403, 'Forbidden', { detail: 'missing role' }))
      .mockResolvedValueOnce(undefined);
    render(<UserDetailPage />);
    await user.click(await screen.findByRole('button', { name: 'Grup ekle' }));
    const dialog = await screen.findByRole('dialog', { name: 'Grup ekle' });
    await user.click(
      await within(dialog).findByRole('button', { name: '/UYELER/ORGANIZASYON/GECEKODU' }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Bu işlem için yetkin yok.');
    await user.click(within(dialog).getByRole('button', { name: '/UYELER/ORGANIZASYON/GECEKODU' }));
    expect(await screen.findByText('Gruba eklendi')).toBeInTheDocument();
  });

  describe('adding to a group as an account not verified with YTÜ', () => {
    beforeEach(() => {
      (identityApi.listGroups as jest.Mock).mockResolvedValue([
        { id: 'g-yk', name: 'YK', path: '/UYELER/YK' },
      ]);
      (identityApi.addMember as jest.Mock).mockResolvedValue(undefined);
    });

    async function pickYk() {
      const user = userEvent.setup();
      render(<UserDetailPage />);
      await user.click(await screen.findByRole('button', { name: 'Grup ekle' }));
      const drawer = await screen.findByRole('dialog', { name: 'Grup ekle' });
      await user.click(await within(drawer).findByRole('button', { name: '/UYELER/YK' }));
      return user;
    }

    it('warns before a Privileged group, and adds once confirmed', async () => {
      (identityApi.memberCheck as jest.Mock).mockResolvedValue({
        privileged: true,
        ytuLinked: false,
        warnings: ['not_ytu_verified'],
      });
      const user = await pickYk();
      const warning = await screen.findByRole('alertdialog', {
        name: 'Ada Lovelace YK grubuna eklensin mi?',
      });
      expect(identityApi.memberCheck).toHaveBeenCalledWith(
        'g-yk',
        'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      );
      expect(warning).toHaveTextContent(
        'Bu hesap YTÜ hesabıyla doğrulanmamış. Yönetim yetkisi vermeden önce e-posta adresinin (ada@example.com) bu kişiye ait olduğunu kontrol et.',
      );
      expect(identityApi.addMember).not.toHaveBeenCalled();
      await user.click(within(warning).getByRole('button', { name: 'Gruba ekle' }));
      await waitFor(() =>
        expect(identityApi.addMember).toHaveBeenCalledWith(
          'g-yk',
          'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          { unverifiedAck: true },
        ),
      );
      expect(await screen.findByText('Gruba eklendi')).toBeInTheDocument();
    });

    it('drops the question of a check still running when the picker is closed', async () => {
      let answer: (check: unknown) => void = () => undefined;
      (identityApi.memberCheck as jest.Mock).mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      const user = await pickYk();
      await user.keyboard('{Escape}');
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Grup ekle' })).not.toBeInTheDocument(),
      );
      await act(async () => {
        answer({ privileged: true, ytuLinked: false, warnings: ['not_ytu_verified'] });
      });
      await user.click(screen.getByRole('button', { name: 'Grup ekle' }));
      expect(await screen.findByRole('dialog', { name: 'Grup ekle' })).toBeInTheDocument();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(identityApi.addMember).not.toHaveBeenCalled();
    });

    it('sends no second add after a quick close and reopen while the first is still sent', async () => {
      (identityApi.memberCheck as jest.Mock).mockResolvedValue({
        privileged: false,
        ytuLinked: true,
        warnings: [],
      });
      let finish: () => void = () => undefined;
      (identityApi.addMember as jest.Mock).mockReturnValueOnce(
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      );
      const user = await pickYk();
      await waitFor(() => expect(identityApi.addMember).toHaveBeenCalledTimes(1));
      await user.keyboard('{Escape}');
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Grup ekle' })).not.toBeInTheDocument(),
      );
      await user.click(screen.getByRole('button', { name: 'Grup ekle' }));
      const drawer = await screen.findByRole('dialog', { name: 'Grup ekle' });
      await user.click(await within(drawer).findByRole('button', { name: '/UYELER/YK' }));
      expect(identityApi.memberCheck).toHaveBeenCalledTimes(1);
      expect(identityApi.addMember).toHaveBeenCalledTimes(1);
      await act(async () => finish());
      expect(await screen.findByText('Gruba eklendi')).toBeInTheDocument();
      expect(identityApi.addMember).toHaveBeenCalledTimes(1);
    });

    it('lets the next opening pick at once when the picker closed during the check', async () => {
      let answer: (check: unknown) => void = () => undefined;
      (identityApi.memberCheck as jest.Mock)
        .mockReturnValueOnce(
          new Promise((resolve) => {
            answer = resolve;
          }),
        )
        .mockResolvedValue({ privileged: false, ytuLinked: true, warnings: [] });
      const user = await pickYk();
      await user.keyboard('{Escape}');
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Grup ekle' })).not.toBeInTheDocument(),
      );
      await user.click(screen.getByRole('button', { name: 'Grup ekle' }));
      const drawer = await screen.findByRole('dialog', { name: 'Grup ekle' });
      await user.click(await within(drawer).findByRole('button', { name: '/UYELER/YK' }));
      await waitFor(() => expect(identityApi.addMember).toHaveBeenCalledTimes(1));
      await act(async () => {
        answer({ privileged: true, ytuLinked: false, warnings: ['not_ytu_verified'] });
      });
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(identityApi.addMember).toHaveBeenCalledTimes(1);
    });

    it('says a refused add inside the question once confirmed', async () => {
      (identityApi.memberCheck as jest.Mock).mockResolvedValue({
        privileged: true,
        ytuLinked: false,
        warnings: ['not_ytu_verified'],
      });
      (identityApi.addMember as jest.Mock).mockRejectedValue(new Error('boom'));
      const user = await pickYk();
      const warning = await screen.findByRole('alertdialog', {
        name: 'Ada Lovelace YK grubuna eklensin mi?',
      });
      await user.click(within(warning).getByRole('button', { name: 'Gruba ekle' }));
      expect(await within(warning).findByRole('alert')).toHaveTextContent('Gruba eklenemedi');
    });

    it('adds without a question when core gives no warning', async () => {
      await pickYk();
      await waitFor(() =>
        expect(identityApi.addMember).toHaveBeenCalledWith(
          'g-yk',
          'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        ),
      );
      expect(identityApi.memberCheck).toHaveBeenCalled();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    it('still adds, without a warning, when the check cannot be read', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      (identityApi.memberCheck as jest.Mock).mockRejectedValue(new TypeError('Failed to fetch'));
      await pickYk();
      await waitFor(() =>
        expect(identityApi.addMember).toHaveBeenCalledWith(
          'g-yk',
          'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        ),
      );
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(await screen.findByText('Gruba eklendi')).toBeInTheDocument();
      warn.mockRestore();
    });
  });
});

describe('User detail profile save', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: ADMIN_CAN });
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
    (identityApi.getUser as jest.Mock).mockResolvedValue({
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
      department: 'Bilgisayar',
    });
  });

  it('keeps the form and what was typed when core refuses the save, the reason at Kaydet', async () => {
    const user = userEvent.setup();
    (identityApi.updateUser as jest.Mock).mockRejectedValue(
      new ProblemError(403, 'Forbidden', { detail: 'Forbidden' }),
    );
    render(<UserDetailPage />);
    await user.click(await screen.findByRole('button', { name: 'Düzenle' }));
    const department = screen.getByLabelText('Bölüm');
    await user.clear(department);
    await user.type(department, 'Elektrik');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));

    const said = await screen.findByRole('alert');
    expect(said.closest('form')).not.toBeNull();
    expect(screen.getByLabelText('Bölüm')).toHaveValue('Elektrik');
    expect(identityApi.getUser).toHaveBeenCalledTimes(1);
  });

  it('closes the form once the save goes through', async () => {
    const user = userEvent.setup();
    (identityApi.updateUser as jest.Mock).mockResolvedValue({});
    render(<UserDetailPage />);
    await user.click(await screen.findByRole('button', { name: 'Düzenle' }));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByLabelText('Bölüm')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('offers a retry when the card cannot be read', async () => {
    const user = userEvent.setup();
    (identityApi.getUser as jest.Mock)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({
        id: 'x',
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'Lovelace',
      });
    render(<UserDetailPage />);
    await user.click(await screen.findByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByRole('heading', { name: 'Ada Lovelace' })).toBeInTheDocument();
  });
});

describe('User detail tabs', () => {
  const managed = {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    status: 'active',
    username: 'ada',
    enabled: true,
    ytuVerified: false,
    requiredActions: [],
    credentials: [],
    identityProviders: [],
    sessions: [{ start: '2026-11-30T08:00:00Z', lastAccess: '2026-11-30T09:00:00Z', clients: [] }],
    lockout: { locked: true, failures: 4 },
    logins: { last: '2026-11-30T08:00:00Z', events: [] },
    can: { manage: true },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
    (identityApi.getUser as jest.Mock).mockResolvedValue({
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
    });
  });

  it('puts the lock on Genel and the account commands in one menu', async () => {
    (userAccountApi.get as jest.Mock).mockResolvedValueOnce(managed);
    const user = userEvent.setup();
    render(<UserDetailPage />);
    expect(await screen.findByText('Hesap geçici kilitli')).toBeInTheDocument();
    expect(screen.getByText('4 hatalı oturum açma denemesi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kilidi aç' })).toBeInTheDocument();
    // Locked: the status beside the name says so, not "Oturum açabilir"
    expect(screen.getByText('Geçici kilitli')).toBeInTheDocument();
    expect(screen.queryByText('Oturum açabilir')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
    for (const name of ['Parola sıfırlama e-postası', 'Geçici parola', 'Devre dışı bırak']) {
      expect(await screen.findByRole('menuitem', { name })).toBeInTheDocument();
    }
  });

  it('says a refused unlock under the command bar, above the tabs', async () => {
    (userAccountApi.get as jest.Mock).mockResolvedValueOnce(managed);
    (userAccountApi.clearLockout as jest.Mock).mockRejectedValueOnce(new Error('boom'));
    const user = userEvent.setup();
    render(<UserDetailPage />);
    await user.click(await screen.findByRole('button', { name: 'Kilidi aç' }));
    const said = await screen.findByRole('alert');
    expect(said).toHaveTextContent('Kilit açılamadı');
    const tabs = screen.getByRole('navigation', { name: 'Kişi' });
    expect(said.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('names Oturum geçmişi while the account is still read', async () => {
    (userAccountApi.get as jest.Mock).mockReturnValueOnce(new Promise(() => undefined));
    mockTab = 'girisler';
    render(<UserDetailPage />);
    expect(await screen.findByRole('heading', { name: 'Oturum geçmişi' })).toBeInTheDocument();
    expect(screen.getByText('Yükleniyor…')).toBeInTheDocument();
  });

  it('opens Hesap ve güvenlik and Oturum geçmişi from ?tab=', async () => {
    (userAccountApi.get as jest.Mock).mockResolvedValueOnce(managed);
    mockTab = 'hesap';
    const { unmount } = render(<UserDetailPage />);
    expect(await screen.findByText('Kimlik bilgileri')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hesap ve güvenlik' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.queryByText('Profil')).not.toBeInTheDocument();
    unmount();
    (userAccountApi.get as jest.Mock).mockResolvedValueOnce(managed);
    mockTab = 'girisler';
    render(<UserDetailPage />);
    expect(await screen.findByRole('heading', { name: /Açık oturumlar/ })).toBeInTheDocument();
    expect(screen.getByText('Son 30 günde yok')).toBeInTheDocument();
  });

  it('opens Genel for an account tab the reader may not see', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: READER_CAN });
    mockTab = 'hesap';
    render(<UserDetailPage />);
    expect(await screen.findByText('Profil')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Hesap ve güvenlik' })).not.toBeInTheDocument();
    expect(userAccountApi.get).not.toHaveBeenCalled();
    expect(screen.queryByText(/Oturum aç(abilir|amaz)|Geçici kilitli/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Diğer eylemler' })).not.toBeInTheDocument();
  });

  it('opens Genel when Düzenle is pressed on another tab', async () => {
    mockTab = 'gruplar';
    const user = userEvent.setup();
    render(<UserDetailPage />);
    await user.click(await screen.findByRole('button', { name: 'Düzenle' }));
    expect(mockPush).toHaveBeenCalledWith('/users/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
  });
});

describe('Yetki geçmişi', () => {
  const AUDIT_CAN = { ...ADMIN_CAN, 'audit.read': true };
  const rows = [
    {
      id: 'r2',
      occurredAt: '2026-12-20T09:00:00Z',
      action: 'user.roles',
      outcome: 'pending',
      actor: { id: 'u2', displayName: 'Bora Örnek', basis: 'privileged' },
      before: { roles: ['x:okur'] },
    },
    {
      id: 'r1',
      occurredAt: '2026-12-10T09:00:00Z',
      action: 'person.freeze',
      outcome: 'ok',
      actor: { id: 'u3', displayName: 'Cem Örnek', basis: 'console' },
      via: 'console',
    },
  ];
  const audit = identityApi.personAudit as jest.Mock;

  beforeEach(() => {
    audit.mockReset();
    audit.mockResolvedValue({ items: rows, next: null });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: AUDIT_CAN });
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'yk',
        username: 'yk',
        email: 'yk@example.com',
        roles: [],
        groups: ['/UYELER/YK'],
      },
    });
    (identityApi.getUser as jest.Mock).mockResolvedValue({
      id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
      extraRoles: [{ clientId: 'x', role: 'okur' }],
    });
    mockTab = 'gruplar';
  });

  it('says what changed, who did it and from where, an unknown outcome and action too', async () => {
    render(<UserDetailPage />);
    expect(await screen.findByRole('heading', { name: 'Yetki geçmişi' })).toBeInTheDocument();
    expect(screen.getByText('Rol alındı').closest('[role=row]')).toHaveTextContent('x: okur');
    expect(screen.getByText('Bora Örnek')).toBeInTheDocument();
    expect(screen.getAllByText(/Sonucu bilinmiyor/).length).toBeGreaterThan(0);
    expect(screen.getByText('Başka bir değişiklik')).toBeInTheDocument();
    expect(screen.queryByText(/person\.freeze/)).not.toBeInTheDocument();
    expect(screen.getByText('Cem Örnek · Keycloak konsolu')).toBeInTheDocument();
  });

  it('is there only on core’s audit.read', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: ADMIN_CAN });
    render(<UserDetailPage />);
    expect(await screen.findByText('Gruptan gelen rol yok')).toBeInTheDocument();
    expect(audit).not.toHaveBeenCalled();
    expect(screen.queryByText('Yetki geçmişi')).not.toBeInTheDocument();
  });

  it.each([403, 404])('is not drawn when core answers %s', async (status) => {
    audit.mockRejectedValue(new ProblemError(status, 'x'));
    render(<UserDetailPage />);
    await waitFor(() => expect(audit).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.getByText('Gruptan gelen rol yok')).toBeInTheDocument();
    expect(screen.queryByText('Yetki geçmişi')).not.toBeInTheDocument();
  });

  it('reads older rows and narrows the time', async () => {
    const user = userEvent.setup();
    audit.mockResolvedValueOnce({ items: [rows[0]], next: 'c1' });
    audit.mockRejectedValueOnce(new ProblemError(500, 'x'));
    audit.mockResolvedValueOnce({ items: [rows[1]], next: null });
    render(<UserDetailPage />);
    await user.click(await screen.findByRole('button', { name: 'Daha eski kayıtlar' }));
    // A page that could not be read keeps the rows and can be asked for again
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Rol alındı')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Daha eski kayıtlar' }));
    expect(await screen.findByText('Başka bir değişiklik')).toBeInTheDocument();
    expect(audit).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ cursor: 'c1', actions: expect.arrayContaining(['user.roles']) }),
    );
    expect(screen.queryByRole('button', { name: 'Daha eski kayıtlar' })).not.toBeInTheDocument();
    // While another period is read there is no older page to ask for
    let answer: (page: unknown) => void = () => undefined;
    audit.mockResolvedValueOnce({ items: [rows[0]], next: 'c2' });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Süre' }), 'Son 90 gün');
    expect(await screen.findByRole('button', { name: 'Daha eski kayıtlar' })).toBeInTheDocument();
    audit.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Süre' }), 'Son 30 gün');
    expect(screen.queryByRole('button', { name: 'Daha eski kayıtlar' })).not.toBeInTheDocument();
    await act(async () => answer({ items: [], next: null }));
    expect(await screen.findByText('Kayıt yok')).toBeInTheDocument();
    expect(audit).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ from: expect.stringMatching(/Z$/), cursor: undefined }),
    );
  });

  it('is read again after a role is taken, and says a record that could not be opened', async () => {
    const user = userEvent.setup();
    (identityApi.removeExtraRole as jest.Mock)
      .mockReset()
      .mockRejectedValueOnce(new ProblemError(503, 'x', { code: 'audit_unavailable' }))
      .mockResolvedValueOnce(undefined);
    render(<UserDetailPage />);
    await screen.findByRole('heading', { name: 'Yetki geçmişi' });
    const before = audit.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Kaldır' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Rolü kaldır' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'İşlem kaydı açılamadı; değişiklik yapılmadı. Biraz sonra tekrar dene.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Rolü kaldır' }));
    await waitFor(() => expect(audit.mock.calls.length).toBeGreaterThan(before));
  });
});

describe('Üyelik on the person card', () => {
  const ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const RECORDER = { ...ADMIN_CAN, 'membership.read': true, 'membership.record': true };
  const as = (can: Record<string, boolean>) =>
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can });
  const section = async () =>
    (await screen.findByRole('heading', { name: 'Üyelik' })).closest<HTMLElement>(
      '[data-slot="card"]',
    )!;
  const originalFetch = global.fetch;

  beforeAll(() => {
    // jsdom has no PointerEvent; base-ui's Radio sends one on a click
    if (!('PointerEvent' in window)) {
      Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
    }
  });
  beforeEach(() => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
    (identityApi.getUser as jest.Mock).mockResolvedValue({
      id: ID,
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
    });
    as(RECORDER);
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('shows each payment, the years before too, and what was cancelled', async () => {
    const core = clubMembershipsCore([THIS_YEAR, LAST_YEAR]);
    core.rows = [
      membership({ id: 'm2', userId: ID }),
      membership({ id: 'm1', userId: ID, state: 'cancelled' }),
      membership({
        id: 'm0',
        userId: ID,
        seasonId: LAST_YEAR.seasonId,
        amountKurus: 1500,
        method: 'transfer',
        receivedOn: dayAt(-300),
      }),
    ];
    render(<UserDetailPage />);
    const rows = await within(await section()).findAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      `2026–2027 yılıÜye${formatDay(dayAt(-3))} · 20 TL · Elden · parayı alan: Mert Ak`,
      `2026–2027 yılıİptal edildi${formatDay(dayAt(-3))} · 20 TL · Elden · parayı alan: Mert Ak`,
      `2025–2026 yılıÜyeydi${formatDay(dayAt(-300))} · 15 TL · Havale · parayı alan: Mert Ak`,
    ]);
    expect(screen.queryByRole('button', { name: 'Üye kaydet' })).toBeNull();
  });

  it('records this person, then says they are a member', async () => {
    const core = clubMembershipsCore();
    core.people = [{ id: ID, name: 'Ada Lovelace', email: 'a***@example.com', yearMember: false }];
    const user = userEvent.setup();
    render(<UserDetailPage />);
    const card = await section();
    expect(await within(card).findByText('Üye değil')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Üye kaydet' }));
    const box = await screen.findByRole('dialog', { name: 'Üye kaydet' });
    expect(within(box).getByText('Ada Lovelace')).toBeInTheDocument();
    expect(within(box).queryByRole('searchbox')).toBeNull();
    expect(within(box).queryByRole('button', { name: 'Kişiyi değiştir' })).toBeNull();
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    await user.click(within(box).getByRole('button', { name: 'Kaydet' }));
    expect(
      await screen.findByText(
        'Ada Lovelace kaydedildi (2026–2027 yılı) · 20 TL · parayı alan: Elif Kaya',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Üye kaydet' })).toBeNull());
    expect(core.sent()).toHaveLength(1);
    expect(core.sent()[0].body).toEqual({ seasonId: 's-now', userId: ID, method: 'cash' });
    expect(await within(card).findByText('Üye')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Üye kaydet' })).toBeNull();
    // The button is gone: focus stays on the card
    await waitFor(() => expect(screen.getByRole('group', { name: 'Üyelik' })).toHaveFocus());
  });

  it('says who recorded them meanwhile and writes nothing more', async () => {
    const core = clubMembershipsCore();
    const user = userEvent.setup();
    render(<UserDetailPage />);
    const card = await section();
    await user.click(await within(card).findByRole('button', { name: 'Üye kaydet' }));
    const box = await screen.findByRole('dialog', { name: 'Üye kaydet' });
    core.rows = [membership({ userId: ID, name: 'Ada Lovelace' })];
    await user.click(within(box).getByRole('radio', { name: 'Elden' }));
    await user.click(within(box).getByRole('button', { name: 'Kaydet' }));
    expect(await within(box).findByRole('alert')).toHaveTextContent('Ada Lovelace zaten üye');
    await user.click(within(box).getByRole('button', { name: 'Kapat' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await within(card).findByText('Üye')).toBeInTheDocument();
    expect(core.rows).toHaveLength(1);
  });

  it('shows a member whose payment is not on the account yet, and records no second one', async () => {
    const core = clubMembershipsCore();
    core.rows = [membership({ userId: ID, state: 'cancelled' })];
    core.linking = [ID];
    render(<UserDetailPage />);
    const rows = await within(await section()).findAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      '2026–2027 yılıÜyeKayıt hesabına bağlanıyor.',
      expect.stringContaining('İptal edildi'),
    ]);
    expect(screen.queryByText('Üye değil')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Üye kaydet' })).toBeNull();
  });

  it('only shows it to whoever may not record', async () => {
    as({ ...DK_CAN, 'membership.read': true, 'membership.record': false });
    clubMembershipsCore();
    render(<UserDetailPage />);
    expect(await within(await section()).findByText('Üye değil')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Üye kaydet' })).toBeNull();
  });

  it('says when no year is open', async () => {
    clubMembershipsCore([]);
    render(<UserDetailPage />);
    expect(await within(await section()).findByText('Üyelik yılı açılmadı')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Üye kaydet' })).toBeNull();
  });

  it('is not there without the permission, on an older core or with the memberships off', async () => {
    const core = clubMembershipsCore();
    as(ADMIN_CAN);
    const { unmount } = render(<UserDetailPage />);
    await screen.findByRole('heading', { name: 'Profil' });
    expect(screen.queryByRole('heading', { name: 'Üyelik' })).toBeNull();
    expect(core.calls).toHaveLength(0);
    unmount();
    core.off = true;
    as(RECORDER);
    render(<UserDetailPage />);
    await waitFor(() => expect(core.calls).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Üyelik' })).toBeNull());
  });
});
