import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import MyTeamPage from '@/app/(authorized)/(panel)/my-teams/[id]/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { teamStatusApi } from '@/lib/api/club-overview';
import { ProblemError } from '@/lib/api/core';
import { seasonsApi } from '@/lib/api/seasons';
import { workspaceReportApi } from '@/lib/api/workspace-report';
import { workspacesApi, type WorkspaceRole } from '@/lib/api/workspaces';
import { statusUpdate } from '@/test/club-overview';
import { progress, report } from '@/test/team-report';
import { summaryFor, TEAM } from '@/test/team-tasks';

jest.mock('next/navigation', () => {
  const { useSyncExternalStore } = jest.requireActual<typeof import('react')>('react');
  // As Next does: a history write made by the page reaches useSearchParams
  const listeners = new Set<() => void>();
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = window.history[method].bind(window.history);
    window.history[method] = (...args) => {
      original(...args);
      listeners.forEach((listener) => listener());
    };
  }
  window.addEventListener('popstate', () => listeners.forEach((listener) => listener()));
  return {
    usePathname: () => '/my-teams/airlab',
    useSearchParams: () => {
      const text = useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        () => window.location.search,
      );
      return new URLSearchParams(text);
    },
  };
});
// The chart library draws nothing in jsdom; a stand-in says what each chart was given
jest.mock('@/components/workspace/TeamReportCharts', () => ({
  WeeklyAttendance: ({ weeks, average }: { weeks: unknown[]; average: number | null }) => (
    <figure aria-label="Haftalık devam">
      {weeks.length} hafta, ortalama {average ?? 'yok'}
    </figure>
  ),
  TaskDeliveries: ({ items }: { items: unknown[] }) => (
    <figure aria-label="Görev teslimleri">{items.length} görev</figure>
  ),
}));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
jest.mock('@/components/identity/group/GroupOverview', () => ({
  GroupOverview: ({ figures = true }: { figures?: boolean }) => (
    <div data-testid="group-overview" data-figures={String(figures)} />
  ),
}));
jest.mock('@/components/workspace/TeamNotices', () => ({
  TeamNotices: () => <div data-testid="team-notices" />,
}));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
jest.mock('@/lib/api/seasons', () => ({ seasonsApi: { list: jest.fn(), get: jest.fn() } }));
jest.mock('@/lib/api/workspace-report', () => ({
  workspaceReportApi: { report: jest.fn(), progress: jest.fn(), download: jest.fn() },
}));
jest.mock('@/lib/api/club-overview', () => ({
  ...jest.requireActual('@/lib/api/club-overview'),
  teamStatusApi: { list: jest.fn(), write: jest.fn() },
}));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: { listMeetings: jest.fn(), myWork: jest.fn() },
}));
const mockSuccess = jest.fn();
jest.mock('@/lib/ui/use-notify', () => ({
  useNotify: () => ({ success: mockSuccess, error: jest.fn() }),
}));

const api = workspaceReportApi as jest.Mocked<typeof workspaceReportApi>;

function workspace(role: WorkspaceRole | null) {
  const value = role
    ? {
        teamId: 'airlab',
        team: { ...TEAM, role },
        summary: summaryFor(role),
        summaryFailed: false,
        groupPages: role === 'leader',
        outside: false,
        reload: jest.fn(),
      }
    : null;
  (useTeamWorkspace as jest.Mock).mockReturnValue(value);
}

beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-12-02T09:00:00Z'), advanceTimers: true });
});
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  jest.clearAllMocks();
  act(() => window.history.replaceState(null, '', '/my-teams/airlab'));
  api.report.mockResolvedValue(report());
  (teamStatusApi.list as jest.Mock).mockResolvedValue([statusUpdate()]);
  api.progress.mockResolvedValue(progress());
  (seasonsApi.list as jest.Mock).mockResolvedValue([
    { id: 's1', name: '2026-2027', active: true },
    { id: 's0', name: '2025-2026', active: false },
  ]);
  (workspacesApi.listMeetings as jest.Mock).mockResolvedValue([]);
  (workspacesApi.myWork as jest.Mock).mockResolvedValue({
    teams: [],
    meetings: [],
    attendanceRates: [],
  });
});

