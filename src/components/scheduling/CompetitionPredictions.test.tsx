import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { predictionsApi, type MetricKey, type Prediction } from '@/lib/api/competition-predictions';
import { questionsApi } from '@/lib/api/competition-questions';
import { stagesApi } from '@/lib/api/competition-stages';
import { competitionsApi, type Competition, type Leaderboard } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { pickCommand } from '@/test/competition-menu';
import { MANUAL, METRIC, PROBLEMS } from '@/test/competition-strategies';

jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: async () => ({}) } }));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));
jest.mock('@/lib/api/events', () => ({ eventsApi: { list: jest.fn() } }));
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: {
    listByEvent: jest.fn(),
    get: jest.fn(),
    entries: jest.fn(),
    entrants: jest.fn(),
    adjustments: jest.fn(),
    history: jest.fn(),
    leaderboard: jest.fn(),
    previewResult: jest.fn(),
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
    entries: jest.fn(),
  },
}));
jest.mock('@/lib/api/competition-stages', () => ({
  ...jest.requireActual('@/lib/api/competition-stages'),
  stagesApi: { advancements: jest.fn(), setComposite: jest.fn() },
}));
jest.mock('@/lib/api/competition-predictions', () => ({
  ...jest.requireActual('@/lib/api/competition-predictions'),
  predictionsApi: { key: jest.fn(), uploadKey: jest.fn(), setKey: jest.fn(), list: jest.fn() },
}));

// jsdom has no TextDecoder
jest.mock('@/lib/result-import', () => ({
  ...jest.requireActual('@/lib/result-import'),
  heldText: async (file: File) => (file.name === 'bozuk.csv' ? 'unreadable' : file),
}));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;
const questions = questionsApi as jest.Mocked<typeof questionsApi>;
const stages = stagesApi as jest.Mocked<typeof stagesApi>;
const predictions = predictionsApi as jest.Mocked<typeof predictionsApi>;

const STAGE = {
  id: 'st1',
  position: 1,
  strategy: 'metric',
  config: { preset: 'kaggle', metric: 'accuracy' },
  visibility: 'live' as const,
};
const competition = (values: Partial<Competition> = {}, stage: object = {}): Competition => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'AILAB',
  name: 'Tahmin yarışı',
  description: '',
  entrantMode: 'individual',
  status: 'running',
  stages: [{ ...STAGE, ...stage }],
  createdAt: '',
  updatedAt: '',
  publicResults: true,
  latestResult: null,
  can: { publish: true, assignStaff: false, archive: false },
  ...values,
});
const KEY: MetricKey = {
  columns: ['id', 'label'],
  rows: 1000,
  publicRows: 300,
  ready: true,
  locked: false,
  updatedAt: '2026-10-02T10:00:00Z',
};
const BOARD: Leaderboard = {
  competitionId: 'c1',
  stageId: 'st1',
  strategy: 'metric',
  public: { state: 'live', audience: 'everyone' },
  aheadOfPublic: true,
  rows: [
    {
      rank: 1,
      entrantId: 'n1',
      displayName: 'Ada Lovelace',
      score: 85.125,
      rawScore: 85.125,
      publicScore: 81.5,
      entryId: null,
    },
    {
      rank: null,
      entrantId: 'n2',
      displayName: 'Grace Hopper',
      score: null,
      rawScore: null,
      entryId: null,
    },
  ],
};
const sent = (id: string, values: Partial<Prediction> = {}): Prediction => ({
  id,
  entrantId: 'n1',
  submittedAt: '2026-10-02T15:12:05Z',
  state: 'scored',
  publicScore: 81.5,
  privateScore: 85.125,
  final: false,
  fileRemoved: false,
  ...values,
});
const refused = (status: number, code: string, fields = {}) =>
  new ProblemError(status, 'x', { code, fields });
const csv = (name = 'anahtar.csv') => new File(['id,label\n1,kedi\n2,kopek\n'], name);

