import { act, screen, render, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { GroupAudit } from '@/components/identity/group/GroupAudit';
import { GroupLeaders } from '@/components/identity/group/GroupLeaders';
import { GroupMembers } from '@/components/identity/group/GroupMembers';
import { GroupOverview } from '@/components/identity/group/GroupOverview';
import { GroupRoles } from '@/components/identity/group/GroupRoles';
import { GroupSettings } from '@/components/identity/group/GroupSettings';
import { GroupWorkspace } from '@/components/identity/group/GroupWorkspace';
import { ProblemError } from '@/lib/api/core';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { identityApi } from '@/lib/api/identity';
import { managementMembershipsApi } from '@/lib/api/management-memberships';
import { mediaApi } from '@/lib/api/media';
import { useAuth } from '@/context/AuthContext';

const mockPush = jest.fn();
let mockPath = '/groups/g1/members';
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'g1' }),
  usePathname: () => mockPath,
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/api/management-memberships', () => ({
  managementMembershipsApi: { list: jest.fn(() => Promise.resolve([])) },
}));
// core's switch is off here; the invitations have GroupMembers.invitations.test.tsx
jest.mock('@/lib/api/team-invitations', () => ({
  teamInvitationsApi: {
    list: jest.fn(() => {
      const { ProblemError: Refusal } = jest.requireActual('@/lib/api/core');
      return Promise.reject(new Refusal(404, 'Not Found'));
    }),
  },
}));

jest.mock('@/lib/api/media', () => ({ mediaApi: { get: jest.fn(), upload: jest.fn() } }));

const SECTIONS = {
  overview: GroupOverview,
  members: GroupMembers,
  leaders: GroupLeaders,
  roles: GroupRoles,
  settings: GroupSettings,
  audit: GroupAudit,
} as const;
type Section = keyof typeof SECTIONS;
let section: Section = 'members';

/** The Group's page `which` inside its workspace, as the route renders it. */
function GroupPage({ which = section }: { which?: Section }) {
  const Page = SECTIONS[which];
  mockPath = which === 'overview' ? '/groups/g1' : `/groups/g1/${which}`;
  return (
    <GroupWorkspace>
      <Page />
    </GroupWorkspace>
  );
}

/** Opens a member row's "⋯" menu and picks "Gruptan çıkar". */
async function removeRow(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name: `${name}: eylemler` }));
  await user.click(await screen.findByRole('menuitem', { name: 'Gruptan çıkar' }));
}
jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(() => ({ user: { id: 'yk', groups: ['/UYELER/YK'] } })),
}));

jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn() },
}));

beforeEach(() => {
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'group.write': true } });
  (identityApi.managedGroups as jest.Mock).mockResolvedValue([]);
  (identityApi.teamLeaders as jest.Mock).mockResolvedValue([]);
  (identityApi.hasTeamProfile as jest.Mock).mockResolvedValue(false);
  (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
});

jest.mock('@/lib/api/identity', () => ({
  identityApi: {
    listGroups: jest.fn(),
    listClientRoles: jest.fn(),
    setGroupRoles: jest.fn(),
    updateGroup: jest.fn(),
    deleteGroup: jest.fn(),
    getGroup: jest.fn(),
    members: jest.fn(),
    groupRoles: jest.fn(),
    groupAudit: jest.fn(() => Promise.resolve({ items: [], next: null })),
    memberCandidates: jest.fn(),
    getUser: jest.fn(),
    addMember: jest.fn(),
    memberCheck: jest.fn(),
    removeMember: jest.fn(),
    managedGroups: jest.fn(),
    setTeamSettings: jest.fn(),
    setTeamProfile: jest.fn(),
    hasTeamProfile: jest.fn(),
    teamLeaders: jest.fn(),
    addTeamLeader: jest.fn(),
    removeTeamLeader: jest.fn(),
    createSubTeam: jest.fn(),
    changeTeamCode: jest.fn(),
    movePreview: jest.fn(),
    moveTeam: jest.fn(),
  },
}));

const NO_WARNING = { privileged: false, ytuLinked: false, warnings: [] };

/** A member-candidates row; `warnings` as core sends them for the Group. */
function candidate(
  id: string,
  firstName: string,
  lastName: string,
  email: string,
  warnings: string[] = [],
) {
  return {
    id,
    firstName,
    lastName,
    email,
    alreadyMember: false,
    ytuLinked: warnings.length === 0,
    warnings,
  };
}

describe('Group detail Üye ekle', () => {
  beforeEach(() => {
    section = 'members';
    jest.clearAllMocks();
    (identityApi.getGroup as jest.Mock).mockResolvedValue({
      id: 'g1',
      name: 'GECEKODU',
      path: '/UYELER/ORGANIZASYON/GECEKODU',
    });
    (identityApi.members as jest.Mock).mockResolvedValue([]);
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
    (identityApi.memberCandidates as jest.Mock).mockResolvedValue([
      candidate('u-ada', 'Ada', 'L', 'a***@example.com'),
    ]);
  });

  it('searches the Group’s member candidates once three characters are typed', async () => {
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    expect(screen.getByText('En az 3 karakter yaz')).toBeInTheDocument();
    const search = screen.getByPlaceholderText('Ad veya tam e-posta');
    await user.type(search, 'ad');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(identityApi.memberCandidates).not.toHaveBeenCalled();
    expect(screen.getByText('En az 3 karakter yaz')).toBeInTheDocument();

    await user.type(search, 'a');
    await waitFor(() => expect(identityApi.memberCandidates).toHaveBeenCalledWith('g1', 'ada'));
    expect(identityApi.memberCandidates).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Ada L')).toBeInTheDocument();
    expect(screen.getByText('a***@example.com')).toBeInTheDocument();
  });

  it('says no one matched in the picker’s words', async () => {
    (identityApi.memberCandidates as jest.Mock).mockResolvedValue([]);
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await user.type(screen.getByPlaceholderText('Ad veya tam e-posta'), 'zey');
    expect(
      await screen.findByText(
        "Kullanıcı yok. Kişinin önce my.yildizskylab.com'dan kaydolması gerekir.",
      ),
    ).toBeInTheDocument();
  });

  it('leaves out the ones core says are members already', async () => {
    (identityApi.memberCandidates as jest.Mock).mockResolvedValue([
      { ...candidate('u-ada', 'Ada', 'L', 'a***@example.com'), alreadyMember: true },
      candidate('u-cem', 'Cem', 'D', 'c***@example.com'),
    ]);
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await user.type(screen.getByPlaceholderText('Ad veya tam e-posta'), 'xyz');
    expect(await screen.findByText('Cem D')).toBeInTheDocument();
    expect(screen.queryByText('Ada L')).not.toBeInTheDocument();
  });

  it('marks only the candidates core warns of as not verified with YTÜ', async () => {
    (identityApi.memberCandidates as jest.Mock).mockResolvedValue([
      candidate('u-ada', 'Ada', 'L', 'a***@example.com', ['not_ytu_verified']),
      candidate('u-cem', 'Cem', 'D', 'c***@example.com'),
      // Not linked, but no warning: an ordinary Group, so no mark
      { ...candidate('u-ece', 'Ece', 'K', 'e***@example.com'), ytuLinked: false },
    ]);
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await user.type(screen.getByPlaceholderText('Ad veya tam e-posta'), 'xyz');
    expect(await screen.findByRole('checkbox', { name: /Ada L/ })).toHaveAccessibleName(
      /YTÜ ile doğrulanmamış/,
    );
    expect(screen.getByRole('checkbox', { name: /Cem D/ })).not.toHaveAccessibleName(
      /YTÜ ile doğrulanmamış/,
    );
    expect(screen.getByRole('checkbox', { name: /Ece K/ })).not.toHaveAccessibleName(
      /YTÜ ile doğrulanmamış/,
    );
    expect(screen.getAllByText('YTÜ ile doğrulanmamış')).toHaveLength(1);
  });
});

describe('Group detail feedback', () => {
  beforeEach(() => {
    section = 'members';
    jest.clearAllMocks();
    (identityApi.getGroup as jest.Mock).mockResolvedValue({
      id: 'g1',
      name: 'GECEKODU',
      path: '/UYELER/ORGANIZASYON/GECEKODU',
    });
    (identityApi.members as jest.Mock)
      .mockReset()
      .mockResolvedValue([
        { id: 'u-bora', email: 'bora@example.com', firstName: 'Bora', lastName: 'D' },
      ]);
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
    (identityApi.memberCandidates as jest.Mock).mockResolvedValue([
      candidate('u-ada', 'Ada', 'L', 'a***@example.com'),
    ]);
    (identityApi.memberCheck as jest.Mock).mockResolvedValue(NO_WARNING);
  });

  it('says the member was added', async () => {
    const user = userEvent.setup();
    (identityApi.addMember as jest.Mock).mockResolvedValue(undefined);
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await user.type(screen.getByPlaceholderText('Ad veya tam e-posta'), 'ada');
    await user.click(await screen.findByRole('checkbox', { name: /Ada L/ }));
    await user.click(screen.getByRole('button', { name: 'Seçilenleri ekle' }));
    await waitFor(() => expect(identityApi.addMember).toHaveBeenCalledWith('g1', 'u-ada'));
    expect(await screen.findByText('Üye eklendi')).toBeInTheDocument();
  });

  it('shows an add-member error inside the open picker', async () => {
    const user = userEvent.setup();
    (identityApi.addMember as jest.Mock).mockRejectedValue(
      new ProblemError(403, 'Forbidden', { detail: 'missing role' }),
    );
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    const dialog = await screen.findByRole('dialog', { name: 'Üye ekle' });
    await user.type(within(dialog).getByPlaceholderText('Ad veya tam e-posta'), 'ada');
    await user.click(await within(dialog).findByRole('checkbox', { name: /Ada L/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Seçilenleri ekle' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Bu işlem için yetkin yok.');
  });

  it('keeps picks across searches, submits once in order and retries only failures', async () => {
    const user = userEvent.setup();
    let finishFirst!: () => void;
    const first = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });
    (identityApi.memberCandidates as jest.Mock).mockImplementation(
      (_groupId: string, query: string) =>
        Promise.resolve(
          query === 'ada'
            ? [candidate('u-ada', 'Ada', 'L', 'a***@example.com')]
            : [candidate('u-cem', 'Cem', 'D', 'c***@example.com')],
        ),
    );
    (identityApi.addMember as jest.Mock)
      .mockImplementationOnce(() => first)
      .mockRejectedValueOnce(new ProblemError(403, 'Forbidden'))
      .mockResolvedValueOnce(undefined);
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    const dialog = await screen.findByRole('dialog', { name: 'Üye ekle' });
    const search = within(dialog).getByPlaceholderText('Ad veya tam e-posta');
    await user.type(search, 'ada');
    await user.click(await within(dialog).findByRole('checkbox', { name: /Ada L/ }));
    await user.clear(search);
    await user.type(search, 'cem');
    await user.click(await within(dialog).findByRole('checkbox', { name: /Cem D/ }));
    expect(within(dialog).getByText('2 kişi seçildi')).toBeInTheDocument();
    expect(identityApi.addMember).not.toHaveBeenCalled();
    await user.dblClick(within(dialog).getByRole('button', { name: 'Seçilenleri ekle' }));
    expect(identityApi.addMember).toHaveBeenCalledTimes(1);
    expect(search).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(dialog).toBeInTheDocument();
    await act(async () => finishFirst());
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Cem D:');
    expect(within(dialog).getByText('1 kişi seçildi')).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Ada L seçimini kaldır' }),
    ).not.toBeInTheDocument();
    expect(identityApi.members).toHaveBeenCalledTimes(2);
    await user.click(within(dialog).getByRole('button', { name: 'Seçilenleri ekle' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Üye ekle' })).not.toBeInTheDocument(),
    );
    expect((identityApi.addMember as jest.Mock).mock.calls).toEqual([
      ['g1', 'u-ada'],
      ['g1', 'u-cem'],
      ['g1', 'u-cem'],
    ]);
  });

  it('allows adding a member again after removing them on the same page', async () => {
    const user = userEvent.setup();
    const ada = { id: 'u-ada', email: 'ada@example.com', firstName: 'Ada', lastName: 'L' };
    (identityApi.members as jest.Mock)
      .mockReset()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([ada])
      .mockResolvedValue([]);
    (identityApi.addMember as jest.Mock).mockReset().mockResolvedValue(undefined);
    (identityApi.removeMember as jest.Mock).mockResolvedValue(undefined);
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await user.type(screen.getByPlaceholderText('Ad veya tam e-posta'), 'ada');
    await user.click(await screen.findByRole('checkbox', { name: /Ada L/ }));
    await user.click(screen.getByRole('button', { name: 'Seçilenleri ekle' }));
    await removeRow(user, 'Ada L');
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Gruptan çıkar' }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Üye ekle' }));
    await user.type(screen.getByPlaceholderText('Ad veya tam e-posta'), 'ada');
    await user.click(await screen.findByRole('checkbox', { name: /Ada L/ }));
    await user.click(screen.getByRole('button', { name: 'Seçilenleri ekle' }));
    await waitFor(() => expect(identityApi.addMember).toHaveBeenCalledTimes(2));
  });

  it('says the member was removed', async () => {
    const user = userEvent.setup();
    (identityApi.removeMember as jest.Mock).mockResolvedValue(undefined);
    render(<GroupPage />);
    await removeRow(user, 'Bora D');
    const confirm = await screen.findByRole('alertdialog', {
      name: 'Bora D GECEKODU grubundan çıkarılsın mı?',
    });
    expect(confirm).toHaveTextContent('Bu ona e-postayla bildirilir.');
    expect(confirm).toHaveTextContent(
      'Yönetim gruplarındaki değişiklik ayrıca yöneticilere bildirilir.',
    );
    expect(confirm).not.toHaveTextContent('ekibin grubu');
    expect(identityApi.removeMember).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Gruptan çıkar' }));
    await waitFor(() => expect(identityApi.removeMember).toHaveBeenCalledWith('g1', 'u-bora'));
    expect(await screen.findByText('Üye çıkarıldı')).toBeInTheDocument();
  });
});

