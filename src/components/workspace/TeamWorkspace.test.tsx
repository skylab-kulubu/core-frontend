import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { TeamWorkspaceLayout, useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { learningApi } from '@/lib/api/workspace-learning';
import { workspacesApi } from '@/lib/api/workspaces';
import { itemsWithoutIcon } from '@/test/menu-icons';

let mockPath = '/my-teams/airlab';
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab' }),
  usePathname: () => mockPath,
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: { summary: jest.fn(), listPolls: jest.fn() },
}));
jest.mock('@/lib/api/workspace-learning', () => ({ learningApi: { courses: jest.fn() } }));
// The Group's own frame reads identity; here it only says which workspace pages it was given
jest.mock('@/components/identity/group/GroupWorkspace', () => ({
  GroupWorkspace: ({
    work = [],
    children,
  }: {
    work?: { label: string }[];
    children: React.ReactNode;
  }) => (
    <div data-testid="group-workspace" data-work={work.map((page) => page.label).join(',')}>
      {children}
    </div>
  ),
}));

const TEAM = {
  id: 'airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'AIR LAB' },
};

function Probe() {
  const workspace = useTeamWorkspace();
  return <p>{workspace ? `çalışma alanı: ${workspace.team.role}` : 'çalışma alanı yok'}</p>;
}

function capabilities(role: string | null, led = false) {
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({
    managedTeams: led ? [{ id: 'airlab', code: 'AIRLAB', path: TEAM.path }] : [],
    workspace: role
      ? { mode: 'pilot', teams: [{ ...TEAM, role }], clubOverview: false }
      : { mode: 'off', teams: [], clubOverview: false },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPath = '/my-teams/airlab';
  // A core without polls, or without courses, answers 404
  (learningApi.courses as jest.Mock).mockRejectedValue(new ProblemError(404, 'Not Found'));
  (workspacesApi.listPolls as jest.Mock).mockRejectedValue(new ProblemError(404, 'Not Found'));
  (workspacesApi.summary as jest.Mock).mockResolvedValue({
    team: TEAM,
    role: 'member',
    can: { read: true },
    subTeams: [],
    settings: { lateAfterMinutes: 10, absenceNoticeExcused: true },
  });
});

it('gives a member the workspace alone: its overview, Toplantılar and Görevler', async () => {
  capabilities('member');
  render(
    <TeamWorkspaceLayout>
      <Probe />
    </TeamWorkspaceLayout>,
  );
  expect(await screen.findByText('çalışma alanı: member')).toBeInTheDocument();
  const menu = screen.getAllByRole('navigation', { name: 'Ekip' })[0];
  expect(menu).toHaveTextContent('Genel bakış');
  expect(menu).toHaveTextContent('Toplantılar');
  expect(menu).toHaveTextContent('Görevler');
  expect(menu).not.toHaveTextContent('Üyeler');
  expect(itemsWithoutIcon(menu)).toEqual([]);
  expect(screen.queryByTestId('group-workspace')).not.toBeInTheDocument();
});

it('tells a member the Group’s own pages are not theirs', async () => {
  capabilities('member');
  mockPath = '/my-teams/airlab/members';
  render(
    <TeamWorkspaceLayout>
      <Probe />
    </TeamWorkspaceLayout>,
  );
  expect(await screen.findByText('Bu sayfaya erişimin yok')).toBeInTheDocument();
  expect(screen.queryByText(/çalışma alanı:/)).not.toBeInTheDocument();
});

it('keeps a Leader on the Group’s pages, with Toplantılar and Görevler added', async () => {
  capabilities('leader', true);
  render(
    <TeamWorkspaceLayout>
      <Probe />
    </TeamWorkspaceLayout>,
  );
  expect(await screen.findByText('çalışma alanı: leader')).toBeInTheDocument();
  expect(screen.getByTestId('group-workspace')).toHaveAttribute(
    'data-work',
    'Toplantılar,Görevler',
  );
});

describe('read from above (ADMIN, YK, DK)', () => {
  function readsClub() {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      managedTeams: [],
      workspace: { mode: 'on', teams: [], clubOverview: true },
      features: { clubOverview: true },
    });
  }

  it('opens the workspace of a Team the reader is not in, with the role core gives', async () => {
    readsClub();
    (workspacesApi.listPolls as jest.Mock).mockResolvedValue([]);
    (workspacesApi.summary as jest.Mock).mockResolvedValue({
      team: TEAM,
      role: 'reader',
      can: { read: true },
      subTeams: [],
      settings: { lateAfterMinutes: 10, absenceNoticeExcused: true },
    });
    render(
      <TeamWorkspaceLayout>
        <Probe />
      </TeamWorkspaceLayout>,
    );
    expect(await screen.findByText('çalışma alanı: reader')).toBeInTheDocument();
    expect(await screen.findAllByRole('link', { name: 'Oylamalar' })).not.toHaveLength(0);
    expect(screen.queryByTestId('group-workspace')).not.toBeInTheDocument();
  });

  it('has Öğrenme and Kaynaklar there too, with a core that has courses', async () => {
    readsClub();
    (learningApi.courses as jest.Mock).mockResolvedValue([]);
    (workspacesApi.summary as jest.Mock).mockResolvedValue({
      team: TEAM,
      role: 'reader',
      can: { read: true },
      subTeams: [],
      settings: { lateAfterMinutes: 10, absenceNoticeExcused: true },
    });
    render(
      <TeamWorkspaceLayout>
        <Probe />
      </TeamWorkspaceLayout>,
    );
    expect((await screen.findAllByRole('link', { name: 'Öğrenme' }))[0]).toHaveAttribute(
      'href',
      '/my-teams/airlab/learning',
    );
    expect(screen.getAllByRole('link', { name: 'Kaynaklar' })[0]).toHaveAttribute(
      'href',
      '/my-teams/airlab/resources',
    );
  });

  it('is the Group’s pages for a Team without a workspace, and says when it could not ask', async () => {
    readsClub();
    (workspacesApi.summary as jest.Mock).mockRejectedValue(new ProblemError(404, 'Not Found'));
    const { unmount } = render(
      <TeamWorkspaceLayout>
        <Probe />
      </TeamWorkspaceLayout>,
    );
    expect(await screen.findByTestId('group-workspace')).toHaveAttribute('data-work', '');
    unmount();
    (workspacesApi.summary as jest.Mock).mockRejectedValue(new ProblemError(503, 'x'));
    render(
      <TeamWorkspaceLayout>
        <Probe />
      </TeamWorkspaceLayout>,
    );
    expect(await screen.findByText('Ekip bilgisi yüklenemedi')).toBeInTheDocument();
  });
});

