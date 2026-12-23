import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import CoursePage from '@/app/(authorized)/(panel)/my-teams/[id]/learning/[courseId]/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { learningApi, type Course } from '@/lib/api/workspace-learning';
import { workspacesApi, type WorkspaceRole } from '@/lib/api/workspaces';
import {
  course,
  courseModule,
  fileResource,
  noteResource,
  progress,
  resource,
} from '@/test/team-learning';
import { assignment, summaryFor, task, TEAM } from '@/test/team-tasks';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab', courseId: 'c1' }),
  usePathname: () => '/my-teams/airlab/learning/c1',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: { listTasks: jest.fn() },
}));
jest.mock('@/lib/api/workspace-learning', () => ({
  learningApi: {
    courses: jest.fn(),
    updateCourse: jest.fn(),
    createModule: jest.fn(),
    updateModule: jest.fn(),
    complete: jest.fn(),
    uncomplete: jest.fn(),
    progress: jest.fn(),
    resources: jest.fn(),
  },
}));

const api = learningApi as jest.Mocked<typeof learningApi>;
const tasks = workspacesApi.listTasks as jest.Mock;
const managed = (over: Partial<Course> = {}) =>
  course({ can: { manage: true, complete: true }, ...over });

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
  jest.useFakeTimers({ now: new Date('2026-12-07T09:00:00Z'), advanceTimers: true });
});
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  jest.clearAllMocks();
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({});
  tasks.mockResolvedValue([]);
  api.resources.mockResolvedValue([]);
  api.progress.mockResolvedValue(progress());
  api.courses.mockResolvedValue([course()]);
});

const rows = () => within(screen.getByRole('list', { name: 'Modüller' })).getAllByRole('heading');

describe('a member', () => {
  beforeEach(() => workspace('member'));

  it('sees the modules in order, each with its day and where they stand', async () => {
    render(<CoursePage />);
    await screen.findByRole('list', { name: 'Modüller' });
    expect(rows().map((row) => row.textContent)).toEqual(['1. Python', '2. CNN', '3. RNN']);
    expect(screen.getByText('14 Aralık 2026')).toBeInTheDocument();
    expect(screen.getByText('Tamamlandı · 1 Aralık')).toBeInTheDocument();
    expect(screen.getByText('Bekliyor')).toBeInTheDocument();
    expect(screen.getByText('Yakında')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '1 / 3 modül' })).toHaveAttribute(
      'aria-valuenow',
      '33',
    );
    expect(screen.queryByText('Üye × modül')).not.toBeInTheDocument();
    expect(api.progress).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Modül ekle' })).not.toBeInTheDocument();
  });

  it('marks a module and takes it back, the focus staying on the button', async () => {
    api.complete.mockResolvedValue(
      courseModule({ id: 'm2', mine: { completedAt: '2026-12-07T09:00:00Z', source: 'manual' } }),
    );
    api.uncomplete.mockResolvedValue(undefined);
    render(<CoursePage />);
    const mark = await screen.findByRole('button', { name: 'CNN: tamamladım' });
    await userEvent.click(mark);
    expect(await screen.findByRole('button', { name: 'CNN: geri al' })).toHaveFocus();
    expect(api.complete).toHaveBeenCalledWith('airlab', 'm2');
    expect(screen.getByText('2 / 3 modül')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'CNN: geri al' }));
    expect(await screen.findByRole('button', { name: 'CNN: tamamladım' })).toBeInTheDocument();
    expect(screen.getByText('1 / 3 modül')).toBeInTheDocument();
  });

  it('has no button for a module its task completes', async () => {
    tasks.mockResolvedValue([
      task({ id: 't9', title: 'RNN ödevi', moduleId: 'm3', mine: assignment(), can: {} }),
      task({ id: 't8', title: 'Başka görev' }),
    ]);
    render(<CoursePage />);
    expect(await screen.findByText('Görevi kabul edilince tamamlanır.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^RNN/ })).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'RNN ödevi' })).toHaveAttribute(
      'href',
      '/my-teams/airlab/tasks/t9',
    );
    expect(screen.queryByText('Başka görev')).not.toBeInTheDocument();
  });

  it('may not take back what a task gave, though the module now completes by hand', async () => {
    const mine = { completedAt: '2026-12-01T10:00:00Z', source: 'task' as const };
    api.courses.mockResolvedValue([course({ modules: [courseModule({ mine })] })]);
    render(<CoursePage />);
    expect(await screen.findByText('Tamamlandı · 1 Aralık')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /geri al/ })).not.toBeInTheDocument();
  });

  it('is told why a mark was refused, and sees what core has', async () => {
    api.complete.mockRejectedValue(new ProblemError(409, 'x', { code: 'module_by_task' }));
    render(<CoursePage />);
    await userEvent.click(await screen.findByRole('button', { name: 'CNN: tamamladım' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Bu modül görevi kabul edilince tamamlanır.',
    );
    expect(api.courses).toHaveBeenCalledTimes(2);
  });

  it('finds the module’s resources, and never a link that runs script', async () => {
    api.resources.mockResolvedValue([
      resource({ moduleId: 'm2' }),
      resource({ id: 'kotu', title: 'Kötü', url: 'javascript:alert(1)', moduleId: 'm2' }),
      noteResource({ moduleId: 'm2' }),
    ]);
    render(<CoursePage />);
    const link = await screen.findByRole('link', { name: /CS231n/ });
    expect(link).toHaveAttribute('href', 'https://cs231n.github.io/');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    expect(screen.getByText('Kötü').closest('a')).toBeNull();
    expect(screen.getByRole('link', { name: 'Kurulum notu' })).toHaveAttribute(
      'href',
      '/my-teams/airlab/resources/r3',
    );
  });

  it('is told a file is being scanned, and gets it once it is clean', async () => {
    const file = fileResource().file!;
    api.resources.mockResolvedValue([
      fileResource({ moduleId: 'm2', file: { ...file, scan: 'pending' } }),
    ]);
    render(<CoursePage />);
    expect(await screen.findByText('taranıyor')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /CNN sunumu/ })).not.toBeInTheDocument();
    api.resources.mockResolvedValue([fileResource({ moduleId: 'm2' })]);
    await act(() => jest.advanceTimersByTimeAsync(10_000));
    expect(await screen.findByRole('button', { name: /CNN sunumu/ })).toBeInTheDocument();
    expect(screen.queryByText('taranıyor')).not.toBeInTheDocument();
    // The tasks were not read again with it
    expect(tasks).toHaveBeenCalledTimes(1);
    const reads = api.resources.mock.calls.length;
    await act(() => jest.advanceTimersByTimeAsync(30_000));
    expect(api.resources).toHaveBeenCalledTimes(reads);
  });

  it('does not read again for a file of another course', async () => {
    const file = { ...fileResource().file!, scan: 'pending' as const };
    api.resources.mockResolvedValue([fileResource({ moduleId: 'baska', file })]);
    render(<CoursePage />);
    await screen.findByRole('list', { name: 'Modüller' });
    await act(() => jest.advanceTimersByTimeAsync(30_000));
    expect(api.resources).toHaveBeenCalledTimes(1);
  });

  it('sees the matrix where they read the whole club too', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      workspace: { mode: 'on', teams: [], clubOverview: true },
    });
    render(<CoursePage />);
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(api.progress).toHaveBeenCalledWith('airlab', 'c1', undefined);
    expect(screen.queryByRole('button', { name: 'Modül ekle' })).not.toBeInTheDocument();
  });

  it('keeps the course when the linked work cannot be read', async () => {
    tasks.mockRejectedValue(new ProblemError(503, 'x'));
    render(<CoursePage />);
    expect(await screen.findByText(/hepsi yüklenemedi/)).toBeInTheDocument();
    expect(rows()).toHaveLength(3);
  });

  it('is told when the course is not theirs to see', async () => {
    api.courses.mockResolvedValue([]);
    render(<CoursePage />);
    expect(await screen.findByText('Kurs bulunamadı')).toBeInTheDocument();
  });
});

