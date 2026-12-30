import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import EventOverviewPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/page';
import EventEditRedirect from '@/app/(authorized)/(panel)/events/[id]/(workspace)/edit/page';
import EventGeneralSettingsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/settings/general/page';
import EventScheduleSettingsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/settings/schedule/page';
import EventSettingsLayout from '@/app/(authorized)/(panel)/events/[id]/(workspace)/settings/layout';
import EventFeaturesSettingsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/settings/features/page';
import EventContentPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/content/page';
import EventTeamSettingsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/settings/team/page';
import EventRegistrationSettingsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/participants/settings/page';
import EventParticipantsLayout from '@/app/(authorized)/(panel)/events/[id]/(workspace)/participants/layout';
import EventCompetitionPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/competition/page';
import EventParticipantsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/participants/page';
import EventProgramPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/program/page';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { eventDaysApi } from '@/lib/api/eventDays';
import { eventsApi, type CoreEvent } from '@/lib/api/events';
import { eventOrganizersApi } from '@/lib/api/event-organizers';
import { rafflesApi } from '@/lib/api/raffles';
import { ticketsApi } from '@/lib/api/tickets';
import { teamsApi } from '@/lib/api/teams';
import { endFormTrip, startFormTrip } from '@/components/scheduling/use-form-return';
import { readFormTitle } from '@/lib/api/skyforms';
import { saveEventWithSeason } from '@/lib/scheduling/save-event';
import {
  guestTicket,
  primeEventWorkspace,
  renderEventTab,
  signInAs,
  workspaceEvent,
  workspaceRouter,
} from '@/test/event-workspace';
import { itemsWithoutIcon } from '@/test/menu-icons';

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
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: { listByEvent: jest.fn().mockResolvedValue([]), leaderboard: jest.fn() },
}));
jest.mock('@/lib/api/skyforms', () => ({
  ...jest.requireActual('@/lib/api/skyforms'),
  readFormTitle: jest.fn(() => Promise.reject(new Error('not found'))),
}));
jest.mock('@/lib/api/teams', () => jest.requireActual('@/test/event-workspace').teamsModule);
jest.mock('@/lib/api/seasons', () => jest.requireActual('@/test/event-workspace').seasonsModule);
jest.mock('@/lib/api/raffles', () => jest.requireActual('@/test/event-workspace').rafflesModule);
// Unreadable by default (the group rule stands); a test sets core's answer
jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn(() => Promise.reject(new TypeError('Failed to fetch'))) },
}));
jest.mock('@/lib/scheduling/save-event', () =>
  jest.requireActual('@/test/event-workspace').saveEventModule(),
);
// An older core without Co-organizers (404) unless a test sets core's answer
jest.mock('@/lib/api/event-organizers', () => {
  const { ProblemError: Problem } = jest.requireActual('@/lib/api/core');
  return {
    eventOrganizersApi: {
      get: jest.fn(() => Promise.reject(new Problem(404, 'Not Found'))),
      put: jest.fn(),
    },
  };
});
// An older core without Event templates (404) unless a test sets core's answer
jest.mock('@/lib/api/certificates', () => {
  const actual = jest.requireActual('@/lib/api/certificates');
  const { ProblemError: Problem } = jest.requireActual('@/lib/api/core');
  return {
    ...actual,
    certificatesApi: {
      ...actual.certificatesApi,
      eventTemplate: jest.fn(() => Promise.reject(new Problem(404, 'Not Found'))),
      createEventTemplate: jest.fn(),
      resolve: jest.fn(() => Promise.resolve(null)),
    },
  };
});

/** core's capabilities: every Event write for GECEKODU. */
function allowStatusActions(write = true) {
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({
    teams: [{ team: 'GECEKODU', can: { 'event.update': write, 'event.delete': write } }],
  });
}

// Back to unreadable after a test that set core's answer
afterEach(() => {
  (capabilitiesApi.get as jest.Mock).mockImplementation(() =>
    Promise.reject(new TypeError('Failed to fetch')),
  );
});

/** The event's own menu (its pages), the open one marked as the current page. */
const menu = () => screen.getByRole('navigation', { name: 'Etkinlik' });
const tab = (name: string) => within(menu()).getByRole('link', { name: new RegExp(`^${name}`) });
const tabNames = () =>
  within(menu())
    .getAllByRole('link')
    // skylcn-ui 0.3.0 writes a count of 0 too, after the label
    .map((link) => link.textContent?.replace(/\s*\d+$/, ''));
/** A menu item by its whole name ("Genel", not "Genel bakış"). */
const item = (name: string) => within(menu()).getByRole('link', { name });
/** The tabs of the event's Ayarlar, over its pages. */
const settingsTabs = () => screen.getByRole('navigation', { name: 'Ayarlar' });
const SETTINGS = ['Genel', 'Zaman ve yer', 'Ekip', 'Görünüm', 'Yayın', 'Özellikler'];

