import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { Person } from '@/lib/api/identity';
import type { Ticket } from '@/lib/api/tickets';
import type { DoorSession } from '@/lib/door-check-in';
import { ParticipantRoster, type ParticipantRosterProps } from './ParticipantRoster';

jest.mock('@skylab-kulubu/skylcn-ui/charts', () => ({
  AreaChart: ({ title }: { title: React.ReactNode }) => <div>{title}</div>,
  DonutChart: ({ title }: { title: React.ReactNode }) => <div>{title}</div>,
}));

const at = '2026-11-20T10:00:00Z';
const guest: Ticket = {
  id: 't-guest',
  eventId: 'e1',
  ticketType: 'GUEST',
  guestFirstName: 'Ada',
  guestLastName: 'Lovelace',
  guestEmail: 'ada@example.com',
  code: 'AB12-CD34',
  sent: false,
  checkIns: [],
  createdAt: at,
  updatedAt: at,
};
const member: Ticket = {
  id: 't-member',
  eventId: 'e1',
  ticketType: 'REGISTERED',
  ownerId: 'u1',
  sent: true,
  checkIns: [{ id: 'c1', ticketId: 't-member', sessionId: 's1', eventDayId: 'd1', createdAt: at }],
  createdAt: '2026-11-21T10:00:00Z',
  updatedAt: at,
};
const people = new Map<string, Person>([
  ['u1', { id: 'u1', email: 'grace@example.com', firstName: 'Grace', lastName: 'Hopper' }],
]);
const sessions: DoorSession[] = [
  {
    id: 's1',
    title: 'Açılış',
    startTime: '2026-11-22T09:00:00+03:00',
    endTime: '2026-11-22T10:00:00+03:00',
  } as DoorSession,
];

function setup(overrides: Partial<ParticipantRosterProps> = {}) {
  const props: ParticipantRosterProps = {
    eventId: 'e1',
    tickets: [guest, member],
    people,
    event: { id: 'e1' },
    sessions,
    openTicket: null,
    onOpenTicket: jest.fn(),
    onMail: jest.fn(),
    dialogs: null,
    ...overrides,
  };
  render(<ParticipantRoster {...props} />);
  return props;
}

/** "Girdi işaretle" from the row's menu; the question is returned to pick its session. */
async function askEntry(name: string) {
  await userEvent.click(screen.getByRole('button', { name: `${name}: eylemler` }));
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Girdi işaretle' }));
  return screen.findByRole('alertdialog', { name: `${name} girdi olarak işaretlensin mi?` });
}