it('is the Group’s overview as before without a workspace', () => {
  workspace(null);
  render(<MyTeamPage />);
  expect(screen.getByTestId('group-overview')).toHaveAttribute('data-figures', 'true');
  expect(api.report).not.toHaveBeenCalled();
});

it.each(['leader', 'subteam_leader', 'member', 'privileged', 'reader'] as const)(
  'has the notices over all of a %s’s overview',
  async (role) => {
    workspace(role);
    render(<MyTeamPage />);
    const notices = await screen.findByTestId('team-notices');
    expect(notices.parentElement?.firstElementChild).toBe(notices);
  },
);

it('shows a Leader the figures, the charts and the Group’s facts under them', async () => {
  workspace('leader');
  render(<MyTeamPage />);
  expect(await screen.findByText('Son 28 günde 9 aktif')).toBeInTheDocument();
  expect(screen.getByText('%84')).toBeInTheDocument();
  expect(screen.getByText('+6 puan')).toBeInTheDocument();
  expect(screen.getByText('Son 4 hafta %91, önceki 4 hafta %85')).toBeInTheDocument();
  expect(screen.getByText('20 zamanında, 3 geç, 5 eksik')).toBeInTheDocument();
  expect(await screen.findByRole('figure', { name: 'Haftalık devam' })).toBeInTheDocument();
  expect(await screen.findByRole('figure', { name: 'Görev teslimleri' })).toBeInTheDocument();
  expect(screen.getByTestId('group-overview')).toHaveAttribute('data-figures', 'false');
  expect(api.report).toHaveBeenCalledTimes(1);
  expect(api.report).toHaveBeenCalledWith('airlab', {});
});

it('puts the club’s average beside a Leader’s own figures when core gives one', async () => {
  api.report.mockResolvedValue(report({ clubAverage: { attendance: 0.78, onTime: null } }));
  workspace('leader');
  render(<MyTeamPage />);
  expect(
    await screen.findByText('Son 4 hafta %91, önceki 4 hafta %85 · Kulüp ortalaması %78'),
  ).toBeInTheDocument();
  expect(screen.getByText('20 zamanında, 3 geç, 5 eksik')).toBeInTheDocument();
  expect(await screen.findByText('3 hafta, ortalama 0.78')).toBeInTheDocument();
});

it('has the Team’s status on top, written by whom manages the whole Team', async () => {
  workspace('leader');
  const { unmount } = render(<MyTeamPage />);
  expect(await screen.findByText('Vize haftası')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Durumu güncelle' })).toBeInTheDocument();
  unmount();
  workspace('reader');
  const dk = render(<MyTeamPage />);
  expect(await screen.findByText('Vize haftası')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Durumu güncelle' })).not.toBeInTheDocument();
  dk.unmount();
  // A Sub-team's Leader is not told how the whole Team stands
  (teamStatusApi.list as jest.Mock).mockClear();
  workspace('subteam_leader');
  render(<MyTeamPage />);
  expect(await screen.findByText('Son 28 günde 9 aktif')).toBeInTheDocument();
  expect(teamStatusApi.list).not.toHaveBeenCalled();
});

it('keeps what core counts against the whole Team while a Sub-team is shown', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  const alert = { code: 'no_leader', value: null, threshold: null, since: null };
  api.report.mockResolvedValue(report({ alerts: [alert] }));
  workspace('leader');
  render(<MyTeamPage />);
  expect(await screen.findByText('Lider yok')).toBeInTheDocument();
  api.report.mockResolvedValue(report({ alerts: null }));
  await user.click(screen.getByRole('button', { name: 'CV' }));
  await waitFor(() => expect(api.report).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('Lider yok')).toBeInTheDocument();
});

it('still has the status and its writing when the report cannot be read', async () => {
  api.report.mockRejectedValue(new ProblemError(503, 'x', { code: 'directory_unavailable' }));
  workspace('leader');
  render(<MyTeamPage />);
  expect(await screen.findByText('Vize haftası')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Durumu güncelle' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Tekrar dene' })).toBeInTheDocument();
});

