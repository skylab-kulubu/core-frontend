import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import MeetingPage from '@/app/(authorized)/(panel)/my-teams/[id]/meetings/[meetingId]/page';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import {
  workspacesApi,
  type AttendanceList,
  type Meeting,
  type WorkspaceSummary,
} from '@/lib/api/workspaces';
import { ProblemError } from '@/lib/api/core';
import { minutes } from '@/test/team-minutes';

jest.mock('next/navigation', () => ({
  useParams: () => ({ id: 'airlab', meetingId: 'm1' }),
  usePathname: () => '/my-teams/airlab/meetings/m1',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/components/workspace/TeamWorkspace', () => ({
  ...jest.requireActual('@/components/workspace/TeamWorkspace'),
  useTeamWorkspace: jest.fn(),
}));
jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: {
    getMeeting: jest.fn(),
    attendance: jest.fn(),
    attendanceChanges: jest.fn(),
    code: jest.fn(),
    mark: jest.fn(),
    openAttendance: jest.fn(),
    closeAttendance: jest.fn(),
    cancelMeeting: jest.fn(),
    restoreMeeting: jest.fn(),
    putNotice: jest.fn(),
    deleteNotice: jest.fn(),
    checkIn: jest.fn(),
    getMinutes: jest.fn(),
  },
}));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;
const TEAM = {
  id: 'airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'AIR LAB' },
};

function summary(role: WorkspaceSummary['role'], manage: boolean): WorkspaceSummary {
  return {
    team: TEAM,
    role,
    can: { read: true, manage, manageSome: manage },
    subTeams: [],
    settings: { lateAfterMinutes: 10, absenceNoticeExcused: true },
  };
}

function workspace(role: WorkspaceSummary['role'], manage: boolean) {
  (useTeamWorkspace as jest.Mock).mockReturnValue({
    teamId: 'airlab',
    team: { ...TEAM, role },
    summary: summary(role, manage),
    summaryFailed: false,
    groupPages: role === 'leader',
    reload: jest.fn(),
  });
}

function meeting(over: Partial<Meeting> = {}): Meeting {
  return {
    id: 'm1',
    teamId: 'airlab',
    seriesId: 's1',
    seasonId: 'season',
    title: 'Haftalık toplantı',
    startsAt: '2026-12-01T15:00:00Z',
    endsAt: '2026-12-01T16:30:00Z',
    durationMinutes: 90,
    location: 'B-201',
    onlineUrl: '',
    agenda: 'CNN ödevi',
    status: 'open',
    lateAfterMinutes: 10,
    leadersIncluded: true,
    detached: false,
    scope: [],
    can: { manage: true, self: false },
    mine: null,
    ...over,
  };
}

const ROWS: AttendanceList = {
  meetingId: 'm1',
  status: 'open',
  counts: { present: 1, late: 0, excused: 0, absent: 0, pending: 2, notices: 1 },
  rows: [
    {
      userId: 'u1',
      firstName: 'Kutay',
      lastName: 'Doğan',
      erased: false,
      status: 'present',
      source: 'code',
      markedAt: '2026-12-01T14:52:00Z',
      notice: null,
    },
    {
      userId: 'u2',
      firstName: 'Nil',
      lastName: 'Erdem',
      erased: false,
      status: 'pending',
      notice: null,
    },
    {
      userId: 'u3',
      firstName: 'Tuna',
      lastName: 'Kılıç',
      erased: false,
      status: 'pending',
      notice: { note: 'Sınav', at: '' },
    },
  ],
  mine: null,
};

beforeEach(() => {
  jest.clearAllMocks();
  // A core without minutes answers 404 with no code of its own
  api.getMinutes.mockRejectedValue(new ProblemError(404, 'Not Found'));
  api.code.mockResolvedValue({
    meetingId: 'm1',
    code: '482913',
    slotSeconds: 30,
    validUntil: '2026-12-01T15:00:30Z',
    secondsLeft: 18,
  });
});

