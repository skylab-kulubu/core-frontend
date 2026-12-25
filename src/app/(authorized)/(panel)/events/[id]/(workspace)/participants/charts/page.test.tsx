import { screen, within } from '@testing-library/react';
import React from 'react';
import EventParticipantsLayout from '@/app/(authorized)/(panel)/events/[id]/(workspace)/participants/layout';
import EventParticipantChartsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/participants/charts/page';
import { ticketsApi } from '@/lib/api/tickets';
import { guestTicket, primeEventWorkspace, renderEventTab, signInAs } from '@/test/event-workspace';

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
jest.mock('@/lib/scheduling/save-event', () =>
  jest.requireActual('@/test/event-workspace').saveEventModule(),
);
jest.mock('@skylab-kulubu/skylcn-ui/charts', () => ({
  AreaChart: ({ title }: { title: React.ReactNode }) => <div>{title}</div>,
  DonutChart: ({ title }: { title: React.ReactNode }) => <div>{title}</div>,
}));

const renderCharts = () =>
  renderEventTab(
    <EventParticipantsLayout>
      <EventParticipantChartsPage />
    </EventParticipantsLayout>,
    '/events/e1/participants/charts',
  );

describe('Katılımcılar › Grafikler', () => {
  beforeEach(primeEventWorkspace);

  it('draws the registrations, the door and guests against members on a tab of their own', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    (ticketsApi.listByEvent as jest.Mock).mockResolvedValue([guestTicket]);
    await renderCharts();
    expect(await screen.findByText('Kayıtlar')).toBeInTheDocument();
    expect(screen.getByText('Misafir / hesabıyla')).toBeInTheDocument();
    const parts = screen.getByRole('navigation', { name: 'Katılımcılar' });
    expect(within(parts).getByRole('link', { name: 'Grafikler' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // Not the list's page: no search, no rows
    expect(screen.queryByRole('searchbox', { name: 'Katılımcı ara' })).not.toBeInTheDocument();
  });

  it('says there is nothing to draw before anyone registers', async () => {
    signInAs(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    (ticketsApi.listByEvent as jest.Mock).mockResolvedValue([]);
    await renderCharts();
    expect(await screen.findByText('Henüz kayıt yok')).toBeInTheDocument();
  });
});