describe('Group detail unverified account warning', () => {
  const UNVERIFIED = { privileged: true, ytuLinked: false, warnings: ['not_ytu_verified'] };

  beforeEach(() => {
    section = 'members';
    jest.clearAllMocks();
    (identityApi.getGroup as jest.Mock).mockResolvedValue({
      id: 'g1',
      name: 'YK',
      path: '/UYELER/YK',
    });
    (identityApi.members as jest.Mock).mockResolvedValue([]);
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
    (identityApi.memberCandidates as jest.Mock).mockImplementation(
      (_groupId: string, query: string) =>
        Promise.resolve(
          query === 'cem'
            ? [candidate('u-cem', 'Cem', 'D', 'c***@example.com')]
            : query === 'ada@example.com'
              ? [candidate('u-ada', 'Ada', 'L', 'ada@example.com', ['not_ytu_verified'])]
              : [candidate('u-ada', 'Ada', 'L', 'a***@example.com', ['not_ytu_verified'])],
        ),
    );
    (identityApi.getUser as jest.Mock).mockImplementation((userId: string) =>
      Promise.resolve(
        userId === 'u-cem'
          ? { id: 'u-cem', email: 'cem@example.com', firstName: 'Cem', lastName: 'D' }
          : { id: 'u-ada', email: 'ada@example.com', firstName: 'Ada', lastName: 'L' },
      ),
    );
    (identityApi.addMember as jest.Mock).mockResolvedValue(undefined);
  });

  async function select(user: ReturnType<typeof userEvent.setup>, query: string, name: RegExp) {
    const drawer = await screen.findByRole('dialog', { name: 'Üye ekle' });
    const search = within(drawer).getByPlaceholderText('Ad veya tam e-posta');
    await user.clear(search);
    await user.type(search, query);
    await user.click(await within(drawer).findByRole('checkbox', { name }));
  }

  async function addAda() {
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await select(user, 'ada', /Ada L/);
    await user.click(screen.getByRole('button', { name: 'Seçilenleri ekle' }));
    return user;
  }

  it('warns before adding an account not verified with YTÜ to a Privileged group, and adds once confirmed', async () => {
    (identityApi.memberCheck as jest.Mock).mockResolvedValue(UNVERIFIED);
    const user = await addAda();
    const warning = await screen.findByRole('alertdialog', {
      name: 'Ada L YK grubuna eklensin mi?',
    });
    expect(identityApi.memberCheck).toHaveBeenCalledWith('g1', 'u-ada');
    // The search masked the address, so the person's card names it whole
    expect(identityApi.getUser).toHaveBeenCalledWith('u-ada');
    expect(warning).toHaveTextContent(
      'Bu hesap YTÜ hesabıyla doğrulanmamış. Yönetim yetkisi vermeden önce e-posta adresinin (ada@example.com) bu kişiye ait olduğunu kontrol et.',
    );
    expect(identityApi.addMember).not.toHaveBeenCalled();
    await user.click(within(warning).getByRole('button', { name: 'Gruba ekle' }));
    await waitFor(() =>
      expect(identityApi.addMember).toHaveBeenCalledWith('g1', 'u-ada', { unverifiedAck: true }),
    );
    expect(await screen.findByText('Üye eklendi')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Üye ekle' })).not.toBeInTheDocument(),
    );
  });

  it('adds nobody and keeps the selection when the warning is turned down', async () => {
    (identityApi.memberCheck as jest.Mock).mockResolvedValue(UNVERIFIED);
    const user = await addAda();
    const warning = await screen.findByRole('alertdialog', {
      name: 'Ada L YK grubuna eklensin mi?',
    });
    await user.click(within(warning).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(identityApi.addMember).not.toHaveBeenCalled();
    const drawer = screen.getByRole('dialog', { name: 'Üye ekle' });
    expect(within(drawer).getByText('1 kişi seçildi')).toBeInTheDocument();
  });

  it('adds a YTÜ-linked account to a Privileged group without a question', async () => {
    (identityApi.memberCheck as jest.Mock).mockResolvedValue({
      privileged: true,
      ytuLinked: true,
      warnings: [],
    });
    await addAda();
    await waitFor(() => expect(identityApi.addMember).toHaveBeenCalledWith('g1', 'u-ada'));
    expect(identityApi.memberCheck).toHaveBeenCalledWith('g1', 'u-ada');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Üye eklendi')).toBeInTheDocument();
  });

  it('adds an unverified account to an ordinary group without a question', async () => {
    (identityApi.memberCheck as jest.Mock).mockResolvedValue(NO_WARNING);
    await addAda();
    await waitFor(() => expect(identityApi.addMember).toHaveBeenCalledWith('g1', 'u-ada'));
    expect(identityApi.memberCheck).toHaveBeenCalledWith('g1', 'u-ada');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('asks once for a selection, names only the unverified, and acknowledges only them', async () => {
    (identityApi.memberCheck as jest.Mock).mockImplementation((_groupId: string, userId: string) =>
      Promise.resolve(
        userId === 'u-ada' ? UNVERIFIED : { privileged: true, ytuLinked: true, warnings: [] },
      ),
    );
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await select(user, 'ada', /Ada L/);
    await select(user, 'cem', /Cem D/);
    await user.click(screen.getByRole('button', { name: 'Seçilenleri ekle' }));
    const warning = await screen.findByRole('alertdialog', {
      name: '2 kişi YK grubuna eklensin mi?',
    });
    expect(warning).toHaveTextContent(
      "2 kişiden 1'i YTÜ ile doğrulanmamış: Ada L (ada@example.com). E-posta adresini kontrol et.",
    );
    expect(warning).not.toHaveTextContent('Cem D');
    expect(identityApi.addMember).not.toHaveBeenCalled();
    await user.click(within(warning).getByRole('button', { name: 'Gruba ekle' }));
    expect(await screen.findByText('2 üye eklendi')).toBeInTheDocument();
    expect((identityApi.addMember as jest.Mock).mock.calls).toEqual([
      ['g1', 'u-ada', { unverifiedAck: true }],
      ['g1', 'u-cem'],
    ]);
  });

  it('says a refused add inside the question once confirmed', async () => {
    (identityApi.memberCheck as jest.Mock).mockResolvedValue(UNVERIFIED);
    (identityApi.addMember as jest.Mock).mockRejectedValue(new Error('boom'));
    const user = await addAda();
    const warning = await screen.findByRole('alertdialog', {
      name: 'Ada L YK grubuna eklensin mi?',
    });
    await user.click(within(warning).getByRole('button', { name: 'Gruba ekle' }));
    expect(await within(warning).findByRole('alert')).toHaveTextContent('Ada L: Üye eklenemedi');
    expect(identityApi.addMember).toHaveBeenCalledWith('g1', 'u-ada', { unverifiedAck: true });
    expect(screen.queryByText('Üye eklendi')).not.toBeInTheDocument();
    // Said once, in the question, not again in the drawer under it
    expect(screen.getAllByText(/Üye eklenemedi/)).toHaveLength(1);
  });

  it('retries from the question only the ones core refused', async () => {
    (identityApi.memberCheck as jest.Mock).mockImplementation((_groupId: string, userId: string) =>
      Promise.resolve(
        userId === 'u-ada' ? UNVERIFIED : { privileged: true, ytuLinked: true, warnings: [] },
      ),
    );
    (identityApi.addMember as jest.Mock)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await select(user, 'ada', /Ada L/);
    await select(user, 'cem', /Cem D/);
    await user.click(screen.getByRole('button', { name: 'Seçilenleri ekle' }));
    const warning = await screen.findByRole('alertdialog', {
      name: '2 kişi YK grubuna eklensin mi?',
    });
    await user.click(within(warning).getByRole('button', { name: 'Gruba ekle' }));
    expect(await within(warning).findByRole('alert')).toHaveTextContent('Cem D: Üye eklenemedi');
    expect(await screen.findByText('Üye eklendi')).toBeInTheDocument();
    // The retry's question names only Cem, who is verified: no YTÜ text is left
    expect(screen.getByRole('alertdialog', { name: 'Cem D YK grubuna eklensin mi?' })).toBe(
      warning,
    );
    expect(warning).not.toHaveTextContent('Ada L');
    expect(warning).not.toHaveTextContent('YTÜ');
    expect(screen.getAllByText(/Üye eklenemedi/)).toHaveLength(1);
    await user.click(within(warning).getByRole('button', { name: 'Gruba ekle' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Üye ekle' })).not.toBeInTheDocument(),
    );
    expect((identityApi.addMember as jest.Mock).mock.calls).toEqual([
      ['g1', 'u-ada', { unverifiedAck: true }],
      ['g1', 'u-cem'],
      ['g1', 'u-cem'],
    ]);
  });

  it('keeps the picker open while the check runs and asks once it answers', async () => {
    let answer: (check: unknown) => void = () => undefined;
    (identityApi.memberCheck as jest.Mock).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const user = await addAda();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Üye ekle' })).toBeInTheDocument();
    await act(async () => {
      answer(UNVERIFIED);
    });
    expect(
      await screen.findByRole('alertdialog', { name: 'Ada L YK grubuna eklensin mi?' }),
    ).toBeInTheDocument();
    expect(identityApi.addMember).not.toHaveBeenCalled();
  });

  it('ignores a second submission while the check runs', async () => {
    let answer: (check: unknown) => void = () => undefined;
    (identityApi.memberCheck as jest.Mock).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await select(user, 'ada', /Ada L/);
    await user.dblClick(screen.getByRole('button', { name: 'Seçilenleri ekle' }));
    await act(async () => {
      answer(NO_WARNING);
    });
    expect(await screen.findByText('Üye eklendi')).toBeInTheDocument();
    expect(identityApi.memberCheck).toHaveBeenCalledTimes(1);
    expect(identityApi.addMember).toHaveBeenCalledTimes(1);
  });

  it('names every unverified one with a count, and only the ones left after a refusal', async () => {
    (identityApi.memberCheck as jest.Mock).mockResolvedValue(UNVERIFIED);
    (identityApi.addMember as jest.Mock)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await select(user, 'ada', /Ada L/);
    await select(user, 'cem', /Cem D/);
    await user.click(screen.getByRole('button', { name: 'Seçilenleri ekle' }));
    const warning = await screen.findByRole('alertdialog', {
      name: '2 kişi YK grubuna eklensin mi?',
    });
    expect(warning).toHaveTextContent(
      "2 kişiden 2'si YTÜ ile doğrulanmamış: Ada L (ada@example.com), Cem D (cem@example.com). E-posta adreslerini kontrol et.",
    );
    await user.click(within(warning).getByRole('button', { name: 'Gruba ekle' }));
    expect(await within(warning).findByRole('alert')).toHaveTextContent('Cem D: Üye eklenemedi');
    expect(screen.getByRole('alertdialog', { name: 'Cem D YK grubuna eklensin mi?' })).toBe(
      warning,
    );
    expect(warning).toHaveTextContent(
      'Bu hesap YTÜ hesabıyla doğrulanmamış. Yönetim yetkisi vermeden önce e-posta adresinin (cem@example.com) bu kişiye ait olduğunu kontrol et.',
    );
    expect(warning).not.toHaveTextContent('Ada L');
    await user.click(within(warning).getByRole('button', { name: 'Gruba ekle' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Üye ekle' })).not.toBeInTheDocument(),
    );
    expect((identityApi.addMember as jest.Mock).mock.calls).toEqual([
      ['g1', 'u-ada', { unverifiedAck: true }],
      ['g1', 'u-cem', { unverifiedAck: true }],
      ['g1', 'u-cem', { unverifiedAck: true }],
    ]);
  });

  it('names the address as typed when the reader searched it whole', async () => {
    (identityApi.memberCheck as jest.Mock).mockResolvedValue(UNVERIFIED);
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await select(user, 'ada@example.com', /Ada L/);
    await user.click(screen.getByRole('button', { name: 'Seçilenleri ekle' }));
    const warning = await screen.findByRole('alertdialog', {
      name: 'Ada L YK grubuna eklensin mi?',
    });
    expect(warning).toHaveTextContent('e-posta adresinin (ada@example.com)');
    expect(identityApi.getUser).not.toHaveBeenCalled();
  });

  it('names the masked address when the person’s card cannot be read', async () => {
    (identityApi.memberCheck as jest.Mock).mockResolvedValue(UNVERIFIED);
    (identityApi.getUser as jest.Mock).mockRejectedValue(new ProblemError(403, 'Forbidden'));
    await addAda();
    const warning = await screen.findByRole('alertdialog', {
      name: 'Ada L YK grubuna eklensin mi?',
    });
    expect(warning).toHaveTextContent('e-posta adresinin (a***@example.com)');
  });

  it('checks at most three of a selection at once', async () => {
    const people = ['Ada', 'Cem', 'Ece', 'Can', 'Naz'].map((name, index) =>
      candidate(`u-${index}`, name, 'K', `${name[0]!.toLowerCase()}***@example.com`),
    );
    (identityApi.memberCandidates as jest.Mock).mockResolvedValue(people);
    let inFlight = 0;
    let most = 0;
    (identityApi.memberCheck as jest.Mock).mockImplementation(async () => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return NO_WARNING;
    });
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Üye ekle' }));
    await user.type(screen.getByPlaceholderText('Ad veya tam e-posta'), 'xyz');
    for (const person of people) {
      await user.click(
        await screen.findByRole('checkbox', { name: new RegExp(`${person.firstName} K`) }),
      );
    }
    await user.click(screen.getByRole('button', { name: 'Seçilenleri ekle' }));
    expect(await screen.findByText('5 üye eklendi')).toBeInTheDocument();
    expect(identityApi.memberCheck).toHaveBeenCalledTimes(5);
    expect(most).toBe(3);
  });

  it('still adds, without a warning, when the check cannot be read', async () => {
    const failure = new TypeError('Failed to fetch');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    (identityApi.memberCheck as jest.Mock).mockRejectedValue(failure);
    await addAda();
    await waitFor(() => expect(identityApi.addMember).toHaveBeenCalledWith('g1', 'u-ada'));
    expect(identityApi.memberCheck).toHaveBeenCalledWith('g1', 'u-ada');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Üye eklendi')).toBeInTheDocument();
    expect(warn).toHaveBeenCalledWith(failure);
    warn.mockRestore();
  });
});

describe('Group detail role mapping', () => {
  function group(path: string) {
    const name = path.split('/').pop() ?? path;
    (identityApi.getGroup as jest.Mock).mockResolvedValue({ id: 'g1', name, path });
  }

  beforeEach(() => {
    section = 'roles';
    jest.clearAllMocks();
    (identityApi.members as jest.Mock).mockResolvedValue([]);
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([
      { clientId: 'forms', role: 'skyforms:access' },
    ]);
    (identityApi.listGroups as jest.Mock).mockResolvedValue([]);
    (identityApi.listClientRoles as jest.Mock).mockResolvedValue([
      { clientId: 'forms', role: 'skyforms:access' },
      { clientId: 'skynotify', role: 'system-mails:read' },
    ]);
  });

  it('offers no new role on a Team, says where roles go, and still removes one', async () => {
    group('/UYELER/ARGE/WEBLAB');
    render(<GroupPage />);
    expect(await screen.findByText(/Ekip ya da alt ekip grubuna rol verilmez/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rol ekle' })).not.toBeInTheDocument();
    const roles = document.body;
    expect(within(roles).getByRole('button', { name: 'Kaldır' })).toBeInTheDocument();
  });

  it('sends a Team’s app roles to Uygulamalar once core’s app assignments are on', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': true, 'apps.read': true },
    });
    for (const path of ['/UYELER/ARGE/WEBLAB', '/UYELER/ARGE/WEBLAB/FRONT/LIDERLER']) {
      group(path);
      const { unmount } = render(<GroupPage />);
      const link = await screen.findByRole('link', { name: 'Uygulamalar' });
      expect(link).toHaveAttribute('href', '/apps');
      expect(screen.queryByRole('button', { name: 'Rol ekle' })).not.toBeInTheDocument();
      const roles = document.body;
      expect(within(roles).getByText('Forms erişimi')).toBeInTheDocument();
      expect(within(roles).queryByRole('button', { name: 'Kaldır' })).not.toBeInTheDocument();
      expect(within(roles).getByText(/yönetici rolleri buradan değişmez/)).toBeInTheDocument();
      unmount();
    }
  });

  it('keeps a Privileged root’s roles on the Groups page with app assignments on', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': true, 'apps.read': true },
    });
    group('/UYELER/YK');
    render(<GroupPage />);
    expect(await screen.findByRole('button', { name: 'Rol ekle' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Uygulamalar' })).not.toBeInTheDocument();
  });

  it('offers a new role on a role group under /ROLLER with nothing under it', async () => {
    group('/ROLLER/SKYNOTIFY-OKUR');
    (identityApi.listGroups as jest.Mock).mockResolvedValue([
      { id: 'g1', name: 'SKYNOTIFY-OKUR', path: '/ROLLER/SKYNOTIFY-OKUR' },
    ]);
    render(<GroupPage />);
    expect(await screen.findByRole('button', { name: 'Rol ekle' })).toBeInTheDocument();
  });

  it('offers no new role on a role group with groups under it', async () => {
    group('/ROLLER/SKYNOTIFY-OKUR');
    (identityApi.listGroups as jest.Mock).mockResolvedValue([
      { id: 'g1', name: 'SKYNOTIFY-OKUR', path: '/ROLLER/SKYNOTIFY-OKUR' },
      { id: 'g2', name: 'ALT', path: '/ROLLER/SKYNOTIFY-OKUR/ALT' },
    ]);
    render(<GroupPage />);
    expect(await screen.findByText(/Altında grup olan rol grubuna/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rol ekle' })).not.toBeInTheDocument();
  });

  it('finds a role in the picker by the name it shows', async () => {
    const user = userEvent.setup();
    group('/UYELER/ARGE/WEBLAB/LIDERLER');
    (identityApi.listClientRoles as jest.Mock).mockResolvedValue([
      { clientId: 'skynotify', role: 'skynotify:mails:approve' },
      { clientId: 'skynotify', role: 'skynotify:templates:read' },
    ]);
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Rol ekle' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rol ekle' });
    expect(await within(dialog).findByRole('button', { name: /Onaylama/ })).toBeInTheDocument();
    await user.type(within(dialog).getByRole('searchbox'), 'onayla');
    expect(within(dialog).getByRole('button', { name: /Onaylama/ })).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: /Şablonları okuma/ }),
    ).not.toBeInTheDocument();
  });

  it('says a refused placement and a Keycloak admin role in Turkish inside the picker', async () => {
    const user = userEvent.setup();
    group('/UYELER/ARGE/WEBLAB/LIDERLER');
    (identityApi.setGroupRoles as jest.Mock)
      .mockRejectedValueOnce(
        new ProblemError(409, 'Conflict', {
          code: 'role_placement',
          detail: 'A Team or Sub-team takes no role',
          fields: { reason: 'sub_team_leader_group' },
        }),
      )
      .mockRejectedValueOnce(
        new ProblemError(403, 'Forbidden', {
          code: 'keycloak_admin_role',
          detail: 'realm-management',
        }),
      );
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Rol ekle' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rol ekle' });
    await user.click(await within(dialog).findByRole('button', { name: /system-mails:read/ }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Alt ekibin lider grubuna rol verilmez',
    );
    await user.click(within(dialog).getByRole('button', { name: /system-mails:read/ }));
    await waitFor(() =>
      expect(within(dialog).getByRole('alert')).toHaveTextContent(
        'hesap sisteminin yönetim yetkisini',
      ),
    );
    expect(dialog).not.toHaveTextContent(/takes no role|realm-management/);
    expect(identityApi.setGroupRoles).toHaveBeenCalledWith('g1', [
      { clientId: 'forms', role: 'skyforms:access' },
      { clientId: 'skynotify', role: 'system-mails:read' },
    ]);
  });

  it('shows no "Rol ekle" on a role group before its subgroups are known', async () => {
    group('/ROLLER/SKYNOTIFY-OKUR');
    let answer: (rows: unknown[]) => void = () => undefined;
    (identityApi.listGroups as jest.Mock).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<GroupPage />);
    expect(await screen.findByText('Forms erişimi')).toBeInTheDocument();
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Rol ekle' })).not.toBeInTheDocument();
    await act(async () => {
      answer([
        { id: 'g1', name: 'SKYNOTIFY-OKUR', path: '/ROLLER/SKYNOTIFY-OKUR' },
        { id: 'g2', name: 'ALT', path: '/ROLLER/SKYNOTIFY-OKUR/ALT' },
      ]);
    });
    expect(await screen.findByText(/Altında grup olan rol grubuna/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rol ekle' })).not.toBeInTheDocument();
  });

  it('explains only the rule on a refused place that maps no role', async () => {
    group('/UYELER/ARGE');
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
    render(<GroupPage />);
    const rule = await screen.findByText(/Alan grubuna rol verilmez/);
    expect(rule).not.toHaveTextContent('yalnız kaldırılabilir');
  });

  it('says the roles would land in a refused place when a rename is refused', async () => {
    const user = userEvent.setup();
    group('/UYELER/ARGE/WEBLAB/LIDERLER');
    (identityApi.updateGroup as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'Conflict', {
        code: 'role_placement',
        detail: 'A Team or Sub-team takes no role',
        fields: { reason: 'team' },
      }),
    );
    render(<GroupPage which="settings" />);
    const name = await screen.findByLabelText('Grup kodu');
    await user.clear(name);
    await user.type(name, 'FRONTEND');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Yeni adla bu gruptaki roller kurala aykırı bir yere düşerdi: Ekip ya da alt ekip grubuna rol verilmez',
    );
    expect(alert).toHaveTextContent('lider ya da koordinatör grubuna');
  });

  it('falls back to the group rule when the capabilities cannot be read', async () => {
    (capabilitiesApi.get as jest.Mock).mockRejectedValue(new TypeError('Failed to fetch'));
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'u', groups: ['/UYELER/ARGE/WEBLAB'] } });
    group('/UYELER/YK');
    render(<GroupPage />);
    expect(await screen.findByText('Forms erişimi')).toBeInTheDocument();
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Rol ekle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Üye ekle' })).not.toBeInTheDocument();
  });

  it('shows a DK member no write button when the capabilities cannot be read either', async () => {
    // The group rule stands in: DK is Privileged, so it reads the group and its people, but
    // core's group.write is ADMIN and YK only
    (capabilitiesApi.get as jest.Mock).mockRejectedValue(new TypeError('Failed to fetch'));
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'dk', groups: ['/UYELER/DK'] } });
    group('/UYELER/YK');
    (identityApi.members as jest.Mock).mockResolvedValue([
      { id: 'u-bora', email: 'bora@example.com', firstName: 'Bora', lastName: 'D' },
    ]);
    const roles = render(<GroupPage which="roles" />);
    expect(await screen.findByText('Forms erişimi')).toBeInTheDocument();
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    for (const name of ['Üye ekle', 'Rol ekle', 'Kaldır']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    roles.unmount();
    const members = render(<GroupPage which="members" />);
    expect((await screen.findAllByText('Bora D')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Üye ekle' })).not.toBeInTheDocument();
    // The row's menu opens the person's card (DK reads people), it removes no one
    await userEvent.click(screen.getByRole('button', { name: 'Bora D: eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Kişi kartı' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Gruptan çıkar' })).not.toBeInTheDocument();
    members.unmount();
    render(<GroupPage which="settings" />);
    expect(await screen.findByLabelText('Grup kodu')).toBeDisabled();
  });

  it('shows a DK member the group without a write button', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'group.write': false } });
    group('/UYELER/YK');
    (identityApi.members as jest.Mock).mockResolvedValue([
      { id: 'u-bora', email: 'bora@example.com', firstName: 'Bora', lastName: 'D' },
    ]);
    const roles = render(<GroupPage which="roles" />);
    expect(await screen.findByText('Forms erişimi')).toBeInTheDocument();
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    for (const name of ['Üye ekle', 'Rol ekle', 'Kaldır']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    roles.unmount();
    const members = render(<GroupPage which="members" />);
    expect((await screen.findAllByText('Bora D')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Üye ekle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bora D: eylemler' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    members.unmount();
    render(<GroupPage which="settings" />);
    expect(await screen.findByLabelText('Grup kodu')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Grubu sil' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Göster/ })).not.toBeInTheDocument();
  });
});

describe('Group deletion', () => {
  beforeEach(() => {
    section = 'settings';
    jest.clearAllMocks();
    (identityApi.getGroup as jest.Mock).mockResolvedValue({
      id: 'g1',
      name: 'TANISMAYEMEGIGRUBU',
      path: '/TANISMAYEMEGIGRUBU',
    });
    (identityApi.members as jest.Mock).mockResolvedValue([]);
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
    (identityApi.deleteGroup as jest.Mock).mockResolvedValue(undefined);
  });

  it('requires confirmation and returns to the group list only after success', async () => {
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Grubu sil' }));
    expect(identityApi.deleteGroup).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog', {
      name: 'TANISMAYEMEGIGRUBU silinsin mi?',
    });
    expect(dialog).toHaveTextContent('geri alınamaz');
    await user.click(within(dialog).getByRole('button', { name: 'Grubu sil' }));
    await waitFor(() => expect(identityApi.deleteGroup).toHaveBeenCalledWith('g1'));
    expect(mockPush).toHaveBeenCalledWith('/groups');
    expect(await screen.findByText('Grup silindi')).toBeInTheDocument();
  });

  it.each([
    ['not_empty', 'Önce grubun üyelerini ve alt gruplarını taşı veya çıkar.'],
    ['code_in_use', 'Bu gruba bağlı kayıtlar var; grup silinemez.'],
    ['group_delete_protected', 'Bu sistem veya rol grubu buradan silinemez.'],
    ['protected_group', 'Bu grup veya üst grubu korunan roller taşıyor; buradan silinemez.'],
  ])('keeps a %s refusal in the dialog without leaving or cascading', async (code, message) => {
    (identityApi.deleteGroup as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'Conflict', { code }),
    );
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Grubu sil' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Grubu sil' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(mockPush).not.toHaveBeenCalled();
    expect(identityApi.removeMember).not.toHaveBeenCalled();
    expect(identityApi.setGroupRoles).not.toHaveBeenCalled();
  });

  it('does not offer deletion without core group.write', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'group.write': false } });
    render(<GroupPage />);
    await screen.findByText('TANISMAYEMEGIGRUBU', { selector: 'h1' });
    expect(screen.queryByRole('button', { name: 'Grubu sil' })).not.toBeInTheDocument();
  });
});

