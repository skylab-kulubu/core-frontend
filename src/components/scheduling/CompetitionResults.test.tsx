import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { ProblemError } from '@/lib/api/core';
import {
  competitionsApi,
  type Competition,
  type Entrant,
  type ResultPreview,
  type ResultRow,
  type ResultVersion,
} from '@/lib/api/competitions';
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
    get: jest.fn(),
    update: jest.fn(),
    leaderboard: jest.fn(),
    score: jest.fn(),
    entries: jest.fn(),
    entrants: jest.fn(),
    adjustments: jest.fn(),
    history: jest.fn(),
    previewResult: jest.fn(),
    publishResult: jest.fn(),
    results: jest.fn(),
    result: jest.fn(),
    hideName: jest.fn(),
  },
}));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;

const competition: Competition = {
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'GECEKODU',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'individual',
  status: 'closed',
  stages: [],
  createdAt: '',
  updatedAt: '',
  publicResults: true,
  latestResult: null,
  unpublishedChanges: false,
  can: { publish: true },
};
const published: Competition = {
  ...competition,
  latestResult: { version: 1, publishedAt: '2026-12-20T15:30:00Z' },
};
const changed: Competition = { ...published, unpublishedChanges: true };

const row = (entrantId: string, displayName: string, rank: number, score: number): ResultRow => ({
  entrantId,
  displayName,
  nameState: 'shown',
  rank,
  score,
  rawScore: score,
});
const ADA: ResultRow = { ...row('n1', 'Ada Lovelace', 1, 50), rawScore: 60, adjustments: -10 };
const LINUS = row('n2', 'Linus Torvalds', 1, 50);
const GRACE = row('n3', 'Grace Hopper', 3, 40);

const board = {
  competitionId: 'c1',
  stageId: 'st1',
  strategy: 'manual',
  rows: [
    ...[ADA, LINUS, GRACE].map((one) => ({
      ...one,
      members: [],
      entryId: `x-${one.entrantId}`,
    })),
    {
      entrantId: 'n4',
      displayName: 'Dennis Ritchie',
      rank: null,
      score: null,
      rawScore: null,
      entryId: null,
    },
  ],
};

const entrant = (id: string, displayName: string, more: Partial<Entrant> = {}): Entrant => ({
  id,
  competitionId: 'c1',
  status: 'active',
  nameHidden: false,
  displayName,
  members: [],
  createdAt: '',
  ...more,
});
const ENTRANTS = [
  entrant('n1', 'Ada Lovelace'),
  entrant('n2', 'Linus Torvalds'),
  entrant('n3', 'Grace Hopper'),
  entrant('n4', 'Dennis Ritchie'),
  entrant('n9', 'Ken Thompson', { status: 'withdrawn', statusReason: 'Programı değişti' }),
];

const preview: ResultPreview = {
  basedOn: 'ozet-1',
  version: 1,
  nothingToPublish: false,
  rows: [ADA, LINUS, GRACE],
  warnings: [
    { code: 'unscored_entrants', entrantIds: ['n4'] },
    { code: 'shared_ranks', entrantIds: ['n1', 'n2'] },
  ],
};
const second: ResultPreview = { ...preview, basedOn: 'ozet-2', version: 2 };

const version = (number: number, more: Partial<ResultVersion> = {}): ResultVersion => ({
  competitionId: 'c1',
  version: number,
  publishedAt: `2026-12-2${number}T15:30:00Z`,
  publishedByName: 'Ayşe Örnek',
  entrants: 3,
  ...more,
});

const refused = (status: number, code?: string) => new ProblemError(status, 'Refused', { code });
const user = () => userEvent.setup();
const show = (props: Partial<React.ComponentProps<typeof CompetitionBoard>> = {}) =>
  render(<CompetitionBoard eventId="e1" canManage canArchive {...props} />);
const drawerOf = async (who: ReturnType<typeof user>, command: string) => {
  await who.click(await screen.findByRole('button', { name: command }));
  return screen.findByRole('dialog', { name: 'Sonuç ilanı' });
};
const card = async () =>
  (await screen.findByRole('heading', { name: 'İlan edilen sonuç' })).parentElement!
    .parentElement as HTMLElement;

