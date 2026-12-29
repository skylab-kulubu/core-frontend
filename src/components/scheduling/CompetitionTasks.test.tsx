import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { flagsApi, type Task } from '@/lib/api/competition-flags';
import { questionsApi, type Question } from '@/lib/api/competition-questions';
import { competitionsApi, type Competition, type Leaderboard } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { pickCommand } from '@/test/competition-menu';
import { CTF, MANUAL, PROBLEMS } from '@/test/competition-strategies';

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
    revokeAdjustment: jest.fn(),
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
    entries: jest.fn(),
  },
}));
jest.mock('@/lib/api/competition-flags', () => ({
  ...jest.requireActual('@/lib/api/competition-flags'),
  flagsApi: { tasks: jest.fn(), setFlags: jest.fn(), setHints: jest.fn(), attempts: jest.fn() },
}));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;
const questions = questionsApi as jest.Mocked<typeof questionsApi>;
const flags = flagsApi as jest.Mocked<typeof flagsApi>;

const competition = (values: Partial<Competition> = {}, stage: object = {}): Competition => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'SKYSEC',
  name: 'Mini CTF',
  description: '',
  entrantMode: 'individual',
  status: 'running',
  stages: [
    { id: 'st1', position: 1, strategy: 'ctf', config: { preset: 'ctfd-static' }, ...stage },
  ],
  createdAt: '',
  updatedAt: '',
  can: { publish: true, assignStaff: false, archive: false },
  ...values,
});
const LIST: Question[] = [
  { id: 'q1', position: 1, key: 'web-1', name: 'Çerez kavanozu', config: { maxAttempts: 5 } },
  {
    id: 'q2',
    position: 2,
    key: 'kripto-1',
    name: '',
    config: {
      value: { type: 'dynamic', initial: 500, minimum: 100, decay: 20, function: 'linear' },
    },
  },
];
const HINT = { id: 'h1', cost: 50, text: 'Başlıklara bak.', openedBy: 0 };
const TASKS: Task[] = [
  {
    itemId: 'q1',
    ready: true,
    flags: [
      { type: 'static', caseInsensitive: false },
      { type: 'regex', caseInsensitive: true },
    ],
    hints: [
      { ...HINT, openedBy: 3 },
      { ...HINT, id: 'h2', text: 'Çerezi çöz.' },
    ],
  },
  { itemId: 'q2', ready: false, flags: [], hints: [] },
];
const BOARD: Leaderboard = {
  competitionId: 'c1',
  stageId: 'st1',
  strategy: 'ctf',
  rows: [
    {
      rank: 1,
      entrantId: 'n1',
      displayName: 'Ada Lovelace',
      score: 50,
      rawScore: 100,
      adjustments: -50,
      entryId: null,
      items: [
        { itemId: 'q1', key: 'web-1', solved: true, attempts: 1, points: 100 },
        { itemId: 'q2', key: 'kripto-1', solved: false, attempts: 0, points: 0 },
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
  ],
};
const refused = (status: number, code: string, fields = {}) =>
  new ProblemError(status, 'x', { code, fields });

async function show(of = competition(), canManage = true) {
  api.listByEvent.mockResolvedValue([of]);
  const user = userEvent.setup();
  const page = render(<CompetitionBoard eventId="e1" canManage={canManage} />);
  await screen.findByText('Grace Hopper');
  return { user, ...page };
}
type User = ReturnType<typeof userEvent.setup>;
async function openMenu(user: User, row: string, item: string) {
  await user.click(await screen.findByRole('button', { name: `${row}: eylemler` }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
}
const taskLine = async (key: string) => {
  const list = await screen.findByRole('list', { name: 'Görevler' });
  return within(list).getByText(key).closest('li')!;
};

// jsdom has no PointerEvent; base-ui's Switch sends one on a click
beforeAll(() => {
  if (!('PointerEvent' in window))
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
});
beforeEach(() => {
  jest.resetAllMocks();
  window.history.replaceState(null, '', '/events/e1/competition');
  api.leaderboard.mockResolvedValue(BOARD);
  api.entrants.mockResolvedValue([]);
  api.entries.mockResolvedValue([]);
  api.adjustments.mockResolvedValue([]);
  api.history.mockResolvedValue([]);
  questions.strategies.mockResolvedValue([MANUAL, PROBLEMS, CTF]);
  questions.list.mockResolvedValue(LIST);
  questions.entries.mockResolvedValue([]);
  flags.tasks.mockResolvedValue(TASKS);
});

describe('where core has no flags', () => {
  it('offers no such method and asks for no tasks', async () => {
    questions.strategies.mockResolvedValue([MANUAL, PROBLEMS]);
    const { user } = await show(competition({}, { strategy: 'problems', config: {} }));
    expect(await screen.findByRole('heading', { name: 'Sorular' })).toBeInTheDocument();
    await pickCommand(user, 'Puanlama…');
    const method = await screen.findByLabelText('Yöntem');
    expect(within(method).queryByRole('option', { name: /CTF/ })).not.toBeInTheDocument();
    expect(flags.tasks).not.toHaveBeenCalled();
  });

  it('draws nothing of the flags once core answers 404', async () => {
    flags.tasks.mockResolvedValue(null);
    const { user } = await show();
    const line = await taskLine('web-1');
    expect(line).not.toHaveTextContent(/bayrak|ipucu/i);
    await user.click(within(line).getByRole('button', { name: 'web-1 görevi: eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Düzenle' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /ayrak|ipuç/i })).not.toBeInTheDocument();
  });
});

describe('who may see the flags', () => {
  it('asks nothing for who only reads the competition', async () => {
    await show(competition({ can: { publish: false, assignStaff: false, archive: false } }), false);
    expect(await taskLine('web-1')).toHaveTextContent('100 puan');
    expect(flags.tasks).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /eylemler$/ })).not.toBeInTheDocument();
  });

  it('says in a sentence why an organizer who competes sees none', async () => {
    flags.tasks.mockRejectedValue(refused(403, 'competes_here'));
    const { user } = await show();
    expect(
      await screen.findByText(
        'Bu yarışmaya katıldığın için bayrakları ve ipuçlarını başka bir yönetici ayarlar.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/ipuçları yüklenemedi/)).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Ada Lovelace: eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Gönderimler…' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Denemeler…' })).not.toBeInTheDocument();
  });

  it('takes them off the screen of an organizer who was made to compete meanwhile', async () => {
    const { user } = await show();
    await openMenu(user, 'web-1 görevi', 'İpuçları…');
    expect(await screen.findByRole('dialog', { name: 'web-1 ipuçları' })).toBeInTheDocument();
    flags.tasks.mockRejectedValue(refused(403, 'competes_here'));
    flags.setHints.mockRejectedValue(refused(403, 'competes_here'));
    const drawer = screen.getByRole('dialog', { name: 'web-1 ipuçları' });
    await user.type(within(drawer).getAllByLabelText('Metin')[0], ' Yeni');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'web-1 ipuçları' })).not.toBeInTheDocument(),
    );
    expect(
      screen.getAllByText(/bayrakları ve ipuçlarını başka bir yönetici ayarlar/).length,
    ).toBeGreaterThan(0);
    expect(await taskLine('web-1')).not.toHaveTextContent('bayrak ayarlandı');
    await user.click(await screen.findByRole('button', { name: 'web-1 görevi: eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Düzenle' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Bayra|İpuçları/ })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(await screen.findByRole('button', { name: 'Ada Lovelace: eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Gönderimler…' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Denemeler…' })).not.toBeInTheDocument();
  });

  it.each([
    ['web-1 görevi', 'Bayrağı değiştir…', 'web-1 bayrağı'],
    ['web-1 görevi', 'İpuçları…', 'web-1 ipuçları'],
    ['Ada Lovelace', 'Denemeler…', 'Ada Lovelace: denemeler'],
  ])('does not open by itself again once they are told again: %s, %s', async (row, item, name) => {
    const { user } = await show();
    await taskLine('web-1');
    // The hints are read once more as they open
    const refusals: (() => void)[] = [];

    await screen.findByRole('button', { name: 'web-1 görevi: eylemler' });
    flags.tasks.mockImplementation(
      () =>
        new Promise((_, reject) => {
          refusals.push(() => reject(refused(403, 'competes_here')));
        }),
    );
    await pickCommand(user, 'Yenile');
    await openMenu(user, row, item);
    expect(await screen.findByRole('dialog', { name })).toBeInTheDocument();
    await act(async () => refusals.forEach((refuse) => refuse()));
    await waitFor(() => expect(screen.queryByRole('dialog', { name })).not.toBeInTheDocument());
    flags.tasks.mockResolvedValue(TASKS);
    await pickCommand(user, 'Yenile');
    await waitFor(async () =>
      expect(await taskLine('web-1')).toHaveTextContent('2 bayrak ayarlandı'),
    );
    expect(screen.queryByRole('dialog', { name })).not.toBeInTheDocument();
  });

  it('reads them and changes none once the competition is cancelled', async () => {
    await show(competition({ status: 'cancelled' }));
    await waitFor(async () =>
      expect(await taskLine('web-1')).toHaveTextContent('2 bayrak ayarlandı'),
    );
    expect(screen.queryByRole('button', { name: 'web-1 görevi: eylemler' })).toBeNull();
  });
});

describe('a task', () => {
  it('says its value, its limit, its flags and its hints', async () => {
    await show();
    const web = await taskLine('web-1');
    await waitFor(() => expect(web).toHaveTextContent('2 bayrak ayarlandı'));
    expect(web).toHaveTextContent('2 ipucu');
    expect(web).toHaveTextContent('100 puan');
    expect(web).toHaveTextContent('en çok 5 yanlış');
    const crypto = await taskLine('kripto-1');
    expect(crypto).toHaveTextContent('Bayrak yok');
    expect(crypto).toHaveTextContent('500 → en az 100 puan');
    expect(crypto).toHaveTextContent('ilk çözümden sonra her çözümde 20 düşer');
  });

  it('is added with a value that drops and a limit', async () => {
    questions.create.mockResolvedValue(LIST[0]);
    const { user } = await show(competition({ status: 'draft' }));
    await user.click(await screen.findByRole('button', { name: 'Görev ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Görev ekle' });
    await user.type(within(drawer).getByLabelText('Kod'), 'pwn-1');
    await user.selectOptions(within(drawer).getByLabelText('Değer'), 'Çözüldükçe düşen');
    const minimum = within(drawer).getByLabelText('En az puan');
    await user.clear(within(drawer).getByLabelText('Başlangıç puanı'));
    await user.type(within(drawer).getByLabelText('Başlangıç puanı'), '1.000');
    await user.clear(minimum);
    await user.type(minimum, '2000');
    await user.type(within(drawer).getByLabelText('Yanlış deneme hakkı'), '10');
    await user.click(within(drawer).getByRole('button', { name: 'Ekle' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'En az puan, başlangıç puanından büyük olamaz.',
    );
    await user.clear(minimum);
    await user.type(minimum, '200');
    await user.click(within(drawer).getByRole('button', { name: 'Ekle' }));
    await waitFor(() =>
      expect(questions.create).toHaveBeenCalledWith('c1', 'st1', {
        key: 'pwn-1',
        name: '',
        config: {
          value: { type: 'dynamic', initial: 1000, minimum: 200, decay: 20, function: 'linear' },
          maxAttempts: 10,
        },
      }),
    );
  });

  it('gets more tries with a reason while it runs, its value left to the method', async () => {
    questions.update.mockResolvedValue(LIST[0]);
    const { user } = await show();
    await openMenu(user, 'web-1 görevi', 'Düzenle');
    const drawer = await screen.findByRole('dialog', { name: 'web-1 görevi' });
    const limit = within(drawer).getByLabelText('Yanlış deneme hakkı');
    await user.clear(limit);
    await user.type(limit, '8');
    await user.type(within(drawer).getByLabelText('Neden'), 'Bayrak yanlıştı');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(questions.update).toHaveBeenCalledWith('c1', 'st1', 'q1', {
        config: { maxAttempts: 8 },
        reason: 'Bayrak yanlıştı',
      }),
    );
  });

  it('says what stops counting once it is taken out', async () => {
    const { user } = await show();
    await openMenu(user, 'web-1 görevi', 'Kaldır…');
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(
      'Çözümleri ve açılan ipuçlarının bedeli silinmez ama sayılmaz. "Kaldırılan görevler"den geri getirebilirsin.',
    );
  });
});

describe('the flags', () => {
  const FLAG = 'SKY{cerez-Kavanozu}';

  it('are written over the saved ones, and what was typed is gone afterwards', async () => {
    flags.setFlags.mockResolvedValue(TASKS[0]);
    const { user } = await show();
    await openMenu(user, 'web-1 görevi', 'Bayrağı değiştir…');
    const drawer = await screen.findByRole('dialog', { name: 'web-1 bayrağı' });
    expect(drawer).toHaveTextContent(
      'Ayarlandı: sabit metin; düzenli ifade, büyük/küçük harf fark etmez',
    );
    expect(drawer).toHaveTextContent('Kayıtlı bayrak geri okunmaz.');
    expect(drawer).toHaveTextContent('Önceki çözümler ve yanlış denemeler olduğu gibi kalır.');
    expect(drawer).toHaveTextContent('görevin yanlış deneme hakkını artır');
    const field = within(drawer).getByLabelText('Bayrak');
    expect(field).toHaveValue('');
    expect(field).toHaveAttribute('autocomplete', 'off');
    await user.click(field);
    await user.paste(` ${FLAG} `);
    await user.click(within(drawer).getByRole('button', { name: 'Başka bayrak ekle' }));
    await user.click(within(drawer).getByRole('button', { name: 'Değiştir' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      '2. bayrağı yaz ya da kaldır.',
    );
    const second = within(drawer).getByRole('group', { name: '2. bayrak' });
    await user.selectOptions(within(second).getByLabelText('Tür'), 'Düzenli ifade (RE2)');
    expect(second).toHaveTextContent('Denenen metnin tamamı ifadeye uymalı.');
    await user.click(within(second).getByLabelText('2. bayrak'));
    await user.paste('SKY\\{[0-9]+\\}');
    await user.click(within(second).getByRole('switch', { name: /Büyük\/küçük harf/ }));
    const reads = flags.tasks.mock.calls.length;
    await user.click(within(drawer).getByRole('button', { name: 'Değiştir' }));
    await waitFor(() =>
      expect(flags.setFlags).toHaveBeenCalledWith('c1', 'st1', 'q1', [
        { type: 'static', flag: FLAG },
        { type: 'regex', flag: 'SKY\\{[0-9]+\\}', caseInsensitive: true },
      ]),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'web-1 bayrağı' })).not.toBeInTheDocument(),
    );
    expect(document.body.innerHTML).not.toContain('Kavanozu}');
    expect(window.location.href).not.toContain('SKY');
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain('SKY');
    expect(flags.tasks).toHaveBeenCalledTimes(reads + 1);
    await openMenu(user, 'web-1 görevi', 'Bayrağı değiştir…');
    expect(await screen.findByLabelText('Bayrak')).toHaveValue('');
  });

  it('say what is wrong with a pattern, and keep it to be corrected', async () => {
    flags.setFlags.mockRejectedValue(
      refused(400, 'competition_invalid', { reason: 'flag_pattern_invalid' }),
    );
    const { user } = await show();
    await openMenu(user, 'kripto-1 görevi', 'Bayrak yaz…');
    const drawer = await screen.findByRole('dialog', { name: 'kripto-1 bayrağı' });
    expect(drawer).not.toHaveTextContent('Ayarlandı');
    await user.selectOptions(within(drawer).getByLabelText('Tür'), 'Düzenli ifade (RE2)');
    await user.click(within(drawer).getByLabelText('Bayrak'));
    await user.paste('(');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('Düzenli ifade okunamadı');
    expect(within(drawer).getByLabelText('Bayrak')).toHaveValue('(');
  });

  it('are asked for anew where core has lost the key', async () => {
    flags.tasks.mockResolvedValue([{ ...TASKS[0], ready: false }, TASKS[1]]);
    await show();
    await waitFor(async () =>
      expect(await taskLine('web-1')).toHaveTextContent('Bayrağı yeniden yaz'),
    );
  });
});

describe('the hints', () => {
  it('stay as they are once opened; the others change, and new ones are added', async () => {
    flags.setHints.mockResolvedValue(TASKS[0]);
    const { user } = await show();
    await openMenu(user, 'web-1 görevi', 'İpuçları…');
    const drawer = await screen.findByRole('dialog', { name: 'web-1 ipuçları' });
    const [opened, other] = within(
      within(drawer).getByRole('list', { name: 'İpuçları' }),
    ).getAllByRole('listitem');
    expect(opened).toHaveTextContent(
      'Bedeli 50 puan. 3 yarışmacı açtı; değiştirilemez ve kaldırılamaz.',
    );
    expect(within(opened).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(opened).queryByRole('button', { name: /kaldır/ })).not.toBeInTheDocument();
    const cost = within(other).getByLabelText('Bedel (puan)');
    await user.clear(cost);
    await user.type(cost, '75');
    await user.click(within(drawer).getByRole('button', { name: '2. ipucu: yukarı taşı' }));
    await user.click(within(drawer).getByRole('button', { name: 'İpucu ekle' }));
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('3. ipucunun metnini yaz.');
    await user.type(within(drawer).getAllByLabelText('Metin')[1], 'Son ipucu');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(flags.setHints).toHaveBeenCalledWith('c1', 'st1', 'q1', [
        { id: 'h2', cost: 75, text: 'Çerezi çöz.' },
        { id: 'h1', cost: 50, text: 'Başlıklara bak.' },
        { cost: 0, text: 'Son ipucu' },
      ]),
    );
  });

  it('has one somebody else added since the page was read', async () => {
    const [web, ...others] = TASKS;
    const { user } = await show();
    await taskLine('web-1');
    await waitFor(() => expect(flags.tasks).toHaveBeenCalled());
    flags.tasks.mockResolvedValue([
      { ...web, hints: [...web.hints, { id: 'h9', cost: 10, text: 'Araya giren.', openedBy: 0 }] },
      ...others,
    ]);
    await openMenu(user, 'web-1 görevi', 'İpuçları…');
    const drawer = await screen.findByRole('dialog', { name: 'web-1 ipuçları' });
    expect(await within(drawer).findByDisplayValue('Araya giren.')).toBeInTheDocument();
  });

  it('are read again when one was opened meanwhile, and lose nothing else typed', async () => {
    const [web, crypto] = TASKS;
    flags.setHints.mockRejectedValueOnce(refused(409, 'hint_opened'));
    const { user } = await show();
    await openMenu(user, 'web-1 görevi', 'İpuçları…');
    const drawer = await screen.findByRole('dialog', { name: 'web-1 ipuçları' });
    await user.type(within(drawer).getByLabelText('Metin'), ' Yeni');
    await user.click(within(drawer).getByRole('button', { name: 'İpucu ekle' }));
    await user.type(within(drawer).getAllByLabelText('Metin')[1], 'Üçüncü');
    flags.tasks.mockResolvedValue([
      { ...web, hints: web.hints.map((one) => ({ ...one, openedBy: 1 })) },
      crypto,
    ]);
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('İpuçları bu arada değişti');
    expect(within(drawer).getByText('Çerezi çöz.')).toBeInTheDocument();
    expect(within(drawer).getByLabelText('Metin')).toHaveValue('Üçüncü');
    flags.setHints.mockResolvedValue(web);
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(flags.setHints).toHaveBeenLastCalledWith('c1', 'st1', 'q1', [
        { id: 'h1', cost: 50, text: 'Başlıklara bak.' },
        { id: 'h2', cost: 50, text: 'Çerezi çöz.' },
        { cost: 0, text: 'Üçüncü' },
      ]),
    );
  });
});

describe('a solve typed in', () => {
  it('is of a task, accepted or rejected', async () => {
    const { user } = await show();
    await user.click(await screen.findByRole('button', { name: 'Gönderim yaz' }));
    const drawer = await screen.findByRole('dialog', { name: 'Gönderimler' });
    expect(await within(drawer).findByLabelText('Görev')).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Kabul' })).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Derleme hatası' })).toBeNull();
  });
});

