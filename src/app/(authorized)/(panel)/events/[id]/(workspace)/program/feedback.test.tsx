import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import EventOverviewPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/page';
import EventEmailsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/emails/page';
import EventProgramPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/program/page';
import { startFormTrip } from '@/components/scheduling/use-form-return';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { eventDaysApi } from '@/lib/api/eventDays';
import { eventsApi } from '@/lib/api/events';
import { sessionsApi } from '@/lib/api/sessions';
import { urlsApi } from '@/lib/api/urls';
import {
  primeEventWorkspace,
  renderEventTab,
  signInAs,
  workspaceEvent,
  workspaceRouter,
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
jest.mock('@/lib/api/urls', () => jest.requireActual('@/test/event-workspace').urlsModule());
jest.mock('@/lib/api/skyforms', () => ({
  readFormGate: jest.fn().mockResolvedValue('open'),
  setFormGate: jest.fn(),
  readFormTitle: jest.fn().mockResolvedValue('Açılış geri bildirim'),
}));
jest.mock('@/lib/scheduling/save-event', () =>
  jest.requireActual('@/test/event-workspace').saveEventModule(),
);
// Unreadable by default (the group rule stands); a test sets core's answer
jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn(() => Promise.reject(new TypeError('Failed to fetch'))) },
}));
afterEach(() => {
  (capabilitiesApi.get as jest.Mock).mockImplementation(() =>
    Promise.reject(new TypeError('Failed to fetch')),
  );
});

// jsdom has no PointerEvent; base-ui's Switch sends one on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

const FORM = 'https://forms.yildizskylab.com/55555555-5555-4555-8555-555555555555';
const LEADER = ['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER'];
const renderProgram = () => renderEventTab(<EventProgramPage />, '/events/e1/program');

/** Opens the session's "⋯" menu and presses one of its items. */
async function sessionAction(user: ReturnType<typeof userEvent.setup>, name: string) {
  const menus = await screen.findAllByRole('button', { name: /: eylemler$/ });
  await user.click(menus[menus.length - 1]);
  await user.click(await screen.findByRole('menuitem', { name }));
}

function inMode(feedbackMode: string, session: Record<string, unknown> = {}) {
  (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, feedbackMode });
  (eventDaysApi.listSessions as jest.Mock).mockResolvedValue([{ ...workspaceSession, ...session }]);
}

async function openSessionEditor(user: ReturnType<typeof userEvent.setup>) {
  await sessionAction(user, 'Oturumu düzenle');
  return screen.findByRole('dialog', { name: 'Oturumu düzenle' });
}

