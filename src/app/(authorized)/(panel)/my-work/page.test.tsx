import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import MyWorkPage from '@/app/(authorized)/(panel)/my-work/page';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { seasonsApi } from '@/lib/api/seasons';
import { workspacesApi, type MyWork, type WorkMeeting } from '@/lib/api/workspaces';
import { notice } from '@/test/team-notices';

const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn() }),
}));
jest.mock('@/lib/api/seasons', () => ({ seasonsApi: { list: jest.fn() } }));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));

const OFF = { workspace: { mode: 'off', teams: [], clubOverview: false } };
const ON = {
  workspace: {
    mode: 'pilot',
    teams: [{ id: 'airlab', code: 'AIRLAB', path: '/UYELER/ARGE/AIRLAB', role: 'member' }],
    clubOverview: false,
  },
};
/** core's capabilities: the menu's kept answer (`get()`) and a fresh read (`get(true)`). */
function capabilities(menu: object, fresh: object) {
  (capabilitiesApi.get as jest.Mock).mockImplementation((isFresh?: boolean) =>
    Promise.resolve(isFresh ? fresh : menu),
  );
}

jest.mock('@/lib/api/workspaces', () => ({
  ...jest.requireActual('@/lib/api/workspaces'),
  workspacesApi: {
    myWork: jest.fn(),
    checkIn: jest.fn(),
    putNotice: jest.fn(),
    deleteNotice: jest.fn(),
  },
}));

const api = workspacesApi as jest.Mocked<typeof workspacesApi>;
const AIRLAB = {
  id: 'airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'AIR LAB' },
};
const ARTLAB = { id: 'artlab', code: 'ARTLAB', path: '/UYELER/SOSYAL/ARTLAB' };

function meeting(over: Partial<WorkMeeting>): WorkMeeting {
  return {
    id: 'm1',
    teamId: 'airlab',
    seriesId: 's1',
    seasonId: 'season',
    title: 'Haftalık toplantı',
    startsAt: '2026-12-02T15:00:00Z',
    endsAt: '2026-12-02T16:30:00Z',
    durationMinutes: 90,
    location: 'B-201',
    onlineUrl: '',
    agenda: '',
    status: 'open',
    lateAfterMinutes: 10,
    leadersIncluded: true,
    detached: false,
    scope: [],
    can: { manage: false, self: true },
    mine: { status: 'pending', notice: null, awaitingCode: true },
    team: AIRLAB,
    ...over,
  };
}

const WORK: MyWork = {
  teams: [
    { ...AIRLAB, role: 'member' },
    { ...ARTLAB, role: 'member' },
  ],
  meetings: [
    meeting({}),
    meeting({
      id: 'm2',
      teamId: 'artlab',
      title: 'Tasarım toplantısı',
      startsAt: '2026-12-04T16:00:00Z',
      endsAt: '2026-12-04T17:00:00Z',
      status: 'scheduled',
      mine: { status: 'pending', notice: null, awaitingCode: false },
      team: ARTLAB,
    }),
  ],
  attendanceRates: [
    {
      teamId: 'airlab',
      seasonId: 'season',
      present: 11,
      late: 1,
      excused: 1,
      absent: 2,
      rate: 12 / 14,
    },
  ],
};