it('says that a flag is too long, and keeps it whole', async () => {
  const { user } = await show();
  await openMenu(user, 'kripto-1 görevi', 'Bayrak yaz…');
  const drawer = await screen.findByRole('dialog', { name: 'kripto-1 bayrağı' });
  const field = within(drawer).getByLabelText('Bayrak');
  await user.click(field);
  await user.paste('a'.repeat(501));
  await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
  expect(within(drawer).getByRole('alert')).toHaveTextContent('en çok 500 karakter');
  expect(field).toHaveValue('a'.repeat(501));
  expect(flags.setFlags).not.toHaveBeenCalled();
});

it('says which letters a flag of either case takes for each other', async () => {
  const { user } = await show();
  await openMenu(user, 'kripto-1 görevi', 'Bayrak yaz…');
  const drawer = await screen.findByRole('dialog', { name: 'kripto-1 bayrağı' });
  await user.type(within(drawer).getByLabelText('Bayrak'), 'SKY{{ışık}');
  const note = /İ ve ı yalnız kendileriyle eşleşir/;
  expect(within(drawer).queryByText(note)).toBeNull();
  await user.click(within(drawer).getByRole('switch', { name: /Büyük\/küçük harf/ }));
  expect(within(drawer).getByText(note)).toBeInTheDocument();
});