describe('ParticipantRoster', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('lists everyone and narrows to a view, its count on it', async () => {
    setup();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    const views = screen.getByRole('group', { name: 'Görünüm' });
    expect(within(views).getByRole('button', { name: /Tümü/ })).toHaveTextContent('2');
    await userEvent.click(within(views).getByText('Bilet gitmedi'));
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
  });

  it('shows who came in at the door of an event without sessions as in', async () => {
    const inside: Ticket = { ...guest, sent: true, venueAttended: true };
    const absent: Ticket = { ...guest, id: 't-absent', guestFirstName: 'Alan', sent: true };
    setup({ tickets: [inside, absent], sessions: [] });
    const row = (name: string) => screen.getByText(name).closest('[role="row"]') as HTMLElement;
    expect(within(row('Ada Lovelace')).getByText('Girdi')).toBeInTheDocument();
    expect(within(row('Ada Lovelace')).queryByText('Gelmedi')).toBeNull();
    expect(within(row('Alan Lovelace')).getByText('Gelmedi')).toBeInTheDocument();
    const views = screen.getByRole('group', { name: 'Görünüm' });
    await userEvent.click(within(views).getByText('Gelmedi'));
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
    expect(screen.getByText('Alan Lovelace')).toBeInTheDocument();
  });

  it('says the capacity in one line, on a phone too', () => {
    setup({ capacity: 10 });
    const line = screen.getByText('8 yer kaldı');
    expect(line).toBeVisible();
    expect(line.closest('[class*="hidden"]')).toBeNull();
  });

  it('puts the commands first, then the search, and no figures or charts over the list', () => {
    setup({ onAddParticipant: jest.fn() });
    const commands = screen.getByRole('group', { name: 'Katılımcı komutları' });
    const search = screen.getByRole('searchbox', { name: 'Katılımcı ara' });
    expect(
      commands.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(commands).getByRole('button', { name: 'Katılımcı ekle' })).toBeInTheDocument();
    // Grafikler is a tab of its own; the session picker went into Girdi işaretle
    expect(screen.queryByRole('region', { name: 'Grafikler' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Giriş oturumu' })).not.toBeInTheDocument();
  });

  it('shows four columns, the ticket code and source only once chosen', async () => {
    window.localStorage.clear();
    setup();
    const list = screen.getByRole('table', { name: 'Katılımcılar' });
    const headers = within(list)
      .getAllByRole('columnheader')
      .map((cell) => cell.textContent)
      .filter((text) => text && text !== 'Eylemler');
    expect(headers).toEqual(['Kişi', 'Tür', 'Durum', 'Kayıt']);
    expect(screen.queryByText('AB12-CD34')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Sütunlar' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Bilet kodu' }));
    expect(await screen.findByText('AB12-CD34')).toBeInTheDocument();
    window.localStorage.clear();
  });

  it('says where each one stands in one word', () => {
    setup();
    expect(
      screen.getByText('Bilet gitmedi', { selector: '[data-slot=badge], span' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Girdi /)).toBeInTheDocument();
  });

  it('opens a registration beside the list on a click', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Ada Lovelace' }));
    expect(props.onOpenTicket).toHaveBeenCalledWith(guest);
  });

  it('mails the chosen ones only', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Ada Lovelace seç' }));
    await userEvent.click(screen.getByRole('button', { name: 'Seçilenlere e-posta gönder' }));
    expect(props.onMail).toHaveBeenCalledWith([
      { ticketId: 't-guest', name: 'Ada Lovelace', email: 'ada@example.com' },
    ]);
  });

  it('mails everyone the list shows from Diğer', async () => {
    const props = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Diğer katılımcı eylemleri' }));
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Bu listeye e-posta gönder' }),
    );
    expect(props.onMail).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ ticketId: 't-guest' })]),
    );
    expect((props.onMail as jest.Mock).mock.calls[0][0]).toHaveLength(2);
  });

  it('marks an entry for the session asked, the running one chosen first', async () => {
    const onMarkAttended = jest.fn().mockResolvedValue(null);
    setup({ onMarkAttended });
    const dialog = await askEntry('Ada Lovelace');
    expect(within(dialog).getByRole('combobox', { name: 'Oturum' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Girdi işaretle' }));
    expect(onMarkAttended).toHaveBeenCalledWith(guest, expect.any(String));
  });

  it('keeps a cancelled session out of the entry, and says when the one left is not running', async () => {
    const onMarkAttended = jest.fn().mockResolvedValue(null);
    const later = [
      { ...sessions[0], id: 's-gone', title: 'Kapanış', cancelled: true },
      {
        ...sessions[0],
        id: 's-later',
        title: 'Final',
        startTime: '2099-01-01T09:00:00+03:00',
        endTime: '2099-01-01T10:00:00+03:00',
      },
    ] as DoorSession[];
    setup({ sessions: later, onMarkAttended });
    const dialog = await askEntry('Ada Lovelace');
    const field = within(dialog).getByRole('combobox', { name: 'Oturum' });
    expect(within(field).getByRole('option', { name: /Kapanış/ })).toBeDisabled();
    // The only open session is chosen, with its note
    expect(field).toHaveValue('s-later');
    expect(within(dialog).getByText(/Bu oturum henüz başlamadı/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Girdi işaretle' }));
    expect(onMarkAttended).toHaveBeenCalledWith(guest, 's-later');
  });

  it('says a refused entry in the question', async () => {
    const onMarkAttended = jest.fn().mockResolvedValue('Zaten girişi var');
    setup({ onMarkAttended });
    const dialog = await askEntry('Ada Lovelace');
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Oturum' }), 's1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Girdi işaretle' }));
    expect(onMarkAttended).toHaveBeenCalledWith(guest, 's1');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Zaten girişi var');
  });

  it('offers no entry to one already in every session', async () => {
    setup({ onMarkAttended: jest.fn() });
    await userEvent.click(screen.getByRole('button', { name: 'Grace Hopper: eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Girişi var' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('offers to clear a filter that leaves nothing', async () => {
    setup();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Katılımcı ara' }), 'yokboyle');
    await userEvent.click(screen.getByRole('button', { name: 'Süzgeci temizle' }));
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
  });
});

describe('ParticipantRoster list', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('finds a registration by its ticket code, dashes or not', async () => {
    setup();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Katılımcı ara' }), 'ab12cd34');
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
  });

  it('sorts by name from the filter panel, and says the sort until taken off', async () => {
    setup();
    const list = () => screen.getByRole('table', { name: 'Katılımcılar' });
    const first = () =>
      within(list()).getAllByRole('button', { name: /^(Ada Lovelace|Grace Hopper)$/ })[0];
    expect(first()).toHaveAccessibleName('Grace Hopper');
    await userEvent.click(screen.getByRole('button', { name: /Filtreler/ }));
    const sort = await screen.findByRole('group', { name: 'Sıralama' });
    await userEvent.click(within(sort).getByRole('button', { name: 'Ada göre' }));
    expect(first()).toHaveAccessibleName('Ada Lovelace');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('button', { name: 'Ada göre filtresini kaldır' }));
    expect(first()).toHaveAccessibleName('Grace Hopper');
  });

  it('opens on the view a link names, and writes the reader’s pick to the address', async () => {
    window.history.replaceState(null, '', '/events/e1/participants?kayit=x');
    setup({ linkedView: 'unsent' });
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
    await userEvent.click(
      within(screen.getByRole('group', { name: 'Görünüm' })).getByText('Girdi'),
    );
    expect(new URLSearchParams(window.location.search).get('gorunum')).toBe('girdi');
    // Other parts of the address stay
    expect(new URLSearchParams(window.location.search).get('kayit')).toBe('x');
    await userEvent.click(within(screen.getByRole('group', { name: 'Görünüm' })).getByText('Tümü'));
    expect(new URLSearchParams(window.location.search).has('gorunum')).toBe(false);
    window.history.replaceState(null, '', '/');
  });

  it('keeps the view when the tab is opened again', async () => {
    setup();
    await userEvent.click(
      within(screen.getByRole('group', { name: 'Görünüm' })).getByText('Bilet gitmedi'),
    );
    cleanup();
    setup();
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
  });
});

it('shows the registration history in the panel', () => {
  setup({ openTicket: member });
  expect(screen.getByText('Giriş · Açılış')).toBeInTheDocument();
  expect(screen.getByText('Bilet gönderildi')).toBeInTheDocument();
});

describe('ParticipantRoster panel and gaps', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('asks the session from the open panel too, and says a refusal there', async () => {
    const onMarkAttended = jest.fn().mockResolvedValue('Bu oturum iptal edildi.');
    setup({ openTicket: guest, onMarkAttended });
    const panel = screen.getByRole('dialog');
    await userEvent.click(within(panel).getByRole('button', { name: 'Girdi işaretle' }));
    const question = await screen.findByRole('alertdialog');
    await userEvent.selectOptions(within(question).getByRole('combobox', { name: 'Oturum' }), 's1');
    await userEvent.click(within(question).getByRole('button', { name: 'Girdi işaretle' }));
    expect(onMarkAttended).toHaveBeenCalledWith(guest, 's1');
    expect(await within(question).findByRole('alert')).toHaveTextContent('Bu oturum iptal edildi.');
  });

  it('shows a registration that carries no entries and no date', () => {
    const bare = {
      ...guest,
      id: 't-bare',
      sent: true,
      checkIns: undefined,
      createdAt: '',
    } as unknown as Ticket;
    setup({ tickets: [bare] });
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getAllByText('Gelmedi').length).toBeGreaterThan(0);
  });

  it('asks for a session when none runs, and writes once one is picked', async () => {
    const past = [
      {
        ...sessions[0],
        startTime: '2020-01-01T09:00:00+03:00',
        endTime: '2020-01-01T10:00:00+03:00',
      },
      {
        ...sessions[0],
        id: 's2',
        startTime: '2020-01-02T09:00:00+03:00',
        endTime: '2020-01-02T10:00:00+03:00',
      },
    ] as DoorSession[];
    const onMarkAttended = jest.fn().mockResolvedValue(null);
    setup({ sessions: past, onMarkAttended });
    const dialog = await askEntry('Ada Lovelace');
    const field = within(dialog).getByRole('combobox', { name: 'Oturum' });
    expect(field).toHaveValue('');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Girdi işaretle' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Önce oturumu seç.');
    expect(onMarkAttended).not.toHaveBeenCalled();
    await userEvent.selectOptions(field, 's2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Girdi işaretle' }));
    expect(onMarkAttended).toHaveBeenCalledWith(guest, 's2');
  });
});