beforeEach(() => {
  jest.useFakeTimers({
    now: new Date('2026-12-02T15:03:00Z'),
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
  api.myWork.mockResolvedValue(WORK);
  (seasonsApi.list as jest.Mock).mockResolvedValue([]);
  capabilities(ON, ON);
});

afterEach(() => jest.useRealTimers());

it('lists the meetings with the one code field in the open one, and the rate per Team', async () => {
  render(<MyWorkPage />);
  expect(await screen.findByRole('heading', { name: 'İşlerim' })).toBeInTheDocument();
  expect(screen.getAllByRole('textbox', { name: 'Yoklama kodu' })).toHaveLength(1);
  expect(screen.getByText(/Yoklama açık/)).toHaveTextContent('Yoklama açık · 18:00–19:30');
  expect(screen.getByRole('link', { name: 'Tasarım toplantısı' })).toHaveAttribute(
    'href',
    '/my-teams/artlab/meetings/m2',
  );
  expect(screen.getByText('AIR LAB · 12 / 14 toplantı')).toBeInTheDocument();
  expect(screen.getByText('Kapanmış toplantı yok')).toBeInTheDocument();
});

it('sends the code typed from the screen and shows "Var" with the time', async () => {
  const user = userEvent.setup();
  api.checkIn.mockResolvedValue({
    meeting: { id: 'm1', title: 'Haftalık toplantı', startsAt: '', endsAt: '', team: AIRLAB },
    status: 'present',
    markedAt: '2026-12-02T15:04:00Z',
    already: false,
  });
  render(<MyWorkPage />);
  await user.type(await screen.findByRole('textbox', { name: 'Yoklama kodu' }), '482 913');
  await user.click(screen.getByRole('button', { name: 'Katıldım' }));
  expect(api.checkIn).toHaveBeenCalledWith({ code: '482913', via: 'code' });
  expect(await screen.findByText('Var · 18:04')).toBeInTheDocument();
  await waitFor(() => expect(api.myWork).toHaveBeenCalledTimes(2));
});

it('says what is wrong with a code, without asking core for a short one', async () => {
  const user = userEvent.setup();
  api.checkIn.mockRejectedValue(new ProblemError(422, 'x', { code: 'code_expired' }));
  render(<MyWorkPage />);
  const field = await screen.findByRole('textbox', { name: 'Yoklama kodu' });
  await user.type(field, '4829');
  await user.click(screen.getByRole('button', { name: 'Katıldım' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Ekrandaki 6 haneli kodu yaz.');
  expect(api.checkIn).not.toHaveBeenCalled();

  await user.type(field, '13');
  await user.click(screen.getByRole('button', { name: 'Katıldım' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Kodun süresi geçti. Ekrandaki yeni kodu yaz.',
  );
});

it('lets the member pick the meeting when the code is open at two', async () => {
  const user = userEvent.setup();
  const options = [
    { id: 'm1', title: 'Haftalık toplantı', startsAt: '', endsAt: '', team: AIRLAB },
    { id: 'm9', title: 'CV okuma', startsAt: '', endsAt: '', team: AIRLAB },
  ];
  api.checkIn
    .mockRejectedValueOnce(new ProblemError(409, 'x', { code: 'ambiguous', fields: { options } }))
    .mockResolvedValueOnce({
      meeting: options[1],
      status: 'late',
      markedAt: '2026-12-02T15:14:00Z',
      already: false,
    });
  render(<MyWorkPage />);
  await user.type(await screen.findByRole('textbox', { name: 'Yoklama kodu' }), '482913');
  await user.click(screen.getByRole('button', { name: 'Katıldım' }));
  await user.click(await screen.findByRole('button', { name: 'AIR LAB · CV okuma' }));
  expect(api.checkIn).toHaveBeenLastCalledWith({ code: '482913', via: 'code', meetingId: 'm9' });
  expect(await screen.findByText('Geç · 18:14')).toBeInTheDocument();
});

it('tells the member to wait after five wrong codes', async () => {
  const user = userEvent.setup();
  api.checkIn.mockRejectedValue(
    new ProblemError(429, 'x', { code: 'rate_limited', fields: { retryAfterSeconds: 120 } }),
  );
  render(<MyWorkPage />);
  await user.type(await screen.findByRole('textbox', { name: 'Yoklama kodu' }), '000000');
  await user.click(screen.getByRole('button', { name: 'Katıldım' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Çok fazla yanlış kod. 2 dakika sonra yeniden dene.',
  );
});

it('sends "Katılamayacağım" with a short note, warning against health details', async () => {
  const user = userEvent.setup();
  api.putNotice.mockResolvedValue({ note: 'Sınavım var', at: '' });
  render(<MyWorkPage />);
  await user.click(await screen.findByRole('button', { name: 'Katılamayacağım' }));
  expect(screen.getByRole('textbox', { name: 'Kısa not' })).toHaveAccessibleDescription(
    /Sağlık bilgisi yazma/,
  );
  await user.type(screen.getByRole('textbox', { name: 'Kısa not' }), 'Sınavım var');
  await user.click(screen.getByRole('button', { name: 'Bildir' }));
  expect(api.putNotice).toHaveBeenCalledWith('artlab', 'm2', 'Sınavım var');
});

it('keeps the code field when no meeting awaits a code yet', async () => {
  api.myWork.mockResolvedValue({
    ...WORK,
    meetings: [
      meeting({
        status: 'scheduled',
        mine: { status: 'pending', notice: null, awaitingCode: false },
      }),
    ],
  });
  render(<MyWorkPage />);
  expect(await screen.findByRole('textbox', { name: 'Yoklama kodu' })).toBeInTheDocument();
});

it('leaves for the panel’s home when the workspace is off (core 404)', async () => {
  api.myWork.mockRejectedValue(new ProblemError(404, 'Not Found'));
  capabilities(OFF, OFF);
  render(<MyWorkPage />);
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/dashboard'));
  expect(screen.queryByRole('heading', { name: 'İşlerim' })).not.toBeInTheDocument();
});

it('shows the rate of the active Season when core lists several, in no order of time', async () => {
  api.myWork.mockResolvedValue({
    ...WORK,
    meetings: [],
    attendanceRates: [
      { teamId: 'airlab', seasonId: 'now', present: 6, late: 0, excused: 0, absent: 4, rate: 0.6 },
      { teamId: 'airlab', seasonId: 'old', present: 9, late: 0, excused: 0, absent: 1, rate: 0.9 },
    ],
  });
  (seasonsApi.list as jest.Mock).mockResolvedValue([
    { id: 'old', name: '2025-2026', active: false, startDate: '2025-09-15T00:00:00Z' },
    { id: 'now', name: '2026-2027', active: true, startDate: '2026-09-14T00:00:00Z' },
  ]);
  render(<MyWorkPage />);
  expect(await screen.findByText('AIR LAB · 6 / 10 toplantı')).toBeInTheDocument();
});

it('stays and says the workspace is closed while core still names a Team', async () => {
  api.myWork.mockRejectedValue(new ProblemError(404, 'Not Found'));
  capabilities(ON, ON);
  render(<MyWorkPage />);
  expect(await screen.findByText('Ekip çalışma alanı kapalı')).toBeInTheDocument();
  expect(capabilitiesApi.get).toHaveBeenCalledWith(true);
  expect(mockReplace).not.toHaveBeenCalled();
});

it('stays while the menu’s kept answer still names a Team, so Özet does not send back here', async () => {
  // The switch just went off: core says so, the menu's answer (up to five minutes) not yet
  api.myWork.mockRejectedValue(new ProblemError(404, 'Not Found'));
  capabilities(ON, OFF);
  render(<MyWorkPage />);
  expect(await screen.findByText('Ekip çalışma alanı kapalı')).toBeInTheDocument();
  expect(mockReplace).not.toHaveBeenCalled();
  expect(api.myWork).toHaveBeenCalledTimes(1);
});

it('lists the open tasks by the person’s own due, each with where it stands', async () => {
  const assignment = (over: object) => ({
    id: 'a',
    taskId: 't',
    userId: 'me',
    status: 'assigned' as const,
    state: 'assigned' as const,
    dueAt: '2026-12-03T20:59:00Z',
    extendedDueAt: null,
    closeAt: null,
    outOfScope: false,
    submittedAt: null,
    late: false,
    versions: 0,
    score: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: '',
    updatedAt: '',
    canSubmit: true,
    ...over,
  });
  api.myWork.mockResolvedValue({
    ...WORK,
    tasks: [
      {
        id: 't10',
        title: 'Hafta 10: RNN',
        dueAt: '2026-12-03T20:59:00Z',
        closeAt: null,
        submissionType: 'file',
        maxScore: 10,
        team: AIRLAB,
        assignment: assignment({}),
      },
      {
        id: 't9',
        title: 'Hafta 9: CNN',
        dueAt: '2026-11-28T20:59:00Z',
        closeAt: null,
        submissionType: 'file',
        maxScore: 10,
        team: AIRLAB,
        assignment: assignment({
          status: 'returned',
          state: 'returned',
          dueAt: '2026-12-05T20:59:00Z',
        }),
      },
    ],
  });
  render(<MyWorkPage />);
  expect(await screen.findByRole('heading', { name: 'Görevlerim' })).toBeInTheDocument();
  const rnn = screen.getByRole('link', { name: /Hafta 10: RNN/ });
  expect(rnn).toHaveAttribute('href', '/my-teams/airlab/tasks/t10');
  expect(rnn).toHaveTextContent('AIR LAB · son tarih Yarın 23:59');
  expect(rnn).toHaveTextContent('Atandı');
  // The person's own due (their extension), not the task's
  expect(screen.getByRole('link', { name: /Hafta 9: CNN/ })).toHaveTextContent(
    'son tarih 5 Aralık 23:59',
  );
  expect(screen.getByText('Düzeltme istendi')).toBeInTheDocument();
});

it('shows no task card for a core that does not answer tasks yet', async () => {
  render(<MyWorkPage />);
  expect(await screen.findByRole('heading', { name: 'İşlerim' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Görevlerim' })).not.toBeInTheDocument();
});

describe('Açık oylamalar', () => {
  const poll = {
    id: 'p1',
    title: 'Sıradaki proje',
    kind: 'ideas' as const,
    closesAt: '2026-12-08T18:00:00Z',
    voted: true,
    team: AIRLAB,
  };

  it('lists the open polls, the ones still to vote in first', async () => {
    api.myWork.mockResolvedValue({
      ...WORK,
      polls: [poll, { ...poll, id: 'p2', title: 'Tişört rengi', voted: false, team: ARTLAB }],
    });
    render(<MyWorkPage />);
    const links = await screen.findAllByRole('link', { name: /kapanış/ });
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/my-teams/artlab/polls/p2',
      '/my-teams/airlab/polls/p1',
    ]);
    expect(links[0]).toHaveTextContent('Oy bekliyor');
    expect(links[1]).toHaveTextContent('Oy verdin');
  });

  it('is not there with a core before polls', async () => {
    api.myWork.mockResolvedValue(WORK);
    render(<MyWorkPage />);
    expect(await screen.findByText('Devam oranım')).toBeInTheDocument();
    expect(screen.queryByText('Açık oylamalar')).not.toBeInTheDocument();
  });
});

it('has the last notices, their HTML as text, and no card without one', async () => {
  const user = userEvent.setup();
  const row = (id: string, body: string, over = {}) => ({
    ...notice({ id, body, ...over }),
    team: AIRLAB,
  });
  api.myWork.mockResolvedValue({
    ...WORK,
    notices: [
      row('n1', '<img src=x onerror="alert(1)"> [a](javascript:alert(1))', { pinned: true }),
      row('n2', 'İkinci'),
      row('n3', 'Üçüncü'),
      row('n4', 'Dördüncü'),
    ],
  });
  const { container, unmount } = render(<MyWorkPage />);
  const list = await screen.findByRole('list', { name: 'Notlar' });
  const rows = within(list).getAllByRole('listitem');
  expect(rows).toHaveLength(3);
  expect(rows[0]).toHaveTextContent('Sabit');
  expect(rows[0]).toHaveTextContent('onerror="alert(1)"');
  expect(container.querySelector('img, a[href^="javascript:"]')).toBeNull();
  expect(within(rows[0]).getByRole('link', { name: 'AIR LAB' })).toHaveAttribute(
    'href',
    '/my-teams/airlab',
  );
  await user.click(screen.getByRole('button', { name: 'Hepsini göster (4)' }));
  expect(screen.getByText('Dördüncü')).toBeInTheDocument();
  unmount();

  api.myWork.mockResolvedValue({ ...WORK, notices: [] });
  render(<MyWorkPage />);
  await screen.findByRole('heading', { name: 'Toplantılar' });
  expect(screen.queryByRole('heading', { name: 'Notlar' })).not.toBeInTheDocument();
});
