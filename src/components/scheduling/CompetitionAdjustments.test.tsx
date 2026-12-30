import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { ProblemError } from '@/lib/api/core';
import { competitionsApi, type Adjustment, type Entrant } from '@/lib/api/competitions';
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
  competitionsApi: {
    listByEvent: jest.fn(),
    move: jest.fn(),
    revoke: jest.fn(),
    score: jest.fn(),
    entries: jest.fn(),
    entrants: jest.fn(),
    adjustments: jest.fn(),
    adjust: jest.fn(),
    revokeAdjustment: jest.fn(),
    history: jest.fn(),
    leaderboard: jest.fn(),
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

const row = (
  entrantId: string,
  displayName: string,
  rank: number | null,
  rawScore: number | null,
  adjustments?: number,
) => ({
  entrantId,
  displayName,
  rank,
  rawScore,
  score: rawScore === null ? null : rawScore + (adjustments ?? 0),
  ...(adjustments === undefined ? {} : { adjustments }),
  entryId: rawScore === null ? null : `x-${entrantId}`,
});

const ADA = row('n1', 'Ada Lovelace', 1, 60, -10);
const LINUS = row('n2', 'Linus Torvalds', 1, 50);
const KEN = row('n3', 'Ken Thompson', 1, 50);
const GRACE = row('n4', 'Grace Hopper', null, null, -5);

const boardOf = (...rows: ReturnType<typeof row>[]) => ({
  competitionId: 'c1',
  stageId: 'st1',
  strategy: 'manual',
  rows,
});

const late: Adjustment = {
  id: 'a1',
  entrantId: 'n1',
  kind: 'penalty',
  points: 10,
  reason: 'Geç teslim',
  recordedAt: '2026-12-22T10:00:00Z',
};
const withdrawn: Entrant = {
  id: 'n9',
  competitionId: 'c1',
  status: 'withdrawn',
  displayName: 'Dennis Ritchie',
  members: [],
  createdAt: '',
};

const problem = (code: string, fields = {}) => new ProblemError(409, 'Conflict', { code, fields });

async function open(user: ReturnType<typeof userEvent.setup>, who: string, item: string) {
  await user.click(await screen.findByRole('button', { name: `${who}: eylemler` }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
  return screen.findByRole('dialog', { name: new RegExp(`^${who}: `) });
}

describe('corrections of a competition', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/events/e1/competition');
    api.listByEvent.mockResolvedValue([competition]);
    api.leaderboard.mockResolvedValue(boardOf(ADA, LINUS, KEN, GRACE));
    api.adjustments.mockReset().mockResolvedValue([late]);
    api.adjust.mockReset().mockResolvedValue({ ...late, id: 'a2' });
    api.entries.mockResolvedValue([]);
    api.entrants.mockResolvedValue([withdrawn]);
    api.history.mockResolvedValue([]);
  });

  describe('the score cell', () => {
    it('shows the raw score, with the penalty and the total under it', async () => {
      render(<CompetitionBoard eventId="e1" canManage />);
      const cell = await screen.findByLabelText('Ada Lovelace: puan');
      expect(cell).toHaveValue('60');
      expect(cell).toHaveAccessibleDescription('Düzeltme −10 · toplam 50');
      expect(screen.getByLabelText('Linus Torvalds: puan')).not.toHaveAccessibleDescription();
      expect(screen.getByLabelText('Grace Hopper: puan')).toHaveAccessibleDescription(
        'Düzeltme −5 · puan yazılınca',
      );
    });

    it('writes nothing when it is entered and left', async () => {
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await user.click(await screen.findByLabelText('Ada Lovelace: puan'));
      await user.keyboard('{Enter}');
      await user.tab();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(api.score).not.toHaveBeenCalled();
    });

    it('corrects the raw score, and says so in the question', async () => {
      api.score.mockResolvedValue({ id: 'x2', entrantId: 'n1', points: 55, recordedAt: '' });
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const cell = await screen.findByLabelText('Ada Lovelace: puan');
      await user.clear(cell);
      await user.type(cell, '55{Enter}');
      const dialog = await screen.findByRole('alertdialog', {
        name: 'Ada Lovelace: puan 60 → 55',
      });
      await user.type(within(dialog).getByLabelText('Neden'), 'Jüri düzeltti');
      await user.click(within(dialog).getByRole('button', { name: 'Puanı düzelt' }));
      await waitFor(() =>
        expect(api.score).toHaveBeenCalledWith('c1', {
          entrantId: 'n1',
          points: 55,
          replacesId: 'x-n1',
          reason: 'Jüri düzeltti',
        }),
      );
    });

    it('names the raw score in the question that takes it back', async () => {
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await user.click(await screen.findByRole('button', { name: 'Ada Lovelace: eylemler' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Puanı geri al…' }));
      expect(
        await screen.findByRole('alertdialog', {
          name: 'Ada Lovelace: 60 puan geri alınsın mı?',
        }),
      ).toBeInTheDocument();
    });
  });

  describe('a penalty or a bonus', () => {
    it('is written with its reason, above what the person already has', async () => {
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const drawer = await open(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
      expect(await within(drawer).findByText('Ceza −10')).toBeInTheDocument();
      expect(within(drawer).getByText(/Geç teslim/)).toBeInTheDocument();
      expect(within(drawer).getByLabelText('Neden')).toHaveAccessibleDescription(
        'Sağlık bilgisi yazma. Neden geçmişte kalır, silinmez.',
      );
      await user.click(within(drawer).getByRole('button', { name: 'Cezayı yaz' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent('Puan sıfırdan büyük');
      await user.type(within(drawer).getByLabelText('Puan'), '1.250');
      await user.click(within(drawer).getByRole('button', { name: 'Cezayı yaz' }));
      expect(await within(drawer).findByText(/^Binlikse 1250/)).toBeInTheDocument();
      await user.clear(within(drawer).getByLabelText('Puan'));
      await user.type(within(drawer).getByLabelText('Puan'), '2,5');
      expect(within(drawer).getByLabelText('Puan')).toHaveAccessibleDescription(
        'Ham puan 60, düzeltme −10, toplam 50 → 47,5',
      );
      await user.click(within(drawer).getByRole('button', { name: 'Cezayı yaz' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent('Neden gerekli.');
      expect(api.adjust).not.toHaveBeenCalled();
      await user.type(within(drawer).getByLabelText('Neden'), 'Kural ihlali');
      await user.click(within(drawer).getByRole('button', { name: 'Cezayı yaz' }));
      await waitFor(() =>
        expect(api.adjust).toHaveBeenCalledWith(
          'c1',
          { entrantId: 'n1', kind: 'penalty', points: 2.5, reason: 'Kural ihlali' },
          expect.any(String),
        ),
      );
      await waitFor(() => expect(api.leaderboard).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(drawer).not.toBeInTheDocument());
      expect(screen.getByText('Ada Lovelace: ceza −2,5')).toBeInTheDocument();
    });

    it('tells of a person without a score that it counts once there is one', async () => {
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const drawer = await open(user, 'Grace Hopper', 'Ceza ya da ek puan…');
      expect(
        within(drawer).getByText('Puanı yok; düzeltme, puanı yazılınca sayılır.'),
      ).toBeInTheDocument();
    });

    it('is written once however often the button is pressed', async () => {
      let answer: (row: Adjustment) => void = () => undefined;
      api.adjust.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const drawer = await open(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
      await within(drawer).findByText('Ceza −10');
      await user.type(within(drawer).getByLabelText('Puan'), '5');
      await user.type(within(drawer).getByLabelText('Neden'), 'Kural ihlali');
      await user.dblClick(within(drawer).getByRole('button', { name: 'Cezayı yaz' }));
      expect(within(drawer).getByRole('button', { name: 'Yazılıyor…' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      expect(api.adjust).toHaveBeenCalledTimes(1);
      answer(late);
      await waitFor(() => expect(drawer).not.toBeInTheDocument());
    });

    it('goes again with its key when its answer was lost, with another when it changed', async () => {
      api.adjust.mockRejectedValue(new TypeError('Failed to fetch'));
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const drawer = await open(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
      await within(drawer).findByText('Ceza −10');
      await user.type(within(drawer).getByLabelText('Puan'), '5');
      await user.type(within(drawer).getByLabelText('Neden'), 'Kural ihlali');
      const send = async (times: number) => {
        await user.click(await within(drawer).findByRole('button', { name: 'Cezayı yaz' }));
        await waitFor(() => expect(api.adjust).toHaveBeenCalledTimes(times));
        await within(drawer).findByRole('alert');
        await waitFor(() =>
          expect(within(drawer).getByRole('button', { name: 'Cezayı yaz' })).toBeEnabled(),
        );
      };
      await send(1);
      await send(2);
      await user.type(within(drawer).getByLabelText('Puan'), '0');
      await send(3);
      const keys = api.adjust.mock.calls.map(([, , key]) => key);
      expect(keys[1]).toBe(keys[0]);
      expect(keys[2]).not.toBe(keys[0]);
      // The list is read again each time: the lost one may be in it
      expect(api.adjustments.mock.calls.length).toBeGreaterThan(3);
    });

    it('says a refusal on the page when the drawer was left before the answer', async () => {
      let refuse: (err: Error) => void = () => undefined;
      api.adjust.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const drawer = await open(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
      await within(drawer).findByText('Ceza −10');
      await user.type(within(drawer).getByLabelText('Puan'), '5');
      await user.type(within(drawer).getByLabelText('Neden'), 'Kural ihlali');
      await user.click(within(drawer).getByRole('button', { name: 'Cezayı yaz' }));
      await user.keyboard('{Escape}');
      await waitFor(() => expect(drawer).not.toBeInTheDocument());
      // Another person's drawer meanwhile: nothing is written there before the first one ended
      const next = await open(user, 'Ken Thompson', 'Ceza ya da ek puan…');
      expect(within(next).getByRole('button', { name: 'Yazılıyor…' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      refuse(problem('entrant_status'));
      // Shown, and read out at once
      expect(await screen.findAllByText('Ada Lovelace: düzeltme yazılamadı')).not.toHaveLength(0);
      expect(within(next).queryByRole('alert')).not.toBeInTheDocument();
      await waitFor(() =>
        expect(within(next).getByRole('button', { name: 'Cezayı yaz' })).toBeEnabled(),
      );
    });

    it('keeps the keyboard in the drawer after one is taken back there', async () => {
      api.revokeAdjustment.mockResolvedValue(late);
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const drawer = await open(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
      await user.click(
        await within(drawer).findByRole('button', { name: 'Ada Lovelace: Ceza −10, geri al' }),
      );
      const dialog = await screen.findByRole('alertdialog');
      await user.type(within(dialog).getByLabelText('Neden'), 'İtiraz');
      api.adjustments.mockResolvedValue([{ ...late, revokedAt: '2026-12-23T10:00:00Z' }]);
      await user.click(within(dialog).getByRole('button', { name: 'Geri al' }));
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
      await waitFor(() =>
        expect(within(drawer).getByRole('region', { name: 'Yazılmış düzeltmeler' })).toHaveFocus(),
      );
      await user.keyboard('{Escape}');
      await waitFor(() => expect(drawer).not.toBeInTheDocument());
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Ada Lovelace: eylemler' })).toHaveFocus(),
      );
    });

    it.each([
      ['idempotency_conflict', 'daha önce başka içerikle gönderilmiş'],
      ['entrant_status', 'yarışmadan çekilmiş ya da diskalifiye'],
      ['competition_status', 'Yarışmanın durumu buna izin vermiyor'],
    ])('says why it was refused: %s', async (code, text) => {
      api.adjust.mockRejectedValue(problem(code));
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const drawer = await open(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
      await within(drawer).findByText('Ceza −10');
      await user.click(within(drawer).getByRole('button', { name: 'Ek puan' }));
      await user.type(within(drawer).getByLabelText('Puan'), '5');
      await user.type(within(drawer).getByLabelText('Neden'), 'Ek görev');
      await user.click(within(drawer).getByRole('button', { name: 'Ek puanı yaz' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(text);
      expect(api.adjust.mock.calls[0][1]).toMatchObject({ kind: 'bonus', points: 5 });
    });

    it('is not written before the ones there are could be read', async () => {
      api.adjustments
        .mockRejectedValueOnce(new ProblemError(503, 'Service Unavailable'))
        .mockResolvedValue([late]);
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const drawer = await open(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
      expect(await within(drawer).findByRole('alert')).toBeInTheDocument();
      expect(within(drawer).getByRole('button', { name: 'Cezayı yaz' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await user.click(within(drawer).getByRole('button', { name: 'Tekrar dene' }));
      expect(await within(drawer).findByText('Ceza −10')).toBeInTheDocument();
      expect(within(drawer).getByRole('button', { name: 'Cezayı yaz' })).toBeEnabled();
      expect(within(drawer).getByRole('region', { name: 'Yazılmış düzeltmeler' })).toHaveFocus();
    });
  });

  it('writes nothing over a list that could not be read again', async () => {
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const first = await open(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
    expect(await within(first).findByText('Ceza −10')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(first).not.toBeInTheDocument());
    api.adjustments.mockRejectedValue(new ProblemError(503, 'Service Unavailable'));
    const again = await open(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
    expect(await within(again).findByRole('alert')).toBeInTheDocument();
    // What was read before stays, under the failure
    expect(within(again).getByText('Ceza −10')).toBeInTheDocument();
    expect(within(again).getByRole('button', { name: 'Cezayı yaz' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await user.type(within(again).getByLabelText('Neden'), 'Kural ihlali');
    await user.type(within(again).getByLabelText('Puan'), '5');
    fireEvent.submit(within(again).getByLabelText('Puan').closest('form') as HTMLFormElement);
    expect(api.adjust).not.toHaveBeenCalled();
    api.adjustments.mockResolvedValue([late]);
    await user.click(within(again).getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() =>
      expect(within(again).getByRole('button', { name: 'Cezayı yaz' })).toBeEnabled(),
    );
  });

  it('says nothing of the score of who left while the drawer was open', async () => {
    api.adjust.mockRejectedValue(problem('entrant_status'));
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const drawer = await open(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
    await within(drawer).findByText('Ceza −10');
    await user.type(within(drawer).getByLabelText('Puan'), '5');
    await user.type(within(drawer).getByLabelText('Neden'), 'Kural ihlali');
    api.leaderboard.mockResolvedValue(boardOf());
    await user.click(within(drawer).getByRole('button', { name: 'Cezayı yaz' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('yarışmadan çekilmiş');
    expect(within(drawer).queryByText(/Puanı yok/)).not.toBeInTheDocument();
    expect(within(drawer).getByLabelText('Neden')).toHaveValue('Kural ihlali');
  });

  it('keeps the ranking of one competition out of the next', async () => {
    const other = { ...competition, id: 'c2', name: 'Robot yarışı', status: 'open' as const };
    api.listByEvent.mockResolvedValue([competition, other]);
    let answer: (row: Adjustment) => void = () => undefined;
    api.adjust.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const drawer = await open(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
    await within(drawer).findByText('Ceza −10');
    await user.type(within(drawer).getByLabelText('Puan'), '5');
    await user.type(within(drawer).getByLabelText('Neden'), 'Kural ihlali');
    await user.click(within(drawer).getByRole('button', { name: 'Cezayı yaz' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
    api.leaderboard.mockImplementation(async (id) =>
      id === 'c2'
        ? { ...boardOf(row('n7', 'Barbara Liskov', 1, 70)), competitionId: 'c2' }
        : boardOf(ADA),
    );
    await user.click(screen.getByRole('button', { name: 'Robot yarışı' }));
    expect(await screen.findByLabelText('Barbara Liskov: puan')).toBeInTheDocument();
    answer(late);
    expect(await screen.findByText('Ada Lovelace: ceza −5')).toBeInTheDocument();
    expect(screen.getByLabelText('Barbara Liskov: puan')).toBeInTheDocument();
    expect(screen.queryByLabelText('Ada Lovelace: puan')).not.toBeInTheDocument();
    expect(api.leaderboard).toHaveBeenLastCalledWith('c2');
  });

  describe('a tiebreak', () => {
    it('names whom the winner gets ahead of, and sends them', async () => {
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const drawer = await open(user, 'Linus Torvalds', 'Eşitlik kararı…');
      const over = await within(drawer).findByRole('list', { name: 'Önüne geçeceği kişiler' });
      expect(
        within(over)
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(['Ada Lovelace', 'Ken Thompson']);
      await user.type(within(drawer).getByLabelText('Neden'), 'Ani ölüm turu');
      await waitFor(() =>
        expect(within(drawer).getByRole('button', { name: 'Kararı yaz' })).toBeEnabled(),
      );
      await user.click(within(drawer).getByRole('button', { name: 'Kararı yaz' }));
      await waitFor(() =>
        expect(api.adjust).toHaveBeenCalledWith(
          'c1',
          { entrantId: 'n2', kind: 'tiebreak', aheadOf: ['n1', 'n3'], reason: 'Ani ölüm turu' },
          expect.any(String),
        ),
      );
    });

    it('shows the new list when the tie changed, and sends that with a new key', async () => {
      api.adjust.mockRejectedValueOnce(problem('tie_changed', { aheadOf: ['n3'] }));
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const drawer = await open(user, 'Linus Torvalds', 'Eşitlik kararı…');
      await user.type(within(drawer).getByLabelText('Neden'), 'Ani ölüm turu');
      await waitFor(() =>
        expect(within(drawer).getByRole('button', { name: 'Kararı yaz' })).toBeEnabled(),
      );
      await user.click(within(drawer).getByRole('button', { name: 'Kararı yaz' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(
        'Eşit olanlar bu arada değişti',
      );
      const over = within(drawer).getByRole('list', { name: 'Önüne geçeceği kişiler' });
      expect(within(over).getAllByRole('listitem')).toHaveLength(1);
      expect(within(over).getByText('Ken Thompson')).toBeInTheDocument();
      expect(api.adjust).toHaveBeenCalledTimes(1);
      await user.click(within(drawer).getByRole('button', { name: 'Kararı yaz' }));
      await waitFor(() => expect(api.adjust).toHaveBeenCalledTimes(2));
      const [first, second] = api.adjust.mock.calls;
      expect(second[1].aheadOf).toEqual(['n3']);
      expect(second[2]).not.toBe(first[2]);
    });

    it('writes none once nobody is tied any more', async () => {
      api.adjust.mockRejectedValue(problem('not_tied'));
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      const drawer = await open(user, 'Linus Torvalds', 'Eşitlik kararı…');
      await user.type(within(drawer).getByLabelText('Neden'), 'Ani ölüm turu');
      await waitFor(() =>
        expect(within(drawer).getByRole('button', { name: 'Kararı yaz' })).toBeEnabled(),
      );
      await user.click(within(drawer).getByRole('button', { name: 'Kararı yaz' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(
        'Artık kimseyle eşit değil',
      );
      expect(within(drawer).getByRole('button', { name: 'Kararı yaz' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    });

    it('is offered only to who shares a rank', async () => {
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await user.click(await screen.findByRole('button', { name: 'Grace Hopper: eylemler' }));
      expect(await screen.findByRole('menuitem', { name: 'Ceza ya da ek puan…' })).toBeVisible();
      expect(screen.queryByRole('menuitem', { name: 'Eşitlik kararı…' })).not.toBeInTheDocument();
    });
  });

  describe('a tie decision that lapsed', () => {
    const decision: Adjustment = {
      id: 'a5',
      entrantId: 'n2',
      kind: 'tiebreak',
      aheadOf: ['n3'],
      reason: 'Ani ölüm turu',
      recordedAt: '2026-12-22T10:00:00Z',
      lapsed: true,
    };
    const again = (one: typeof LINUS) => ({ ...one, tieReopened: true });
    const NEWCOMER = row('n5', 'Edsger Dijkstra', 1, 50);

    it('is told on the tied rows, which open the decision again', async () => {
      api.leaderboard.mockResolvedValue(boardOf(ADA, again(LINUS), again(KEN), again(NEWCOMER)));
      api.adjustments.mockResolvedValue([decision]);
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      expect(await screen.findAllByText('Eşitlik kararı düştü')).toHaveLength(3);
      expect(
        screen.queryByRole('button', { name: 'Ada Lovelace: öne geçir' }),
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Linus Torvalds: öne geçir' }));
      const drawer = await screen.findByRole('dialog', { name: 'Linus Torvalds: eşitlik kararı' });
      expect(
        await within(drawer).findByText('Karar düştü: aynı puana yeni yarışmacı geldi'),
      ).toBeInTheDocument();
      await user.type(within(drawer).getByLabelText('Neden'), 'Yeni tur');
      api.leaderboard.mockResolvedValue(boardOf(ADA, LINUS, KEN, NEWCOMER));
      await user.click(within(drawer).getByRole('button', { name: 'Kararı yaz' }));
      await waitFor(() =>
        expect(screen.queryByText('Eşitlik kararı düştü')).not.toBeInTheDocument(),
      );
      // The button that opened it is gone; its row's menu is there
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Linus Torvalds: eylemler' })).toHaveFocus(),
      );
    });

    it('is told apart in the history from one a later decision replaced', async () => {
      api.adjustments.mockResolvedValue([decision, { ...decision, id: 'a6', lapsed: false }]);
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await screen.findByLabelText('Linus Torvalds: puan');
      await pickCommand(user, 'Geçmiş');
      expect(await screen.findAllByText('Karar düştü: yerine yeni karar yazıldı')).toHaveLength(1);
      expect(screen.queryByText(/aynı puana yeni yarışmacı/)).not.toBeInTheDocument();
    });

    it('names a later decision of another only where one counts, not a ranking read too early', async () => {
      // A third one reached the tie since the ranking was read: its rows do not say so yet
      const later = { ...decision, id: 'a6', entrantId: 'n3', aheadOf: ['n2'], lapsed: false };
      const drawerWith = async (...others: Adjustment[]) => {
        api.adjustments.mockResolvedValue([decision, ...others]);
        const user = userEvent.setup();
        const { unmount } = render(<CompetitionBoard eventId="e1" canManage />);
        await user.click(await screen.findByRole('button', { name: 'Linus Torvalds: eylemler' }));
        await user.click(await screen.findByRole('menuitem', { name: 'Ceza ya da ek puan…' }));
        const text = (await screen.findByText(/^Karar düştü/)).textContent;
        unmount();
        return text;
      };
      expect(await drawerWith()).toBe('Karar düştü');
      expect(await drawerWith({ ...later, lapsed: true })).toBe('Karar düştü');
      expect(await drawerWith({ ...later, revokedAt: '2026-12-23T10:00:00Z' })).toBe('Karar düştü');
      expect(await drawerWith({ ...later, entrantId: 'n1', aheadOf: ['n5'] })).toBe('Karar düştü');
      expect(await drawerWith(later)).toBe('Karar düştü: yerine yeni karar yazıldı');
    });

    it('gives no reason when the ranking that tells it could not be read again', async () => {
      api.adjustments.mockResolvedValue([late, { ...decision, lapsed: false }]);
      api.revokeAdjustment.mockResolvedValue({ ...late, revokedAt: '2026-12-23T10:00:00Z' });
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await screen.findByLabelText('Linus Torvalds: puan');
      await pickCommand(user, 'Geçmiş');
      await user.click(
        await screen.findByRole('button', { name: 'Ada Lovelace: Ceza −10, geri al' }),
      );
      const dialog = await screen.findByRole('alertdialog');
      await user.type(within(dialog).getByLabelText('Neden'), 'İtiraz');
      api.leaderboard.mockRejectedValue(new ProblemError(503, 'Service Unavailable'));
      api.adjustments.mockResolvedValue([decision]);
      await user.click(within(dialog).getByRole('button', { name: 'Geri al' }));
      expect(await screen.findByText('Karar düştü')).toBeInTheDocument();
      expect(screen.queryByText(/yerine yeni karar/)).not.toBeInTheDocument();
    });

    it('is told to who only reads, without the button', async () => {
      api.leaderboard.mockResolvedValue(boardOf(again(LINUS), again(KEN)));
      render(<CompetitionBoard eventId="e1" />);
      expect(await screen.findAllByText('Eşitlik kararı düştü')).toHaveLength(2);
      expect(screen.queryByRole('button', { name: /öne geçir/ })).not.toBeInTheDocument();
    });

    it('says nothing over a core that does not tell', async () => {
      const { lapsed: _, ...older } = decision;
      api.adjustments.mockResolvedValue([older]);
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await screen.findByLabelText('Linus Torvalds: puan');
      await pickCommand(user, 'Geçmiş');
      expect(await screen.findByText(/önüne geçtiği: Ken Thompson/)).toBeInTheDocument();
      expect(screen.queryByText(/düştü/)).not.toBeInTheDocument();
    });
  });

  describe('the histories', () => {
    it('takes a correction back with its reason', async () => {
      api.revokeAdjustment.mockResolvedValue({ ...late, revokedAt: '2026-12-23T10:00:00Z' });
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await pickCommand(user, 'Geçmiş');
      await user.click(
        await screen.findByRole('button', { name: 'Ada Lovelace: Ceza −10, geri al' }),
      );
      const dialog = await screen.findByRole('alertdialog', {
        name: 'Ada Lovelace: Ceza −10 geri alınsın mı?',
      });
      await user.click(within(dialog).getByRole('button', { name: 'Geri al' }));
      expect(await within(dialog).findByText('Neden gerekli.')).toBeInTheDocument();
      await user.type(within(dialog).getByLabelText('Neden'), 'İtiraz');
      api.adjustments.mockResolvedValue([
        { ...late, revokedAt: '2026-12-23T10:00:00Z', revokeReason: 'İtiraz' },
      ]);
      await user.click(within(dialog).getByRole('button', { name: 'Geri al' }));
      await waitFor(() => expect(api.revokeAdjustment).toHaveBeenCalledWith('c1', 'a1', 'İtiraz'));
      expect(await screen.findByText('Geri alındı: İtiraz')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Ada Lovelace: Ceza −10, geri al' }),
      ).not.toBeInTheDocument();
      expect(api.leaderboard).toHaveBeenCalledTimes(2);
    });

    it('names who left the competition, and says who changed it, when and what', async () => {
      api.entries.mockResolvedValue([
        { id: 'x9', entrantId: 'n9', points: 70, recordedAt: '2026-12-22T10:00:00Z' },
      ]);
      const at = '2026-12-22T10:00:00Z';
      const event = (id: string, kind: string, data = {}) => ({
        id,
        kind,
        at,
        actorName: 'Ayşe Işık',
        data,
      });
      api.history.mockResolvedValue([
        // A kind of a newer core
        event('h5', 'a_kind_not_known_yet', { of: 's1' }),
        event('h4', 'entrant_status', {
          entrantId: 'n9',
          from: 'active',
          to: 'withdrawn',
          reason: 'Programı değişti',
        }),
        event('h3', 'status', { from: 'open', to: 'running' }),
        event('h2', 'updated', { fields: ['name', 'description'] }),
        event('h1', 'created'),
      ]);
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await pickCommand(user, 'Geçmiş');
      expect(await screen.findByText('Dennis Ritchie: 70')).toBeInTheDocument();
      expect(await screen.findByText('Dennis Ritchie: yarışmadan çekildi')).toBeInTheDocument();
      expect(screen.getByText('Neden: Programı değişti')).toBeInTheDocument();
      expect(screen.getByText('Durum: Katılıma açık → Sürüyor')).toBeInTheDocument();
      expect(screen.getByText('Düzenlendi: ad, açıklama')).toBeInTheDocument();
      expect(screen.getByText('Yarışma oluşturuldu')).toBeInTheDocument();
      expect(screen.getByText('Yarışmada değişiklik')).toBeInTheDocument();
      expect(screen.getAllByText(/^Ayşe Işık · /)).toHaveLength(5);
    });

    it('says what became of the submissions, and from when to when their close moved', async () => {
      const event = (kind: string, data: Record<string, unknown>) => ({
        id: `${kind}-${JSON.stringify(data)}`,
        kind,
        at: '2026-12-22T10:00:00Z',
        actorName: 'Ayşe Işık',
        data: { stageId: 'st2', ...data },
      });
      const decided = (version: number, to: string) =>
        event('submission_status', { entrantId: 'n1', version, from: 'pending', to });
      const close = (from: string | null, to: string) => ({
        field: 'submissions.closesAt',
        from,
        to,
      });
      const [first, second] = ['2026-12-23T12:00:00+03:00', '2026-12-25T12:00:00+03:00'];
      api.listByEvent.mockResolvedValue([
        {
          ...competition,
          stages: [
            { id: 'st1', position: 1, strategy: 'manual' },
            { id: 'st2', position: 2, name: 'Final', strategy: 'manual' },
          ],
        },
      ]);
      api.history.mockResolvedValue([
        event('submission_removed', { entrantId: 'n1', version: 2 }),
        decided(7, 'a_status_not_known_yet'),
        decided(6, 'pending'),
        decided(5, 'disqualified'),
        decided(4, 'hidden'),
        decided(3, 'rejected'),
        decided(2, 'accepted'),
        // Their account is gone, and their name with it
        event('submission_sent', { entrantId: 'n77', version: 1 }),
        event('updated', {
          fields: ['submissions.closesAt', 'submissions.maxFiles', 'submissions.fileTypes'],
          changes: [
            close(first, second),
            { field: 'submissions.maxFiles', from: 1, to: 3 },
            { field: 'submissions.fileTypes', from: [], to: ['application/zip'] },
          ],
        }),
        event('updated', {
          fields: ['submissions.opensAt', 'submissions.closesAt', 'submissions.acceptsLinks'],
          changes: [
            { field: 'submissions.opensAt', from: null, to: null },
            close(null, first),
            { field: 'submissions.acceptsLinks', from: null, to: true },
          ],
        }),
      ]);
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await pickCommand(user, 'Geçmiş');
      expect(
        await screen.findByText('Final · Ada Lovelace: 2. sürümün içeriği kaldırıldı'),
      ).toBeInTheDocument();
      for (const line of [
        '7. sürümün durumu değişti',
        '6. sürümün kararı geri alındı',
        '5. sürüm yarışma dışı bırakıldı',
        '4. sürüm gizlendi',
        '3. sürüm reddedildi',
        '2. sürüm kabul edildi',
      ])
        expect(screen.getByText(`Final · Ada Lovelace: ${line}`)).toBeInTheDocument();
      expect(
        screen.getByText('Final · Katılımcı: 1. sürümü yönetici gönderdi'),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          (_, node) =>
            node?.tagName === 'P' &&
            node.textContent ===
              'Final · Düzenlendi: dosya sayısı, dosya türleri\nSon teslim: 23 Ara 12:00 → 25 Ara 12:00',
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Final · Teslim ayarı yapıldı, son teslim 23 Ara 12:00'),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Yarışmada değişiklik/)).not.toBeInTheDocument();
    });
  });

  it('keeps the corrections in the history once everyone left the ranking', async () => {
    api.leaderboard.mockResolvedValue(boardOf());
    api.adjustments.mockResolvedValue([{ ...late, entrantId: 'n9' }]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByText('Henüz katılımcı yok');
    await pickCommand(user, 'Geçmiş');
    expect(await screen.findByText('Dennis Ritchie: Ceza −10')).toBeInTheDocument();
  });

  it('shows no corrections of an empty ranking over a core without them', async () => {
    api.leaderboard.mockResolvedValue(boardOf());
    api.adjustments.mockRejectedValue(new ProblemError(404, 'Not Found'));
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByText('Henüz katılımcı yok');
    await pickCommand(user, 'Geçmiş');
    await waitFor(() => expect(api.adjustments).toHaveBeenCalled());
    expect(await screen.findByText('Puan yazılmadı')).toBeInTheDocument();
    expect(screen.queryByText('Ceza, ek puan ve eşitlik kararları')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a reader the scores and the corrections, with nothing to write', async () => {
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage={false} />);
    expect(await screen.findByText(/^ham 60/)).toHaveTextContent('ham 60 · düzeltme −10');
    expect(screen.queryByRole('button', { name: /eylemler$/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Geçmiş' }));
    expect(await screen.findByText('Ada Lovelace: Ceza −10')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /geri al$/ })).not.toBeInTheDocument();
  });

  it('offers no correction in a cancelled competition', async () => {
    api.listByEvent.mockResolvedValue([{ ...competition, status: 'cancelled' }]);
    render(<CompetitionBoard eventId="e1" canManage />);
    expect((await screen.findAllByText('Ada Lovelace')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /: eylemler$/ })).not.toBeInTheDocument();
  });

  it('leaves the table as it was over a core without corrections', async () => {
    const old = [ADA, GRACE].map((one) => ({
      rank: one.rank,
      entrantId: one.entrantId,
      displayName: one.displayName,
      score: one.rawScore,
      entryId: one.entryId,
    }));
    api.leaderboard.mockResolvedValue({ ...boardOf(), rows: old });
    api.history.mockRejectedValue(new ProblemError(404, 'Not Found'));
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    expect(await screen.findByLabelText('Ada Lovelace: puan')).toHaveValue('60');
    expect(
      screen.queryByRole('button', { name: 'Grace Hopper: eylemler' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ada Lovelace: eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Puanı geri al…' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Ceza ya da ek puan…' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await pickCommand(user, 'Geçmiş');
    expect(await screen.findByText('Puan yazılmadı')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: 'Yarışma geçmişi' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText('Ceza, ek puan ve eşitlik kararları')).not.toBeInTheDocument();
    expect(api.adjustments).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
