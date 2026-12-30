import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { pickCommand } from '@/test/competition-menu';
import { RUBRIC } from '@/test/competition-strategies';
import { coreFetchOf } from '@/test/core-fetch';
import { criterionOf, judgingCore, type Given } from '@/test/judging-core';
import { versionOf } from '@/test/submission-core';

jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));

const PEOPLE = [
  { id: 'n1', displayName: 'Ada Örnek' },
  { id: 'n2', displayName: 'Efe Deneme' },
  { id: 'n3', displayName: 'Su Misal' },
];
const ITEMS = [
  criterionOf('k1', 1, 'Tasarım', { config: { weight: 3 } }),
  criterionOf('k2', 2, 'Kod', { config: { scale: [1, 5] } }),
];
const VERSIONS = [versionOf('n1'), versionOf('n2')];
const GIVEN: Given[] = [
  { judgeId: 'j1', submissionId: 'n1-v1', points: { k1: 8, k2: 4 } },
  { judgeId: 'j2', submissionId: 'n1-v1', points: { k1: 9, k2: 5 } },
  { judgeId: 'j1', submissionId: 'n2-v1', points: { k1: 6 } },
];
const [DEVPOST, WEIGHTED, STACK] = RUBRIC.presets;
/** Two criteria with no settings of their own: 1–10. Ada is past 5 on both, Efe is not. */
const PLAIN = [criterionOf('k1', 1, 'Tasarım'), criterionOf('k2', 2, 'Kod')];
const PLAIN_GIVEN: Given[] = [
  { judgeId: 'j1', submissionId: 'n1-v1', points: { k1: 9, k2: 8 } },
  { judgeId: 'j1', submissionId: 'n2-v1', points: { k1: 4, k2: 5 } },
];
const OUT_OF_SCALE =
  'Yeni aralığın dışındaki puanlar sayılmaz, içindekiler olduğu gibi sayılır. Eski ayara dönersen yeniden sayılır.';

