import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { questionsApi } from '@/lib/api/competition-questions';
import { awardsApi } from '@/lib/api/competition-awards';
import { competitionsApi, type Competition, type CompetitionEntry } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { pickCommand } from '@/test/competition-menu';
import { scoreCore } from '@/test/score-core';

jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: async () => ({}) } }));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));
jest.mock('@/lib/api/events', () => ({ eventsApi: { list: jest.fn() } }));
jest.mock('@/lib/api/competition-awards', () => ({
  ...jest.requireActual('@/lib/api/competition-awards'),
  awardsApi: {
    list: jest.fn(),
    certificates: jest.fn(),
  },
}));
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: {
    listByEvent: jest.fn(),
    get: jest.fn(),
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
  questionsApi: { strategies: jest.fn(), list: jest.fn(), entries: jest.fn() },
}));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;
const certificates = awardsApi.certificates as jest.MockedFunction<typeof awardsApi.certificates>;
const awards = awardsApi.list as jest.MockedFunction<typeof awardsApi.list>;
const questions = questionsApi as jest.Mocked<typeof questionsApi>;

const MANUAL = { key: 'manual', title: 'Elle puan', presets: [], configSchema: {} };
const PROBLEMS = { key: 'problems', title: 'Sorular', presets: [], configSchema: {} };
const competition = (values: Partial<Competition> = {}, stage: object = {}): Competition => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'GECEKODU',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'individual',
  status: 'closed',
  stages: [{ id: 'st1', position: 1, strategy: 'manual', config: {}, ...stage }],
  createdAt: '',
  updatedAt: '',
  publicResults: true,
  latestResult: { version: 1, publishedAt: '2026-10-02T17:00:00Z' },
  unpublishedChanges: false,
  can: { publish: true, assignStaff: false, archive: false },
  ...values,
});
const PEOPLE = [
  { entrantId: 'n1', displayName: 'Ada Lovelace' },
  { entrantId: 'n2', displayName: 'Grace Hopper' },
  { entrantId: 'n3', displayName: 'Kediler', kind: 'team' },
];
const entry = (
  id: string,
  entrantId: string,
  points: number | null,
  values: Partial<CompetitionEntry> = {},
): CompetitionEntry => ({ id, entrantId, points, recordedAt: '2026-10-02T16:00:00Z', ...values });
const REVOKED = { revokedAt: '2026-10-02T16:30:00Z', revokeReason: 'Yanlış kişi' };
const LEDGER = [
  entry('x1', 'n1', 50, REVOKED),
  // Corrected: the live one is replaced in the ranking, by hand
  entry('x2', 'n2', 40, REVOKED),
  entry('x3', 'n2', 45, { replacesId: 'x2' }),
  entry('x4', 'n3', 30.5, REVOKED),
];

let core: ReturnType<typeof scoreCore>;
const button = (name: string) => screen.queryByRole('button', { name });
const UNPUBLISHED = 'İlan edilmemiş değişiklik';
const ADA = 'Ada Lovelace, 50 puan: geri getir';

/** As coreFetch hands on what core refuses with. */
async function restored(_id: string, entryId: string, reason: string) {
  try {
    return core.restore(entryId, { reason });
  } catch (refusal) {
    const { status, code, ...fields } = refusal as { status: number; code: string };
    throw new ProblemError(status, 'Core title', { code, detail: 'Core detail', fields });
  }
}

async function show(of = competition(), canManage = true) {
  api.listByEvent.mockResolvedValue([of]);
  api.get.mockResolvedValue({ ...of, unpublishedChanges: true });
  const user = userEvent.setup();
  render(<CompetitionBoard eventId="e1" canManage={canManage} />);
  await screen.findAllByText('Grace Hopper');
  const plain = screen.queryByRole('button', { name: 'Geçmiş' });
  if (plain) await user.click(plain);
  else await pickCommand(user, 'Geçmiş');
  await screen.findByText('Ada Lovelace: 50');
  return user;
}

async function ask(user: ReturnType<typeof userEvent.setup>, name = ADA) {
  await user.click(await screen.findByRole('button', { name }));
  const question = await screen.findByRole('alertdialog');
  await user.type(within(question).getByLabelText('Neden'), ' Doğruymuş ');
  return question;
}
const send = (user: ReturnType<typeof userEvent.setup>, question: HTMLElement) =>
  user.click(within(question).getByRole('button', { name: 'Geri getir' }));