it('asks no status of a core that has none', async () => {
  api.report.mockResolvedValue(report({ alerts: undefined }));
  workspace('leader');
  render(<MyTeamPage />);
  expect(await screen.findByText('Son 28 günde 9 aktif')).toBeInTheDocument();
  expect(teamStatusApi.list).not.toHaveBeenCalled();
});

it('shows whoever reads the Team from above its board, nothing of their own', async () => {
  workspace('reader');
  const value = (useTeamWorkspace as jest.Mock)();
  (useTeamWorkspace as jest.Mock).mockReturnValue({ ...value, outside: true });
  render(<MyTeamPage />);
  expect(await screen.findByText('Son 28 günde 9 aktif')).toBeInTheDocument();
  expect(screen.queryByText('Yoklama geçmişim')).not.toBeInTheDocument();
  expect(workspacesApi.myWork).not.toHaveBeenCalled();
});

it('reads the matrix as a table: a status per person and meeting', async () => {
  workspace('reader');
  render(<MyTeamPage />);
  expect(await screen.findByText('Yoklama geçmişim')).toBeInTheDocument();
  const table = await screen.findByRole('table', { name: 'Üyelerin toplantılardaki yoklaması' });
  const row = within(table).getByRole('row', { name: /Bora Örnek/ });
  expect(
    within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  ).toEqual(['Mazeretli', 'Yok', '%25']);
  const former = within(table).getByRole('row', { name: /Cem Örnek/ });
  expect(former).toHaveTextContent('Ayrıldı');
  expect(former).toHaveTextContent('Beklenmiyordu');
  expect(screen.queryByTestId('group-overview')).not.toBeInTheDocument();
});

it('opens a member’s card from the attention list, its link naming the Season', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  workspace('leader');
  render(<MyTeamPage />);
  await user.click(
    await screen.findByRole('button', {
      name: /Son 3 toplantıya gelmedi · Son 4 haftada 2 görevi eksik/,
    }),
  );
  const card = await screen.findByRole('dialog', { name: 'Bora Örnek' });
  expect(await within(card).findByText('Hafta 4')).toBeInTheDocument();
  expect(within(card).getByText('Kabul · 9')).toBeInTheDocument();
  expect(within(card).getByText('4 / 5 toplantı')).toBeInTheDocument();
  const params = new URLSearchParams(window.location.search);
  expect(params.get('season')).toBe('s1');
  expect(params.get('panel')).toBe('u2');
  expect(api.progress).toHaveBeenLastCalledWith(
    'airlab',
    'u2',
    expect.objectContaining({ season: 's1' }),
  );
  // The Season of now by its id is the report on screen
  expect(api.report).toHaveBeenCalledTimes(1);
});

it('says there is no Season today instead of an empty report', async () => {
  api.report.mockResolvedValue(
    report({ period: { ...report().period, seasonId: null, noSeason: true }, meetings: [] }),
  );
  workspace('leader');
  render(<MyTeamPage />);
  expect(await screen.findByText('Bugün dönem yok. Dönem ya da tarih seç.')).toBeInTheDocument();
  expect(screen.queryByText('Kapanmış toplantı yok')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'İndir' })).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Dönem' })).toHaveDisplayValue('Dönem seç');
});

