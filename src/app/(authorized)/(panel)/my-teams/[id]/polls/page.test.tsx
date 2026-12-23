import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import PollsPage from '@/app/(authorized)/(panel)/my-teams/[id]/polls/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { ProblemError } from '@/lib/api/core';
import { workspacesApi, type WorkspaceRole } from '@/lib/api/workspaces';
import { choice, option, poll } from '@/test/team-polls';
import { summaryFor, TEAM } from '@/test/team-tasks';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab' }),
  usePathname: () => '/my-teams/airlab/polls',
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
}));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: { listPolls: jest.fn(), createPoll: jest.fn() },
}));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;

function workspace(role: WorkspaceRole) {
  (useTeamWorkspace as jest.Mock).mockReturnValue({
    teamId: 'airlab',
    team: { ...TEAM, role },
    summary: summaryFor(role),
    summaryFailed: false,
    groupPages: role === 'leader',
    reload: jest.fn(),
  });
}

beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-12-02T09:00:00Z'), advanceTimers: true });
});
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  jest.clearAllMocks();
});

it('lists the open polls by when they close, and whether the reader voted', async () => {
  workspace('member');
  api.listPolls.mockResolvedValue([
    poll({ id: 'p1', closesAt: '2026-12-20T18:00:00Z', options: [option({ mine: 0 })] }),
    poll({ id: 'p2', title: 'Tişört rengi', closesAt: '2026-12-05T18:00:00Z' }),
    choice('single', { id: 'p3', status: 'closed', closedAt: '2026-12-01T18:00:00Z' }),
  ]);
  render(<PollsPage />);
  const links = await screen.findAllByRole('link');
  expect(links.map((link) => link.textContent)).toEqual(['Tişört rengi', 'Sıradaki proje']);
  expect(links[0]).toHaveAttribute('href', '/my-teams/airlab/polls/p2');
  expect(screen.getByText('Oy bekliyor')).toBeInTheDocument();
  expect(screen.getByText('Oy verdin')).toBeInTheDocument();
  expect(api.listPolls).toHaveBeenCalledWith('airlab', { archived: false });
  expect(screen.queryByRole('button', { name: 'Oylama aç' })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Kapanmış/ }));
  expect(await screen.findByRole('link', { name: 'Toplantı günü' })).toBeInTheDocument();
});

it('lets a manager open a poll, told that few votes may tell who said what', async () => {
  workspace('leader');
  api.listPolls.mockResolvedValue([]);
  api.createPoll.mockResolvedValue(poll({ id: 'yeni' }));
  render(<PollsPage />);
  expect(await screen.findByText('Açık oylama yok')).toBeInTheDocument();
  expect(api.listPolls).toHaveBeenCalledWith('airlab', { archived: true });
  await userEvent.click(screen.getAllByRole('button', { name: 'Oylama aç' })[0]);
  const drawer = within(await screen.findByRole('dialog', { name: 'Oylama aç' }));
  expect(
    drawer.getByText('Az kişilik oylamada sayılar kimin ne dediğini belli edebilir.'),
  ).toBeInTheDocument();
  fireEvent.change(drawer.getByLabelText('Tür'), { target: { value: 'single' } });
  expect(drawer.queryByLabelText('Destek')).not.toBeInTheDocument();
  fireEvent.change(drawer.getByLabelText('Başlık'), { target: { value: 'Toplantı günü' } });
  fireEvent.change(drawer.getByRole('textbox', { name: 'Kapanış' }), {
    target: { value: '08.12.2026 21:00' },
  });
  await userEvent.click(drawer.getByRole('button', { name: 'Oylamayı aç' }));
  expect(await drawer.findByRole('alert')).toHaveTextContent('En az iki seçenek yaz.');
  fireEvent.change(drawer.getByLabelText('Seçenekler (her satıra bir)'), {
    target: { value: 'Salı\nPerşembe' },
  });
  await userEvent.click(drawer.getByRole('button', { name: 'Oylamayı aç' }));
  await waitFor(() =>
    expect(api.createPoll).toHaveBeenCalledWith('airlab', {
      title: 'Toplantı günü',
      description: '',
      kind: 'single',
      closesAt: '2026-12-08T18:00:00.000Z',
      scope: [],
      membersMayAdd: false,
      resultVisibility: 'live',
      options: [{ title: 'Salı' }, { title: 'Perşembe' }],
    }),
  );
  await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/my-teams/airlab/polls/yeni'));
});

describe('a new poll whose answer was lost', () => {
  const opened = choice('single', {
    id: 'yeni',
    scope: [],
    options: [option({ id: 'o1', title: 'Salı' }), option({ id: 'o2', title: 'Perşembe' })],
  });

  async function openOne() {
    workspace('leader');
    api.listPolls.mockResolvedValue([poll()]);
    api.createPoll.mockReset().mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<PollsPage />);
    await screen.findByRole('link', { name: 'Sıradaki proje' });
    await userEvent.click(screen.getByRole('button', { name: 'Oylama aç' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Oylama aç' }));
    fireEvent.change(drawer.getByLabelText('Tür'), { target: { value: 'single' } });
    fireEvent.change(drawer.getByLabelText('Başlık'), { target: { value: 'Toplantı günü' } });
    fireEvent.change(drawer.getByRole('textbox', { name: 'Kapanış' }), {
      target: { value: '08.12.2026 21:00' },
    });
    fireEvent.change(drawer.getByLabelText('Seçenekler (her satıra bir)'), {
      target: { value: 'Salı\nPerşembe' },
    });
    return drawer;
  }
  const send = (drawer: ReturnType<typeof within>) =>
    userEvent.click(drawer.getByRole('button', { name: 'Oylamayı aç' }));

  it('is opened when core has it', async () => {
    const drawer = await openOne();
    api.listPolls.mockResolvedValue([poll(), opened]);
    await send(drawer);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/my-teams/airlab/polls/yeni'));
    expect(api.createPoll).toHaveBeenCalledTimes(1);
  });

  it('is looked for before it is sent again', async () => {
    const drawer = await openOne();
    api.listPolls.mockRejectedValue(new TypeError('Failed to fetch'));
    await send(drawer);
    expect(await drawer.findByRole('alert')).toHaveTextContent('Sunucuya ulaşılamadı');
    api.listPolls.mockResolvedValue([poll(), opened]);
    await send(drawer);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/my-teams/airlab/polls/yeni'));
    expect(api.createPoll).toHaveBeenCalledTimes(1);
  });

  it('is sent again when core does not have it', async () => {
    const drawer = await openOne();
    // Another day's poll is another poll
    api.listPolls.mockResolvedValue([{ ...opened, closesAt: '2026-12-09T18:00:00Z' }]);
    await send(drawer);
    expect(await drawer.findByRole('alert')).toBeInTheDocument();
    api.createPoll.mockResolvedValue({ ...opened, id: 'ikinci' });
    await send(drawer);
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/my-teams/airlab/polls/ikinci'));
    expect(api.createPoll).toHaveBeenCalledTimes(2);
  });
});

it('says plainly that this core has no polls', async () => {
  workspace('leader');
  api.listPolls.mockRejectedValue(new ProblemError(404, 'Not Found'));
  render(<PollsPage />);
  expect(await screen.findByText('Oylama henüz açık değil')).toBeInTheDocument();
});