describe('Group detail for a Team Leader (Ekiplerim, ticket 08)', () => {
  const leader = { user: { id: 'lead', groups: ['/UYELER/ARGE/WEBLAB/LIDERLER'] } };
  const forbidden = new ProblemError(403, 'Forbidden');
  const members = [
    {
      id: 'u-ada',
      firstName: 'Ada',
      lastName: 'L',
      email: 'ada@example.com',
      sourceGroupPath: '/UYELER/ARGE/WEBLAB',
    },
    {
      id: 'u-lead',
      firstName: 'Lider',
      lastName: 'K',
      email: 'lider@example.com',
      sourceGroupPath: '/UYELER/ARGE/WEBLAB/LIDERLER',
    },
  ];

  beforeEach(() => {
    section = 'members';
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue(leader);
    (identityApi.getGroup as jest.Mock).mockResolvedValue({
      id: 'g1',
      name: 'WEBLAB',
      path: '/UYELER/ARGE/WEBLAB',
    });
    (identityApi.members as jest.Mock).mockResolvedValue(members);
    (identityApi.groupRoles as jest.Mock).mockRejectedValue(forbidden);
  });

  it('adds and removes members of a Team core says the Leader manages, not a Leader group row', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': false },
      managedTeams: [{ id: 'g1', path: '/UYELER/ARGE/WEBLAB', code: 'WEBLAB' }],
    });
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([
      { id: 'g1', code: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB', can: { 'members.write': true } },
    ]);
    render(<GroupPage />);
    expect(await screen.findByRole('button', { name: 'Üye ekle' })).toBeInTheDocument();
    // Ada's row has its menu; the Leader group's own row (Lider K) has none
    expect(screen.getAllByText('Lider K').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /: eylemler$/ })).toHaveLength(1);
    // The role mappings are Privileged's: no section, no error
    expect(screen.queryByText('Uygulama rolleri')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Grubu sil' })).toBeNull();
  });

  it('takes a Leader’s chosen members out one at a time and offers no box for a Leader', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': false },
      managedTeams: [{ id: 'g1', path: '/UYELER/ARGE/WEBLAB', code: 'WEBLAB' }],
    });
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([
      { id: 'g1', code: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB', can: { 'members.write': true } },
    ]);
    (identityApi.members as jest.Mock).mockResolvedValue([
      ...members,
      { ...members[0], id: 'u-cem', firstName: 'Cem' },
    ]);
    let inFlight = 0;
    let most = 0;
    (identityApi.removeMember as jest.Mock).mockImplementation(async () => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
    });
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('checkbox', { name: 'Sayfadakilerin hepsini seç' }));
    expect(screen.queryByRole('checkbox', { name: 'Lider K seç' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Gruptan çıkar' }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Gruptan çıkar' }));
    expect(await screen.findByText('2 üye çıkarıldı')).toBeInTheDocument();
    expect(most).toBe(1);
  });

  it('opens no person card a Leader without users:read could not read', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': false, 'user.read': false },
      managedTeams: [{ id: 'g1', path: '/UYELER/ARGE/WEBLAB', code: 'WEBLAB' }],
    });
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([
      { id: 'g1', code: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB', can: { 'members.write': true } },
    ]);
    render(<GroupPage />);
    expect(await screen.findByRole('button', { name: 'Üye ekle' })).toBeInTheDocument();
    expect(screen.getAllByText('Ada L').length).toBeGreaterThan(0);
    expect(document.querySelector('a[href="/users/u-ada"]')).toBeNull();
  });

  it('links the rows to the person cards for someone core lets read people', async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': true, 'user.read': true },
    });
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
    render(<GroupPage />);
    await waitFor(() => expect(document.querySelector('a[href="/users/u-ada"]')).not.toBeNull());
  });

  it('shows no write button when core names no managed Team', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: {}, managedTeams: [] });
    render(<GroupPage />);
    expect((await screen.findAllByText('Ada L')).length).toBeGreaterThan(0);
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Üye ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /: eylemler$/ })).toBeNull();
    expect(identityApi.managedGroups).not.toHaveBeenCalled();
  });

  it('shows no write button for a Team the tree does not allow', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: {},
      managedTeams: [{ id: 'g-other', path: '/UYELER/ARGE/GAMELAB', code: 'GAMELAB' }],
    });
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([
      {
        id: 'g-other',
        code: 'GAMELAB',
        path: '/UYELER/ARGE/GAMELAB',
        can: { 'members.write': true },
      },
    ]);
    render(<GroupPage />);
    expect((await screen.findAllByText('Ada L')).length).toBeGreaterThan(0);
    await waitFor(() => expect(identityApi.managedGroups).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: 'Üye ekle' })).toBeNull();
  });
});