it('narrows the report by Season, by days and by Sub-team', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  workspace('leader');
  render(<MyTeamPage />);
  await screen.findByText('Son 28 günde 9 aktif');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Dönem' }), 's0');
  await waitFor(() => expect(api.report).toHaveBeenLastCalledWith('airlab', { season: 's0' }));
  await user.click(screen.getByRole('button', { name: 'CV' }));
  await waitFor(() =>
    expect(api.report).toHaveBeenLastCalledWith('airlab', { season: 's0', scope: 'cv' }),
  );
  await user.selectOptions(screen.getByRole('combobox', { name: 'Dönem' }), 'Tarih aralığı');
  await user.type(screen.getByLabelText('İlk gün'), '2026-11-01');
  await waitFor(() =>
    expect(api.report).toHaveBeenLastCalledWith('airlab', {
      from: '2026-10-31T21:00:00.000Z',
      scope: 'cv',
    }),
  );
});

it('shows a Sub-team’s Leader their own summary and their Sub-team’s board', async () => {
  workspace('subteam_leader');
  render(<MyTeamPage />);
  expect(await screen.findByText('Yoklama geçmişim')).toBeInTheDocument();
  await waitFor(() => expect(api.report).toHaveBeenCalledWith('airlab', { scope: 'cv' }));
  expect(api.report).toHaveBeenCalledTimes(1);
});

it('gives a member their own numbers alone', async () => {
  workspace('member');
  render(<MyTeamPage />);
  expect(await screen.findByText('Kabul · 9')).toBeInTheDocument();
  expect(api.progress).toHaveBeenCalledWith('airlab', 'me');
  expect(api.report).not.toHaveBeenCalled();
  expect(screen.queryByRole('region', { name: 'Ekip panosu' })).not.toBeInTheDocument();
});

it('downloads the attendance in the board’s period, and says why it could not', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.download.mockResolvedValueOnce('airlab-yoklama.xlsx');
  workspace('leader');
  render(<MyTeamPage />);
  await user.click(await screen.findByRole('button', { name: 'İndir' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Yoklama' }));
  await waitFor(() => expect(mockSuccess).toHaveBeenCalledWith('İndirildi', 'airlab-yoklama.xlsx'));
  expect(api.download).toHaveBeenCalledWith('airlab', 'attendance', 'xlsx', {});

  api.download.mockRejectedValueOnce(new ProblemError(503, 'x', { code: 'audit_unavailable' }));
  await user.click(await screen.findByRole('button', { name: 'İndir' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Görevler' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Şu an indirilemiyor');
});

it('says the report could not be read and reads it again', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.report.mockRejectedValueOnce(new Error('x'));
  workspace('leader');
  render(<MyTeamPage />);
  await user.click(await screen.findByRole('button', { name: 'Tekrar dene' }));
  expect(await screen.findByText('Son 28 günde 9 aktif')).toBeInTheDocument();
});

it('keeps two days free of the Season when a card is opened first', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  workspace('leader');
  render(<MyTeamPage />);
  await screen.findByText('Son 28 günde 9 aktif');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Dönem' }), 'Tarih aralığı');
  await user.click(screen.getByRole('button', { name: 'Ada Örnek' }));
  await screen.findByRole('dialog');
  expect(new URLSearchParams(window.location.search).get('season')).toBeNull();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await user.type(screen.getByLabelText('Son gün'), '2026-11-30');
  await waitFor(() =>
    expect(api.report).toHaveBeenLastCalledWith('airlab', { to: '2026-11-30T21:00:00.000Z' }),
  );
});

it('keeps a member’s own summary when core says they are Privileged', async () => {
  workspace('privileged');
  const value = (useTeamWorkspace as jest.Mock)();
  // The menu's answer names them a member; the summary, read later, says privileged
  const member = { ...value, team: { ...TEAM, role: 'member' } };
  (useTeamWorkspace as jest.Mock).mockReturnValue({ ...member, summary: null });
  const { rerender } = render(<MyTeamPage />);
  const history = await screen.findByText('Yoklama geçmişim');
  expect(api.report).not.toHaveBeenCalled();
  (useTeamWorkspace as jest.Mock).mockReturnValue(member);
  rerender(<MyTeamPage />);
  expect(await screen.findByText('Son 28 günde 9 aktif')).toBeInTheDocument();
  expect(history).toBeInTheDocument();
  expect(workspacesApi.listMeetings).toHaveBeenCalledTimes(1);
});

it('is the overviews of before while core has no report (404)', async () => {
  api.report.mockRejectedValue(new ProblemError(404, 'Not Found'));
  api.progress.mockRejectedValue(new ProblemError(404, 'Not Found'));
  workspace('leader');
  const { unmount } = render(<MyTeamPage />);
  await waitFor(() =>
    expect(screen.queryByRole('region', { name: 'Ekip panosu' })).not.toBeInTheDocument(),
  );
  expect(screen.getByTestId('group-overview')).toHaveAttribute('data-figures', 'true');
  unmount();

  workspace('member');
  render(<MyTeamPage />);
  expect(await screen.findByText('Yoklama geçmişim')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText('Görevlerim')).not.toBeInTheDocument());
});

it('shows a period that is over without today’s attention list', async () => {
  window.history.replaceState(null, '', '/my-teams/airlab?season=old');
  (seasonsApi.get as jest.Mock).mockResolvedValue({ id: 'old', name: '2024-2025' });
  api.report.mockResolvedValue(
    report({ period: { ...report().period, seasonId: 'old', asOf: '2025-06-30T21:00:00Z' } }),
  );
  workspace('leader');
  render(<MyTeamPage />);
  expect(await screen.findByText('Bugünkü üyeler')).toBeInTheDocument();
  expect(screen.queryByText('Dikkat isteyen üyeler')).not.toBeInTheDocument();
  expect(screen.getByText('Dönemin son 4 haftası %91, önceki 4 hafta %85')).toBeInTheDocument();
  // An archived Season, not in the list, under its own name
  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'Dönem' })).toHaveDisplayValue('2024-2025'),
  );
});