describe('Program: a Session feedback form (per_session)', () => {
  beforeEach(() => {
    primeEventWorkspace();
    window.history.replaceState(null, '', '/events/e1/program');
    (eventsApi.feedbackCounts as jest.Mock).mockResolvedValue({
      event: { sent: 0, answered: 0 },
      sessions: [{ sessionId: 's1', sent: 4, answered: 1 }],
    });
    (sessionsApi.update as jest.Mock).mockResolvedValue({});
    (urlsApi.create as jest.Mock).mockResolvedValue({
      id: 'u1',
      alias: 'gecekodu-gecekoduacilis2026',
    });
  });

  it('shows no feedback form in the Session drawer out of the per-Session mode, and sends none', async () => {
    const user = userEvent.setup();
    signInAs(LEADER);
    inMode('event', { feedbackFormUrl: FORM });
    await renderProgram();

    const dialog = await openSessionEditor(user);
    expect(within(dialog).queryByText('Oturum bitince gönder')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Geri bildirim' })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }));

    await waitFor(() => expect(sessionsApi.update).toHaveBeenCalled());
    const body = (sessionsApi.update as jest.Mock).mock.calls[0][1];
    // core keeps the Session's form when the body leaves it out
    expect(body).not.toHaveProperty('feedbackFormUrl');
    expect(body).not.toHaveProperty('feedbackAutoSend');
  });

  it('saves the form, its short link named after the Session, and the box', async () => {
    const user = userEvent.setup();
    signInAs(LEADER);
    inMode('per_session');
    await renderProgram();

    const dialog = await openSessionEditor(user);
    await user.type(within(dialog).getByLabelText('Form adresi'), FORM);
    await user.click(within(dialog).getByRole('switch', { name: /Oturum bitince gönder/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }));

    await waitFor(() => expect(sessionsApi.update).toHaveBeenCalled());
    expect(urlsApi.create).toHaveBeenCalledWith({
      url: FORM,
      alias: 'gecekodu-gecekoduacilis2026',
    });
    expect(sessionsApi.update).toHaveBeenLastCalledWith(
      's1',
      expect.objectContaining({
        title: 'Açılış',
        feedbackFormUrl: FORM,
        feedbackFormAlias: 'gecekodu-gecekoduacilis2026',
        feedbackAutoSend: false,
      }),
    );
  });

  it('says a refused Session form is elsewhere and offers a new form from it', async () => {
    const user = userEvent.setup();
    signInAs(LEADER);
    inMode('per_session', { feedbackFormUrl: FORM, feedbackFormAlias: 'acilis' });
    (sessionsApi.update as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'Conflict', {
        code: 'form_in_use',
        fields: { formId: '55555555-5555-4555-8555-555555555555' },
      }),
    );
    await renderProgram();

    const dialog = await openSessionEditor(user);
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }));

    expect(
      await within(dialog).findByText('Bu form başka bir yerde kullanılıyor.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Bu formdan yeni form aç' })).toHaveAttribute(
      'href',
      expect.stringContaining('fromForm=55555555'),
    );
  });

  it('clears a removed form with null', async () => {
    const user = userEvent.setup();
    signInAs(LEADER);
    inMode('per_session', { feedbackFormUrl: FORM, feedbackFormAlias: 'acilis' });
    await renderProgram();

    const dialog = await openSessionEditor(user);
    await user.clear(within(dialog).getByLabelText('Form adresi'));
    await user.clear(within(dialog).getByLabelText('Kısa adres'));
    await user.click(within(dialog).getByRole('button', { name: 'Kaydet' }));

    await waitFor(() =>
      expect(sessionsApi.update).toHaveBeenCalledWith(
        's1',
        expect.objectContaining({
          feedbackFormUrl: null,
          feedbackFormAlias: null,
          feedbackAutoSend: true,
        }),
      ),
    );
  });

  it('shows the Session form link, QR and counts, and sends it now', async () => {
    const user = userEvent.setup();
    signInAs(LEADER);
    inMode('per_session', { feedbackFormUrl: FORM, feedbackFormAlias: 'acilis' });
    (sessionsApi.sendFeedback as jest.Mock).mockResolvedValue({ sent: true, recipients: 4 });
    await renderProgram();

    await sessionAction(user, 'Geri bildirim');
    const drawer = await screen.findByRole('dialog', { name: 'Açılış · Geri bildirim' });
    expect(within(drawer).getByRole('img', { name: 'QR acilis' })).toBeInTheDocument();
    expect(await within(drawer).findByText('Gönderilen 4 · Cevaplayan 1')).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: 'Şimdi gönder' }));
    const question = await screen.findByRole('alertdialog', {
      name: 'Geri bildirim formu şimdi gönderilsin mi?',
    });
    await user.click(within(question).getByRole('button', { name: 'Şimdi gönder' }));
    expect(sessionsApi.sendFeedback).toHaveBeenCalledWith('s1');
    expect(await screen.findByText('4 kişiye gönderiliyor')).toBeInTheDocument();
  });
});