it('shows a Leader the code, the live list and the commands of an open attendance', async () => {
  workspace('leader', true);
  api.getMeeting.mockResolvedValue(meeting());
  api.attendance.mockResolvedValue(ROWS);
  render(<MeetingPage />);
  expect(await screen.findByText('482 913')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Yoklama QR kodu' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Yoklamayı kapat' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Yoklama ekranı' })).toBeInTheDocument();
  expect(screen.getByText('Var · 17:52')).toBeInTheDocument();
  expect(screen.getByText(/Katılamayacağını bildirdi: Sınav/)).toBeInTheDocument();
  expect(
    screen.getByText('Kapatınca bekleyen 1 kişi Yok, önceden bildiren 1 kişi Mazeretli olur.'),
  ).toBeInTheDocument();
});

it('lets a Leader write a line by hand', async () => {
  const user = userEvent.setup();
  workspace('leader', true);
  api.getMeeting.mockResolvedValue(meeting());
  api.attendance.mockResolvedValue(ROWS);
  api.mark.mockResolvedValue({});
  render(<MeetingPage />);
  await user.click(await screen.findByRole('button', { name: 'Nil Erdem: eylemler' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Geç' }));
  expect(api.mark).toHaveBeenCalledWith('airlab', 'm1', 'u2', 'late');
});

it('opens the projector’s screen with the code and how many checked in', async () => {
  const user = userEvent.setup();
  workspace('leader', true);
  api.getMeeting.mockResolvedValue(meeting());
  api.attendance.mockResolvedValue(ROWS);
  render(<MeetingPage />);
  await user.click(await screen.findByRole('button', { name: 'Yoklama ekranı' }));
  const dialog = screen.getByRole('dialog', { name: 'Yoklama ekranı' });
  expect(within(dialog).getByText('482 913')).toBeInTheDocument();
  expect(within(dialog).getByText('1 / 3 kişi yoklama verdi')).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Kapat' }));
  expect(screen.queryByRole('dialog', { name: 'Yoklama ekranı' })).not.toBeInTheDocument();
});

it('shows DK the list and no way to write', async () => {
  workspace('reader', false);
  api.getMeeting.mockResolvedValue(meeting({ can: { manage: false, self: false } }));
  api.attendance.mockResolvedValue(ROWS);
  render(<MeetingPage />);
  expect(await screen.findByText('Kutay Doğan')).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Toplantı komutları' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /eylemler$/ })).not.toBeInTheDocument();
  expect(screen.queryByText('482 913')).not.toBeInTheDocument();
  expect(api.code).not.toHaveBeenCalled();
});

it('shows DK who changed which line, newest first, read when opened', async () => {
  const user = userEvent.setup();
  workspace('reader', false);
  api.getMeeting.mockResolvedValue(meeting({ can: { manage: false, self: false } }));
  api.attendance.mockResolvedValue(ROWS);
  api.attendanceChanges.mockResolvedValue([
    {
      userId: 'u2',
      oldStatus: null,
      newStatus: 'absent',
      changedBy: 'u1',
      basis: 'leader',
      changedAt: '2026-12-01T15:05:00Z',
    },
    {
      userId: 'u2',
      oldStatus: 'absent',
      newStatus: 'late',
      changedBy: 'yk-1',
      basis: 'privileged',
      changedAt: '2026-12-01T15:20:00Z',
    },
  ]);
  render(<MeetingPage />);
  const section = await screen.findByRole('region', { name: 'Yoklama değişiklikleri' });
  expect(api.attendanceChanges).not.toHaveBeenCalled();
  await user.click(within(section).getByRole('button', { name: 'Göster' }));
  const items = await within(section).findAllByRole('listitem');
  expect(api.attendanceChanges).toHaveBeenCalledWith('airlab', 'm1');
  expect(items[0]).toHaveTextContent('Nil Erdem: Yok → Geç');
  expect(items[0]).toHaveTextContent('Yönetim · 1 Ara 18:20');
  expect(items[1]).toHaveTextContent('Nil Erdem: Yok');
  expect(items[1]).toHaveTextContent('Kutay Doğan (Lider) · 1 Ara 18:05');
});

it('gives a member no change history', async () => {
  workspace('member', false);
  api.getMeeting.mockResolvedValue(meeting({ can: { manage: false, self: true } }));
  api.attendance.mockResolvedValue({ ...ROWS, rows: null, mine: null });
  render(<MeetingPage />);
  await screen.findByRole('group', { name: 'Yoklama sayıları' });
  expect(screen.queryByRole('region', { name: 'Yoklama değişiklikleri' })).not.toBeInTheDocument();
});

it('shows a member the counts and their own line, nobody else’s', async () => {
  workspace('member', false);
  api.getMeeting.mockResolvedValue(
    meeting({
      status: 'scheduled',
      can: { manage: false, self: true },
      mine: { status: 'pending', notice: null, awaitingCode: false },
    }),
  );
  api.attendance.mockResolvedValue({
    ...ROWS,
    status: 'scheduled',
    rows: null,
    mine: { status: 'pending', notice: null, awaitingCode: false },
  });
  render(<MeetingPage />);
  expect(await screen.findByRole('heading', { name: 'Yoklamam' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Katılamayacağım' })).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Yoklama sayıları' })).toHaveTextContent('Beklenen3');
  expect(screen.queryByText('Kutay Doğan')).not.toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Toplantı komutları' })).not.toBeInTheDocument();
});

it('lets a Leader open a scheduled meeting’s attendance', async () => {
  const user = userEvent.setup();
  workspace('leader', true);
  api.getMeeting.mockResolvedValue(meeting({ status: 'scheduled' }));
  api.attendance.mockResolvedValue({ ...ROWS, status: 'scheduled' });
  api.openAttendance.mockResolvedValue(meeting());
  render(<MeetingPage />);
  await user.click(await screen.findByRole('button', { name: 'Yoklamayı aç' }));
  expect(api.openAttendance).toHaveBeenCalledWith('airlab', 'm1');
});

it('waits for the 15 minutes before the start to offer opening the attendance', async () => {
  workspace('leader', true);
  api.getMeeting.mockResolvedValue(
    meeting({
      status: 'scheduled',
      startsAt: '2099-12-01T15:00:00Z',
      endsAt: '2099-12-01T16:30:00Z',
    }),
  );
  api.attendance.mockResolvedValue({ ...ROWS, status: 'scheduled' });
  render(<MeetingPage />);
  const open = await screen.findByRole('button', { name: 'Yoklamayı aç' });
  expect(open).toBeDisabled();
  expect(open).toHaveAttribute('title', 'Yoklama başlangıçtan en çok 15 dakika önce açılır.');
});

it('lists people whose accounts were erased apart, with nothing to change on them', async () => {
  workspace('leader', true);
  api.getMeeting.mockResolvedValue(meeting({ status: 'closed' }));
  const erased = {
    userId: null,
    firstName: '',
    lastName: '',
    erased: true,
    status: 'absent' as const,
    source: 'close',
    markedAt: '2026-12-01T18:30:00Z',
    notice: null,
  };
  api.attendance.mockResolvedValue({
    ...ROWS,
    status: 'closed',
    counts: { present: 1, late: 0, excused: 0, absent: 2, pending: 0, notices: 0 },
    // Two erased lines with the same status and time: each keeps a row of its own
    rows: [ROWS.rows![0], erased, { ...erased }],
  });
  const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  render(<MeetingPage />);
  expect(await screen.findAllByText('Silinmiş kullanıcı')).toHaveLength(2);
  expect(screen.getAllByRole('button', { name: /eylemler$/ })).toHaveLength(1);
  expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key/);
  errors.mockRestore();
});

it('offers no change of the meeting until the workspace’s summary is read, and says why', async () => {
  const user = userEvent.setup();
  const reload = jest.fn();
  (useTeamWorkspace as jest.Mock).mockReturnValue({
    teamId: 'airlab',
    team: { ...TEAM, role: 'leader' },
    summary: null,
    summaryFailed: true,
    groupPages: true,
    reload,
  });
  api.getMeeting.mockResolvedValue(meeting({ status: 'scheduled' }));
  api.attendance.mockResolvedValue({ ...ROWS, status: 'scheduled' });
  render(<MeetingPage />);
  expect(await screen.findByText('Ekip bilgisi yüklenemedi')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Yeniden dene' }));
  expect(reload).toHaveBeenCalled();
});

it('keeps a manager’s list when core answers no lines', async () => {
  workspace('leader', true);
  api.getMeeting.mockResolvedValue(meeting());
  api.attendance.mockResolvedValue({ ...ROWS, rows: null });
  render(<MeetingPage />);
  expect(await screen.findByText('Beklenen kimse yok')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Yoklamam' })).toBeNull();
});

it('leads to the minutes with a core that keeps them, published or not', async () => {
  workspace('member', false);
  api.getMeeting.mockResolvedValue(meeting({ status: 'closed', can: { self: true } }));
  api.attendance.mockResolvedValue({ ...ROWS, status: 'closed', rows: null });
  api.getMinutes.mockRejectedValue(
    new ProblemError(404, 'Not Found', { code: 'minutes_not_published' }),
  );
  const view = render(<MeetingPage />);
  expect(await screen.findByRole('link', { name: 'Tutanak' })).toHaveAttribute(
    'href',
    '/my-teams/airlab/meetings/m1/minutes',
  );
  view.unmount();
  api.getMinutes.mockResolvedValue(minutes());
  render(<MeetingPage />);
  expect(await screen.findByRole('link', { name: 'Tutanak' })).toBeInTheDocument();
});

it('shows no tabs with a core that has no minutes', async () => {
  workspace('leader', true);
  api.getMeeting.mockResolvedValue(meeting({ status: 'closed' }));
  api.attendance.mockResolvedValue({ ...ROWS, status: 'closed' });
  render(<MeetingPage />);
  expect(await screen.findByText('Var · 17:52')).toBeInTheDocument();
  expect(api.getMinutes).toHaveBeenCalled();
  expect(screen.queryByRole('link', { name: 'Tutanak' })).not.toBeInTheDocument();
});

it.each([
  ['a Leader', { manage: true, self: false }],
  ['a member', { manage: false, self: true }],
] as const)('shows %s a meeting its series dropped as called off', async (_who, can) => {
  workspace(can.manage ? 'leader' : 'member', can.manage);
  const mine = can.self ? { status: 'pending' as const, notice: null, awaitingCode: false } : null;
  api.getMeeting.mockResolvedValue(
    meeting({ status: 'scheduled', archivedAt: '2026-11-30T10:00:00Z', can, mine }),
  );
  api.attendance.mockResolvedValue({ ...ROWS, rows: can.manage ? ROWS.rows : null, mine });
  render(<MeetingPage />);

  expect(await screen.findByText('İptal edildi')).toBeInTheDocument();
  expect(screen.queryByText(/Planlandı/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Yoklama sayıları')).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Yoklamam' })).not.toBeInTheDocument();
  expect(screen.queryByText('Bekleniyor')).not.toBeInTheDocument();
  for (const name of ['Yoklamayı aç', 'Düzenle', 'Bu tarihi iptal et', 'İptali geri al']) {
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  }
});

it('keeps a member’s own line where one was written before the meeting was dropped', async () => {
  workspace('member', false);
  const mine = {
    status: 'present' as const,
    markedAt: '2026-12-01T14:52:00Z',
    notice: null,
    awaitingCode: false,
  };
  api.getMeeting.mockResolvedValue(
    meeting({
      status: 'open',
      archivedAt: '2026-12-01T15:00:00Z',
      can: { manage: false, self: true },
      mine,
    }),
  );
  api.attendance.mockResolvedValue({ ...ROWS, rows: null, mine });
  render(<MeetingPage />);
  expect(await screen.findByRole('heading', { name: 'Yoklamam' })).toBeInTheDocument();
  expect(screen.getByText('İptal edildi')).toBeInTheDocument();
  expect(screen.getByText(/^Var/)).toBeInTheDocument();
});

it('lets a Leader take a cancellation back', async () => {
  workspace('leader', true);
  api.getMeeting.mockResolvedValue(meeting({ status: 'cancelled' }));
  api.attendance.mockResolvedValue(ROWS);
  render(<MeetingPage />);
  expect(await screen.findByRole('button', { name: 'İptali geri al' })).toBeInTheDocument();
});
