import { render, screen, within } from '@testing-library/react';
import React from 'react';
import { ProblemError } from '@/lib/api/core';
import { ticketsApi, type Ticket } from '@/lib/api/tickets';
import { PersonTickets } from './PersonTickets';
import { UserCardView } from './UserCardView';

jest.mock('@/lib/api/tickets', () => ({
  ...jest.requireActual('@/lib/api/tickets'),
  ticketsApi: { search: jest.fn() },
}));

const search = ticketsApi.search as jest.Mock;

const ticket = (over: Partial<Ticket>): Ticket => ({
  id: 't1',
  eventId: 'e1',
  ticketType: 'REGISTERED',
  ownerId: 'u1',
  createdAt: '2026-11-02T10:00:00Z',
  updatedAt: '2026-11-02T10:00:00Z',
  status: 'active',
  ...over,
});

describe('PersonTickets', () => {
  beforeEach(() => jest.clearAllMocks());

  it('lists the account’s and the address’s Tickets once each, newest Event first', async () => {
    search.mockImplementation(async (query: { userId?: string; email?: string }) =>
      query.userId
        ? [
            ticket({
              id: 't1',
              code: 'AB12-CD34',
              event: { id: 'e1', name: 'GeceKodu', startDate: '2026-11-20T18:00:00Z' },
            }),
          ]
        : [
            ticket({
              id: 't1',
              event: { id: 'e1', name: 'GeceKodu', startDate: '2026-11-20T18:00:00Z' },
            }),
            ticket({
              id: 't2',
              eventId: 'e2',
              ticketType: 'GUEST',
              ownerId: undefined,
              checkIns: [{ id: 'c1' } as never],
              event: { id: 'e2', name: 'Kariyer Zirvesi', startDate: '2026-12-10T09:00:00Z' },
            }),
          ],
    );
    render(<PersonTickets userId="u1" email="ada@example.com" />);
    const list = await screen.findByRole('table', { name: 'Biletler' });
    const text = list.textContent ?? '';
    // Each Ticket once, the later Event first
    expect(within(list).getAllByRole('link')).toHaveLength(2);
    expect(text.indexOf('Kariyer Zirvesi')).toBeLessThan(text.indexOf('GeceKodu'));
    expect(text).toContain('Misafir');
    expect(text).toContain('Bilet AB12-CD34');
    expect(search).toHaveBeenCalledWith({ userId: 'u1' });
    expect(search).toHaveBeenCalledWith({ email: 'ada@example.com' });
    expect(within(list).getAllByRole('link')[0]).toHaveAttribute('href', '/events/e2/tickets/t2');
  });

  it('says when there is none, and when core refuses', async () => {
    search.mockResolvedValue([]);
    const { unmount } = render(<PersonTickets userId="u1" />);
    expect(await screen.findByText('Okuyabildiğin etkinliklerde bileti yok.')).toBeInTheDocument();
    expect(search).toHaveBeenCalledTimes(1);
    unmount();
    search.mockRejectedValue(new ProblemError(403, 'Forbidden'));
    render(<PersonTickets userId="u1" />);
    expect(await screen.findByText('Bu kişinin biletlerini okuma yetkin yok.')).toBeInTheDocument();
  });

  it('is a tab of the person card only when given', () => {
    const card = { id: 'u1', email: 'ada@example.com', firstName: 'Ada', lastName: 'Lovelace' };
    const { rerender } = render(<UserCardView card={card} />);
    expect(screen.queryByRole('link', { name: 'Biletler' })).toBeNull();
    rerender(<UserCardView card={card} tab="biletler" tickets={<p>bilet listesi</p>} />);
    expect(screen.getByRole('link', { name: 'Biletler' })).toHaveAttribute(
      'href',
      '/users/u1?tab=biletler',
    );
    expect(screen.getByText('bilet listesi')).toBeInTheDocument();
  });
});
