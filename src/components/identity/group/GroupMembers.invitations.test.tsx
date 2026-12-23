import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { GroupMembers } from '@/components/identity/group/GroupMembers';
import { ProblemError } from '@/lib/api/core';
import { identityApi } from '@/lib/api/identity';
import { teamInvitationsApi, type TeamInvitation } from '@/lib/api/team-invitations';

let search = '';
const mockWorkspace = {
  id: 'g1',
  base: '/my-teams',
  group: { id: 'g1', name: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB' },
  members: [],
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

  it('offers another try when core cannot read them', async () => {
    const user = userEvent.setup();
    list
      .mockRejectedValueOnce(
        new ProblemError(503, 'Service Unavailable', { code: 'invitation_unavailable' }),
      )
      .mockResolvedValue([waiting('a')]);
    render(<GroupMembers />);
    expect(await screen.findByText(/Davetler şu an okunamıyor/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('a***@example.com')).toBeInTheDocument();
  });
});
