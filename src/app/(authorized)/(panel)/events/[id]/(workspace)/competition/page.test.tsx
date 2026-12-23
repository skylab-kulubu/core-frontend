import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import EventCompetitionPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/competition/page';
import { competitorsApi } from '@/lib/api/competitors';
import { identityApi } from '@/lib/api/identity';
import { ticketsApi } from '@/lib/api/tickets';
import { primeEventWorkspace, renderEventTab, signInAs } from '@/test/event-workspace';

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
jest.mock('@/lib/api/series', () => ({ seriesApi: { list: jest.fn() } }));
jest.mock('@/lib/api/teams', () => jest.requireActual('@/test/event-workspace').teamsModule);
jest.mock('@/lib/api/seasons', () => jest.requireActual('@/test/event-workspace').seasonsModule);
jest.mock('@/lib/scheduling/save-event', () =>
  jest.requireActual('@/test/event-workspace').saveEventModule(),
);

const competitor = (id: string, userId: string) => ({
  id,
  userId,
  eventId: 'e1',
  score: 10,
  isWinner: false,
  createdAt: '',
  updatedAt: '',
});

describe('Event Yarışma tab', () => {
  beforeEach(primeEventWorkspace);

  it('names competitors from tickets and by id, never from the whole directory', async () => {
    signInAs(['/UYELER/YK']);
    (competitorsApi.listByEvent as jest.Mock).mockResolvedValue([
      competitor('c1', 'u-ticket'),
      { ...competitor('c2', 'u-other'), score: 40.5 },
    ]);
    (ticketsApi.listByEvent as jest.Mock).mockResolvedValue([
      {
        id: 't1',
        eventId: 'e1',
        ticketType: 'REGISTERED',
        ownerId: 'u-ticket',
        owner: { id: 'u-ticket', email: 'ada@example.com', firstName: 'Ada', lastName: 'L' },
        checkIns: [],
        createdAt: '',
        updatedAt: '',
      },
    ]);
    (identityApi.getUser as jest.Mock).mockResolvedValue({
      id: 'u-other',
      email: 'bo@example.com',
      firstName: 'Bo',
      lastName: 'K',
    });

    await renderEventTab(<EventCompetitionPage />, '/events/e1/competition');
    // The old records sit under the competitions, folded
    expect(await screen.findByText('Henüz yarışma yok')).toBeInTheDocument();
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Göster' }));

    expect(await screen.findByRole('link', { name: /Bo K/ })).toBeInTheDocument();
    expect(screen.getByText('40,5 puan')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ada L/ })).toBeInTheDocument();
    expect(identityApi.getUser).toHaveBeenCalledTimes(1);
    expect(identityApi.getUser).toHaveBeenCalledWith('u-other');
    expect(identityApi.listUsers).not.toHaveBeenCalled();
  });

  it('says old records that could not be read, and reads them again', async () => {
    signInAs(['/UYELER/YK']);
    (competitorsApi.listByEvent as jest.Mock)
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValue([competitor('c1', 'u1')]);
    await renderEventTab(<EventCompetitionPage />, '/events/e1/competition');
    expect(await screen.findByText('Eski yarışmacı kayıtları yüklenemedi')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tekrar dene' }));
    const list = await screen.findByRole('region', { name: 'Eski yarışmacı kayıtları' });
    expect(list).toHaveTextContent('1 kişi');
    expect(screen.queryByText('Eski yarışmacı kayıtları yüklenemedi')).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toContainElement(list));
    expect(document.body).not.toHaveFocus();
  });
});
