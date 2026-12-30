import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { questionsApi } from '@/lib/api/competition-questions';
import {
  competitionsApi,
  type Competition,
  type Leaderboard,
  type TableView,
} from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { competitionCore, type Refusal } from '@/test/competition-core';
import { pickCommand } from '@/test/competition-menu';

jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: async () => ({}) } }));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));
jest.mock('@/lib/api/events', () => ({ eventsApi: { list: jest.fn() } }));
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: {
    listByEvent: jest.fn(),
    get: jest.fn(),
    move: jest.fn(),
    cancel: jest.fn(),
    update: jest.fn(),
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
    entries: jest.fn(),
  },
}));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;
const { updateStage, strategies, entries } = questionsApi as jest.Mocked<typeof questionsApi>;

// As core writes it: a Date would cut it to milliseconds
const READ_AT = '2026-12-23T14:05:06.123456Z';
const STAGE = {
  id: 'st1',
  position: 1,
  strategy: 'manual',
  config: {},
  startsAt: '2026-12-23T14:00:00+03:00',
  endsAt: '2026-12-23T17:00:00+03:00',
  visibility: 'hidden',
  updatedAt: READ_AT,
} as const;
const competition = (values: Partial<Competition> = {}, stage: object = {}): Competition => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'GECEKODU',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'individual',
  status: 'running',
  slug: 'kod-yarisi-1f9c2e',
  stages: [{ ...STAGE, ...stage }],
  createdAt: '',
  updatedAt: '',
  publicResults: true,
  latestResult: null,
  can: { publish: true, assignStaff: false, archive: false },
  ...values,
});
const board = (view?: Partial<TableView>, aheadOfPublic = true): Leaderboard => ({
  competitionId: 'c1',
  stageId: 'st1',
  strategy: 'manual',
  ...(view ? { public: { state: 'hidden', audience: 'nobody', ...view }, aheadOfPublic } : {}),
  rows: [{ rank: 1, entrantId: 'n1', displayName: 'Ada Lovelace', score: 50, entryId: 'x1' }],
});
const HREF = 'https://yildizskylab.com/yarisma/kod-yarisi-1f9c2e';
const FROZEN = { visibility: 'frozen', freezeAt: '2026-12-23T16:00:00+03:00' };
const refused = (status: number, code: string, fields = {}) =>
  new ProblemError(status, 'x', { code, fields });

async function show(of: Competition, on: Leaderboard, canManage = true) {
  api.listByEvent.mockResolvedValue([of]);
  api.get.mockResolvedValue(of);
  api.leaderboard.mockResolvedValue(on);
  const user = userEvent.setup();
  render(<CompetitionBoard eventId="e1" canManage={canManage} />);
  await screen.findAllByText('Ada Lovelace');
  return user;
}
const bar = () => screen.getByRole('region', { name: 'Tablo dışarıda' });
const change = () => screen.queryByRole('button', { name: 'Değiştir: tabloyu kim görür' });
async function openDrawer(user: ReturnType<typeof userEvent.setup>) {
  await user.click(change()!);
  return within(await screen.findByRole('dialog', { name: 'Tabloyu kim görür' }));
}

// jsdom has no PointerEvent; base-ui's Switch sends one on a click
beforeAll(() => {
  if (!('PointerEvent' in window))
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
});

