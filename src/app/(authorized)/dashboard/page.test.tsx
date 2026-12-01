import { render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import DashboardPage from '@/app/(authorized)/dashboard/page';
import { ChromeNavigationProvider } from '@/components/layout/use-navigation-context';
import { useAuth } from '@/context/AuthContext';
import { dashboardApi, type DashboardSummary } from '@/lib/api/dashboard';
import { ProblemError } from '@/lib/api/core';
import type { SidebarNavigationContext } from '@/lib/navigation/sidebar-nav';

jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/api/dashboard', () => ({ dashboardApi: { summary: jest.fn() } }));
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: mockReplace }),
}));
// The charts load on their own (next/dynamic); here a stand-in that shows what it was given
jest.mock('next/dynamic', () => () => {
  function ChartsStandIn(props: { summary: { ownerTeams: string[] }; privileged: boolean }) {
    return (
      <div data-testid="charts">
        {props.summary.ownerTeams.join(',')}|{String(props.privileged)}
      </div>
    );
  }
  return ChartsStandIn;
});

const charts = {
  daily: [],
  monthly: [],
  teams: [],
  sessions: 0,
  certificates: null,
  season: null,
  club: { eventsByMonth: [], eventsByTeam: [] },
};

const base: DashboardSummary = {
  generatedAt: '2026-11-22T12:00:00Z',
  timeZone: 'Europe/Istanbul',
  ownerTeams: [],
  events: { total: 0, upcoming: 0, live: 0, byMonth: [] },
  applications: { total: 0, members: 0, guests: 0, checkedIn: 0, daily: [] },
  eventStats: [],
  members: null,
};

function signIn(groups: string[], roles: string[] = []) {
  (useAuth as jest.Mock).mockReturnValue({
    user: { id: 'u1', groups, roles, firstName: 'deniz', lastName: 'aydın' },
  });
}

/** The page inside the chrome, which hands it the menu's facts (core's answers, the doors). */
function renderInChrome(navigation: SidebarNavigationContext) {
  return render(
    <ChromeNavigationProvider value={navigation}>
      <DashboardPage />
    </ChromeNavigationProvider>,
  );
}