describe('a Stage that judges score', () => {
  // jsdom has no PointerEvent; base-ui sends one on a click
  beforeAll(() => {
    if (!('PointerEvent' in window))
      Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  });
  const realFetch = global.fetch;
  let core: ReturnType<typeof judgingCore>;
  let served: ReturnType<typeof coreFetchOf>;

  beforeEach(() => {
    window.history.replaceState(null, '', '/events/e1/competition');
    served = coreFetchOf(() => core);
    global.fetch = served.fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  async function show(options: Partial<Parameters<typeof judgingCore>[0]> = {}) {
    core = judgingCore({ people: PEOPLE, items: ITEMS, versions: VERSIONS, ...options });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByRole('heading', { name: 'Sıralama' });
    return user;
  }
  type User = ReturnType<typeof userEvent.setup>;
  const card = async () => within(await screen.findByRole('list', { name: 'Kriterler' }));
  const scoring = async (user: User) => {
    await pickCommand(user, 'Puanlama…');
    return within(await screen.findByRole('dialog', { name: 'Puanlama' }));
  };
  const rowMenu = async (user: User, name: string, item: string) => {
    await user.click(await screen.findByRole('button', { name: `${name} kriteri: eylemler` }));
    await user.click(await screen.findByRole('menuitem', { name: item }));
  };

  it('hands the scoring to judges, with what they give said and the table hidden', async () => {
    const user = await show({
      items: [],
      stage: { strategy: 'manual', config: {}, visibility: 'live' },
      competition: { status: 'open' },
    });
    const drawer = await scoring(user);
    const method = drawer.getByRole('combobox', { name: 'Yöntem' });
    expect(
      within(method)
        .getAllByRole('option')
        .slice(-3)
        .map((one) => one.textContent),
    ).toEqual([
      'Jüri: eşit ağırlıklı kriterler (1–5)',
      'Jüri: ağırlıklı kriterler',
      "Jüri: en iyi 3'ü sıralama",
    ]);
    await user.selectOptions(method, "Jüri: en iyi 3'ü sıralama");
    const picks = drawer.getByRole('textbox', { name: 'Her jürinin seçtiği' });
    await user.clear(picks);
    await user.type(picks, '5');
    expect(method).toHaveDisplayValue("Jüri: en iyi 5'i sıralama");
    expect(drawer.queryByRole('combobox', { name: 'Kriterin puanı' })).not.toBeInTheDocument();
    await user.selectOptions(method, 'Jüri: ağırlıklı kriterler');
    // The Stage's dates are not the time judges score in
    expect(drawer.queryByText('Başlangıç')).not.toBeInTheDocument();
    expect(drawer.getByText(/Puanları jüri verir/)).toBeInTheDocument();
    await user.selectOptions(drawer.getByRole('combobox', { name: 'Kriterin puanı' }), 'Ortanca');
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByRole('heading', { name: 'Kriterler' })).toBeInTheDocument();
    expect(served.bodies('PATCH stages/st1')).toEqual([
      {
        strategy: 'rubric',
        config: { ...WEIGHTED.config, aggregate: 'median' },
        visibility: 'hidden',
        configVersion: 1,
      },
    ]);
    expect(screen.getByText('Henüz kriter yok; jüri puan veremez')).toBeInTheDocument();
  });

  it('has no word of judges over a core without them', async () => {
    const user = await show({ off: true, items: [], stage: { strategy: 'manual', config: {} } });
    const drawer = await scoring(user);
    expect(drawer.queryByRole('option', { name: /Jüri/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Kriterler' })).not.toBeInTheDocument();
  });

  it('adds criteria one after another, each with its weight and scale', async () => {
    const user = await show({ competition: { status: 'open' } });
    const list = await card();
    expect(list.getAllByRole('listitem').map((one) => one.textContent)).toEqual([
      expect.stringContaining('TasarımAğırlık 3 · 1–10'),
      expect.stringContaining('KodAğırlık 1 · 1–5'),
    ]);
    await user.click(screen.getByRole('button', { name: 'Kriter ekle' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Kriter ekle' }));
    const name = drawer.getByRole('textbox', { name: 'Ad' });
    const [low, high] = ['En düşük puan', 'En yüksek puan'].map((label) =>
      drawer.getByRole('textbox', { name: label }),
    );
    await user.type(name, 'Oynanış Şekli');
    await user.clear(high);
    await user.type(high, '1');
    await user.click(drawer.getByRole('button', { name: 'Ekle' }));
    expect(drawer.getByRole('alert')).toHaveTextContent('Puan aralığını 0 ile 1.000 arasında');
    await user.clear(low);
    await user.type(low, '0');
    await user.clear(high);
    await user.type(high, '2,5');
    await user.click(drawer.getByRole('button', { name: 'Ekle' }));
    await waitFor(() => expect(name).toHaveValue(''));
    expect(name).toHaveFocus();
    expect(served.bodies('POST stages/st1/items')).toEqual([
      { key: 'oynanis-sekli', name: 'Oynanış Şekli', config: { scale: [0, 2.5] } },
    ]);
  });

  it('asks why once somebody is scored, and says what becomes of the points', async () => {
    const user = await show({ given: GIVEN, competition: { status: 'open' } });
    await card();
    await rowMenu(user, 'Kod', 'Düzenle');
    let drawer = within(await screen.findByRole('dialog', { name: 'Kod kriteri' }));
    const high = drawer.getByRole('textbox', { name: 'En yüksek puan' });
    await user.clear(high);
    await user.type(high, '4');
    expect(drawer.getByText(OUT_OF_SCALE)).toBeInTheDocument();
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    expect(drawer.getByRole('alert')).toHaveTextContent('Neden gerekli');
    await user.type(drawer.getByRole('textbox', { name: 'Neden' }), 'Aralık yanlıştı');
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(served.bodies('PATCH stages/st1/items/k2')).toEqual([
        { config: { scale: [1, 4] }, reason: 'Aralık yanlıştı' },
      ]),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Kod kriteri' })).not.toBeInTheDocument(),
    );

    // The order breaks ties, so it is a change of the scoring too
    await rowMenu(user, 'Kod', 'Yukarı taşı');
    drawer = within(
      await screen.findByRole('alertdialog', { name: 'Kod kriteri yukarı taşınsın mı?' }),
    );
    await user.type(drawer.getByRole('textbox', { name: 'Neden' }), 'Kod daha önemli');
    await user.click(drawer.getByRole('button', { name: 'Taşı' }));
    await waitFor(() => expect(core.items().map(({ name }) => name)).toEqual(['Kod', 'Tasarım']));
    expect(served.bodies('PATCH stages/st1/items/k2').at(-1)).toEqual({
      position: 1,
      reason: 'Kod daha önemli',
    });

    await user.click(screen.getByRole('button', { name: 'Kriter ekle' }));
    drawer = within(await screen.findByRole('dialog', { name: 'Kriter ekle' }));
    expect(drawer.getByText(/jüri yeni kriteri de puanlayana kadar/)).toBeInTheDocument();
  });

  it('says what of the points another way of judging leaves out', async () => {
    const user = await show({
      items: PLAIN,
      given: PLAIN_GIVEN,
      competition: { status: 'open' },
    });
    await screen.findAllByRole('list', { name: 'Kriter ortalamaları' });
    expect(core.leaderboard().rows.map(({ entrantId, score }) => [entrantId, score])).toEqual([
      ['n1', 17],
      ['n2', 9],
      ['n3', null],
    ]);
    const drawer = await scoring(user);
    const method = drawer.getByRole('combobox', { name: 'Yöntem' });
    expect(drawer.queryByText(OUT_OF_SCALE)).not.toBeInTheDocument();
    await user.selectOptions(method, 'Jüri: eşit ağırlıklı kriterler (1–5)');
    expect(drawer.getByText(OUT_OF_SCALE)).toBeInTheDocument();
    await user.type(drawer.getByRole('textbox', { name: 'Neden' }), 'Beş puan yeter');
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    // As it says: Ada is left without a score, and Efe comes first
    await waitFor(() =>
      expect(core.leaderboard().rows.map(({ entrantId, score }) => [entrantId, score])).toEqual([
        ['n2', 9],
        ['n1', null],
        ['n3', null],
      ]),
    );
  });

  it('says what z-scores need of the composite result', async () => {
    const user = await show({ competition: { status: 'open' } });
    const drawer = await scoring(user);
    await user.selectOptions(
      drawer.getByRole('combobox', { name: 'Jüri farkını dengeleme' }),
      'Ortalamasına uzaklığı (z-puanı)',
    );
    const reason = drawer.queryByRole('textbox', { name: 'Neden' });
    if (reason) await user.type(reason, 'Jüriler dengelensin');
    const { answer } = core;
    jest.spyOn(core, 'answer').mockImplementation((method, url, body) =>
      method === 'PATCH'
        ? {
            status: 400,
            json: { code: 'competition_invalid', reason: 'normalization_required' },
          }
        : answer(method, url, body),
    );
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    expect(await drawer.findByRole('alert')).toHaveTextContent(
      'Z-puanı birleşik sonuçta yalnız "En düşük 0, en yüksek 100" ile sayılır.',
    );
  });

  it('says that the places given do not count by criteria, nor those past a smaller number', async () => {
    const user = await show({
      items: [],
      stage: { config: STACK.config },
      given: [{ judgeId: 'j1', submissionId: 'n1-v1', pick: 1 }],
    });
    await screen.findByText(/en iyi 3'ü sıralama\./);
    const drawer = await scoring(user);
    const picks = drawer.getByRole('textbox', { name: 'Her jürinin seçtiği' });
    await user.clear(picks);
    await user.type(picks, '2');
    expect(drawer.getByText(/Jürinin 2\. sıradan sonraki seçimleri sayılmaz/)).toBeInTheDocument();
    await user.selectOptions(
      drawer.getByRole('combobox', { name: 'Yöntem' }),
      'Jüri: ağırlıklı kriterler',
    );
    expect(
      drawer.getByText(
        'Jürinin verdiği sıralar bu yöntemde sayılmaz. Eski yönteme dönersen yeniden sayılır.',
      ),
    ).toBeInTheDocument();
  });

  it('says it too to who may not see whether judges scored, and to nobody when none did', async () => {
    const user = await show({
      closed: 'judges_here',
      items: PLAIN,
      competition: { status: 'open' },
    });
    let drawer = await scoring(user);
    await user.selectOptions(
      drawer.getByRole('combobox', { name: 'Yöntem' }),
      'Jüri: eşit ağırlıklı kriterler (1–5)',
    );
    expect(drawer.getByText(OUT_OF_SCALE)).toBeInTheDocument();
    cleanup();
    const again = await show({ items: PLAIN, competition: { status: 'open' } });
    await card();
    drawer = await scoring(again);
    await again.selectOptions(
      drawer.getByRole('combobox', { name: 'Yöntem' }),
      'Jüri: eşit ağırlıklı kriterler (1–5)',
    );
    expect(drawer.queryByText(OUT_OF_SCALE)).not.toBeInTheDocument();
  });

  describe('with points the ranking does not show, which core wants a reason for', () => {
    // Nobody has a score: all of what was given is past the scale
    const hidden = {
      items: PLAIN.map((one) => ({ ...one, config: { scale: [1, 5] } })),
      given: [{ judgeId: 'j1', submissionId: 'n1-v1', points: { k1: 9, k2: 8 } }],
      competition: { status: 'open' as const },
    };
    const patches = (id: string) => served.bodies(`PATCH stages/st1/items/${id}`);

    it('asks it in the drawer of a criterion', async () => {
      const user = await show(hidden);
      await rowMenu(user, 'Kod', 'Düzenle');
      const drawer = within(await screen.findByRole('dialog', { name: 'Kod kriteri' }));
      const high = drawer.getByRole('textbox', { name: 'En yüksek puan' });
      await user.clear(high);
      await user.type(high, '10');
      expect(drawer.queryByRole('textbox', { name: 'Neden' })).not.toBeInTheDocument();
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await user.type(await drawer.findByRole('textbox', { name: 'Neden' }), 'Aralık dardı');
      expect(drawer.getByRole('alert')).toHaveTextContent('Neden gerekli');
      expect(high).toHaveValue('10');
      expect(drawer.getByText(OUT_OF_SCALE)).toBeInTheDocument();
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() =>
        expect(patches('k2').at(-1)).toEqual({ config: {}, reason: 'Aralık dardı' }),
      );
      await waitFor(() => expect(core.leaderboard().rows[0].score).toBe(8));
    });

    it('asks it when a criterion is moved', async () => {
      const user = await show(hidden);
      await rowMenu(user, 'Kod', 'Yukarı taşı');
      const question = within(
        await screen.findByRole('alertdialog', { name: 'Kod kriteri yukarı taşınsın mı?' }),
      );
      await user.type(question.getByRole('textbox', { name: 'Neden' }), 'Önce kod');
      await user.click(question.getByRole('button', { name: 'Taşı' }));
      await waitFor(() =>
        expect(patches('k2')).toEqual([{ position: 1 }, { position: 1, reason: 'Önce kod' }]),
      );
      await waitFor(() => expect(core.items().map(({ id }) => id)).toEqual(['k2', 'k1']));
    });

    it('asks it when a criterion is taken out', async () => {
      const user = await show(hidden);
      await rowMenu(user, 'Kod', 'Kaldır…');
      const question = within(await screen.findByRole('alertdialog'));
      expect(question.queryByRole('textbox', { name: 'Neden' })).not.toBeInTheDocument();
      await user.click(question.getByRole('button', { name: 'Kaldır' }));
      await user.type(await question.findByRole('textbox', { name: 'Neden' }), 'Fazlaydı');
      await user.click(question.getByRole('button', { name: 'Kaldır' }));
      await waitFor(() =>
        expect(patches('k2')).toEqual([{ archived: true }, { archived: true, reason: 'Fazlaydı' }]),
      );
      expect(
        await screen.findByRole('button', { name: 'Kaldırılan kriterler (1)' }),
      ).toBeInTheDocument();
    });

    it('asks it when the last criterion taken out is brought back', async () => {
      const user = await show({
        given: PLAIN_GIVEN,
        items: [{ ...PLAIN[0], archivedAt: '2026-12-26T10:00:00Z' }],
        competition: { status: 'open' },
      });
      await user.click(await screen.findByRole('button', { name: 'Kaldırılan kriterler (1)' }));
      await user.click(screen.getByRole('button', { name: 'Tasarım kriteri: geri getir' }));
      const question = within(await screen.findByRole('alertdialog'));
      expect(
        question.getByText('Şimdiki aralığa uyan puanları yeniden sayılır.'),
      ).toBeInTheDocument();
      await user.click(question.getByRole('button', { name: 'Geri getir' }));
      await user.type(await question.findByRole('textbox', { name: 'Neden' }), 'Yanlışlıkla');
      await user.click(question.getByRole('button', { name: 'Geri getir' }));
      await waitFor(() =>
        expect(patches('k1')).toEqual([
          { archived: false },
          { archived: false, reason: 'Yanlışlıkla' },
        ]),
      );
      await waitFor(() => expect(core.leaderboard().rows[0].score).toBe(9));
    });
  });

  it('sends whoever sets it up to take submissions first', async () => {
    const said = /Bu aşama teslim almıyor.*"Teslim al…"ı seç/;
    await show({ settings: null });
    await card();
    expect(await screen.findByText(said)).toBeInTheDocument();
    cleanup();
    await show();
    await card();
    await screen.findByRole('heading', { name: 'Teslimler' });
    expect(screen.queryByText(said)).not.toBeInTheDocument();
  });

  it('has the short name of the tie, and no box over a table it calls hidden', async () => {
    const user = await show({ given: GIVEN });
    await screen.findAllByRole('list', { name: 'Kriter ortalamaları' });
    expect(screen.getByText(/Yalnız yöneticiler görür\./)).toBeInTheDocument();
    expect(screen.queryByText('Bu tabloyu başkalarına gösterme')).not.toBeInTheDocument();
    const drawer = await scoring(user);
    expect(drawer.getByRole('combobox', { name: '1. eşitlik kuralı' })).toHaveDisplayValue(
      'Önce ilk kriter, sonra sıradakiler',
    );
  });

  it('takes a criterion out and brings it back', async () => {
    const user = await show({ competition: { status: 'open' } });
    await rowMenu(user, 'Kod', 'Kaldır…');
    await user.click(await screen.findByRole('button', { name: 'Kaldır' }));
    await user.click(await screen.findByRole('button', { name: 'Kaldırılan kriterler (1)' }));
    await user.click(screen.getByRole('button', { name: 'Kod kriteri: geri getir' }));
    await user.click(await screen.findByRole('button', { name: 'Geri getir' }));
    await waitFor(() => expect(core.items().some((one) => one.archivedAt)).toBe(false));
  });

  it('ranks by what the judges gave, with nothing typed in, and marks who lacks some', async () => {
    await show({ given: GIVEN });
    const header = await screen.findByRole('columnheader', { name: 'Puan' });
    const table = within(header.closest<HTMLElement>('[role="table"]')!);
    const scores = await table.findAllByRole('list', { name: 'Kriter ortalamaları' });
    expect(scores[0]).toHaveTextContent('Tasarım 8,5, 2 jüriKod 4,5, 2 jüri');
    expect(scores[1]).toHaveTextContent('Tasarım 6, 1 jüriKod —, 0 jüri');
    expect(table.getAllByText('Eksik puanlandı')).toHaveLength(1);
    expect(table.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Puansızlara puan ver' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Değiştir: tabloyu kim görür' }),
    ).not.toBeInTheDocument();
  });

  it('shows the averages shorter than the score, which is of the exact ones, and the first criterion first', async () => {
    const by = (submissionId: string, k1: number[], k2: number[]) =>
      k1.map((one, at) => ({
        judgeId: `j${at}`,
        submissionId,
        points: { k1: one, k2: k2[at] },
      }));
    await show({
      items: PLAIN.map((one) => ({ ...one, config: one.id === 'k1' ? { weight: 3 } : {} })),
      versions: PEOPLE.map(({ id }) => versionOf(id)),
      // 3 × 8,666… + 5,333… and, twice, 3 × 5 + 6 = 3 × 6 + 3
      given: [
        ...by('n1-v1', [8, 9, 9], [5, 5, 6]),
        ...by('n2-v1', [5], [6]),
        ...by('n3-v1', [6], [3]),
      ],
    });
    const scores = await screen.findAllByRole('list', { name: 'Kriter ortalamaları' });
    expect(scores[0]).toHaveTextContent('Tasarım 8,67, 3 jüriKod 5,33, 3 jüri');
    expect(screen.getAllByText('31,333').length).toBeGreaterThan(0);
    expect(core.leaderboard().rows.map(({ entrantId, rank }) => [entrantId, rank])).toEqual([
      ['n1', 1],
      ['n3', 2],
      ['n2', 3],
    ]);
  });

  it('warns before publishing of who is not scored by all of their judges', async () => {
    const user = await show({
      given: GIVEN,
      competition: { status: 'closed', publicResults: true },
    });
    await user.click(screen.getByRole('button', { name: 'İlan et…' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Sonuç ilanı' }));
    expect(
      await drawer.findByText(
        'Eksik puanlanan 1 kişi var, şimdiki puanıyla sıralanır: Efe Deneme.',
      ),
    ).toBeInTheDocument();
    expect(drawer.getByRole('button', { name: 'İlan et' })).toBeEnabled();
  });

  it.each([
    ['competes_here', /katıldığın için jüri puanlarını ilk ilandan önce göremezsin/],
    ['judges_here', /Hepsini puanlayınca sıralama burada açılır/],
  ] as const)('says why the ranking is not shown: %s', async (closed, said) => {
    await show({ closed, given: GIVEN });
    expect(await screen.findByText(said)).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Puan' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Who sent nothing is known without it
    if (closed === 'judges_here')
      expect(await screen.findByRole('button', { name: /^Teslim yok/ })).toBeInTheDocument();
  });

  it('says that a refused submission is not ranked by its judges', async () => {
    const user = await show({ given: GIVEN });
    await user.click(await screen.findByRole('button', { name: 'Ada Örnek: bekliyor' }));
    expect(
      await screen.findByText(
        /Reddedilen ve yarışma dışı bırakılan teslimin jüri puanı sayılmaz \(ilk ilandan önce\)/,
      ),
    ).toBeInTheDocument();
    const before = served.bodies('GET leaderboard').length;
    await user.type(await screen.findByRole('textbox', { name: 'Neden' }), 'Kural dışı');
    await user.click(screen.getByRole('button', { name: 'Reddet' }));
    // It leaves the ranking on screen too
    await waitFor(() => expect(served.bodies('GET leaderboard').length).toBeGreaterThan(before));
  });

  it('has the judges put the best in order, and no criteria', async () => {
    const user = await show({
      items: [],
      stage: { config: { ...STACK.config, picks: 2 } },
      given: [{ judgeId: 'j1', submissionId: 'n1-v1', pick: 1 }],
    });
    expect(
      await screen.findByText("Jüri: en iyi 2'yi sıralama. İlk sıra 2, son sıra 1 puan verir."),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kriter ekle' })).not.toBeInTheDocument();
    const drawer = await scoring(user);
    expect(drawer.getByRole('combobox', { name: 'Yöntem' })).toHaveDisplayValue(
      "Jüri: en iyi 2'yi sıralama",
    );
  });

  it('takes no rule without criteria while there are some, and clears what another does not take', async () => {
    const user = await show({ competition: { status: 'open' } });
    const drawer = await scoring(user);
    const method = drawer.getByRole('combobox', { name: 'Yöntem' });
    await user.selectOptions(method, "Jüri: en iyi 3'ü sıralama");
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    expect(drawer.getByRole('alert')).toHaveTextContent(
      'Bu yöntemde kriter olmaz. Önce Kriterler bölümünden kriterleri kaldır.',
    );
    await user.selectOptions(method, 'Jüri: eşit ağırlıklı kriterler (1–5)');
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    expect(
      await drawer.findByText(/şu ayarlar silinir: Tasarım ağırlık 3, Kod 1–5\./),
    ).toBeInTheDocument();
    await user.click(drawer.getByRole('button', { name: 'Ayarları sil ve kaydet' }));
    await waitFor(() => expect(core.stage().config).toEqual(DEVPOST.config));
  });

  it('says in the history what changed in words', async () => {
    const user = await show();
    core.wrote('updated', {
      stageId: 'st1',
      itemId: 'k1',
      fields: ['items.config'],
      changes: [{ field: 'items.config', from: {}, to: { weight: 3, scale: [1, 5] } }],
    });
    core.wrote('updated', {
      stageId: 'st1',
      fields: ['strategy', 'config'],
      changes: [
        { field: 'strategy', from: 'manual', to: 'rubric' },
        { field: 'config', from: {}, to: DEVPOST.config },
      ],
    });
    await pickCommand(user, 'Geçmiş');
    expect(await screen.findByText(/Tasarım kriteri: ağırlık 1 → 3/)).toHaveTextContent(
      'puan aralığı 1–10 → 1–5',
    );
    expect(
      screen.getByText('Puanlama yöntemi: Elle puan → Jüri: eşit ağırlıklı kriterler (1–5)'),
    ).toBeInTheDocument();
  });
});