it('is the Group’s pages as before while the switch is off', async () => {
  capabilities(null, true);
  render(
    <TeamWorkspaceLayout>
      <Probe />
    </TeamWorkspaceLayout>,
  );
  expect(await screen.findByText('çalışma alanı yok')).toBeInTheDocument();
  expect(screen.getByTestId('group-workspace')).toHaveAttribute('data-work', '');
  expect(workspacesApi.summary).not.toHaveBeenCalled();
});

it('adds Oylamalar with a core that has polls', async () => {
  (workspacesApi.listPolls as jest.Mock).mockResolvedValue([]);
  capabilities('leader', true);
  const view = render(
    <TeamWorkspaceLayout>
      <Probe />
    </TeamWorkspaceLayout>,
  );
  await waitFor(() =>
    expect(screen.getByTestId('group-workspace')).toHaveAttribute(
      'data-work',
      'Toplantılar,Görevler,Oylamalar',
    ),
  );
  view.unmount();

  capabilities('member');
  render(
    <TeamWorkspaceLayout>
      <Probe />
    </TeamWorkspaceLayout>,
  );
  expect((await screen.findAllByRole('link', { name: 'Oylamalar' }))[0]).toHaveAttribute(
    'href',
    '/my-teams/airlab/polls',
  );
  const menu = screen.getAllByRole('navigation', { name: 'Ekip' })[0];
  expect(itemsWithoutIcon(menu)).toEqual([]);
});

it('does not refuse a poll opened by its address while core is asked', async () => {
  (workspacesApi.listPolls as jest.Mock).mockReturnValue(new Promise(() => {}));
  capabilities('member');
  mockPath = '/my-teams/airlab/polls/p1';
  render(
    <TeamWorkspaceLayout>
      <Probe />
    </TeamWorkspaceLayout>,
  );
  expect(await screen.findByText('çalışma alanı: member')).toBeInTheDocument();
});

it('adds Öğrenme and Kaynaklar with a core that has courses', async () => {
  (learningApi.courses as jest.Mock).mockResolvedValue([]);
  capabilities('leader', true);
  const view = render(
    <TeamWorkspaceLayout>
      <Probe />
    </TeamWorkspaceLayout>,
  );
  await waitFor(() =>
    expect(screen.getByTestId('group-workspace')).toHaveAttribute(
      'data-work',
      'Toplantılar,Görevler,Öğrenme,Kaynaklar',
    ),
  );
  view.unmount();

  capabilities('member');
  render(
    <TeamWorkspaceLayout>
      <Probe />
    </TeamWorkspaceLayout>,
  );
  expect((await screen.findAllByRole('link', { name: 'Kaynaklar' }))[0]).toHaveAttribute(
    'href',
    '/my-teams/airlab/resources',
  );
  const menu = screen.getAllByRole('navigation', { name: 'Ekip' })[0];
  expect(menu).toHaveTextContent('Öğrenme');
  expect(itemsWithoutIcon(menu)).toEqual([]);
});

it('has neither with a core that answers 404', async () => {
  capabilities('member');
  render(
    <TeamWorkspaceLayout>
      <Probe />
    </TeamWorkspaceLayout>,
  );
  expect(await screen.findByText('çalışma alanı: member')).toBeInTheDocument();
  await waitFor(() => expect(learningApi.courses).toHaveBeenCalledWith('airlab'));
  expect(screen.queryByRole('link', { name: 'Öğrenme' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Kaynaklar' })).not.toBeInTheDocument();
});

it.each(['learning/c1', 'resources/r1'])(
  'does not refuse %s opened by its address',
  async (page) => {
    (learningApi.courses as jest.Mock).mockReturnValue(new Promise(() => {}));
    capabilities('member');
    mockPath = `/my-teams/airlab/${page}`;
    render(
      <TeamWorkspaceLayout>
        <Probe />
      </TeamWorkspaceLayout>,
    );
    expect(await screen.findByText('çalışma alanı: member')).toBeInTheDocument();
  },
);