it('has the arrivals in the line of commands', async () => {
  await show();
  const commands = await screen.findByRole('group', { name: 'Yarışma komutları' });
  expect(within(commands).getByRole('button', { name: 'Gelenleri ekle…' })).toBeInTheDocument();
});

it('names the scoring where a phone draws its icon alone', async () => {
  await show();
  expect(await screen.findByRole('button', { name: 'Puanlama' })).toHaveAttribute(
    'aria-label',
    'Puanlama',
  );
});

describe('the ranking', () => {
  it('says who solved what for how much, not how often they submitted', async () => {
    await show();
    expect((await screen.findAllByText('web-1: çözüldü, 100 puan')).length).toBeGreaterThan(0);
    expect(screen.queryByText(/1 deneme/)).not.toBeInTheDocument();
  });

  it('opens what somebody tried, and how to give them more tries', async () => {
    flags.attempts.mockResolvedValue({
      wrong: [
        { itemId: 'q2', wrong: 2 },
        { itemId: 'q1', wrong: 5 },
      ],
      attempts: [{ id: 'a1', itemId: 'q1', submittedAt: '2026-12-23T14:47:05', correct: false }],
    });
    const { user } = await show();
    await openMenu(user, 'Grace Hopper', 'Denemeler…');
    const drawer = await screen.findByRole('dialog', { name: 'Grace Hopper: denemeler' });
    const wrong = await within(drawer).findByRole('list', { name: 'Yanlış denemeler' });
    expect(flags.attempts).toHaveBeenCalledWith('c1', 'st1', 'n2');
    const [web, crypto] = within(wrong).getAllByRole('listitem');
    expect(web).toHaveTextContent('web-1 · Çerez kavanozuHakkı bitti5 / 5');
    expect(crypto).toHaveTextContent('kripto-12');
    expect(drawer).toHaveTextContent('görevin yanlış deneme hakkını artır');
    expect(within(drawer).getByRole('list', { name: 'Denemeler' })).toHaveTextContent('Yanlış');
  });

  it('says that the tries are deleted and their number stays', async () => {
    flags.attempts.mockResolvedValue({ wrong: [{ itemId: 'q1', wrong: 5 }], attempts: [] });
    const { user } = await show(competition({ status: 'closed' }));
    // Solved: the limit no longer matters
    await openMenu(user, 'Ada Lovelace', 'Denemeler…');
    const drawer = await screen.findByRole('dialog', { name: 'Ada Lovelace: denemeler' });
    expect(await within(drawer).findByText(/90 gün sonra silinir/)).toBeInTheDocument();
    expect(drawer).not.toHaveTextContent('Hakkı bitti');
  });
});