beforeEach(() => {
  jest.useFakeTimers({
    now: new Date('2026-11-22T12:00:00Z'),
    doNotFake: ['setTimeout', 'queueMicrotask', 'nextTick'],
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.clearAllMocks();
});

it('asks core once and shows the strip of to-dos and the week above the charts', async () => {
  signIn(['/YK']);
  (dashboardApi.summary as jest.Mock).mockResolvedValue({
    ...base,
    ownerTeams: ['GECEKODU'],
    home: {
      ...charts,
      todo: {
        drafts: [],
        incomplete: [],
        failedCertificates: [{ eventId: 'e3', eventName: 'Seminer', failed: 3 }],
        subjectRequests: { open: 1, overdue: 0 },
      },
      week: {
        from: '2026-11-21T21:00:00Z',
        to: '2026-11-28T21:00:00Z',
        events: [
          {
            id: 'e1',
            name: 'Hackathon',
            ownerTeam: 'GECEKODU',
            location: 'Salon',
            startDate: '2026-11-22T15:00:00Z',
            live: false,
          },
        ],
        sessions: [],
      },
      compare: {
        days: 30,
        applications: { current: 40, previous: 25 },
        attendees: { current: 12, previous: 18 },
        events: { current: 3, previous: 2 },
        newMembers: { current: 9, previous: 4 },
      },
    },
  } satisfies DashboardSummary);
  render(<DashboardPage />);

  await screen.findByRole('link', { name: /1 KVKK başvurusu yanıt bekliyor/ });
  const todo = screen.getByRole('region', { name: /^Yapılacaklar/ });
  expect(
    within(todo).getByRole('link', { name: /1 KVKK başvurusu yanıt bekliyor/ }),
  ).toHaveAttribute('href', '/subject-requests');
  expect(within(todo).getByRole('link', { name: 'Seminer' })).toHaveAttribute(
    'href',
    '/events/e3/certificates',
  );
  expect(within(todo).getByText('3 sertifika basılamadı')).toBeInTheDocument();

  const week = screen.getByRole('region', { name: /^Bu hafta/ });
  expect(within(week).getByRole('link', { name: /Hackathon/ })).toHaveAttribute(
    'href',
    '/events/e1',
  );

  const chartsPart = await screen.findByTestId('charts');
  expect(chartsPart).toHaveTextContent('GECEKODU|true');

  const follows = (a: Element, b: Element) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  expect(follows(todo, week) && follows(week, chartsPart)).toBe(true);
  expect(dashboardApi.summary).toHaveBeenCalledTimes(1);
});

it('gives a Leader the week and the charts of their teams', async () => {
  signIn(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
  (dashboardApi.summary as jest.Mock).mockResolvedValue({
    ...base,
    ownerTeams: ['GECEKODU'],
    home: {
      ...charts,
      todo: null,
      week: { from: '', to: '', events: [], sessions: [] },
      compare: null,
    },
  } satisfies DashboardSummary);
  render(<DashboardPage />);

  expect(await screen.findByText('Bu hafta etkinlik yok')).toBeInTheDocument();
  expect(screen.getByTestId('charts')).toHaveTextContent('GECEKODU|false');
  expect(mockReplace).not.toHaveBeenCalled();
});

it('says when nothing waits on the reader', async () => {
  signIn(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
  (dashboardApi.summary as jest.Mock).mockResolvedValue({
    ...base,
    home: {
      ...charts,
      todo: { drafts: [], incomplete: [], failedCertificates: [], subjectRequests: null },
      week: { from: '', to: '', events: [], sessions: [] },
      compare: null,
    },
  } satisfies DashboardSummary);
  render(<DashboardPage />);
  // One line in place of the card; the week takes the row
  expect(await screen.findByText('Bekleyen iş yok')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: /^Yapılacaklar/ })).not.toBeInTheDocument();
  expect(screen.getByRole('region', { name: /^Bu hafta/ })).toBeInTheDocument();
});

it('sends a member with short links alone to Kısa link at once', () => {
  signIn(['/UYELER/ARGE/WEBLAB'], ['url:access']);
  // No need to wait for core: the roles say it
  renderInChrome({ settled: false });
  expect(mockReplace).toHaveBeenCalledWith('/urls');
  expect(dashboardApi.summary).not.toHaveBeenCalled();
  expect(screen.queryByRole('heading', { name: 'Özet' })).not.toBeInTheDocument();
});

it('sends door staff, whom the menu shows no Özet, to their doors', () => {
  signIn(['/UYELER/ARGE/WEBLAB']);
  renderInChrome({ settled: true, hasDoorAssignment: true });
  expect(mockReplace).toHaveBeenCalledWith('/qr');
  expect(dashboardApi.summary).not.toHaveBeenCalled();
});

it('tells a member the panel gives no page that they have no access, once the menu is whole', () => {
  signIn(['/UYELER/ARGE/WEBLAB']);
  const view = renderInChrome({ settled: false });
  // core and the doors have not answered yet: no verdict
  expect(screen.queryByRole('heading', { name: 'Bu panelde yetkin yok' })).not.toBeInTheDocument();

  view.rerender(
    <ChromeNavigationProvider value={{ settled: true }}>
      <DashboardPage />
    </ChromeNavigationProvider>,
  );
  expect(screen.getByRole('heading', { name: 'Bu panelde yetkin yok' })).toBeInTheDocument();
  expect(screen.getByText('Deniz Aydın')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Hesap merkezi' })).toHaveAttribute(
    'href',
    'https://my.yildizskylab.com',
  );
  expect(screen.getByRole('button', { name: 'Çıkış yap' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Özet' })).not.toBeInTheDocument();
  expect(dashboardApi.summary).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
});

it('shows core’s problem when the summary cannot be read', async () => {
  signIn(['/YK']);
  (dashboardApi.summary as jest.Mock).mockRejectedValue(
    new ProblemError(500, 'Internal Server Error'),
  );
  render(<DashboardPage />);
  expect(await screen.findByText('Özet yüklenemedi')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: /^Bu hafta/ })).not.toBeInTheDocument();
});