it('has no link to every task from a Sub-team’s figure, and says a card is not theirs', async () => {
  api.report.mockResolvedValue(report({ scope: { id: 'cv', code: 'CV', path: '/x' } }));
  api.progress.mockRejectedValue(new ProblemError(404, 'Not Found'));
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  workspace('subteam_leader');
  render(<MyTeamPage />);
  expect(await screen.findByText('Açık görev')).toBeInTheDocument();
  expect(screen.getByText('Açık görev').closest('a')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Cem Örnek' }));
  expect(await screen.findByText('Bu kişinin kartını göremezsin.')).toBeInTheDocument();
});

it('keeps the running period’s attention list on a page left open for hours', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  workspace('leader');
  render(<MyTeamPage />);
  expect(await screen.findByText('Dikkat isteyen üyeler')).toBeInTheDocument();
  const opened = Date.now();
  try {
    jest.setSystemTime(opened + 2 * 3_600_000);
    await user.click(screen.getByRole('button', { name: 'Ada Örnek' }));
    await screen.findByRole('dialog');
    expect(screen.getByText('Dikkat isteyen üyeler')).toBeInTheDocument();
    expect(screen.getByText('Son 28 günde 9 aktif')).toBeInTheDocument();
  } finally {
    jest.setSystemTime(opened);
  }
});

it('tells whoever reads every card that the person has no record', async () => {
  api.progress.mockRejectedValue(new ProblemError(404, 'Not Found'));
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  workspace('leader');
  render(<MyTeamPage />);
  await user.click(await screen.findByRole('button', { name: 'Cem Örnek' }));
  expect(await screen.findByText('Bu kişinin bu dönemde kaydı yok.')).toBeInTheDocument();
});

it('keeps the day boxes when a link’s only day is cleared', async () => {
  window.history.replaceState(null, '', '/my-teams/airlab?from=2026-11-01');
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  workspace('leader');
  render(<MyTeamPage />);
  await user.clear(await screen.findByLabelText('İlk gün'));
  await waitFor(() => expect(api.report).toHaveBeenLastCalledWith('airlab', {}));
  expect(screen.getByLabelText('İlk gün')).toHaveValue('');
  expect(screen.getByLabelText('Son gün')).toBeInTheDocument();
});
