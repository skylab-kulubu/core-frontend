import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import DashboardPage from '@/app/(authorized)/(panel)/dashboard/page';
import {
  ChromeCrumbNamesProvider,
  useChromeCrumbNames,
} from '@/components/layout/chrome-crumb-names';
import {
  ChromeNavigationProvider,
  useNavigationContext,
} from '@/components/layout/use-navigation-context';
import { useAuth } from '@/context/AuthContext';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { competitionsApi } from '@/lib/api/competitions';
import { eventsApi } from '@/lib/api/events';
import { newsApi } from '@/lib/api/news';
import { dashboardApi, type DashboardSummary } from '@/lib/api/dashboard';
import { ProblemError } from '@/lib/api/core';
import { ticketsApi } from '@/lib/api/tickets';
import { CapabilitiesProvider } from '@/lib/capabilities-context';
import { chromeDocumentTitle } from '@/lib/chrome-breadcrumbs';
import type { SidebarNavigationContext } from '@/lib/navigation/sidebar-nav';
import type { UserDto } from '@/types/api';

jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/api/dashboard', () => ({ dashboardApi: { summary: jest.fn() } }));
jest.mock('@/lib/api/tickets', () => ({ ticketsApi: { listDoorEvents: jest.fn() } }));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/lib/api/competitions', () => ({ competitionsApi: { mineStaff: jest.fn() } }));
jest.mock('@/lib/api/events', () => ({ eventsApi: { list: jest.fn() } }));
jest.mock('@/lib/api/news', () => ({ newsApi: { list: jest.fn(), siteRequests: jest.fn() } }));
jest.mock('@/components/dashboard/ModuleHealthLine', () => ({
  ModuleHealthLine: () => <p data-testid="modules" />,
}));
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

function signIn(groups: string[], roles: string[] = []): UserDto {
  const user = { id: 'u1', groups, roles, firstName: 'deniz', lastName: 'aydın' } as UserDto;
  (useAuth as jest.Mock).mockReturnValue({ user });
  return user;
}

/** The chrome's own facts (core's capabilities, the door list), read as the chrome reads them. */
function ReadFacts({ user, children }: { user: UserDto; children: React.ReactNode }) {
  return (
    <ChromeNavigationProvider value={useNavigationContext(user)}>
      {children}
    </ChromeNavigationProvider>
  );
}

