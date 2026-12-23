import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import TasksPage from '@/app/(authorized)/(panel)/my-teams/[id]/tasks/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { ProblemError } from '@/lib/api/core';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { workspacesApi, type WorkspaceRole } from '@/lib/api/workspaces';
import { assignment, counts, summaryFor, task, TEAM } from '@/test/team-tasks';

const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab' }),
  usePathname: () => '/my-teams/airlab/tasks',
  useRouter: () => ({ push: jest.fn(), replace: mockReplace }),
}));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
jest.mock('@/components/workspace/team-roster', () => ({
  ...jest.requireActual('@/components/workspace/team-roster'),
  useSubTeamsOf: () => null,
  useTeamRoster: () => [],
}));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: {
    listTasks: jest.fn(),
    assignments: jest.fn(),
    createTask: jest.fn(),
    publishTask: jest.fn(),
    updateTask: jest.fn(),
  },
}));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;

function workspace(role: WorkspaceRole | null) {
  (useTeamWorkspace as jest.Mock).mockReturnValue(
    role
      ? {
          teamId: 'airlab',
          team: { ...TEAM, role },
          summary: summaryFor(role),
          summaryFailed: false,
          groupPages: role === 'leader',
          reload: jest.fn(),
        }
      : null,
  );
}

// The clock: Wednesday 2 December 2026, noon in Istanbul
beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-12-02T09:00:00Z'), advanceTimers: true });
});
afterAll(() => jest.useRealTimers());
beforeEach(() => jest.clearAllMocks());

const MANAGER_TASKS = [
  task({ id: 'open', title: 'Hafta 10: RNN', counts: counts({ assigned: 12, submitted: 2 }) }),
  task({
    id: 'past',
    title: 'Hafta 9: CNN',
    dueAt: '2026-11-28T20:59:00Z',
    counts: counts({ accepted: 6, submitted: 3, late: 2, missing: 4 }),
  }),
  task({
    id: 'old',
    title: 'Hafta 8: Sinir ağı',
    dueAt: '2026-11-21T20:59:00Z',
    archivedAt: '2026-11-30T10:00:00Z',
    counts: counts({ accepted: 18 }),
  }),
  task({ id: 'draft', title: 'Hafta 11: Transformer', status: 'draft', publishedAt: null }),
];

