import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ClubOverviewPage from '@/app/(authorized)/(panel)/teams/overview/page';
import { clubOverviewApi, type TeamOverview } from '@/lib/api/club-overview';
import { ProblemError } from '@/lib/api/core';
import { useCapabilities } from '@/lib/capabilities-context';
import { clubOverview } from '@/test/club-overview';

jest.mock('next/navigation', () => {
  const { useSyncExternalStore } = jest.requireActual<typeof import('react')>('react');
  // As Next does: a history write made by the page reaches useSearchParams
  const listeners = new Set<() => void>();
  const original = window.history.replaceState.bind(window.history);
  window.history.replaceState = (...args) => {
    original(...args);
    listeners.forEach((listener) => listener());
  };
  return {
    usePathname: () => '/teams/overview',
    useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          },
          () => window.location.search,
        ),
      ),
  };
});
// The chart library draws nothing in jsdom; a stand-in says what each chart was given
jest.mock('@/components/club/ClubCharts', () => ({
  TeamAttendance: ({ teams, average }: { teams: unknown[]; average: number }) => (
    <figure aria-label="Ekiplere göre devam">
      {teams.length} ekip, ortalama {average}
    </figure>
  ),
  ClubTrend: ({
    compared,
    picker,
  }: {
    compared: (TeamOverview | undefined)[];
    picker: React.ReactNode;
  }) => (
    <figure aria-label="Devam eğilimi">
      {picker}
      <p>{compared.map((team) => team?.team.code ?? '-').join(',')}</p>
    </figure>
  ),
  TeamDeliveries: () => <figure aria-label="Ekiplere göre teslim" />,
}));
jest.mock('@/lib/capabilities-context', () => ({ useCapabilities: jest.fn() }));
jest.mock('@/lib/api/seasons', () => ({
  seasonsApi: {
    list: jest.fn().mockResolvedValue([
      { id: 's1', name: '2026-2027' },
      { id: 's0', name: '2025-2026' },
    ]),
  },
}));
jest.mock('@/lib/api/club-overview', () => ({
  ...jest.requireActual('@/lib/api/club-overview'),
  clubOverviewApi: { get: jest.fn(), download: jest.fn() },
}));
const mockNotify = { success: jest.fn() };
jest.mock('@/lib/ui/use-notify', () => ({ useNotify: () => mockNotify }));

const api = clubOverviewApi as jest.Mocked<typeof clubOverviewApi>;

function reads(overview: boolean) {
  (useCapabilities as jest.Mock).mockReturnValue({
    status: 'ready',
    data: {
      workspace: { mode: 'on', teams: [], clubOverview: overview },
      features: { clubOverview: true },
    },
  });
}

beforeAll(() => {
  jest.useFakeTimers({ now: new Date('2026-12-02T09:00:00Z'), advanceTimers: true });
});
afterAll(() => jest.useRealTimers());
beforeEach(() => {
  jest.clearAllMocks();
  act(() => window.history.replaceState(null, '', '/teams/overview'));
  reads(true);
  api.get.mockResolvedValue(clubOverview());
});

it('is not for whom core does not let read the club', () => {
  reads(false);
  render(<ClubOverviewPage />);
  expect(screen.getByText('Bu sayfaya erişimin yok')).toBeInTheDocument();
  expect(api.get).not.toHaveBeenCalled();
});

it('shows the club’s figures, the charts and every Team with its status and alerts', async () => {
  render(<ClubOverviewPage />);
  expect(await screen.findByRole('heading', { level: 1, name: 'Ekip panosu' })).toBeInTheDocument();
  const figures = await screen.findByRole('region', { name: 'Kulüp geneli' });
  expect(figures).toHaveTextContent('2 / 3');
  expect(figures).toHaveTextContent('+1');
  expect(figures).toHaveTextContent('%70');
  expect(figures).toHaveTextContent('+10 puan');
  expect(await screen.findByRole('figure', { name: 'Ekiplere göre devam' })).toHaveTextContent(
    '3 ekip, ortalama 0.7',
  );
  expect(await screen.findByRole('figure', { name: 'Ekiplere göre teslim' })).toBeInTheDocument();
  expect(screen.getAllByText('Riskli')).toHaveLength(2);
  // Under the Team's name, and in their own column where there is room
  const alerts = screen.getAllByRole('list', { name: 'Uyarılar' });
  expect(alerts).toHaveLength(2);
  for (const list of alerts) {
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Son 4 haftada devam %45', 'Lider yok']);
  }
  expect(screen.getAllByText(/son toplantı dün/)).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Durumu güncelle' })).not.toBeInTheDocument();
});

it('opens a Team’s own board from the list and from the weeks', async () => {
  render(<ClubOverviewPage />);
  const links = await screen.findAllByRole('link', { name: 'WEBLAB' });
  expect(links).toHaveLength(2);
  for (const link of links) expect(link).toHaveAttribute('href', '/my-teams/weblab');
});

