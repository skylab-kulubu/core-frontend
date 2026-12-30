import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { AuthenticatedChrome } from '@/components/layout/AuthenticatedChrome';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import { useChromeNavigation } from '@/components/layout/use-navigation-context';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { competitorsApi } from '@/lib/api/competitors';
import { competitionsApi } from '@/lib/api/competitions';
import { eventsApi } from '@/lib/api/events';
import { membershipsApi } from '@/lib/api/memberships';
import { problemReportsApi } from '@/lib/api/problem-reports';
import { ticketsApi } from '@/lib/api/tickets';
import { PROBLEM_REPORTS_CHANGED } from '@/lib/problem-reports';
import type { UserDto } from '@/types/api';

jest.mock('@/lib/api/tickets', () => ({
  ticketsApi: { listDoorEvents: jest.fn() },
}));

jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn() },
}));

// An older core without the launcher route: the sidebar keeps its three consoles
jest.mock('@/lib/api/shell', () => ({
  shellApi: { get: jest.fn().mockRejectedValue(new Error('HTTP 404')) },
}));

jest.mock('@/lib/api/competitors', () => ({
  competitorsApi: { listByEvent: jest.fn() },
}));

jest.mock('@/lib/api/events', () => ({
  eventsApi: { get: jest.fn(), list: jest.fn().mockResolvedValue([]) },
}));

jest.mock('@/lib/api/problem-reports', () => ({
  problemReportsApi: { list: jest.fn() },
}));

jest.mock('@/lib/api/identity', () => ({
  identityApi: {
    listGroups: jest.fn().mockResolvedValue([]),
    searchPeople: jest.fn().mockResolvedValue([]),
  },
}));

jest.mock('@/lib/api/memberships', () => ({ membershipsApi: { mine: jest.fn() } }));

let currentPathname = '/dashboard';