it('calls the cost of a hint so in the corrections, and takes it back', async () => {
  api.adjustments.mockResolvedValue([
    {
      id: 'd1',
      stageId: 'st1',
      entrantId: 'n1',
      kind: 'hint',
      points: 50,
      reason: 'İpucu açıldı: web-1',
      occurredAt: '2026-12-23T14:40:00',
      recordedAt: '2026-12-23T14:40:00',
    } as Awaited<ReturnType<typeof competitionsApi.adjustments>>[number],
  ]);
  const { user } = await show();
  await openMenu(user, 'Ada Lovelace', 'Ceza ya da ek puan…');
  expect(await screen.findByText('İpucu −50')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Ada Lovelace: İpucu −50, geri al' }));
  const asked = await screen.findByRole('alertdialog');
  await user.type(within(asked).getByLabelText('Neden'), 'Yanlış ipucu');
  await user.click(within(asked).getByRole('button', { name: 'Geri al' }));
  await waitFor(() =>
    expect(api.revokeAdjustment).toHaveBeenCalledWith('c1', 'd1', 'Yanlış ipucu'),
  );
});

it('says the changes of the tasks in the history', async () => {
  api.history.mockResolvedValue([
    {
      id: 'v1',
      kind: 'updated',
      at: '2026-12-23T14:00:00Z',
      actorName: 'Leyla Lider',
      data: { stageId: 'st1', itemId: 'q1', fields: ['items.flags'] },
    },
    {
      id: 'v2',
      kind: 'updated',
      at: '2026-12-23T14:01:00Z',
      actorName: 'Leyla Lider',
      data: {
        stageId: 'st1',
        itemId: 'q1',
        fields: ['items.config'],
        changes: [{ field: 'items.config', from: { maxAttempts: 5 }, to: { maxAttempts: 8 } }],
      },
    },
  ] as unknown as Awaited<ReturnType<typeof competitionsApi.history>>);
  const { user } = await show();
  await pickCommand(user, 'Geçmiş');
  expect(await screen.findByText('web-1 görevi: bayrakları değişti')).toBeInTheDocument();
  expect(screen.getByText('web-1 görevi: yanlış deneme hakkı 5 → 8')).toBeInTheDocument();
});
