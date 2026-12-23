import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import EventOverviewPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/page';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { eventsApi } from '@/lib/api/events';
import { ticketsApi } from '@/lib/api/tickets';
import {
  guestTicket,
  primeEventWorkspace,
  renderEventTab,
  signInAs,
  workspaceEvent,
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
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/lib/scheduling/save-event', () =>
  jest.requireActual('@/test/event-workspace').saveEventModule(),
);

// jsdom has no PointerEvent; base-ui's Checkbox sends one to its hidden input on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

const LEADER = ['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER'];
const future = '2099-10-01T10:00:00+03:00';

/** core's capabilities for GECEKODU: the Event writes when `write`, none for a DK reader. */
function capabilities(write: boolean) {
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({
    teams: [
      {
        team: 'GECEKODU',
        can: { 'event.update': write, 'event.delete': write, 'ticket.read': true },
      },
    ],
  });
}

function opens(event: Record<string, unknown>) {
  (eventsApi.get as jest.Mock).mockResolvedValue({ ...workspaceEvent, ...event });
}

async function header() {
  await screen.findByRole('heading', { name: 'GeceKodu' });
  return screen.getByRole('banner');
}

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
  return screen.findByRole('menu');
}

describe('Etkinlik sayfası: durum ve eylemler', () => {
  beforeEach(() => {
    primeEventWorkspace();
    signInAs(LEADER);
    capabilities(true);
  });

  it('shows a draft as Taslak with Yayınla first, and publishes it without asking', async () => {
    const user = userEvent.setup();
    opens({ status: 'draft', active: false, startDate: future });
    (eventsApi.publish as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      status: 'published',
      active: true,
      startDate: future,
    });
    await renderEventTab(<EventOverviewPage />);
    const top = await header();
    expect(within(top).getByText('Taslak')).toBeInTheDocument();
    expect(within(top).queryByText('Aktif')).not.toBeInTheDocument();

    await user.click(await within(top).findByRole('button', { name: 'Yayınla' }));
    expect(eventsApi.publish).toHaveBeenCalledWith('e1');
    expect(await within(top).findByText('Yaklaşıyor')).toBeInTheDocument();
    expect(within(top).queryByRole('button', { name: 'Yayınla' })).not.toBeInTheDocument();
  });

  it('asks before publishing a draft with tickets, the "biletin hazır" box ticked', async () => {
    const user = userEvent.setup();
    opens({ status: 'draft', active: false, startDate: future });
    (ticketsApi.listByEvent as jest.Mock).mockResolvedValue([
      guestTicket,
      { ...guestTicket, id: 't2', guestFirstName: 'Grace', guestLastName: 'Hopper' },
    ]);
    (eventsApi.publish as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      status: 'published',
      active: true,
      startDate: future,
    });
    await renderEventTab(<EventOverviewPage />);
    await screen.findByText('2 kayıt');
    const top = await header();
    await user.click(within(top).getByRole('button', { name: 'Yayınla' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Etkinliği yayınla' });
    expect(
      within(dialog).getByRole('checkbox', {
        name: 'Taslakta eklenen 2 kişiye bilet e-postası gönder',
      }),
    ).toBeChecked();
    expect(within(dialog).getByText('Ada Lovelace, Grace Hopper')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Yayınla' }));
    expect(eventsApi.publish).toHaveBeenCalledWith('e1', { notifyTicketHolders: true });
    expect(await within(top).findByText('Yaklaşıyor')).toBeInTheDocument();
  });

  it('publishes an ended draft without asking: core mails no past event', async () => {
    const user = userEvent.setup();
    opens({ status: 'draft', active: false, startDate: '2020-10-01T10:00:00+03:00' });
    (ticketsApi.listByEvent as jest.Mock).mockResolvedValue([guestTicket]);
    (eventsApi.publish as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      status: 'published',
      startDate: '2020-10-01T10:00:00+03:00',
    });
    await renderEventTab(<EventOverviewPage />);
    await screen.findByText('1 kayıt');
    await user.click(within(await header()).getByRole('button', { name: 'Yayınla' }));
    expect(eventsApi.publish).toHaveBeenCalledWith('e1');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('says what a publish is missing', async () => {
    const user = userEvent.setup();
    opens({ status: 'draft', active: false });
    (eventsApi.publish as jest.Mock).mockRejectedValue(
      new ProblemError(400, 'Bad Request', {
        code: 'event_incomplete',
        fields: { missing: ['startDate'] },
      }),
    );
    await renderEventTab(<EventOverviewPage />);
    await user.click(await screen.findByRole('button', { name: 'Yayınla' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Yayınlamak için eksik: başlangıç tarihi.',
    );
  });

  it('lets a draft be deleted, never a published event', async () => {
    const user = userEvent.setup();
    opens({ status: 'draft', active: false });
    await renderEventTab(<EventOverviewPage />);
    const menu = await openMenu(user);
    expect(within(menu).getByRole('menuitem', { name: 'Sil…' })).toBeInTheDocument();
    expect(within(menu).queryByRole('menuitem', { name: 'İptal et…' })).not.toBeInTheDocument();
  });

  it('follows core’s decision on the Event (viewer.can) for a Co-organizer team’s Leader', async () => {
    const user = userEvent.setup();
    // A WEBLAB Leader: the GECEKODU team's capabilities give nothing, the Event says edit
    capabilities(false);
    signInAs(['/UYELER/ARGE/WEBLAB/LIDERLER']);
    opens({
      status: 'draft',
      active: false,
      viewer: {
        via: 'coTeam',
        can: { 'event.update': true, 'event.delete': false, 'ticket.read': true },
      },
    });
    await renderEventTab(<EventOverviewPage />);
    const top = await header();
    expect(await within(top).findByRole('button', { name: 'Yayınla' })).toBeInTheDocument();
    // The event's settings open from its menu
    expect(screen.getAllByRole('link', { name: 'Ayarlar' }).length).toBeGreaterThan(0);
    const menu = await openMenu(user);
    // Deleting stays the Owner team's
    expect(within(menu).queryByRole('menuitem', { name: 'Sil…' })).not.toBeInTheDocument();
  });

  it('keeps today’s team decision when core sends no viewer', async () => {
    capabilities(false);
    signInAs(['/UYELER/ARGE/WEBLAB/LIDERLER']);
    opens({ status: 'draft', active: false });
    await renderEventTab(<EventOverviewPage />);
    const top = await header();
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    expect(within(top).queryByRole('button', { name: 'Yayınla' })).not.toBeInTheDocument();
    expect(screen.queryAllByRole('link', { name: 'Ayarlar' })).toHaveLength(0);
  });

  it('shows a DK reader the draft with no action at all', async () => {
    capabilities(false);
    signInAs(['/UYELER/DK']);
    opens({ status: 'draft', active: false });
    await renderEventTab(<EventOverviewPage />);
    const top = await header();
    expect(within(top).getByText('Taslak')).toBeInTheDocument();
    await waitFor(() => expect(capabilitiesApi.get).toHaveBeenCalled());
    expect(within(top).queryByRole('button', { name: 'Yayınla' })).not.toBeInTheDocument();
    expect(within(top).queryByRole('button', { name: 'Diğer eylemler' })).not.toBeInTheDocument();
    expect(screen.queryAllByRole('link', { name: 'Ayarlar' })).toHaveLength(0);
  });

  it('offers unpublish only without registrations, and says how many there are', async () => {
    const user = userEvent.setup();
    opens({ status: 'published', active: true, startDate: future });
    (ticketsApi.listByEvent as jest.Mock).mockResolvedValue([
      guestTicket,
      { ...guestTicket, id: 't2' },
    ]);
    await renderEventTab(<EventOverviewPage />);
    await screen.findByText('2 kayıt');
    const menu = await openMenu(user);
    const unpublish = within(menu).getByRole('menuitem', { name: /Taslağa al/ });
    expect(unpublish).toHaveAttribute('aria-disabled', 'true');
    expect(unpublish).toHaveTextContent('2 kayıt var');
    expect(within(menu).queryByRole('menuitem', { name: 'Sil…' })).not.toBeInTheDocument();
  });

  it('cancels with the notify box ticked for the ticket holders', async () => {
    const user = userEvent.setup();
    opens({ status: 'published', active: true, startDate: future });
    (ticketsApi.listByEvent as jest.Mock).mockResolvedValue([
      guestTicket,
      { ...guestTicket, id: 't2' },
    ]);
    (eventsApi.cancel as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      status: 'cancelled',
      active: false,
      startDate: future,
      cancelledAt: '2026-10-20T09:00:00Z',
      cancelReason: 'Hava koşulları',
      cancelNotifiedAt: '2026-10-20T09:00:00Z',
    });
    await renderEventTab(<EventOverviewPage />);
    await screen.findByText('2 kayıt');
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: 'İptal et…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Etkinliği iptal et' });
    expect(within(dialog).getByText('2 kayıt var.')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('checkbox', { name: 'Bilet sahiplerine bildir (2 kişi)' }),
    ).toBeChecked();
    await user.type(within(dialog).getByRole('textbox'), 'Hava koşulları');
    await user.click(within(dialog).getByRole('button', { name: 'İptal et' }));
    expect(eventsApi.cancel).toHaveBeenCalledWith('e1', {
      reason: 'Hava koşulları',
      notifyTicketHolders: true,
    });

    // The band: when, why, and the undo
    const band = await screen.findByText('20 Ekim 2026 tarihinde iptal edildi.');
    expect(screen.getByText('Hava koşulları')).toBeInTheDocument();
    expect(band).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'İptali geri al' })).toBeInTheDocument();
  });

  it('reads the ticket count itself when the page has not read the tickets yet', async () => {
    const user = userEvent.setup();
    opens({ status: 'published', active: true, startDate: future });
    const twoTickets = [guestTicket, { ...guestTicket, id: 't2' }];
    // The page's own read is still on its way when the menu is used
    (ticketsApi.listByEvent as jest.Mock)
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValue(twoTickets);
    (eventsApi.cancel as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      status: 'cancelled',
      active: false,
      startDate: future,
      cancelledAt: '2026-10-20T09:00:00Z',
    });
    await renderEventTab(<EventOverviewPage />);
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: 'İptal et…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Etkinliği iptal et' });
    expect(await within(dialog).findByText('2 kayıt var.')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('checkbox', { name: 'Bilet sahiplerine bildir (2 kişi)' }),
    ).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'İptal et' }));
    expect(eventsApi.cancel).toHaveBeenCalledWith('e1', { notifyTicketHolders: true });
  });

  it('reads the ticket count itself when the page could not read the tickets', async () => {
    const user = userEvent.setup();
    opens({ status: 'published', active: true, startDate: future });
    (ticketsApi.listByEvent as jest.Mock)
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue([guestTicket, { ...guestTicket, id: 't2' }]);
    await renderEventTab(<EventOverviewPage />);
    await waitFor(() => expect(ticketsApi.listByEvent).toHaveBeenCalledTimes(1));
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: 'İptal et…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Etkinliği iptal et' });
    expect(
      await within(dialog).findByRole('checkbox', { name: 'Bilet sahiplerine bildir (2 kişi)' }),
    ).toBeChecked();
  });

  it('forgets the cancel reason and mail of an undone cancellation', async () => {
    const user = userEvent.setup();
    opens({
      status: 'cancelled',
      active: false,
      startDate: future,
      cancelledAt: '2026-10-20T09:00:00Z',
      cancelReason: 'Eski gerekçe',
      cancelNotifiedAt: '2026-10-20T09:00:00Z',
    });
    // core leaves the cleared fields out of its answers (omitempty)
    (eventsApi.uncancel as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      status: 'published',
      active: true,
      startDate: future,
    });
    (eventsApi.cancel as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      status: 'cancelled',
      active: false,
      startDate: future,
      cancelledAt: '2026-10-21T09:00:00Z',
    });
    await renderEventTab(<EventOverviewPage />);
    expect(await screen.findByText('Eski gerekçe')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'İptali geri al' }));
    const undo = await screen.findByRole('alertdialog', { name: 'İptali geri al' });
    await user.click(within(undo).getByRole('button', { name: 'Geri al' }));
    await waitFor(() =>
      expect(screen.queryByText(/tarihinde iptal edildi/)).not.toBeInTheDocument(),
    );

    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: 'İptal et…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Etkinliği iptal et' });
    await user.click(within(dialog).getByRole('button', { name: 'İptal et' }));
    expect(await screen.findByText('21 Ekim 2026 tarihinde iptal edildi.')).toBeInTheDocument();
    expect(screen.queryByText('Eski gerekçe')).not.toBeInTheDocument();

    // This cancellation sent no mail: undoing it offers none
    await user.click(screen.getByRole('button', { name: 'İptali geri al' }));
    const again = await screen.findByRole('alertdialog', { name: 'İptali geri al' });
    expect(within(again).queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('hides the door and adding people on a cancelled event, and links the form to close', async () => {
    opens({
      status: 'cancelled',
      active: false,
      startDate: future,
      cancelledAt: '2026-10-20T09:00:00Z',
      formUrl: 'https://forms.yildizskylab.com/11111111-1111-4111-8111-111111111111',
    });
    await renderEventTab(<EventOverviewPage />);
    await screen.findByText('20 Ekim 2026 tarihinde iptal edildi.');
    // The scanning goes; the Kapı page keeps its settings in the menu
    expect(
      within(screen.getByRole('group', { name: 'Etkinlik komutları' })).queryByRole('link', {
        name: 'Kapı',
      }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Formu kapat' })).toHaveAttribute(
      'href',
      expect.stringContaining('/forms/11111111-1111-4111-8111-111111111111/edit'),
    );
  });

  it('undoes a cancellation, asking to mail again only when the cancellation was mailed', async () => {
    const user = userEvent.setup();
    opens({ status: 'cancelled', active: false, startDate: future, cancelledAt: future });
    (eventsApi.uncancel as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      status: 'published',
      active: true,
      startDate: future,
    });
    await renderEventTab(<EventOverviewPage />);
    await user.click(await screen.findByRole('button', { name: 'İptali geri al' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'İptali geri al' });
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Geri al' }));
    expect(eventsApi.uncancel).toHaveBeenCalledWith('e1', { notifyTicketHolders: false });
    await waitFor(() =>
      expect(screen.queryByText(/tarihinde iptal edildi/)).not.toBeInTheDocument(),
    );
  });

  it('closes and opens applying, and shows a closed one', async () => {
    const user = userEvent.setup();
    opens({ status: 'published', active: true, registrationOpen: true, startDate: future });
    (eventsApi.patch as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      status: 'published',
      active: true,
      startDate: future,
      registrationClosed: true,
      registrationOpen: false,
    });
    await renderEventTab(<EventOverviewPage />);
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: 'Kayıtları kapat' }));
    expect(eventsApi.patch).toHaveBeenCalledWith('e1', { registrationClosed: true });
    expect(await within(screen.getByRole('banner')).findByText('Kayıt kapalı')).toBeInTheDocument();
    const again = await openMenu(user);
    expect(within(again).getByRole('menuitem', { name: 'Kayıtları aç' })).toBeInTheDocument();
  });
});
