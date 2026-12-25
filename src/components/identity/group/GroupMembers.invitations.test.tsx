import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { GroupMembers } from '@/components/identity/group/GroupMembers';
import { ProblemError } from '@/lib/api/core';
import { identityApi, type Person } from '@/lib/api/identity';
import { teamInvitationsApi, type TeamInvitation } from '@/lib/api/team-invitations';

let search = '';
const mockWorkspace = {
  id: 'g1',
  base: '/my-teams',
  group: { id: 'g1', name: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB' },
  members: [] as Person[],
  leaders: [],
  terms: [],
  isTeam: true,
  canWrite: false,
  memberWrite: true,
  canReadUsers: false,
  canReadAudit: false,
  reload: jest.fn(() => Promise.resolve()),
};

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  usePathname: () => '/my-teams/g1/members',
  useSearchParams: () => new URLSearchParams(search),
}));
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'lider', groups: ['/UYELER/ARGE/WEBLAB/LIDERLER'] } }),
}));
jest.mock('@/components/identity/group/GroupWorkspace', () => ({
  useGroupWorkspace: () => mockWorkspace,
}));
jest.mock('@/lib/api/identity', () => ({ identityApi: { memberCandidates: jest.fn() } }));
jest.mock('@/lib/api/team-invitations', () => ({
  teamInvitationsApi: {
    list: jest.fn(),
    create: jest.fn(),
    resend: jest.fn(),
    revoke: jest.fn(),
  },
}));

const list = teamInvitationsApi.list as jest.Mock;
const create = teamInvitationsApi.create as jest.Mock;
const resend = teamInvitationsApi.resend as jest.Mock;
const revoke = teamInvitationsApi.revoke as jest.Mock;
const candidates = identityApi.memberCandidates as jest.Mock;

const waiting = (id: string, over: Partial<TeamInvitation> = {}): TeamInvitation => ({
  id,
  email: `${id}***@example.com`,
  status: 'pending',
  inviterName: 'Ada Yılmaz',
  createdAt: '2026-12-20T09:00:00Z',
  expiresAt: '2027-01-03T20:59:59Z',
  mail: 'sent',
  canResend: true,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  search = '';
  mockWorkspace.memberWrite = true;
  mockWorkspace.members = [];
  list.mockResolvedValue([]);
  candidates.mockResolvedValue([]);
});

/** Opens the picker, types `text` and picks "E-postayla davet et". */
async function toInvite(user: ReturnType<typeof userEvent.setup>, text: string) {
  await screen.findByText('Davetler');
  await user.click(screen.getByRole('button', { name: 'Üye ekle' }));
  await user.type(screen.getByPlaceholderText('Ad veya tam e-posta'), text);
  await user.click(await screen.findByRole('button', { name: 'E-postayla davet et' }));
  return screen.findByRole('textbox', { name: 'E-posta' });
}