it('reads the weeks as a table: a rate, or no meeting', async () => {
  render(<ClubOverviewPage />);
  const table = await screen.findByRole('table', { name: /hafta hafta devam/ });
  expect(
    within(table)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent),
  ).toEqual(['Ekip', '16 Kas', '23 Kas', '30 Kas']);
  const row = within(table).getByRole('row', { name: /WEBLAB/ });
  expect(
    within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  ).toEqual(['50', 'Toplantı yok', '50']);
});

it('narrows by area, Season and weeks, and keeps them in the address', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  render(<ClubOverviewPage />);
  await user.click(await screen.findByRole('button', { name: 'Sosyal' }));
  await waitFor(() =>
    expect(api.get).toHaveBeenLastCalledWith({ season: undefined, weeks: 12, area: 'sosyal' }),
  );
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Dönem' }), 's0');
  await user.selectOptions(screen.getByRole('combobox', { name: 'Hafta sayısı' }), '4');
  await waitFor(() =>
    expect(api.get).toHaveBeenLastCalledWith({ season: 's0', weeks: 4, area: 'sosyal' }),
  );
  expect(window.location.search).toBe('?area=sosyal&season=s0&weeks=4');
});

it('compares up to three Teams, each in its own place', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  act(() => window.history.replaceState(null, '', '/teams/overview?compare=,airlab'));
  render(<ClubOverviewPage />);
  const chart = await screen.findByRole('figure', { name: 'Devam eğilimi' });
  expect(chart).toHaveTextContent('-,AIRLAB');
  await user.click(within(chart).getByRole('button', { name: 'Ekip ekle' }));
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'WEBLAB' }));
  await waitFor(() => expect(chart).toHaveTextContent('WEBLAB,AIRLAB'));
  // Only the drawing changed: core is not asked again
  expect(api.get).toHaveBeenCalledTimes(1);
});

it('does not count picks the board does not show against the three', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  act(() => window.history.replaceState(null, '', '/teams/overview?compare=gone,old,airlab'));
  render(<ClubOverviewPage />);
  const chart = await screen.findByRole('figure', { name: 'Devam eğilimi' });
  await user.click(within(chart).getByRole('button', { name: 'Ekip ekle' }));
  await user.click(await screen.findByRole('menuitemcheckbox', { name: 'WEBLAB' }));
  await waitFor(() => expect(chart).toHaveTextContent('WEBLAB,-,AIRLAB'));
});

it('says which figures are today’s in a Season that is over', async () => {
  const past = clubOverview();
  api.get.mockResolvedValue(
    clubOverview({ period: { ...past.period, seasonId: 's0', asOf: '2026-06-30T21:00:00Z' } }),
  );
  render(<ClubOverviewPage />);
  const figures = await screen.findByRole('region', { name: 'Kulüp geneli' });
  expect(figures).toHaveTextContent('Bugün: son 21 günde toplandı');
  expect(figures).toHaveTextContent('Bugün: son 28 gün');
  expect(screen.getByText(/durum ve uyarılar bugünkü/)).toBeInTheDocument();
});

it('shows the whole club when a link’s area is gone', async () => {
  act(() => window.history.replaceState(null, '', '/teams/overview?area=old'));
  api.get.mockRejectedValueOnce(new ProblemError(400, 'x', { code: 'area_invalid' }));
  render(<ClubOverviewPage />);
  expect(await screen.findByRole('region', { name: 'Kulüp geneli' })).toBeInTheDocument();
  expect(window.location.search).toBe('');
});

it('says why the Teams could not be read, and reads them again', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.get.mockRejectedValueOnce(new ProblemError(503, 'x', { code: 'club_overview_timeout' }));
  render(<ClubOverviewPage />);
  expect(
    await screen.findByText('Ekipler zamanında sayılamadı; biraz sonra tekrar dene.'),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
  expect(await screen.findByRole('region', { name: 'Kulüp geneli' })).toBeInTheDocument();
});

it('downloads what is shown', async () => {
  const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  api.download.mockResolvedValueOnce('kulup-ekipler.csv');
  render(<ClubOverviewPage />);
  await screen.findByRole('region', { name: 'Kulüp geneli' });
  await user.click(screen.getByRole('button', { name: 'CSV indir' }));
  await waitFor(() =>
    expect(mockNotify.success).toHaveBeenCalledWith('İndirildi', 'kulup-ekipler.csv'),
  );
  expect(api.download).toHaveBeenCalledWith({ season: undefined, weeks: 12, area: undefined });
  api.download.mockRejectedValueOnce(new ProblemError(503, 'x', { code: 'audit_unavailable' }));
  await user.click(await screen.findByRole('button', { name: 'CSV indir' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Şu an indirilemiyor. Biraz sonra tekrar dene.',
  );
});
