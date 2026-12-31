import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { pickCommand } from '@/test/competition-menu';
import { RUBRIC } from '@/test/competition-strategies';
import { coreFetchOf } from '@/test/core-fetch';
import { criterionOf, judgeOf, judgingCore, type Given } from '@/test/judging-core';
import { versionOf } from '@/test/submission-core';

jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));

const PEOPLE = [
  { id: 'n1', displayName: 'Ada Örnek' },
  { id: 'n2', displayName: 'Efe Deneme' },
  { id: 'n3', displayName: 'Su Misal' },
];
const ITEMS = [criterionOf('k1', 1, 'Tasarım'), criterionOf('k2', 2, 'Kod')];
const VERSIONS = [versionOf('n1', 2), versionOf('n2'), versionOf('n3')];
const JUDGES = [judgeOf('j1', 'Nil Temsil'), judgeOf('j2', 'Can Sınama')];
const GIVEN: Given[] = [
  { judgeId: 'j1', submissionId: 'n1-v2', points: { k1: 8, k2: 4 }, comment: 'Akıcı' },
  { judgeId: 'j2', submissionId: 'n1-v2', points: { k1: 2, k2: 2 } },
  { judgeId: 'j1', submissionId: 'n2-v1', points: { k1: 6 } },
];
const APART = [{ judgeId: 'j2', entrantId: 'n2', state: 'recused' as const }];
const ACCOUNTS = [
  { userId: 'u8', name: 'Grace Deneme', email: 'g***@std.yildiz.edu.tr' },
  { userId: 'u9', name: 'Misafir Örnek', guest: 'misafir@example.org' },
];
const LEFT_OUT = 'Puanları sayılmıyor';
const WAY_OUT =
  'Bitirmesi için onu yeniden bu aşamanın jürisine al ya da şimdiki puanıyla ilan et.';
const FINAL = {
  id: 'st2',
  position: 2,
  name: 'Final',
  strategy: 'rubric',
  config: RUBRIC.presets[0].config,
  visibility: 'hidden' as const,
};

