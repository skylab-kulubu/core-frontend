import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { questionsApi, type Question } from '@/lib/api/competition-questions';
import {
  competitionsApi,
  type Competition,
  type CompetitionEntry,
  type Leaderboard,
} from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { pickCommand } from '@/test/competition-menu';
import { ALL_RULES, MANUAL, PROBLEMS } from '@/test/competition-strategies';

jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: async () => ({}) } }));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));
jest.mock('@/lib/api/events', () => ({ eventsApi: { list: jest.fn() } }));
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: {
    listByEvent: jest.fn(),
    get: jest.fn(),
    revoke: jest.fn(),
    restoreEntry: jest.fn(),
    entries: jest.fn(),
    entrants: jest.fn(),
    adjustments: jest.fn(),
    history: jest.fn(),
    leaderboard: jest.fn(),
    results: jest.fn(),
    staff: jest.fn(),
  },
}));
jest.mock('@/lib/api/competition-questions', () => ({
  ...jest.requireActual('@/lib/api/competition-questions'),
  questionsApi: {
    strategies: jest.fn(),
    updateStage: jest.fn(),
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    addVerdict: jest.fn(),
    entries: jest.fn(),
  },
}));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;
const questions = questionsApi as jest.Mocked<typeof questionsApi>;

const ICPC = { preset: 'icpc', penaltyMinutes: 20 };
const STAGE = {
  id: 'st1',
  position: 1,
  strategy: 'problems',
  config: ICPC as Record<string, unknown>,
  startsAt: '2026-12-23T14:00:00+03:00',
  endsAt: '2026-12-23T17:00:00+03:00',
};
const competition = (values: Partial<Competition> = {}, stage: object = {}): Competition => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'GECEKODU',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'individual',
  status: 'running',
  stages: [{ ...STAGE, ...stage }],
  createdAt: '',
  updatedAt: '',
  can: { publish: true, assignStaff: false, archive: false },
  ...values,
});
const question = (key: string, position: number, values: Partial<Question> = {}): Question => ({
  id: `q${key}`,
  key,
  position,
  name: '',
  config: {},
  ...values,
});
const LIST = [
  question('A', 1, { name: 'Köprüler' }),
  question('B', 2),
  question('X', 3, { archivedAt: '2026-12-23T10:00:00+03:00' }),
  question('C', 4),
];
const result = (key: string, solved: boolean, attempts: number, minute?: number) => ({
  itemId: `q${key}`,
  key,
  solved,
  attempts,
  points: solved ? 1 : 0,
  ...(minute === undefined ? {} : { minute }),
});
const board = (rows: Leaderboard['rows']): Leaderboard => ({
  competitionId: 'c1',
  stageId: 'st1',
  strategy: 'problems',
  rows,
});
const ROWS: Leaderboard['rows'] = [
  {
    rank: 1,
    entrantId: 'n1',
    displayName: 'Ada Lovelace',
    score: 1,
    rawScore: 1,
    entryId: null,
    penaltyTime: 67,
    items: [
      { ...result('A', true, 2, 47), penaltyTime: 67 },
      result('B', false, 3),
      result('C', false, 0),
    ],
  },
  {
    rank: null,
    entrantId: 'n2',
    displayName: 'Grace Hopper',
    score: null,
    rawScore: null,
    entryId: null,
  },
];
const verdict = (id: string, values: Partial<CompetitionEntry> = {}): CompetitionEntry => ({
  id,
  entrantId: 'n1',
  points: null,
  itemId: 'qA',
  verdict: 'accepted',
  occurredAt: '2026-12-23T14:47:00+03:00',
  recordedAt: '2026-12-23T14:48:00+03:00',
  ...values,
});
const refused = (status: number, code: string, fields = {}) =>
  new ProblemError(status, 'x', { code, fields });

