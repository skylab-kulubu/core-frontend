import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import type { CompositeInput } from '@/lib/api/competition-stages';
import type { Competition } from '@/lib/api/competitions';
import { refuse } from '@/test/competition-core';
import { pickCommand } from '@/test/competition-menu';
import { coreCallUrl } from '@/test/core-call';
import { stageAnswer, stageCore } from '@/test/stage-core';

jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));

const PEOPLE = [
  ['n1', 'Ada Lovelace'],
  ['n2', 'Grace Hopper'],
  ['n3', 'Ken Thompson'],
  ['n4', 'Linus Torvalds'],
  ['n5', 'Barbara Liskov'],
].map(([entrantId, displayName]) => ({ entrantId, displayName }));

const FIRST = {
  id: 'st1',
  position: 1,
  strategy: 'manual',
  config: {},
  configVersion: 1,
  visibility: 'live' as const,
  updatedAt: '2026-10-01T09:00:00.123456Z',
};
const FINAL = { ...FIRST, id: 'st2', position: 2, name: 'Final', visibility: 'hidden' as const };
const SUPER = { ...FINAL, id: 'st3', position: 3, name: 'Süper final' };

const competitionOf = (values: Partial<Competition> = {}): Competition => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'GECEKODU',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'individual',
  status: 'running',
  stages: [FIRST, FINAL],
  createdAt: '',
  updatedAt: '',
  publicResults: true,
  latestResult: null,
  can: { publish: true, assignStaff: false, archive: false },
  ...values,
});