// jsdom has no PointerEvent; base-ui's Switch sends one on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

describe('publishing a competition’s result', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    window.history.replaceState(null, '', '/events/e1/competition');
    api.listByEvent.mockImplementation(async (_, lifecycle) => (lifecycle ? [] : [competition]));
    api.get.mockResolvedValue(competition);
    api.leaderboard.mockResolvedValue(board);
    api.entrants.mockResolvedValue(ENTRANTS);
    api.entries.mockResolvedValue([]);
    api.adjustments.mockResolvedValue([]);
    api.history.mockResolvedValue([]);
    api.previewResult.mockResolvedValue(preview);
    api.results.mockResolvedValue([]);
  });
  const shown = (one: Competition) => {
    api.listByEvent.mockImplementation(async (_, lifecycle) => (lifecycle ? [] : [one]));
    api.get.mockResolvedValue(one);
  };

  it('shows what would be published, then publishes exactly that', async () => {
    shown({ ...competition, status: 'running' });
    api.publishResult.mockResolvedValue({ ...version(1), rows: preview.rows });
    const who = user();
    show();
    expect(await card()).toHaveTextContent('Henüz ilan edilmedi');
    const drawer = await drawerOf(who, 'İlan et…');
    const table = await within(drawer).findByRole('table', { name: 'Önizleme' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((one) => one.textContent)).toEqual([
      '1Ada Lovelace50ham 60 · düzeltme −10',
      '1Linus Torvalds50',
      '3Grace Hopper40',
    ]);
    const notes = within(drawer).getByRole('list', { name: 'İlandan önce' });
    expect(notes).toHaveTextContent('İlan edilince yarışma kapanır.');
    expect(notes).toHaveTextContent('Puanı olmayan 1 kişi sonuca girmez: Dennis Ritchie.');
    expect(notes).toHaveTextContent('2 kişi derecesini paylaşıyor: Ada Lovelace, Linus Torvalds.');
    // The first version needs no reason
    expect(within(drawer).queryByLabelText('Gerekçe')).not.toBeInTheDocument();
    // With one Stage nothing is said of it
    expect(drawer).not.toHaveTextContent('Sonuç:');
    shown(published);
    api.results.mockResolvedValue([version(1)]);
    await who.click(within(drawer).getByRole('button', { name: 'İlan et' }));
    expect(await screen.findByText('Sonuç ilan edildi')).toBeInTheDocument();
    expect(api.publishResult).toHaveBeenCalledTimes(1);
    expect(api.publishResult).toHaveBeenCalledWith('c1', { basedOn: 'ozet-1' });
    expect(await screen.findByText('Sürüm 1')).toBeInTheDocument();
    expect(screen.getByText('Kapandı')).toBeInTheDocument();
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Yeniden ilan et…' })).toHaveFocus(),
    );
  });

  it('asks why before a second version, without a name in it', async () => {
    shown(changed);
    api.results.mockResolvedValue([version(1)]);
    api.previewResult.mockResolvedValue(second);
    api.publishResult.mockResolvedValue({ ...version(2), rows: second.rows });
    const who = user();
    show();
    expect(await screen.findByText('İlan edilmemiş değişiklik')).toBeInTheDocument();
    expect(screen.getByText('Sıra, puan, ödüller ya da adlar değişti.')).toBeInTheDocument();
    const drawer = await drawerOf(who, 'Yeniden ilan et…');
    const reason = await within(drawer).findByLabelText('Gerekçe');
    expect(reason).toHaveAccessibleDescription('Kişi adı yazma. Gerekçe sürümle kalır, değişmez.');
    expect(within(drawer).getByRole('heading', { name: 'Önizleme · sürüm 2' })).toBeInTheDocument();
    await who.type(reason, '   ');
    await who.click(within(drawer).getByRole('button', { name: 'Yeniden ilan et' }));
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Gerekçe gerekli.');
    expect(reason).toBeInvalid();
    expect(api.publishResult).not.toHaveBeenCalled();
    await who.type(reason, 'Ceza işlendi ');
    await who.click(within(drawer).getByRole('button', { name: 'Yeniden ilan et' }));
    expect(await screen.findByText('Sonuç yeniden ilan edildi (sürüm 2)')).toBeInTheDocument();
    expect(api.publishResult).toHaveBeenCalledWith('c1', {
      basedOn: 'ozet-2',
      reason: 'Ceza işlendi',
    });
  });

  it('shows the result again when it changed meanwhile, and keeps the reason', async () => {
    shown(changed);
    api.results.mockResolvedValue([version(1)]);
    api.previewResult.mockResolvedValue(second);
    api.publishResult.mockRejectedValue(refused(409, 'result_changed'));
    const who = user();
    show();
    const drawer = await drawerOf(who, 'Yeniden ilan et…');
    await who.type(await within(drawer).findByLabelText('Gerekçe'), 'Ceza işlendi');
    api.previewResult.mockResolvedValue({
      ...second,
      basedOn: 'ozet-3',
      rows: [LINUS, { ...GRACE, score: 45, rank: 2 }],
      warnings: [],
    });
    await who.click(within(drawer).getByRole('button', { name: 'Yeniden ilan et' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Sonuç bu arada değişti; önizlemeyi denetleyip yeniden dene.',
    );
    expect(within(drawer).getByText('45')).toBeInTheDocument();
    expect(within(drawer).queryByText('Ada Lovelace')).not.toBeInTheDocument();
    expect(within(drawer).getByLabelText('Gerekçe')).toHaveValue('Ceza işlendi');
    const publish = within(drawer).getByRole('button', { name: 'Yeniden ilan et' });
    expect(publish).toHaveFocus();
    api.publishResult.mockResolvedValue({ ...version(2), rows: [] });
    await who.keyboard('{Enter}');
    await waitFor(() =>
      expect(api.publishResult).toHaveBeenLastCalledWith('c1', {
        basedOn: 'ozet-3',
        reason: 'Ceza işlendi',
      }),
    );
  });

  it('asks why when another organizer published the first version meanwhile', async () => {
    api.publishResult.mockRejectedValue(refused(409, 'result_changed'));
    const who = user();
    show();
    const drawer = await drawerOf(who, 'İlan et…');
    await within(drawer).findByRole('table', { name: 'Önizleme' });
    shown(changed);
    api.results.mockResolvedValue([version(1)]);
    api.previewResult.mockResolvedValue(second);
    await who.click(within(drawer).getByRole('button', { name: 'İlan et' }));
    expect(await within(drawer).findByLabelText('Gerekçe')).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Yeniden ilan et' })).toBeEnabled();
  });

  it.each([
    [
      'nothing changed',
      { ...second, nothingToPublish: true },
      'sıra, puan, ödüller ve adlar değişmedi',
    ],
    [
      'nobody has a score',
      { ...preview, nothingToPublish: true, rows: [], warnings: [] },
      'Puanı olan kimse yok',
    ],
  ])('says there is nothing to publish: %s', async (_, found, text) => {
    shown(found.version > 1 ? published : competition);
    api.previewResult.mockResolvedValue(found);
    const who = user();
    show();
    const drawer = await drawerOf(who, found.version > 1 ? 'Yeniden ilan et…' : 'İlan et…');
    expect(await within(drawer).findByText(new RegExp(text))).toBeInTheDocument();
    expect(within(drawer).queryByLabelText('Gerekçe')).not.toBeInTheDocument();
    const publish = within(drawer).getByRole('button', { name: /lan et$/ });
    expect(publish).toHaveAttribute('aria-disabled', 'true');
    await who.click(publish);
    expect(api.publishResult).not.toHaveBeenCalled();
  });

  it('says an empty version may be published: it takes a result back', async () => {
    shown(changed);
    api.previewResult.mockResolvedValue({ ...second, rows: [], warnings: [] });
    const who = user();
    show();
    const drawer = await drawerOf(who, 'Yeniden ilan et…');
    expect(await within(drawer).findByText(/boş sonuç ilan edilir/)).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'Yeniden ilan et' })).toBeEnabled();
  });

  it.each([
    [refused(409, 'nothing_to_publish'), 'İlan edilecek değişiklik yok.'],
    [refused(409, 'competition_status'), 'Yarışmanın durumu ilana izin vermiyor.'],
    [refused(400, 'reason_required'), 'Gerekçe gerekli.'],
    [refused(403, 'forbidden'), 'yetkin yok'],
    [refused(504), 'Yanıt gelmedi; sonuç ilan edilmiş olabilir. Sürümleri denetle.'],
    [new TypeError('Failed to fetch'), 'Yanıt gelmedi; sonuç ilan edilmiş olabilir.'],
  ])('says why it was not published: %s', async (err, text) => {
    api.publishResult.mockRejectedValue(err);
    const who = user();
    show();
    const drawer = await drawerOf(who, 'İlan et…');
    await within(drawer).findByRole('table', { name: 'Önizleme' });
    await who.click(within(drawer).getByRole('button', { name: 'İlan et' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(text);
    // What core has now is read again: the competition, its ranking and the preview
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.leaderboard).toHaveBeenCalledTimes(2);
    expect(api.previewResult).toHaveBeenCalledTimes(2);
  });

  it('says on the page what became of a publication whose drawer was closed', async () => {
    let fail: (err: unknown) => void = () => undefined;
    api.publishResult.mockReturnValue(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    const who = user();
    show();
    const drawer = await drawerOf(who, 'İlan et…');
    await within(drawer).findByRole('table', { name: 'Önizleme' });
    await who.click(within(drawer).getByRole('button', { name: 'İlan et' }));
    await who.keyboard('{Escape}');
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
    await act(async () => fail(refused(409, 'result_changed')));
    // Shown, and read out at once
    expect(await screen.findAllByText('Kod yarışı: sonuç ilan edilemedi')).not.toHaveLength(0);
  });

  it('publishes nothing from a preview that could not be read, and reads it again', async () => {
    api.previewResult.mockRejectedValueOnce(refused(503)).mockResolvedValue(preview);
    const who = user();
    show();
    const drawer = await drawerOf(who, 'İlan et…');
    const again = await within(drawer).findByRole('button', { name: 'Tekrar dene' });
    expect(within(drawer).getByRole('button', { name: 'İlan et' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await who.click(again);
    expect(await within(drawer).findByRole('table', { name: 'Önizleme' })).toBeInTheDocument();
    expect(within(drawer).getByRole('button', { name: 'İlan et' })).toBeEnabled();
  });

  it.each([
    ['draft', true],
    ['open', true],
    ['cancelled', true],
    ['running', false],
    ['closed', false],
  ] as const)('offers no publication: %s, right %s', async (status, publish) => {
    shown({ ...published, status, can: { publish } });
    show();
    await card();
    expect(screen.queryByRole('button', { name: /ilan et/i })).not.toBeInTheDocument();
  });

  it('says when a score leaves the published result behind', async () => {
    shown(published);
    api.results.mockResolvedValue([version(1)]);
    api.score.mockResolvedValue({ id: 'x', entrantId: 'n4', points: 10, recordedAt: '' });
    const who = user();
    show();
    const cell = await screen.findByLabelText('Dennis Ritchie: puan');
    expect(screen.queryByText('İlan edilmemiş değişiklik')).not.toBeInTheDocument();
    api.get.mockResolvedValue(changed);
    await who.type(cell, '10{Enter}');
    expect(await screen.findByText('İlan edilmemiş değişiklik')).toBeInTheDocument();
  });

  it('lists the versions with who, when and why, and opens one as it was', async () => {
    shown({ ...published, latestResult: { version: 2, publishedAt: '' } });
    api.results.mockResolvedValue([version(2, { reason: 'Ceza işlendi' }), version(1)]);
    api.result.mockResolvedValue({
      ...version(1),
      rows: [
        { ...ADA, displayName: 'Gizli yarışmacı', nameState: 'hidden' },
        { ...GRACE, displayName: 'Silinmiş kullanıcı', nameState: 'erased' },
      ],
    });
    const who = user();
    show();
    const items = within(await screen.findByRole('list', { name: 'Sürümler' })).getAllByRole(
      'listitem',
    );
    expect(items[0]).toHaveTextContent(
      /Sürüm 2Güncel.*Ayşe Örnek · 22 Ara \d{2}:30 · 3 kişi.*Gerekçe: Ceza işlendi/,
    );
    expect(items[1]).not.toHaveTextContent(/Güncel|Gerekçe/);
    await who.click(within(items[1]).getByRole('button', { name: 'Sürüm 1: aç' }));
    const drawer = await screen.findByRole('dialog', { name: 'Sürüm 1' });
    const table = await within(drawer).findByRole('table', { name: 'Sürüm 1' });
    expect(table).toHaveTextContent('Gizli yarışmacı');
    expect(table).toHaveTextContent('Silinmiş kullanıcı');
    expect(api.result).toHaveBeenCalledWith('c1', 1);
    expect(within(drawer).queryByRole('textbox')).not.toBeInTheDocument();
    await who.keyboard('{Escape}');
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sürüm 1: aç' })).toHaveFocus());
  });

  it('turns the public result off and says when the setting may have changed', async () => {
    shown(published);
    api.results.mockResolvedValue([version(1)]);
    api.update.mockResolvedValue({ ...published, publicResults: false });
    const who = user();
    show();
    const toggle = await screen.findByRole('switch', { name: /Herkese açık/ });
    expect(toggle).toBeChecked();
    await who.click(toggle);
    expect(api.update).toHaveBeenCalledWith('c1', { publicResults: false });
    // No public page yet: it says the setting is kept, not that anyone sees the result
    expect(await screen.findByText('Ayar kaydedildi')).toBeInTheDocument();
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(toggle).toHaveFocus();
    api.update.mockRejectedValue(refused(504));
    await who.click(toggle);
    expect(await within(await card()).findByRole('alert')).toHaveTextContent(
      'Yanıt gelmedi; ayar değişmiş olabilir.',
    );
    // As core says it is
    expect(toggle).toBeChecked();
  });

  it.each([
    ['who may only read', { ...published, can: { publish: false } }, false],
    ['a cancelled competition', { ...published, status: 'cancelled' as const }, true],
  ])('only says whether it is public: %s', async (_, one, canManage) => {
    shown(one);
    api.results.mockResolvedValue([version(1)]);
    show({ canManage });
    expect(await card()).toHaveTextContent('Herkese açık: Evet');
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  describe('hiding a name', () => {
    const ask = async (who: ReturnType<typeof user>, name: string) => {
      await who.click(await screen.findByRole('button', { name: `${name}: eylemler` }));
      await who.click(await screen.findByRole('menuitem', { name: 'Adını gizle…' }));
      return screen.findByRole('alertdialog', {
        name: `${name}: adı ilan edilen sonuçta gizlensin mi?`,
      });
    };

    it('asks, says it is for good, and marks the person', async () => {
      const who = user();
      show();
      const dialog = await ask(who, 'Ada Lovelace');
      expect(dialog).toHaveTextContent(
        'Ad, ilan edilmiş ve edilecek bütün sonuçlardan kaldırılır; geri alınmaz. Sıralama tablosunda görünmeye devam eder.',
      );
      expect(within(dialog).getByLabelText('Neden')).toHaveAccessibleDescription(
        'Kişi adı ya da sağlık bilgisi yazma. Neden geçmişte kalır, silinmez.',
      );
      await who.click(within(dialog).getByRole('button', { name: 'Adı gizle' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('Neden gerekli.');
      expect(api.hideName).not.toHaveBeenCalled();
      api.hideName.mockResolvedValue(undefined);
      api.entrants.mockResolvedValue([{ ...ENTRANTS[0], nameHidden: true }, ...ENTRANTS.slice(1)]);
      await who.type(within(dialog).getByLabelText('Neden'), 'İtiraz etti');
      await who.click(within(dialog).getByRole('button', { name: 'Adı gizle' }));
      expect(await screen.findByText('Ada Lovelace: adı gizlendi')).toBeInTheDocument();
      expect(api.hideName).toHaveBeenCalledWith('c1', 'n1', 'İtiraz etti', undefined);
      expect(screen.getByText('İlan edilen sonuçta adı gizli')).toBeInTheDocument();
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
      const menu = screen.getByRole('button', { name: 'Ada Lovelace: eylemler' });
      await waitFor(() => expect(menu).toHaveFocus());
      await who.click(menu);
      await screen.findAllByRole('menuitem');
      expect(screen.queryByRole('menuitem', { name: 'Adını gizle…' })).not.toBeInTheDocument();
    });

    it('marks a name hidden in the whole Series, which its own result still may hide', async () => {
      api.entrants.mockResolvedValue([
        { ...ENTRANTS[0], nameHiddenInSeries: true },
        ...ENTRANTS.slice(1),
      ]);
      const who = user();
      show();
      expect(await screen.findByText('Seride adı gizli')).toBeInTheDocument();
      expect(screen.queryByText('İlan edilen sonuçta adı gizli')).not.toBeInTheDocument();
      await ask(who, 'Ada Lovelace');
    });

    it('hides the name of a person who is out, and of one in a cancelled competition', async () => {
      shown({ ...published, status: 'cancelled' });
      api.hideName.mockRejectedValue(refused(504));
      const who = user();
      show();
      const dialog = await ask(who, 'Ken Thompson');
      await who.type(within(dialog).getByLabelText('Neden'), 'İtiraz etti');
      await who.click(within(dialog).getByRole('button', { name: 'Adı gizle' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'Yanıt gelmedi; ad gizlenmiş olabilir. Yeniden deneyebilirsin.',
      );
      expect(within(dialog).getByLabelText('Neden')).toHaveValue('İtiraz etti');
      await who.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
      // Nothing else is offered there
      await who.click(screen.getByRole('button', { name: 'Ada Lovelace: eylemler' }));
      expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([
        'Adını gizle…',
      ]);
    });

    it('is not offered to who manages through the members’ setting', async () => {
      const who = user();
      show({ canArchive: false });
      await who.click(await screen.findByRole('button', { name: 'Ada Lovelace: eylemler' }));
      await screen.findAllByRole('menuitem');
      expect(screen.queryByRole('menuitem', { name: 'Adını gizle…' })).not.toBeInTheDocument();
    });
  });

  it('writes publications and hidden names in the competition’s history', async () => {
    api.history.mockResolvedValue([
      {
        id: 'h2',
        kind: 'name_hidden',
        at: '2026-12-22T10:00:00Z',
        actorName: 'Ayşe Örnek',
        data: { entrantId: 'n1', reason: 'İtiraz etti' },
      },
      {
        id: 'h1',
        kind: 'published',
        at: '2026-12-21T10:00:00Z',
        actorName: 'Ayşe Örnek',
        data: { version: 2, reason: 'Ceza işlendi' },
      },
    ]);
    const who = user();
    show();
    await pickCommand(who, 'Geçmiş');
    expect(await screen.findByText('Sonuç ilan edildi (sürüm 2)')).toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace: adı ilan edilen sonuçta gizlendi')).toBeInTheDocument();
  });

  it('leaves no trace over a core that publishes no results', async () => {
    const old: Competition = { ...competition };
    delete old.publicResults;
    delete old.latestResult;
    delete old.unpublishedChanges;
    delete old.can;
    shown(old);
    api.results.mockRejectedValue(refused(404));
    const who = user();
    show();
    await pickCommand(who, 'Yenile');
    await waitFor(() => expect(api.leaderboard).toHaveBeenCalledTimes(2));
    await who.click(screen.getByRole('button', { name: 'Ada Lovelace: eylemler' }));
    await screen.findAllByRole('menuitem');
    expect(screen.queryByRole('menuitem', { name: 'Adını gizle…' })).not.toBeInTheDocument();
    expect(screen.queryByText('İlan edilen sonuç')).not.toBeInTheDocument();
    expect(screen.queryByText(/ilan et/i)).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.results).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