/** The browser tab's title the page leaves, as the chrome writes it. */
function TabTitle() {
  return <p data-testid="tab">{chromeDocumentTitle('/dashboard', useChromeCrumbNames())}</p>;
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
  // The page's own read of core's capabilities (the News queue lines) outside the chrome
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({});
  (competitionsApi.mineStaff as jest.Mock).mockResolvedValue([]);
  (eventsApi.list as jest.Mock).mockResolvedValue([]);
  window.sessionStorage.clear();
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

it.each([
  ['/ADMIN', 1],
  ['/YK', 0],
])('shows %s the modules’ line %i times', async (group, times) => {
  signIn([group]);
  (dashboardApi.summary as jest.Mock).mockResolvedValue(base);
  render(<DashboardPage />);
  await screen.findByTestId('charts').catch(() => undefined);
  expect(screen.queryAllByTestId('modules')).toHaveLength(times);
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

it('sends a member with short links alone to Kısa link once the doors have answered', () => {
  signIn(['/UYELER/ARGE/WEBLAB'], ['url:access']);
  // Door staff land on Kapı, which comes first: wait for the door list
  const view = renderInChrome({ settled: false });
  expect(mockReplace).not.toHaveBeenCalled();
  view.rerender(
    <ChromeNavigationProvider value={{ settled: true }}>
      <DashboardPage />
    </ChromeNavigationProvider>,
  );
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

it('sends door staff with short links to their doors, first in their menu', () => {
  signIn(['/UYELER/ARGE/WEBLAB'], ['url:access']);
  renderInChrome({ settled: true, hasDoorAssignment: true });
  expect(mockReplace).toHaveBeenCalledWith('/qr');
  expect(mockReplace).not.toHaveBeenCalledWith('/urls');
});

it('sends a member who issues certificates to the events once core names no Team workspace', () => {
  signIn(['/UYELER/ARGE/WEBLAB'], ['certificate:issue']);
  // A Team workspace would put İşlerim first: wait for core
  const view = renderInChrome({ settled: false });
  expect(mockReplace).not.toHaveBeenCalled();
  view.rerender(
    <ChromeNavigationProvider value={{ settled: true }}>
      <DashboardPage />
    </ChromeNavigationProvider>,
  );
  expect(mockReplace).toHaveBeenCalledWith('/events');
});

it('sends a member of a Team workspace to İşlerim, not to "no page"', () => {
  signIn(['/UYELER/ARGE/AIRLAB']);
  renderInChrome({ settled: true, workspaceVisible: true });
  expect(mockReplace).toHaveBeenCalledWith('/my-work');
  expect(
    screen.queryByRole('heading', { name: 'Panelde senin için bir sayfa yok' }),
  ).not.toBeInTheDocument();
});

it('lets in who only records memberships, and opens Üyelik for them', async () => {
  const user = signIn([], ['membership:record']);
  (ticketsApi.listDoorEvents as jest.Mock).mockResolvedValue([]);
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({
    can: { 'membership.read': true, 'membership.record': true, 'membership.manage': false },
  });
  render(
    <CapabilitiesProvider userId={user.id}>
      <ReadFacts user={user}>
        <DashboardPage />
      </ReadFacts>
    </CapabilitiesProvider>,
  );
  // The clock is faked, so React's own effects run only inside act
  await act(async () => undefined);
  expect(mockReplace).toHaveBeenCalledWith('/memberships');
  expect(
    screen.queryByRole('heading', { name: 'Panelde senin için bir sayfa yok' }),
  ).not.toBeInTheDocument();
});

it('tells a member the panel gives no page so, once the menu is whole', () => {
  signIn(['/UYELER/ARGE/WEBLAB']);
  const view = renderInChrome({ settled: false });
  // core and the doors have not answered yet: no verdict
  expect(
    screen.queryByRole('heading', { name: 'Panelde senin için bir sayfa yok' }),
  ).not.toBeInTheDocument();

  view.rerender(
    <ChromeNavigationProvider value={{ settled: true }}>
      <DashboardPage />
    </ChromeNavigationProvider>,
  );
  expect(
    screen.getByRole('heading', { name: 'Panelde senin için bir sayfa yok' }),
  ).toBeInTheDocument();
  expect(screen.getByText('Deniz Aydın')).toBeInTheDocument();
  expect(screen.getByText(/Bir etkinliğe eklendiysen bağlantısını kullan/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Hesap merkezi' })).toHaveAttribute(
    'href',
    'https://my.yildizskylab.com',
  );
  expect(screen.getByRole('button', { name: 'Çıkış yap' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Özet' })).not.toBeInTheDocument();
  expect(dashboardApi.summary).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
});

it('names the no-page page in the trail and the tab, not Özet', () => {
  signIn(['/UYELER/ARGE/WEBLAB']);
  render(
    <ChromeCrumbNamesProvider>
      <ChromeNavigationProvider value={{ settled: true }}>
        <DashboardPage />
      </ChromeNavigationProvider>
      <TabTitle />
    </ChromeCrumbNamesProvider>,
  );
  expect(screen.getByTestId('tab')).toHaveTextContent('Erişim yok · SKY LAB');
});

it('offers to try again, not "no page", when the menu could not be read', () => {
  signIn(['/UYELER/ARGE/WEBLAB']);
  renderInChrome({ settled: true, failed: true });
  expect(screen.getByText('Yüklenemedi')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Tekrar dene/ })).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Panelde senin için bir sayfa yok' }),
  ).not.toBeInTheDocument();
  expect(mockReplace).not.toHaveBeenCalled();
});

it('does not say "no page" when core answers 503 for the doors and the capabilities', async () => {
  const user = signIn(['/UYELER/ARGE/WEBLAB']);
  (ticketsApi.listDoorEvents as jest.Mock).mockRejectedValue(
    new ProblemError(503, 'Service Unavailable'),
  );
  (capabilitiesApi.get as jest.Mock).mockRejectedValue(
    new ProblemError(503, 'Service Unavailable'),
  );
  render(
    <ReadFacts user={user}>
      <DashboardPage />
    </ReadFacts>,
  );
  expect(await screen.findByText('Yüklenemedi')).toBeInTheDocument();
  expect(screen.queryByText('Panelde senin için bir sayfa yok')).not.toBeInTheDocument();
});

it('opens Etkinlikler for a member who is only staff of a Competition', async () => {
  const user = signIn(['/UYELER/ARGE/WEBLAB']);
  (ticketsApi.listDoorEvents as jest.Mock).mockResolvedValue([]);
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: {} });
  (competitionsApi.mineStaff as jest.Mock).mockResolvedValue([{ competition: { id: 'c1' } }]);
  render(
    <ReadFacts user={user}>
      <DashboardPage />
    </ReadFacts>,
  );
  // The clock is faked, so React's own effects run only inside act
  await act(async () => undefined);
  expect(mockReplace).toHaveBeenCalledWith('/events');
});

it('opens Etkinlikler for a member who is only added to an event', async () => {
  const user = signIn(['/UYELER/ARGE/WEBLAB']);
  (ticketsApi.listDoorEvents as jest.Mock).mockResolvedValue([]);
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: {} });
  (eventsApi.list as jest.Mock).mockResolvedValue([{ id: 'e1' }]);
  render(
    <ReadFacts user={user}>
      <DashboardPage />
    </ReadFacts>,
  );
  await act(async () => undefined);
  expect(mockReplace).toHaveBeenCalledWith('/events');
});

it('says "no page" when core reads fine and gives the member nothing', async () => {
  const user = signIn(['/UYELER/ARGE/WEBLAB']);
  (ticketsApi.listDoorEvents as jest.Mock).mockResolvedValue([]);
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: {} });
  render(
    <ReadFacts user={user}>
      <DashboardPage />
    </ReadFacts>,
  );
  expect(
    await screen.findByRole('heading', { name: 'Panelde senin için bir sayfa yok' }),
  ).toBeInTheDocument();
  expect(screen.queryByText('Yüklenemedi')).not.toBeInTheDocument();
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

it('reads the summary again on Yeniden dene', async () => {
  signIn(['/YK']);
  (dashboardApi.summary as jest.Mock)
    .mockResolvedValue({
      ...base,
      home: {
        ...charts,
        todo: { drafts: [], incomplete: [], failedCertificates: [], subjectRequests: null },
        week: { from: '', to: '', events: [], sessions: [] },
        compare: null,
      },
    } satisfies DashboardSummary)
    .mockRejectedValueOnce(new ProblemError(500, 'Internal Server Error'));
  render(<DashboardPage />);
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Yeniden dene' }));
  expect(await screen.findByRole('region', { name: /^Bu hafta/ })).toBeInTheDocument();
  expect(screen.queryByText('Özet yüklenemedi')).not.toBeInTheDocument();
});

it('puts the News waiting on YK first in the strip, each to its view of the queue', async () => {
  signIn(['/YK']);
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({
    news: {
      mode: 'on',
      writableTeams: [],
      reviewTeams: [],
      canApprove: true,
      canManage: true,
      canReadAll: true,
      surfaces: [],
    },
  });
  (newsApi.list as jest.Mock).mockImplementation(async ({ view }: { view: string }) => ({
    items:
      view === 'queue'
        ? [
            {
              id: 'n1',
              state: 'in_review',
              pendingState: 'in_review',
              pending: { state: 'in_review', submittedAt: '2026-11-19T10:00:00Z' },
            },
          ]
        : [{ id: 'n2', state: 'leader_review', pendingState: 'leader_review' }],
    nextCursor: null,
  }));
  (dashboardApi.summary as jest.Mock).mockResolvedValue({
    ...base,
    home: {
      ...charts,
      todo: { drafts: [], incomplete: [], failedCertificates: [], subjectRequests: null },
      week: { from: '2026-11-21T21:00:00Z', to: '2026-11-28T21:00:00Z', events: [], sessions: [] },
      compare: null,
    },
  } satisfies DashboardSummary);
  render(<DashboardPage />);
  const approvals = await screen.findByRole('link', {
    name: /1 haber ve duyuru onayını bekliyor/,
  });
  expect(approvals).toHaveAttribute('href', '/news/queue?view=approval');
  expect(screen.getByText('1 tanesi 48 saati geçti')).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: /1 haber ve duyuru ön onayını bekliyor/ }),
  ).toHaveAttribute('href', '/news/queue?view=review');
});