describe('who sees the table', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-23T16:30:00+03:00'));
    window.history.replaceState(null, '', '/events/e1/competition');
    api.entrants.mockResolvedValue([]);
    api.entries.mockResolvedValue([]);
    api.adjustments.mockResolvedValue([]);
    api.history.mockResolvedValue([]);
    api.results.mockResolvedValue([]);
    api.staff.mockResolvedValue([]);
    strategies.mockResolvedValue([]);
    entries.mockResolvedValue([]);
  });
  afterEach(() => jest.restoreAllMocks());

  it('is not drawn over a core that does not say it, by the ranking or by the stage', async () => {
    await show(competition({}, { visibility: undefined }), board());
    expect(screen.queryByRole('region', { name: 'Tablo dışarıda' })).not.toBeInTheDocument();
    expect(screen.queryByText('Bu tabloyu başkalarına gösterme')).not.toBeInTheDocument();
    expect(change()).not.toBeInTheDocument();
  });

  it.each<[string, Partial<Competition>, object, Partial<TableView>, string]>([
    ['hidden', {}, {}, {}, 'GizliYalnız yöneticiler görür.'],
    [
      'not begun',
      { status: 'open' },
      FROZEN,
      {},
      'GizliYarışma başlayınca herkes görür. 23 Ara 16:00 anında donar.',
    ],
    [
      'not public',
      { publicResults: false },
      { visibility: 'live' },
      {},
      'Gizli"Herkese açık" kapalı; tabloyu kimse görmez.',
    ],
    [
      'switched off on the site',
      {},
      { visibility: 'live' },
      {},
      'GizliEtkinlik yayında değil ya da sitedeki sonuç sayfaları kapalı; tabloyu kimse görmez.',
    ],
    [
      'closed, core says no more',
      { status: 'closed' },
      { visibility: 'live' },
      {},
      'GizliTabloyu kimse görmez: etkinlik yayında değil, sitedeki sonuç sayfaları kapalı ya da kapanış saati kayıtlı değil.',
    ],
    [
      'live until it freezes',
      {},
      { ...FROZEN, freezeAt: '2026-12-23T16:45:00+03:00' },
      { state: 'live', audience: 'everyone' },
      'CanlıHerkes görüyor. 23 Ara 16:45 anında donar.',
    ],
    [
      'the participants’',
      {},
      { visibility: 'participants' },
      { state: 'live', audience: 'participants' },
      'CanlıYalnız yarışanlar görüyor.',
    ],
    [
      'frozen',
      {},
      FROZEN,
      { state: 'frozen', audience: 'everyone', asOf: '2026-12-23T16:00:00+03:00' },
      'DonmuşHerkes 23 Ara 16:00 anındaki hâlini görüyor.',
    ],
    [
      'over',
      { status: 'closed' },
      { visibility: 'live' },
      { state: 'ended', audience: 'everyone', asOf: '2026-12-23T17:01:00+03:00' },
      'KapandıHerkes 23 Ara 17:01 anındaki hâlini görüyor; sonuç ilan edilmedi.',
    ],
    [
      'published',
      { status: 'closed', latestResult: { version: 1, publishedAt: '2026-12-23T18:00:00Z' } },
      {},
      { state: 'published', audience: 'everyone' },
      'İlan edildiHerkes son ilan edilen sonucu görüyor.',
    ],
  ])('says how it stands outside: %s', async (_, values, stage, view, text) => {
    await show(competition(values, stage), board(view));
    expect(bar()).toHaveTextContent(text);
    // The page's address only where anyone may open it
    expect(Boolean(within(bar()).queryByRole('link'))).toBe(view.audience === 'everyone');
  });

  it('marks what others do not see, and sends to the public page to project', async () => {
    const user = await show(
      competition({}, FROZEN),
      board({ state: 'frozen', audience: 'everyone', asOf: '2026-12-23T16:00:00+03:00' }),
    );
    const mark = within(bar()).getByRole('status');
    expect(mark).toHaveTextContent('Bu tabloyu başkalarına gösterme');
    expect(mark).toHaveTextContent('Ekrana yansıtmak için herkese açık sayfayı aç.');
    expect(screen.getByRole('link', { name: 'Herkese açık sayfa' })).toHaveAttribute('href', HREF);
    await user.click(screen.getByRole('button', { name: 'Bağlantıyı kopyala' }));
    expect(await navigator.clipboard.readText()).toBe(HREF);

    // Not copied: the address is there to be
    jest.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    await user.click(screen.getByRole('button', { name: 'Bağlantıyı kopyala' }));
    expect(await within(bar()).findByRole('alert')).toHaveTextContent(HREF);
  });

  it.each([
    ['no result yet', {}, 'hidden', false],
    ['a result, off the page now', { version: 1 }, 'hidden', true],
    ['a result the table has left', { version: 1 }, 'published', true],
  ] as const)(
    'marks the table of judges once there is a result: %s',
    async (_, result, state, marked) => {
      await show(
        competition(
          {
            status: 'closed',
            publicResults: true,
            ...('version' in result
              ? { latestResult: { ...result, publishedAt: '2026-12-23T18:00:00Z' } }
              : {}),
          },
          { strategy: 'rubric', visibility: 'hidden' },
        ),
        board({ state, audience: state === 'hidden' ? 'nobody' : 'everyone' }),
      );
      expect(Boolean(screen.queryByText('Bu tabloyu başkalarına gösterme'))).toBe(marked);
    },
  );

  it('says it lightly while the table outside is live, and not at all when they are the same', async () => {
    const live = competition({}, { visibility: 'live' });
    const view = { state: 'live', audience: 'everyone' } as const;
    const user = await show(live, board(view));
    expect(screen.queryByText('Bu tabloyu başkalarına gösterme')).not.toBeInTheDocument();
    expect(bar()).toHaveTextContent('Puansız kişiler ve gizli adlar yalnız burada görünür.');
    api.leaderboard.mockResolvedValue(board(view, false));
    await pickCommand(user, 'Yenile');
    await waitFor(() => expect(bar()).not.toHaveTextContent('yalnız burada görünür'));
    // Never this table: its rows have the organizers' own notes all the same
    expect(screen.getByRole('link', { name: 'Herkese açık sayfa' })).toBeInTheDocument();
  });

  it('is chosen by whoever may publish alone, until the competition is cancelled', async () => {
    const reader = { publish: false, assignStaff: false, archive: false };
    await show(competition({ can: reader }, FROZEN), board({}), false);
    expect(bar()).toHaveTextContent('Bu tabloyu başkalarına gösterme');
    expect(change()).not.toBeInTheDocument();
  });

  it('is not chosen once cancelled', async () => {
    await show(competition({ status: 'cancelled' }), board({}));
    expect(bar()).toHaveTextContent('Yarışma iptal edildi; tabloyu kimse görmez.');
    expect(change()).not.toBeInTheDocument();
  });

  it('asks for the moment, within the contest’s time, and why; sends what it was read with', async () => {
    const user = await show(competition(), board({}));
    const drawer = await openDrawer(user);
    expect(drawer.getAllByRole('radio').map((one) => one.closest('label')!.textContent)).toEqual([
      expect.stringMatching(/^Kimse/),
      expect.stringMatching(/^Herkes, canlı/),
      expect.stringMatching(/^Herkes, bir ana kadar/),
      expect.stringMatching(/^Yalnız yarışanlar/),
    ]);
    expect(drawer.getByRole('radio', { name: /^Kimse/ })).toBeChecked();
    expect(drawer.queryByLabelText('Neden')).not.toBeInTheDocument();
    await user.click(drawer.getByRole('radio', { name: /bir ana kadar/ }));
    const keep = drawer.getByRole('button', { name: 'Kaydet' });
    await user.click(keep);
    expect(drawer.getByRole('alert')).toHaveTextContent('Donma anını yaz.');
    const moment = drawer.getByLabelText('Donma anı');
    await user.type(moment, '23.12.2026 17:01');
    await user.click(keep);
    expect(drawer.getByRole('alert')).toHaveTextContent(
      'Donma anı 23 Ara 14:00 ile 23 Ara 17:00 arasında olmalı.',
    );
    await user.clear(moment);
    await user.type(moment, '23.12.2026 16:45');
    await user.click(keep);
    expect(drawer.getByRole('alert')).toHaveTextContent('Neden gerekli.');
    expect(updateStage).not.toHaveBeenCalled();

    updateStage.mockResolvedValue(
      competition({}, { visibility: 'frozen', freezeAt: '2026-12-23T16:45:00+03:00' }),
    );
    await user.type(drawer.getByLabelText('Neden'), 'Son dakikalar sürpriz');
    await user.click(keep);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Tabloyu kim görür' })).not.toBeInTheDocument(),
    );
    expect(updateStage.mock.calls).toEqual([
      [
        'c1',
        'st1',
        {
          visibility: 'frozen',
          freezeAt: new Date('2026-12-23T16:45:00+03:00').toISOString(),
          basedOn: READ_AT,
          reason: 'Son dakikalar sürpriz',
        },
      ],
    ]);
  });

  it('asks for no reason before it starts', async () => {
    const user = await show(competition({ status: 'open' }), board({}));
    const drawer = await openDrawer(user);
    await user.click(drawer.getByRole('radio', { name: /Yalnız yarışanlar/ }));
    updateStage.mockResolvedValue(competition({ status: 'open' }, { visibility: 'participants' }));
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(updateStage).toHaveBeenCalledWith('c1', 'st1', {
        visibility: 'participants',
        basedOn: READ_AT,
      }),
    );
  });

  describe('once a freeze has passed', () => {
    const view = {
      state: 'frozen',
      audience: 'everyone',
      asOf: '2026-12-23T16:00:00+03:00',
    } as const;
    const ask = () =>
      screen.queryByRole('alertdialog', { name: 'Saklanan puanlar gösterilsin mi?' });
    const start = async () => {
      const user = await show(competition({}, FROZEN), board(view));
      const drawer = await openDrawer(user);
      updateStage.mockResolvedValue(competition({}, { visibility: 'live' }));
      return { user, drawer };
    };

    it.each([/Herkes, canlı/, /Yalnız yarışanlar/])(
      'asks before %s shows what it kept back',
      async (name) => {
        const { user, drawer } = await start();
        await user.click(drawer.getByRole('radio', { name }));
        await user.type(drawer.getByLabelText('Neden'), 'Ödül töreni');
        await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
        await waitFor(() => expect(ask()).toHaveTextContent('geri alınamaz'));
        await user.click(within(ask()!).getByRole('button', { name: 'Vazgeç' }));
        expect(updateStage).not.toHaveBeenCalled();
        await waitFor(() => expect(ask()).not.toBeInTheDocument());
        await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
        await user.click(
          within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Göster' }),
        );
        await waitFor(() => expect(updateStage).toHaveBeenCalledTimes(1));
      },
    );

    it.each([
      ['a later moment', '23.12.2026 16:15', true],
      ['an earlier one', '23.12.2026 15:45', false],
    ])('asks before %s: %s', async (_, typed, asks) => {
      const { user, drawer } = await start();
      const moment = drawer.getByLabelText('Donma anı');
      await user.clear(moment);
      await user.type(moment, typed);
      await user.type(drawer.getByLabelText('Neden'), 'Yanlış yazıldı');
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      if (asks) await waitFor(() => expect(ask()).toBeInTheDocument());
      else await waitFor(() => expect(updateStage).toHaveBeenCalledTimes(1));
      expect(updateStage).toHaveBeenCalledTimes(asks ? 0 : 1);
    });

    it('hides it all without asking', async () => {
      const { user, drawer } = await start();
      await user.click(drawer.getByRole('radio', { name: /^Kimse/ }));
      await user.type(drawer.getByLabelText('Neden'), 'Yanlış tablo');
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() =>
        expect(updateStage.mock.lastCall![2]).toMatchObject({ visibility: 'hidden' }),
      );
      expect(updateStage.mock.lastCall![2]).not.toHaveProperty('freezeAt');
    });
  });

  it('shows what somebody else has chosen meanwhile, and writes over it only on that', async () => {
    const user = await show(competition(), board({}));
    const drawer = await openDrawer(user);
    await user.click(drawer.getByRole('radio', { name: /Herkes, canlı/ }));
    await user.type(drawer.getByLabelText('Neden'), 'Salona yansıtılacak');
    const newer = '2026-12-23T16:29:01.654321Z';
    api.get.mockResolvedValue(competition({}, { ...FROZEN, updatedAt: newer }));
    updateStage.mockRejectedValueOnce(refused(409, 'stage_changed'));
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    expect(await drawer.findByRole('alert')).toHaveTextContent(
      'Yarışmanın ayarları bu arada değişti. Güncel hâline bakıp yeniden kaydet.',
    );
    expect(updateStage.mock.lastCall![2]).toMatchObject({ basedOn: READ_AT });
    expect(drawer.getByText('Şimdi kayıtlı: Herkes, bir ana kadar (23 Ara 16:00)')).toBeVisible();
    expect(drawer.getByRole('radio', { name: /Herkes, canlı/ })).toBeChecked();

    // Theirs has frozen since: it is asked on that
    updateStage.mockResolvedValue(competition({}, { visibility: 'live' }));
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Göster' }),
    );
    await waitFor(() =>
      expect(updateStage.mock.lastCall![2]).toMatchObject({ visibility: 'live', basedOn: newer }),
    );
  });

  it('asks why when core does, the competition having started meanwhile', async () => {
    const user = await show(competition({ status: 'open' }), board({}));
    const drawer = await openDrawer(user);
    await user.click(drawer.getByRole('radio', { name: /Herkes, canlı/ }));
    api.get.mockResolvedValue(competition());
    updateStage.mockRejectedValueOnce(refused(400, 'reason_required'));
    await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
    expect(await drawer.findByLabelText('Neden')).toBeInTheDocument();
    expect(drawer.getByRole('alert')).toHaveTextContent('Neden gerekli.');
  });

  it('says so when the changed one cannot be read, and brings the refusal on screen', async () => {
    const user = await show(competition(), board({}));
    const drawer = await openDrawer(user);
    await user.click(drawer.getByRole('radio', { name: /Herkes, canlı/ }));
    await user.type(drawer.getByLabelText('Neden'), 'Salona yansıtılacak');
    api.get.mockRejectedValue(new TypeError('Failed to fetch'));
    updateStage.mockRejectedValueOnce(refused(409, 'stage_changed'));
    const seen = jest.fn();
    Element.prototype.scrollIntoView = function (this: Element, how) {
      seen(this.textContent, how);
    };
    const keep = drawer.getByRole('button', { name: 'Kaydet' });
    await user.click(keep);
    const said = 'Bu arada değişti ama güncel hâli okunamadı. Biraz sonra yeniden kaydet.';
    expect(await drawer.findByRole('alert')).toHaveTextContent(said);
    expect(seen).toHaveBeenLastCalledWith(said, { block: 'nearest' });
    expect(keep).toHaveFocus();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  describe('as core works it out', () => {
    let core: ReturnType<typeof competitionCore>;
    const answering =
      <A extends unknown[], T>(does: (...args: A) => T) =>
      async (...args: A) => {
        try {
          return does(...args);
        } catch (err) {
          const { status, code, ...fields } = err as Refusal;
          throw refused(status, code, fields);
        }
      };
    async function showCore(values: Partial<Competition>, stage: object) {
      core = competitionCore(competition(values, stage), board().rows);
      const user = await show(core.get(), core.leaderboard());
      api.get.mockImplementation(answering(core.get));
      api.leaderboard.mockImplementation(answering(core.leaderboard));
      api.move.mockImplementation(answering((_, to) => core.move(to)));
      api.cancel.mockImplementation(answering((_, reason) => core.cancel(reason)));
      api.update.mockImplementation(answering((_, body) => core.update(body)));
      updateStage.mockImplementation(answering((_id, _stage, body) => core.updateStage(body)));
      return user;
    }
    const says = (text: string) => waitFor(() => expect(bar()).toHaveTextContent(text));

    it('follows the start, the close and the reopening', async () => {
      const user = await showCore({ status: 'open' }, { visibility: 'live' });
      expect(bar()).toHaveTextContent('Yarışma başlayınca herkes görür.');
      await user.click(screen.getByRole('button', { name: 'Başlat' }));
      await says('CanlıHerkes görüyor.');
      expect(screen.queryByText('Bu tabloyu başkalarına gösterme')).not.toBeInTheDocument();
      expect(within(bar()).getByRole('link')).toHaveAttribute('href', HREF);
      await user.click(screen.getByRole('button', { name: 'Kapat' }));
      await says('KapandıHerkes 23 Ara 16:30 anındaki hâlini görüyor; sonuç ilan edilmedi.');
      expect(screen.getByText('Bu tabloyu başkalarına gösterme')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Yeniden aç' }));
      await says('CanlıHerkes görüyor.');
    });

    it('follows "Herkese açık", off and on', async () => {
      const user = await showCore({}, { visibility: 'live' });
      expect(bar()).toHaveTextContent('CanlıHerkes görüyor.');
      const open = screen.getByRole('switch', { name: /Herkese açık/ });
      await user.click(open);
      await says('Gizli"Herkese açık" kapalı; tabloyu kimse görmez.');
      expect(within(bar()).queryByRole('link')).not.toBeInTheDocument();
      await user.click(open);
      await says('CanlıHerkes görüyor.');
    });

    it('follows the cancellation', async () => {
      const user = await showCore({}, { visibility: 'live' });
      await pickCommand(user, 'İptal et…');
      const question = within(await screen.findByRole('alertdialog'));
      await user.type(question.getByLabelText('Neden'), 'Salon kapandı');
      await user.click(question.getByRole('button', { name: 'Yarışmayı iptal et' }));
      await says('GizliYarışma iptal edildi; tabloyu kimse görmez.');
      expect(change()).not.toBeInTheDocument();
    });

    it.each([
      [
        '"Herkese açık" off and on',
        () => screen.getByRole('switch', { name: /Herkese açık/ }),
        () => screen.getByRole('switch', { name: /Herkese açık/ }),
      ],
      [
        'a close and a reopening',
        () => screen.getByRole('button', { name: 'Kapat' }),
        () => screen.findByRole('button', { name: 'Yeniden aç' }),
      ],
    ])('does not take the table between %s for the one now', async (_, off, on) => {
      const user = await showCore({}, { visibility: 'live' });
      let answer = () => {};
      api.leaderboard.mockImplementationOnce(() => {
        const between = core.leaderboard();
        return new Promise((resolve) => (answer = () => resolve(between)));
      });
      await user.click(off());
      await says('Dışarıdaki durum okunuyor…');
      await user.click(await on());
      await says('CanlıHerkes görüyor.');
      await act(async () => answer());
      await says('CanlıHerkes görüyor.');
      expect(within(bar()).getByRole('link')).toHaveAttribute('href', HREF);
    });

    it('says nothing of the old table until the new one is read, nor when it cannot be', async () => {
      const user = await showCore({ status: 'open' }, { visibility: 'live' });
      let fail = (_: Error) => {};
      api.leaderboard.mockReturnValue(new Promise((_, reject) => (fail = reject)));
      await user.click(screen.getByRole('button', { name: 'Başlat' }));
      await says('Dışarıdaki durum okunuyor…');
      expect(bar()).not.toHaveTextContent(/kimse görmez|Gizli|başlayınca/);
      expect(change()).toBeInTheDocument();
      fail(new TypeError('Failed to fetch'));
      await says('Dışarıdaki durum okunamadı; bu tabloyu başkalarına gösterme.');
      api.leaderboard.mockImplementation(answering(core.leaderboard));
      // The ranking's, above the others
      await user.click(screen.getAllByRole('button', { name: 'Tekrar dene' })[0]);
      await says('CanlıHerkes görüyor.');
    });

    it('follows the choice saved here, refused outside the contest’s time', async () => {
      const user = await showCore({}, {});
      const drawer = await openDrawer(user);
      await user.click(drawer.getByRole('radio', { name: /bir ana kadar/ }));
      await user.type(drawer.getByLabelText('Donma anı'), '23.12.2026 16:15');
      await user.type(drawer.getByLabelText('Neden'), 'Sürpriz');
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await says('DonmuşHerkes 23 Ara 16:15 anındaki hâlini görüyor.');
      expect(() =>
        core.updateStage({ freezeAt: '2026-12-23T18:00:00+03:00', reason: 'x' }),
      ).toThrow();
    });

    describe('that freezes on screen', () => {
      const FROZE = 'DonmuşHerkes 23 Ara 16:45 anındaki hâlini görüyor.';
      const after = (ms: number) => Date.parse('2026-12-23T16:45:00+03:00') + ms;
      /** What is read again `ms` after it froze; jest's own clock would stop the menus. */
      let read: (ms: number) => () => Promise<void>;
      beforeEach(async () => {
        const timers = jest.spyOn(window, 'setTimeout');
        await showCore({}, { ...FROZEN, freezeAt: '2026-12-23T16:45:00+03:00' });
        expect(bar()).toHaveTextContent('CanlıHerkes görüyor. 23 Ara 16:45 anında donar.');
        read = (ms) => {
          const [fire] = timers.mock.calls.find(([, wait]) => wait === 15 * 60_000 + ms)!;
          return () => act(async () => (fire as () => void)());
        };
        api.leaderboard.mockClear();
      });

      it('is read again', async () => {
        const first = read(5_000);
        jest.spyOn(Date, 'now').mockReturnValue(after(5_000));
        await first();
        await says(FROZE);
      });

      it('is read twice more when that failed or it was still live', async () => {
        const [first, second, third] = [5_000, 20_000, 65_000].map(read);
        await first();
        expect(bar()).toHaveTextContent('CanlıHerkes görüyor.');
        api.leaderboard.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        await second();
        jest.spyOn(Date, 'now').mockReturnValue(after(65_000));
        await third();
        await says(FROZE);
        expect(api.leaderboard).toHaveBeenCalledTimes(3);
      });

      it('is read as the tab is seen again, once it is over', async () => {
        const seen = () => act(async () => document.dispatchEvent(new Event('visibilitychange')));
        await seen();
        expect(api.leaderboard).not.toHaveBeenCalled();
        jest.spyOn(Date, 'now').mockReturnValue(after(60_000));
        await seen();
        await says(FROZE);
        await seen();
        expect(api.leaderboard).toHaveBeenCalledTimes(1);
      });
    });
  });

  it('is in the history, the old choice and the new one', async () => {
    const user = await show(competition({}, FROZEN), board({}));
    api.history.mockResolvedValue([
      {
        id: 'h1',
        kind: 'updated',
        at: '2026-12-23T15:00:00+03:00',
        actorName: 'Yasemin Kurul',
        data: {
          fields: ['visibility', 'freezeAt'],
          changes: [
            { field: 'visibility', from: 'hidden', to: 'frozen' },
            { field: 'freezeAt', from: null, to: '2026-12-23T16:00:00+03:00' },
          ],
          stageId: 'st1',
          reason: 'Son saat gizli',
        },
      },
    ]);
    await pickCommand(user, 'Geçmiş');
    const line = await screen.findByText(/Tabloyu gören/);
    expect(line).toHaveTextContent(
      'Tabloyu gören: Kimse → Herkes, bir ana kadar Tablonun donma anı: yok → 23 Ara 16:00',
    );
    expect(screen.getByText('Neden: Son saat gizli')).toBeInTheDocument();
  });
});