describe('Back from Skyforms with a Session feedback form', () => {
  beforeEach(() => {
    primeEventWorkspace();
    (sessionsApi.update as jest.Mock).mockResolvedValue({});
    (urlsApi.create as jest.Mock).mockResolvedValue({
      id: 'u1',
      alias: 'gecekodu-gecekoduacilis2026',
    });
  });

  it('saves it on its Session, not on the Event, and opens Program', async () => {
    signInAs(['/UYELER/YK']);
    inMode('per_session');
    window.history.replaceState(
      null,
      '',
      `/events/e1?formSlot=feedback-session%3As1&formUrl=${encodeURIComponent(FORM)}`,
    );

    startFormTrip('feedback-session:s1');
    await renderEventTab(<EventOverviewPage />);

    await waitFor(() =>
      expect(sessionsApi.update).toHaveBeenCalledWith(
        's1',
        expect.objectContaining({
          title: 'Açılış',
          feedbackFormUrl: FORM,
          feedbackFormAlias: 'gecekodu-gecekoduacilis2026',
        }),
      ),
    );
    await waitFor(() => expect(workspaceRouter.replace).toHaveBeenCalledWith('/events/e1/program'));
    expect(workspaceRouter.replace).not.toHaveBeenCalledWith(
      expect.stringContaining('/participants/settings'),
    );
  });

  it('asks before it takes the place of the form the Session has', async () => {
    signInAs(['/UYELER/YK']);
    inMode('per_session', {
      feedbackFormUrl: 'https://forms.yildizskylab.com/66666666-6666-4666-8666-666666666666',
    });
    window.history.replaceState(
      null,
      '',
      `/events/e1?formSlot=feedback-session%3As1&formUrl=${encodeURIComponent(FORM)}`,
    );

    await renderEventTab(<EventOverviewPage />);

    const question = await screen.findByRole('alertdialog', {
      name: '"Açılış" oturumunun geri bildirim formu değişsin mi?',
    });
    expect(sessionsApi.update).not.toHaveBeenCalled();
    await userEvent.setup().click(within(question).getByRole('button', { name: 'Formu değiştir' }));
    await waitFor(() =>
      expect(sessionsApi.update).toHaveBeenCalledWith(
        's1',
        expect.objectContaining({ feedbackFormUrl: FORM }),
      ),
    );
  });

  it('asks before it fills an empty Session from a link no trip left for', async () => {
    signInAs(['/UYELER/YK']);
    inMode('per_session');
    window.history.replaceState(
      null,
      '',
      `/events/e1?formSlot=feedback-session%3As1&formUrl=${encodeURIComponent(FORM)}`,
    );

    await renderEventTab(<EventOverviewPage />);

    const question = await screen.findByRole('alertdialog', {
      name: '"Açılış" oturumunun geri bildirim formu bağlansın mı?',
    });
    expect(within(question).getByText('Gelen form: Açılış geri bildirim')).toBeInTheDocument();
    expect(sessionsApi.update).not.toHaveBeenCalled();
  });

  it('clears the address when the Session could not be saved', async () => {
    signInAs(['/UYELER/YK']);
    inMode('per_session');
    (sessionsApi.update as jest.Mock).mockRejectedValue(new Error('down'));
    window.history.replaceState(
      null,
      '',
      `/events/e1?formSlot=feedback-session%3As1&formUrl=${encodeURIComponent(FORM)}`,
    );
    startFormTrip('feedback-session:s1');

    await renderEventTab(<EventOverviewPage />);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('says so and clears the address when the Session is gone', async () => {
    signInAs(['/UYELER/YK']);
    inMode('per_session');
    window.history.replaceState(
      null,
      '',
      `/events/e1?formSlot=feedback-session%3As9&formUrl=${encodeURIComponent(FORM)}`,
    );

    await renderEventTab(<EventOverviewPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Oturum bulunamadı; form bağlanmadı.',
    );
    expect(window.location.pathname).toBe('/events/e1');
    expect(window.location.search).toBe('');
    expect(sessionsApi.update).not.toHaveBeenCalled();
    expect(urlsApi.create).not.toHaveBeenCalled();
  });

  it('says so and clears the address when the editor may not change the Session', async () => {
    signInAs(['/UYELER']);
    inMode('per_session');
    window.history.replaceState(
      null,
      '',
      `/events/e1?formSlot=feedback-session%3As1&formUrl=${encodeURIComponent(FORM)}`,
    );

    await renderEventTab(<EventOverviewPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Bu oturumu düzenleme yetkin yok; form bağlanmadı.',
    );
    expect(window.location.search).toBe('');
    expect(sessionsApi.update).not.toHaveBeenCalled();
  });
});

describe('Postalar: the Sessions for the Event form (event_with_sessions)', () => {
  beforeEach(() => {
    primeEventWorkspace();
    window.history.replaceState(null, '', '/events/e1/emails');
  });
  const renderEmails = () => renderEventTab(<EventEmailsPage />, '/events/e1/emails');

  it('lists the Sessions to copy, with how the form asks about them', async () => {
    const user = userEvent.setup();
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    signInAs(LEADER);
    inMode('event_with_sessions');
    await renderEmails();

    const card = await screen.findByRole('region', { name: 'Geri bildirim formu' });
    expect(within(card).getByText('Açılış (Ada)')).toBeInTheDocument();
    expect(screen.getByText(/Tek tablo/)).toBeInTheDocument();
    await user.selectOptions(
      screen.getByLabelText('Formda oturumlar'),
      'Kişi katıldığı oturumları işaretler',
    );
    expect(screen.getByText(/Hangi oturumlara katıldın/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Listeyi kopyala' }));
    expect(writeText).toHaveBeenCalledWith('Açılış (Ada)');
  });

  it('shows no list in the other modes', async () => {
    signInAs(LEADER);
    inMode('event');
    await renderEmails();
    await screen.findByRole('heading', { name: 'GeceKodu' });
    expect(screen.queryByText('Formda oturumlar')).not.toBeInTheDocument();
  });

  it('opens Postalar to DK with the feedback form read only: its counts, no Şimdi gönder', async () => {
    signInAs(['/UYELER/DK']);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      can: {},
      teams: [],
      otherTeams: { can: { 'event.update': false, 'ticket.read': true } },
      noOwnerTeam: { can: { 'event.update': false } },
    });
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      feedbackMode: 'event',
      feedbackFormUrl: FORM,
    });
    (eventsApi.feedbackCounts as jest.Mock).mockResolvedValue({
      event: { sent: 18, answered: 7 },
      sessions: [],
    });
    await renderEmails();
    const menu = screen.getByRole('navigation', { name: 'Etkinlik' });
    await waitFor(() =>
      expect(within(menu).getByRole('link', { name: 'Postalar' })).toHaveAttribute(
        'aria-current',
        'page',
      ),
    );
    const card = await screen.findByRole('region', { name: 'Geri bildirim formu' });
    expect(await within(card).findByText('Gönderilen 18 · Cevaplayan 7')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Şimdi gönder' })).not.toBeInTheDocument(),
    );
    // The mails' switches stay the editors'
    expect(screen.queryByRole('heading', { name: 'Otomatik postalar' })).not.toBeInTheDocument();
    expect(screen.queryByText('Bu etkinliği düzenleme yetkin yok')).not.toBeInTheDocument();
  });

  it('keeps Postalar shut to a member who neither edits the event nor reads every event', async () => {
    signInAs(['/UYELER/ARGE/WEBLAB']);
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      feedbackFormUrl: FORM,
    });
    await renderEmails();
    expect(await screen.findByText('Bu etkinliği düzenleme yetkin yok')).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: 'Etkinlik' })).queryByRole('link', {
        name: 'Postalar',
      }),
    ).not.toBeInTheDocument();
  });

  it('keeps the event’s feedback form, its counts and Şimdi gönder on Postalar', async () => {
    signInAs(LEADER);
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      feedbackMode: 'event',
      feedbackFormUrl: FORM,
    });
    (eventsApi.feedbackCounts as jest.Mock).mockResolvedValue({
      event: { sent: 18, answered: 7 },
      sessions: [],
    });
    await renderEmails();
    const card = await screen.findByRole('region', { name: 'Geri bildirim formu' });
    expect(await within(card).findByText('Gönderilen 18 · Cevaplayan 7')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Şimdi gönder' })).toBeInTheDocument();
    // The card names it; the form's own label is not written twice
    expect(within(card).getAllByText('Geri bildirim formu')).toHaveLength(1);
  });
});
