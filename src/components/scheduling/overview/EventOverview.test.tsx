import { screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import EventOverviewPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/page';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { certificatesApi } from '@/lib/api/certificates';
import { eventDaysApi } from '@/lib/api/eventDays';
import { eventsApi } from '@/lib/api/events';
import { ticketsApi } from '@/lib/api/tickets';
import {
  guestTicket,
  primeEventWorkspace,
  renderEventTab,
  signInAs,
  workspaceEvent,
  workspaceSession,
} from '@/test/event-workspace';

jest.mock('next/navigation', () => jest.requireActual('@/test/event-workspace').navigationModule);
jest.mock('@/context/AuthContext', () => jest.requireActual('@/test/event-workspace').authModule);
jest.mock('@/lib/api/events', () => jest.requireActual('@/test/event-workspace').eventsModule);
jest.mock(
  '@/lib/api/eventDays',
  () => jest.requireActual('@/test/event-workspace').eventDaysModule,
);
jest.mock('@/lib/api/sessions', () =>
  jest.requireActual('@/test/event-workspace').sessionsModule(),
);
jest.mock('@/lib/api/tickets', () => jest.requireActual('@/test/event-workspace').ticketsModule);
jest.mock('@/lib/api/identity', () => jest.requireActual('@/test/event-workspace').identityModule);
jest.mock(
  '@/lib/api/competitors',
  () => jest.requireActual('@/test/event-workspace').competitorsModule,
);
jest.mock('@/lib/api/teams', () => jest.requireActual('@/test/event-workspace').teamsModule);
jest.mock('@/lib/api/seasons', () => jest.requireActual('@/test/event-workspace').seasonsModule);
jest.mock('@/lib/api/raffles', () => jest.requireActual('@/test/event-workspace').rafflesModule);
jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn(() => Promise.reject(new TypeError('Failed to fetch'))) },
}));
jest.mock('@/lib/api/certificates', () => ({
  certificatesApi: { summary: jest.fn(() => Promise.reject(new Error('no'))) },
}));
jest.mock('@/lib/scheduling/save-event', () =>
  jest.requireActual('@/test/event-workspace').saveEventModule(),
);

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

/** A published event running now, with a session on and the next one after it. */
const live = {
  ...workspaceEvent,
  status: 'published',
  startDate: at(-60),
  endDate: at(300),
  capacity: 10,
  attendanceRule: 'once',
  formUrl: 'https://forms.example.test/f1',
  formAlias: 'gecekodu26',
};
const running = {
  ...workspaceSession,
  id: 's1',
  title: 'Takım çalışması',
  startTime: at(-30),
  endTime: at(30),
};
const next = {
  ...workspaceSession,
  id: 's2',
  title: 'Mentor turu',
  speakerName: 'Mehmet Kaya',
  startTime: at(120),
  endTime: at(180),
};
const ticket = (id: string, extra: object) => ({ ...guestTicket, id, ...extra });

function opensLive() {
  (eventsApi.get as jest.Mock).mockResolvedValue(live);
  (eventDaysApi.listSessions as jest.Mock).mockResolvedValue([running, next]);
  (ticketsApi.listByEvent as jest.Mock).mockResolvedValue([
    ticket('t1', { sent: true, checkIns: [{ id: 'c1', sessionId: 's1' }] }),
    ticket('t2', { sent: false }),
    ticket('t3', { sent: true }),
  ]);
  (certificatesApi.summary as jest.Mock).mockResolvedValue({
    eventId: 'e1',
    eligibleCount: 3,
    issuedCount: 1,
    revokedCount: 0,
    queuedCount: 0,
    failedCount: 0,
    resolution: {},
  });
}