describe('Group detail: the retired competitor setting', () => {
  const weblab = (attributes?: Record<string, string>) => ({
    id: 'g1',
    name: 'WEBLAB',
    path: '/UYELER/ARGE/WEBLAB',
    attributes,
  });

  beforeEach(() => {
    section = 'settings';
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'group.write': true } });
    (identityApi.members as jest.Mock).mockResolvedValue([]);
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
  });

  it('offers no switch for it and lists an older core’s value as no extra attribute', async () => {
    (identityApi.getGroup as jest.Mock).mockResolvedValue(
      weblab({ members_manage_competitors: 'false' }),
    );
    render(<GroupPage />);
    expect(
      await screen.findByRole('radiogroup', { name: 'Yarışmaları kim yönetir' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /yarışmacı/ })).toBeNull();
    expect(screen.queryByText(/Üyeler yarışmacı ekleyip düzenleyebilir/)).toBeNull();
    expect(screen.queryByText('members_manage_competitors')).toBeNull();
  });

  async function typeExtra(user: ReturnType<typeof userEvent.setup>, key: string) {
    await user.click(await screen.findByRole('button', { name: /Göster/ }));
    await user.click(screen.getByRole('button', { name: 'Öznitelik ekle' }));
    await user.type(screen.getByLabelText('Anahtar'), key);
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
  }

  it('refuses it as an extra attribute', async () => {
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    const user = userEvent.setup();
    render(<GroupPage />);
    await typeExtra(user, 'members_manage_competitors');
    expect(await screen.findByRole('alert')).toHaveTextContent('bu ayar kaldırıldı.');
    expect(identityApi.updateGroup).not.toHaveBeenCalled();
  });

  it('points to Yarışmalar when Privileged types a Team setting as an extra attribute', async () => {
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    const user = userEvent.setup();
    render(<GroupPage />);
    await typeExtra(user, 'team_competition_manage');
    expect(await screen.findByRole('alert')).toHaveTextContent('bu ayar Yarışmalar bölümünde.');
    expect(identityApi.updateGroup).not.toHaveBeenCalled();
  });

  it('keeps the Team setting and the retired value on a save of the other fields', async () => {
    (identityApi.getGroup as jest.Mock).mockResolvedValue(
      weblab({ team_competition_manage: 'true', members_manage_competitors: 'false', x: '1' }),
    );
    (identityApi.updateGroup as jest.Mock).mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.type(await screen.findByLabelText('Görünen ad (Türkçe)'), 'Web');
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(identityApi.updateGroup).toHaveBeenCalledWith('g1', {
        name: 'WEBLAB',
        attributes: {
          team_competition_manage: 'true',
          members_manage_competitors: 'false',
          x: '1',
          display_name_tr: 'Web',
        },
      }),
    );
    expect(identityApi.setTeamSettings).not.toHaveBeenCalled();
  });

  it('shows no Team settings on a Leader group', async () => {
    (identityApi.getGroup as jest.Mock).mockResolvedValue({
      id: 'g1',
      name: 'LIDERLER',
      path: '/UYELER/ARGE/WEBLAB/LIDERLER',
    });
    render(<GroupPage />);
    expect((await screen.findAllByText('LIDERLER')).length).toBeGreaterThan(0);
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    expect(screen.queryByRole('radiogroup', { name: 'Yarışmaları kim yönetir' })).toBeNull();
  });
});