async function show(of = competition(), canManage = true) {
  api.listByEvent.mockResolvedValue([of]);
  api.get.mockResolvedValue(of);
  const user = userEvent.setup();
  const page = render(<CompetitionBoard eventId="e1" canManage={canManage} />);
  await screen.findByText('Grace Hopper');
  return { user, ...page };
}
type User = ReturnType<typeof userEvent.setup>;
const openKey = async (user: User, name = 'Anahtar yükle') => {
  await user.click(await screen.findByRole('button', { name }));
  return screen.findByRole('dialog', { name: /^Cevap anahtarı/ });
};
const card = async () =>
  (await screen.findByRole('heading', { name: 'Cevap anahtarı' })).closest('section') ??
  document.body;

beforeAll(() => {
  if (!window.PointerEvent) window.PointerEvent = MouseEvent as typeof PointerEvent;
});
beforeEach(() => {
  jest.resetAllMocks();
  window.history.replaceState(null, '', '/');
  api.entries.mockResolvedValue([]);
  api.entrants.mockResolvedValue([]);
  api.adjustments.mockResolvedValue([]);
  api.history.mockResolvedValue([]);
  api.results.mockResolvedValue([]);
  // Each read is another answer
  api.leaderboard.mockImplementation(async () => ({ ...BOARD }));
  questions.strategies.mockResolvedValue([MANUAL, PROBLEMS, METRIC]);
  questions.list.mockResolvedValue([]);
  questions.entries.mockResolvedValue([]);
  stages.advancements.mockResolvedValue([]);
  predictions.key.mockResolvedValue({ key: KEY });
  predictions.list.mockResolvedValue([]);
});