describe('event overview', () => {
  beforeEach(primeEventWorkspace);
  // Back to unreadable after a test that set core's answer
  afterEach(() => {
    (capabilitiesApi.get as jest.Mock).mockImplementation(() =>
      Promise.reject(new TypeError('Failed to fetch')),
    );
  });

  it('starts with what runs now and the next session, the programme a link away', async () => {
    signInAs(['/UYELER/YK']);
    opensLive();
    await renderEventTab(<EventOverviewPage />);

    const now = (await screen.findByRole('heading', { name: 'Şimdi' })).closest('section')!;
    expect(within(now).getByText('Takım çalışması')).toBeInTheDocument();
    expect(within(now).getByText(/^Sürüyor · /)).toBeInTheDocument();
    expect(await within(now).findByText('1 kişi girdi')).toBeInTheDocument();
    expect(within(now).getByText('Mentor turu')).toBeInTheDocument();
    expect(within(now).getByText(/^Sıradaki · /)).toBeInTheDocument();
    expect(within(now).getByText('Mehmet Kaya')).toBeInTheDocument();
    expect(within(now).getByRole('link', { name: /Program/ })).toHaveAttribute(
      'href',
      '/events/e1/program',
    );
  });

  it('gives four figures, each opening the page that lists them', async () => {
    signInAs(['/UYELER/YK']);
    opensLive();
    await renderEventTab(<EventOverviewPage />);

    const figures = await screen.findByRole('group', { name: 'Sayılar' });
    const figure = (name: string) => within(figures).getByRole('link', { name: new RegExp(name) });
    await waitFor(() => expect(figure('Kayıt')).toHaveTextContent('3 / 10'));
    expect(figure('Kayıt')).toHaveAttribute('href', '/events/e1/participants');
    expect(figure('Girdi')).toHaveTextContent('1');
    // The list opens on the view the figure counts
    expect(figure('Girdi')).toHaveAttribute('href', '/events/e1/participants?gorunum=girdi');
    expect(figure('Bilet gitmedi')).toHaveTextContent('1');
    expect(figure('Bilet gitmedi')).toHaveAttribute(
      'href',
      '/events/e1/participants?gorunum=bilet-gitmedi',
    );
    // Who qualified and has not had one yet, after those already given
    await waitFor(() => expect(figure('Sertifika alacak')).toHaveTextContent('2'));
    expect(figure('Sertifika alacak')).toHaveTextContent('1 verildi');
    expect(figure('Sertifika alacak')).toHaveAttribute('href', '/events/e1/certificates');
  });

  it('leaves the certificate figure out of an event without a rule', async () => {
    signInAs(['/UYELER/YK']);
    opensLive();
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...live, attendanceRule: 'none' });
    await renderEventTab(<EventOverviewPage />);
    const figures = await screen.findByRole('group', { name: 'Sayılar' });
    await waitFor(() => expect(within(figures).getAllByRole('link')).toHaveLength(3));
    expect(within(figures).queryByText('Sertifika alacak')).not.toBeInTheDocument();
  });

  it('says what is left to do and where it is done', async () => {
    signInAs(['/UYELER/YK']);
    opensLive();
    await renderEventTab(<EventOverviewPage />);
    const todo = (await screen.findByRole('heading', { name: 'Yapılacaklar' })).closest('section')!;
    expect(within(todo).getByRole('link', { name: 'Kapak ekle' })).toHaveAttribute(
      'href',
      '/events/e1/settings/general#kapak',
    );
    expect(within(todo).getAllByText('Ayarlar › Genel').length).toBeGreaterThan(0);
    expect(within(todo).getByRole('link', { name: 'Açıklama yaz' })).toBeInTheDocument();
    // What the event has is not listed: it has a form
    expect(within(todo).queryByRole('link', { name: 'Kayıt yolu ekle' })).toBeNull();
  });

  it('asks for a way to register where the event has neither a form nor an external link', async () => {
    signInAs(['/UYELER/YK']);
    opensLive();
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...live, formUrl: '', formAlias: '' });
    await renderEventTab(<EventOverviewPage />);
    const todo = (await screen.findByRole('heading', { name: 'Yapılacaklar' })).closest('section')!;
    expect(within(todo).getByRole('link', { name: 'Kayıt yolu ekle' })).toHaveAttribute(
      'href',
      '/events/e1/participants/settings#kayit-formu',
    );
  });

  it('hands out the application link with its copy and QR', async () => {
    signInAs(['/UYELER/YK']);
    opensLive();
    await renderEventTab(<EventOverviewPage />);
    const share = (await screen.findByRole('heading', { name: 'Paylaş' })).closest('section')!;
    expect(within(share).getByText('Başvuru formu')).toBeInTheDocument();
    expect(within(share).getByRole('link', { name: /gecekodu26/ })).toBeInTheDocument();
    expect(
      within(share).getByRole('button', { name: 'Başvuru formu bağlantısını kopyala' }),
    ).toBeInTheDocument();
    expect(within(share).getByRole('button', { name: 'Başvuru formu QR' })).toBeInTheDocument();
  });

  it('repeats no detail kept on its own page', async () => {
    signInAs(['/UYELER/YK']);
    opensLive();
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'Şimdi' });
    for (const name of [
      'Temel bilgiler',
      'Konum',
      'Son kayıtlar',
      'İlgili',
      'Açıklama',
      'Sertifikalar',
      'Kayıtlar',
    ]) {
      expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByText('Geri bildirim formu')).not.toBeInTheDocument();
  });

  it('gives a reader who does not edit the event its facts, read only, in place of the to-dos', async () => {
    signInAs(['/UYELER/DK']);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: {},
      teams: [],
      otherTeams: { can: { 'event.update': false, 'ticket.read': true } },
      noOwnerTeam: { can: { 'event.update': false } },
    });
    opensLive();
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...live,
      seasonId: 's1',
      coOrganizerTeams: ['WEBLAB'],
      registrationClosesAt: '2026-11-30T23:59:00+03:00',
      locationAddress: 'Davutpaşa Kampüsü',
      description: 'Gece boyu kod',
    });
    const { seasonsApi } = jest.requireMock('@/lib/api/seasons');
    seasonsApi.list.mockResolvedValue([{ id: 's1', name: '2026-2027' }]);
    await renderEventTab(<EventOverviewPage />);
    const facts = (await screen.findByRole('heading', { name: 'Bilgiler' })).closest('section')!;
    expect(within(facts).getByText('GECEKODU · Ortak: WEBLAB')).toBeInTheDocument();
    expect(await within(facts).findByText('2026-2027')).toBeInTheDocument();
    // core sends the door staff only to who may choose them: no row DK would always read as Yok
    expect(within(facts).queryByText('Kapı görevlisi')).not.toBeInTheDocument();
    expect(within(facts).getByText(/^30 Kasım 2026/)).toBeInTheDocument();
    expect(within(facts).getByText('Davutpaşa Kampüsü')).toBeInTheDocument();
    expect(within(facts).getByText('Gece boyu kod')).toBeInTheDocument();
    // Read only: nothing in it opens a setting
    expect(within(facts).queryByRole('link')).not.toBeInTheDocument();
  });

  it('offers DK no E-posta gönder, which core refuses them', async () => {
    signInAs(['/UYELER/DK']);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: {},
      teams: [],
      otherTeams: { can: { 'event.update': false, 'ticket.read': true } },
      noOwnerTeam: { can: { 'event.update': false } },
    });
    opensLive();
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'Bilgiler' });
    const commands = screen.getByRole('group', { name: 'Etkinlik komutları' });
    await waitFor(() =>
      expect(within(commands).queryByRole('button', { name: 'E-posta gönder' })).toBeNull(),
    );
  });

  it('keeps E-posta gönder for who edits the event', async () => {
    signInAs(['/UYELER/YK']);
    opensLive();
    await renderEventTab(<EventOverviewPage />);
    const commands = await screen.findByRole('group', { name: 'Etkinlik komutları' });
    expect(
      await within(commands).findByRole('button', { name: 'E-posta gönder' }),
    ).toBeInTheDocument();
  });

  it('keeps the editor’s overview without the facts', async () => {
    signInAs(['/UYELER/YK']);
    opensLive();
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'Yapılacaklar' });
    expect(screen.queryByRole('heading', { name: 'Bilgiler' })).not.toBeInTheDocument();
  });

  it('shows a reader who does not edit the event no to-do list', async () => {
    signInAs(['/UYELER/DK']);
    // core: DK reads every event and writes none
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: {},
      teams: [],
      otherTeams: { can: { 'event.update': false, 'ticket.read': true } },
      noOwnerTeam: { can: { 'event.update': false } },
    });
    opensLive();
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'Paylaş' });
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Yapılacaklar' })).not.toBeInTheDocument(),
    );
  });

  it('opens a draft on what it lacks before it is published, without figures', async () => {
    signInAs(['/UYELER/YK']);
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, status: 'draft' });
    await renderEventTab(<EventOverviewPage />);
    expect(await screen.findByRole('heading', { name: 'Yayına hazırlık' })).toBeInTheDocument();
    expect(screen.getByText('2/6 hazır')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Program' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Sayılar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Paylaş' })).not.toBeInTheDocument();
  });

  it('ticks the way to register of a draft that has an external link and no form', async () => {
    signInAs(['/UYELER/YK']);
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      status: 'draft',
      formUrl: '',
      extraFormUrls: [],
      externalRegistrationUrl: 'https://forms.office.com/r/x',
    });
    await renderEventTab(<EventOverviewPage />);
    const item = (await screen.findByText('Kayıt yolu')).closest('a')!;
    expect(within(item).getByText('tamam')).toBeInTheDocument();
    expect(screen.queryByText('Başvuru formu')).not.toBeInTheDocument();
  });

  it('says how many sessions ran once the event is over', async () => {
    signInAs(['/UYELER/YK']);
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...live,
      startDate: at(-600),
      endDate: at(-300),
    });
    (eventDaysApi.listSessions as jest.Mock).mockResolvedValue([
      { ...running, startTime: at(-590), endTime: at(-500) },
    ]);
    await renderEventTab(<EventOverviewPage />);
    expect(await screen.findByRole('heading', { name: 'Program' })).toBeInTheDocument();
    expect(await screen.findByText('1 oturum yapıldı')).toBeInTheDocument();
  });
});