async function show(of = competition(), canManage = true) {
  api.listByEvent.mockResolvedValue([of]);
  const user = userEvent.setup();
  render(<CompetitionBoard eventId="e1" canManage={canManage} />);
  await screen.findByText('Grace Hopper');
  return user;
}
async function openMenu(user: ReturnType<typeof userEvent.setup>, row: string, item: string) {
  await user.click(await screen.findByRole('button', { name: `${row}: eylemler` }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}
async function openScoring(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Puanlama…' }));
  return screen.findByRole('dialog', { name: 'Puanlama' });
}
async function openVerdicts(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Gönderim yaz' }));
  return screen.findByRole('dialog', { name: 'Gönderimler' });
}

describe('a competition scored by its questions', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    window.history.replaceState(null, '', '/events/e1/competition');
    api.leaderboard.mockResolvedValue(board(ROWS));
    api.entrants.mockResolvedValue([]);
    api.entries.mockResolvedValue([]);
    api.adjustments.mockResolvedValue([]);
    api.history.mockResolvedValue([]);
    questions.strategies.mockResolvedValue([MANUAL, PROBLEMS]);
    questions.list.mockResolvedValue(LIST);
    questions.entries.mockResolvedValue([]);
  });
  afterEach(() => jest.useRealTimers());

  describe('over an older core', () => {
    it('draws and asks nothing without `can`', async () => {
      await show(competition({ can: undefined }));
      expect(questions.strategies).not.toHaveBeenCalled();
      expect(questions.list).not.toHaveBeenCalled();
      expect(screen.queryByRole('heading', { name: 'Sorular' })).not.toBeInTheDocument();
    });

    it('offers no method where core has none for questions', async () => {
      questions.strategies.mockResolvedValue([]);
      const user = await show(competition({}, { strategy: 'manual', config: {} }));
      await user.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
      expect(await screen.findByRole('menuitem', { name: 'Düzenle' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Puanlama…' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Sorular' })).not.toBeInTheDocument();
    });
  });

  describe('the ranking', () => {
    it('says what became of each question, the total and the penalty time', async () => {
      await show();
      expect(
        (await screen.findAllByText('A: çözüldü, 2 deneme, 47. dakika, ceza 67 dk')).length,
      ).toBeGreaterThan(0);
      expect(screen.getAllByText('B: çözülmedi, 3 deneme').length).toBeGreaterThan(0);
      expect(screen.getByText('C: deneme yok')).toBeInTheDocument();
      expect(screen.getByText('ceza süresi 67 dk')).toBeInTheDocument();
      // No score is typed in here
      expect(screen.queryByLabelText('Ada Lovelace: puan')).not.toBeInTheDocument();
    });
  });

  describe('the method', () => {
    it('is picked from core’s own, with its settings and the contest’s time', async () => {
      const manual = competition({ status: 'draft' }, { strategy: 'manual', config: {} });
      questions.updateStage.mockResolvedValue(competition({ status: 'draft' }));
      const user = await show({
        ...manual,
        stages: [{ id: 'st1', position: 1, strategy: 'manual' }],
      });
      const drawer = await openScoring(user);
      const method = within(drawer).getByLabelText('Yöntem');
      expect(
        within(method)
          .getAllByRole('option')
          .map((one) => one.textContent),
      ).toEqual(['Elle puan', 'Sorular: Sabit puan', 'Sorular: ICPC']);
      expect(within(drawer).queryByText('Başlangıç')).not.toBeInTheDocument();
      await user.selectOptions(method, 'Sorular: ICPC');
      const penalty = within(drawer).getByLabelText('Reddedilen deneme başına ceza (dakika)');
      expect(penalty).toHaveValue('20');
      await user.clear(penalty);
      await user.type(penalty, '1001');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(
        '0 ile 1.000 arasında olmalı',
      );
      await user.clear(penalty);
      await user.type(penalty, '10');
      await user.selectOptions(within(drawer).getByLabelText('2. eşitlik kuralı'), 'shared');
      await user.type(within(drawer).getByLabelText('Başlangıç'), '23.12.2026 14:00');
      // Nothing is written yet, so nobody is asked why
      await waitFor(() => expect(within(drawer).queryByLabelText('Neden')).not.toBeInTheDocument());
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() =>
        expect(questions.updateStage).toHaveBeenCalledWith('c1', 'st1', {
          strategy: 'problems',
          config: {
            preset: 'icpc',
            penaltyMinutes: 10,
            compileErrorPenalty: false,
            tieChain: ['penalty_time'],
          },
          startsAt: new Date('2026-12-23T14:00:00+03:00').toISOString(),
        }),
      );
      expect(await screen.findByRole('list', { name: 'Sorular' })).toBeInTheDocument();
    });

    it('sends no time typed for a method then left', async () => {
      const user = await show(
        competition({ status: 'draft' }, { strategy: 'manual', config: {}, startsAt: undefined }),
      );
      const drawer = await openScoring(user);
      const method = within(drawer).getByLabelText('Yöntem');
      await user.selectOptions(method, 'Sorular: ICPC');
      await user.type(within(drawer).getByLabelText('Başlangıç'), '23.12.2026 14:00');
      await user.selectOptions(method, 'Elle puan');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Puanlama' })).not.toBeInTheDocument(),
      );
      expect(questions.updateStage).not.toHaveBeenCalled();
    });

    it('asks why once it runs, and says which questions stand in the way', async () => {
      const pointed = [question('A', 1, { config: { points: 100 } }), question('B', 2)];
      questions.list.mockResolvedValue(pointed);
      questions.updateStage.mockRejectedValue(
        refused(400, 'competition_invalid', {
          reason: 'item_config_invalid',
          fields: ['items.A.config.points'],
        }),
      );
      const user = await show(competition({}, { config: { preset: 'fixed' } }));
      await user.click(await screen.findByRole('button', { name: 'Puanlama' }));
      const drawer = await screen.findByRole('dialog', { name: 'Puanlama' });
      await user.selectOptions(within(drawer).getByLabelText('Yöntem'), 'Sorular: ICPC');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent('Neden gerekli.');
      await user.type(within(drawer).getByLabelText('Neden'), 'Kural yanlıştı');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() =>
        expect(within(drawer).getByRole('alert')).toHaveTextContent(
          'Bu kural, soruların şimdiki puanlarını almıyor.',
        ),
      );
      expect(questions.updateStage.mock.calls[0][2]).toMatchObject({ reason: 'Kural yanlıştı' });
      expect(questions.updateStage.mock.calls[0][2]).not.toHaveProperty('strategy');
      expect(questions.updateStage.mock.calls[0][2]).not.toHaveProperty('startsAt');
      expect(questions.update).not.toHaveBeenCalled();

      // Said what goes, and gone only when that is what is asked for: with the rule, at once
      expect(within(drawer).getByText(/şu puanlar silinir: A 100\./)).toHaveTextContent(
        'Sonra her soru 1 sayılır.',
      );
      questions.updateStage.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      questions.updateStage.mockResolvedValue(competition());
      await user.click(within(drawer).getByRole('button', { name: 'Puanları sil ve kaydet' }));
      await waitFor(() =>
        expect(within(drawer).getByRole('alert')).toHaveTextContent(
          'Yanıt gelmedi; puanlar silinmiş ve kural değişmiş olabilir.',
        ),
      );
      expect(questions.updateStage.mock.lastCall?.[2]).toMatchObject({
        config: { preset: 'icpc' },
        clearItemConfigs: true,
        reason: 'Kural yanlıştı',
      });
      // A core that says no version is sent none
      expect(questions.updateStage.mock.lastCall?.[2]).not.toHaveProperty('configVersion');
      expect(questions.update).not.toHaveBeenCalled();
      await user.click(within(drawer).getByRole('button', { name: 'Puanları sil ve kaydet' }));
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Puanlama' })).not.toBeInTheDocument(),
      );
    });

    it('names the points left from before when it was scored by hand meanwhile', async () => {
      questions.list.mockResolvedValue([question('A', 1, { config: { points: 100 } })]);
      questions.updateStage.mockRejectedValue(
        refused(400, 'competition_invalid', { reason: 'item_config_invalid' }),
      );
      const user = await show(competition({ status: 'draft' }, { strategy: 'manual', config: {} }));
      const drawer = await openScoring(user);
      await user.selectOptions(within(drawer).getByLabelText('Yöntem'), 'Sorular: ICPC');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      expect(await within(drawer).findByText(/şu puanlar silinir: A 100\./)).toBeInTheDocument();
      expect(within(drawer).getByRole('button', { name: 'Puanları sil ve kaydet' })).toBeEnabled();
    });

    it('asks for the start before it is sent, by a rule that counts from it', async () => {
      const user = await show(
        competition({ status: 'draft' }, { strategy: 'manual', config: {}, startsAt: undefined }),
      );
      const drawer = await openScoring(user);
      await user.selectOptions(within(drawer).getByLabelText('Yöntem'), 'Sorular: ICPC');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent('başlangıç zamanını yaz');
      expect(questions.updateStage).not.toHaveBeenCalled();
    });
  });

  it('asks why when core does, the competition having started meanwhile', async () => {
    questions.updateStage.mockRejectedValue(refused(400, 'reason_required'));
    const read = { latestResult: null, publicResults: true };
    api.get.mockResolvedValue(competition(read));
    const user = await show(competition({ ...read, status: 'open' }));
    await user.click(await screen.findByRole('button', { name: 'Puanlama' }));
    const drawer = await screen.findByRole('dialog', { name: 'Puanlama' });
    const penalty = within(drawer).getByLabelText('Reddedilen deneme başına ceza (dakika)');
    await user.clear(penalty);
    await user.type(penalty, '10');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(await within(drawer).findByLabelText('Neden')).toBeInTheDocument();
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Neden gerekli.');
    expect(api.get).toHaveBeenCalledWith('c1');
    expect(penalty).toHaveValue('10');
  });

  describe('once somebody else has changed the scoring under the drawer', () => {
    const read = { status: 'open', latestResult: null, publicResults: true } as const;
    const refuse = async (theirs: object, act: (drawer: HTMLElement) => Promise<void>) => {
      const user = await show(competition(read));
      const drawer = await openScoring(user);
      await act(drawer);
      questions.updateStage.mockRejectedValueOnce(refused(400, 'reason_required'));
      questions.updateStage.mockResolvedValue(competition(read));
      api.get.mockResolvedValue(competition(read, theirs));
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      await user.type(await within(drawer).findByLabelText('Neden'), 'Kural yanlıştı');
      return { user, drawer };
    };
    const again = async (user: ReturnType<typeof userEvent.setup>, drawer: HTMLElement) => {
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => expect(questions.updateStage).toHaveBeenCalledTimes(2));
      return questions.updateStage.mock.lastCall![2];
    };

    it('leaves their time as it is when only the rule is changed', async () => {
      const { user, drawer } = await refuse(
        { startsAt: '2026-12-23T14:30:00+03:00' },
        async (on) => {
          await userEvent.selectOptions(within(on).getByLabelText('Yöntem'), 'Sorular: Sabit puan');
        },
      );
      expect(within(drawer).getByLabelText('Başlangıç')).toHaveValue('23.12.2026 14:30');
      expect(within(drawer).getByLabelText('Yöntem')).toHaveDisplayValue('Sorular: Sabit puan');
      const body = await again(user, drawer);
      expect(body).toMatchObject({ config: { preset: 'fixed' }, reason: 'Kural yanlıştı' });
      expect(body).not.toHaveProperty('startsAt');
      expect(body).not.toHaveProperty('endsAt');
    });

    it('keeps their settings beside the one typed here', async () => {
      const { user, drawer } = await refuse(
        { config: { preset: 'icpc', penaltyMinutes: 15, compileErrorPenalty: true } },
        async (on) => {
          await userEvent.selectOptions(
            within(on).getByLabelText('2. eşitlik kuralı'),
            'Eşitler aynı dereceyi paylaşır',
          );
        },
      );
      const body = await again(user, drawer);
      expect(body).toEqual({
        config: {
          preset: 'icpc',
          penaltyMinutes: 15,
          compileErrorPenalty: true,
          tieChain: ['penalty_time'],
        },
        reason: 'Kural yanlıştı',
      });
      // Each changed another setting: nothing is written over
      expect(within(drawer).queryByText(/Şimdi kayıtlı/)).not.toBeInTheDocument();
    });

    it('says what is saved now under each field changed by both, until it says the same', async () => {
      const mine = { penalty: '30', end: '23.12.2026 18:00' };
      const { user, drawer } = await refuse(
        {
          config: { ...ICPC, penaltyMinutes: 10, tieChain: ['shared'] },
          endsAt: '2026-12-23T17:30:00+03:00',
        },
        async (on) => {
          const penalty = within(on).getByLabelText('Reddedilen deneme başına ceza (dakika)');
          await userEvent.clear(penalty);
          await userEvent.type(penalty, mine.penalty);
          await userEvent.selectOptions(
            within(on).getByLabelText('2. eşitlik kuralı'),
            'Eşitler aynı dereceyi paylaşır',
          );
          const end = within(on).getByLabelText('Bitiş');
          await userEvent.clear(end);
          await userEvent.type(end, mine.end);
        },
      );
      const penalty = within(drawer).getByLabelText('Reddedilen deneme başına ceza (dakika)');
      const end = within(drawer).getByLabelText('Bitiş');
      expect(penalty).toHaveValue(mine.penalty);
      expect(penalty).toHaveAccessibleDescription(expect.stringContaining('Şimdi kayıtlı: 10'));
      expect(end).toHaveValue(mine.end);
      expect(end).toHaveAccessibleDescription(
        expect.stringContaining('Şimdi kayıtlı: 23 Ara 17:30'),
      );
      expect(
        within(drawer).getByRole('group', { name: 'Puanlar eşitse' }),
      ).toHaveAccessibleDescription('Şimdi kayıtlı: Eşitler aynı dereceyi paylaşır');
      // The start is nobody's change
      expect(within(drawer).getAllByText(/Şimdi kayıtlı/)).toHaveLength(3);
      await user.clear(penalty);
      await user.type(penalty, '10');
      expect(within(drawer).getAllByText(/Şimdi kayıtlı/)).toHaveLength(2);
      expect(await again(user, drawer)).toMatchObject({
        config: { penaltyMinutes: 10, tieChain: ['penalty_time'] },
        endsAt: new Date('2026-12-23T18:00:00+03:00').toISOString(),
      });
    });

    it('says the method saved now beside another picked here', async () => {
      const { drawer } = await refuse({ strategy: 'manual', config: {} }, async (on) => {
        await userEvent.selectOptions(within(on).getByLabelText('Yöntem'), 'Sorular: Sabit puan');
      });
      const method = within(drawer).getByLabelText('Yöntem');
      expect(method).toHaveDisplayValue('Sorular: Sabit puan');
      expect(method).toHaveAccessibleDescription('Şimdi kayıtlı: Elle puan');
    });

    it('does not say to look at a scoring it could not read', async () => {
      const user = await show(competition(read, { configVersion: 4 }));
      const drawer = await openScoring(user);
      const end = within(drawer).getByLabelText('Bitiş');
      await user.clear(end);
      await user.type(end, '23.12.2026 18:00');
      questions.updateStage.mockRejectedValueOnce(refused(409, 'stage_changed'));
      api.get.mockRejectedValue(new TypeError('Failed to fetch'));
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(
        'Bu arada değişti ama güncel hâli okunamadı. Biraz sonra yeniden kaydet.',
      );
    });

    it('says how to postpone a competition whose table freezes', async () => {
      const at = competition(read, {
        configVersion: 4,
        visibility: 'frozen',
        freezeAt: '2026-12-23T16:30:00+03:00',
      });
      api.get.mockResolvedValue(at);
      const user = await show(at);
      const drawer = await openScoring(user);
      const start = within(drawer).getByLabelText('Başlangıç');
      await user.clear(start);
      await user.type(start, '23.12.2026 16:45');
      questions.updateStage.mockRejectedValueOnce(
        refused(400, 'competition_invalid', { reason: 'stage_freeze_invalid' }),
      );
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(
        'Tablonun donma anı (23 Ara 16:30) yeni tarihlerin dışında kalıyor. Önce Sıralama\'daki "Değiştir" ile başka bir seçim yap, sonra tarihi kaydet.',
      );
    });

    it('does not write over a time somebody else has changed, unseen', async () => {
      const at = (stage: object) => competition(read, { configVersion: 4, ...stage });
      const user = await show(at({}));
      const drawer = await openScoring(user);
      const end = within(drawer).getByLabelText('Bitiş');
      await user.clear(end);
      await user.type(end, '23.12.2026 18:00');
      questions.updateStage.mockRejectedValueOnce(refused(409, 'stage_changed'));
      api.get.mockResolvedValue(at({ configVersion: 5, endsAt: '2026-12-23T17:30:00+03:00' }));
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent('bu arada değişti');
      expect(questions.updateStage.mock.lastCall![2]).toMatchObject({ configVersion: 4 });
      expect(within(drawer).getByText('Şimdi kayıtlı: 23 Ara 17:30')).toBeInTheDocument();
      questions.updateStage.mockResolvedValue(at({ configVersion: 6 }));
      expect(await again(user, drawer)).toEqual({
        endsAt: new Date('2026-12-23T18:00:00+03:00').toISOString(),
        configVersion: 5,
      });
    });
  });

  it('takes no points off a question added meanwhile: says so, and asks with what there is now', async () => {
    const read = { status: 'open', latestResult: null, publicResults: true } as const;
    const fixed = (configVersion: number) =>
      competition(read, { config: { preset: 'fixed' }, configVersion });
    const A = question('A', 1, { config: { points: 100 } });
    questions.list.mockResolvedValue([A]);
    api.get.mockResolvedValue(fixed(4));
    questions.updateStage.mockRejectedValueOnce(
      refused(400, 'competition_invalid', { reason: 'item_config_invalid' }),
    );
    const user = await show(fixed(4));
    const drawer = await openScoring(user);
    await user.selectOptions(within(drawer).getByLabelText('Yöntem'), 'Sorular: ICPC');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(await within(drawer).findByText(/şu puanlar silinir: A 100\./)).toBeInTheDocument();
    // The settings go whole, so not over somebody else's either
    expect(questions.updateStage.mock.lastCall![2]).toMatchObject({ configVersion: 4 });

    questions.list.mockResolvedValue([A, question('D', 2, { config: { points: 5 } })]);
    api.get.mockResolvedValue(fixed(5));
    questions.updateStage.mockRejectedValueOnce(refused(409, 'stage_changed'));
    const clear = within(drawer).getByRole('button', { name: 'Puanları sil ve kaydet' });
    await user.click(clear);
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Puanlama ya da sorular bu arada değişti. Güncel hâline bakıp yeniden kaydet.',
    );
    expect(questions.updateStage.mock.lastCall![2]).toMatchObject({
      clearItemConfigs: true,
      configVersion: 4,
    });
    expect(within(drawer).getByLabelText('Yöntem')).toHaveDisplayValue('Sorular: ICPC');
    expect(within(drawer).getByText(/şu puanlar silinir: A 100, D 5\./)).toBeInTheDocument();

    questions.updateStage.mockResolvedValue(competition(read, { configVersion: 6 }));
    await user.click(clear);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Puanlama' })).not.toBeInTheDocument(),
    );
    expect(questions.updateStage.mock.lastCall![2]).toMatchObject({
      config: { preset: 'icpc' },
      clearItemConfigs: true,
      configVersion: 5,
    });
  });

  it('sends the version of the questions it lists, not of a newer scoring, and that one with a date alone', async () => {
    const read = { status: 'open', latestResult: null, publicResults: true } as const;
    const fixed = (configVersion: number) =>
      competition(read, { config: { preset: 'fixed' }, configVersion });
    const A = question('A', 1, { config: { points: 100 } });
    questions.list.mockResolvedValue([A]);
    api.get.mockResolvedValue(fixed(4));
    questions.updateStage.mockRejectedValue(
      refused(400, 'competition_invalid', { reason: 'item_config_invalid' }),
    );
    const user = await show(fixed(4));
    await screen.findByRole('list', { name: 'Sorular' });
    // Changed by somebody else, and the questions cannot be read again
    questions.list.mockRejectedValue(new TypeError('Failed to fetch'));
    api.get.mockResolvedValue(fixed(5));
    const drawer = await openScoring(user);
    const end = within(drawer).getByLabelText('Bitiş');
    await user.clear(end);
    await user.type(end, '23.12.2026 18:00');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await within(drawer).findByRole('alert');
    expect(questions.updateStage.mock.lastCall![2]).toEqual({
      endsAt: new Date('2026-12-23T18:00:00+03:00').toISOString(),
      configVersion: 4,
    });
    await user.selectOptions(within(drawer).getByLabelText('Yöntem'), 'Sorular: ICPC');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(questions.updateStage.mock.lastCall![2]).toMatchObject({ configVersion: 5 }),
    );
    await user.click(await within(drawer).findByRole('button', { name: 'Puanları sil ve kaydet' }));
    await waitFor(() =>
      expect(questions.updateStage.mock.lastCall![2]).toMatchObject({
        clearItemConfigs: true,
        configVersion: 4,
      }),
    );
  });

  describe('its questions', () => {
    it('are added one after another, each with the next letter', async () => {
      questions.create.mockResolvedValue(question('D', 5));
      const user = await show();
      await user.click(await screen.findByRole('button', { name: 'Soru ekle' }));
      const drawer = await screen.findByRole('dialog', { name: 'Soru ekle' });
      expect(within(drawer).getByLabelText('Kod')).toHaveValue('D');
      // By the ICPC rules none has points
      expect(within(drawer).queryByLabelText('Puan')).not.toBeInTheDocument();
      await user.type(within(drawer).getByLabelText('Ad'), 'Tüneller');
      await user.click(within(drawer).getByRole('button', { name: 'Ekle' }));
      await waitFor(() => expect(within(drawer).getByLabelText('Kod')).toHaveValue('E'));
      expect(questions.create).toHaveBeenCalledWith('c1', 'st1', { key: 'D', name: 'Tüneller' });
      expect(within(drawer).getByLabelText('Ad')).toHaveValue('');
      expect(within(drawer).getByLabelText('Ad')).toHaveFocus();
    });

    it('ask why their points change once something was written', async () => {
      questions.list.mockResolvedValue([question('A', 1, { config: { points: 100 } })]);
      questions.entries.mockResolvedValue([verdict('v1')]);
      questions.update.mockResolvedValue(question('A', 1));
      const user = await show(competition({ status: 'open' }, { config: { preset: 'fixed' } }));
      expect(await screen.findByText('100 puan')).toBeInTheDocument();
      await openMenu(user, 'A sorusu', 'Düzenle');
      const drawer = await screen.findByRole('dialog', { name: 'A sorusu' });
      expect(within(drawer).queryByLabelText('Neden')).not.toBeInTheDocument();
      await user.clear(within(drawer).getByLabelText('Puan'));
      await user.type(within(drawer).getByLabelText('Puan'), '1000');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent('Neden gerekli.');
      await user.type(within(drawer).getByLabelText('Neden'), 'Yanlış yazıldı');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() =>
        expect(questions.update).toHaveBeenCalledWith('c1', 'st1', 'qA', {
          config: { points: 1000 },
          reason: 'Yanlış yazıldı',
        }),
      );
    });

    it('move past the next one shown, whatever was taken out between them', async () => {
      questions.update.mockResolvedValue(question('B', 4));
      const user = await show();
      await openMenu(user, 'B sorusu', 'Aşağı taşı');
      await waitFor(() =>
        expect(questions.update).toHaveBeenCalledWith('c1', 'st1', 'qB', { position: 4 }),
      );
    });

    it('are taken out and brought back with a reason', async () => {
      questions.update.mockResolvedValue(question('B', 2));
      const user = await show();
      await openMenu(user, 'B sorusu', 'Kaldır…');
      const ask = await screen.findByRole('alertdialog', { name: 'B sorusu kaldırılsın mı?' });
      await user.click(within(ask).getByRole('button', { name: 'Kaldır' }));
      expect(await within(ask).findByRole('alert')).toHaveTextContent('Neden gerekli.');
      await user.type(within(ask).getByLabelText('Neden'), 'Testleri hatalı');
      await user.click(within(ask).getByRole('button', { name: 'Kaldır' }));
      await waitFor(() =>
        expect(questions.update).toHaveBeenCalledWith('c1', 'st1', 'qB', {
          archived: true,
          reason: 'Testleri hatalı',
        }),
      );
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

      await user.click(screen.getByRole('button', { name: 'Kaldırılan sorular (1)' }));
      await user.click(screen.getByRole('button', { name: 'X sorusu: geri getir' }));
      const back = await screen.findByRole('alertdialog', {
        name: 'X sorusu geri getirilsin mi?',
      });
      await user.type(within(back).getByLabelText('Neden'), 'Düzeldi');
      questions.update.mockRejectedValue(
        refused(400, 'competition_invalid', { reason: 'item_key_taken' }),
      );
      await user.click(within(back).getByRole('button', { name: 'Geri getir' }));
      expect(await within(back).findByText(/Bu kodla başka bir soru var/)).toBeInTheDocument();
    });

    it('come back without the points the rule does not take', async () => {
      questions.list.mockResolvedValue([
        question('A', 1),
        question('X', 2, { config: { points: 100 }, archivedAt: '2026-12-23T10:00:00+03:00' }),
      ]);
      questions.update.mockResolvedValue(question('X', 2));
      const user = await show();
      await user.click(await screen.findByRole('button', { name: 'Kaldırılan sorular (1)' }));
      await user.click(screen.getByRole('button', { name: 'X sorusu: geri getir' }));
      const ask = await screen.findByRole('alertdialog');
      expect(ask).toHaveTextContent('Eski puanı (100) bu kurala uymuyor; silinir.');
      await user.type(within(ask).getByLabelText('Neden'), 'Düzeldi');
      await user.click(within(ask).getByRole('button', { name: 'Geri getir' }));
      await waitFor(() =>
        expect(questions.update).toHaveBeenCalledWith('c1', 'st1', 'qX', {
          archived: false,
          config: {},
          reason: 'Düzeldi',
        }),
      );
    });

    it('are read alone by who does not manage it', async () => {
      await show(competition({ can: { publish: false } }), false);
      expect(await screen.findByText(/Köprüler/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Soru ekle' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Puanlama' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Gönderim yaz' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'A sorusu: eylemler' })).not.toBeInTheDocument();
    });
  });

  describe('a submission', () => {
    const fill = async (user: ReturnType<typeof userEvent.setup>, drawer: HTMLElement) => {
      await user.selectOptions(within(drawer).getByLabelText('Katılımcı'), 'Ada Lovelace');
      await user.selectOptions(within(drawer).getByLabelText('Soru'), 'A · Köprüler');
      await user.click(within(drawer).getByRole('button', { name: 'Kabul' }));
    };

    it('is written by staff with its time, the drawer staying for the next', async () => {
      questions.addVerdict.mockResolvedValue(verdict('v1'));
      const user = await show(competition({ status: 'closed' }), false);
      const drawer = await openVerdicts(user);
      expect(
        within(drawer).getByText(/14:00 ile 23 Ara 17:00 arasında olmalı/),
      ).toBeInTheDocument();
      // It is over: now is no time of a submission
      expect(within(drawer).queryByRole('button', { name: 'Şimdi' })).not.toBeInTheDocument();
      const send = within(drawer).getByRole('button', { name: 'Gönderimi yaz' });
      await fill(user, drawer);
      await user.click(send);
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(
        'Gönderimin yapıldığı zamanı yaz.',
      );
      expect(questions.addVerdict).not.toHaveBeenCalled();
      await user.type(within(drawer).getByLabelText('Gönderim zamanı'), '23.12.2026 14:47');
      await user.click(send);
      await waitFor(() =>
        expect(questions.addVerdict).toHaveBeenCalledWith(
          'c1',
          'st1',
          {
            entrantId: 'n1',
            itemId: 'qA',
            verdict: 'accepted',
            occurredAt: new Date('2026-12-23T14:47:00+03:00').toISOString(),
          },
          expect.any(String),
        ),
      );
      await waitFor(() => expect(within(drawer).getByLabelText('Soru')).toHaveValue(''));
      expect(within(drawer).getByLabelText('Katılımcı')).toHaveValue('n1');
      expect(within(drawer).getByLabelText('Soru')).toHaveFocus();
    });

    describe('whose answer was lost', () => {
      const open = {
        startsAt: '2026-12-23T14:00:00+03:00',
        endsAt: '2026-12-23T17:00:00+03:00',
      };
      const at = (time: string) => jest.setSystemTime(new Date(`2026-12-23T${time}+03:00`));
      const lost = async () => {
        jest.useFakeTimers({
          doNotFake: [
            'setTimeout',
            'clearTimeout',
            'setInterval',
            'clearInterval',
            'setImmediate',
            'clearImmediate',
            'queueMicrotask',
            'nextTick',
            'requestAnimationFrame',
            'cancelAnimationFrame',
            'performance',
          ],
        });
        at('14:47:00');
        questions.addVerdict.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        questions.addVerdict.mockResolvedValue(verdict('v1'));
        const user = await show(competition({}, open));
        const drawer = await openVerdicts(user);
        await fill(user, drawer);
        await user.click(within(drawer).getByRole('button', { name: 'Gönderimi yaz' }));
        expect(await within(drawer).findByRole('alert')).toHaveTextContent(
          '"Tekrar dene" aynı gönderimi (23 Ara 14:47) yollar, ikinci satır yazmaz.',
        );
        return { user, drawer };
      };

      it('goes again as the same request, with its own time, however late', async () => {
        const { user, drawer } = await lost();
        // After the contest too: it was sent during it
        at('17:20:00');
        await user.click(await within(drawer).findByRole('button', { name: 'Tekrar dene' }));
        await waitFor(() => expect(questions.addVerdict).toHaveBeenCalledTimes(2));
        const [first, second] = questions.addVerdict.mock.calls;
        expect(second).toEqual(first);
        expect(first[2].occurredAt).toBe(new Date('2026-12-23T14:47:00+03:00').toISOString());
        await waitFor(() => expect(within(drawer).getByLabelText('Soru')).toHaveValue(''));
      });

      it('is another one once the form changed, typed back the same too', async () => {
        const { user, drawer } = await lost();
        at('15:10:00');
        await user.click(within(drawer).getByRole('button', { name: 'Ret' }));
        expect(within(drawer).queryByRole('button', { name: 'Tekrar dene' })).toBeNull();
        await user.click(within(drawer).getByRole('button', { name: 'Kabul' }));
        await user.click(within(drawer).getByRole('button', { name: 'Gönderimi yaz' }));
        await waitFor(() => expect(questions.addVerdict).toHaveBeenCalledTimes(2));
        const [first, second] = questions.addVerdict.mock.calls;
        expect(second[3]).not.toBe(first[3]);
        expect(second[2]).toEqual({
          ...first[2],
          occurredAt: new Date('2026-12-23T15:10:00+03:00').toISOString(),
        });
      });

      it('is another one after one that was written', async () => {
        const { user, drawer } = await lost();
        await user.click(within(drawer).getByRole('button', { name: 'Tekrar dene' }));
        await waitFor(() => expect(within(drawer).getByLabelText('Soru')).toHaveValue(''));
        await fill(user, drawer);
        await user.click(within(drawer).getByRole('button', { name: 'Gönderimi yaz' }));
        await waitFor(() => expect(questions.addVerdict).toHaveBeenCalledTimes(3));
        const keys = questions.addVerdict.mock.calls.map((call) => call[3]);
        expect(keys[1]).toBe(keys[0]);
        expect(keys[2]).not.toBe(keys[0]);
      });
    });

    it('to a question taken out meanwhile lets go of it', async () => {
      questions.addVerdict.mockRejectedValue(
        refused(400, 'competition_invalid', { reason: 'unknown_item' }),
      );
      const user = await show(competition({ status: 'closed' }));
      const drawer = await openVerdicts(user);
      await fill(user, drawer);
      await user.type(within(drawer).getByLabelText('Gönderim zamanı'), '23.12.2026 14:47');
      questions.list.mockResolvedValue([
        { ...LIST[0], archivedAt: '2026-12-23T15:00:00+03:00' },
        ...LIST.slice(1),
      ]);
      await user.click(within(drawer).getByRole('button', { name: 'Gönderimi yaz' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(
        'Bu soru kaldırılmış; listeden yeniden seç.',
      );
      expect(within(drawer).getByLabelText('Soru')).toHaveValue('');
      expect(within(drawer).queryByRole('option', { name: 'A · Köprüler' })).toBeNull();
    });

    it.each([
      [refused(403, 'own_entrant'), 'Kendi gönderimini değiştiremezsin; başka bir yönetici yapar.'],
      [
        refused(400, 'competition_invalid', { reason: 'verdict_in_future' }),
        'Gönderim zamanı gelecekte; tarihi ve saati denetle.',
      ],
      [
        refused(400, 'competition_invalid', { reason: 'verdict_outside_stage' }),
        'Gönderim zamanı yarışmanın başlangıcı ile bitişi arasında olmalı.',
      ],
    ])('says why core refused it: %#', async (error, words) => {
      questions.addVerdict.mockRejectedValue(error);
      const user = await show(competition({ status: 'closed' }));
      const drawer = await openVerdicts(user);
      await fill(user, drawer);
      await user.type(within(drawer).getByLabelText('Gönderim zamanı'), '23.12.2027 14:47');
      await user.click(within(drawer).getByRole('button', { name: 'Gönderimi yaz' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(words);
    });

    it('is taken back and brought back with a reason, one already back not again', async () => {
      const revokedAt = '2026-12-23T15:00:00+03:00';
      questions.entries.mockResolvedValue([
        verdict('v1', { revokedAt, revokeReason: 'Yanlış kişi' }),
        verdict('v2', { itemId: 'qB', revokedAt, revokeReason: 'Çift' }),
        verdict('v3', { itemId: 'qB', restoresId: 'v2' }),
      ]);
      api.revoke.mockResolvedValue(verdict('v3'));
      api.restoreEntry.mockResolvedValue(verdict('v4'));
      const user = await show();
      await openMenu(user, 'Ada Lovelace', 'Gönderimler…');
      const drawer = await screen.findByRole('dialog', { name: 'Gönderimler' });
      const list = await within(drawer).findByRole('region', { name: 'Yazılmış gönderimler' });
      await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3));
      expect(within(list).getAllByRole('button')).toHaveLength(2);

      await user.click(
        within(list).getByRole('button', {
          name: 'Ada Lovelace, A · Kabul · 23 Ara 14:47: geri getir',
        }),
      );
      let ask = await screen.findByRole('alertdialog', {
        name: 'Ada Lovelace: gönderim geri getirilsin mi?',
      });
      await user.type(within(ask).getByLabelText('Neden'), 'Doğruymuş');
      await user.click(within(ask).getByRole('button', { name: 'Geri getir' }));
      await waitFor(() => expect(api.restoreEntry).toHaveBeenCalledWith('c1', 'v1', 'Doğruymuş'));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());

      await user.click(
        within(list).getByRole('button', {
          name: 'Ada Lovelace, B · Kabul · 23 Ara 14:47: geri al',
        }),
      );
      ask = await screen.findByRole('alertdialog', {
        name: 'Ada Lovelace: gönderim geri alınsın mı?',
      });
      await user.type(within(ask).getByLabelText('Neden'), 'Çift');
      await user.click(within(ask).getByRole('button', { name: 'Geri al' }));
      await waitFor(() => expect(api.revoke).toHaveBeenCalledWith('c1', 'v3', 'Çift'));
    });
  });

  describe('by the IOI rules', () => {
    const IOI = { config: { preset: 'ioi' }, startsAt: undefined, endsAt: undefined };
    const partial = verdict('v1', { verdict: 'rejected', subtasks: [10, 0, 0] });
    const PARTS = [question('A', 1, { config: { subtasks: [10, 30, 60] } }), question('B', 2)];
    beforeEach(() => {
      questions.strategies.mockResolvedValue([MANUAL, ALL_RULES]);
      questions.list.mockResolvedValue(PARTS);
      api.leaderboard.mockResolvedValue(
        board([
          {
            ...ROWS[0],
            score: 40,
            penaltyTime: undefined,
            items: [
              { ...result('A', false, 2), points: 40, subtasks: [10, 30, 0] },
              { ...result('B', true, 1), points: 100, subtasks: [100] },
            ],
          },
          ROWS[1],
        ]),
      );
    });

    it('shows what each part gave', async () => {
      await show(competition({}, IOI));
      expect(
        (await screen.findAllByText('A: 40 puan (10 + 30 + 0), 2 deneme')).length,
      ).toBeGreaterThan(0);
      expect(screen.getAllByText('B: tam puan, 100 puan, 1 deneme').length).toBeGreaterThan(0);
      expect(screen.getByText('10 + 30 + 60')).toBeInTheDocument();
    });

    it('takes a question’s parts, more at the end without asking', async () => {
      questions.entries.mockResolvedValue([partial]);
      questions.update.mockResolvedValue(PARTS[0]);
      const user = await show(competition({ status: 'open' }, IOI));
      await openMenu(user, 'A sorusu', 'Düzenle');
      const drawer = await screen.findByRole('dialog', { name: 'A sorusu' });
      const parts = within(drawer).getByLabelText('Alt görevlerin puanları');
      expect(parts).toHaveValue('10 30 60');
      await waitFor(() =>
        expect(parts).toHaveAccessibleDescription(/Yeni alt görevi sona ekle, sırayı değiştirme\./),
      );
      await user.clear(parts);
      await user.type(parts, '10 x 60');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(/boşlukla ayır: 10 30 60/);
      await user.clear(parts);
      await user.type(parts, '10, 30, 60, 12,5');
      expect(within(drawer).getByText('4 alt görev, toplam 112,5 puan.')).toBeInTheDocument();
      await user.type(within(drawer).getByLabelText('Neden'), 'Unutulmuş');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      await waitFor(() =>
        expect(questions.update).toHaveBeenCalledWith('c1', 'st1', 'qA', {
          config: { subtasks: [10, 30, 60, 12.5] },
          reason: 'Unutulmuş',
        }),
      );
    });

    it('asks before a part is put in between once something was written', async () => {
      questions.entries.mockResolvedValue([partial]);
      questions.update.mockResolvedValue(PARTS[0]);
      const user = await show(competition({ status: 'open' }, IOI));
      await openMenu(user, 'A sorusu', 'Düzenle');
      const drawer = await screen.findByRole('dialog', { name: 'A sorusu' });
      const parts = within(drawer).getByLabelText('Alt görevlerin puanları');
      await user.clear(parts);
      await user.type(parts, '10 20 30 60');
      await user.type(within(drawer).getByLabelText('Neden'), 'Eksikti');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      const ask = await screen.findByRole('alertdialog', {
        name: 'Alt görev listesi değişsin mi?',
      });
      expect(ask).toHaveTextContent('Eski liste: 10 + 30 + 60. Yeni liste: 10 + 20 + 30 + 60.');
      expect(questions.update).not.toHaveBeenCalled();
      await user.click(within(ask).getByRole('button', { name: 'Yine de kaydet' }));
      await waitFor(() =>
        expect(questions.update).toHaveBeenCalledWith('c1', 'st1', 'qA', {
          config: { subtasks: [10, 20, 30, 60] },
          reason: 'Eksikti',
        }),
      );
    });

    it('asks when points alone are put right too: who had them all keeps the old ones', async () => {
      questions.entries.mockResolvedValue([partial]);
      const user = await show(competition({ status: 'open' }, IOI));
      await openMenu(user, 'A sorusu', 'Düzenle');
      const drawer = await screen.findByRole('dialog', { name: 'A sorusu' });
      const parts = within(drawer).getByLabelText('Alt görevlerin puanları');
      await user.clear(parts);
      await user.type(parts, '20 40 40');
      expect(within(drawer).getByText(/sırayı değiştirme/)).toBeInTheDocument();
      await user.type(within(drawer).getByLabelText('Neden'), 'Yanlış yazıldı');
      await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
      expect(
        await screen.findByRole('alertdialog', { name: 'Alt görev listesi değişsin mi?' }),
      ).toHaveTextContent(
        'Yazılmış puanlar aynen kalır; alt görevi tam yapan da eski puanında kalır.',
      );
      expect(questions.update).not.toHaveBeenCalled();
    });

    it('does not warn where no part has points yet', async () => {
      questions.entries.mockResolvedValue([
        verdict('v1'),
        verdict('v2', { itemId: 'qB', verdict: 'rejected', subtasks: [50] }),
        { ...partial, id: 'v3', revokedAt: '2026-12-23T15:00:00+03:00' },
      ]);
      const user = await show(competition({ status: 'open' }, IOI));
      await waitFor(() => expect(questions.entries).toHaveBeenCalled());
      await openMenu(user, 'A sorusu', 'Düzenle');
      const drawer = await screen.findByRole('dialog', { name: 'A sorusu' });
      expect(within(drawer).queryByText(/sırayı değiştirme/)).not.toBeInTheDocument();
    });

    it('writes what a submission got from each part', async () => {
      questions.entries.mockResolvedValue([
        verdict('v1', { verdict: 'rejected', subtasks: [10, 12.5, 0] }),
      ]);
      questions.addVerdict.mockResolvedValue(verdict('v2'));
      const user = await show(competition({}, IOI));
      const drawer = await openVerdicts(user);
      expect(
        await within(drawer).findByText('A · 22,5 puan (10 + 12,5 + 0) · 23 Ara 14:47'),
      ).toBeInTheDocument();
      await user.selectOptions(within(drawer).getByLabelText('Katılımcı'), 'Ada Lovelace');
      await user.selectOptions(within(drawer).getByLabelText('Soru'), 'A');
      await user.click(within(drawer).getByRole('button', { name: 'Kısmi ya da 0' }));
      const send = within(drawer).getByRole('button', { name: 'Gönderimi yaz' });
      const second = within(drawer).getByLabelText('2. alt görev / 30');
      await user.type(second, '31');
      await user.click(send);
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(
        '2. alt görev: 0 ile 30 arasında bir sayı yaz.',
      );
      await user.clear(second);
      await user.type(second, '30');
      await user.type(within(drawer).getByLabelText('1. alt görev / 10'), '10');
      const third = within(drawer).getByLabelText('3. alt görev / 60');
      await user.type(third, '60');
      await user.click(send);
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(
        'Hepsi tamsa sonuç "Tam puan" olmalı.',
      );
      await user.clear(third);
      await user.click(send);
      await waitFor(() =>
        expect(questions.addVerdict).toHaveBeenCalledWith(
          'c1',
          'st1',
          expect.objectContaining({ itemId: 'qA', verdict: 'rejected', subtasks: [10, 30, 0] }),
          expect.any(String),
        ),
      );
      // A full one carries no parts
      await waitFor(() => expect(within(drawer).getByLabelText('Soru')).toHaveValue(''));
      await user.selectOptions(within(drawer).getByLabelText('Soru'), 'B');
      await user.click(within(drawer).getByRole('button', { name: 'Tam puan' }));
      await user.click(send);
      await waitFor(() => expect(questions.addVerdict).toHaveBeenCalledTimes(2));
      expect(questions.addVerdict.mock.calls[1][2]).not.toHaveProperty('subtasks');
    });
  });

  it('by the AtCoder rules takes a typed time to the second', async () => {
    questions.strategies.mockResolvedValue([MANUAL, ALL_RULES]);
    questions.entries.mockResolvedValue([
      verdict('v1', { occurredAt: '2026-12-23T14:47:09+03:00' }),
    ]);
    questions.addVerdict.mockResolvedValue(verdict('v2'));
    const user = await show(competition({ status: 'closed' }, { config: { preset: 'atcoder' } }));
    const drawer = await openVerdicts(user);
    expect(await within(drawer).findByText('A · Kabul · 23 Ara 14:47:09')).toBeInTheDocument();
    await user.selectOptions(within(drawer).getByLabelText('Katılımcı'), 'Ada Lovelace');
    await user.selectOptions(within(drawer).getByLabelText('Soru'), 'A · Köprüler');
    await user.click(within(drawer).getByRole('button', { name: 'Kabul' }));
    await user.type(within(drawer).getByLabelText('Gönderim zamanı'), '23.12.2026 14:47');
    const second = within(drawer).getByLabelText('Saniye');
    await user.type(second, '75');
    await user.click(within(drawer).getByRole('button', { name: 'Gönderimi yaz' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('Saniye 0 ile 59');
    await user.clear(second);
    await user.type(second, '33');
    await user.click(within(drawer).getByRole('button', { name: 'Gönderimi yaz' }));
    await waitFor(() => expect(questions.addVerdict).toHaveBeenCalled());
    expect(questions.addVerdict.mock.calls[0][2].occurredAt).toBe(
      new Date('2026-12-23T14:47:33+03:00').toISOString(),
    );
  });

  it('by the AtCoder rules shows the seconds, and no penalty of a question', async () => {
    questions.strategies.mockResolvedValue([MANUAL, ALL_RULES]);
    questions.list.mockResolvedValue([question('A', 1, { config: { points: 300 } })]);
    api.leaderboard.mockResolvedValue(
      board([
        {
          ...ROWS[0],
          penaltyTime: undefined,
          penaltySeconds: 963,
          items: [{ ...result('A', true, 2, 11), points: 300 }],
        },
        ROWS[1],
      ]),
    );
    await show(competition({}, { config: { preset: 'atcoder' } }));
    expect(await screen.findByText('ceza süresi 16:03')).toBeInTheDocument();
    expect(
      screen.getAllByText('A: çözüldü, 2 deneme, 11. dakika, 300 puan').length,
    ).toBeGreaterThan(0);
  });

  it('has its submissions and the changes of its scoring in the history', async () => {
    api.entries.mockResolvedValue([verdict('v1', { verdict: 'compile_error' })]);
    api.history.mockResolvedValue([
      {
        id: 'h1',
        kind: 'updated',
        at: '2026-12-23T15:00:00+03:00',
        actorName: 'Leyla Lider',
        data: {
          fields: ['items.config'],
          changes: [{ field: 'items.config', from: { points: 100 }, to: { points: 1000 } }],
          itemId: 'qA',
          reason: 'Yanlış yazıldı',
        },
      },
    ]);
    const user = await show();
    await pickCommand(user, 'Geçmiş');
    expect(await screen.findByText('A sorusu: puan 100 → 1.000')).toBeInTheDocument();
    expect(screen.getByText('Neden: Yanlış yazıldı')).toBeInTheDocument();
    expect(
      await screen.findByText(/Ada Lovelace:.*A · Derleme hatası · 23 Ara 14:47/),
    ).toBeInTheDocument();
  });
});