describe('Group detail: who manages the Team’s Competitions (yarışma 27)', () => {
  beforeAll(() => {
    if (typeof window.PointerEvent === 'undefined') {
      Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
    }
  });

  const weblab = (attributes?: Record<string, string>) => ({
    id: 'g1',
    name: 'WEBLAB',
    path: '/UYELER/ARGE/WEBLAB',
    attributes,
  });
  const leads = (
    can: Record<string, boolean> = { 'members.write': true, 'team.settings': true },
  ) => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'lead', groups: ['/UYELER/ARGE/WEBLAB/LIDERLER'] },
    });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': false },
      managedTeams: [{ id: 'g1', path: '/UYELER/ARGE/WEBLAB', code: 'WEBLAB' }],
    });
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([
      { id: 'g1', code: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB', can },
    ]);
  };
  const choice = (name: RegExp) => screen.findByRole('radio', { name });

  beforeEach(() => {
    section = 'settings';
    jest.clearAllMocks();
    (identityApi.members as jest.Mock).mockResolvedValue([]);
    (identityApi.groupRoles as jest.Mock).mockRejectedValue(new ProblemError(403, 'Forbidden'));
    (identityApi.setTeamSettings as jest.Mock).mockResolvedValue({
      competitionManagers: 'leaders',
    });
  });

  it('reads the Leaders by default and all members only on true', async () => {
    leads();
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    const view = render(<GroupPage />);
    expect(await choice(/Liderler ve koordinatörler/)).toBeChecked();
    expect(screen.getByRole('radio', { name: /Tüm üyeler/ })).not.toBeChecked();
    view.unmount();

    (identityApi.getGroup as jest.Mock).mockResolvedValue(
      weblab({ team_competition_manage: 'TRUE' }),
    );
    render(<GroupPage />);
    expect(await choice(/Tüm üyeler/)).toBeChecked();
    // A Team setting, not an extra attribute
    expect(screen.queryByText('team_competition_manage')).toBeNull();
  });

  it.each([
    ['publishes results', { 'competition.publish': false }, true],
    ['does not yet', { 'competition.manage': false }, false],
  ])('says members publish results only over a core that %s', async (_, can, publishes) => {
    leads();
    const own = await capabilitiesApi.get();
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ ...own, otherTeams: { can } });
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    render(<GroupPage />);
    const said = publishes
      ? /puan girer ve sonucu ilan eder\. Arşivleyemez, yarışmacının adını gizleyemez\.$/
      : /yarışmacı ekler ve puan girer\. Arşivleyemez\.$/;
    expect(await screen.findByText(said)).toBeInTheDocument();
  });

  it('says members put them into the Team’s Series, not set it up, once core has Series', async () => {
    leads();
    const own = await capabilitiesApi.get();
    const can = { 'competition.publish': false, 'series.manage': false };
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ ...own, otherTeams: { can } });
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    render(<GroupPage />);
    expect(
      await screen.findByText(
        /sonucu ilan eder ve yarışmayı ekibin serisine bağlar\. Arşivleyemez, yarışmacının adını gizleyemez, seri ayarını değiştiremez\.$/,
      ),
    ).toBeInTheDocument();
  });

  it('asks on Kaydet before letting all members manage them, and writes only on the answer', async () => {
    leads();
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await choice(/Tüm üyeler/));
    expect(identityApi.setTeamSettings).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'WEBLAB ekibinin yarışmalarını tüm üyeler yönetsin mi?',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(identityApi.setTeamSettings).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Tüm üyelere aç',
      }),
    );
    await waitFor(() =>
      expect(identityApi.setTeamSettings).toHaveBeenCalledWith('g1', {
        competitionManagers: 'members',
      }),
    );
    expect(await screen.findByText('Ayarlar kaydedildi')).toBeInTheDocument();
    // A Leader without group.write writes no profile
    expect(identityApi.updateGroup).not.toHaveBeenCalled();
  });

  it('narrows to the Leaders on Kaydet without asking', async () => {
    leads();
    (identityApi.getGroup as jest.Mock).mockResolvedValue(
      weblab({ team_competition_manage: 'true' }),
    );
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await choice(/Liderler ve koordinatörler/));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(identityApi.setTeamSettings).toHaveBeenCalledWith('g1', {
        competitionManagers: 'leaders',
      }),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await screen.findByText('Ayarlar kaydedildi')).toBeInTheDocument();
  });

  it('puts the choice back with Vazgeç', async () => {
    leads();
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await choice(/Tüm üyeler/));
    await user.click(screen.getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByRole('radio', { name: /Liderler ve koordinatörler/ })).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
  });

  it('says the rights could not be read when core’s managed tree fails', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'lead', groups: ['/UYELER/ARGE/WEBLAB/LIDERLER'] },
    });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': false },
      managedTeams: [{ id: 'g1', path: '/UYELER/ARGE/WEBLAB', code: 'WEBLAB' }],
    });
    (identityApi.managedGroups as jest.Mock).mockRejectedValue(
      new ProblemError(503, 'Unavailable'),
    );
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    render(<GroupPage />);
    expect(await screen.findByText('Yetkin okunamadı; sayfayı yenile.')).toBeInTheDocument();
    expect(screen.queryByText(/Bu ayarları ekibin liderleri/)).toBeNull();
    expect(screen.getByRole('radio', { name: /Tüm üyeler/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('says core’s refusal of a narrowing on the page', async () => {
    leads();
    (identityApi.getGroup as jest.Mock).mockResolvedValue(
      weblab({ team_competition_manage: 'true' }),
    );
    (identityApi.setTeamSettings as jest.Mock).mockRejectedValue(
      new ProblemError(503, 'Service Unavailable'),
    );
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await choice(/Liderler ve koordinatörler/));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('Ayarlar kaydedildi')).toBeNull();
  });

  it('keeps it read-only, with the reason, without core’s team.settings', async () => {
    // members.write alone is not the settings rule: core answers team.settings for it
    leads({ 'members.write': true, 'team.settings': false });
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    const user = userEvent.setup();
    render(<GroupPage />);
    const members = await choice(/Tüm üyeler/);
    expect(await screen.findByText(/Bu ayarları ekibin liderleri/)).toBeInTheDocument();
    await user.click(members);
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
    expect(identityApi.setTeamSettings).not.toHaveBeenCalled();
  });

  it('lets Privileged change it on any Team', async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'group.write': true } });
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
    (identityApi.getGroup as jest.Mock).mockResolvedValue(
      weblab({ team_competition_manage: 'true' }),
    );
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await choice(/Liderler ve koordinatörler/));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(identityApi.setTeamSettings).toHaveBeenCalledWith('g1', {
        competitionManagers: 'leaders',
      }),
    );
    expect(identityApi.updateGroup).not.toHaveBeenCalled();
    expect(screen.queryByText(/Bu ayarları ekibin liderleri/)).toBeNull();
  });
});

