/** @jest-environment ./src/test/setup/berlin-environment.ts */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EventScheduleSettingsPage from '@/app/(authorized)/(panel)/events/[id]/(workspace)/settings/schedule/page';
import EventSettingsLayout from '@/app/(authorized)/(panel)/events/[id]/(workspace)/settings/layout';
import { eventDaysApi } from '@/lib/api/eventDays';
import { eventsApi } from '@/lib/api/events';
import {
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
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: { listByEvent: jest.fn().mockResolvedValue([]), leaderboard: jest.fn() },
}));
jest.mock('@/lib/api/teams', () => jest.requireActual('@/test/event-workspace').teamsModule);
jest.mock('@/lib/api/seasons', () => jest.requireActual('@/test/event-workspace').seasonsModule);
jest.mock('@/lib/api/raffles', () => jest.requireActual('@/test/event-workspace').rafflesModule);
jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn(() => Promise.reject(new TypeError('Failed to fetch'))) },
}));

const OUTSIDE = '1 gün ve 1 oturum etkinlik zamanının dışında.';

beforeEach(() => {
  primeEventWorkspace();
  signInAs(['/UYELER/YK']);
  (eventsApi.get as jest.Mock).mockResolvedValue({
    ...workspaceEvent,
    startDate: '2026-12-12T10:00:00+03:00',
    endDate: '2026-12-12T18:00:00+03:00',
  });
  (eventDaysApi.listByEvent as jest.Mock).mockResolvedValue([
    {
      id: 'd1',
      eventId: 'e1',
      name: 'Gün 1',
      startDate: '2026-12-12T10:00:00+03:00',
      endDate: '2026-12-12T18:00:00+03:00',
    },
  ]);
  (eventDaysApi.listSessions as jest.Mock).mockResolvedValue([
    {
      ...workspaceSession,
      startTime: '2026-12-12T10:00:00+03:00',
      endTime: '2026-12-12T11:00:00+03:00',
    },
  ]);
});

async function openSchedule() {
  await renderEventTab(
    <EventSettingsLayout>
      <EventScheduleSettingsPage />
    </EventSettingsLayout>,
    '/events/e1/settings/schedule',
  );
  return within(await screen.findByRole('region', { name: 'Zaman ve yer' }));
}

describe('Zaman ve yer', () => {
  it('says what a new date leaves behind, before the save, and links to Program', async () => {
    const user = userEvent.setup();
    const card = await openSchedule();
    expect(card.queryByText(/etkinlik zamanının dışında/)).toBeNull();

    for (const [name, value] of [
      ['Bitiş', '19.12.2026 18:00'],
      ['Başlangıç', '19.12.2026 10:00'],
    ]) {
      const field = card.getByLabelText(name);
      await user.clear(field);
      await user.type(field, value);
      await user.tab();
    }
    expect(card.getByText(OUTSIDE)).toBeInTheDocument();
    expect(card.getByRole('link', { name: 'Program’da düzelt' })).toHaveAttribute(
      'href',
      '/events/e1/program',
    );
  });

  it('reads the event on the program’s clock in a browser abroad', async () => {
    // Berlin: 07.00 UTC is 08.00 here and 10.00 in Istanbul
    expect(new Date('2026-12-12T07:00:00Z').getHours()).toBe(8);
    const from = '2026-12-12T10:00:00+03:00';
    const until = '2026-12-12T12:00:00+03:00';
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      startDate: from,
      endDate: until,
    });
    // The day starts at Istanbul's midnight, the evening before in Berlin
    (eventDaysApi.listByEvent as jest.Mock).mockResolvedValue([
      { id: 'd1', eventId: 'e1', name: 'Gün 1', startDate: '2026-12-12T00:00:00+03:00' },
    ]);
    (eventDaysApi.listSessions as jest.Mock).mockResolvedValue([
      { ...workspaceSession, startTime: from, endTime: '2026-12-12T11:00:00+03:00' },
      { ...workspaceSession, id: 's2', startTime: until, endTime: '2026-12-12T13:00:00+03:00' },
      { ...workspaceSession, id: 's3', startTime: until, endTime: '2026-12-12T14:00:00+03:00' },
    ]);
    const card = await openSchedule();
    expect(await card.findByText('2 oturum etkinlik zamanının dışında.')).toBeInTheDocument();
  });

  it('keeps saying it while a saved event has them outside', async () => {
    (eventsApi.get as jest.Mock).mockResolvedValue({
      ...workspaceEvent,
      startDate: '2026-12-19T10:00:00+03:00',
      endDate: '2026-12-19T18:00:00+03:00',
    });
    const card = await openSchedule();
    expect(await card.findByText(OUTSIDE)).toBeInTheDocument();
  });
});
