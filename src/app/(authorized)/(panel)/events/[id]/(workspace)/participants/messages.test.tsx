import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import EventParticipantsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/participants/page';
import { ProblemError } from '@/lib/api/core';
import { eventMessagesApi, type EventMessage } from '@/lib/api/event-messages';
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
jest.mock('@/lib/api/form-respondents', () => {
  const { ProblemError } = jest.requireActual('@/lib/api/core');
  return {
    formRespondentsApi: {
      list: jest.fn(() => Promise.reject(new ProblemError(404, 'Not Found'))),
    },
  };
});
jest.mock('@/lib/api/identity', () => jest.requireActual('@/test/event-workspace').identityModule);
jest.mock(
  '@/lib/api/competitors',
  () => jest.requireActual('@/test/event-workspace').competitorsModule,
);
jest.mock('@/lib/api/teams', () => jest.requireActual('@/test/event-workspace').teamsModule);
jest.mock('@/lib/api/seasons', () => jest.requireActual('@/test/event-workspace').seasonsModule);
jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn(() => Promise.reject(new TypeError('Failed to fetch'))) },
}));
jest.mock('@/lib/api/event-messages', () => ({
  eventMessagesApi: { list: jest.fn(), send: jest.fn(), cancel: jest.fn() },
}));

// jsdom has no PointerEvent; base-ui's Checkbox sends one on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

const list = jest.mocked(eventMessagesApi.list);
const send = jest.mocked(eventMessagesApi.send);
const cancel = jest.mocked(eventMessagesApi.cancel);

const LEADER = ['/EKIPLER/GECEKODU/LIDER'];
const DK = ['/UYELER/DK'];

const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

const message = (extra: Partial<EventMessage> = {}): EventMessage => ({
  id: 'm1',
  title: 'Salon değişti',
  body: 'B-204 numaralı salondayız.',
  audience: ['active'],
  status: 'sent',
  createdAt: '2026-12-01T10:00:00Z',
  sendsAt: '2026-12-01T10:01:00Z',
  createdBy: { id: 'u2', name: 'Ada Kaya' },
  counts: { people: 124, guests: 12, emailOff: 5 },
  ...extra,
});

function eventAnswers(can?: Record<string, boolean>, extra: Record<string, unknown> = {}) {
  (eventsApi.get as jest.Mock).mockResolvedValue({
    ...workspaceEvent,
    status: 'published',
    ...(can ? { viewer: { can } } : {}),
    ...extra,
  });
}

/** What core decides for who edits the Event while its messages are on. */
const EDITS = { 'event.update': true, 'ticket.read': true, 'event.message': true };
const READS = { 'event.update': false, 'ticket.read': true, 'event.message': false };

async function renderList() {
  await renderEventTab(<EventParticipantsPage />, '/events/e1/participants');
  await screen.findByRole('group', { name: 'Katılımcı komutları' });
}

async function openDrawer(name = 'Mesaj gönder') {
  const user = userEvent.setup();
  await renderList();
  await user.click(await screen.findByRole('button', { name }));
  return { user, drawer: await screen.findByRole('dialog') };
}

async function write(user: ReturnType<typeof userEvent.setup>, drawer: HTMLElement) {
  await user.type(within(drawer).getByLabelText('Başlık'), 'Salon değişti');
  await user.type(within(drawer).getByLabelText('Mesaj'), 'B-204 numaralı salondayız.');
  await user.click(within(drawer).getByRole('checkbox', { name: /tanıtım içermiyor/ }));
}

const sendButton = (drawer: HTMLElement) => within(drawer).getByRole('button', { name: 'Gönder' });

beforeEach(() => {
  primeEventWorkspace();
  signInAs(LEADER);
  eventAnswers(EDITS);
  (ticketsApi.listByEvent as jest.Mock).mockImplementation((_id: string, status?: string) =>
    Promise.resolve(status ? [] : [guestTicket]),
  );
  list.mockResolvedValue([]);
});