describe('Event workspace layout', () => {
  beforeEach(primeEventWorkspace);
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('keeps the header and tabs over every tab, with the open route selected', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    await renderEventTab(<EventProgramPage />, '/events/e1/program');

    expect(await screen.findByRole('heading', { name: 'GeceKodu' })).toBeInTheDocument();
    expect(item('Ayarlar')).toHaveAttribute('href', '/events/e1/settings/general');
    expect(tab('Program')).toHaveAttribute('aria-current', 'page');
    expect(tab('Genel bakış')).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('heading', { name: 'Günler ve oturumlar' })).toBeInTheDocument();
  });

  it('reads an event that did not load again on Yeniden dene', async () => {
    signInAs(['/UYELER/YK']);
    (eventsApi.get as jest.Mock).mockRejectedValueOnce(new Error('down'));
    await renderEventTab(<EventProgramPage />, '/events/e1/program');
    expect(await screen.findByText('Etkinlik yüklenemedi')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Yeniden dene' }));
    expect(await screen.findByRole('heading', { name: 'GeceKodu' })).toBeInTheDocument();
    expect(screen.queryByText('Etkinlik yüklenemedi')).not.toBeInTheDocument();
  });

  it('moves between tabs without loading the event again', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    const workspace = await renderEventTab(<EventProgramPage />, '/events/e1/program');
    expect(await screen.findByRole('heading', { name: 'Günler ve oturumlar' })).toBeInTheDocument();
    // The event's own reads; the tab reads its cancelled tickets and its waiting list itself
    // (`?status=cancelled`, `?status=waitlisted`)
    const eventReads = () =>
      [eventsApi.get, eventDaysApi.listByEvent, ticketsApi.listByEvent].map(
        (call) =>
          (call as jest.Mock).mock.calls.filter(
            (args) => args[1] !== 'cancelled' && args[1] !== 'waitlisted',
          ).length,
      );
    const reads = eventReads();

    await workspace.openTab(<EventParticipantsPage />, '/events/e1/participants');

    // The participants tab is drawn (its roster's search), from the workspace's data
    expect(await screen.findByRole('searchbox', { name: 'Katılımcı ara' })).toBeInTheDocument();
    expect(tab('Katılımcılar')).toHaveAttribute('aria-current', 'page');
    expect(eventReads()).toEqual(reads);
  });

  it('shows the owner-team Leader every tab the event has', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'GeceKodu' });
    // Eight items: Dosyalar and Çekiliş wait until the event has some
    await waitFor(() =>
      expect(tabNames()).toEqual([
        'Genel bakış',
        'Katılımcılar',
        'Program',
        'Kapı',
        'Postalar',
        'Sertifikalar',
        'Yarışma',
        'Ayarlar',
      ]),
    );
    expect(tab('Genel bakış')).toHaveAttribute('aria-current', 'page');
    expect(
      within(screen.getByRole('group', { name: 'Etkinlik komutları' })).getByRole('link', {
        name: 'Kapı',
      }),
    ).toHaveAttribute('href', '/events/e1/door');
    expect(screen.queryByRole('button', { name: 'Hesabınla kaydol' })).not.toBeInTheDocument();
  });

  it('opens the tabs a Co-organizer team’s Leader may use, by core’s decision on the Event', async () => {
    signInAs(['/UYELER/ARGE/WEBLAB/LIDERLER']);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      teams: [{ team: 'WEBLAB', can: { 'event.update': true } }],
      otherTeams: { can: {} },
    });
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      viewer: {
        via: 'coTeam',
        can: {
          'event.update': true,
          'event.delete': false,
          'ticket.read': true,
          'certificate.issue': true,
          'certificate.template.assign': true,
          'competition.manage': true,
        },
      },
    });
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'GeceKodu' });
    await waitFor(() =>
      expect(tabNames()).toEqual(
        expect.arrayContaining(['Katılımcılar', 'Kapı', 'Postalar', 'Sertifikalar', 'Ayarlar']),
      ),
    );
    expect(item('Ayarlar')).toHaveAttribute('href', '/events/e1/settings/general');
  });

  it('shows door staff only the overview, the program and the door', async () => {
    signInAs(['/UYELER/ARGE/WEBLAB']);
    (ticketsApi.listDoorEvents as jest.Mock).mockResolvedValue([
      { id: 'e1', name: 'GeceKodu', ownerTeam: 'GECEKODU' },
    ]);
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'GeceKodu' });
    await waitFor(() =>
      expect(
        within(screen.getByRole('group', { name: 'Etkinlik komutları' })).getByRole('link', {
          name: 'Kapı',
        }),
      ).toBeInTheDocument(),
    );
    // Kapı in the menu opens its page (the scanning, the session QR); its settings stay hidden
    expect(tabNames()).toEqual(['Genel bakış', 'Program', 'Kapı']);
  });

  it('shows the cover whole beside the title, its colours behind the header', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      coverImageId: 'm1',
      coverImageUrl: 'https://cdn.example/kapak.png',
    });
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'GeceKodu' });

    // Whole in front of its own colours: the frame shows all of it, a blurred copy fills the ground
    const header = document.querySelector('[data-slot="object-page-header"]');
    const shown = [...(header?.querySelectorAll('img') ?? [])].filter((img) =>
      img.classList.contains('object-contain'),
    );
    expect(shown).toHaveLength(1);
    expect(shown[0]).toHaveAttribute('src', 'https://cdn.example/kapak.png');
    expect(header?.querySelector('[data-slot="object-cover-backdrop"] img')).toHaveAttribute(
      'src',
      'https://cdn.example/kapak.png',
    );
  });

  it('shows the competitor list to readers who cannot manage it once it has rows', async () => {
    signInAs(['/UYELER/ARGE/WEBLAB']);
    const { competitorsApi } = jest.requireMock('@/lib/api/competitors');
    competitorsApi.listByEvent.mockResolvedValue([{ id: 'c1', userId: 'u9', eventId: 'e1' }]);
    await renderEventTab(<EventCompetitionPage />, '/events/e1/competition');
    await waitFor(() => expect(tab('Yarışma')).toHaveAttribute('aria-current', 'page'));
    // The old records sit folded under the competitions
    expect(await screen.findByText('Henüz yarışma yok')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Göster' }));
    expect(await screen.findByRole('link', { name: /u9/ })).toHaveAttribute(
      'href',
      '/events/e1/competition/c1',
    );
    expect(screen.queryByRole('button', { name: 'Yarışma ekle' })).not.toBeInTheDocument();
  });

  it('keeps Yarışma when the competitor list could not be read', async () => {
    signInAs(['/UYELER/ARGE/WEBLAB']);
    const { competitorsApi } = jest.requireMock('@/lib/api/competitors');
    competitorsApi.listByEvent.mockRejectedValue(new ProblemError(503, 'Service Unavailable'));
    await renderEventTab(<EventCompetitionPage />, '/events/e1/competition');
    expect(await screen.findByText('Eski yarışmacı kayıtları yüklenemedi')).toBeInTheDocument();
    expect(tab('Yarışma')).toBeInTheDocument();
  });

  it('shows no Yarışma to a reader who may not read the competitors (403)', async () => {
    signInAs(['/UYELER/ARGE/WEBLAB']);
    const { competitorsApi } = jest.requireMock('@/lib/api/competitors');
    let refuse: (reason: Error) => void = () => undefined;
    competitorsApi.listByEvent.mockReturnValue(
      new Promise((_, reject) => {
        refuse = reject;
      }),
    );
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'GeceKodu' });
    // The answer comes last, and is taken in before the menu is looked at
    await act(async () => {
      refuse(new ProblemError(403, 'Forbidden'));
      await new Promise((taken) => setTimeout(taken, 0));
    });
    expect(tabNames()).not.toContain('Yarışma');
  });

  it.each([
    ['#participants', '/events/e1/participants'],
    ['#program', '/events/e1/program'],
    ['#files', '/events/e1/content'],
    ['#competitors', '/events/e1/competition'],
    ['#certificates', '/events/e1/certificates'],
  ])('sends an old %s link to its tab', async (hash, target) => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    window.history.replaceState(null, '', `/events/e1${hash}`);
    await renderEventTab(<EventOverviewPage />);
    expect(workspaceRouter.replace).toHaveBeenCalledWith(target);
  });

  it('leaves the overview and its #overview link where they are', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    window.history.replaceState(null, '', '/events/e1#overview');
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'GeceKodu' });
    expect(workspaceRouter.replace).not.toHaveBeenCalled();
  });

  it('saves the form Skyforms sends back to the event and opens its card on Kayıt ayarları', async () => {
    signInAs(['/UYELER/YK']);
    (saveEventWithSeason as jest.Mock).mockResolvedValue(undefined);
    window.history.replaceState(
      null,
      '',
      '/events/e1?formSlot=apply&formUrl=https%3A%2F%2Fforms.yildizskylab.com%2F11111111-1111-4111-8111-111111111111',
    );
    startFormTrip('apply');

    await renderEventTab(<EventOverviewPage />);

    await waitFor(() =>
      expect(saveEventWithSeason).toHaveBeenCalledWith(
        expect.objectContaining({
          formUrl: 'https://forms.yildizskylab.com/11111111-1111-4111-8111-111111111111',
        }),
        'e1',
        // the Event as read: only what Skyforms changed is sent
        expect.objectContaining({ formUrl: '' }),
        { notifyTicketHolders: false },
      ),
    );
    expect(await screen.findByText('Form bağlandı.')).toBeInTheDocument();
    // Its card shows what was linked, without the return in the address
    expect(workspaceRouter.replace).toHaveBeenCalledWith(
      '/events/e1/participants/settings#kayit-formu',
    );
  });

  it('brings a feedback form back to Postalar', async () => {
    signInAs(['/UYELER/YK']);
    (saveEventWithSeason as jest.Mock).mockResolvedValue(undefined);
    window.history.replaceState(
      null,
      '',
      '/events/e1?formSlot=feedback&formUrl=https%3A%2F%2Fforms.yildizskylab.com%2F22222222-2222-4222-8222-222222222222',
    );
    startFormTrip('feedback');
    await renderEventTab(<EventOverviewPage />);
    await waitFor(() =>
      expect(workspaceRouter.replace).toHaveBeenCalledWith('/events/e1/emails#geri-bildirim'),
    );
  });

  describe('a link that brings a form to an event', () => {
    const LINKED = 'https://forms.yildizskylab.com/33333333-3333-4333-8333-333333333333';
    const BROUGHT = 'https://forms.yildizskylab.com/11111111-1111-4111-8111-111111111111';

    async function open(linked: Partial<CoreEvent>, formUrl: string, slot = 'apply', trip = false) {
      signInAs(['/UYELER/YK']);
      (saveEventWithSeason as jest.Mock).mockReset().mockResolvedValue(undefined);
      (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, ...linked });
      window.history.replaceState(
        null,
        '',
        `/events/e1?formSlot=${slot}&formUrl=${encodeURIComponent(formUrl)}`,
      );
      if (trip) startFormTrip(slot);
      await renderEventTab(<EventOverviewPage />);
    }

    it('asks before another application form takes its place', async () => {
      const user = userEvent.setup();
      await open({ formUrl: LINKED }, BROUGHT);

      const question = await screen.findByRole('alertdialog', {
        name: 'Başvuru formu değişsin mi?',
      });
      expect(saveEventWithSeason).not.toHaveBeenCalled();
      await user.click(within(question).getByRole('button', { name: 'Formu değiştir' }));

      await waitFor(() =>
        expect(saveEventWithSeason).toHaveBeenCalledWith(
          expect.objectContaining({ formUrl: BROUGHT }),
          'e1',
          expect.objectContaining({ formUrl: LINKED }),
          { notifyTicketHolders: false },
        ),
      );
    });

    it('keeps the form there after Vazgeç, and a reload does not ask again', async () => {
      const user = userEvent.setup();
      await open({ formUrl: 'https://basvuru.example.test/gecekodu' }, BROUGHT);

      const question = await screen.findByRole('alertdialog');
      await user.click(within(question).getByRole('button', { name: 'Vazgeç' }));

      await waitFor(() => expect(window.location.search).toBe(''));
      expect(saveEventWithSeason).not.toHaveBeenCalled();
    });

    it('asks for the feedback form too', async () => {
      await open({ feedbackFormUrl: LINKED }, BROUGHT, 'feedback');
      expect(
        await screen.findByRole('alertdialog', { name: 'Geri bildirim formu değişsin mi?' }),
      ).toBeInTheDocument();
      expect(saveEventWithSeason).not.toHaveBeenCalled();
    });

    it('asks for an extra form too, by the name of its place', async () => {
      await open(
        { extraFormUrls: [{ label: 'CTF', url: LINKED }] },
        BROUGHT,
        encodeURIComponent('extra-0-CTF'),
      );
      expect(
        await screen.findByRole('alertdialog', { name: '"CTF" formu değişsin mi?' }),
      ).toBeInTheDocument();
      expect(saveEventWithSeason).not.toHaveBeenCalled();
    });

    it.each([
      ['apply', 'Başvuru formu bağlansın mı?'],
      ['feedback', 'Geri bildirim formu bağlansın mı?'],
      ['bilinmeyen', 'Ek form bağlansın mı?'],
    ])('asks before it fills the empty %s place, naming the form', async (slot, name) => {
      (readFormTitle as jest.Mock).mockResolvedValueOnce('GeceKodu başvuru');
      const user = userEvent.setup();
      await open({}, BROUGHT, slot);

      const question = await screen.findByRole('alertdialog', { name });
      expect(within(question).getByText('Gelen form: GeceKodu başvuru')).toBeInTheDocument();
      expect(saveEventWithSeason).not.toHaveBeenCalled();
      await user.click(within(question).getByRole('button', { name: 'Formu bağla' }));
      await waitFor(() => expect(saveEventWithSeason).toHaveBeenCalledTimes(1));
    });

    it('names the form by its address when its title cannot be read', async () => {
      await open({}, BROUGHT);
      const question = await screen.findByRole('alertdialog');
      expect(within(question).getByText(`Gelen form: ${BROUGHT}`)).toBeInTheDocument();
    });

    it('asks before it takes another form’s place even after a trip from there', async () => {
      await open({ formUrl: LINKED }, BROUGHT, 'apply', true);
      expect(
        await screen.findByRole('alertdialog', { name: 'Başvuru formu değişsin mi?' }),
      ).toBeInTheDocument();
      expect(saveEventWithSeason).not.toHaveBeenCalled();
      // The trip is over
      expect(endFormTrip('apply')).toBe(false);
    });

    it('asks after a trip from another place', async () => {
      startFormTrip('feedback', undefined, '/events/e1');
      await open({}, BROUGHT);
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      expect(saveEventWithSeason).not.toHaveBeenCalled();
    });

    it.each([
      ['in the same place', { formUrl: BROUGHT }, 'apply'],
      ['as an extra form', { extraFormUrls: [{ label: 'CTF', url: BROUGHT }] }, 'apply'],
      ['and the place is unknown', { extraFormUrls: [{ label: 'CTF', url: BROUGHT }] }, 'x'],
    ])('writes nothing when the form is there %s', async (_name, linked, slot) => {
      await open(linked, BROUGHT, slot);
      expect(await screen.findByText('Bu form etkinliğe zaten bağlı.')).toBeInTheDocument();
      expect(workspaceRouter.replace).toHaveBeenCalledWith(
        '/events/e1/participants/settings#kayit-formu',
      );
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(saveEventWithSeason).not.toHaveBeenCalled();
    });

    it("links nothing from another site's address, and says so", async () => {
      await open({}, 'https://forms.evil.example/11111111-1111-4111-8111-111111111111');
      expect(
        await screen.findByText('Bağlantıdaki adres bir Skyforms formu değil; form bağlanmadı.'),
      ).toBeInTheDocument();
      expect(window.location.search).toBe('');
      expect(saveEventWithSeason).not.toHaveBeenCalled();
    });
  });

  it('opens no editor for a DK member coming back from Skyforms', async () => {
    signInAs(['/UYELER/DK']);
    let answer: (value: unknown) => void = () => undefined;
    (capabilitiesApi.get as jest.Mock).mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    window.history.replaceState(
      null,
      '',
      '/events/e1?formSlot=apply&formUrl=https%3A%2F%2Fforms.yildizskylab.com%2F11111111-1111-4111-8111-111111111111',
    );

    await renderEventTab(<EventOverviewPage />);
    expect(await screen.findByRole('heading', { name: 'GeceKodu' })).toBeInTheDocument();
    // The save waits for core's answer, which says DK writes nothing
    answer({
      can: {},
      teams: [],
      otherTeams: { can: { 'event.update': false } },
      noOwnerTeam: { can: { 'event.update': false } },
    });
    await waitFor(() => expect(within(menu()).queryByRole('link', { name: 'Ayarlar' })).toBeNull());
    expect(workspaceRouter.replace).not.toHaveBeenCalledWith(expect.stringContaining('/settings'));
    expect(saveEventWithSeason).not.toHaveBeenCalled();
  });

  it('lists the event’s own settings last in the menu as one item, with no Düzenle command', async () => {
    signInAs(['/UYELER/YK']);
    await renderEventTab(<EventOverviewPage />);
    const commands = await screen.findByRole('group', { name: 'Etkinlik komutları' });
    await waitFor(() => expect(tabNames().at(-1)).toBe('Ayarlar'));
    // The settings' pages are tabs on the page, not menu items; no group headings
    for (const name of ['Zaman ve yer', 'Görünüm', 'Yayın', 'Etkinlik ayarları', 'Katılım']) {
      expect(within(menu()).queryByText(name)).not.toBeInTheDocument();
    }
    expect(within(commands).queryByRole('link', { name: 'Düzenle' })).not.toBeInTheDocument();
    expect(item('Kapı')).toHaveAttribute('href', '/events/e1/checkin');
    expect(item('Postalar')).toHaveAttribute('href', '/events/e1/emails');
  });

  it('opens a setting with the event menu beside it, Ayarlar current and the setting’s tab open', async () => {
    signInAs(['/UYELER/YK']);
    await renderEventTab(
      <EventSettingsLayout>
        <EventScheduleSettingsPage />
      </EventSettingsLayout>,
      '/events/e1/settings/schedule',
    );
    expect(await screen.findByRole('combobox', { name: 'Konum' })).toBeInTheDocument();
    expect(item('Ayarlar')).toHaveAttribute('aria-current', 'page');
    expect(tab('Program')).toHaveAttribute('href', '/events/e1/program');
    expect(screen.getByRole('heading', { name: 'Zaman ve yer' })).toBeInTheDocument();
    // One tab per page, each its own address
    const tabs = within(settingsTabs()).getAllByRole('link');
    expect(tabs.map((link) => link.textContent)).toEqual(SETTINGS);
    expect(within(settingsTabs()).getByRole('link', { name: 'Zaman ve yer' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(settingsTabs()).getByRole('link', { name: 'Yayın' })).toHaveAttribute(
      'href',
      '/events/e1/settings/visibility',
    );
    // The open page's name after the event's is the item's
    expect(screen.getByText('| Ayarlar')).toBeInTheDocument();
  });

  it('gives the setting tabs only to who edits the event', async () => {
    signInAs(['/UYELER/DK']);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: {},
      teams: [],
      otherTeams: { can: { 'event.update': false } },
      noOwnerTeam: { can: { 'event.update': false } },
    });
    await renderEventTab(
      <EventSettingsLayout>
        <EventScheduleSettingsPage />
      </EventSettingsLayout>,
      '/events/e1/settings/schedule',
    );
    expect(await screen.findByText('Bu etkinliği düzenleme yetkin yok')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Ayarlar' })).not.toBeInTheDocument();
  });

  it('lists Dosyalar once the event has files', async () => {
    signInAs(['/UYELER/YK']);
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, fileCount: 2 });
    await renderEventTab(<EventOverviewPage />);
    await waitFor(() => expect(tab('Dosyalar')).toHaveAttribute('href', '/events/e1/content'));
    expect(tab('Dosyalar')).toHaveTextContent('2');
  });

  it('keeps an unused Dosyalar out of the menu until it is opened from Özellikler', async () => {
    signInAs(['/UYELER/YK']);
    const workspace = await renderEventTab(<EventOverviewPage />);
    await waitFor(() => expect(tabNames().at(-1)).toBe('Ayarlar'));
    expect(within(menu()).queryByRole('link', { name: /^Dosyalar/ })).toBeNull();
    await workspace.openTab(<EventContentPage />, '/events/e1/content');
    expect(tab('Dosyalar')).toHaveAttribute('aria-current', 'page');
  });

  it('lists Çekiliş with its count once the event has a raffle', async () => {
    signInAs(['/UYELER/YK']);
    (rafflesApi.list as jest.Mock).mockResolvedValue([{ id: 'r1' }, { id: 'r2' }]);
    await renderEventTab(<EventOverviewPage />);
    await waitFor(() => expect(tab('Çekiliş')).toHaveAttribute('href', '/events/e1/raffles'));
    expect(tab('Çekiliş')).toHaveTextContent('2');
    expect(rafflesApi.list).toHaveBeenCalledWith('e1');
  });

  it('draws an icon beside every page, which adds nothing to its name', async () => {
    signInAs(['/UYELER/YK']);
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, fileCount: 2 });
    (rafflesApi.list as jest.Mock).mockResolvedValue([{ id: 'r1' }]);
    await renderEventTab(<EventOverviewPage />);
    await waitFor(() => expect(tabNames()).toHaveLength(10));
    expect(itemsWithoutIcon(menu())).toEqual([]);
    expect(item('Ayarlar')).toBeInTheDocument();
  });

  it('does not read the raffles for who may not draw them', async () => {
    signInAs(['/UYELER/ARGE/WEBLAB']);
    (ticketsApi.listDoorEvents as jest.Mock).mockResolvedValue([
      { id: 'e1', name: 'GeceKodu', ownerTeam: 'GECEKODU' },
    ]);
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'GeceKodu' });
    await waitFor(() => expect(tabNames()).toEqual(['Genel bakış', 'Program', 'Kapı']));
    expect(rafflesApi.list).not.toHaveBeenCalled();
  });

  it('opens the unused parts from Ayarlar › Özellikler', async () => {
    signInAs(['/UYELER/YK']);
    (rafflesApi.list as jest.Mock).mockResolvedValue([{ id: 'r1' }]);
    await renderEventTab(
      <EventSettingsLayout>
        <EventFeaturesSettingsPage />
      </EventSettingsLayout>,
      '/events/e1/settings/features',
    );
    expect(await screen.findByRole('heading', { name: 'Özellikler' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dosyalar' })).toHaveAttribute(
      'href',
      '/events/e1/content',
    );
    expect(screen.getByText('Kullanılmıyor')).toBeInTheDocument();
    expect(await screen.findByText('1 çekiliş')).toBeInTheDocument();
    expect(within(settingsTabs()).getByRole('link', { name: 'Özellikler' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('draws the cover small on a phone past the overview', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    const workspace = await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'GeceKodu' });
    const cover = () => document.querySelector('[data-slot="object-cover-placeholder"]');
    expect(cover()).toHaveClass('w-full');
    await workspace.openTab(<EventProgramPage />, '/events/e1/program');
    expect(cover()).toHaveClass('w-20');
    expect(cover()).not.toHaveClass('w-full');
  });

  it('marks Katılımcılar current on its Kayıt ayarları, beside the list as a tab', async () => {
    signInAs(['/UYELER/YK']);
    await renderEventTab(
      <EventParticipantsLayout>
        <EventRegistrationSettingsPage />
      </EventParticipantsLayout>,
      '/events/e1/participants/settings',
    );
    expect(await screen.findByRole('heading', { name: 'Kayıt formu' })).toBeInTheDocument();
    expect(tab('Katılımcılar')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: 'Kontenjan' })).toBeInTheDocument();
    const parts = screen.getByRole('navigation', { name: 'Katılımcılar' });
    expect(within(parts).getByRole('link', { name: 'Liste' })).toHaveAttribute(
      'href',
      '/events/e1/participants',
    );
    expect(within(parts).getByRole('link', { name: 'Kayıt ayarları' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // Katılımcılar' parts share the one-line band (the tab row stays put); only the list fits
    expect(document.querySelector('[data-slot="object-page-header"]')).toHaveAttribute('data-line');
    expect(document.querySelector('[data-slot="app-shell-fill"]')).toBeNull();
  });

  it('shows the list and its charts, without Kayıt ayarları, to who does not edit the event', async () => {
    signInAs(['/UYELER/DK']);
    // core: DK reads every event and writes none
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: {},
      teams: [],
      otherTeams: { can: { 'event.update': false, 'ticket.read': true } },
      noOwnerTeam: { can: { 'event.update': false } },
    });
    await renderEventTab(
      <EventParticipantsLayout>
        <EventParticipantsPage />
      </EventParticipantsLayout>,
      '/events/e1/participants',
    );
    await screen.findByRole('heading', { name: 'GeceKodu' });
    const parts = await screen.findByRole('navigation', { name: 'Katılımcılar' });
    expect(within(parts).getByRole('link', { name: 'Grafikler' })).toHaveAttribute(
      'href',
      '/events/e1/participants/charts',
    );
    expect(within(parts).queryByRole('link', { name: 'Kayıt ayarları' })).not.toBeInTheDocument();
  });

  it.each([
    ['', '/events/e1/settings/general'],
    ['#temel', '/events/e1/settings/general'],
    ['#duzenleyenler', '/events/e1/settings/team'],
    ['#zaman', '/events/e1/settings/schedule'],
    ['#basvuru', '/events/e1/participants/settings#kayit-formu'],
    ['#bilet', '/events/e1/participants/settings#kontenjan'],
    ['#kapi-gorevlileri', '/events/e1/checkin#kapi-gorevlileri'],
    ['#gorunum', '/events/e1/settings/appearance'],
    ['#sertifika', '/events/e1/certificates'],
    ['#yayin', '/events/e1/settings/visibility'],
  ])('sends an old Düzenle link /edit%s where its section went', async (hash, target) => {
    signInAs(['/UYELER/YK']);
    window.history.replaceState(null, '', `/events/e1/edit${hash}`);
    await renderEventTab(<EventEditRedirect />, '/events/e1/edit');
    await waitFor(() => expect(workspaceRouter.replace).toHaveBeenCalledWith(target));
  });

  it('holds Yayınla while a card holds a change', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/YK']);
    allowStatusActions();
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, status: 'draft' });
    await renderEventTab(<EventGeneralSettingsPage />, '/events/e1/settings/general');
    const publish = await screen.findByRole('button', { name: 'Yayınla' });
    expect(publish).toBeEnabled();
    await user.type(await screen.findByDisplayValue('GeceKodu'), '!');
    expect(screen.getByRole('button', { name: 'Yayınla' })).toBeDisabled();
  });

  it('says a card holds a change, and its Vazgeç puts the saved value back on the page', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/YK']);
    await renderEventTab(<EventGeneralSettingsPage />, '/events/e1/settings/general');
    const name = await screen.findByDisplayValue('GeceKodu');
    expect(screen.queryByText('Kaydedilmemiş değişiklik var')).not.toBeInTheDocument();
    await user.type(name, ' 2026');
    const card = screen.getByRole('region', { name: 'Temel bilgiler' });
    expect(within(card).getByText('Kaydedilmemiş değişiklik var')).toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: 'Vazgeç' }));
    expect(screen.getByDisplayValue('GeceKodu')).toBeInTheDocument();
    expect(screen.queryByText('Kaydedilmemiş değişiklik var')).not.toBeInTheDocument();
    expect(workspaceRouter.push).not.toHaveBeenCalled();
  });

  it('keeps what was typed when the event changed meanwhile, and saves it on the next try', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/YK']);
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, status: 'draft' });
    (saveEventWithSeason as jest.Mock)
      .mockRejectedValueOnce(new ProblemError(409, 'Conflict', { code: 'event_changed' }))
      .mockResolvedValueOnce('e1');
    await renderEventTab(<EventGeneralSettingsPage />, '/events/e1/settings/general');
    await user.type(await screen.findByDisplayValue('GeceKodu'), ' 2026');
    const card = within(screen.getByRole('region', { name: 'Temel bilgiler' }));

    await user.click(card.getByRole('button', { name: 'Kaydet' }));
    expect(
      await card.findByText('Etkinlik bu sırada değişti. Yeniden kaydet.'),
    ).toBeInTheDocument();
    expect(card.getByDisplayValue('GeceKodu 2026')).toBeInTheDocument();

    await user.click(card.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(saveEventWithSeason).toHaveBeenCalledTimes(2));
    const sent = (saveEventWithSeason as jest.Mock).mock.calls.map((call) => JSON.stringify(call));
    expect(sent[0]).toContain('GeceKodu 2026');
    expect(sent[1]).toContain('GeceKodu 2026');
  });

  it('asks before a link to another page leaves a card’s change, and warns on closing the tab', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/YK']);
    await renderEventTab(<EventGeneralSettingsPage />, '/events/e1/settings/general');
    await user.type(await screen.findByDisplayValue('GeceKodu'), '!');

    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    const away = document.createElement('a');
    away.href = '/events';
    away.textContent = 'Etkinlikler';
    document.body.appendChild(away);
    await user.click(away);
    expect(
      await screen.findByRole('alertdialog', { name: 'Kaydedilmemiş değişiklikler silinsin mi?' }),
    ).toBeInTheDocument();
    away.remove();
  });

  /** core's answer for a GECEKODU member: competition writes as the Team's Leader chose. */
  const memberCompetitors = (manage: boolean) =>
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      teams: [
        {
          team: 'GECEKODU',
          levels: ['MEMBER'],
          can: {
            'competitor.read': true,
            'competitor.create': manage,
            'competitor.update': manage,
            'competition.manage': manage,
          },
        },
      ],
    });

  it('lets a member manage competitions when core does (the Team setting on)', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU']);
    memberCompetitors(true);
    await renderEventTab(<EventCompetitionPage />, '/events/e1/competition');
    await screen.findByRole('heading', { name: 'GeceKodu' });
    // No competitor yet: the tab is there because core lets the member manage them
    await waitFor(() => expect(tabNames()).toContain('Yarışma'));
    expect((await screen.findAllByRole('button', { name: 'Yarışma ekle' })).length).toBeGreaterThan(
      0,
    );
  });

  it('shows a member no competitor tools once the Leader turned the setting off', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU']);
    memberCompetitors(false);
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'GeceKodu' });
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    await act(async () => undefined);
    expect(tabNames()).not.toContain('Yarışma');
  });

  it('keeps the event’s own team among the owner choices of a Leader of the Team above', async () => {
    signInAs(['/UYELER/ARGE/WEBLAB/LIDERLER']);
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, ownerTeam: 'MOBIL' });
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      teams: [
        { team: 'MOBIL', levels: ['LEADER'], can: { 'event.update': true } },
        { team: 'WEBLAB', levels: ['LEADER', 'MEMBER'], can: { 'event.update': true } },
      ],
    });
    await renderEventTab(<EventGeneralSettingsPage />, '/events/e1/settings/general');
    await screen.findByRole('heading', { name: 'GeceKodu' });
    const owner = (await screen.findByRole('combobox', {
      name: 'Sahip ekip',
    })) as HTMLSelectElement;
    expect(owner.value).toBe('MOBIL');
    expect([...owner.options].map((option) => option.value)).toEqual(
      expect.arrayContaining(['MOBIL', 'WEBLAB']),
    );
  });

  it('offers YK every Team core lists by its Turkish name, the event’s own team kept', async () => {
    signInAs(['/UYELER/YK']);
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, ownerTeam: 'BASKAN' });
    (teamsApi.ownerTeams as jest.Mock).mockResolvedValue([
      { team: 'BIZBIZE', path: '/UYELER/ORGANIZASYON/BIZBIZE', displayName: { tr: 'Bizbize' } },
      { team: 'GECEKODU', path: '/UYELER/ORGANIZASYON/GECEKODU', displayName: { tr: 'Gece Kodu' } },
    ]);
    await renderEventTab(<EventGeneralSettingsPage />, '/events/e1/settings/general');
    await screen.findByRole('heading', { name: 'GeceKodu' });
    const owner = (await screen.findByRole('combobox', {
      name: 'Sahip ekip',
    })) as HTMLSelectElement;
    await waitFor(() =>
      expect([...owner.options].map((option) => option.textContent)).toEqual(
        expect.arrayContaining(['BIZBIZE · Bizbize', 'GECEKODU · Gece Kodu']),
      ),
    );
    // An event made before the rule keeps its owner shown as it is
    expect(owner.value).toBe('BASKAN');
  });

  it('saves Düzenleyenler on Ekip by their own Kaydet, and asks before leaving them unsaved', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/YK']);
    (eventOrganizersApi.get as jest.Mock).mockResolvedValueOnce({
      ownerTeam: 'GECEKODU',
      ownerRule: 'members',
      teams: [
        { code: 'WEBLAB', name: 'WEBLAB', management: 'members', visibility: 'co_organizer' },
      ],
      people: [],
      canManage: true,
    });
    await renderEventTab(<EventTeamSettingsPage />, '/events/e1/settings/team');
    const card = await screen.findByRole('region', { name: 'Düzenleyenler' });
    await user.selectOptions(
      await within(card).findByRole('combobox', { name: 'Görünüm' }),
      'helper',
    );
    expect(within(card).getByText('Kaydedilmemiş değişiklik var')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Kaydet' })).toBeInTheDocument();
    // The event's own fields are not saved with them
    expect(saveEventWithSeason).not.toHaveBeenCalled();

    const away = document.createElement('a');
    away.href = '/events/e1/program';
    away.textContent = 'Program';
    document.body.appendChild(away);
    await user.click(away);
    expect(
      await screen.findAllByRole('alertdialog', {
        name: 'Kaydedilmemiş değişiklikler silinsin mi?',
      }),
    ).toHaveLength(1);
    away.remove();
  });

  it('saves a card and stays on its page, sending only that card’s change', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/YK']);
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, status: 'draft' });
    (saveEventWithSeason as jest.Mock).mockResolvedValueOnce('e1');
    await renderEventTab(<EventRegistrationSettingsPage />, '/events/e1/participants/settings');
    const capacity = await screen.findByRole('region', { name: 'Kontenjan' });
    const field = within(capacity).getByRole('spinbutton', { name: /^Kontenjan/ });
    await user.clear(field);
    await user.type(field, '25');
    await user.click(within(capacity).getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Etkinlik kaydedildi')).toBeInTheDocument();
    expect(workspaceRouter.push).not.toHaveBeenCalled();
    // The saved event goes along as the base, so only the changed field is written
    expect(saveEventWithSeason).toHaveBeenCalledWith(
      expect.objectContaining({ capacity: 25, name: 'GeceKodu' }),
      'e1',
      expect.objectContaining({ capacity: 10, name: 'GeceKodu', location: 'YTÜ' }),
      // Nothing asked: the answer still goes, so core tells nobody
      { notifyTicketHolders: false },
    );
  });

  describe('a new time or place of a published event (core event.updated)', () => {
    // jsdom has no PointerEvent; base-ui's Checkbox sends one to its hidden input on a click
    beforeAll(() => {
      if (!('PointerEvent' in window)) {
        Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
      }
    });

    async function moveTheEvent(user: ReturnType<typeof userEvent.setup>) {
      await renderEventTab(<EventScheduleSettingsPage />, '/events/e1/settings/schedule');
      await screen.findByRole('heading', { name: 'GeceKodu' });
      const place = await screen.findByRole('combobox', { name: 'Konum' });
      await user.clear(place);
      await user.type(place, 'Oditoryum');
      await user.click(screen.getByRole('button', { name: 'Kaydet' }));
      return screen.findByRole('alertdialog', { name: 'Etkinliğin yeri değişti' });
    }

    beforeEach(() => {
      signInAs(['/UYELER/YK']);
      (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, ticketCount: 3 });
      (saveEventWithSeason as jest.Mock).mockResolvedValue('e1');
    });

    it('asks whether the ticket holders are told, ticked, and saves with the answer', async () => {
      const user = userEvent.setup();
      const question = await moveTheEvent(user);
      const box = within(question).getByRole('checkbox', {
        name: 'Bilet sahiplerine bildir (3 kişi)',
      });
      expect(box).toBeChecked();
      expect(saveEventWithSeason).not.toHaveBeenCalled();

      await user.click(within(question).getByRole('button', { name: 'Kaydet' }));

      await waitFor(() =>
        expect(saveEventWithSeason).toHaveBeenCalledWith(
          expect.objectContaining({ location: 'Oditoryum' }),
          'e1',
          expect.objectContaining({ location: 'YTÜ' }),
          { notifyTicketHolders: true },
        ),
      );
      // The save stays on the page
      expect(workspaceRouter.push).not.toHaveBeenCalled();
    });

    it('saves without telling when the box is cleared', async () => {
      const user = userEvent.setup();
      const question = await moveTheEvent(user);
      await user.click(within(question).getByRole('checkbox'));
      await user.click(within(question).getByRole('button', { name: 'Kaydet' }));

      await waitFor(() =>
        expect(saveEventWithSeason).toHaveBeenCalledWith(
          expect.anything(),
          'e1',
          expect.anything(),
          { notifyTicketHolders: false },
        ),
      );
    });

    it('saves nothing when the question is left', async () => {
      const user = userEvent.setup();
      const question = await moveTheEvent(user);
      await user.click(within(question).getByRole('button', { name: 'Vazgeç' }));

      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(saveEventWithSeason).not.toHaveBeenCalled();
      expect(workspaceRouter.push).not.toHaveBeenCalledWith('/events/e1');
    });

    it('asks for a new name too, unticked, listing what changed (core event.changed)', async () => {
      const user = userEvent.setup();
      await renderEventTab(<EventGeneralSettingsPage />, '/events/e1/settings/general');
      await screen.findByRole('heading', { name: 'GeceKodu' });
      const name = await screen.findByPlaceholderText('Etkinlik adı');
      await user.clear(name);
      await user.type(name, 'Gece Kodu 2026');
      await user.click(screen.getByRole('button', { name: 'Kaydet' }));
      const question = await screen.findByRole('alertdialog', { name: 'Ad değişti' });
      const box = within(question).getByRole('checkbox', {
        name: 'Bilet sahiplerine bildir (3 kişi)',
      });
      // Other details alone: unticked (core docs/event-updated-notification.md#other-details)
      expect(box).not.toBeChecked();
      await user.click(box);

      await user.click(within(question).getByRole('button', { name: 'Kaydet' }));

      await waitFor(() =>
        expect(saveEventWithSeason).toHaveBeenCalledWith(
          expect.objectContaining({ name: 'Gece Kodu 2026' }),
          'e1',
          expect.objectContaining({ name: 'GeceKodu' }),
          { notifyTicketHolders: true },
        ),
      );
    });

    it('saves a new name without telling when the unticked box is left', async () => {
      const user = userEvent.setup();
      await renderEventTab(<EventGeneralSettingsPage />, '/events/e1/settings/general');
      await screen.findByRole('heading', { name: 'GeceKodu' });
      const name = await screen.findByPlaceholderText('Etkinlik adı');
      await user.clear(name);
      await user.type(name, 'Gece Kodu 2026');
      await user.click(screen.getByRole('button', { name: 'Kaydet' }));
      const question = await screen.findByRole('alertdialog', { name: 'Ad değişti' });
      await user.click(within(question).getByRole('button', { name: 'Kaydet' }));

      await waitFor(() =>
        expect(saveEventWithSeason).toHaveBeenCalledWith(
          expect.objectContaining({ name: 'Gece Kodu 2026' }),
          'e1',
          expect.anything(),
          { notifyTicketHolders: false },
        ),
      );
    });

    it('does not ask for a draft', async () => {
      const user = userEvent.setup();
      (eventsApi.get as jest.Mock).mockResolvedValue({
        ...workspaceEvent,
        status: 'draft',
        ticketCount: 3,
      });
      await renderEventTab(<EventScheduleSettingsPage />, '/events/e1/settings/schedule');
      await screen.findByRole('heading', { name: 'GeceKodu' });
      const place = await screen.findByRole('combobox', { name: 'Konum' });
      await user.clear(place);
      await user.type(place, 'Oditoryum');
      await user.click(screen.getByRole('button', { name: 'Kaydet' }));

      await waitFor(() =>
        expect(saveEventWithSeason).toHaveBeenCalledWith(
          expect.objectContaining({ location: 'Oditoryum' }),
          'e1',
          expect.anything(),
          { notifyTicketHolders: false },
        ),
      );
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
  });

  it('asks before deleting a draft, then offers Geri al that reopens it', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/YK']);
    allowStatusActions();
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, status: 'draft' });
    (eventsApi.delete as jest.Mock).mockResolvedValueOnce(undefined);
    (eventsApi.restore as jest.Mock).mockResolvedValueOnce({ id: 'e1' });
    await renderEventTab(<EventProgramPage />, '/events/e1/program');
    await screen.findByRole('heading', { name: 'GeceKodu' });
    await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Sil…' }));
    const confirm = await screen.findByRole('alertdialog', { name: '"GeceKodu" silinsin mi?' });
    expect(eventsApi.delete).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Etkinliği sil' }));
    await waitFor(() => expect(workspaceRouter.push).toHaveBeenCalledWith('/events'));
    expect(await screen.findByText('Etkinlik silindi')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(eventsApi.restore).toHaveBeenCalledWith('e1'));
    expect(await screen.findByText('Etkinlik geri alındı')).toBeInTheDocument();
    expect(workspaceRouter.push).toHaveBeenLastCalledWith('/events/e1');
  });

  it('archives a published event for event:manage after its own question, with Geri al', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/YK']);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      permissions: ['event:manage'],
      teams: [
        {
          team: 'GECEKODU',
          can: { 'event.update': true, 'event.delete': true, 'ticket.read': true },
        },
      ],
    });
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, status: 'published' });
    (ticketsApi.listByEvent as jest.Mock).mockResolvedValue([
      guestTicket,
      { ...guestTicket, id: 't2' },
    ]);
    (eventsApi.delete as jest.Mock).mockResolvedValueOnce(undefined);
    (eventsApi.restore as jest.Mock).mockResolvedValueOnce({ id: 'e1' });
    await renderEventTab(<EventOverviewPage />);
    await screen.findByText('2 kayıt');
    await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
    expect(screen.queryByRole('menuitem', { name: 'Sil…' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('menuitem', { name: 'Arşivle…' }));
    const confirm = await screen.findByRole('alertdialog', {
      name: '"GeceKodu" arşivlensin mi?',
    });
    expect(confirm).toHaveTextContent(
      'Etkinlik listelerden kalkar. Biletli 2 kişi etkinliği artık göremez.',
    );
    expect(eventsApi.delete).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Arşivle' }));
    await waitFor(() => expect(workspaceRouter.push).toHaveBeenCalledWith('/events'));
    expect(eventsApi.delete).toHaveBeenCalledWith('e1');
    expect(await screen.findByText('Etkinlik arşivlendi')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(eventsApi.restore).toHaveBeenCalledWith('e1'));
    expect(await screen.findByText('Etkinlik geri alındı')).toBeInTheDocument();
    expect(workspaceRouter.push).toHaveBeenLastCalledWith('/events/e1');
  });

  it('offers no Arşivle to the Owner team Leader', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    allowStatusActions();
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, status: 'cancelled' });
    await renderEventTab(<EventOverviewPage />);
    await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'İptali geri al…' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Arşivle…' })).not.toBeInTheDocument();
  });

  it('keeps Sil… on a draft for event:manage, never Arşivle…', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/YK']);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      permissions: ['event:manage'],
      teams: [{ team: 'GECEKODU', can: { 'event.update': true, 'event.delete': true } }],
    });
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, status: 'draft' });
    await renderEventTab(<EventOverviewPage />);
    await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Sil…' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Arşivle…' })).not.toBeInTheDocument();
  });

  it('shows a refused save in the card’s bar', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/YK']);
    (saveEventWithSeason as jest.Mock).mockRejectedValueOnce(
      new ProblemError(422, 'Unprocessable Content', {
        code: 'media_purpose_mismatch',
        fields: { mediaId: 'g1', role: 'event_cover', purpose: 'event_gallery' },
      }),
    );
    // A draft: no question about telling ticket holders before the save
    (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, status: 'draft' });
    await renderEventTab(<EventGeneralSettingsPage />, '/events/e1/settings/general');
    await user.type(await screen.findByDisplayValue('GeceKodu'), '!');
    const save = await screen.findByRole('button', { name: 'Kaydet' });
    const dialog = save.closest('form') as HTMLElement;

    await user.click(save);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Bu dosya Etkinlik galerisi için yüklenmiş; etkinlik kapağı olarak kullanılamaz. Dosyayı bu alan için yeniden yükle.',
    );
  });

  it('names the event a refused form is on, in the card’s bar and at the form', async () => {
    const user = userEvent.setup();
    signInAs(['/UYELER/YK']);
    const formId = '0b6f1c1e-6a39-4d0f-9d0c-3a8c5d1e2f00';
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      status: 'draft',
      formUrl: `https://forms.yildizskylab.com/${formId}`,
    });
    (saveEventWithSeason as jest.Mock).mockRejectedValueOnce(
      new ProblemError(409, 'Conflict', {
        code: 'form_in_use',
        fields: { formId, event: { id: 'e9', name: 'Gecekodu 2025', status: 'published' } },
      }),
    );
    await renderEventTab(<EventRegistrationSettingsPage />, '/events/e1/participants/settings');
    const card = await screen.findByRole('region', { name: 'Kayıt formu' });
    await user.type(
      within(card).getByRole('textbox', { name: 'Dış kayıt bağlantısı' }),
      'https://forms.office.com/r/abc',
    );
    const save = within(card).getByRole('button', { name: 'Kaydet' });
    const dialog = save.closest('form') as HTMLElement;

    await user.click(save);

    expect((await within(dialog).findAllByRole('alert'))[0]).toHaveTextContent(
      'Bu form şu etkinlikte kullanılıyor: Gecekodu 2025.',
    );
    expect(
      within(dialog).getByRole('link', { name: 'Gecekodu 2025 (yeni sekmede açılır)' }),
    ).toHaveAttribute('href', '/events/e9');
    expect(within(dialog).getByRole('link', { name: 'Bu formdan yeni form aç' })).toHaveAttribute(
      'href',
      expect.stringContaining(`fromForm=${formId}`),
    );
  });

  it('shows who edits the event Sertifikalar, without a certificate role', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU']);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      teams: [{ team: 'GECEKODU', can: { 'event.update': true } }],
    });
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'GeceKodu' });
    await waitFor(() => expect(tabNames()).toContain('Sertifikalar'));
  });

  it('keeps Sertifikalar from a member who neither edits the event nor holds a certificate role', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU']);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      teams: [{ team: 'GECEKODU', can: { 'event.update': false } }],
    });
    await renderEventTab(<EventOverviewPage />);
    await screen.findByRole('heading', { name: 'GeceKodu' });
    await waitFor(() => expect(tabNames()).not.toContain('Sertifikalar'));
  });

  it('shows why the event did not load instead of its tabs', async () => {
    signInAs(['/UYELER/YK']);
    (eventsApi.get as jest.Mock).mockRejectedValue(
      new ProblemError(404, 'Not Found', { detail: 'event not found' }),
    );
    await renderEventTab(<EventProgramPage />, '/events/e1/program');
    expect(await screen.findByText('Etkinlik bulunamadı; silinmiş olabilir.')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });
});