describe('while core takes no predictions', () => {
  it('nothing of them is asked for or drawn by hand', async () => {
    questions.strategies.mockResolvedValue([MANUAL, PROBLEMS]);
    const { user } = await show(competition({}, { strategy: 'manual', config: {} }));
    expect(screen.queryByText('Cevap anahtarı')).toBeNull();
    expect(screen.queryByText('Gizli puan')).toBeNull();
    expect(screen.getByRole('heading', { name: 'İlk sıradakiler' })).toBeInTheDocument();
    await pickCommand(user, 'Puanlama…');
    const method = await screen.findByRole('combobox', { name: 'Yöntem' });
    expect(within(method).queryByRole('option', { name: /Tahmin/ })).toBeNull();
    expect(predictions.key).not.toHaveBeenCalled();
  });

  it('a Stage that has the method keeps its table alone', async () => {
    predictions.key.mockResolvedValue(null);
    const { user } = await show();
    await waitFor(() => expect(predictions.key).toHaveBeenCalled());
    expect(screen.queryByRole('heading', { name: 'Cevap anahtarı' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Ada Lovelace: eylemler' }));
    expect(screen.queryByRole('menuitem', { name: 'Tahminler…' })).toBeNull();
  });
});

describe('the answer key', () => {
  it('is told by what is known of it', async () => {
    await show();
    expect(await screen.findByText('Anahtar ayarlandı')).toBeInTheDocument();
    const text = (await card()).textContent;
    expect(text).toContain('1.000 satır, 300 satırı genel puanda · sütunlar: id, label');
    expect(text).toContain(
      'Doğruluk · genel puan: satırların %30 kadarı · günde 5 dosya · sonuç için 2 seçim',
    );
    expect(text).toContain('Puanlanmış tahmini olmayan sıralanmaz.');
  });

  it('is asked for while there is none, and again after another metric', async () => {
    predictions.key.mockResolvedValue({ key: null });
    const { unmount } = await show();
    expect(await screen.findByText('Anahtar yok')).toBeInTheDocument();
    unmount();
    predictions.key.mockResolvedValue({ key: { ...KEY, ready: false } });
    await show();
    expect(await screen.findByText('Anahtarı yeniden yükle')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anahtarı değiştir' })).toBeInTheDocument();
  });

  it('says once how the file is written, also when it was refused for that', async () => {
    predictions.key.mockResolvedValue({ key: null });
    predictions.uploadKey.mockResolvedValue({ id: 'm1' } as never);
    predictions.setKey.mockRejectedValue(
      refused(422, 'metric_key_invalid', { reason: 'unreadable', line: 1 }),
    );
    const { user } = await show();
    const drawer = await openKey(user);
    expect(within(drawer).getByText('Örnek')).toBeInTheDocument();
    await user.upload(within(drawer).getByLabelText('Cevap anahtarı (CSV)'), csv());
    expect(await within(drawer).findAllByText(/anahtar\.csv/)).toHaveLength(1);
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await within(drawer).findByText(/^1\. satır/);
    expect(within(drawer).getAllByText(/Excel/)).toHaveLength(1);
  });

  it('is uploaded, then set', async () => {
    predictions.key.mockResolvedValue({ key: null });
    predictions.uploadKey.mockResolvedValue({ id: 'm1' } as never);
    predictions.setKey.mockResolvedValue({ key: KEY });
    const { user } = await show();
    const drawer = await openKey(user);
    expect(drawer).toHaveTextContent('Ayraç virgül, ondalık nokta olmalı.');
    await user.upload(within(drawer).getByLabelText('Cevap anahtarı (CSV)'), csv());
    await within(drawer).findByText('Seçilen: anahtar.csv');
    predictions.key.mockResolvedValue({ key: KEY });
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Cevap anahtarı yükle' })).toBeNull(),
    );
    expect(predictions.uploadKey.mock.lastCall![0].name).toBe('anahtar.csv');
    expect(predictions.setKey).toHaveBeenCalledWith('c1', 'st1', 'm1');
    expect(await screen.findByText('Anahtar ayarlandı')).toBeInTheDocument();
  });

  it.each([
    [
      { reason: 'unreadable', line: 1 },
      /^1\. satır: okunamadı\. Virgülle ayrılmış iki değer olmalı/,
    ],
    [{ reason: 'unreadable' }, /^Dosya okunamadı ya da boş\./],
    [{ reason: 'columns', line: 1 }, /^1\. satır: ilk satıra iki ayrı sütun adı yaz/],
    [{ reason: 'row_count' }, /en az 2, en çok 200\.000 satır/],
    [{ reason: 'row_twice', line: 42 }, '42. satır: bu kimlik daha önce geçiyor.'],
    [{ reason: 'value', line: 7 }, '7. satır: kimlik ya da değer boş.'],
  ])('is refused with its line: %j', async (fields, text) => {
    predictions.key.mockResolvedValue({ key: null });
    predictions.uploadKey.mockResolvedValue({ id: 'm1' } as never);
    predictions.setKey.mockRejectedValue(refused(422, 'metric_key_invalid', fields));
    const { user } = await show();
    const drawer = await openKey(user);
    await user.upload(within(drawer).getByLabelText('Cevap anahtarı (CSV)'), csv());
    await within(drawer).findByText('Seçilen: anahtar.csv');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(await within(drawer).findByText(text)).toBeInTheDocument();
  });

  it('is not sent when it is no text', async () => {
    predictions.key.mockResolvedValue({ key: null });
    const { user } = await show();
    const drawer = await openKey(user);
    const file = within(drawer).getByLabelText('Cevap anahtarı (CSV)');
    await user.upload(file, csv('bozuk.csv'));
    expect(
      await within(drawer).findByText('Dosya okunamadı. UTF-8 CSV olarak kaydedip yeniden yükle.'),
    ).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(predictions.uploadKey).not.toHaveBeenCalled();
  });

  it('is not uploaded twice when the answer was lost', async () => {
    predictions.key.mockResolvedValue({ key: null });
    predictions.uploadKey.mockResolvedValue({ id: 'm1' } as never);
    predictions.setKey.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    predictions.setKey.mockResolvedValueOnce({ key: KEY });
    const { user } = await show();
    const drawer = await openKey(user);
    await user.upload(within(drawer).getByLabelText('Cevap anahtarı (CSV)'), csv());
    await within(drawer).findByText('Seçilen: anahtar.csv');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await within(drawer).findByText(/anahtar kaydedilmiş olabilir/);
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Cevap anahtarı yükle' })).toBeNull(),
    );
    expect(predictions.uploadKey).toHaveBeenCalledTimes(1);
    expect(predictions.setKey).toHaveBeenCalledTimes(2);
  });

  it('stays once a prediction came, with the metric and the public share', async () => {
    predictions.key.mockResolvedValue({ key: { ...KEY, locked: true } });
    const { user } = await show();
    expect(await screen.findByText(/^Sırada ya da puanlanmış tahmin var/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Anahtarı değiştir' })).toBeNull();
    await pickCommand(user, 'Puanlama…');
    const drawer = await screen.findByRole('dialog', { name: 'Puanlama' });
    expect(within(drawer).getByRole('combobox', { name: 'Yöntem' })).toBeDisabled();
    expect(within(drawer).getByRole('combobox', { name: 'Ölçüt' })).toBeDisabled();
    const share = within(drawer).getByRole('textbox', { name: 'Genel puanın payı' });
    expect(share).toBeDisabled();
    expect(share).toHaveAccessibleDescription(/Sırada ya da puanlanmış tahmin var/);
    expect(within(drawer).getByRole('textbox', { name: 'Günlük gönderim' })).toBeEnabled();
  });

  it('is refused to an organizer who competes, who sees no private score', async () => {
    api.leaderboard.mockRejectedValue(refused(403, 'competes_here'));
    predictions.uploadKey.mockResolvedValue({ id: 'm1' } as never);
    predictions.setKey.mockRejectedValue(refused(403, 'competes_here'));
    api.listByEvent.mockResolvedValue([competition()]);
    api.get.mockResolvedValue(competition());
    render(<CompetitionBoard eventId="e1" canManage />);
    expect(
      await screen.findByText(/gizli puanları ilk ilandan önce göremezsin/),
    ).toBeInTheDocument();
    expect(await screen.findByText('Anahtar ayarlandı')).toBeInTheDocument();
    // Said before a file is picked, not after it went up
    expect(screen.getByText(/cevap anahtarını başka bir yönetici yükler/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Anahtar/ })).not.toBeInTheDocument();
  });

  it('is refused to an organizer who was made to compete while its file was picked', async () => {
    const { user } = await show();
    const drawer = await openKey(user, 'Anahtarı değiştir');
    await user.upload(within(drawer).getByLabelText('Cevap anahtarı (CSV)'), csv());
    await within(drawer).findByText('Seçilen: anahtar.csv');
    predictions.uploadKey.mockResolvedValue({ id: 'm1' } as never);
    predictions.setKey.mockRejectedValue(refused(403, 'competes_here'));
    api.leaderboard.mockRejectedValue(refused(403, 'competes_here'));
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Anahtarı değiştir' })).not.toBeInTheDocument(),
    );
    expect(
      screen.getAllByText(/cevap anahtarını başka bir yönetici yükler/).length,
    ).toBeGreaterThan(0);
  });

  it.each([
    ['the key', 'Anahtarı değiştir', 'Cevap anahtarını değiştir'],
    ['what somebody sent', 'Tahminler…', 'Ada Lovelace: tahminler'],
  ])('does not open %s by itself once the ranking is told again', async (_, item, name) => {
    const { user } = await show();
    await screen.findByText('Anahtar ayarlandı');
    let refuse = () => {};
    api.leaderboard.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          refuse = () => reject(refused(403, 'competes_here'));
        }),
    );
    await pickCommand(user, 'Yenile');
    if (item === 'Tahminler…') {
      await user.click(screen.getByRole('button', { name: 'Ada Lovelace: eylemler' }));
      await user.click(await screen.findByRole('menuitem', { name: item }));
    } else await user.click(screen.getByRole('button', { name: item }));
    expect(await screen.findByRole('dialog', { name })).toBeInTheDocument();
    await act(async () => refuse());
    await waitFor(() => expect(screen.queryByRole('dialog', { name })).not.toBeInTheDocument());
    api.leaderboard.mockImplementation(async () => ({ ...BOARD }));
    await pickCommand(user, 'Yenile');
    expect(await screen.findByRole('button', { name: 'Anahtarı değiştir' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name })).not.toBeInTheDocument();
  });

  it('is not asked for by who only reads', async () => {
    await show(competition({ can: { publish: false, assignStaff: false, archive: false } }), false);
    expect(predictions.key).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Cevap anahtarı' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ada Lovelace: eylemler' })).toBeNull();
  });
});