it('lists a Leader’s tasks by Açık · Değerlendirme bekleyen · Geçmiş · Taslak with their bars', async () => {
  workspace('leader');
  api.listTasks.mockResolvedValue(MANAGER_TASKS);
  render(<TasksPage />);
  expect(await screen.findByRole('link', { name: 'Hafta 10: RNN' })).toBeInTheDocument();
  expect(api.listTasks).toHaveBeenCalledWith('airlab', { archived: true });
  const views = screen.getByRole('group', { name: 'Görevler' });
  expect(within(views).getByRole('button', { name: /Açık\s*1/ })).toBeInTheDocument();
  // Both published tasks have versions waiting; the archived one does not count
  expect(
    within(views).getByRole('button', { name: /Değerlendirme bekleyen\s*2/ }),
  ).toBeInTheDocument();
  expect(within(views).getByRole('button', { name: /Geçmiş\s*2/ })).toBeInTheDocument();
  expect(within(views).getByRole('button', { name: /Taslak\s*1/ })).toBeInTheDocument();
  expect(screen.getByText('2/14')).toBeInTheDocument();
  expect(
    screen.getByRole('img', { name: 'Değerlendirme bekliyor 2, Atandı 12' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Görev ekle' })).toBeInTheDocument();

  await userEvent.click(within(views).getByRole('button', { name: /Geçmiş/ }));
  expect(screen.getByRole('link', { name: 'Hafta 9: CNN' })).toBeInTheDocument();
  expect(screen.getByText(/^Arşivde · Bütün ekip/)).toBeInTheDocument();
  await userEvent.click(within(views).getByRole('button', { name: /Taslak/ }));
  expect(screen.getByRole('link', { name: 'Hafta 11: Transformer' })).toBeInTheDocument();
});

it('lists a member’s own tasks by their own due, with Geç and Eksik', async () => {
  workspace('member');
  api.listTasks.mockResolvedValue([
    task({
      id: 'b',
      title: 'Afiş taslağı',
      dueAt: '2026-12-05T20:59:00Z',
      can: { self: true },
      mine: assignment({ state: 'assigned', dueAt: '2026-12-05T20:59:00Z' }),
    }),
    task({
      id: 'a',
      title: 'Hafta 9: CNN',
      dueAt: '2026-11-28T20:59:00Z',
      can: { self: true },
      mine: assignment({ state: 'missing', dueAt: '2026-11-28T20:59:00Z' }),
    }),
    task({
      id: 'c',
      title: 'Hafta 8',
      dueAt: '2026-11-21T20:59:00Z',
      can: { self: true },
      mine: assignment({ state: 'late', dueAt: '2026-11-21T20:59:00Z' }),
    }),
    task({
      id: 'd',
      title: 'Hafta 7',
      dueAt: '2026-11-14T20:59:00Z',
      can: { self: true },
      mine: assignment({ status: 'accepted', state: 'accepted', score: 9 }),
    }),
  ]);
  render(<TasksPage />);
  await screen.findByRole('link', { name: 'Afiş taslağı' });
  const links = screen.getAllByRole('link').map((link) => link.textContent);
  expect(links).toEqual(['Hafta 8', 'Hafta 9: CNN', 'Afiş taslağı']);
  expect(screen.getByText('Eksik')).toBeInTheDocument();
  expect(screen.getByText('Geç teslim')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Görev ekle' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Taslak/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Geçmiş\s*1/ }));
  expect(screen.getByText('Kabul · 9')).toBeInTheDocument();
});

it('counts a Sub-team’s Leader’s own people, not the whole task', async () => {
  workspace('subteam_leader');
  api.listTasks.mockResolvedValue([
    task({
      id: 'cv',
      title: 'Hafta 10: RNN',
      can: { review: true, readAssignments: true },
      counts: counts({ assigned: 12, submitted: 5 }),
    }),
  ]);
  api.assignments.mockResolvedValue([
    {
      ...assignment({ userId: 'u1', state: 'submitted' }),
      firstName: 'A',
      lastName: 'B',
      erased: false,
      canReview: true,
    },
    {
      ...assignment({ userId: 'u2' }),
      firstName: 'C',
      lastName: 'D',
      erased: false,
      canReview: true,
    },
  ]);
  render(<TasksPage />);
  expect(
    await screen.findByRole('img', { name: 'Değerlendirme bekliyor 1, Atandı 1' }),
  ).toBeInTheDocument();
  expect(screen.getByText('1/2')).toBeInTheDocument();
  expect(api.assignments).toHaveBeenCalledWith('airlab', 'cv');
  const views = screen.getByRole('group', { name: 'Görevler' });
  expect(
    within(views).getByRole('button', { name: /Değerlendirme bekleyen\s*1/ }),
  ).toBeInTheDocument();
});

it('gives DK the managers’ views without Görev ekle', async () => {
  workspace('reader');
  api.listTasks.mockResolvedValue(
    MANAGER_TASKS.map((t) => ({ ...t, can: { readAssignments: true } })),
  );
  render(<TasksPage />);
  expect(await screen.findByRole('link', { name: 'Hafta 10: RNN' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Taslak\s*1/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Görev ekle' })).not.toBeInTheDocument();
});

it('adds a task: checks the form, saves the draft, publishes it', async () => {
  workspace('leader');
  api.listTasks.mockResolvedValue([]);
  api.createTask.mockResolvedValue(task({ id: 'new', status: 'draft' }));
  api.publishTask.mockResolvedValue(task({ id: 'new' }));
  render(<TasksPage />);
  await screen.findByText('Açık görev yok');
  await userEvent.click(screen.getAllByRole('button', { name: 'Görev ekle' })[0]);
  await userEvent.click(await screen.findByRole('button', { name: 'Yayımla' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Başlık yaz.');
  expect(api.createTask).not.toHaveBeenCalled();

  await userEvent.type(screen.getByLabelText('Başlık'), 'Hafta 12: GAN');
  await userEvent.type(screen.getByLabelText('Son tarih'), '15.12.2026 23:59');
  await userEvent.type(screen.getByLabelText('Puan üst sınırı (isteğe bağlı)'), '10');
  await userEvent.click(screen.getByRole('button', { name: 'Yayımla' }));
  await waitFor(() => expect(api.publishTask).toHaveBeenCalledWith('airlab', 'new'));
  expect(api.createTask).toHaveBeenCalledWith(
    'airlab',
    expect.objectContaining({
      title: 'Hafta 12: GAN',
      dueAt: '2026-12-15T20:59:00.000Z',
      closeAt: null,
      submissionType: 'file',
      maxScore: 10,
      scope: [],
      people: [],
    }),
  );
});

it('keeps the drawer open on the saved draft when its publish is refused', async () => {
  workspace('leader');
  api.listTasks.mockResolvedValue([]);
  api.createTask.mockResolvedValue(task({ id: 'new', status: 'draft' }));
  api.updateTask.mockResolvedValue(task({ id: 'new', status: 'draft' }));
  api.publishTask.mockRejectedValue(new ProblemError(409, 'Conflict', { code: 'task_due_passed' }));
  render(<TasksPage />);
  await screen.findByText('Açık görev yok');
  await userEvent.click(screen.getAllByRole('button', { name: 'Görev ekle' })[0]);
  await userEvent.type(await screen.findByLabelText('Başlık'), 'Hafta 12');
  await userEvent.type(screen.getByLabelText('Son tarih'), '15.12.2026 23:59');
  await userEvent.click(screen.getByRole('button', { name: 'Yayımla' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Taslak kaydedildi ama yayımlanamadı. Son tarih geçmiş.',
  );
  // The next save changes the same draft instead of adding another
  await userEvent.click(screen.getByRole('button', { name: 'Taslak olarak kaydet' }));
  await waitFor(() =>
    expect(api.updateTask).toHaveBeenCalledWith('airlab', 'new', expect.any(Object)),
  );
  expect(api.createTask).toHaveBeenCalledTimes(1);
});

it('goes back to the Team’s page when the Team has no workspace (the switch off)', async () => {
  workspace(null);
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({
    workspace: { mode: 'off', teams: [], clubOverview: false },
  });
  render(<TasksPage />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/my-teams/airlab'));
  expect(api.listTasks).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Görev ekle' })).not.toBeInTheDocument();
});