describe('bringing back a score that was revoked', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    window.history.replaceState(null, '', '/events/e1/competition');
    core = scoreCore(PEOPLE, LEDGER);
    api.leaderboard.mockImplementation(async () => core.leaderboard());
    api.entries.mockImplementation(async () => core.entries());
    api.restoreEntry.mockImplementation(restored);
    for (const read of [api.entrants, api.adjustments, api.history, api.results, api.staff])
      (read as jest.Mock).mockResolvedValue([]);
    awards.mockResolvedValue([]);
    certificates.mockResolvedValue({
      canIssue: false,
      mailOn: true,
      awards: [],
      batches: [],
      certificates: [],
    });
    questions.strategies.mockResolvedValue([MANUAL, PROBLEMS]);
    questions.list.mockResolvedValue([]);
    questions.entries.mockResolvedValue([]);
  });

  it('asks why, then the history, the ranking and the status line have it', async () => {
    const user = await show();
    expect(await screen.findByRole('button', { name: ADA })).toBeInTheDocument();
    expect(button('Kediler, 30,5 puan: geri getir')).toBeInTheDocument();
    // Has another score, which core does not replace unasked
    expect(button('Grace Hopper, 40 puan: geri getir')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Ada Lovelace: puan')).toHaveValue('');
    expect(screen.queryByText(UNPUBLISHED)).not.toBeInTheDocument();

    await user.click(button(ADA)!);
    const question = await screen.findByRole('alertdialog', {
      name: 'Ada Lovelace: 50 puan geri getirilsin mi?',
    });
    await send(user, question);
    expect(await within(question).findByRole('alert')).toHaveTextContent('Neden gerekli.');
    expect(api.restoreEntry).not.toHaveBeenCalled();
    await user.type(within(question).getByLabelText('Neden'), ' Doğruymuş ');
    await send(user, question);
    expect(await screen.findByText('Ada Lovelace: 50 puan geri getirildi')).toBeInTheDocument();
    expect(api.restoreEntry.mock.calls).toEqual([['c1', 'x1', 'Doğruymuş']]);
    await waitFor(() => expect(question).not.toBeInTheDocument());
    // The old row stays struck through, the new one is live
    expect(screen.getAllByText('Ada Lovelace: 50')).toHaveLength(2);
    expect(button(ADA)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Ada Lovelace: puan')).toHaveValue('50');
    expect(screen.getByText(UNPUBLISHED)).toBeInTheDocument();
    // The keyboard goes on from the history
    const list = screen.getByText('Puan geçmişi').closest<HTMLElement>('[tabindex="-1"]')!;
    await waitFor(() => expect(list).toContainElement(document.activeElement as HTMLElement));
  });

  it('reads the table outside, the awards and their certificates again', async () => {
    awards.mockResolvedValue([
      {
        id: 'a1',
        title: 'Birincilik',
        kind: 'rank_range',
        rankFrom: 1,
        rankTo: 1,
        position: 1,
        recipients: [],
        published: true,
        createdAt: '',
        updatedAt: '',
      },
    ]);
    let state: 'live' | 'published' = 'live';
    api.leaderboard.mockImplementation(async () => ({
      ...core.leaderboard(),
      public: { state, audience: 'everyone' },
    }));
    const user = await show(competition({}, { visibility: 'live' }));
    expect(await screen.findByText('Herkes görüyor.')).toBeInTheDocument();
    expect(await screen.findByText('Şu an 1 kişi: Grace Hopper')).toBeInTheDocument();
    const question = await ask(user);
    // Published meanwhile by somebody else
    state = 'published';
    certificates.mockClear();
    await send(user, question);
    expect(await screen.findByText('Herkes son ilan edilen sonucu görüyor.')).toBeInTheDocument();
    expect(await screen.findByText('Şu an 1 kişi: Ada Lovelace')).toBeInTheDocument();
    expect(certificates).toHaveBeenCalledWith('c1');
  });

  it('says which score was written meanwhile, and leaves it', async () => {
    const user = await show();
    const question = await ask(user);
    core.score('n1', 60);
    await send(user, question);
    expect(await within(question).findByRole('alert')).toHaveTextContent(
      'Bu arada 60 puan yazılmış; geri getirilmedi. Geçerli olan 50 ise puanı sıralamada düzelt.',
    );
    expect(screen.getByLabelText('Ada Lovelace: puan')).toHaveValue('60');
    await user.click(within(question).getByRole('button', { name: 'Vazgeç' }));
    expect(button(ADA)).not.toBeInTheDocument();
  });

  it('says it may be written when the answer is lost, and writes it once', async () => {
    const user = await show();
    const question = await ask(user);
    api.restoreEntry.mockImplementationOnce(async (...sent) => {
      await restored(...sent);
      throw new TypeError('Failed to fetch');
    });
    await send(user, question);
    expect(await within(question).findByRole('alert')).toHaveTextContent(
      'Yanıt gelmedi; puan geri getirilmiş olabilir. Puan geçmişinden denetle.',
    );
    expect(screen.getAllByText('Ada Lovelace: 50')).toHaveLength(2);
    await send(user, question);
    await waitFor(() =>
      expect(within(question).getByRole('alert')).toHaveTextContent(
        'Bu puan zaten geri getirilmiş; tablo yenilendi.',
      ),
    );
    expect(core.entries()).toHaveLength(LEDGER.length + 1);
  });

  it('reads the history again even where the ranking cannot be', async () => {
    const user = await show();
    const question = await ask(user);
    api.leaderboard.mockRejectedValue(new ProblemError(503, 'Service Unavailable'));
    await send(user, question);
    await waitFor(() => expect(screen.getAllByText('Ada Lovelace: 50')).toHaveLength(2));
    expect(button(ADA)).not.toBeInTheDocument();
  });

  it.each<[string, string, () => void, string]>([
    [
      'their own',
      ADA,
      () => (core = scoreCore(PEOPLE, LEDGER, { own: 'n1' })),
      'Kendi puanını geri getiremezsin; başka bir yönetici getirir.',
    ],
    [
      'their own team’s',
      'Kediler, 30,5 puan: geri getir',
      () => (core = scoreCore(PEOPLE, LEDGER, { own: 'n3' })),
      'Kendi takımının puanını geri getiremezsin; başka bir yönetici getirir.',
    ],
    [
      'of who left',
      ADA,
      () => core.withdraw('n1'),
      'Bu kişi artık yarışmada değil; puan geri getirilmedi.',
    ],
    ['once cancelled', ADA, () => core.cancel(), 'Yarışma iptal edilmiş; puan geri getirilmez.'],
  ])('says why it is refused: %s', async (_, name, meanwhile, text) => {
    const user = await show();
    const question = await ask(user, name);
    act(() => void meanwhile());
    await send(user, question);
    expect(await within(question).findByRole('alert')).toHaveTextContent(text);
  });

  it('is offered to its staff', async () => {
    await show(competition(), false);
    expect(await screen.findByRole('button', { name: ADA })).toBeInTheDocument();
  });

  it.each<[string, Competition, boolean]>([
    [
      'who only reads',
      competition({ can: { publish: false, assignStaff: false, archive: false } }),
      false,
    ],
    ['a cancelled competition', competition({ status: 'cancelled' }), true],
    ['a Stage scored by questions', competition({}, { strategy: 'problems' }), true],
  ])('has no button for %s', async (_, of, canManage) => {
    await show(of, canManage);
    await waitFor(() => expect(questions.strategies).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.getAllByText('Geri alındı: Yanlış kişi').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /geri getir$/ })).not.toBeInTheDocument();
  });

  it('has no button over a core that may not bring one back', async () => {
    questions.strategies.mockResolvedValue([]);
    await show();
    await act(async () => undefined);
    expect(screen.queryByRole('button', { name: /geri getir$/ })).not.toBeInTheDocument();
  });

  it('says that the scoring rules could not be read, and has the button once they are', async () => {
    questions.strategies.mockRejectedValueOnce(new ProblemError(503, 'Service Unavailable'));
    const user = await show();
    const why = await screen.findByText(/^Puanlama kuralları yüklenemedi;/);
    expect(button(ADA)).not.toBeInTheDocument();
    await user.click(within(why.parentElement!).getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByRole('button', { name: ADA })).toBeInTheDocument();
    expect(why).not.toBeInTheDocument();
  });

  it.each<[string, number, Competition]>([
    ['over an older core', 404, competition()],
    [
      'to who only reads',
      503,
      competition({ can: { publish: false, assignStaff: false, archive: false } }),
    ],
  ])('says nothing of the rules %s', async (_, status, of) => {
    questions.strategies.mockRejectedValue(new ProblemError(status, 'Core title'));
    await show(of, status === 404);
    await waitFor(() => expect(questions.strategies).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.queryByText(/^Puanlama kuralları yüklenemedi;/)).not.toBeInTheDocument();
  });

  it('has none on who left the ranking', async () => {
    core.withdraw('n3');
    await show();
    expect(await screen.findByRole('button', { name: ADA })).toBeInTheDocument();
    expect(button('Kediler, 30,5 puan: geri getir')).not.toBeInTheDocument();
  });
});