describe('a manager', () => {
  beforeEach(() => {
    workspace('leader');
    api.courses.mockResolvedValue([managed()]);
  });

  it('sees who completed which module, and one Sub-team’s people', async () => {
    render(<CoursePage />);
    const table = within(await screen.findByRole('table'));
    const ada = within(table.getByRole('row', { name: /Ada Ateş/ }));
    expect(ada.getByText('Tamamladı')).toBeInTheDocument();
    expect(ada.getByText('Tamamlamadı')).toBeInTheDocument();
    expect(ada.getByText('%50')).toBeInTheDocument();
    expect(table.getByText('Ayrıldı')).toBeInTheDocument();
    expect(table.getByRole('row', { name: /Tamamlayan/ })).toHaveTextContent('1/2');
    expect(api.progress).toHaveBeenLastCalledWith('airlab', 'c1', undefined);
    fireEvent.change(screen.getByLabelText('Alt ekip'), { target: { value: 'cv' } });
    await waitFor(() => expect(api.progress).toHaveBeenLastCalledWith('airlab', 'c1', 'cv'));
  });

  it('adds a module', async () => {
    api.createModule.mockResolvedValue(
      managed({ modules: [...course().modules, courseModule({ id: 'm4', title: 'GAN' })] }),
    );
    render(<CoursePage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Modül ekle' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Modül ekle' }));
    fireEvent.change(drawer.getByLabelText('Başlık'), { target: { value: 'GAN' } });
    fireEvent.change(drawer.getByRole('textbox', { name: 'Tarih (isteğe bağlı)' }), {
      target: { value: '21.12.2026' },
    });
    fireEvent.change(drawer.getByLabelText('Tamamlanma'), { target: { value: 'task' } });
    await userEvent.click(drawer.getByRole('button', { name: 'Ekle' }));
    await waitFor(() =>
      expect(api.createModule).toHaveBeenCalledWith('airlab', 'c1', {
        title: 'GAN',
        summary: '',
        startsOn: '2026-12-21',
        completion: 'task',
      }),
    );
    expect(await screen.findByRole('heading', { name: /GAN/ })).toBeInTheDocument();
  });

  it('changes only what was changed in a module', async () => {
    api.updateModule.mockResolvedValue(managed());
    render(<CoursePage />);
    await userEvent.click(await screen.findByRole('button', { name: 'CNN: eylemler' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Düzenle' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Modülü düzenle' }));
    fireEvent.change(drawer.getByLabelText('Başlık'), { target: { value: 'Evrişim' } });
    await userEvent.click(drawer.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(api.updateModule).toHaveBeenCalledWith('airlab', 'm2', { title: 'Evrişim' }),
    );
  });

  it('puts the modules in order, with the buttons and the arrow keys', async () => {
    const [m1, m2, m3] = managed().modules;
    const answer = (modules: Course['modules']) =>
      managed({ modules: modules.map((row, index) => ({ ...row, position: index + 1 })) });
    api.updateModule.mockResolvedValueOnce(answer([m1, m3, m2]));
    render(<CoursePage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sırala' }));
    const order = () =>
      within(screen.getByRole('list', { name: 'Modül sırası' }))
        .getAllByRole('listitem')
        .map((row) => row.textContent);
    await userEvent.click(screen.getByRole('button', { name: 'CNN: aşağı taşı' }));
    expect(order()).toEqual(['1. Python', '2. RNN', '3. CNN']);
    expect(screen.getByText('CNN: 3. sıra')).toBeInTheDocument();
    // At the end: its down button is off, so the focus goes to the other
    expect(screen.getByRole('button', { name: 'CNN: yukarı taşı' })).toHaveFocus();
    await waitFor(() =>
      expect(api.updateModule).toHaveBeenLastCalledWith('airlab', 'm2', { position: 3 }),
    );

    api.updateModule.mockResolvedValueOnce(answer([m3, m1, m2]));
    const handle = screen.getByRole('button', { name: /RNN.*(taşı|sıra)/, description: /./ });
    act(() => handle.focus());
    fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(order()).toEqual(['1. RNN', '2. Python', '3. CNN']);
    await waitFor(() => expect(api.updateModule).toHaveBeenCalledTimes(2));
  });

  it('sees the order go back when core refuses it', async () => {
    api.updateModule.mockRejectedValue(new ProblemError(409, 'x', { code: 'module_archived' }));
    render(<CoursePage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sırala' }));
    await userEvent.click(screen.getByRole('button', { name: 'CNN: yukarı taşı' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Modül arşivde.');
    await waitFor(() => expect(screen.getByText('1. Python')).toBeInTheDocument());
  });

  it('archives a module and brings it back', async () => {
    api.updateModule.mockResolvedValue(managed());
    render(<CoursePage />);
    await userEvent.click(await screen.findByRole('button', { name: 'CNN: eylemler' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Arşivle' }));
    const stored = { archivedAt: '2026-12-07T09:00:00Z' };
    const [m1, m2, m3] = managed().modules;
    api.courses.mockResolvedValue([managed({ modules: [m1, m3, { ...m2, ...stored }] })]);
    await userEvent.click(await screen.findByRole('button', { name: 'Arşivle' }));
    await waitFor(() =>
      expect(api.updateModule).toHaveBeenCalledWith('airlab', 'm2', { archived: true }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'CNN: arşivden çıkar' }));
    await waitFor(() =>
      expect(api.updateModule).toHaveBeenLastCalledWith('airlab', 'm2', { archived: false }),
    );
  });

  it('is shown the way to a task for a module that waits for one', async () => {
    render(<CoursePage />);
    expect(await screen.findByRole('link', { name: 'Görevler' })).toHaveAttribute(
      'href',
      '/my-teams/airlab/tasks',
    );
  });

  it('only brings an archived course back', async () => {
    api.courses.mockResolvedValue([managed({ archivedAt: '2026-12-05T09:00:00Z' })]);
    api.updateCourse.mockResolvedValue(managed());
    render(<CoursePage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Arşivden çıkar' }));
    expect(api.updateCourse).toHaveBeenCalledWith('airlab', 'c1', { archived: false });
    expect(screen.queryByRole('button', { name: 'Modül ekle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'CNN: eylemler' })).not.toBeInTheDocument();
  });
});

it('gives a Sub-team’s Leader their own people’s rows alone', async () => {
  workspace('subteam_leader');
  render(<CoursePage />);
  await screen.findByRole('table');
  expect(api.progress).toHaveBeenCalledWith('airlab', 'c1', 'cv');
  expect(screen.queryByLabelText('Alt ekip')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Modül ekle' })).not.toBeInTheDocument();
});
