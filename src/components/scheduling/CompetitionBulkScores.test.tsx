import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { ProblemError } from '@/lib/api/core';
import { competitionsApi } from '@/lib/api/competitions';
import { pickCommand } from '@/test/competition-menu';

jest.mock('@/lib/api/competition-awards', () => ({
  ...jest.requireActual('@/lib/api/competition-awards'),
  awardsApi: {
    list: () => Promise.resolve([]),
    certificates: () => Promise.resolve({ awards: [], batches: [], certificates: [] }),
  },
}));
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  // Few enough to draw one more
  SCORES_MAX: 4,
  competitionsApi: {
    listByEvent: jest.fn(),
    get: jest.fn(),
    leaderboard: jest.fn(),
    entrants: jest.fn(),
    addArrivals: jest.fn(),
    scoreMany: jest.fn(),
  },
}));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;

const competition = {
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'GECEKODU',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'individual',
  status: 'running' as const,
  stages: [],
  createdAt: '',
  updatedAt: '',
};
const row = (entrantId: string, displayName: string, score: number | null = null) => ({
  rank: score === null ? null : 1,
  entrantId,
  displayName,
  score,
  entryId: score === null ? null : `x-${entrantId}`,
});
const ADA = row('n1', 'Ada Lovelace', 50);
const GRACE = row('n2', 'Grace Hopper');
const KEN = row('n3', 'Ken Thompson');
const LINUS = row('n4', 'Linus Torvalds');
const boardOf = (...rows: ReturnType<typeof row>[]) => ({
  competitionId: 'c1',
  stageId: 'st1',
  strategy: 'manual',
  rows,
});
const refused = (status: number, errors: unknown[]) =>
  new ProblemError(status, 'Refused', { fields: { errors } });

beforeEach(() => {
  jest.resetAllMocks();
  window.history.replaceState(null, '', '/events/e1/competition');
  api.listByEvent.mockResolvedValue([competition]);
  api.leaderboard.mockResolvedValue(boardOf(ADA, GRACE, KEN, LINUS));
  api.entrants.mockResolvedValue([]);
});