it('tells a Leader what waits for their Team’s site', async () => {
  signIn(['/UYELER/ARGE/ARTLAB/LIDERLER']);
  const team = { id: 'g-artlab', code: 'ARTLAB', path: '/UYELER/ARGE/ARTLAB' };
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({
    news: {
      mode: 'on',
      writableTeams: [{ ...team, basis: 'leader', surfaces: ['artlab'] }],
      reviewTeams: [team],
      canApprove: false,
      canManage: false,
      canReadAll: false,
      surfaces: [],
      requestableSurfaces: [],
      sites: [{ key: 'artlab', name: 'ARTLAB' }],
    },
  });
  (newsApi.list as jest.Mock).mockResolvedValue({ items: [], nextCursor: null });
  (newsApi.siteRequests as jest.Mock).mockResolvedValue({
    items: [{ state: 'waiting', askedAt: new Date().toISOString(), canAnswer: true }],
  });
  (dashboardApi.summary as jest.Mock).mockResolvedValue({
    ...base,
    home: {
      ...charts,
      todo: { drafts: [], incomplete: [], failedCertificates: [], subjectRequests: null },
      week: { from: '2026-11-21T21:00:00Z', to: '2026-11-28T21:00:00Z', events: [], sessions: [] },
      compare: null,
    },
  } satisfies DashboardSummary);
  render(<DashboardPage />);
  expect(
    await screen.findByRole('link', {
      name: /1 haber ve duyuru sitende yayımlanmak için yanıtını bekliyor/,
    }),
  ).toHaveAttribute('href', '/news/queue?view=site');
});
