import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import MyWorkPage from '@/app/(authorized)/my-work/page';
import { ProblemError } from '@/lib/api/core';
import { workspacesApi, type MyWork, type WorkMeeting } from '@/lib/api/workspaces';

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
});

afterEach(() => jest.useRealTimers());

it('lists the meetings with the one code field in the open one, and the rate per Team', async () => {
  render(<MyWorkPage />);
  expect(await screen.findByRole('heading', { name: 'Benim işlerim' })).toBeInTheDocument();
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
  expect(screen.getByText(/Sağlık bilgisi yazma/)).toBeInTheDocument();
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

it('says the workspace is off when core answers 404', async () => {
  api.myWork.mockRejectedValue(new ProblemError(404, 'Not Found'));
  render(<MyWorkPage />);
  expect(await screen.findByText('Ekip çalışma alanı kapalı')).toBeInTheDocument();
});
