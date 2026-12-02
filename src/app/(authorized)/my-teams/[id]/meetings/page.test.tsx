import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import MeetingsPage from '@/app/(authorized)/my-teams/[id]/meetings/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { workspacesApi, type Meeting, type WorkspaceSummary } from '@/lib/api/workspaces';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab' }),
  usePathname: () => '/my-teams/airlab/meetings',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/components/workspace/TeamWorkspace', () => ({ useTeamWorkspace: jest.fn() }));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: {
    listMeetings: jest.fn(),
    listSeries: jest.fn(),
    cancelMeeting: jest.fn(),
    restoreMeeting: jest.fn(),
    createMeeting: jest.fn(),
    archiveSeries: jest.fn(),
  },
}));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;
const TEAM = {
  id: 'airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'AIR LAB' },
};

function workspace(manage: boolean) {
  const summary: WorkspaceSummary = {
    team: TEAM,
    role: manage ? 'leader' : 'member',
    can: { read: true, manage, manageSome: manage },
    subTeams: [{ id: 'cv', code: 'CV', path: '/UYELER/ARGE/AIRLAB/CV', canManage: manage }],
    settings: { lateAfterMinutes: 10, absenceNoticeExcused: true },
  };
  (useTeamWorkspace as jest.Mock).mockReturnValue({
    teamId: 'airlab',
    team: { ...TEAM, role: summary.role },
    summary,
    summaryFailed: false,
    groupPages: manage,
    reload: jest.fn(),
  });
}

function meeting(over: Partial<Meeting>): Meeting {
  return {
    id: 'm1',
    teamId: 'airlab',
    seriesId: 's1',
    seasonId: null,
    title: 'Haftalık toplantı',
    startsAt: '2026-12-08T15:00:00Z',
    endsAt: '2026-12-08T16:30:00Z',
    durationMinutes: 90,
    location: 'B-201',
    onlineUrl: '',
    agenda: '',
    status: 'scheduled',
    lateAfterMinutes: 10,
    leadersIncluded: true,
    detached: false,
    scope: [],
    can: { manage: true, self: true },
    mine: { status: 'pending', notice: null, awaitingCode: false },
    ...over,
  };
}

const MEETINGS = [
  meeting({}),
  meeting({
    id: 'm2',
    title: 'CV okuma',
    scope: ['cv'],
    startsAt: '2026-12-10T15:00:00Z',
    endsAt: '2026-12-10T16:00:00Z',
  }),
  meeting({
    id: 'm0',
    title: 'Geçen hafta',
    startsAt: '2026-11-24T15:00:00Z',
    endsAt: '2026-11-24T16:30:00Z',
    status: 'closed',
    mine: { status: 'late', markedAt: '2026-11-24T15:14:00Z', notice: null, awaitingCode: false },
  }),
];

beforeEach(() => {
  jest.useFakeTimers({
    now: new Date('2026-12-02T09:00:00Z'),
    doNotFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'queueMicrotask',
      'nextTick',
      'performance',
    ],
  });
  jest.clearAllMocks();
  api.listMeetings.mockResolvedValue(MEETINGS);
  api.listSeries.mockResolvedValue([
    {
      id: 's1',
      teamId: 'airlab',
      title: 'Haftalık toplantı',
      weekday: 2,
      startTime: '18:00',
      durationMinutes: 90,
      location: 'B-201',
      onlineUrl: '',
      startsOn: '2026-10-06',
      endsOn: null,
      leadersIncluded: true,
      scope: [],
    },
  ]);
});

afterEach(() => jest.useRealTimers());

it('splits the meetings to come from the ones held, the series apart', async () => {
  workspace(true);
  render(<MeetingsPage />);
  expect(await screen.findByRole('link', { name: 'Haftalık toplantı' })).toHaveAttribute(
    'href',
    '/my-teams/airlab/meetings/m1',
  );
  expect(screen.getAllByText(/Bütün ekip · B-201/).length).toBeGreaterThan(0);
  expect(screen.getByText(/CV · B-201/)).toBeInTheDocument();
  expect(screen.queryByText('Geçen hafta')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Yaklaşan/ })).toHaveTextContent('2');
  expect(screen.getByRole('button', { name: /Geçmiş/ })).toHaveTextContent('1');
  expect(screen.getByRole('button', { name: /Seriler/ })).toHaveTextContent('1');
});

it('lets a Leader add a meeting or a series and call off one date', async () => {
  const user = userEvent.setup();
  workspace(true);
  api.cancelMeeting.mockResolvedValue(meeting({ status: 'cancelled' }));
  render(<MeetingsPage />);
  expect(await screen.findByRole('button', { name: 'Toplantı ekle' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Seri ekle' })).toBeInTheDocument();
  await user.click(await screen.findByRole('button', { name: 'CV okuma: eylemler' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Bu tarihi iptal et' }));
  expect(api.cancelMeeting).toHaveBeenCalledWith('airlab', 'm2');
});

it('shows a member their own line on the meetings held, and no commands to change them', async () => {
  const user = userEvent.setup();
  workspace(false);
  api.listMeetings.mockResolvedValue(
    MEETINGS.map((m) => ({ ...m, can: { manage: false, self: true } })),
  );
  render(<MeetingsPage />);
  await screen.findByRole('link', { name: 'Haftalık toplantı' });
  expect(screen.queryByRole('button', { name: 'Toplantı ekle' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /eylemler$/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /Geçmiş/ }));
  expect(await screen.findByText('Geç · 18:14')).toBeInTheDocument();
});