describe('the scoring', () => {
  it('takes a share between 0 and 1, and the hours', async () => {
    questions.updateStage.mockResolvedValue(competition());
    const { user } = await show(competition({ status: 'open' }));
    await pickCommand(user, 'Puanlama…');
    const drawer = await screen.findByRole('dialog', { name: 'Puanlama' });
    expect(drawer).toHaveTextContent('yalnız bu saatler arasında gönderilir');
    const share = within(drawer).getByRole('textbox', { name: 'Genel puanın payı' });
    const save = within(drawer).getByRole('button', { name: 'Kaydet' });
    for (const typed of ['30', '0', '1']) {
      await user.clear(share);
      await user.type(share, `${typed}`);
      await user.click(save);
      expect(
        await within(drawer).findByText('Genel puanın payı: 0 ile 1 arasında olmalı.'),
      ).toBeInTheDocument();
    }
    await user.clear(share);
    await user.type(share, '0,4');
    await waitFor(() => expect(questions.entries).toHaveBeenCalled());
    const reason = within(drawer).queryByRole('textbox', { name: 'Neden' });
    if (reason) await user.type(reason, 'Pay büyüsün');
    await user.click(save);
    await waitFor(() => expect(questions.updateStage).toHaveBeenCalled());
    expect(questions.updateStage.mock.lastCall![2].config).toMatchObject({
      metric: 'accuracy',
      publicFraction: 0.4,
    });
  });

  it('says what an error needs of the composite result', async () => {
    questions.updateStage.mockRejectedValue(
      refused(400, 'competition_invalid', { reason: 'normalization_required' }),
    );
    const { user } = await show();
    await pickCommand(user, 'Puanlama…');
    const drawer = await screen.findByRole('dialog', { name: 'Puanlama' });
    await user.selectOptions(within(drawer).getByRole('combobox', { name: 'Ölçüt' }), 'mae');
    await user.type(within(drawer).getByRole('textbox', { name: 'Neden' }), 'Fiyat tahmini');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(
      await within(drawer).findByText(/^Hata ölçütünün puanı birleşik sonuçta yalnız/),
    ).toBeInTheDocument();
  });

  it('asks why where there are predictions, before the competition runs too', async () => {
    predictions.key.mockResolvedValue({ key: { ...KEY, locked: true } });
    const { user } = await show(competition({ status: 'open' }));
    await screen.findByText(/^Sırada ya da puanlanmış tahmin var/);
    await pickCommand(user, 'Puanlama…');
    const drawer = await screen.findByRole('dialog', { name: 'Puanlama' });
    const limit = within(drawer).getByRole('textbox', { name: 'Günlük gönderim' });
    await user.clear(limit);
    await user.type(limit, '3');
    expect(within(drawer).getByRole('textbox', { name: 'Neden' })).toBeInTheDocument();
  });

  it('goes back to the saved metric when a prediction came meanwhile', async () => {
    const { user } = await show();
    await screen.findByText('Anahtar ayarlandı');
    await pickCommand(user, 'Puanlama…');
    const drawer = await screen.findByRole('dialog', { name: 'Puanlama' });
    const metric = within(drawer).getByRole('combobox', { name: 'Ölçüt' });
    await user.selectOptions(metric, 'rmse');
    await user.type(within(drawer).getByRole('textbox', { name: 'Neden' }), 'Fiyat tahmini');
    questions.updateStage.mockRejectedValue(refused(409, 'predictions_exist'));
    predictions.key.mockResolvedValue({ key: { ...KEY, locked: true } });
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(metric).toBeDisabled());
    expect(metric).toHaveValue('accuracy');
  });
});