describe('Group detail: the Team’s names, descriptions and logo', () => {
  const SAVED = {
    display_name_tr: 'Web',
    description_tr: 'Eski metin',
    logo_media_id: 'logo-1',
    team_competition_manage: 'true',
    slack_channel: '#weblab',
  };
  const weblab = (attributes: Record<string, string> = SAVED) => ({
    id: 'g1',
    name: 'WEBLAB',
    path: '/UYELER/ARGE/WEBLAB',
    attributes,
  });
  const media = (id: string) => ({ id, url: `images/${id}.webp`, purpose: 'team_logo' });
  const leads = (can: Record<string, boolean> = { 'team.settings': true }) => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'lead', groups: ['/UYELER/ARGE/WEBLAB/LIDERLER'] },
    });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': false },
      managedTeams: [{ id: 'g1', path: '/UYELER/ARGE/WEBLAB', code: 'WEBLAB' }],
    });
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([
      { id: 'g1', code: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB', can },
    ]);
  };
  const png = () => new File(['x'], 'logo.png', { type: 'image/png' });
  const save = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole('button', { name: 'Kaydet' }));

  beforeEach(() => {
    section = 'settings';
    jest.clearAllMocks();
    (identityApi.hasTeamProfile as jest.Mock).mockResolvedValue(true);
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    (identityApi.members as jest.Mock).mockResolvedValue([]);
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
    (identityApi.updateGroup as jest.Mock).mockResolvedValue(undefined);
    (identityApi.setTeamProfile as jest.Mock).mockResolvedValue({});
    (mediaApi.get as jest.Mock).mockImplementation((id: string) => Promise.resolve(media(id)));
  });

  it('lets the Leader change them and sends only what changed', async () => {
    leads();
    const user = userEvent.setup();
    render(<GroupPage />);
    expect(await screen.findByRole('img', { name: 'Ekip logosu' })).toHaveAttribute(
      'src',
      expect.stringMatching(/images\/logo-1\.webp$/),
    );
    expect(screen.getByLabelText('Grup kodu')).toBeDisabled();
    const text = screen.getByLabelText('Açıklama (Türkçe)');
    await user.clear(text);
    await user.type(text, 'Yeni{Enter}metin');
    await user.clear(screen.getByLabelText('Görünen ad (Türkçe)'));
    await save(user);
    await waitFor(() =>
      expect(identityApi.setTeamProfile).toHaveBeenCalledWith('g1', {
        displayNameTr: null,
        descriptionTr: 'Yeni metin',
      }),
    );
    expect(identityApi.updateGroup).not.toHaveBeenCalled();
    expect(identityApi.setTeamSettings).not.toHaveBeenCalled();
  });

  it('counts characters as core does and keeps a too long text off the wire', async () => {
    leads({ 'team.settings': true });
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab({}));
    const user = userEvent.setup();
    render(<GroupPage />);
    const name = await screen.findByLabelText('Görünen ad (İngilizce)');
    await waitFor(() => expect(name).toBeEnabled());
    await user.click(name);
    await user.paste('🚀'.repeat(64));
    expect(screen.getByText('64/64')).toBeInTheDocument();
    await user.paste('a');
    expect(screen.getByText('65/64')).toBeInTheDocument();
    await save(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Görünen ad (İngilizce) en çok 64 karakter olabilir.',
    );
    expect(identityApi.setTeamProfile).not.toHaveBeenCalled();
  });

  it('uploads a logo, shows it and saves it with Kaydet', async () => {
    leads();
    (mediaApi.upload as jest.Mock).mockResolvedValue(media('logo-2'));
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.upload(await screen.findByLabelText('Logo seç'), png());
    expect(mediaApi.upload).toHaveBeenCalledWith(expect.any(File), 'team_logo');
    await waitFor(() =>
      expect(screen.getByRole('img', { name: 'Ekip logosu' })).toHaveAttribute(
        'src',
        expect.stringMatching(/logo-2/),
      ),
    );
    expect(identityApi.setTeamProfile).not.toHaveBeenCalled();
    await save(user);
    await waitFor(() =>
      expect(identityApi.setTeamProfile).toHaveBeenCalledWith('g1', { logoMediaId: 'logo-2' }),
    );
  });

  it('waits for the logo’s upload before Kaydet', async () => {
    leads();
    let arrive: (value: unknown) => void = () => undefined;
    (mediaApi.upload as jest.Mock).mockReturnValue(new Promise((done) => (arrive = done)));
    const user = userEvent.setup();
    render(<GroupPage />);
    const picker = await screen.findByLabelText('Logo seç');
    await user.type(screen.getByLabelText('Görünen ad (Türkçe)'), ' Lab');
    await user.upload(picker, png());
    expect(screen.getByRole('button', { name: 'Kaydet' })).toBeDisabled();
    await user.type(screen.getByLabelText('Görünen ad (Türkçe)'), '{Enter}');
    expect(identityApi.setTeamProfile).not.toHaveBeenCalled();
    arrive(media('logo-2'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Kaydet' })).toBeEnabled());
    await save(user);
    await waitFor(() =>
      expect(identityApi.setTeamProfile).toHaveBeenCalledWith('g1', {
        displayNameTr: 'Web Lab',
        logoMediaId: 'logo-2',
      }),
    );
  });

  it('keeps the caret where Enter was pressed in the middle of the description', async () => {
    leads();
    const user = userEvent.setup();
    render(<GroupPage />);
    const text = (await screen.findByLabelText('Açıklama (Türkçe)')) as HTMLTextAreaElement;
    await waitFor(() => expect(text).toBeEnabled());
    await user.type(text, '{Enter}bir ', { initialSelectionStart: 4, initialSelectionEnd: 5 });
    expect(text).toHaveValue('Eski bir metin');
    expect(text.selectionStart).toBe('Eski bir '.length);
  });

  it('says a character core refuses before anything is written', async () => {
    const user = userEvent.setup();
    render(<GroupPage />);
    await screen.findByRole('region', { name: 'Logo' });
    await user.click(screen.getByRole('switch', { name: /Ekip kapı taraması/ }));
    await user.type(screen.getByLabelText('Açıklama (Türkçe)'), ' <b>');
    await save(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Açıklama (Türkçe): satır sonu, < ve > gibi karakterler kullanılamaz.',
    );
    expect(identityApi.updateGroup).not.toHaveBeenCalled();
    expect(identityApi.setTeamProfile).not.toHaveBeenCalled();
  });

  it('reads the Group again when only the first write went through, and keeps the rest typed', async () => {
    (identityApi.setTeamProfile as jest.Mock).mockRejectedValueOnce(
      new ProblemError(503, 'Unavailable', { code: 'team_code_unavailable' }),
    );
    (identityApi.updateGroup as jest.Mock).mockImplementation((_, body) => {
      (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab(body.attributes));
      return Promise.resolve();
    });
    const user = userEvent.setup();
    render(<GroupPage />);
    await screen.findByRole('region', { name: 'Logo' });
    await user.click(screen.getByRole('switch', { name: /Ekip kapı taraması/ }));
    await user.type(screen.getByLabelText('Görünen ad (Türkçe)'), ' Lab');
    await save(user);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Görünen ad (Türkçe)')).toHaveValue('Web Lab');
    expect(screen.getByRole('switch', { name: /Ekip kapı taraması/ })).toBeChecked();
    // Only what is left goes the second time
    await waitFor(() => expect(screen.getByRole('button', { name: 'Kaydet' })).toBeEnabled());
    await save(user);
    await waitFor(() => expect(identityApi.setTeamProfile).toHaveBeenCalledTimes(2));
    expect(identityApi.setTeamProfile).toHaveBeenLastCalledWith('g1', { displayNameTr: 'Web Lab' });
    expect(identityApi.updateGroup).toHaveBeenCalledTimes(1);
  });

  it('keeps what is typed when Yenile reads the Group again, and shows the rest as it is now', async () => {
    const user = userEvent.setup();
    render(<GroupPage />);
    await screen.findByRole('region', { name: 'Logo' });
    await user.click(screen.getByRole('switch', { name: /Ekip kapı taraması/ }));
    await user.type(screen.getByLabelText('Görünen ad (Türkçe)'), ' Lab');
    (identityApi.getGroup as jest.Mock).mockResolvedValue(
      weblab({ ...SAVED, description_tr: 'Başkasının metni' }),
    );
    await user.click(screen.getByRole('button', { name: 'Yenile' }));
    await waitFor(() =>
      expect(screen.getByLabelText('Açıklama (Türkçe)')).toHaveValue('Başkasının metni'),
    );
    expect(screen.getByLabelText('Görünen ad (Türkçe)')).toHaveValue('Web Lab');
    expect(screen.getByRole('switch', { name: /Ekip kapı taraması/ })).toBeChecked();
  });

  describe('Gelişmiş, while another manager changes a row there', () => {
    type User = ReturnType<typeof userEvent.setup>;
    const add = async (user: User) => {
      await user.click(screen.getByRole('button', { name: 'Öznitelik ekle' }));
      await user.type(screen.getAllByLabelText('Anahtar')[2], 'oda');
      await user.type(screen.getAllByLabelText('Değer')[2], 'B-12');
    };
    const remove = (user: User) =>
      user.click(screen.getByRole('button', { name: 'slack_channel: kaldır' }));
    const change = async (user: User) => {
      await user.clear(screen.getAllByLabelText('Değer')[0]);
      await user.type(screen.getAllByLabelText('Değer')[0], '#buradaki');
    };

    it.each([
      ['a row added here', add, { takvim: 'yeni' }, ['#weblab', 'yeni', 'B-12']],
      ['a row removed here', remove, { takvim: 'yeni' }, ['yeni']],
      ['the same row changed here', change, { slack_channel: '#oradaki' }, ['#buradaki', 'eski']],
      ['a row it took away', add, { takvim: undefined }, ['#weblab', 'B-12']],
    ])('keeps %s and shows the rest as it is now', async (_, edit, theirs, values) => {
      const stored = { ...SAVED, takvim: 'eski' };
      (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab(stored));
      const user = userEvent.setup();
      render(<GroupPage />);
      await screen.findByRole('region', { name: 'Logo' });
      await user.click(screen.getByRole('button', { name: /Göster/ }));
      await edit(user);
      const now = JSON.parse(
        JSON.stringify({ ...stored, ...theirs, description_tr: 'Yeni metin' }),
      ) as Record<string, string>;
      (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab(now));
      await user.click(screen.getByRole('button', { name: 'Yenile' }));
      await screen.findByDisplayValue('Yeni metin');
      expect(
        screen.getAllByLabelText('Değer').map((field) => (field as HTMLInputElement).value),
      ).toEqual(values);
    });
  });

  it('shows the Group as core kept it once everything typed is saved', async () => {
    (identityApi.getGroup as jest.Mock).mockImplementation(() => Promise.resolve(weblab()));
    const user = userEvent.setup();
    render(<GroupPage />);
    await screen.findByRole('region', { name: 'Logo' });
    // core keeps the text without the space: nothing in the Group changes
    await user.type(screen.getByLabelText('Görünen ad (Türkçe)'), ' ');
    await save(user);
    await waitFor(() => expect(screen.getByLabelText('Görünen ad (Türkçe)')).toHaveValue('Web'));
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
  });

  it('takes the logo off', async () => {
    leads();
    const user = userEvent.setup();
    render(<GroupPage />);
    await screen.findByRole('img', { name: 'Ekip logosu' });
    const logo = screen.getByRole('region', { name: 'Logo' });
    await user.click(within(logo).getByRole('button', { name: 'Kaldır' }));
    expect(screen.queryByRole('img', { name: 'Ekip logosu' })).toBeNull();
    await save(user);
    await waitFor(() =>
      expect(identityApi.setTeamProfile).toHaveBeenCalledWith('g1', { logoMediaId: null }),
    );
  });

  it.each([
    [
      413,
      { code: 'media_too_large', fields: { purpose: 'team_logo', maxBytes: 1048576 } },
      'Dosya çok büyük: Ekip logosu için en fazla 1 MB yüklenebilir.',
    ],
    [
      415,
      {
        code: 'media_type_not_allowed',
        fields: { purpose: 'team_logo', allowedTypes: ['image/png', 'image/webp'] },
      },
      'Bu dosya türü Ekip logosu için kabul edilmiyor. Kabul edilenler: PNG, WebP.',
    ],
  ])('says why an upload was refused (%s)', async (status, details, message) => {
    leads();
    (mediaApi.upload as jest.Mock).mockRejectedValue(new ProblemError(status, 'Refused', details));
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.upload(await screen.findByLabelText('Logo seç'), png());
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
  });

  it('says why the logo was not saved and keeps the form', async () => {
    leads();
    (mediaApi.upload as jest.Mock).mockResolvedValue(media('logo-2'));
    (identityApi.setTeamProfile as jest.Mock).mockRejectedValue(
      new ProblemError(422, 'Unprocessable', { code: 'media_not_square' }),
    );
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.upload(await screen.findByLabelText('Logo seç'), png());
    await user.click(await screen.findByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Logo kare olmalı.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kaydet' })).toBeInTheDocument();
  });

  it('carries the logo and the texts as they are now when YK saves the other fields', async () => {
    const user = userEvent.setup();
    render(<GroupPage />);
    await screen.findByRole('region', { name: 'Logo' });
    await user.click(screen.getByRole('button', { name: 'Göster (1)' }));
    expect(screen.queryByDisplayValue('logo_media_id')).toBeNull();
    // A Leader changed both after YK opened the page
    (identityApi.getGroup as jest.Mock).mockResolvedValue(
      weblab({ ...SAVED, description_tr: 'Liderin metni', logo_media_id: 'logo-9' }),
    );
    await user.click(screen.getByRole('switch', { name: /Ekip kapı taraması/ }));
    const english = screen.getByLabelText('Görünen ad (İngilizce)');
    await user.type(english, 'Web lab');
    await save(user);
    await waitFor(() =>
      expect(identityApi.setTeamProfile).toHaveBeenCalledWith('g1', { displayNameEn: 'Web lab' }),
    );
    expect(identityApi.getGroup).toHaveBeenCalledWith('g1', true);
    expect(identityApi.updateGroup).toHaveBeenCalledWith('g1', {
      name: 'WEBLAB',
      attributes: {
        ...SAVED,
        team_door_scan: 'true',
        description_tr: 'Liderin metni',
        logo_media_id: 'logo-9',
      },
    });
  });

  it('writes the whole map only for the fields the profile route does not take', async () => {
    const user = userEvent.setup();
    render(<GroupPage />);
    await screen.findByRole('region', { name: 'Logo' });
    await user.type(screen.getByLabelText('Görünen ad (Türkçe)'), ' Lab');
    await save(user);
    await waitFor(() =>
      expect(identityApi.setTeamProfile).toHaveBeenCalledWith('g1', { displayNameTr: 'Web Lab' }),
    );
    expect(identityApi.updateGroup).not.toHaveBeenCalled();
  });

  it('takes the logo as no typed attribute', async () => {
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('button', { name: 'Göster (1)' }));
    await user.click(screen.getByRole('button', { name: 'Öznitelik ekle' }));
    await user.type(screen.getAllByLabelText('Anahtar')[1], 'logo_media_id');
    await save(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('logo buradan değiştirilemez.');
    expect(identityApi.updateGroup).not.toHaveBeenCalled();
  });

  it('shows no trace of it on an older core, whose texts YK saves as before', async () => {
    (identityApi.hasTeamProfile as jest.Mock).mockResolvedValue(false);
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.type(await screen.findByLabelText('Görünen ad (Türkçe)'), ' Lab');
    await waitFor(() => expect(identityApi.hasTeamProfile).toHaveBeenCalledWith('g1'));
    expect(screen.queryByRole('region', { name: 'Logo' })).toBeNull();
    expect(screen.queryByText('7/64')).toBeNull();
    await save(user);
    await waitFor(() =>
      expect(identityApi.updateGroup).toHaveBeenCalledWith('g1', {
        name: 'WEBLAB',
        attributes: { ...SAVED, display_name_tr: 'Web Lab' },
      }),
    );
    expect(identityApi.setTeamProfile).not.toHaveBeenCalled();
  });

  it('leaves the Leader’s page read-only on an older core', async () => {
    leads();
    (identityApi.hasTeamProfile as jest.Mock).mockResolvedValue(false);
    render(<GroupPage />);
    await waitFor(() => expect(identityApi.hasTeamProfile).toHaveBeenCalled());
    expect(screen.getByLabelText('Görünen ad (Türkçe)')).toBeDisabled();
    expect(screen.queryByRole('region', { name: 'Logo' })).toBeNull();
  });

  it.each([
    ['a Leader of a Sub-team or of a protected Team', () => leads({ 'team.settings': false })],
    [
      'DK',
      () => {
        leads({ 'team.settings': false });
        (useAuth as jest.Mock).mockReturnValue({ user: { id: 'dk', groups: ['/UYELER/DK'] } });
      },
    ],
  ])('shows %s nothing of it and asks core nothing', async (_, who) => {
    who();
    render(<GroupPage />);
    expect(await screen.findByText(/Bu ayarları ekibin liderleri/)).toBeInTheDocument();
    expect(screen.getByLabelText('Açıklama (Türkçe)')).toBeDisabled();
    expect(screen.queryByRole('region', { name: 'Logo' })).toBeNull();
    expect(identityApi.hasTeamProfile).not.toHaveBeenCalled();
  });

  it('keeps a group that is no Team on the whole map', async () => {
    (identityApi.getGroup as jest.Mock).mockResolvedValue({
      id: 'g1',
      name: 'YK',
      path: '/UYELER/YK',
      attributes: {},
    });
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.type(await screen.findByLabelText('Görünen ad (Türkçe)'), 'Yönetim');
    await save(user);
    await waitFor(() =>
      expect(identityApi.updateGroup).toHaveBeenCalledWith('g1', {
        name: 'YK',
        attributes: { display_name_tr: 'Yönetim' },
      }),
    );
    expect(identityApi.hasTeamProfile).not.toHaveBeenCalled();
    expect(identityApi.setTeamProfile).not.toHaveBeenCalled();
  });
});

describe('Group detail: Leaders and Sub-teams (ekip yetki devri 11)', () => {
  const weblab = { id: 'g1', name: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB' };
  const node = (can: Record<string, boolean>, childCan: Record<string, boolean>) => ({
    id: 'g1',
    code: 'WEBLAB',
    path: '/UYELER/ARGE/WEBLAB',
    can,
    children: [
      {
        id: 'g-fe',
        code: 'FRONTEND',
        path: '/UYELER/ARGE/WEBLAB/FRONTEND',
        memberCount: 3,
        leaderCount: 1,
        can: childCan,
        children: [],
      },
    ],
  });
  const ALL = {
    'group.read': true,
    'members.write': true,
    'leaders.write': true,
    'subteams.write': true,
    'code.write': true,
    'team.delete': true,
    'team.move': true,
    'team.settings': true,
  };

  beforeEach(() => {
    section = 'leaders';
    jest.clearAllMocks();
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab);
    (identityApi.members as jest.Mock).mockResolvedValue([]);
    (identityApi.teamLeaders as jest.Mock).mockResolvedValue([
      {
        id: 'u-lid',
        firstName: 'Lider',
        lastName: 'K',
        email: 'lider@example.com',
        kind: 'LIDERLER',
        groupId: 'g-lid',
      },
    ]);
  });

  it('reads core’s tree for Privileged on a Team and offers what core allows', async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.read': true, 'group.write': true },
      managedTeams: [],
    });
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([node(ALL, ALL)]);
    render(<GroupPage />);
    expect(await screen.findByRole('button', { name: 'Lider ata' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Alt ekip aç' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'FRONTEND' })).toHaveAttribute('href', '/groups/g-fe');
    expect(screen.getByRole('button', { name: 'Kodu değiştir' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Taşı' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sil' })).toBeInTheDocument();
    expect(identityApi.teamLeaders).toHaveBeenCalledWith('g1');
  });

  it('gives a Privileged reader (DK) the lists without a write', async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'dk', groups: ['/UYELER/DK'] } });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.read': true, 'group.write': false },
      managedTeams: [],
    });
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
    const read = { 'group.read': true };
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([node(read, read)]);
    render(<GroupPage />);
    expect(await screen.findByText('Lider · lider@example.com')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'FRONTEND' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lider ata' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Alt ekip aç' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sil' })).toBeNull();
  });

  it('gives a Team’s own Leader its Sub-teams’ actions and its own Leaders read-only', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'lead', groups: ['/UYELER/ARGE/WEBLAB/LIDERLER'] },
    });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': false },
      managedTeams: [{ id: 'g1', path: '/UYELER/ARGE/WEBLAB', code: 'WEBLAB' }],
    });
    (identityApi.groupRoles as jest.Mock).mockRejectedValue(new ProblemError(403, 'Forbidden'));
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([
      node(
        {
          ...ALL,
          'leaders.write': false,
          'code.write': false,
          'team.delete': false,
          'team.move': false,
        },
        { ...ALL, 'code.write': false },
      ),
    ]);
    render(<GroupPage />);
    expect(
      await screen.findByText('Bu ekibin liderlerini üst ekibin liderleri ya da YK değiştirir.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lider ata' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Alt ekip aç' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'FRONTEND' })).toHaveAttribute('href', '/groups/g-fe');
    expect(screen.getByRole('button', { name: 'Taşı' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kodu değiştir' })).toBeNull();
    expect(screen.getByText('Alt ekip kodunu YK değiştirir.')).toBeInTheDocument();
  });

  it('offers no Leaders page while core names no managed Team (team delegation off)', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'lead', groups: ['/UYELER/ARGE/WEBLAB/LIDERLER'] },
    });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: {}, managedTeams: [] });
    (identityApi.groupRoles as jest.Mock).mockRejectedValue(new ProblemError(403, 'Forbidden'));
    render(<GroupPage which="members" />);
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    expect(await screen.findByRole('link', { name: /Üyeler/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Liderler ve alt ekipler/ })).toBeNull();
    expect(identityApi.managedGroups).not.toHaveBeenCalled();
    expect(identityApi.teamLeaders).not.toHaveBeenCalled();
  });
});