describe('E-postayla davet et', () => {
  it('invites the address typed in the search, and says only that the invitation went', async () => {
    const user = userEvent.setup();
    create.mockResolvedValue({ id: 'n', status: 'pending', expiresAt: '2027-01-06T20:59:59Z' });
    render(<GroupMembers />);
    const field = await toInvite(user, 'yeni@example.com');
    expect(field).toHaveValue('yeni@example.com');
    await user.click(screen.getByRole('button', { name: 'Davet gönder' }));
    expect(await screen.findByText('Davet gönderildi')).toBeInTheDocument();
    expect(create).toHaveBeenCalledWith('g1', 'yeni@example.com');
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  it('says an address already invited waits, not that a mail went', async () => {
    const user = userEvent.setup();
    list.mockResolvedValue([waiting('a')]);
    create.mockResolvedValue({ id: 'a', status: 'pending', expiresAt: '2027-01-03T20:59:59Z' });
    render(<GroupMembers />);
    await toInvite(user, 'ada@example.com');
    await user.click(screen.getByRole('button', { name: 'Davet gönder' }));
    expect(await screen.findByText('Bu adresin daveti zaten bekliyor.')).toBeInTheDocument();
    expect(screen.queryByText('Davet gönderildi')).not.toBeInTheDocument();
  });

  it('goes back to the people already chosen', async () => {
    const user = userEvent.setup();
    candidates.mockImplementation(async (_group: string, query: string) =>
      query.startsWith('ada')
        ? [
            {
              id: 'ada',
              firstName: 'Ada',
              lastName: 'K',
              email: 'a***@example.com',
              alreadyMember: false,
              warnings: [],
            },
          ]
        : [],
    );
    render(<GroupMembers />);
    await screen.findByText('Davetler');
    await user.click(screen.getByRole('button', { name: 'Üye ekle' }));
    const box = screen.getByPlaceholderText('Ad veya tam e-posta');
    await user.type(box, 'ada');
    await user.click(await screen.findByRole('checkbox', { name: /Ada K/ }));
    await user.clear(box);
    await user.type(box, 'yeni@example.com');
    await user.click(await screen.findByRole('button', { name: 'E-postayla davet et' }));
    await screen.findByRole('textbox', { name: 'E-posta' });
    await user.keyboard('{Escape}');
    expect(await screen.findByText('1 kişi seçildi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ada K seçimini kaldır' })).toBeInTheDocument();
  });

  it('offers it when nobody matches a name, with the address still to be typed', async () => {
    const user = userEvent.setup();
    render(<GroupMembers />);
    const field = await toInvite(user, 'zeynep');
    expect(field).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Davet gönder' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Geçerli bir e-posta adresi yaz.');
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    [429, 'invitation_rate', 'Davet sınırı dolu; daha sonra tekrar dene.'],
    [409, 'invitation_team_full', 'Ekipte bekleyen davet sınırı dolu (50).'],
    [400, 'invitation_target', 'Bu gruba e-postayla davet gönderilmez'],
    [400, 'invitation_email', 'Bu adrese davet gönderilmez'],
    [404, undefined, 'Bu ekibe şu an davet gönderilemiyor.'],
  ])('says in the form why core refused it (%i %s)', async (status, code, text) => {
    const user = userEvent.setup();
    create.mockRejectedValue(new ProblemError(status, 'x', { code }));
    render(<GroupMembers />);
    await toInvite(user, 'yeni@example.com');
    await user.click(screen.getByRole('button', { name: 'Davet gönder' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByRole('textbox', { name: 'E-posta' })).toHaveValue('yeni@example.com');
  });

  it('keeps the old words and shows nothing about invitations while core takes none', async () => {
    const user = userEvent.setup();
    search = 'view=invitations';
    list.mockRejectedValue(new ProblemError(404, 'Not Found'));
    render(<GroupMembers />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await user.type(screen.getByPlaceholderText('Ad veya tam e-posta'), 'yeni@example.com');
    expect(await screen.findByText(/Kişinin önce my\.yildizskylab\.com/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'E-postayla davet et' })).not.toBeInTheDocument();
    expect(screen.queryByText('Davetler')).not.toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('offers no invitation on a failure that does not say core takes them', async () => {
    list.mockRejectedValue(new ProblemError(502, 'Bad Gateway'));
    render(<GroupMembers />);
    await waitFor(() => expect(list).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByText('Davetler')).not.toBeInTheDocument();
  });

  it('reads once more with Üye ekle after a failure that says nothing', async () => {
    const user = userEvent.setup();
    list.mockRejectedValueOnce(new ProblemError(502, 'Bad Gateway')).mockResolvedValue([]);
    render(<GroupMembers />);
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    await act(async () => {});
    await user.click(screen.getByRole('button', { name: 'Üye ekle' }));
    await user.type(screen.getByPlaceholderText('Ad veya tam e-posta'), 'yeni@example.com');
    expect(await screen.findByRole('button', { name: 'E-postayla davet et' })).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('does not ask core for whoever cannot change the members (DK)', async () => {
    mockWorkspace.memberWrite = false;
    render(<GroupMembers />);
    await act(async () => {});
    expect(list).not.toHaveBeenCalled();
    expect(screen.queryByText('Davetler')).not.toBeInTheDocument();
  });
});

describe('Davetler', () => {
  beforeEach(() => {
    search = 'view=invitations';
  });

  const row = (address: string) => screen.getByText(address).closest('[role="row"]') as HTMLElement;

  it('lists each invitation with its state; only a waiting one has actions', async () => {
    list.mockResolvedValue([
      waiting('a'),
      waiting('b', { mail: 'not_sent' }),
      waiting('c', { email: undefined, status: 'accepted' }),
      waiting('d', { email: undefined, status: 'void', inviterName: '' }),
    ]);
    render(<GroupMembers />);
    expect(await screen.findByText('a***@example.com')).toBeInTheDocument();
    expect(within(row('a***@example.com')).getByText('Bekliyor')).toBeInTheDocument();
    expect(within(row('b***@example.com')).getByText('Posta gönderilemedi')).toBeInTheDocument();
    expect(screen.getByText('Kabul edildi')).toBeInTheDocument();
    expect(screen.getByText('Geçersiz')).toBeInTheDocument();
    expect(screen.getAllByText('03.01.2027')).toHaveLength(4);
    expect(screen.getAllByRole('button', { name: /: eylemler$/ })).toHaveLength(2);
    // The chip counts the waiting ones
    expect(screen.getByRole('button', { name: /^Davetler/ })).toHaveTextContent('2');
  });

  it('sends the mail again', async () => {
    const user = userEvent.setup();
    list.mockResolvedValue([waiting('a')]);
    resend.mockResolvedValue({});
    render(<GroupMembers />);
    await user.click(await screen.findByRole('button', { name: 'a***@example.com: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Yeniden gönder' }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Yeniden gönder' }));
    expect(await screen.findByText('Davet yeniden gönderildi')).toBeInTheDocument();
    expect(resend).toHaveBeenCalledWith('a');
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('does not offer a mail core would refuse now', async () => {
    const user = userEvent.setup();
    list.mockResolvedValue([waiting('a', { canResend: false })]);
    render(<GroupMembers />);
    await user.click(await screen.findByRole('button', { name: 'a***@example.com: eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Yeniden gönder' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('takes one back after the question; a finished one says so there', async () => {
    const user = userEvent.setup();
    list
      .mockResolvedValueOnce([waiting('a'), waiting('b')])
      .mockResolvedValueOnce([waiting('a', { email: undefined, status: 'revoked' }), waiting('b')])
      .mockResolvedValue([waiting('b', { email: undefined, status: 'accepted' })]);
    revoke
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ProblemError(409, 'Conflict', { code: 'invitation_closed' }));
    render(<GroupMembers />);
    for (const id of ['a', 'b']) {
      await user.click(
        await screen.findByRole('button', { name: `${id}***@example.com: eylemler` }),
      );
      await user.click(await screen.findByRole('menuitem', { name: 'Geri çek' }));
      const ask = await screen.findByRole('alertdialog');
      expect(revoke).not.toHaveBeenCalledWith(id);
      await user.click(within(ask).getByRole('button', { name: 'Geri çek' }));
      if (id === 'a') {
        expect(await screen.findByText('Geri çekildi')).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      } else {
        expect(await within(ask).findByRole('alert')).toHaveTextContent('Bu davet bitmiş.');
      }
    }
    expect(revoke.mock.calls).toEqual([['a'], ['b']]);
  });

  it('finds a whole address behind its mask and keeps it out of the browser’s address', async () => {
    const user = userEvent.setup();
    list.mockResolvedValue([waiting('a'), waiting('b'), waiting('c')]);
    render(<GroupMembers />);
    await screen.findByText('b***@example.com');
    await user.type(screen.getByRole('searchbox', { name: 'Davet ara' }), 'Bora@example.com');
    await waitFor(() => expect(screen.queryByText('a***@example.com')).not.toBeInTheDocument());
    expect(screen.getByText('b***@example.com')).toBeInTheDocument();
    expect(window.location.href).not.toMatch(/Bora|%40|@/);
  });

  it('keeps a refusal in sight when the list is refused too', async () => {
    const user = userEvent.setup();
    const forbidden = new ProblemError(403, 'Forbidden', { code: 'forbidden' });
    list.mockResolvedValueOnce([waiting('a')]).mockRejectedValue(forbidden);
    resend.mockRejectedValue(forbidden);
    render(<GroupMembers />);
    await user.click(await screen.findByRole('button', { name: 'a***@example.com: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Yeniden gönder' }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Yeniden gönder' }));
    expect(await within(ask).findByRole('alert')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('alertdialog')).toBe(ask);
  });

  it.each([
    ['invitation_unavailable', /Davetler şu an okunamıyor/],
    ['protection_unverified', /rol koruması doğrulanamadı/],
  ])('offers another try when core cannot read them (%s)', async (code, text) => {
    const user = userEvent.setup();
    list
      .mockRejectedValueOnce(new ProblemError(503, 'Service Unavailable', { code }))
      .mockResolvedValue([waiting('a')]);
    render(<GroupMembers />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('a***@example.com')).toBeInTheDocument();
  });
});

describe('Üye olmayanlar', () => {
  const people = (paid: Record<string, boolean | undefined>): Person[] =>
    Object.entries(paid).map(([name, yearMember]) => ({
      id: name,
      firstName: name,
      lastName: 'Er',
      email: `${name}@example.com`,
      ...(yearMember === undefined ? {} : { yearMember }),
    }));
  beforeEach(() => {
    search = 'view=unpaid';
  });

  it('lists who has not paid this year alone', async () => {
    mockWorkspace.members = people({ Ada: true, Cem: false });
    render(<GroupMembers />);
    expect(await screen.findByText('Cem Er')).toBeInTheDocument();
    expect(screen.queryByText('Ada Er')).toBeNull();
  });

  it('says so when everybody has paid', async () => {
    mockWorkspace.members = people({ Ada: true, Cem: true });
    render(<GroupMembers />);
    expect(await screen.findByText('Üye olmayan yok')).toBeInTheDocument();
  });

  it('is the whole list again when core does not tell who paid', async () => {
    mockWorkspace.members = people({ Ada: undefined, Cem: undefined });
    render(<GroupMembers />);
    expect(await screen.findByText('Ada Er')).toBeInTheDocument();
    expect(screen.queryByText(/Üye olmayan/)).toBeNull();
  });
});