describe('adding who came', () => {
  const ask = async (user: UserEvent) => {
    await user.click(await screen.findByRole('button', { name: 'Gelenleri ekle…' }));
    return screen.findByRole('alertdialog', { name: 'Gelenlerin hepsi yarışmaya eklensin mi?' });
  };

  it('adds them by one request, says how many, and reads the ranking again', async () => {
    api.addArrivals.mockResolvedValue({ added: [{}, {}] as never, skipped: 3 });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const question = await ask(user);
    expect(question).not.toHaveTextContent('takıma');
    expect(question).not.toHaveTextContent('Toplu geri alınmaz');
    await user.click(within(question).getByRole('button', { name: 'Gelenleri ekle' }));
    expect(await screen.findByText('2 kişi eklendi')).toBeInTheDocument();
    expect(
      screen.getByText('3 kayıt atlandı: zaten yarışmaya eklenmiş ya da hesabı silinmiş.'),
    ).toBeInTheDocument();
    expect(api.addArrivals).toHaveBeenCalledTimes(1);
    expect(api.addArrivals).toHaveBeenCalledWith('c1', 'checked_in');
    expect(api.leaderboard).toHaveBeenCalledTimes(2);
  });

  it('adds every registration from the menu, and says when nobody was left', async () => {
    api.addArrivals.mockResolvedValue({ added: [], skipped: 4 });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByText('Grace Hopper');
    await pickCommand(user, 'Kayıtlıların hepsini ekle…');
    const question = await screen.findByRole('alertdialog');
    expect(question).toHaveTextContent('Toplu geri alınmaz');
    await user.click(within(question).getByRole('button', { name: 'Kayıtlıları ekle' }));
    expect(await screen.findByText('Eklenecek yeni kişi yok')).toBeInTheDocument();
    expect(api.addArrivals).toHaveBeenCalledWith('c1', 'all');
  });

  it('keeps the question open when it was refused or not answered', async () => {
    api.addArrivals
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new ProblemError(409, 'Conflict', { code: 'competition_status' }));
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const question = await ask(user);
    const add = within(question).getByRole('button', { name: 'Gelenleri ekle' });
    await user.click(add);
    expect(await within(question).findByRole('alert')).toHaveTextContent('Yanıt gelmedi');
    // They may have been added all the same: the ranking behind the question shows it
    expect(api.leaderboard).toHaveBeenCalledTimes(2);
    await user.click(add);
    await waitFor(() =>
      expect(within(question).getByRole('alert')).toHaveTextContent('Yarışmanın durumu'),
    );
    expect(api.leaderboard).toHaveBeenCalledTimes(3);
  });

  it('says it may be missing over a core without the route', async () => {
    api.addArrivals.mockRejectedValue(new ProblemError(404, 'Not Found'));
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const question = await ask(user);
    await user.click(within(question).getByRole('button', { name: 'Gelenleri ekle' }));
    expect(await within(question).findByRole('alert')).toHaveTextContent(
      'Yarışma arşivlenmiş ya da bu işlem henüz sunucuda yok; sayfayı yenile.',
    );
  });

  it('is there where people enter, for who manages it, until it is over', async () => {
    const offered = async (change: object, canManage = true) => {
      api.listByEvent.mockResolvedValue([{ ...competition, ...change }]);
      const { unmount } = render(<CompetitionBoard eventId="e1" canManage={canManage} />);
      await screen.findByText('Grace Hopper');
      const found = screen.queryByRole('button', { name: 'Gelenleri ekle…' }) !== null;
      unmount();
      return found;
    };
    expect(await offered({})).toBe(true);
    expect(await offered({ entrantMode: 'team' })).toBe(false);
    expect(await offered({ status: 'closed' })).toBe(false);
    expect(await offered({}, false)).toBe(false);
  });

  it('is in the menu where questions score, whose line is full', async () => {
    const stage = { id: 'st1', position: 1, strategy: 'problems', config: {}, configVersion: 1 };
    const can = { publish: true, attachSeries: true, assignStaff: true, archive: true };
    api.listByEvent.mockResolvedValue([{ ...competition, stages: [stage], can }]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByText('Grace Hopper');
    expect(screen.queryByRole('button', { name: 'Gelenleri ekle…' })).not.toBeInTheDocument();
    await pickCommand(user, 'Gelenleri ekle…');
    expect(await screen.findByRole('alertdialog')).toBeVisible();
  });

  it('is in the menu where teams enter too, and says who enters alone joins none later', async () => {
    api.listByEvent.mockResolvedValue([{ ...competition, entrantMode: 'both' }]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByText('Grace Hopper');
    expect(screen.queryByRole('button', { name: 'Gelenleri ekle…' })).not.toBeInTheDocument();
    await pickCommand(user, 'Gelenleri ekle…');
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('sonradan takıma alınamaz');
  });
});

describe('one score for everyone without one', () => {
  const open = async (user: UserEvent) => {
    await user.click(await screen.findByRole('button', { name: 'Puansızlara puan ver' }));
    return screen.findByRole('dialog', { name: 'Puansızlara puan ver' });
  };

  it('writes a preset for those left picked, by one request', async () => {
    api.listByEvent.mockResolvedValue([{ ...competition, scorePresets: [30, 62.5] }]);
    api.scoreMany.mockResolvedValue([]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const drawer = await open(user);
    expect(within(drawer).queryByText('Ada Lovelace')).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: '62,5' }));
    expect(within(drawer).getByLabelText('Puan')).toHaveValue('62,5');
    await user.click(within(drawer).getByRole('checkbox', { name: 'Ken Thompson' }));
    api.leaderboard.mockResolvedValue(boardOf(ADA));
    await user.click(within(drawer).getByRole('button', { name: '2 kişiye yaz' }));
    expect(await screen.findByText('2 kişiye 62,5 puan yazıldı')).toBeInTheDocument();
    expect(api.scoreMany).toHaveBeenCalledTimes(1);
    expect(api.scoreMany).toHaveBeenCalledWith(
      'c1',
      [
        { entrantId: 'n2', points: 62.5 },
        { entrantId: 'n4', points: 62.5 },
      ],
      expect.any(String),
    );
    // Everyone has a score now: nothing more to give
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Puansızlara puan ver' }),
      ).not.toBeInTheDocument(),
    );
    expect(document.body).not.toHaveFocus();
  });

  it('asks for the points before it sends anything', async () => {
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const drawer = await open(user);
    const save = within(drawer).getByRole('button', { name: '3 kişiye yaz' });
    await user.click(save);
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Puan gerekli.');
    const points = within(drawer).getByLabelText('Puan');
    expect(points).toBeInvalid();
    expect(points).toHaveAccessibleDescription('Puan gerekli.');
    await user.type(points, '1.250');
    expect(points).toBeValid();
    expect(within(drawer).queryByRole('alert')).not.toBeInTheDocument();
    await user.click(save);
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Binlikse 1250');
    expect(points).toBeInvalid();
    await user.click(within(drawer).getByRole('button', { name: 'Seçimi kaldır' }));
    expect(within(drawer).getByRole('button', { name: 'Kişi seç' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(api.scoreMany).not.toHaveBeenCalled();
  });

  it('says on their row whom core refused, and writes the rest on the next press', async () => {
    api.scoreMany.mockRejectedValueOnce(
      refused(403, [
        { index: 0, code: 'own_entrant' },
        { index: 2, code: 'score_changed', current: { id: 'x9', points: 40 } },
      ]),
    );
    api.scoreMany.mockResolvedValueOnce([]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const drawer = await open(user);
    await user.type(within(drawer).getByLabelText('Puan'), '30');
    api.leaderboard.mockResolvedValue(boardOf(ADA, row('n4', 'Linus Torvalds', 40), GRACE, KEN));
    await user.click(within(drawer).getByRole('button', { name: '3 kişiye yaz' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('Hiç puan yazılmadı.');
    // The points were not at fault
    expect(within(drawer).getByLabelText('Puan')).toBeValid();
    const grace = within(drawer).getByRole('checkbox', { name: 'Grace Hopper' });
    expect(grace).not.toBeChecked();
    expect(grace).toHaveAccessibleDescription(/Kendi puanını yazamazsın/);
    // Scored by somebody else meanwhile: shown with why, not to be picked
    const linus = within(drawer).getByRole('checkbox', { name: 'Linus Torvalds' });
    expect(linus).toBeDisabled();
    expect(linus).toHaveAccessibleDescription('Bu arada 40 puan yazılmış.');
    await user.click(within(drawer).getByRole('button', { name: '1 kişiye yaz' }));
    expect(await screen.findByText('1 kişiye 30 puan yazıldı')).toBeInTheDocument();
    expect(api.scoreMany.mock.calls[1][1]).toEqual([{ entrantId: 'n3', points: 30 }]);
    expect(api.scoreMany.mock.calls[1][2]).not.toBe(api.scoreMany.mock.calls[0][2]);
  });

  it('goes again with its key when its answer was lost', async () => {
    api.scoreMany.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce([]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const drawer = await open(user);
    await user.type(within(drawer).getByLabelText('Puan'), '30{Enter}');
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('Yanıt gelmedi');
    await user.click(within(drawer).getByRole('button', { name: '3 kişiye yaz' }));
    await waitFor(() => expect(api.scoreMany).toHaveBeenCalledTimes(2));
    const [first, second] = api.scoreMany.mock.calls;
    expect(second).toEqual(first);
  });

  it('takes back what it said of a write that failed after it was closed, once one is written', async () => {
    let fail: (err: unknown) => void = () => undefined;
    api.scoreMany.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    api.scoreMany.mockResolvedValueOnce([]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.type(within(await open(user)).getByLabelText('Puan'), '30{Enter}');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fail(refused(403, [{ index: 0, code: 'own_entrant' }]));
    expect(await screen.findByRole('alert')).toHaveTextContent('Toplu puan yazılmadı. Grace');
    const drawer = await open(user);
    await user.click(within(drawer).getByRole('checkbox', { name: 'Grace Hopper' }));
    await user.type(within(drawer).getByLabelText('Puan'), '30{Enter}');
    expect(await screen.findByText('2 kişiye 30 puan yazıldı')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/Toplu puan yazılmadı/)).not.toBeInTheDocument());
  });

  it('stays open with why when the competition was cancelled meanwhile, then leaves the keyboard on the page', async () => {
    const kept = { ...competition, publicResults: false };
    api.listByEvent.mockResolvedValue([kept]);
    api.get.mockResolvedValue({ ...kept, status: 'cancelled' });
    api.scoreMany.mockRejectedValue(
      new ProblemError(409, 'Conflict', { code: 'competition_status' }),
    );
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const drawer = await open(user);
    await user.type(within(drawer).getByLabelText('Puan'), '30{Enter}');
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('Yarışmanın durumu');
    expect(drawer).toContainElement(document.activeElement as HTMLElement);
    await user.clear(within(drawer).getByLabelText('Puan'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Puansızlara puan ver' })).not.toBeInTheDocument();
    await waitFor(() => expect(document.body).not.toHaveFocus());
    expect(document.activeElement).toContainElement(screen.getByText('Sıralama'));
  });

  it('picks as many as one request takes, and says so when there are more', async () => {
    const many = Array.from({ length: 5 }, (_, n) => row(`m${n}`, `Kişi ${n + 1}`));
    api.leaderboard.mockResolvedValue(boardOf(...many));
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const drawer = await open(user);
    expect(within(drawer).getByText(/5 puansız kişi, 4 seçili/)).toHaveTextContent(
      '5 puansız kişi, 4 seçili. Bir seferde en çok 4 kişiye yazılır.',
    );
    await user.click(within(drawer).getByRole('checkbox', { name: 'Kişi 5' }));
    await user.type(within(drawer).getByLabelText('Puan'), '30{Enter}');
    expect(within(drawer).getByRole('alert')).toHaveTextContent('seçimi azalt');
    expect(within(drawer).getByLabelText('Puan')).toBeValid();
    expect(api.scoreMany).not.toHaveBeenCalled();
  });

  it.each([
    [
      new ProblemError(404, 'Not Found'),
      'Yarışma arşivlenmiş ya da bu işlem henüz sunucuda yok; sayfayı yenile.',
    ],
    [new ProblemError(409, 'Conflict', { code: 'competition_status' }), 'Yarışmanın durumu'],
    [
      new ProblemError(400, 'Bad Request', {
        code: 'competition_invalid',
        fields: { reason: 'stage_not_manual' },
      }),
      'elle puan yazılmaz',
    ],
  ])('keeps the points and the picks over a refusal of the whole: %s', async (err, text) => {
    api.scoreMany.mockRejectedValue(err);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const drawer = await open(user);
    await user.type(within(drawer).getByLabelText('Puan'), '30{Enter}');
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(text);
    expect(within(drawer).getByLabelText('Puan')).toHaveValue('30');
    expect(within(drawer).getByRole('button', { name: '3 kişiye yaz' })).toBeEnabled();
  });

  it.each([
    ['draft', {}],
    ['closed', {}],
    [
      'closed',
      { latestResult: { version: 1, publishedAt: '2026-10-02T19:00:00Z' }, publicResults: true },
    ],
  ])('is there in every status that takes a score: %s %j', async (status, change) => {
    api.listByEvent.mockResolvedValue([{ ...competition, status, ...change } as never]);
    render(<CompetitionBoard eventId="e1" canManage />);
    expect(await screen.findByRole('button', { name: 'Puansızlara puan ver' })).toBeEnabled();
  });

  it('is not there for who only reads, or in a cancelled competition', async () => {
    const { unmount } = render(<CompetitionBoard eventId="e1" />);
    await screen.findByText('Grace Hopper');
    expect(screen.queryByRole('button', { name: 'Puansızlara puan ver' })).not.toBeInTheDocument();
    unmount();
    api.listByEvent.mockResolvedValue([{ ...competition, status: 'cancelled' }]);
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByText('Grace Hopper');
    expect(screen.queryByRole('button', { name: 'Puansızlara puan ver' })).not.toBeInTheDocument();
  });
});