describe('several Stages', () => {
  // jsdom has no PointerEvent; base-ui sends one on a click
  beforeAll(() => {
    if (!('PointerEvent' in window))
      Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  });
  const realFetch = global.fetch;
  let core: ReturnType<typeof stageCore>;
  /** Another Competition of the Event, `c2`. */
  let other: ReturnType<typeof stageCore> | null;
  let sent: { method: string; path: string; body: unknown }[];
  /** Lists the stand-in has none of, by their path. */
  let lists: Record<string, unknown>;
  /** What happens to the next request of this name instead: before core gets it, or its answer. */
  let instead: Record<string, 'unsent' | 'lost' | 'old core' | (() => void)>;

  const calls = (name: string) => sent.filter(({ method, path }) => `${method} ${path}` === name);

  beforeEach(() => {
    let ids = 0;
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true,
      value: () => `new-${++ids}`,
    });
    window.history.replaceState(null, '', '/events/e1/competition');
    sent = [];
    instead = {};
    lists = {};
    other = null;
    global.fetch = jest.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = coreCallUrl(input);
      const method = init.method ?? 'GET';
      const path = `${url.pathname}${url.search}`.replace('/v1/competitions/c1', '');
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
      sent.push({ method, path, body });
      const name = `${method} ${path}`;
      const turn = instead[name];
      if (turn !== 'old core') delete instead[name];
      if (turn === 'unsent') throw new TypeError('Failed to fetch');
      if (typeof turn === 'function') turn();
      let answer = url.pathname.startsWith('/v1/competitions/c1')
        ? stageAnswer(core, method, url, body)
        : other && url.pathname.startsWith('/v1/competitions/c2')
          ? stageAnswer(other, method, url, body)
          : { status: 404, json: {} as unknown };
      if (turn === 'old core') answer = { status: 404, json: {} };
      if (method === 'GET' && lists[path]) answer = { status: 200, json: lists[path] };
      if (url.pathname.startsWith('/v1/events/e1/competitions'))
        answer = {
          status: 200,
          json: url.search.includes('inactive')
            ? []
            : [core, other].flatMap((one) => (one ? [one.get()] : [])),
        };
      if (turn === 'lost') throw new TypeError('Failed to fetch');
      return {
        ok: answer.status < 300,
        status: answer.status,
        headers: new Headers(),
        text: async () => JSON.stringify(answer.json),
      } as Response;
    }) as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  /** Points in a Stage, by Entrant. */
  const scored = (stageId: string, points: Record<string, number>) => {
    for (const [entrantId, value] of Object.entries(points))
      core.score({ entrantId, stageId, points: value });
  };
  const QUALIFIER = { n1: 90, n2: 70, n3: 70, n4: 40 };
  async function show() {
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByRole('button', { name: 'Diğer eylemler' });
    return user;
  }
  const menu = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
    const names = (await screen.findAllByRole('menuitem')).map((one) => one.textContent);
    await user.keyboard('{Escape}');
    return names;
  };
  const bar = () => screen.getByRole('region', { name: 'Aşamalar' });
  const inList = (list: HTMLElement) =>
    within(list)
      .getAllByRole('listitem')
      .map((one) => one.textContent);
  async function openAdvance(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Geçiş yap…' }));
    return within(await screen.findByRole('dialog', { name: 'Final aşamasına geçiş' }));
  }

  describe('a Competition of one Stage', () => {
    beforeEach(() => {
      core = stageCore(competitionOf({ stages: [FIRST] }), PEOPLE);
      scored('st1', QUALIFIER);
    });

    it('says nothing of Stages but the command that adds one, and names none to core', async () => {
      const user = await show();
      await screen.findByLabelText('Ada Lovelace: puan');
      expect((await menu(user)).filter((name) => /aşama/i.test(name ?? ''))).toEqual([
        'Aşama ekle…',
      ]);
      expect(document.body).not.toHaveTextContent(/aşama/i);
      expect(sent.filter(({ path }) => path.includes('stageId'))).toEqual([]);
    });

    it.each<[string, () => void]>([
      ['over a core with one Stage alone', () => (instead['GET /advancements'] = 'old core')],
      [
        'once it is over',
        () => (core = stageCore(competitionOf({ stages: [FIRST], status: 'closed' }), PEOPLE)),
      ],
    ])('offers no other one %s', async (_, first) => {
      first();
      const user = await show();
      await screen.findByLabelText('Ada Lovelace: puan');
      expect(await menu(user)).not.toContain('Aşama ekle…');
    });

    it('offers none to who does not manage it', async () => {
      core = stageCore(
        competitionOf({
          stages: [FIRST],
          can: { publish: false, assignStaff: false, archive: false },
        }),
        PEOPLE,
      );
      render(<CompetitionBoard eventId="e1" canManage={false} />);
      await screen.findByText('Ada Lovelace');
      expect(screen.queryByRole('button', { name: 'Diğer eylemler' })).not.toBeInTheDocument();
      expect(calls('GET /advancements')).toEqual([]);
    });

    it('adds one after it, empty, and goes there', async () => {
      const user = await show();
      await screen.findByLabelText('Ada Lovelace: puan');
      await pickCommand(user, 'Aşama ekle…');
      const drawer = within(await screen.findByRole('dialog', { name: 'Aşama ekle' }));
      const add = drawer.getByRole('button', { name: 'Aşama ekle' });
      expect(
        drawer.getByText(
          'Sonuç artık bu aşamadan çıkar. Geçiş yapılana kadar boş kalır. Tablosu gizli başlar.',
        ),
      ).toBeInTheDocument();
      await user.click(add);
      expect(drawer.getByRole('alert')).toHaveTextContent('Ad gerekli.');
      await user.type(drawer.getByLabelText('Ad'), 'Final');
      await user.dblClick(add);
      expect(await screen.findByText('Final aşaması eklendi')).toBeInTheDocument();
      expect(calls('POST /stages')).toHaveLength(1);
      expect(calls('POST /stages')[0].body).toEqual({ id: 'new-1', name: 'Final' });
      await waitFor(() =>
        expect(bar()).toHaveTextContent('Henüz kimse geçmedi. Geçiş 1. aşamada yapılır.'),
      );
      expect(
        within(bar()).getByRole('button', { name: 'Final', pressed: true }),
      ).toBeInTheDocument();
      expect(await screen.findByText('Sıralamada kimse yok')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Katılımcı ekle' })).not.toBeInTheDocument();
      expect(window.location.search).toContain('asama=new-1');
    });

    it('adds it once when the answer is lost', async () => {
      const user = await show();
      await pickCommand(user, 'Aşama ekle…');
      const drawer = within(await screen.findByRole('dialog', { name: 'Aşama ekle' }));
      await user.type(drawer.getByLabelText('Ad'), 'Final');
      // The first does not reach core
      instead['POST /stages'] = 'unsent';
      await user.click(drawer.getByRole('button', { name: 'Aşama ekle' }));
      expect(await drawer.findByRole('alert')).toHaveTextContent('aşama iki kez eklenmez');
      expect(core.get().stages).toHaveLength(1);
      // The second does, and only its answer is lost
      instead['POST /stages'] = 'lost';
      await user.click(drawer.getByRole('button', { name: 'Aşama ekle' }));
      expect(await screen.findByText('Final aşaması eklendi')).toBeInTheDocument();
      expect(calls('POST /stages').map(({ body }) => (body as { id: string }).id)).toEqual([
        'new-1',
        'new-1',
      ]);
      expect(core.get().stages).toHaveLength(2);
    });

    it('says why the dates were refused', async () => {
      core = stageCore(
        competitionOf({
          stages: [{ ...FIRST, startsAt: '2026-10-02T15:00:00Z', endsAt: '2026-10-02T18:00:00Z' }],
        }),
        PEOPLE,
      );
      const user = await show();
      await pickCommand(user, 'Aşama ekle…');
      const drawer = within(await screen.findByRole('dialog', { name: 'Aşama ekle' }));
      await user.type(drawer.getByLabelText('Ad'), 'Final');
      await user.type(drawer.getByLabelText('Başlangıç (isteğe bağlı)'), '01.10.2026 10:00');
      await user.click(drawer.getByRole('button', { name: 'Aşama ekle' }));
      expect(await drawer.findByRole('alert')).toHaveTextContent(
        'Bir aşama, öncekinin bitişinden önce başlayamaz',
      );
    });
  });

  describe('which one is on screen', () => {
    beforeEach(() => {
      core = stageCore(competitionOf(), PEOPLE);
      scored('st1', QUALIFIER);
    });

    it('is the last one somebody advanced to, with its own people and scores', async () => {
      core.advance('st1', { rule: 'top_n', n: 1, entrantIds: ['n1'], reason: 'Kural' });
      const user = await show();
      expect(await screen.findByLabelText('Ada Lovelace: puan')).toHaveValue('');
      expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
      expect(bar()).toHaveTextContent('Son aşama: sonuç bu sıralamadan çıkar.');
      expect(calls('GET /leaderboard')).toEqual([]);

      await user.type(screen.getByLabelText('Ada Lovelace: puan'), '12{Enter}');
      await screen.findByText('Ada Lovelace: 12 puan');
      expect(calls('POST /scores')[0].body).toEqual({
        entrantId: 'n1',
        stageId: 'st2',
        points: 12,
      });

      await user.click(within(bar()).getByRole('button', { name: '1. aşama' }));
      expect(await screen.findByLabelText('Grace Hopper: puan')).toHaveValue('70');
      expect(screen.getByLabelText('Ada Lovelace: puan')).toHaveValue('90');
      expect(bar()).toHaveTextContent('1 kişi Final aşamasına geçti');
      expect(window.location.search).toContain('asama=st1');
    });

    it('is the one the address names', async () => {
      window.history.replaceState(null, '', '/events/e1/competition?asama=st2');
      await show();
      expect(await screen.findByText('Sıralamada kimse yok')).toBeInTheDocument();
      expect(
        within(bar()).getByRole('button', { name: 'Final', pressed: true }),
      ).toBeInTheDocument();
    });

    it('is the first while the advancements cannot be read, which is said', async () => {
      core.advance('st1', { rule: 'top_n', n: 1, entrantIds: ['n1'], reason: 'Kural' });
      instead['GET /advancements'] = 'unsent';
      const user = await show();
      expect(await screen.findByLabelText('Grace Hopper: puan')).toHaveValue('70');
      expect(screen.queryByRole('button', { name: /^Geçiş/ })).not.toBeInTheDocument();
      await user.click(within(bar()).getByRole('button', { name: 'Tekrar dene' }));
      // Nobody is taken away from the Stage they are at work in
      expect(await screen.findByRole('button', { name: 'Geçişi geri al…' })).toBeInTheDocument();
      expect(screen.getByLabelText('Grace Hopper: puan')).toBeInTheDocument();
    });

    it('is the last one of the next Competition, whatever could not be read of this one', async () => {
      other = stageCore(
        competitionOf({
          id: 'c2',
          name: 'Robot yarışı',
          stages: [
            { ...FIRST, id: 'r1' },
            { ...FINAL, id: 'r2' },
          ],
        }),
        PEOPLE,
      );
      other.score({ entrantId: 'n2', stageId: 'r1', points: 9 });
      other.advance('r1', { rule: 'top_n', n: 1, entrantIds: ['n2'], reason: 'Kural' });
      instead['GET /advancements'] = 'unsent';
      const user = await show();
      expect(await screen.findByLabelText('Grace Hopper: puan')).toHaveValue('70');
      expect(within(bar()).getByRole('button', { name: 'Tekrar dene' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Robot yarışı' }));
      expect(await screen.findByLabelText('Grace Hopper: puan')).toHaveValue('');
      expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
      expect(
        within(bar()).getByRole('button', { name: 'Final', pressed: true }),
      ).toBeInTheDocument();
    });

    it('says where a score that failed was written once another is on screen', async () => {
      const user = await show();
      const cell = await screen.findByLabelText('Barbara Liskov: puan');
      await user.type(cell, '30');
      instead['POST /scores'] = 'unsent';
      await user.click(within(bar()).getByRole('button', { name: 'Final' }));
      expect(await screen.findByText(/^1\. aşama · Barbara Liskov: /)).toBeInTheDocument();
    });

    it('says which one is seen outside, and hides the choice that changes nothing', async () => {
      core.advance('st1', { rule: 'top_n', n: 1, entrantIds: ['n1'], reason: 'Kural' });
      const user = await show();
      const outside = await screen.findByRole('region', { name: 'Tablo dışarıda' });
      expect(outside).toHaveTextContent('GizliYalnız yöneticiler görür.');
      await user.click(within(bar()).getByRole('button', { name: '1. aşama' }));
      await screen.findByLabelText('Grace Hopper: puan');
      const over = screen.getByRole('region', { name: 'Tablo dışarıda' });
      expect(over).toHaveTextContent('Dışarıda Final aşamasının tablosu geçerli.');
      expect(within(over).queryByRole('button')).not.toBeInTheDocument();
    });

    it('warns of a table seen only here while another one is outside', async () => {
      const user = await show();
      await user.click(await screen.findByRole('button', { name: 'Final' }));
      const outside = await screen.findByRole('region', { name: 'Tablo dışarıda' });
      expect(outside).toHaveTextContent('Dışarıda 1. aşamanın tablosu geçerli.');
      expect(outside).toHaveTextContent('Geçişten sonra bu tabloyu görecekler:');
    });
  });

  describe('advancing', () => {
    beforeEach(() => {
      core = stageCore(competitionOf(), PEOPLE);
      scored('st1', QUALIFIER);
    });

    it('lists who goes on and who does not, with those on the border, before it is written', async () => {
      const user = await show();
      const drawer = await openAdvance(user);
      await user.type(drawer.getByLabelText('İlk kaç kişi'), '2');
      expect(inList(drawer.getByRole('list', { name: 'Geçer · 3 kişi' }))).toEqual([
        '1Ada Lovelace90',
        '2Grace Hopper2. sırayı paylaşıyor70',
        '2Ken Thompson2. sırayı paylaşıyor70',
      ]);
      expect(inList(drawer.getByRole('list', { name: 'Elenir · 2 kişi' }))).toEqual([
        '4Linus Torvalds40',
        '—Barbara Liskovpuanı yok',
      ]);
      expect(drawer.getByLabelText('İlk kaç kişi')).toHaveAccessibleDescription(
        '2. sırayı 2 kişi paylaşıyor: ilk 2 yerine 3 kişi geçer. Azaltmak için önce eşitlik kararı ver.',
      );
      const send = drawer.getByRole('button', { name: 'Geçiş yap: 3 kişi' });
      expect(drawer.getByText('Puanı olmayan 1 kişi elenir.').compareDocumentPosition(send)).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      await user.click(send);
      expect(drawer.getByRole('alert')).toHaveTextContent('Neden gerekli.');
      expect(calls('POST /stages/st1/advance')).toEqual([]);
      await user.type(drawer.getByLabelText('Neden'), 'İlk iki');
      await user.dblClick(send);
      expect(await screen.findByText('3 kişi Final aşamasına geçti')).toBeInTheDocument();
      expect(calls('POST /stages/st1/advance').map(({ body }) => body)).toEqual([
        { rule: 'top_n', n: 2, entrantIds: ['n1', 'n2', 'n3'], reason: 'İlk iki' },
      ]);
      // It stays where it was, which says so and takes the focus of the button that went away
      await screen.findByRole('button', { name: 'Geçişi geri al…' });
      expect(bar()).toHaveTextContent('3 kişi Final aşamasına geçti');
      await waitFor(() =>
        expect(within(bar()).getByRole('button', { name: '1. aşama' })).toHaveFocus(),
      );
      await user.click(within(bar()).getByRole('button', { name: 'Final' }));
      expect(await screen.findByLabelText('Ken Thompson: puan')).toHaveValue('');
      expect(screen.queryByText('Linus Torvalds')).not.toBeInTheDocument();
    });

    it('goes by a least score', async () => {
      const user = await show();
      const drawer = await openAdvance(user);
      await user.click(drawer.getByRole('button', { name: 'Eşik puan' }));
      await user.type(drawer.getByLabelText('Neden'), 'Baraj');
      await user.click(drawer.getByRole('button', { name: 'Geçiş yap' }));
      expect(drawer.getByRole('alert')).toHaveTextContent('Eşik puanı yaz.');
      await user.type(drawer.getByLabelText('En az kaç puan'), '100');
      await user.click(drawer.getByRole('button', { name: 'Geçiş yap' }));
      expect(drawer.getByRole('alert')).toHaveTextContent('Bu kurala uyan kimse yok.');
      await user.clear(drawer.getByLabelText('En az kaç puan'));
      await user.type(drawer.getByLabelText('En az kaç puan'), '70');
      await user.click(drawer.getByRole('button', { name: 'Geçiş yap: 3 kişi' }));
      await screen.findByRole('button', { name: 'Geçişi geri al…' });
      expect(calls('POST /stages/st1/advance')[0].body).toMatchObject({
        rule: 'threshold',
        threshold: 70,
      });
    });

    it('goes by hand, without a score too, but not the organizer themself', async () => {
      core = stageCore(competitionOf(), PEOPLE, { own: 'n1' });
      const user = await show();
      const drawer = await openAdvance(user);
      await user.click(drawer.getByRole('button', { name: 'Elle seç' }));
      await user.type(drawer.getByLabelText('Neden'), 'Jüri');
      await user.click(drawer.getByRole('button', { name: 'Geçiş yap' }));
      expect(drawer.getByRole('alert')).toHaveTextContent('Geçecekleri seç.');
      expect(drawer.queryByText(/^Puanı olmayan/)).not.toBeInTheDocument();
      await user.click(drawer.getByRole('checkbox', { name: 'Barbara Liskov' }));
      await user.click(drawer.getByRole('checkbox', { name: 'Ada Lovelace' }));
      // Nobody has a score; who was picked goes on
      expect(drawer.getByText('Puanı olmayan 3 kişi elenir.')).toBeInTheDocument();
      await user.click(drawer.getByRole('button', { name: 'Geçiş yap: 2 kişi' }));
      expect(await drawer.findByRole('alert')).toHaveTextContent(
        'Kendini ya da takımını elle seçemezsin',
      );
      await user.click(drawer.getByRole('checkbox', { name: 'Ada Lovelace' }));
      await user.click(drawer.getByRole('button', { name: 'Geçiş yap: 1 kişi' }));
      await screen.findByRole('button', { name: 'Geçişi geri al…' });
      expect(core.leaderboard('st2').rows.map((row) => row.entrantId)).toEqual(['n5']);
    });

    it('shows who meets the rule now when the ranking changed, and waits for another press', async () => {
      const user = await show();
      const drawer = await openAdvance(user);
      await user.type(drawer.getByLabelText('İlk kaç kişi'), '1');
      await user.type(drawer.getByLabelText('Neden'), 'Birinci');
      core.score({ entrantId: 'n5', stageId: 'st1', points: 95 });
      await user.click(drawer.getByRole('button', { name: 'Geçiş yap: 1 kişi' }));
      expect(await drawer.findByRole('alert')).toHaveTextContent(
        'Sıralama bu arada değişti; geçiş yapılmadı.',
      );
      expect(inList(drawer.getByRole('list', { name: 'Geçer · 1 kişi' }))).toEqual([
        '1Barbara LiskovBu arada girdi95',
      ]);
      expect(inList(drawer.getByRole('list', { name: 'Elenir · 4 kişi' }))[0]).toBe(
        '2Ada LovelaceBu arada çıktı90',
      );
      expect(calls('POST /stages/st1/advance')).toHaveLength(1);
      expect(core.advancements()).toEqual([]);
      await user.click(drawer.getByRole('button', { name: 'Geçiş yap: 1 kişi' }));
      await screen.findByRole('button', { name: 'Geçişi geri al…' });
      expect(core.leaderboard('st2').rows.map((row) => row.entrantId)).toEqual(['n5']);
    });

    it('is written once when its answer is lost', async () => {
      const user = await show();
      const drawer = await openAdvance(user);
      await user.type(drawer.getByLabelText('İlk kaç kişi'), '1');
      await user.type(drawer.getByLabelText('Neden'), 'Birinci');
      instead['POST /stages/st1/advance'] = 'lost';
      await user.click(drawer.getByRole('button', { name: 'Geçiş yap: 1 kişi' }));
      expect(await screen.findByText('1 kişi Final aşamasına geçti')).toBeInTheDocument();
      expect(core.advancements()).toHaveLength(1);
      expect(calls('POST /stages/st1/advance')).toHaveLength(1);
    });

    it('is refused when another organizer was first', async () => {
      const user = await show();
      const drawer = await openAdvance(user);
      await user.type(drawer.getByLabelText('İlk kaç kişi'), '1');
      await user.type(drawer.getByLabelText('Neden'), 'Birinci');
      core.advance('st1', {
        rule: 'top_n',
        n: 4,
        entrantIds: ['n1', 'n2', 'n3', 'n4'],
        reason: 'x',
      });
      await user.click(drawer.getByRole('button', { name: 'Geçiş yap: 1 kişi' }));
      expect(await drawer.findByRole('alert')).toHaveTextContent('Bu aşamadan geçiş yapılmış.');
      await waitFor(() =>
        expect(drawer.getByRole('button', { name: /^Geçiş yap/ })).toHaveAttribute(
          'aria-disabled',
          'true',
        ),
      );
    });

    it('says what it does to the table outside', async () => {
      const user = await show();
      const drawer = await openAdvance(user);
      expect(
        drawer.getByText('Geçişten sonra dışarıda tablo görünmez: Final aşamasının tablosu gizli.'),
      ).toBeInTheDocument();
    });
  });

  describe('taking it back', () => {
    beforeEach(() => {
      core = stageCore(competitionOf({ stages: [FIRST, FINAL, SUPER] }), PEOPLE);
      scored('st1', QUALIFIER);
      core.advance('st1', { rule: 'top_n', n: 1, entrantIds: ['n1'], reason: 'Birinci' });
    });
    const goFirst = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(await screen.findByRole('button', { name: '1. aşama' }));
      await screen.findByLabelText('Grace Hopper: puan');
    };

    it('says what becomes of the next Stage, asks why, and starts again from the same rule', async () => {
      scored('st2', { n1: 5 });
      const user = await show();
      await goFirst(user);
      await user.click(screen.getByRole('button', { name: 'Geçişi geri al…' }));
      const question = await screen.findByRole('alertdialog', {
        name: 'Final aşamasına geçiş geri alınsın mı?',
      });
      expect(question).toHaveTextContent(
        'Final aşamasında kimse kalmaz. Orada yazılmış puanlar silinmez ama sayılmaz; yeniden geçenin puanı yeniden sayılır. Geri alınca dışarıda 1. aşamanın tablosu görünür.',
      );
      const revoke = within(question).getByRole('button', { name: 'Geçişi geri al' });
      await user.click(revoke);
      expect(within(question).getByRole('alert')).toHaveTextContent('Neden gerekli.');
      expect(calls('POST /advancements/g1/revoke')).toEqual([]);
      await user.type(within(question).getByLabelText('Neden'), 'Yanlış');
      await user.click(revoke);
      expect(await screen.findByText('Geçiş geri alındı')).toBeInTheDocument();
      const drawer = await openAdvance(user);
      expect(drawer.getByLabelText('İlk kaç kişi')).toHaveValue('1');
      await user.type(drawer.getByLabelText('Neden'), 'Yeniden');
      await user.click(drawer.getByRole('button', { name: 'Geçiş yap: 1 kişi' }));
      await screen.findByRole('button', { name: 'Geçişi geri al…' });
      expect(core.leaderboard('st2').rows).toMatchObject([{ entrantId: 'n1', score: 5 }]);
    });

    it.each<[string, Partial<Competition>]>([
      ['is hidden', { stages: [{ ...FIRST, visibility: 'hidden' }, FINAL] }],
      ['is not public', { publicResults: false }],
      [
        'does not come back: the one outside stands still',
        {
          stages: [FIRST, { ...FINAL, visibility: 'frozen', freezeAt: '2026-10-01T09:00:00Z' }],
        },
      ],
      ['is over', { status: 'closed' }],
    ])('says nothing of the table outside where that of the Stage %s', async (_, values) => {
      core = stageCore(competitionOf(values), PEOPLE);
      scored('st1', QUALIFIER);
      core.advance('st1', { rule: 'top_n', n: 1, entrantIds: ['n1'], reason: 'Birinci' });
      const user = await show();
      await goFirst(user);
      await user.click(screen.getByRole('button', { name: 'Geçişi geri al…' }));
      const question = await screen.findByRole('alertdialog');
      expect(question).toHaveTextContent('yeniden geçenin puanı yeniden sayılır.');
      expect(question).not.toHaveTextContent('dışarıda');
    });

    it('says nothing of the table outside where the Event keeps it closed', async () => {
      core = stageCore(
        competitionOf({ stages: [FIRST, { ...FINAL, visibility: 'live' }] }),
        PEOPLE,
      );
      scored('st1', QUALIFIER);
      core.advance('st1', { rule: 'top_n', n: 1, entrantIds: ['n1'], reason: 'Birinci' });
      lists['/leaderboard?stageId=st1'] = {
        ...core.leaderboard('st1'),
        public: { state: 'hidden', audience: 'nobody', stageId: 'st2' },
      };
      const user = await show();
      await goFirst(user);
      await user.click(screen.getByRole('button', { name: 'Geçişi geri al…' }));
      expect(await screen.findByRole('alertdialog')).not.toHaveTextContent('dışarıda');
    });

    it('says that the ranking has changed since, and how to put it right', async () => {
      const user = await show();
      await goFirst(user);
      expect(screen.queryByText('Sıralama geçişten sonra değişti')).not.toBeInTheDocument();
      await user.type(screen.getByLabelText('Barbara Liskov: puan'), '95{Enter}');
      expect(await screen.findByText('Sıralama geçişten sonra değişti')).toBeInTheDocument();
      expect(bar()).toHaveTextContent('Düzeltmek için geçişi geri al, sonra yeniden yap.');
    });

    it('starts from the last one: one that others went on from waits', async () => {
      scored('st2', { n1: 5 });
      core.advance('st2', { rule: 'top_n', n: 1, entrantIds: ['n1'], reason: 'x' });
      core.score({ entrantId: 'n5', stageId: 'st1', points: 95 });
      const user = await show();
      await goFirst(user);
      expect(screen.queryByRole('button', { name: 'Geçişi geri al…' })).not.toBeInTheDocument();
      expect(bar()).toHaveTextContent(
        'Düzeltmek için önce Final aşamasında yapılan geçişi, sonra bunu geri al ve yeniden yap.',
      );
      await user.click(within(bar()).getByRole('button', { name: 'Final' }));
      expect(await screen.findByRole('button', { name: 'Geçişi geri al…' })).toBeInTheDocument();
    });
  });

  describe('the rest of the page', () => {
    beforeEach(() => {
      core = stageCore(competitionOf(), PEOPLE);
      scored('st1', QUALIFIER);
      core.advance('st1', { rule: 'top_n', n: 1, entrantIds: ['n1'], reason: 'x' });
    });

    it('writes scores, many at once too, and corrections in the Stage on screen', async () => {
      const user = await show();
      await screen.findByLabelText('Ada Lovelace: puan');
      await user.click(within(bar()).getByRole('button', { name: '1. aşama' }));
      await screen.findByLabelText('Barbara Liskov: puan');
      await user.click(screen.getByRole('button', { name: 'Puansızlara puan ver' }));
      const many = within(await screen.findByRole('dialog', { name: 'Puansızlara puan ver' }));
      await user.type(many.getByLabelText('Puan'), '10');
      await user.click(many.getByRole('button', { name: '1 kişiye yaz' }));
      await waitFor(() => expect(calls('POST /scores/bulk')).toHaveLength(1));
      expect(calls('POST /scores/bulk')[0].body).toMatchObject({ stageId: 'st1' });
    });

    it('lists the records of the Stage on screen, and says of which one each change was', async () => {
      const adjustment = {
        kind: 'bonus',
        points: 5,
        recordedAt: '2026-10-02T17:00:00Z',
        reason: 'Jüri',
      };
      lists['/adjustments'] = [
        { ...adjustment, id: 'a1', stageId: 'st1', entrantId: 'n2' },
        { ...adjustment, id: 'a2', stageId: 'st2', entrantId: 'n1' },
      ];
      const event = (id: string, kind: string, data: object) => ({
        id,
        kind,
        at: '2026-10-02T17:00:00Z',
        actorName: 'Yasemin Kurul',
        data,
      });
      lists['/history'] = [
        event('h1', 'stage_added', { stageId: 'st2', stage: 'Final' }),
        event('h2', 'stage_advanced', { stageId: 'st1', entrants: 1, reason: 'Birinci' }),
        event('h3', 'advancement_revoked', { stageId: 'st1', entrants: 1, reason: 'Yanlış' }),
        event('h4', 'updated', { stageId: 'st2', fields: ['name'] }),
        event('h5', 'stage_archived', { stageId: 'st9', stage: 'Yarı final', reason: 'Yok' }),
        event('h6', 'updated', { stageId: 'st9', fields: ['name'] }),
        event('h7', 'updated', { fields: ['description'] }),
      ];
      const user = await show();
      await screen.findByLabelText('Ada Lovelace: puan');
      await pickCommand(user, 'Geçmiş');
      expect(await screen.findByText('"Final" aşaması eklendi')).toBeInTheDocument();
      for (const text of [
        '1. aşama · 1 yarışmacı sonraki aşamaya geçti',
        '1. aşama · 1 yarışmacının sonraki aşamaya geçişi geri alındı',
        'Final · Düzenlendi: ad',
        '"Yarı final" aşaması arşivlendi',
        'Yarı final · Düzenlendi: ad',
        'Düzenlendi: açıklama',
      ])
        expect(screen.getByText(text)).toBeInTheDocument();
      const corrections = screen
        .getAllByRole('listitem')
        .filter((one) => /Jüri/.test(one.textContent!));
      expect(corrections).toHaveLength(1);
      expect(corrections[0]).toHaveTextContent('Ada Lovelace');
    });

    it('downloads the ranking of the Stage on screen, and lists its own imports', async () => {
      const file = { format: 'csv', fileSha256: 'f', rows: 1, written: 1, live: 1 };
      lists['/imports'] = [
        { ...file, id: 'i1', stageId: 'st1', recordedAt: '2026-10-02T17:00:00Z' },
      ];
      lists['/leaderboard.csv?stageId=st2'] = 'Sıra;Ad';
      const user = await show();
      await screen.findByLabelText('Ada Lovelace: puan');
      expect(screen.queryByText('Dış sonuçlar')).not.toBeInTheDocument();
      await pickCommand(user, 'CSV indir');
      await waitFor(() => expect(calls('GET /leaderboard.csv?stageId=st2')).toHaveLength(1));
    });

    it('says why there is nothing to publish while nobody is in the last Stage', async () => {
      core.revoke('g1', 'x');
      lists['/results/preview'] = {
        basedOn: 'd1',
        version: 1,
        nothingToPublish: true,
        rows: [],
        warnings: [{ code: 'last_stage_empty', entrantIds: [] }],
      };
      const user = await show();
      await screen.findByLabelText('Ada Lovelace: puan');
      await user.click(screen.getByRole('button', { name: 'İlan et…' }));
      const drawer = await screen.findByRole('dialog');
      expect(
        await within(drawer).findByText(
          /^Son aşamaya henüz kimse geçmedi; ilan edilecek sonuç yok/,
        ),
      ).toBeInTheDocument();
      expect(drawer).not.toHaveTextContent('Sonuç:');
    });

    it('says which Stage the result is of, whichever is on screen', async () => {
      lists['/results/preview'] = {
        basedOn: 'd1',
        version: 1,
        nothingToPublish: false,
        rows: [
          {
            rank: 1,
            entrantId: 'n1',
            displayName: 'Ada Lovelace',
            nameState: 'shown',
            score: 5,
            rawScore: 5,
          },
        ],
        warnings: [],
      };
      const user = await show();
      await screen.findByLabelText('Ada Lovelace: puan');
      await user.click(within(bar()).getByRole('button', { name: '1. aşama' }));
      await screen.findByLabelText('Grace Hopper: puan');
      await user.click(screen.getByRole('button', { name: 'İlan et…' }));
      const drawer = await screen.findByRole('dialog', { name: 'Sonuç ilanı' });
      expect(await within(drawer).findByText('Sonuç: Final')).toBeInTheDocument();
    });
  });

  describe('the composite result', () => {
    beforeEach(() => {
      core = stageCore(competitionOf({ stages: [{ ...FIRST, name: 'Eleme' }, FINAL] }), PEOPLE);
      scored('st1', QUALIFIER);
      core.advance('st1', { rule: 'top_n', n: 3, entrantIds: ['n1', 'n2', 'n3'], reason: 'x' });
      scored('st2', { n1: 1, n2: 9 });
    });
    const compose = async (user: ReturnType<typeof userEvent.setup>) => {
      await pickCommand(user, 'Birleşik sonuç…');
      return within(await screen.findByRole('dialog', { name: 'Birleşik sonuç' }));
    };
    const weigh = async (
      user: ReturnType<typeof userEvent.setup>,
      drawer: ReturnType<typeof within>,
      weights: Record<string, string>,
    ) => {
      for (const [name, weight] of Object.entries(weights)) {
        await user.clear(drawer.getByLabelText(name));
        if (weight) await user.type(drawer.getByLabelText(name), weight);
      }
    };

    it('takes the last Stage until another rule is chosen, and no weights but 100 together', async () => {
      const user = await show();
      await screen.findByLabelText('Ada Lovelace: puan');
      expect(bar()).toHaveTextContent('Son aşama: sonuç bu sıralamadan çıkar.');
      const drawer = await compose(user);
      expect(drawer.getByText('Sonuç, son aşamanın sıralamasıdır.')).toBeInTheDocument();
      await user.click(drawer.getByRole('button', { name: 'Ağırlıklı' }));
      expect(drawer.getByLabelText('Eleme')).toHaveValue('50');
      expect(drawer.getByRole('status')).toHaveTextContent('Toplam 100');
      await user.type(drawer.getByLabelText('Neden'), 'Kural');
      const save = drawer.getByRole('button', { name: 'Kaydet' });

      await weigh(user, drawer, { Eleme: '33,3', Final: '66,6' });
      expect(drawer.getByRole('status')).toHaveTextContent('Toplam 99,9, 100 olmalı');
      await user.click(save);
      expect(drawer.getByRole('alert')).toHaveTextContent(
        'Ağırlıkların toplamı 100 olmalı; şu an 99,9.',
      );
      await weigh(user, drawer, { Final: '' });
      await user.click(save);
      expect(drawer.getByRole('alert')).toHaveTextContent('Final: ağırlığını yaz.');
      await weigh(user, drawer, { Eleme: '-10', Final: '110' });
      await user.click(save);
      expect(drawer.getByRole('alert')).toHaveTextContent('Eleme: ağırlık eksi olamaz.');
      expect(calls('PUT /composite')).toEqual([]);

      // Thirds that floats would not add up to 100
      await weigh(user, drawer, { Eleme: '33,333', Final: '66,667' });
      await user.click(save);
      await waitFor(() => expect(bar()).toHaveTextContent('Sonuç: Eleme %33,333 + Final %66,667'));
      expect(bar()).not.toHaveTextContent('Son aşama: sonuç bu sıralamadan çıkar.');
      expect(calls('PUT /composite').map(({ body }) => body)).toEqual([
        {
          kind: 'weighted_sum',
          normalization: 'max',
          weights: [
            { stageId: 'st1', weight: 33.333 },
            { stageId: 'st2', weight: 66.667 },
          ],
          reason: 'Kural',
        },
      ]);
    });

    it('gives points for places, and opens again as it was saved', async () => {
      const user = await show();
      let drawer = await compose(user);
      await user.click(drawer.getByRole('button', { name: 'Sıra puanı' }));
      await user.type(drawer.getByLabelText('Neden'), 'Kural');
      const save = () => user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await save();
      expect(drawer.getByRole('alert')).toHaveTextContent('Sıra puanlarını yaz.');
      const list = drawer.getByLabelText('Sıra puanları (birinciden başlayarak)');
      await user.type(list, '25 -1');
      await save();
      expect(drawer.getByRole('alert')).toHaveTextContent('Sıra puanı eksi olamaz.');
      await user.clear(list);
      await user.type(list, '25 18 15');
      await save();
      await waitFor(() =>
        expect(bar()).toHaveTextContent('Sonuç: her aşamadaki sıranın puanı toplanır.'),
      );
      expect(calls('PUT /composite')[0].body).toEqual({
        kind: 'rank_points',
        rankPoints: [25, 18, 15],
        reason: 'Kural',
      });
      drawer = await compose(user);
      expect(drawer.getByLabelText('Sıra puanları (birinciden başlayarak)')).toHaveValue(
        '25 18 15',
      );
      await save();
      expect(calls('PUT /composite')).toHaveLength(1);
    });

    it.each([
      ['offers scores as they are', 'alike', {}, true],
      ['does not offer scores as they are', 'differently', { preset: 'icpc' }, false],
    ])('%s where Stages are scored %s', async (_, _how, config, offered) => {
      core = stageCore(competitionOf({ stages: [{ ...FIRST, config }, FINAL] }), PEOPLE);
      const user = await show();
      const drawer = await compose(user);
      await user.click(drawer.getByRole('button', { name: 'Ağırlıklı' }));
      const options = within(drawer.getByLabelText('Puanlar')).getAllByRole('option');
      expect(options.map((one) => one.textContent)).toEqual([
        'En yüksek puan 100 sayılır',
        'En düşük 0, en yüksek 100',
        ...(offered ? ['Olduğu gibi sayılır'] : []),
      ]);
    });

    it('counts a Stage of z-scores only from its lowest to its highest', async () => {
      const config = { preset: 'devpost', normalization: 'zscore' };
      core = stageCore(
        competitionOf({ stages: [{ ...FIRST, strategy: 'rubric', config }, FINAL] }),
        PEOPLE,
      );
      const user = await show();
      const drawer = await compose(user);
      await user.click(drawer.getByRole('button', { name: 'Ağırlıklı' }));
      const counts = drawer.getByLabelText('Puanlar');
      expect(counts).toHaveValue('minmax');
      expect(within(counts).getAllByRole('option')).toHaveLength(1);
      expect(drawer.getByText(/^1\. aşama z-puanıyla puanlanıyor/)).toBeInTheDocument();
      await user.type(drawer.getByLabelText('Neden'), 'Kural');
      // Scored so by somebody else meanwhile
      jest
        .spyOn(core, 'compose')
        .mockImplementationOnce(() => refuse(400, 'competition_invalid', 'normalization_required'));
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      expect(await drawer.findByRole('alert')).toHaveTextContent(
        'Z-puanlı aşamada "En düşük 0, en yüksek 100" seçilir.',
      );
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => expect(calls('PUT /composite')).toHaveLength(2));
      expect(calls('PUT /composite')[1].body).toMatchObject({ normalization: 'minmax' });
    });

    it('sends what it shows once a Stage is scored by z-scores under it', async () => {
      const judged = (normalization: string) =>
        stageCore(
          competitionOf({
            stages: [
              { ...FIRST, strategy: 'rubric', config: { preset: 'devpost', normalization } },
              FINAL,
            ],
          }),
          PEOPLE,
        );
      core = judged('none');
      const user = await show();
      const drawer = await compose(user);
      await user.click(drawer.getByRole('button', { name: 'Ağırlıklı' }));
      expect(drawer.getByLabelText('Puanlar')).toHaveValue('max');
      await user.type(drawer.getByLabelText('Neden'), 'Kural');
      core = judged('zscore');
      jest
        .spyOn(core, 'compose')
        .mockImplementationOnce(() => refuse(400, 'competition_invalid', 'normalization_required'));
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      expect(await drawer.findByRole('alert')).toBeInTheDocument();
      expect(drawer.getByLabelText('Puanlar')).toHaveValue('minmax');
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => expect(calls('PUT /composite')).toHaveLength(2));
      expect(calls('PUT /composite').map(({ body }) => body)).toMatchObject([
        { normalization: 'max' },
        { normalization: 'minmax' },
      ]);
    });

    it('keeps the old rule of a Stage of z-scores to be seen, and offers the right one', async () => {
      const config = { preset: 'devpost', normalization: 'zscore' };
      core = stageCore(
        competitionOf({
          stages: [
            { ...FIRST, strategy: 'rubric', config, weight: 50 },
            { ...FINAL, weight: 50 },
          ],
          composite: { kind: 'weighted_sum', normalization: 'max' },
        }),
        PEOPLE,
      );
      const drawer = await compose(await show());
      const counts = drawer.getByLabelText('Puanlar');
      expect(counts).toHaveValue('max');
      expect(
        within(counts)
          .getAllByRole('option')
          .map((one) => one.textContent),
      ).toEqual(['En yüksek puan 100 sayılır', 'En düşük 0, en yüksek 100']);
    });

    it('sends nothing for a rule tried and put back', async () => {
      const user = await show();
      const drawer = await compose(user);
      await user.click(drawer.getByRole('button', { name: 'Ağırlıklı' }));
      await weigh(user, drawer, { Eleme: '40' });
      await user.click(drawer.getByRole('button', { name: 'Son aşama' }));
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Birleşik sonuç' })).not.toBeInTheDocument(),
      );
      expect(calls('PUT /composite')).toEqual([]);
    });

    it('does not take a lost answer for a refusal', async () => {
      const user = await show();
      const drawer = await compose(user);
      await user.click(drawer.getByRole('button', { name: 'Ağırlıklı' }));
      await user.type(drawer.getByLabelText('Neden'), 'Kural');
      instead['PUT /composite'] = 'lost';
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      expect(await drawer.findByRole('alert')).toHaveTextContent(
        'Yanıt gelmedi; kural değişmiş olabilir. Yeniden kaydedebilirsin.',
      );
      // It was written: nothing is left to send
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => expect(bar()).toHaveTextContent('Sonuç: Eleme %50 + Final %50'));
      expect(calls('PUT /composite')).toHaveLength(1);
    });

    const weighted = (first: number, last: number): CompositeInput => ({
      kind: 'weighted_sum',
      normalization: 'max',
      weights: [
        { stageId: 'st1', weight: first },
        { stageId: 'st2', weight: last },
      ],
      reason: 'x',
    });
    it.each<[string, CompositeInput, string]>([
      ['weights', weighted(30, 70), 'Eleme %30 + Final %70. En yüksek puan 100 sayılır'],
      ['kind', { kind: 'rank_points', rankPoints: [3, 2], reason: 'x' }, 'Sıra puanı 3 2'],
      ['going back', { kind: 'last_stage', reason: 'x' }, 'Son aşama'],
    ])('writes over the %s somebody else chose only once it is seen', async (_, theirs, text) => {
      core.compose(weighted(40, 60));
      const user = await show();
      const drawer = await compose(user);
      await weigh(user, drawer, { Eleme: '20', Final: '80' });
      await user.type(drawer.getByLabelText('Neden'), 'Kural');
      core.compose(theirs);
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      expect(await drawer.findByRole('alert')).toHaveTextContent(
        'Kural sen açtıktan sonra değişti. Son hâline bakıp yeniden kaydet.',
      );
      expect(drawer.getByText(`Şimdi kayıtlı: ${text}`)).toBeInTheDocument();
      expect(calls('PUT /composite')).toEqual([]);
      // What was typed is still there
      expect(drawer.getByLabelText('Eleme')).toHaveValue('20');
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => expect(bar()).toHaveTextContent('Sonuç: Eleme %20 + Final %80'));
      expect(calls('PUT /composite')).toHaveLength(1);
    });

    it('sends nothing where somebody else has saved the same rule meanwhile', async () => {
      const user = await show();
      const drawer = await compose(user);
      await user.click(drawer.getByRole('button', { name: 'Ağırlıklı' }));
      await user.type(drawer.getByLabelText('Neden'), 'Kural');
      core.compose(weighted(50, 50));
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => expect(bar()).toHaveTextContent('Sonuç: Eleme %50 + Final %50'));
      expect(calls('PUT /composite')).toEqual([]);
    });

    it('sends nothing while the rule of now cannot be read', async () => {
      const user = await show();
      const drawer = await compose(user);
      await user.click(drawer.getByRole('button', { name: 'Ağırlıklı' }));
      await user.type(drawer.getByLabelText('Neden'), 'Kural');
      instead['GET '] = 'unsent';
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      expect(await drawer.findByRole('alert')).toHaveTextContent('Sunucuya ulaşılamadı');
      expect(calls('PUT /composite')).toEqual([]);
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => expect(bar()).toHaveTextContent('Sonuç: Eleme %50 + Final %50'));
    });

    it('asks for the weight of a Stage added meanwhile', async () => {
      const user = await show();
      const drawer = await compose(user);
      await user.click(drawer.getByRole('button', { name: 'Ağırlıklı' }));
      await user.type(drawer.getByLabelText('Neden'), 'Kural');
      core.add({ id: 'st3', name: 'Süper final' });
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      expect(await drawer.findByRole('alert')).toHaveTextContent('Aşamalar bu arada değişti');
      await weigh(user, drawer, { Final: '20', 'Süper final': '30' });
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() =>
        expect(bar()).toHaveTextContent('Sonuç: Eleme %50 + Final %20 + Süper final %30'),
      );
    });

    it('says before a Stage is added who is in the result from then on', async () => {
      core.compose({ kind: 'rank_points', rankPoints: [3, 2, 1], reason: 'x' });
      const user = await show();
      await pickCommand(user, 'Aşama ekle…');
      const drawer = within(await screen.findByRole('dialog', { name: 'Aşama ekle' }));
      expect(
        drawer.getByText(/^Sonuca artık yalnız bu aşamaya geçenler girer\. /),
      ).toBeInTheDocument();
    });

    it("shows each Stage's part in the preview, and gives the Awards by the result", async () => {
      core.compose({
        kind: 'weighted_sum',
        normalization: 'max',
        weights: [
          { stageId: 'st1', weight: 80 },
          { stageId: 'st2', weight: 20 },
        ],
        reason: 'x',
      });
      const part = (
        stageId: string,
        rank: number | null,
        score: number | null,
        points: number,
      ) => ({
        stageId,
        rank,
        score,
        points,
      });
      lists['/results/preview'] = {
        basedOn: 'd1',
        version: 1,
        nothingToPublish: false,
        composite: {
          kind: 'weighted_sum',
          normalization: 'max',
          stages: [
            { stageId: 'st1', position: 1, name: 'Eleme', weight: 80 },
            { stageId: 'st2', position: 2, name: 'Final', weight: 20 },
          ],
        },
        rows: [
          {
            rank: 1,
            entrantId: 'n1',
            displayName: 'Ada Lovelace',
            nameState: 'shown',
            score: 82.222,
            rawScore: 82.222,
            stages: [part('st1', 1, 90, 80), part('st2', 2, 1, 2.222)],
          },
          {
            rank: 2,
            entrantId: 'n3',
            displayName: 'Ken Thompson',
            nameState: 'shown',
            score: 62.222,
            rawScore: 62.222,
            stages: [part('st1', 2, 70, 62.222), part('st2', null, null, 0)],
          },
        ],
        warnings: [{ code: 'missing_stage_scores', entrantIds: ['n3'] }],
      };
      lists['/awards'] = [
        { id: 'o1', title: 'Birincilik', rankFrom: 1, rankTo: 1, position: 1, recipients: [] },
      ];
      const user = await show();
      // Grace is the first of the last Stage, Ada of the result
      expect(await screen.findByText('Şu an 1 kişi: Ada Lovelace')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'İlan et…' }));
      const drawer = within(await screen.findByRole('dialog', { name: 'Sonuç ilanı' }));
      const table = await drawer.findByRole('table', { name: 'Önizleme' });
      expect(drawer.getAllByText(/^Sonuç: /).map((one) => one.textContent)).toEqual([
        'Sonuç: Eleme %80 + Final %20',
      ]);
      expect(table).toHaveTextContent('Eleme: 1. sıra, 90 puan → 80');
      expect(table).toHaveTextContent('Final: 2. sıra, 1 puan → 2,222');
      expect(table).toHaveTextContent('Final: puanı yok → 0');
      expect(
        drawer.getByText('Bir aşamada puanı olmayan 1 kişi o aşamadan 0 alır: Ken Thompson.'),
      ).toBeInTheDocument();
    });
  });

  describe('changing a Stage', () => {
    beforeEach(() => {
      core = stageCore(competitionOf(), PEOPLE);
      scored('st1', QUALIFIER);
    });
    const edit = async (user: ReturnType<typeof userEvent.setup>) => {
      await pickCommand(user, 'Aşamayı düzenle…');
      return within(await screen.findByRole('dialog', { name: 'Aşamayı düzenle' }));
    };

    it('renames it without a reason, and moves it with one', async () => {
      const user = await show();
      let drawer = await edit(user);
      await user.type(drawer.getByLabelText('Ad'), 'Eleme');
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await screen.findByRole('button', { name: 'Eleme' });
      expect(calls('PATCH /stages/st1')[0].body).toEqual({
        name: 'Eleme',
        basedOn: FIRST.updatedAt,
      });
      drawer = await edit(user);
      expect(drawer.queryByLabelText('Neden')).not.toBeInTheDocument();
      await user.type(drawer.getByLabelText('Bitiş (isteğe bağlı)'), '02.10.2026 21:00');
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      expect(drawer.getByRole('alert')).toHaveTextContent('Neden gerekli.');
      await user.type(drawer.getByLabelText('Neden'), 'Uzadı');
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() => expect(core.get().stages[0].endsAt).toBeTruthy());
      expect(await within(bar()).findByText(/21:00 biter$/)).toBeInTheDocument();
    });

    it('keeps what was typed over what another organizer saved, and shows theirs', async () => {
      const user = await show();
      const drawer = await edit(user);
      await user.type(drawer.getByLabelText('Ad'), 'Eleme');
      core.updateStage('st1', { name: 'Ön eleme' });
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      expect(await drawer.findByRole('alert')).toHaveTextContent('Aşama bu arada değişti.');
      expect(drawer.getByLabelText('Ad')).toHaveValue('Eleme');
      expect(drawer.getByLabelText('Ad')).toHaveAccessibleDescription(/Ön eleme/);
      await user.click(drawer.getByRole('button', { name: 'Kaydet' }));
      expect(await screen.findByRole('button', { name: 'Eleme' })).toBeInTheDocument();
    });

    it('archives a later one nobody is in, and says nothing of Stages again', async () => {
      const user = await show();
      expect(await menu(user)).not.toContain('Aşamayı arşivle…');
      await user.click(within(bar()).getByRole('button', { name: 'Final' }));
      await screen.findByText('Sıralamada kimse yok');
      await pickCommand(user, 'Aşamayı arşivle…');
      const question = await screen.findByRole('alertdialog', {
        name: '"Final" aşaması arşivlensin mi?',
      });
      await user.type(within(question).getByLabelText('Neden'), 'Gerek kalmadı');
      await user.click(within(question).getByRole('button', { name: 'Aşamayı arşivle' }));
      expect(await screen.findByText('Aşama arşivlendi')).toBeInTheDocument();
      expect(await screen.findByLabelText('Grace Hopper: puan')).toHaveValue('70');
      expect(screen.queryByRole('region', { name: 'Aşamalar' })).not.toBeInTheDocument();
    });

    it('does not offer to archive one somebody is in', async () => {
      core.advance('st1', { rule: 'top_n', n: 1, entrantIds: ['n1'], reason: 'x' });
      const user = await show();
      await screen.findByLabelText('Ada Lovelace: puan');
      expect(await menu(user)).not.toContain('Aşamayı arşivle…');
    });
  });
});