jest.mock('next/navigation', () => ({
  usePathname: () => currentPathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

const user: UserDto = {
  id: '1',
  username: 'yk',
  email: 'yk@example.com',
  firstName: 'Y',
  lastName: 'K',
  roles: [],
  groups: ['/UYELER/YK'],
};

/** A page that says what the chrome's navigation facts tell it. */
function NavigationFacts() {
  const navigation = useChromeNavigation();
  return (
    <p>
      {navigation.settled ? 'whole' : 'waiting'} · {navigation.hasDoorAssignment ? 'door' : 'none'}{' '}
      · {navigation.failed ? 'failed' : 'read'}
    </p>
  );
}

function NamedEvent() {
  useChromeCrumbName('/events/event-1', "Yıldız Hackathon '26");
  return <p>İçerik</p>;
}

/** core's answer for a WEBLAB Leader who also leads its Sub-team MOBIL (core ticket 12). */
const LEADER_CAN = {
  'ticket.read': true,
  'competitor.update': true,
  'door.checkIn': true,
  'certificate.read': true,
};
const WEBLAB_LEADER_CAPABILITIES = {
  editableSites: [],
  teams: [
    { team: 'MOBIL', levels: ['LEADER'], can: LEADER_CAN },
    { team: 'WEBLAB', levels: ['LEADER', 'MEMBER'], can: LEADER_CAN },
  ],
  otherTeams: { can: {} },
  noOwnerTeam: { can: {} },
};

describe('AuthenticatedChrome', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    currentPathname = '/dashboard';
    window.localStorage.clear();
    window.sessionStorage.clear();
    (ticketsApi.listDoorEvents as jest.Mock).mockResolvedValue([]);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue(WEBLAB_LEADER_CAPABILITIES);
    (competitorsApi.listByEvent as jest.Mock).mockResolvedValue([]);
  });

  it('closes the mobile menu when the viewport crosses into desktop', async () => {
    let onChange: ((event: MediaQueryListEvent) => void) | undefined;
    let desktop = false;
    window.matchMedia = jest.fn().mockImplementation(() => ({
      get matches() {
        return desktop;
      },
      media: '(min-width: 48rem)',
      addEventListener: (_event: string, listener: (event: MediaQueryListEvent) => void) => {
        onChange = listener;
      },
      removeEventListener: jest.fn(),
    }));
    const pointer = userEvent.setup();
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );
    await pointer.click(screen.getByRole('button', { name: 'Menüyü aç' }));
    expect(screen.getByRole('dialog', { name: 'Gezinme' })).toBeInTheDocument();

    act(() => {
      desktop = true;
      onChange?.({ matches: true } as MediaQueryListEvent);
    });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Gezinme' })).not.toBeInTheDocument(),
    );
  });

  it('puts the unpaid year over the page without mounting the page again', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'membership.read': false } });
    let answer: (own: unknown) => void = () => undefined;
    (membershipsApi.mine as jest.Mock).mockReturnValue(new Promise((ok) => (answer = ok)));
    const mounted = jest.fn();
    function Page() {
      React.useEffect(mounted, []);
      return <p>İçerik</p>;
    }
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <Page />
      </AuthenticatedChrome>,
    );
    await waitFor(() => expect(membershipsApi.mine).toHaveBeenCalled());
    // The page does not wait for the answer
    expect(screen.getByText('İçerik')).toBeInTheDocument();
    await act(async () =>
      answer({
        status: 'not_member',
        reminder: true,
        year: { label: '2026–2027', feeKurus: 2000 },
      }),
    );
    const strip = screen.getByText('2026–2027 üyeliğin yok.');
    expect(
      strip.compareDocumentPosition(screen.getByText('İçerik')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(mounted).toHaveBeenCalledTimes(1);
  });

  it('links the editor sign-in of each site core says the person may edit', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      editableSites: [
        { clientId: 'frontend-artlab', name: 'ARTLAB', url: 'https://artlab.yildizskylab.com' },
      ],
    });
    const pointer = userEvent.setup();
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );

    await pointer.click(screen.getByRole('button', { name: 'Hesap: Y K' }));
    await pointer.click(await screen.findByRole('menuitem', { name: 'Siteyi düzenle' }));
    expect(await screen.findByRole('menuitem', { name: 'ARTLAB' })).toHaveAttribute(
      'href',
      'https://artlab.yildizskylab.com/api/signin',
    );
  });

  it('shows no site editing when core lists no site or cannot be read', async () => {
    (capabilitiesApi.get as jest.Mock).mockRejectedValue(new Error('HTTP 503'));
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );

    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    const pointer = userEvent.setup();
    await pointer.click(screen.getByRole('button', { name: 'Hesap: Y K' }));
    await screen.findByRole('menuitem', { name: 'Hesap merkezi' });
    expect(screen.queryByRole('menuitem', { name: 'Siteyi düzenle' })).not.toBeInTheDocument();
  });

  it('discovers door assignments and exposes the door workspace', async () => {
    const doorUser: UserDto = {
      ...user,
      id: 'door-1',
      username: 'door',
      email: 'door@example.com',
      groups: ['/UYELER/ARGE/WEBLAB'],
    };
    (ticketsApi.listDoorEvents as jest.Mock).mockResolvedValue([{ id: 'event-1', name: 'Hack' }]);

    render(
      <AuthenticatedChrome sidebarUser={doorUser}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );

    await waitFor(() => expect(screen.getByRole('link', { name: 'Kapı' })).toBeInTheDocument());
    expect(screen.queryByRole('link', { name: 'Kullanıcılar' })).not.toBeInTheDocument();
  });

  it('hands its pages the menu’s facts once core and the doors have answered', async () => {
    (ticketsApi.listDoorEvents as jest.Mock).mockResolvedValue([{ id: 'event-1', name: 'Hack' }]);
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <NavigationFacts />
      </AuthenticatedChrome>,
    );
    expect(screen.getByText('waiting · none · read')).toBeInTheDocument();
    expect(await screen.findByText('whole · door · read')).toBeInTheDocument();
  });

  it('gives a Competition’s staff Etkinlikler, where theirs are listed', async () => {
    const member: UserDto = { ...user, id: 'staff-1', groups: ['/UYELER/ARGE/WEBLAB'] };
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({});
    const mine = jest.spyOn(competitionsApi, 'mineStaff').mockResolvedValue([
      {
        competition: { id: 'c1', name: 'Hafta 4', status: 'running' },
        event: { id: 'e1', name: 'AGC Gecesi' },
        grantedAt: '2026-10-01T10:00:00Z',
      },
    ]);
    render(
      <AuthenticatedChrome sidebarUser={member}>
        <NavigationFacts />
      </AuthenticatedChrome>,
    );
    expect(await screen.findByRole('link', { name: 'Etkinlikler' })).toBeInTheDocument();
    mine.mockRestore();
  });

  it('gives who may edit an event no group of theirs names Etkinlikler, asked once', async () => {
    const member: UserDto = { ...user, id: 'co-1', groups: ['/UYELER/ARGE/WEBLAB'] };
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({});
    const mine = jest.spyOn(competitionsApi, 'mineStaff').mockResolvedValue([]);
    (eventsApi.list as jest.Mock).mockResolvedValueOnce([{ id: 'e1', name: 'AGC Gecesi' }]);
    const chrome = (
      <AuthenticatedChrome sidebarUser={member}>
        <NavigationFacts />
      </AuthenticatedChrome>
    );
    const { unmount } = render(chrome);
    expect(await screen.findByRole('link', { name: 'Etkinlikler' })).toBeInTheDocument();
    // The next page load reads the kept answer
    unmount();
    render(chrome);
    expect(await screen.findByRole('link', { name: 'Etkinlikler' })).toBeInTheDocument();
    expect(eventsApi.list).toHaveBeenCalledTimes(1);
    mine.mockRestore();
  });

  it('asks neither for whom the menu has Etkinlikler anyway', async () => {
    const mine = jest.spyOn(competitionsApi, 'mineStaff');
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <NavigationFacts />
      </AuthenticatedChrome>,
    );
    expect(await screen.findByText('whole · none · read')).toBeInTheDocument();
    expect(mine).not.toHaveBeenCalled();
    expect(eventsApi.list).not.toHaveBeenCalled();
    mine.mockRestore();
  });

  it('keeps a door list it could not read apart from an empty one', async () => {
    (ticketsApi.listDoorEvents as jest.Mock).mockRejectedValue(new Error('HTTP 503'));
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <NavigationFacts />
      </AuthenticatedChrome>,
    );
    expect(await screen.findByText('whole · none · failed')).toBeInTheDocument();
  });

  it('says so when core’s capabilities could not be read', async () => {
    (capabilitiesApi.get as jest.Mock).mockRejectedValue(new Error('HTTP 503'));
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <NavigationFacts />
      </AuthenticatedChrome>,
    );
    expect(await screen.findByText('whole · none · failed')).toBeInTheDocument();
  });

  it('restores and persists the desktop sidebar width preference', async () => {
    window.localStorage.setItem('skylab.admin.sidebar-collapsed', 'true');
    const pointer = userEvent.setup();
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );

    const expand = await screen.findByRole('button', { name: 'Kenar çubuğunu genişlet' });
    await pointer.click(expand);
    expect(window.localStorage.getItem('skylab.admin.sidebar-collapsed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Kenar çubuğunu daralt' })).toBeInTheDocument();
  });

  it('reads no event for the sidebar: an event’s pages are its tabs', async () => {
    currentPathname = '/events/event-1/participants';
    const leader = { ...user, groups: ['/UYELER/ARGE/WEBLAB/LIDERLER'] };
    render(
      <AuthenticatedChrome sidebarUser={leader}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );

    const current = await screen.findAllByRole('link', { name: 'Etkinlikler', current: 'page' });
    expect(current[0]).toHaveAttribute('href', '/events');
    await act(async () => undefined);
    expect(eventsApi.get).not.toHaveBeenCalled();
    expect(competitorsApi.listByEvent).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Katılımcılar' })).not.toBeInTheDocument();
  });

  it('opens an event’s door without the sidebar', async () => {
    currentPathname = '/events/event-1/door';
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>Kapı</p>
      </AuthenticatedChrome>,
    );

    expect(screen.getByText('Kapı', { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Özet' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Sayfa yolu' })).not.toBeInTheDocument();
  });

  it('names the browser tab after the page and its record', async () => {
    currentPathname = '/events/event-1/program';
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <NamedEvent />
      </AuthenticatedChrome>,
    );

    await waitFor(() => expect(document.title).toBe("Yıldız Hackathon '26 · Program · SKY LAB"));
  });

  it('names the open event in the trail', async () => {
    currentPathname = '/events/event-1/program';
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <NamedEvent />
      </AuthenticatedChrome>,
    );

    const trail = screen.getAllByRole('navigation', { name: 'Sayfa yolu' })[0];
    expect(await within(trail).findAllByText("Yıldız Hackathon '26")).not.toHaveLength(0);
    expect(within(trail).queryByText('…')).not.toBeInTheDocument();
  });

  it('keeps the section of a two-step trail whole and cuts the record name instead', async () => {
    currentPathname = '/events/event-1/program';
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <NamedEvent />
      </AuthenticatedChrome>,
    );

    const trail = screen.getAllByRole('navigation', { name: 'Sayfa yolu' })[0];
    expect(trail.className).toContain('[&_ol>li:first-child:nth-last-child(2)]:shrink-0');
    expect(trail.className).toContain('[&_ol>li:last-child:nth-child(2)]:shrink');
  });

  it('lists Harita bölgeleri only once core says media.delete (media:manage)', async () => {
    currentPathname = '/seasons';
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'media.delete': true } });
    const first = render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );
    expect(await screen.findByRole('link', { name: 'Harita bölgeleri' })).toHaveAttribute(
      'href',
      '/map-regions',
    );
    first.unmount();

    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'media.delete': false } });
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );
    expect(await screen.findByRole('link', { name: 'Yıllar' })).toBeInTheDocument();
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    expect(screen.queryByRole('link', { name: 'Harita bölgeleri' })).not.toBeInTheDocument();
  });

  it('takes the open count the problem reports page read, asking core nothing more', async () => {
    currentPathname = '/problem-reports';
    const list = problemReportsApi.list as jest.Mock;
    list.mockResolvedValue({ items: [{ id: 'a', status: 'open' }], nextCursor: '' });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ can: { 'problemReport.read': true } });
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );
    const entry = (open: number) => ({
      name: new RegExp(`Sorun bildirimleri\\D*${open} bekleyen`),
    });
    await screen.findByRole('link', entry(1));
    list.mockClear();
    act(() => {
      window.dispatchEvent(new CustomEvent(PROBLEM_REPORTS_CHANGED, { detail: 4 }));
    });
    expect(screen.getByRole('link', entry(4))).toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new Event(PROBLEM_REPORTS_CHANGED));
    });
    await screen.findByRole('link', entry(1));
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('lists Üyelik alone for who only records memberships, once core says so', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: { 'membership.read': true, 'membership.record': true },
    });
    render(
      <AuthenticatedChrome sidebarUser={{ ...user, groups: [], roles: ['membership:record'] }}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );
    const link = await screen.findByRole('link', { name: 'Üyelik' });
    expect(link).toHaveAttribute('href', '/memberships');
    expect(screen.queryByRole('link', { name: 'Kullanıcılar' })).not.toBeInTheDocument();
  });

  it('lists Seriler only over a core that has them', async () => {
    currentPathname = '/seasons';
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      otherTeams: { can: { 'competition.manage': true, 'series.manage': true } },
    });
    const first = render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );
    expect(await screen.findByRole('link', { name: 'Seriler' })).toHaveAttribute('href', '/series');
    first.unmount();

    (capabilitiesApi.get as jest.Mock).mockClear();
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      otherTeams: { can: { 'competition.manage': true } },
    });
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );
    expect(await screen.findByRole('link', { name: 'Yıllar' })).toBeInTheDocument();
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.queryByRole('link', { name: 'Seriler' })).not.toBeInTheDocument();
  });

  it('puts the search in the top bar and opens it from there', async () => {
    const pointer = userEvent.setup();
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );
    await pointer.click(screen.getAllByRole('button', { name: 'Ara' })[0]);
    expect(
      await screen.findByRole('combobox', { name: 'Sayfa, etkinlik ya da kişi ara' }),
    ).toBeInTheDocument();
  });

  it('draws the account menu once, in the top bar', async () => {
    render(
      <AuthenticatedChrome sidebarUser={user}>
        <p>İçerik</p>
      </AuthenticatedChrome>,
    );
    expect(await screen.findAllByRole('button', { name: 'Hesap: Y K' })).toHaveLength(1);
  });
});