describe('who judges a Competition', () => {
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

  async function show(
    options: Partial<Parameters<typeof judgingCore>[0]> = {},
    judgesUntil?: Date,
  ) {
    core = judgingCore({
      people: PEOPLE,
      items: ITEMS,
      versions: VERSIONS,
      judges: JUDGES,
      given: GIVEN,
      apart: APART,
      accounts: ACCOUNTS,
      ...options,
      // As every core with judging says it: it keeps results
      competition: { publicResults: true, ...options.competition },
    });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage judgesUntil={judgesUntil} />);
    await screen.findByRole('heading', { name: 'Sıralama' });
    return user;
  }
  type User = ReturnType<typeof userEvent.setup>;
  const judges = async () =>
    within(await screen.findByRole('list', { name: 'Jüri üyeleri' }))
      .getAllByRole('listitem')
      .map((one) => one.textContent);
  const listed = async (name: string) =>
    within(await screen.findByRole('list', { name: 'Jüri üyeleri' }))
      .getByText(name)
      .closest('li');
  const rowMenu = async (user: User, name: string, item: string) => {
    await user.click(await screen.findByRole('button', { name: `${name}: eylemler` }));
    await user.click(await screen.findByRole('menuitem', { name: item }));
  };
  const search = async (user: User, typed: string) => {
    await user.click(await screen.findByRole('button', { name: 'Jüri ekle' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Jüri ekle' }));
    await user.type(drawer.getByRole('searchbox'), typed);
    return drawer;
  };

  it('says how far each judge is, and each submission', async () => {
    const user = await show();
    expect(await screen.findByText('1 / 3 teslimin puanlaması tamam.')).toBeInTheDocument();
    expect(await judges()).toEqual([
      'Nil Temsil1 / 3 puanladı · 1 yarım kaldı',
      'Can Sınama1 / 2 puanladı · 1 çekildi',
    ]);
    await user.click(screen.getByRole('button', { name: /^Teslimler/ }));
    // The unfinished ones first
    const rows = screen.getAllByRole('button', { name: /jüriden/ });
    expect(rows.map((one) => one.getAttribute('aria-label'))).toEqual([
      'Efe Deneme: 1 jüriden 0 puanladı',
      'Su Misal: 2 jüriden 0 puanladı',
      'Ada Örnek: 2 jüriden 2 puanladı',
    ]);
    expect(screen.getByText('Bekleyen: Nil Temsil, Can Sınama')).toBeInTheDocument();
    await user.click(rows[0]);
    const drawer = within(await screen.findByRole('dialog', { name: 'Efe Deneme' }));
    expect(
      within(drawer.getByRole('list', { name: 'Jüri' }))
        .getAllByRole('listitem')
        .map((one) => one.textContent),
    ).toEqual(['Nil TemsilYarım kaldı', 'Can SınamaÇekildi']);
  });

  it('shows what each gave once core tells it, after the result', async () => {
    const user = await show({
      competition: { status: 'closed', latestResult: { version: 1 } as never },
      judges: [JUDGES[0], { ...JUDGES[1], revokedAt: '2026-12-26T09:00:00Z' }],
    });
    await user.click(await screen.findByRole('button', { name: /^Teslimler/ }));
    await user.click(await screen.findByRole('button', { name: /^Ada Örnek: 2 jüriden/ }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Ada Örnek' }));
    expect(drawer.getByText('Tasarım 8 · Kod 4')).toBeInTheDocument();
    expect(drawer.getByText('Akıcı')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    // What counts in a result is settled
    expect(screen.queryByRole('button', { name: 'Can Sınama: eylemler' })).not.toBeInTheDocument();
  });

  it('adds a Member by name and a guest by the whole address', async () => {
    const user = await show({ judges: [], given: [], apart: [] });
    expect(await screen.findByText('Henüz jüri yok')).toBeInTheDocument();
    let drawer = await search(user, 'grace');
    await user.click(await drawer.findByRole('button', { name: /Grace Deneme/ }));
    const ask = await screen.findByRole('alertdialog', { name: 'Grace Deneme jüri olsun mu?' });
    expect(ask).toHaveTextContent('Ona bildirim gitmez, sen haber ver.');
    // One Stage alone is judged: nothing to choose
    expect(within(ask).queryByRole('checkbox')).not.toBeInTheDocument();
    await user.click(within(ask).getByRole('button', { name: 'Jüri yap' }));
    await waitFor(() =>
      expect(served.bodies('POST judges')).toEqual([{ userId: 'u8', stageIds: [] }]),
    );
    expect(await judges()).toEqual(['Grace Deneme0 / 3 puanladı']);

    drawer = await search(user, 'grace');
    await user.click(await drawer.findByRole('button', { name: /Grace Deneme/ }));
    expect(drawer.getByRole('alert')).toHaveTextContent('Grace Deneme zaten jüride.');
    await user.clear(drawer.getByRole('searchbox'));
    await user.type(drawer.getByRole('searchbox'), 'yok@example.org');
    expect(await drawer.findByText('Bu adresle açılmış hesap yok')).toBeInTheDocument();
    await user.clear(drawer.getByRole('searchbox'));
    await user.type(drawer.getByRole('searchbox'), 'misafir@example.org');
    expect(await drawer.findByRole('button', { name: /Misafir Örnek/ })).toBeInTheDocument();
  });

  it('asks which Stages where judges score several, and changes them', async () => {
    const user = await show({ competition: { stages: [{}, FINAL] as never } });
    expect((await judges())[0]).toBe(
      'Nil Temsil1 / 3 puanladı · 1 yarım kaldı · Bütün jürili aşamalar',
    );
    await rowMenu(user, 'Nil Temsil', 'Aşamalarını değiştir…');
    const ask = within(await screen.findByRole('alertdialog'));
    await user.click(ask.getByRole('checkbox', { name: /^Bütün jürili aşamalar/ }));
    await user.click(ask.getByRole('button', { name: 'Kaydet' }));
    expect(await ask.findByRole('alert')).toHaveTextContent('En az bir aşama seç.');
    expect(served.bodies('DELETE judges/j1')).toHaveLength(0);
    await user.click(ask.getByRole('checkbox', { name: 'Final' }));
    await user.click(ask.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(served.bodies('POST judges')).toEqual([{ userId: 'u-j1', stageIds: ['st2'] }]),
    );
    await waitFor(async () =>
      expect((await judges())[0]).toBe('Nil TemsilBu aşamada değil · Final'),
    );
    // What they left half scored here is not waited for: Efe has nobody to wait for
    await user.click(screen.getByRole('button', { name: /^Teslimler/ }));
    expect(
      screen
        .getAllByRole('button', { name: /jüriden/ })
        .map((one) => one.getAttribute('aria-label')),
    ).toEqual([
      'Efe Deneme: 0 jüriden 0 puanladı',
      'Su Misal: 1 jüriden 0 puanladı',
      'Ada Örnek: 2 jüriden 2 puanladı',
    ]);
    expect(screen.queryByText(/Bekleyen:.*Nil Temsil/)).not.toBeInTheDocument();
  });

  describe('whose Stages are changed, in two requests', () => {
    const several = { competition: { stages: [{}, FINAL] as never } };
    /** What becomes of the next requests: refused before it is done, or done and its answer lost. */
    const breaks = (method: string, ...how: Array<'refused' | 'lost'>) => {
      const answer = core.answer;
      core.answer = (asked, url, body) => {
        const next = asked === method && url.pathname.includes('/judges') ? how.shift() : undefined;
        if (next === 'lost') answer(asked, url, body);
        return next
          ? { status: next === 'lost' ? 502 : 503, json: { title: 'Bad gateway' } }
          : answer(asked, url, body);
      };
    };
    const toFinal = async (user: User) => {
      await rowMenu(user, 'Nil Temsil', 'Aşamalarını değiştir…');
      const ask = within(await screen.findByRole('alertdialog'));
      await user.click(ask.getByRole('checkbox', { name: /^Bütün jürili aşamalar/ }));
      await user.click(ask.getByRole('checkbox', { name: 'Final' }));
      await user.click(ask.getByRole('button', { name: 'Kaydet' }));
      return ask;
    };
    const saved = () =>
      waitFor(() => {
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
        expect(core.judges().find(({ id }) => id === 'j1')).toMatchObject({ stageIds: ['st2'] });
        expect(core.judges().find(({ id }) => id === 'j1')?.revokedAt).toBeUndefined();
      });

    it('says that they are off when they could not be added, and then only adds', async () => {
      const user = await show(several);
      breaks('POST', 'refused');
      const ask = await toFinal(user);
      expect(await ask.findByRole('alert')).toHaveTextContent(
        /^Jüriden alındı ama yeniden eklenemedi\. Yeniden kaydet ya da "Jüri ekle"den ekle\.$/,
      );
      expect(core.judges()[0].revokedAt).toBeDefined();
      await user.click(ask.getByRole('button', { name: 'Kaydet' }));
      await saved();
      expect(served.bodies('DELETE judges/j1')).toHaveLength(1);
      expect(served.bodies('POST judges')).toHaveLength(2);
    });

    it('goes on to add them when the answer of taking them off is lost', async () => {
      const user = await show(several);
      breaks('DELETE', 'lost');
      await toFinal(user);
      await saved();
      expect(served.bodies('DELETE judges/j1')).toHaveLength(1);
      expect(served.bodies('POST judges')).toHaveLength(1);
    });

    it('adds nobody while it is not known that they are off', async () => {
      const user = await show(several);
      breaks('DELETE', 'refused');
      const ask = await toFinal(user);
      expect(await ask.findByRole('alert')).not.toHaveTextContent('Jüriden alındı');
      expect(served.bodies('POST judges')).toHaveLength(0);
      await user.click(ask.getByRole('button', { name: 'Kaydet' }));
      await saved();
    });

    it('stops when another organizer has taken them off, and adds them on the second press', async () => {
      const user = await show(several);
      await judges();
      core.revokeJudge('j1');
      const ask = await toFinal(user);
      expect(await ask.findByRole('alert')).toHaveTextContent(
        'Bu kişi bu arada jüriden alınmış. Yeniden kaydedersen yeniden eklenir.',
      );
      expect(served.bodies('POST judges')).toHaveLength(0);
      await user.click(ask.getByRole('button', { name: 'Kaydet' }));
      await saved();
      expect(served.bodies('DELETE judges/j1')).toHaveLength(1);
    });

    it('goes on to add them when they are off by its own request, sent again', async () => {
      const user = await show(several);
      await judges();
      breaks('DELETE', 'lost');
      const broken = core.answer;
      // Nor can it be read whether they are off
      core.answer = (method, url, body) =>
        method === 'GET' &&
        url.pathname.endsWith('/judges') &&
        served.bodies('DELETE judges/j1').length === 1
          ? { status: 503, json: { title: 'Unavailable' } }
          : broken(method, url, body);
      const ask = await toFinal(user);
      expect(await ask.findByRole('alert')).toBeInTheDocument();
      expect(served.bodies('POST judges')).toHaveLength(0);
      await user.click(ask.getByRole('button', { name: 'Kaydet' }));
      await saved();
      expect(served.bodies('DELETE judges/j1')).toHaveLength(2);
      expect(served.bodies('POST judges')).toHaveLength(1);
    });

    it('stops again when they were added and taken off by others after its own request', async () => {
      const user = await show(several);
      await judges();
      breaks('DELETE', 'lost');
      const broken = core.answer;
      core.answer = (method, url, body) => {
        const [asked, sent] = ['DELETE judges/j1', 'POST judges'].map(
          (n) => served.bodies(n).length,
        );
        if (method === 'GET' && url.pathname.endsWith('/judges') && asked === 1)
          return { status: 503, json: { title: 'Unavailable' } };
        // Another organizer is a moment faster
        if (method === 'POST' && url.pathname.endsWith('/judges') && sent === 1)
          core.assignJudge({ userId: 'u-j1', stageIds: ['st1'] });
        return broken(method, url, body);
      };
      const ask = await toFinal(user);
      const says = (text: string) =>
        waitFor(() => expect(ask.getByRole('alert')).toHaveTextContent(text));
      await ask.findByRole('alert');
      await user.click(ask.getByRole('button', { name: 'Kaydet' }));
      await says('bu arada başka aşamalarla yeniden eklenmiş');
      core.revokeJudge('j1');
      await user.click(ask.getByRole('button', { name: 'Kaydet' }));
      await says('Bu kişi bu arada jüriden alınmış. Yeniden kaydedersen yeniden eklenir.');
      expect(served.bodies('POST judges')).toHaveLength(1);
      await user.click(ask.getByRole('button', { name: 'Kaydet' }));
      await saved();
    });

    it('is done when the answer of adding them is lost', async () => {
      const user = await show(several);
      breaks('POST', 'lost');
      await toFinal(user);
      await saved();
      expect(served.bodies('POST judges')).toHaveLength(1);
    });

    it('is done on the second press too, when that could not be read', async () => {
      const user = await show(several);
      breaks('POST', 'lost');
      const lost = core.answer;
      let reads = 0;
      core.answer = (method, url, body) => {
        // The list right after the lost answer, and the one the card reads
        const listed = method === 'GET' && url.pathname.endsWith('/judges');
        return listed && served.bodies('POST judges').length === 1 && (reads += 1) <= 2
          ? { status: 503, json: { title: 'Unavailable' } }
          : lost(method, url, body);
      };
      const ask = await toFinal(user);
      expect(await ask.findByRole('alert')).toBeInTheDocument();
      await user.click(ask.getByRole('button', { name: 'Kaydet' }));
      await saved();
      expect(served.bodies('DELETE judges/j1')).toHaveLength(1);
    });

    it('takes them off first when another organizer has added them meanwhile', async () => {
      const user = await show(several);
      breaks('POST', 'refused');
      const ask = await toFinal(user);
      await ask.findByRole('alert');
      core.assignJudge({ userId: 'u-j1', stageIds: ['st1'] });
      await user.click(ask.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() =>
        expect(ask.getByRole('alert')).toHaveTextContent('bu arada başka aşamalarla yeniden'),
      );
      await user.click(ask.getByRole('button', { name: 'Kaydet' }));
      await saved();
    });
  });

  it.each([
    ['judges another Stage now', { stageIds: ['st2'] }],
    ['was taken off', { revokedAt: '2026-12-26T09:00:00Z' }],
  ])('names who left a submission half scored: one who %s', async (_, values) => {
    const user = await show({
      competition: { stages: [{}, FINAL] as never },
      judges: [{ ...JUDGES[0], ...values }, JUDGES[1]],
      given: [
        GIVEN[0],
        GIVEN[1],
        GIVEN[2],
        { judgeId: 'j2', submissionId: 'n2-v1', points: { k1: 6, k2: 6 } },
      ],
      apart: [],
    });
    // Efe has a whole score too, and is not complete: the ranking says the same
    expect(await screen.findByText('1 / 3 teslimin puanlaması tamam.')).toBeInTheDocument();
    expect(await screen.findAllByText('Eksik puanlandı')).toHaveLength(1);
    expect((await judges()).find((one) => one?.startsWith('Nil'))).not.toContain('yarım kaldı');
    await user.click(screen.getByRole('button', { name: /^Teslimler/ }));
    expect(screen.getByText('Puanı yarım kalan: Nil Temsil')).toBeInTheDocument();
    expect(screen.getByText('Bekleyen: Can Sınama')).toBeInTheDocument();
    // And how it gets whole, or that it need not
    await user.click(screen.getByRole('button', { name: /^Efe Deneme: .*jüriden/ }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Efe Deneme' }));
    const [nil, can] = ['Nil Temsil', 'Can Sınama'].map(
      (name) => drawer.getByText(name).closest('li')!,
    );
    expect(nil).toHaveTextContent(`Yarım kaldı${WAY_OUT}`);
    expect(can).not.toHaveTextContent(WAY_OUT);
  });

  it.each([
    ['of one still waited for', true, {}],
    ['to who may not assign judges', false, { revokedAt: '2026-12-26T09:00:00Z' }],
  ])('tells no way out of a half score %s', async (_, assignJudges, values) => {
    const user = await show({
      judges: [{ ...JUDGES[0], ...values }, JUDGES[1]],
      apart: [],
      competition: { can: { publish: true, assignJudges } },
    });
    await user.click(await screen.findByRole('button', { name: /^Teslimler/ }));
    await user.click(screen.getByRole('button', { name: /^Efe Deneme: .*jüriden/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Efe Deneme' });
    expect(drawer).toHaveTextContent('Yarım kaldı');
    expect(drawer).not.toHaveTextContent(WAY_OUT);
  });

  it.each([
    ['scored it by the criteria before', 3, GIVEN],
    [
      'put it in a place there is no more',
      2,
      [
        { judgeId: 'j1', submissionId: 'n2-v1', pick: 3 },
        { judgeId: 'j2', submissionId: 'n1-v2', pick: 1 },
      ],
    ],
  ])(
    'misses no score of one who left, where the best are put in order: who %s',
    async (_, picks, given) => {
      const user = await show({
        items: [],
        stage: { config: { ...RUBRIC.presets[2].config, picks } },
        judges: [
          { ...JUDGES[0], revokedAt: '2026-12-26T09:00:00Z' },
          { ...JUDGES[1], revokedAt: '2026-12-26T09:00:00Z' },
          judgeOf('j3', 'Ece Sınama'),
        ],
        given: [
          ...given,
          ...VERSIONS.map(({ id }, at) => ({
            judgeId: 'j3',
            submissionId: id,
            // Seen, and not among the best
            ...(at < 2 ? { pick: at + 1 } : {}),
          })),
        ],
        apart: [],
      });
      expect(await screen.findByText('3 / 3 teslimin puanlaması tamam.')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^Teslimler/ }));
      expect(screen.queryByText(/Puanı yarım kalan/)).not.toBeInTheDocument();
      // As the ranking has it
      expect(screen.queryByText('Eksik puanlandı')).not.toBeInTheDocument();
      expect(core.leaderboard().rows.map(({ partiallyJudged }) => partiallyJudged)).toEqual([
        false,
        false,
        false,
      ]);
      // Nobody is asked for more, so the chip does not ask either
      await user.click(screen.getByRole('button', { name: /^Efe Deneme: .*jüriden/ }));
      const drawer = within(await screen.findByRole('dialog', { name: 'Efe Deneme' }));
      const chip = drawer.getByText('Bu yöntemde sayılmıyor');
      expect(chip.closest('li')).toHaveTextContent('Nil Temsil');
      expect(chip.className).not.toContain('warning');
      expect(drawer.queryByText('Yarım kaldı')).not.toBeInTheDocument();
    },
  );

  it.each([
    [
      'who scored by the criteria before',
      { scoresExcludedAt: undefined },
      'Bu yöntemde sayılmıyor',
    ],
    ['whose scores are left out', { scoresExcludedAt: '2026-12-26T10:00:00Z' }, LEFT_OUT],
  ])('says one thing alone of one who left, %s, after the result too', async (_, values, says) => {
    const user = await show({
      items: [],
      stage: { config: { ...RUBRIC.presets[2].config, picks: 3 } },
      competition: { status: 'closed', latestResult: { version: 1 } as never },
      judges: [{ ...JUDGES[0], revokedAt: '2026-12-26T09:00:00Z', ...values }, JUDGES[1]],
      given: [
        { judgeId: 'j1', submissionId: 'n2-v1', points: { k1: 6 } },
        { judgeId: 'j2', submissionId: 'n2-v1' },
      ],
      apart: [],
    });
    await user.click(await screen.findByRole('button', { name: /^Teslimler/ }));
    await user.click(screen.getByRole('button', { name: /^Efe Deneme: .*jüriden/ }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Efe Deneme' }));
    expect(
      within(drawer.getByRole('list', { name: 'Jüri' }))
        .getAllByRole('listitem')
        .map((one) => one.textContent),
      // Can saw it and picked others
    ).toEqual(['Can SınamaPuanladıİlk sıralara koymadı', `Nil Temsil${says}`]);
  });

  it('says in one look, in the list and for each submission, that scores are left out', async () => {
    const user = await show({
      judges: [JUDGES[0], { ...JUDGES[1], scoresExcludedAt: '2026-12-26T10:00:00Z' }],
      given: [{ judgeId: 'j2', submissionId: 'n2-v1', points: { k1: 6, k2: 6 } }],
      apart: [],
    });
    const chips = [within((await listed('Can Sınama'))!).getByText(LEFT_OUT)];
    await user.click(screen.getByRole('button', { name: /^Teslimler/ }));
    // Scored, and not scored yet
    for (const [name, says] of [
      ['Efe Deneme', `Can SınamaPuanladı${LEFT_OUT}`],
      ['Ada Örnek', `Can Sınama${LEFT_OUT}`],
    ]) {
      await user.click(screen.getByRole('button', { name: new RegExp(`^${name}: .*jüriden`) }));
      const drawer = within(await screen.findByRole('dialog', { name }));
      const can = drawer.getByText('Can Sınama').closest('li')!;
      expect(can.textContent).toContain(says);
      chips.push(within(can).getByText(LEFT_OUT));
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    }
    expect(new Set(chips.map((one) => one.className)).size).toBe(1);
    expect(chips[0].className).toContain('destructive');
  });

  it('says half of one who still puts the best in order', async () => {
    const user = await show({
      items: [],
      stage: { config: { ...RUBRIC.presets[2].config, picks: 3 } },
      apart: [],
    });
    await user.click(await screen.findByRole('button', { name: /^Teslimler/ }));
    await user.click(screen.getByRole('button', { name: /^Efe Deneme: .*jüriden/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Efe Deneme' });
    expect(drawer).toHaveTextContent('Yarım kaldı');
    expect(drawer).not.toHaveTextContent('Bu yöntemde sayılmıyor');
  });

  it('is closed to new judges and other Stages once the Event is long over', async () => {
    const several = { competition: { stages: [{}, FINAL] as never } };
    const user = await show({ ...several, ended: true });
    await rowMenu(user, 'Nil Temsil', 'Aşamalarını değiştir…');
    let ask = within(await screen.findByRole('alertdialog'));
    await user.click(ask.getByRole('button', { name: 'Kaydet' }));
    // It could not be known before: they are off, and it says so
    expect(await ask.findByRole('alert')).toHaveTextContent(
      'Jüriden alındı ama yeniden eklenemedi: Etkinlik biteli 30 günü geçti; artık jüri eklenemez.',
    );
    await user.click(ask.getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Jüri ekle' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Can Sınama: eylemler' }));
    expect((await screen.findAllByRole('menuitem')).map((one) => one.textContent)).toEqual([
      'Jüriden al…',
    ]);
    cleanup();

    // With the Event's date it is closed before anybody is taken off
    const again = await show(several, new Date('2020-01-31T10:00:00Z'));
    await judges();
    expect(screen.queryByRole('button', { name: 'Jüri ekle' })).not.toBeInTheDocument();
    await again.click(screen.getByRole('button', { name: 'Nil Temsil: eylemler' }));
    expect((await screen.findAllByRole('menuitem')).map((one) => one.textContent)).toEqual([
      'Jüriden al…',
    ]);
  });

  it('says of somebody left out that what they give is too, as they are assigned again', async () => {
    const LEFT_OUT =
      'Puanları sayılmıyor; yeni vereceği puanlar da sayılmaz. Saydırmak için listeden "Puanlarını yeniden say…"ı seç.';
    const out = { userId: 'u8', scoresExcludedAt: '2026-12-25T09:00:00Z' };
    const user = await show({
      competition: { stages: [{}, FINAL] as never },
      judges: [
        judgeOf('j1', 'Grace Deneme', { ...out, revokedAt: '2026-12-25T08:00:00Z' }),
        judgeOf('j2', 'Can Sınama', { scoresExcludedAt: '2026-12-25T09:00:00Z' }),
      ],
    });
    const drawer = await search(user, 'grace');
    await user.click(await drawer.findByRole('button', { name: /Grace Deneme/ }));
    let ask = await screen.findByRole('alertdialog', { name: 'Grace Deneme jüri olsun mu?' });
    expect(ask).toHaveTextContent(LEFT_OUT);
    await user.click(within(ask).getByRole('button', { name: 'Vazgeç' }));
    await user.keyboard('{Escape}');
    await rowMenu(user, 'Can Sınama', 'Aşamalarını değiştir…');
    ask = await screen.findByRole('alertdialog', { name: /Can Sınama hangi aşamaları/ });
    expect(ask).toHaveTextContent(LEFT_OUT);
    expect(ask).not.toHaveTextContent('sayılmaya devam eder');
  });

  it('takes a judge off, leaves their scores out with a reason, and counts them again', async () => {
    const user = await show();
    await screen.findByText('1 / 3 teslimin puanlaması tamam.');
    await rowMenu(user, 'Can Sınama', 'Jüriden al…');
    let ask = await screen.findByRole('alertdialog', { name: 'Can Sınama jüriden alınsın mı?' });
    expect(ask).toHaveTextContent('Verdiği puanlar sayılmaya devam eder.');
    await user.click(within(ask).getByRole('button', { name: 'Jüriden al' }));
    await waitFor(async () =>
      expect((await judges())[1]).toBe('Can SınamaJüriden alındı1 teslim puanladı'),
    );
    // Their score still counts: 8 + 4 and 2 + 2
    expect(core.leaderboard().rows[0].score).toBe(8);

    await rowMenu(user, 'Can Sınama', 'Puanları sayılmasın…');
    ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Sayılmasın' }));
    expect(await within(ask).findByRole('alert')).toHaveTextContent('Neden gerekli');
    expect(served.bodies('PATCH judges/j2')).toHaveLength(0);
    await user.type(within(ask).getByRole('textbox', { name: 'Neden' }), 'Herkese 2 verdi');
    const before = served.bodies('GET leaderboard').length;
    await user.click(within(ask).getByRole('button', { name: 'Sayılmasın' }));
    await waitFor(async () => expect((await judges())[1]).toContain('Puanları sayılmıyor'));
    expect(served.bodies('PATCH judges/j2')).toEqual([
      { scoresExcluded: true, reason: 'Herkese 2 verdi' },
    ]);
    expect(core.leaderboard().rows[0].score).toBe(12);
    expect(served.bodies('GET leaderboard').length).toBeGreaterThan(before);

    // Assigned again they are still left out, until counted again
    core.assignJudge({ userId: 'u-j2' });
    await pickCommand(user, 'Yenile');
    await waitFor(async () =>
      expect((await judges())[1]).toBe('Can SınamaPuanları sayılmıyor1 / 2 puanladı · 1 çekildi'),
    );
    await rowMenu(user, 'Can Sınama', 'Puanlarını yeniden say…');
    ask = await screen.findByRole('alertdialog');
    expect(within(ask).queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(within(ask).getByRole('button', { name: 'Yeniden say' }));
    await waitFor(async () =>
      expect((await judges())[1]).toBe('Can Sınama1 / 2 puanladı · 1 çekildi'),
    );
  });

  it('is only read by who may not assign judges, and by nobody new once it is cancelled', async () => {
    await show({ competition: { can: { publish: true, assignJudges: false } } });
    expect(await judges()).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Jüri ekle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nil Temsil: eylemler' })).not.toBeInTheDocument();
  });

  it('takes nobody into a cancelled one', async () => {
    const user = await show({ competition: { status: 'cancelled', cancelReason: 'Salon yok' } });
    expect(await judges()).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Jüri ekle' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Nil Temsil: eylemler' }));
    expect((await screen.findAllByRole('menuitem')).map((one) => one.textContent)).toEqual([
      'Jüriden al…',
    ]);
  });

  it.each([
    ['', false, 'Can SınamaBütün jürili aşamalar'],
    [' by an older core', true, 'Can SınamaPuanları sayılmıyorBütün jürili aşamalar'],
  ])('tells an organizer who competes nothing of what counts%s', async (_, tellsAll, can) => {
    const user = await show({
      closed: 'competes_here',
      tellsAll,
      competition: { stages: [{}, FINAL] as never },
      judges: [JUDGES[0], { ...JUDGES[1], scoresExcludedAt: '2026-12-25T09:00:00Z' }],
    });
    expect(
      await screen.findByText(/katıldığın için jürinin ne kadar puanladığını göremezsin/),
    ).toBeInTheDocument();
    expect(await judges()).toEqual(['Nil TemsilBütün jürili aşamalar', can]);
    await user.click(screen.getByRole('button', { name: 'Can Sınama: eylemler' }));
    expect((await screen.findAllByRole('menuitem')).map((one) => one.textContent)).toEqual([
      'Aşamalarını değiştir…',
      'Jüriden al…',
    ]);
    // Nor, over either core, that the scores go on counting
    await user.click(screen.getByRole('menuitem', { name: 'Jüriden al…' }));
    let ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent('Artık puan veremez.');
    expect(ask).not.toHaveTextContent('sayılmaya devam');
    await user.click(within(ask).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await rowMenu(user, 'Can Sınama', 'Aşamalarını değiştir…');
    ask = await screen.findByRole('alertdialog');
    expect(ask).not.toHaveTextContent('sayılmaya devam');
    expect(ask).toHaveTextContent(
      tellsAll ? 'Puanları sayılmıyor' : 'Çıkardığın aşamada artık puan veremez.',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is not there over a core without judging', async () => {
    await show({ off: true });
    await waitFor(() => expect(served.bodies('GET judges')).toHaveLength(1));
    expect(screen.queryByRole('heading', { name: 'Jüri' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says in the history what was done with a judge', async () => {
    const user = await show();
    core.revokeJudge('j2');
    core.leaveOutJudge('j2', { scoresExcluded: true, reason: 'Herkese 2 verdi' });
    core.wrote('judge_rescored', { judgeId: 'j1', entrantId: 'n1', version: 2 });
    core.wrote('judge_recused', { judgeId: 'j1', entrantId: 'n3' });
    await pickCommand(user, 'Geçmiş');
    expect(await screen.findByText('Su Misal: jüri puanlamaktan çekildi')).toBeInTheDocument();
    expect(screen.getByText('Ada Örnek: jüri verdiği puanı değiştirdi')).toBeInTheDocument();
    expect(screen.getByText('Can Sınama: jüri puanları sayılmıyor')).toBeInTheDocument();
    expect(screen.getByText('Neden: Herkese 2 verdi')).toBeInTheDocument();
    expect(screen.getByText('Can Sınama jüriden alındı')).toBeInTheDocument();
  });
});
