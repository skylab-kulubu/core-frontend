import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { Ticket } from '@/lib/api/tickets';
import { ParticipantRoster, type ParticipantRosterProps } from './ParticipantRoster';

jest.mock('@skylab-kulubu/skylcn-ui/charts', () => ({
  AreaChart: ({ title }: { title: React.ReactNode }) => <div>{title}</div>,
  DonutChart: ({ title }: { title: React.ReactNode }) => <div>{title}</div>,
}));

const guest = (id: string, first: string, extra: Partial<Ticket> = {}): Ticket => ({
  id,
  eventId: 'e1',
  ticketType: 'GUEST',
  guestFirstName: first,
  guestLastName: 'Kaya',
  guestEmail: `${id}@example.com`,
  checkIns: [],
  createdAt: '2026-11-20T10:00:00Z',
  updatedAt: '2026-11-20T10:00:00Z',
  status: 'active',
  ...extra,
});

function setup(overrides: Partial<ParticipantRosterProps> = {}) {
  const props: ParticipantRosterProps = {
    eventId: 'e1',
    tickets: [guest('a1', 'Ali')],
    people: new Map(),
    event: { id: 'e1' },
    sessions: [],
    openTicket: null,
    onOpenTicket: jest.fn(),
    onMail: jest.fn(),
    onCancel: jest.fn(),
    dialogs: null,
    ...overrides,
  };
  render(<ParticipantRoster {...props} />);
  return props;
}

/** A view behind the filter button, picked from its "Göster" group. */
async function pickView(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole('button', { name: /Filtreler/ }));
  const views = await screen.findByRole('group', { name: 'Göster' });
  await user.click(within(views).getByRole('button', { name: new RegExp(name) }));
}

describe('ParticipantRoster form respondents', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('offers the two respondent views with their counts and shows their list in place', async () => {
    const user = userEvent.setup();
    const renderRespondents = jest.fn((view: string, query: string) => (
      <p>{`liste:${view}:${query}`}</p>
    ));
    setup({ respondentCounts: { unticketed: 3, formsPending: 1 }, renderRespondents });

    // Work waiting on someone is in sight without opening the panel
    const pills = within(screen.getByRole('group', { name: 'Görünüm' }));
    expect(pills.getByRole('button', { name: /Bileti yok/ })).toHaveTextContent('3');
    expect(pills.getByRole('button', { name: /Forms’ta onay bekliyor/ })).toHaveTextContent('1');
    await user.click(pills.getByRole('button', { name: /Bileti yok/ }));
    expect(screen.getByText('liste:unticketed:')).toBeInTheDocument();
    // Not Tickets: no mail, no sorting, no Ticket rows
    expect(screen.queryByRole('group', { name: 'Sıralama' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Ali Kaya')).not.toBeInTheDocument();
    // Diğer would hold only the mail here, so it is not drawn
    expect(
      screen.queryByRole('button', { name: 'Diğer katılımcı eylemleri' }),
    ).not.toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: 'Katılımcı ara' }), 'ay');
    expect(screen.getByText('liste:unticketed:ay')).toBeInTheDocument();

    await pickView(user, 'Forms’ta onay bekliyor');
    expect(screen.getByText('liste:formsPending:ay')).toBeInTheDocument();
  });

  it('offers neither view to a core without respondents, nor one with none', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: /Filtreler/ }));
    await screen.findByRole('group', { name: 'Göster' });
    expect(screen.queryByText('Bileti yok')).not.toBeInTheDocument();
    window.sessionStorage.clear();
  });

  it('warns on a Ticket whose answer Forms declined, with its cancel in the row menu', async () => {
    const user = userEvent.setup();
    const onCancel = jest.fn();
    const rejected = guest('r1', 'Rana', {
      formsStatus: 'declined',
      formsRejectedAt: '2026-11-24T10:00:00Z',
    });
    const pending = guest('p1', 'Pelin', { formsStatus: 'pending' });
    setup({
      tickets: [rejected, pending, guest('a1', 'Ali', { formsStatus: 'accepted' })],
      onCancel,
    });

    expect(screen.getAllByText('Forms’ta reddedildi')).toHaveLength(1);
    expect(screen.getAllByText('Forms’ta yeniden onay bekliyor')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Rana Kaya: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Bileti iptal et' }));
    expect(onCancel).toHaveBeenCalledWith(rejected);
  });

  it('warns on a waitlisted Ticket Forms declined too', async () => {
    const user = userEvent.setup();
    const onCancel = jest.fn();
    const waiting = guest('w1', 'Vural', {
      status: 'waitlisted',
      waitlistedAt: '2026-11-23T10:00:00Z',
      formsRejectedAt: '2026-11-24T10:00:00Z',
    });
    setup({ waitlistedTickets: [waiting], capacity: 1, onCancel });
    await user.click(screen.getByRole('button', { name: 'Bekleme listesi, 1 kişi' }));
    expect(screen.getByText('Forms’ta reddedildi')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Vural Kaya: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Listeden çıkar' }));
    expect(onCancel).toHaveBeenCalledWith(waiting);
  });

  it('keeps the respondent views when they cannot be read now', async () => {
    const user = userEvent.setup();
    setup({
      respondentCounts: { unticketed: 0, formsPending: 0, failed: true },
      renderRespondents: () => null,
    });
    await user.click(screen.getByRole('button', { name: /Filtreler/ }));
    const views = await screen.findByRole('group', { name: 'Göster' });
    expect(within(views).getByText('Bileti yok')).toBeInTheDocument();
  });
});