describe('who sees Mesaj gönder', () => {
  it('shows nothing, and asks nothing, where core does not say event.message', async () => {
    eventAnswers({ 'event.update': true, 'ticket.read': true });
    await renderList();
    expect(screen.queryByRole('button', { name: /mesaj/i })).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  it('shows nothing to a DK member of a core without event messages', async () => {
    signInAs(DK);
    eventAnswers({ 'event.update': false, 'ticket.read': true });
    await renderList();
    expect(screen.queryByRole('button', { name: /mesaj/i })).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  it('shows nothing to who reads the tickets but does not edit the event', async () => {
    signInAs(['/EKIPLER/GECEKODU']);
    eventAnswers(READS);
    await renderList();
    expect(screen.queryByRole('button', { name: /mesaj/i })).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });

  it('lets a co-organizer outside the team write, as core decides', async () => {
    signInAs(['/EKIPLER/WEBLAB']);
    await renderList();
    expect(await screen.findByRole('button', { name: 'Mesaj gönder' })).toBeVisible();
  });

  it('gives DK the list without the form or a way back', async () => {
    signInAs(DK);
    eventAnswers(READS);
    list.mockResolvedValue([message(), message({ id: 'm2', status: 'failed' })]);
    const { drawer } = await openDrawer('Mesajlar');
    expect(await within(drawer).findAllByText('Salon değişti')).toHaveLength(2);
    expect(within(drawer).queryByLabelText('Başlık')).toBeNull();
    expect(within(drawer).queryByRole('button', { name: /Geri al|Yeniden yaz/ })).toBeNull();
  });

  it.each([
    ['core has its messages off', () => list.mockRejectedValue(new ProblemError(404, 'Not Found'))],
    [
      'the answer is a ticket holder\u2019s own messages',
      () => list.mockResolvedValue([{ id: 'm1', title: 'a', body: 'b' } as EventMessage]),
    ],
  ])('shows DK nothing when %s', async (_name, answer) => {
    signInAs(DK);
    eventAnswers(READS);
    answer();
    await renderList();
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /mesaj/i })).toBeNull();
  });

  it('offers no message for a draft, and only the sent ones for a cancelled event', async () => {
    eventAnswers(EDITS, { status: 'draft' });
    await renderList();
    expect(screen.queryByRole('button', { name: /mesaj/i })).toBeNull();
  });

  it('says why a cancelled event takes no message', async () => {
    eventAnswers(EDITS, { status: 'cancelled' });
    list.mockResolvedValue([message()]);
    const { drawer } = await openDrawer('Mesajlar');
    expect(within(drawer).getByText(/Etkinlik iptal edildi/)).toBeVisible();
    expect(within(drawer).queryByLabelText('Başlık')).toBeNull();
    expect(await within(drawer).findByText('Salon değişti')).toBeVisible();
  });
});

describe('writing a message', () => {
  it('sends it once every part is there, and offers its way back', async () => {
    const { user, drawer } = await openDrawer();
    expect(await within(drawer).findByText('Henüz mesaj gönderilmedi.')).toBeVisible();
    expect(sendButton(drawer)).toBeDisabled();
    // Nobody waits: the waiting list is no choice
    expect(within(drawer).getByRole('checkbox', { name: 'Kayıtlılar (1)' })).toBeChecked();
    expect(within(drawer).queryByRole('checkbox', { name: /Bekleme listesi/ })).toBeNull();

    const created = message({ status: 'queued', createdAt: inSeconds(0), sendsAt: inSeconds(60) });
    send.mockResolvedValue(created);
    list.mockResolvedValue([created]);
    await write(user, drawer);
    expect(within(drawer).getByText('13/80')).toBeVisible();
    await user.click(sendButton(drawer));

    expect(send).toHaveBeenCalledWith(
      'e1',
      {
        title: 'Salon değişti',
        body: 'B-204 numaralı salondayız.',
        audience: ['active'],
        aboutThisEvent: true,
      },
      expect.any(String),
    );
    const undo = await within(drawer).findByRole('button', { name: 'Geri al' });
    expect(undo).toHaveTextContent(/\((60|59) sn\)/);
    expect(undo).toHaveFocus();
    expect(within(drawer).getByLabelText('Başlık')).toHaveValue('');

    cancel.mockResolvedValue(undefined);
    list.mockResolvedValue([{ ...created, status: 'cancelled' }]);
    await user.click(undo);
    expect(cancel).toHaveBeenCalledWith('e1', 'm1');
    expect(await within(drawer).findByText('Geri alındı')).toBeVisible();
    expect(within(drawer).queryByRole('button', { name: 'Geri al' })).toBeNull();
  });

  it('counts the way back by core\u2019s clock', async () => {
    const { user, drawer } = await openDrawer();
    // This device runs an hour ahead of core
    const created = message({
      status: 'queued',
      createdAt: inSeconds(-3600),
      sendsAt: inSeconds(-3540),
    });
    send.mockResolvedValue(created);
    list.mockResolvedValue([created]);
    await write(user, drawer);
    await user.click(sendButton(drawer));
    expect(await within(drawer).findByRole('button', { name: 'Geri al' })).toBeVisible();
  });

  it('keeps the text when it is refused, and repeats a lost answer with the same key', async () => {
    const { user, drawer } = await openDrawer();
    send
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(
        new ProblemError(429, 'Too Many Requests', { code: 'event_message_rate_limited' }),
      )
      .mockRejectedValueOnce(new ProblemError(409, 'Conflict', { code: 'event_ended' }));
    await write(user, drawer);
    await user.click(sendButton(drawer));
    expect(await within(drawer).findByRole('alert')).toBeVisible();
    await user.click(sendButton(drawer));
    await waitFor(() =>
      expect(within(drawer).getByRole('alert')).toHaveTextContent('24 saatte en çok 5 mesaj'),
    );
    await user.click(sendButton(drawer));
    await waitFor(() =>
      expect(within(drawer).getByRole('alert')).toHaveTextContent('7 günden fazla'),
    );
    expect(within(drawer).getByLabelText('Başlık')).toHaveValue('Salon değişti');
    const keys = send.mock.calls.map(([, , key]) => key);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
  });

  it('lets the waiting list be chosen when somebody waits, and wants one of the two', async () => {
    (ticketsApi.listByEvent as jest.Mock).mockImplementation((_id: string, status?: string) =>
      Promise.resolve(
        status === 'waitlisted'
          ? [{ ...guestTicket, id: 't-w', status: 'waitlisted' }]
          : status
            ? []
            : [guestTicket],
      ),
    );
    const { user, drawer } = await openDrawer();
    await write(user, drawer);
    expect(sendButton(drawer)).toBeEnabled();
    await user.click(within(drawer).getByRole('checkbox', { name: 'Kayıtlılar (1)' }));
    expect(sendButton(drawer)).toBeDisabled();
    await user.click(within(drawer).getByRole('checkbox', { name: 'Bekleme listesi (1)' }));
    expect(sendButton(drawer)).toBeEnabled();
  });
});

describe('the sent messages', () => {
  it('shows each state and whom it reached', async () => {
    list.mockResolvedValue([
      message({ id: 'm3', title: 'Yolda', status: 'sending' }),
      message(),
      message({ id: 'm2', title: 'Olmadı', status: 'failed' }),
    ]);
    const { drawer } = await openDrawer();
    expect(await within(drawer).findByText('Gönderiliyor')).toBeVisible();
    expect(within(drawer).getByText('Gönderildi')).toBeVisible();
    expect(within(drawer).getAllByText(/124 kişi · 12 misafir/)).toHaveLength(2);
    expect(within(drawer).getByText('Gönderilemedi')).toBeVisible();
    expect(within(drawer).getByText(/kalanlara gönderilemedi/)).toBeVisible();
  });

  it('writes a failed one again, asking before it replaces typed text', async () => {
    list.mockResolvedValue([message({ status: 'failed' })]);
    const { user, drawer } = await openDrawer();
    await user.type(within(drawer).getByLabelText('Başlık'), 'Başka');
    await user.click(await within(drawer).findByRole('button', { name: 'Yeniden yaz' }));
    await user.click(await screen.findByRole('button', { name: 'Yerine koy' }));
    await waitFor(() =>
      expect(within(drawer).getByLabelText('Başlık')).toHaveValue('Salon değişti'),
    );
    expect(within(drawer).getByLabelText('Mesaj')).toHaveValue('B-204 numaralı salondayız.');
    // Said again for each message
    expect(within(drawer).getByRole('checkbox', { name: /tanıtım içermiyor/ })).not.toBeChecked();
  });

  it('says a late undo came too late and reads the list again', async () => {
    const queued = message({ status: 'queued', createdAt: inSeconds(-30), sendsAt: inSeconds(30) });
    list.mockResolvedValue([queued]);
    const { user, drawer } = await openDrawer();
    cancel.mockRejectedValue(
      new ProblemError(409, 'Conflict', { code: 'event_message_already_sending' }),
    );
    const undo = await within(drawer).findByRole('button', { name: 'Geri al' });
    list.mockResolvedValue([{ ...queued, status: 'sending' }]);
    await user.click(undo);
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('Geri alma süresi doldu');
    expect(within(drawer).getByText('Gönderiliyor')).toBeVisible();
  });

  it('reads the list again while a message is on its way, and stops after', async () => {
    jest.useFakeTimers();
    try {
      list.mockResolvedValue([message({ status: 'sending' })]);
      await renderEventTab(<EventParticipantsPage />, '/events/e1/participants');
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      await user.click(screen.getByRole('button', { name: 'Mesaj gönder' }));
      const drawer = await screen.findByRole('dialog');
      expect(await within(drawer).findByText('Gönderiliyor')).toBeInTheDocument();
      list.mockResolvedValue([message()]);
      await act(async () => jest.advanceTimersByTime(15_000));
      expect(within(drawer).getByText('Gönderildi')).toBeInTheDocument();
      const reads = list.mock.calls.length;
      await act(async () => jest.advanceTimersByTime(60_000));
      expect(list).toHaveBeenCalledTimes(reads);
    } finally {
      jest.useRealTimers();
    }
  });

  it('offers a retry when the list cannot be read', async () => {
    list.mockRejectedValueOnce(new ProblemError(500, 'Internal Server Error'));
    const { user, drawer } = await openDrawer();
    await user.click(await within(drawer).findByRole('button', { name: 'Yeniden dene' }));
    expect(await within(drawer).findByText('Henüz mesaj gönderilmedi.')).toBeVisible();
  });
});
