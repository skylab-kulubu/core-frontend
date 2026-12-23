import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import MeetingsPage from '@/app/(authorized)/(panel)/my-teams/[id]/meetings/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { capabilitiesApi } from '@/lib/api/capabilities';
import {
  workspacesApi,
  type Meeting,
  type MeetingSeries,
  type WorkspaceSummary,
} from '@/lib/api/workspaces';
import { ProblemError } from '@/lib/api/core';
import { seasonsApi } from '@/lib/api/seasons';

const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab' }),
  usePathname: () => '/my-teams/airlab/meetings',
  useRouter: () => ({ push: jest.fn(), replace: mockReplace }),
}));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: {
    listMeetings: jest.fn(),
    listSeries: jest.fn(),
    cancelMeeting: jest.fn(),
    restoreMeeting: jest.fn(),
    createMeeting: jest.fn(),
    archiveSeries: jest.fn(),
    findMinutes: jest.fn(),
  },
}));
jest.mock('@/lib/api/seasons', () => ({ seasonsApi: { list: jest.fn() } }));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;
const TEAM = {
  id: 'airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'AIR LAB' },
};

function workspace(manage: boolean | 'cv', failed = false) {
  const summary: WorkspaceSummary = {
    team: TEAM,
    role: manage === true ? 'leader' : manage === 'cv' ? 'subteam_leader' : 'member',
    can: { read: true, manage: manage === true, manageSome: Boolean(manage) },
    subTeams: [
      { id: 'cv', code: 'CV', path: '/UYELER/ARGE/AIRLAB/CV', canManage: Boolean(manage) },
      { id: 'rl', code: 'RL', path: '/UYELER/ARGE/AIRLAB/RL', canManage: manage === true },
    ],
    settings: { lateAfterMinutes: 10, absenceNoticeExcused: true },
  };
  const reload = jest.fn();
  (useTeamWorkspace as jest.Mock).mockReturnValue({
    teamId: 'airlab',
    team: { ...TEAM, role: summary.role },
    summary: failed ? null : summary,
    summaryFailed: failed,
    groupPages: manage === true,
    reload,
  });
  return reload;
}

function series(over: Partial<MeetingSeries>): MeetingSeries {
  return {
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
    ...over,
  };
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
  // A core without minutes answers 404
  api.findMinutes.mockRejectedValue(new ProblemError(404, 'Not Found'));
  (seasonsApi.list as jest.Mock).mockResolvedValue([]);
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

it('gives a Sub-team’s Leader the menus of their own Sub-team only', async () => {
  const user = userEvent.setup();
  workspace('cv');
  api.listMeetings.mockResolvedValue([
    meeting({ can: { manage: false, self: true } }),
    meeting({ id: 'm2', title: 'CV okuma', scope: ['cv'], can: { manage: true, self: true } }),
  ]);
  api.listSeries.mockResolvedValue([
    series({}),
    series({ id: 's2', title: 'CV haftalık', scope: ['cv'] }),
    series({ id: 's3', title: 'CV ve RL', scope: ['cv', 'rl'] }),
  ]);
  render(<MeetingsPage />);
  // Meetings: core's can.manage on each
  expect(await screen.findByRole('button', { name: 'CV okuma: eylemler' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Haftalık toplantı: eylemler' })).toBeNull();
  // Series: only one whose whole scope they manage
  await user.click(screen.getByRole('button', { name: /Seriler/ }));
  expect(await screen.findByRole('button', { name: 'CV haftalık: eylemler' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Haftalık toplantı: eylemler' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'CV ve RL: eylemler' })).toBeNull();
});

it('says the workspace’s summary could not be read, and reads it again', async () => {
  const user = userEvent.setup();
  const reload = workspace(true, true);
  render(<MeetingsPage />);
  expect(await screen.findByText('Ekip bilgisi yüklenemedi')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Toplantı ekle' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Yeniden dene' }));
  expect(reload).toHaveBeenCalled();
});

it('goes back to the Team’s page when the Team has no workspace (the switch off)', async () => {
  (useTeamWorkspace as jest.Mock).mockReturnValue(null);
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({
    workspace: { mode: 'off', teams: [], clubOverview: false },
  });
  render(<MeetingsPage />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/my-teams/airlab'));
  expect(api.listMeetings).not.toHaveBeenCalled();
});

it('searches the minutes in core, by text and Season', async () => {
  const user = userEvent.setup();
  workspace(false);
  api.listMeetings.mockResolvedValue([]);
  api.listSeries.mockResolvedValue([]);
  const row = {
    meetingId: 'm1',
    title: 'Haftalık toplantı',
    startsAt: '2026-12-01T15:00:00Z',
    seasonId: 's1',
    scope: [],
    state: 'published' as const,
    publishedAt: '2026-12-01T17:00:00Z',
    excerpt: 'Çözüm: YOLO ile başlanacak',
  };
  api.findMinutes.mockImplementation(async (_team, query) => (query?.q === 'yok' ? [] : [row]));
  (seasonsApi.list as jest.Mock).mockResolvedValue([
    { id: 's1', name: '2026-2027 Güz', active: true },
    { id: 's0', name: '2025-2026 Bahar', active: false },
  ]);
  render(<MeetingsPage />);
  await user.click(await screen.findByRole('button', { name: 'Tutanaklar' }));
  expect(await screen.findByRole('link', { name: 'Haftalık toplantı' })).toHaveAttribute(
    'href',
    '/my-teams/airlab/meetings/m1/minutes',
  );
  expect(screen.getByText('Çözüm: YOLO ile başlanacak')).toBeInTheDocument();
  await user.type(screen.getByRole('searchbox', { name: 'Tutanaklarda ara' }), 'cozum');
  await waitFor(() =>
    expect(api.findMinutes).toHaveBeenLastCalledWith('airlab', { q: 'cozum', season: '' }),
  );
  await user.selectOptions(screen.getByLabelText('Dönem'), 's0');
  await waitFor(() =>
    expect(api.findMinutes).toHaveBeenLastCalledWith('airlab', { q: 'cozum', season: 's0' }),
  );
  await user.clear(screen.getByRole('searchbox', { name: 'Tutanaklarda ara' }));
  await user.type(screen.getByRole('searchbox', { name: 'Tutanaklarda ara' }), 'yok');
  expect(await screen.findByText('Bu süzgeçte sonuç yok')).toBeInTheDocument();
});

it('offers no minutes with a core that has none', async () => {
  workspace(true);
  api.listMeetings.mockResolvedValue([]);
  api.listSeries.mockResolvedValue([]);
  render(<MeetingsPage />);
  expect(await screen.findByText('Yaklaşan toplantı yok')).toBeInTheDocument();
  expect(api.findMinutes).toHaveBeenCalledWith('airlab', { q: '', season: '' });
  expect(screen.queryByRole('button', { name: 'Tutanaklar' })).not.toBeInTheDocument();
});