it('has the arrivals in the line of commands, and the scoring by name', async () => {
  await show();
  const commands = await screen.findByRole('group', { name: 'Yarışma komutları' });
  expect(within(commands).getByRole('button', { name: 'Gelenleri ekle…' })).toBeInTheDocument();
  // A phone draws its icon alone
  expect(await screen.findByRole('button', { name: 'Puanlama' })).toHaveAttribute(
    'aria-label',
    'Puanlama',
  );
});

describe('the ranking', () => {
  it('goes by the private score, with the public one beside it and a warning', async () => {
    await show();
    expect(screen.getByRole('columnheader', { name: 'Gizli puan' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Genel puan' })).toBeInTheDocument();
    const row = screen
      .getAllByText('Ada Lovelace')
      .map((one) => one.closest('[role=row]'))
      .find(Boolean)!;
    expect(row).toHaveTextContent('85,125');
    expect(row).toHaveTextContent('81,5');
    expect(screen.getByText(/Buradaki sıra gizli puanlara göre/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Ada Lovelace: puan' })).toBeNull();
  });

  it('draws no bars of errors', async () => {
    api.leaderboard.mockResolvedValue({
      ...BOARD,
      rows: BOARD.rows.map((row) => (row.rank ? { ...row, score: -2.5, publicScore: -2.1 } : row)),
    });
    await show(competition({}, { config: { preset: 'kaggle', metric: 'rmse' } }));
    expect(screen.queryByRole('heading', { name: 'İlk sıradakiler' })).toBeNull();
  });

  it('opens what somebody sent', async () => {
    predictions.list.mockResolvedValue([
      sent('p4', { state: 'queued', publicScore: null, privateScore: null }),
      sent('p3', {
        state: 'failed',
        failure: 'row_twice',
        failureLine: 42,
        publicScore: null,
        privateScore: null,
      }),
      sent('p2', { final: true }),
      sent('p1', { publicScore: 70, privateScore: 71, fileRemoved: true }),
    ]);
    const { user } = await show();
    await screen.findByText('Anahtar ayarlandı');
    await user.click(screen.getByRole('button', { name: 'Ada Lovelace: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Tahminler…' }));
    const drawer = await screen.findByRole('dialog', { name: 'Ada Lovelace: tahminler' });
    const lines = (await within(drawer).findAllByRole('listitem')).map((one) => one.textContent);
    expect(predictions.list).toHaveBeenCalledWith('c1', 'st1', 'n1');
    expect(lines[0]).toContain('Puanlanıyor');
    expect(lines[0]).not.toContain('Genel');
    expect(lines[1]).toContain('Aynı satır iki kez geçiyor (42. satır)');
    expect(lines[2]).toContain('Sonuç için seçildi');
    expect(lines[2]).toContain('Genel 81,5 · Gizli 85,125');
    expect(lines[3]).toContain('Genel 70 · Gizli 71 · Dosyası silindi');
  });
});

describe('the result', () => {
  it('warns of a prediction that still waits', async () => {
    api.previewResult.mockResolvedValue({
      basedOn: 'x',
      version: 1,
      nothingToPublish: false,
      rows: [],
      warnings: [{ code: 'predictions_waiting', entrantIds: ['n1'] }],
    });
    const { user } = await show(competition({ status: 'closed' }));
    await user.click(await screen.findByRole('button', { name: 'İlan et…' }));
    expect(
      await screen.findByText(
        'Tahmini puanlanmayı bekleyen 1 kişi var; şimdi ilan edilirse o tahmin sayılmaz: Ada Lovelace.',
      ),
    ).toBeInTheDocument();
  });

  it('counts a Stage of errors from its lowest to its highest', async () => {
    const two = competition({
      stages: [
        { ...STAGE, name: 'Eleme', config: { preset: 'kaggle', metric: 'rmse' }, weight: 0 },
        { id: 'st2', position: 2, name: 'Final', strategy: 'manual', config: {}, weight: 0 },
      ],
    });
    const { user } = await show(two);
    await pickCommand(user, 'Birleşik sonuç…');
    const drawer = await screen.findByRole('dialog', { name: 'Birleşik sonuç' });
    await user.click(within(drawer).getByRole('button', { name: 'Ağırlıklı' }));
    const counts = within(drawer).getByRole('combobox', { name: 'Puanlar' });
    expect(counts).toHaveValue('minmax');
    expect(within(counts).getAllByRole('option')).toHaveLength(1);
    expect(drawer).toHaveTextContent('en kötü tahmin de tahmini olmayan da 0 alır');
  });
});

it('says a new answer key in the history', async () => {
  api.history.mockResolvedValue([
    {
      id: 1,
      kind: 'updated',
      at: '2026-10-02T10:00:00Z',
      actor: { kind: 'person', name: 'Yasemin Kurul' },
      data: { fields: ['metricKey'], stageId: 'st1' },
    } as never,
  ]);
  const { user } = await show();
  await act(async () => undefined);
  await pickCommand(user, 'Geçmiş');
  expect(await screen.findByText('Cevap anahtarı yüklendi')).toBeInTheDocument();
});