describe('Group Üyeler: role, term end and when added (Paket 2)', () => {
  const weblab = { id: 'g1', name: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB' };
  const people = [
    { id: 'u-ada', firstName: 'Ada', lastName: 'L', email: 'ada@example.com' },
    {
      id: 'u-cem',
      firstName: 'Cem',
      lastName: 'D',
      email: 'cem@example.com',
      sourceGroupId: 'g-koor',
      sourceGroupPath: '/UYELER/ARGE/WEBLAB/KOORDINATORLER',
    },
    {
      id: 'u-lid',
      firstName: 'Lale',
      lastName: 'K',
      email: 'lale@example.com',
      sourceGroupId: 'g-lid',
      sourceGroupPath: '/UYELER/ARGE/WEBLAB/LIDERLER',
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    section = 'members';
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'yk', groups: ['/UYELER/YK'] } });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': true, 'group.read': true, 'audit.read': true, 'user.read': true },
    });
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab);
    (identityApi.members as jest.Mock).mockResolvedValue(people);
    (identityApi.groupRoles as jest.Mock).mockResolvedValue([]);
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([
      {
        id: 'g1',
        code: 'WEBLAB',
        path: '/UYELER/ARGE/WEBLAB',
        memberCount: 3,
        leaderCount: 2,
        can: { 'members.write': true },
        children: [],
      },
    ]);
    (identityApi.teamLeaders as jest.Mock).mockResolvedValue([
      { ...people[2], kind: 'LIDERLER', groupId: 'g-lid' },
      { ...people[1], kind: 'KOORDINATORLER', groupId: 'g-koor' },
    ]);
    (identityApi.groupAudit as jest.Mock).mockResolvedValue({
      items: [
        {
          id: 'a1',
          occurredAt: '2026-11-12T09:00:00Z',
          action: 'member.add',
          outcome: 'ok',
          target: { id: 'u-ada', displayName: 'Ada L' },
        },
      ],
      next: null,
    });
    (managementMembershipsApi.list as jest.Mock).mockResolvedValue([
      {
        id: 't1',
        userId: 'u-cem',
        firstName: 'Cem',
        lastName: 'D',
        groupId: 'g-koor',
        groupPath: '/UYELER/ARGE/WEBLAB/KOORDINATORLER',
        role: 'team-leaders',
        status: 'expiring',
        endsAt: '2026-12-01T20:59:59Z',
      },
    ]);
  });

  it('lists the Leaders first with their role, the term end and the add date core knows', async () => {
    render(<GroupPage />);
    const rows = await screen.findAllByRole('link', { name: /^(Ada L|Cem D|Lale K)$/ });
    expect(rows.map((row) => row.getAttribute('href'))).toEqual([
      '/users/u-lid',
      '/users/u-cem',
      '/users/u-ada',
    ]);
    expect(screen.getAllByText('Lider').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Koordinatör').length).toBeGreaterThan(0);
    expect(await screen.findByText('Bitiyor')).toBeInTheDocument();
    expect(await screen.findByText('12 Kas 2026')).toBeInTheDocument();
    expect(identityApi.groupAudit).toHaveBeenCalledWith('g1', {
      actions: ['member.add', 'leader.add'],
      limit: 100,
    });
  });

  it('marks who has not paid this year and counts them, with no amount', async () => {
    (identityApi.members as jest.Mock).mockResolvedValue(
      people.map((m) => ({ ...m, yearMember: m.id === 'u-ada' })),
    );
    render(<GroupPage />);
    const row = async (name: string) =>
      (await screen.findByRole('link', { name })).closest<HTMLElement>('[role="row"]')!;
    expect(await row('Cem D')).toHaveTextContent('Üye değil');
    expect(await row('Lale K')).toHaveTextContent('Üye değil');
    expect(await row('Ada L')).not.toHaveTextContent('Üye değil');
    expect(screen.queryByText(/TL/)).toBeNull();
    expect(screen.getByRole('button', { name: /^Üye olmayanlar\s*2$/ })).toBeInTheDocument();
  });

  it('counts everyone with an account as people, not as members', async () => {
    (identityApi.getGroup as jest.Mock).mockResolvedValue({
      id: 'g1',
      name: 'UYELER',
      path: '/UYELER',
      attributes: { display_name_tr: 'Üyeler' },
    });
    (identityApi.members as jest.Mock).mockResolvedValue(
      people.map((m) => ({ ...m, yearMember: m.id === 'u-ada' })),
    );
    render(<GroupPage />);
    expect(await screen.findByRole('heading', { name: /Kayıtlı kişiler/ })).toBeInTheDocument();
    expect(screen.getByText('3 kişi')).toBeInTheDocument();
    expect(screen.queryByText('3 üye')).toBeNull();
  });

  it('says nothing of the year when core does not tell', async () => {
    render(<GroupPage />);
    await screen.findByRole('link', { name: 'Ada L' });
    expect(screen.queryByText('Üye değil')).toBeNull();
    expect(screen.queryByRole('button', { name: /Üye olmayanlar/ })).toBeNull();
  });

  it('takes the chosen members out together, asking once', async () => {
    (identityApi.removeMember as jest.Mock).mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('checkbox', { name: 'Ada L seç' }));
    await user.click(screen.getByRole('checkbox', { name: 'Cem D seç' }));
    await user.click(screen.getByRole('button', { name: 'Gruptan çıkar' }));
    const ask = await screen.findByRole('alertdialog', {
      name: '2 kişi WEBLAB grubundan çıkarılsın mı?',
    });
    expect(identityApi.removeMember).not.toHaveBeenCalled();
    await user.click(within(ask).getByRole('button', { name: 'Gruptan çıkar' }));
    await waitFor(() => expect(identityApi.removeMember).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('2 üye çıkarıldı')).toBeInTheDocument();
  });

  it('keeps the members core refused chosen after a partial removal', async () => {
    (identityApi.removeMember as jest.Mock).mockImplementation((_group: string, userId: string) =>
      userId === 'u-cem' ? Promise.reject(new ProblemError(403, 'Forbidden')) : Promise.resolve(),
    );
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('checkbox', { name: 'Ada L seç' }));
    await user.click(screen.getByRole('checkbox', { name: 'Cem D seç' }));
    await user.click(screen.getByRole('button', { name: 'Gruptan çıkar' }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Gruptan çıkar' }));
    expect(await within(ask).findByRole('alert')).toHaveTextContent('Cem D:');
    await user.click(within(ask).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('checkbox', { name: 'Ada L seç' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Cem D seç' })).toBeChecked();
    // The reason stays on the row that stayed, until the row is let go
    expect(screen.getByText('Bu işlem için yetkin yok.')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Cem D seç' }));
    await user.click(screen.getByRole('checkbox', { name: 'Cem D seç' }));
    expect(screen.queryByText('Bu işlem için yetkin yok.')).toBeNull();
  });

  it('sends ten removals with at most four in flight and puts focus back on the page', async () => {
    const many = Array.from({ length: 10 }, (_, at) => ({
      id: `u-${at}`,
      firstName: `Kişi${at}`,
      lastName: 'Y',
      email: `k${at}@example.com`,
    }));
    let left = many;
    let inFlight = 0;
    let most = 0;
    (identityApi.members as jest.Mock).mockImplementation(() => Promise.resolve(left));
    (identityApi.removeMember as jest.Mock).mockImplementation(async (_group, userId: string) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
      left = left.filter((m) => m.id !== userId);
    });
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('checkbox', { name: 'Sayfadakilerin hepsini seç' }));
    await user.click(screen.getByRole('button', { name: 'Gruptan çıkar' }));
    const ask = await screen.findByRole('alertdialog', {
      name: '10 kişi WEBLAB grubundan çıkarılsın mı?',
    });
    expect(ask).toHaveTextContent('ve 7 kişi daha.');
    await user.click(within(ask).getByRole('button', { name: 'Gruptan çıkar' }));
    expect(await screen.findByText('10 üye çıkarıldı')).toBeInTheDocument();
    expect(identityApi.removeMember).toHaveBeenCalledTimes(10);
    expect(most).toBe(4);
    expect(await screen.findByText('Henüz üye yok')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Üye ekle' })).toHaveFocus());
  });

  it('believes the list, not a lost answer: who is out is not asked for again', async () => {
    let left = people;
    (identityApi.members as jest.Mock).mockImplementation(() => Promise.resolve(left));
    // core took Lale out, but the answer never came
    (identityApi.removeMember as jest.Mock).mockImplementation((_group, userId: string) => {
      left = left.filter((m) => m.id !== userId);
      return Promise.reject(new TypeError('Failed to fetch'));
    });
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('checkbox', { name: 'Lale K seç' }));
    await user.click(screen.getByRole('button', { name: 'Gruptan çıkar' }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Gruptan çıkar' }));
    expect(await screen.findByText('Üye çıkarıldı')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByRole('checkbox', { name: 'Lale K seç' })).toBeNull();
  });

  it('does not ask again for a Leader who is still listed as a member after a lost answer', async () => {
    let now: { id: string; sourceGroupPath?: string }[] = people;
    (identityApi.members as jest.Mock).mockImplementation(() => Promise.resolve(now));
    // Cem sits in the Leader group and in the Team: the first removal leaves the Team's membership
    (identityApi.removeMember as jest.Mock).mockImplementation(() => {
      now = people.map((m) =>
        m.id === 'u-cem' ? { ...m, sourceGroupPath: '/UYELER/ARGE/WEBLAB' } : m,
      );
      return Promise.reject(new TypeError('Failed to fetch'));
    });
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('checkbox', { name: 'Cem D seç' }));
    await user.click(screen.getByRole('button', { name: 'Gruptan çıkar' }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Gruptan çıkar' }));
    expect(await screen.findByText('Üye çıkarıldı')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(await screen.findByRole('checkbox', { name: 'Cem D seç' })).not.toBeChecked();
    expect(identityApi.removeMember).toHaveBeenCalledTimes(1);
  });

  it('opens no second question while a removal still runs, also after leaving the page', async () => {
    let answer: () => void = () => {};
    (identityApi.removeMember as jest.Mock).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
    );
    const user = userEvent.setup();
    const first = render(<GroupPage />);
    await user.click(await screen.findByRole('checkbox', { name: 'Ada L seç' }));
    await user.click(screen.getByRole('button', { name: 'Gruptan çıkar' }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Gruptan çıkar' }));
    first.unmount();

    render(<GroupPage />);
    await user.click(await screen.findByRole('checkbox', { name: 'Cem D seç' }));
    await user.click(screen.getByRole('button', { name: 'Gruptan çıkar' }));
    expect(
      await screen.findByText('Önceki çıkarma sürüyor. Bitince tekrar dene.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(identityApi.removeMember).toHaveBeenCalledTimes(1);

    await act(async () => answer());
    await user.click(screen.getByRole('button', { name: 'Gruptan çıkar' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  });

  it('says the Team would have no Leader left before taking them all out', async () => {
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(await screen.findByRole('checkbox', { name: 'Cem D seç' }));
    await user.click(screen.getByRole('checkbox', { name: 'Lale K seç' }));
    await waitFor(() => expect(screen.getAllByText('Koordinatör').length).toBeGreaterThan(0));
    await user.click(screen.getByRole('button', { name: 'Gruptan çıkar' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Ekibin lideri kalmaz.');
  });

  it('shows the overview’s figures, each opening its page, and the latest changes', async () => {
    render(<GroupPage which="overview" />);
    const members = await screen.findByRole('link', { name: /^Üye\s*3/ });
    expect(members).toHaveAttribute('href', '/groups/g1/members');
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /^Lider\s*2/ })).toHaveAttribute(
        'href',
        '/groups/g1/leaders',
      ),
    );
    expect(await screen.findByText('Üye eklendi: Ada L')).toBeInTheDocument();
  });

  it('names a change made in Keycloak’s console and where it came from', async () => {
    const byConsole = { id: 'm-1', displayName: '', basis: 'console', client: 'keycloak:master' };
    (identityApi.groupAudit as jest.Mock).mockResolvedValue({
      items: [
        {
          id: 'k1',
          occurredAt: '2026-12-20T09:00:00Z',
          action: 'group.roles',
          outcome: 'ok',
          actor: byConsole,
          via: 'console',
          group: { id: 'g1', path: '/UYELER/ARGE/WEBLAB', currentPath: '/UYELER/ARGE/WEBLAB' },
        },
        {
          id: 'k2',
          occurredAt: '2026-12-19T09:00:00Z',
          action: 'member.add',
          outcome: 'ok',
          actor: byConsole,
          via: 'console',
          target: { id: 'u-ada', displayName: 'Ada L' },
          group: {
            id: 'g-lid',
            path: '/UYELER/ARGE/WEBLAB/LIDERLER',
            currentPath: '/UYELER/ARGE/WEBLAB/LIDERLER',
          },
        },
      ],
      next: null,
    });
    render(<GroupPage which="audit" />);
    expect(await screen.findByText('Roller değişti')).toBeInTheDocument();
    expect(screen.getByText('Yönetici hesabı · Keycloak konsolu')).toBeInTheDocument();
    expect(screen.getByText('Üye eklendi').closest('[role=row]')).toHaveTextContent('Ada L');
    expect(screen.getByText('Yönetici hesabı · Keycloak konsolu · LIDERLER')).toBeInTheDocument();
  });

  it('warns on a Team without a Leader and leads to its Leaders page', async () => {
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([
      {
        id: 'g1',
        code: 'WEBLAB',
        path: '/UYELER/ARGE/WEBLAB',
        memberCount: 3,
        leaderCount: 0,
        can: {},
        children: [],
      },
    ]);
    render(<GroupPage which="overview" />);
    expect(await screen.findByText('Ekibin lideri yok')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Liderler' })).toHaveAttribute(
      'href',
      '/groups/g1/leaders',
    );
  });
});

describe('Group detail: who writes the Team’s News (içerik platformu 15)', () => {
  beforeAll(() => {
    if (typeof window.PointerEvent === 'undefined') {
      Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
    }
  });

  const newsOn = {
    mode: 'on',
    writableTeams: [],
    reviewTeams: [],
    canApprove: false,
    canManage: false,
    canReadAll: false,
    surfaces: [],
  };
  const weblab = (attributes?: Record<string, string>) => ({
    id: 'g1',
    name: 'WEBLAB',
    path: '/UYELER/ARGE/WEBLAB',
    attributes,
  });
  const leads = (news: Record<string, unknown> | null = newsOn) => {
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'lead', groups: ['/UYELER/ARGE/WEBLAB/LIDERLER'] },
    });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': false },
      managedTeams: [{ id: 'g1', path: '/UYELER/ARGE/WEBLAB', code: 'WEBLAB' }],
      ...(news ? { news } : {}),
    });
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([
      {
        id: 'g1',
        code: 'WEBLAB',
        path: '/UYELER/ARGE/WEBLAB',
        can: { 'members.write': true, 'team.settings': true },
      },
    ]);
  };
  const authors = () => screen.findByRole('radiogroup', { name: 'Haber yazabilenler' });

  beforeEach(() => {
    section = 'settings';
    jest.clearAllMocks();
    (identityApi.members as jest.Mock).mockResolvedValue([]);
    (identityApi.groupRoles as jest.Mock).mockRejectedValue(new ProblemError(403, 'Forbidden'));
    (identityApi.setTeamSettings as jest.Mock).mockResolvedValue({
      competitionManagers: 'leaders',
      newsMemberAuthoring: 'members',
    });
  });

  it('reads the Leaders by default and all members only on members', async () => {
    leads();
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    const view = render(<GroupPage />);
    const group = await authors();
    expect(within(group).getByRole('radio', { name: /Liderler ve koordinatörler/ })).toBeChecked();
    view.unmount();

    (identityApi.getGroup as jest.Mock).mockResolvedValue(
      weblab({ team_news_member_authoring: 'members' }),
    );
    render(<GroupPage />);
    expect(within(await authors()).getByRole('radio', { name: /Tüm üyeler/ })).toBeChecked();
    // A Team setting, not an extra attribute
    expect(screen.queryByText('team_news_member_authoring')).toBeNull();
  });

  it('is not offered while core’s News workflow is off', async () => {
    leads(null);
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    render(<GroupPage />);
    await screen.findByRole('radiogroup', { name: 'Yarışmaları kim yönetir' });
    expect(screen.queryByRole('radiogroup', { name: 'Haber yazabilenler' })).toBeNull();
  });

  it('asks on Kaydet before letting all members write, and sends only the News setting', async () => {
    leads();
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(within(await authors()).getByRole('radio', { name: /Tüm üyeler/ }));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'WEBLAB ekibinin haberlerini tüm üyeler yazsın mı?',
    });
    expect(dialog).toHaveTextContent("önce liderlere, sonra YK'ya gider");
    await user.click(within(dialog).getByRole('button', { name: 'Tüm üyelere aç' }));
    await waitFor(() =>
      expect(identityApi.setTeamSettings).toHaveBeenCalledWith('g1', {
        newsMemberAuthoring: 'members',
      }),
    );
    expect(await screen.findByText('Ayarlar kaydedildi')).toBeInTheDocument();
  });

  it('narrows to the Leaders without asking', async () => {
    leads();
    (identityApi.getGroup as jest.Mock).mockResolvedValue(
      weblab({ team_news_member_authoring: 'members' }),
    );
    const user = userEvent.setup();
    render(<GroupPage />);
    await user.click(
      within(await authors()).getByRole('radio', { name: /Liderler ve koordinatörler/ }),
    );
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(identityApi.setTeamSettings).toHaveBeenCalledWith('g1', {
        newsMemberAuthoring: 'leaders',
      }),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows the setting read-only to who does not manage the Team', async () => {
    (useAuth as jest.Mock).mockReturnValue({ user: { id: 'dk', groups: ['/DK'] } });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'group.write': false },
      news: { ...newsOn, canReadAll: true },
    });
    (identityApi.managedGroups as jest.Mock).mockResolvedValue([]);
    (identityApi.getGroup as jest.Mock).mockResolvedValue(weblab());
    render(<GroupPage />);
    const group = await authors();
    for (const radio of within(group).getAllByRole('radio'))
      expect(radio).toHaveAttribute('aria-disabled', 'true');
  });
});
