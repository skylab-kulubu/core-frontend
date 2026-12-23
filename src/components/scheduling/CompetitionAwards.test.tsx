import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import {
  awardsApi,
  type Award,
  type AwardBatch,
  type AwardCertificate,
  type AwardCertificates,
  type AwardIssue,
} from '@/lib/api/competition-awards';
import { certificatesApi } from '@/lib/api/certificates';
import { ProblemError } from '@/lib/api/core';
import {
  competitionsApi,
  type Competition,
  type CompetitionEvent,
  type Entrant,
  type LeaderboardRow,
  type Result,
  type ResultPreview,
  type ResultRow,
} from '@/lib/api/competitions';
import { saveBlob } from '@/lib/api/exports';
import { pickCommand } from '@/test/competition-menu';

jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: () => Promise.resolve({}) },
}));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));
jest.mock('@/lib/api/series', () => ({ seriesApi: { list: () => Promise.resolve([]) } }));
jest.mock('@/lib/api/exports', () => ({ saveBlob: jest.fn() }));
jest.mock('@/lib/api/competition-imports', () => ({
  importsApi: { list: () => Promise.resolve(null) },
}));
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: {
    listByEvent: jest.fn(),
    get: jest.fn(),
    entries: jest.fn(),
    entrants: jest.fn(),
    entrantsNow: jest.fn(),
    candidates: jest.fn(),
    adjustments: jest.fn(),
    history: jest.fn(),
    leaderboard: jest.fn(),
    previewResult: jest.fn(),
    publishResult: jest.fn(),
    results: jest.fn(),
    result: jest.fn(),
    staff: jest.fn(),
  },
}));
jest.mock('@/lib/api/competition-awards', () => ({
  ...jest.requireActual('@/lib/api/competition-awards'),
  awardsApi: {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    archive: jest.fn(),
    restore: jest.fn(),
    give: jest.fn(),
    take: jest.fn(),
    certificates: jest.fn(),
    issueCertificates: jest.fn(),
    previewCertificate: jest.fn(),
  },
}));

jest.mock('@/lib/api/certificates', () => ({
  ...jest.requireActual('@/lib/api/certificates'),
  certificatesApi: { batch: jest.fn() },
}));

const competitions = competitionsApi as jest.Mocked<typeof competitionsApi>;
const api = awardsApi as jest.Mocked<typeof awardsApi>;

const competition = (values: Partial<Competition> = {}): Competition => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'GECEKODU',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'individual',
  teamMin: null,
  teamMax: null,
  status: 'closed',
  stages: [],
  createdAt: '',
  updatedAt: '',
  publicResults: true,
  latestResult: null,
  unpublishedChanges: false,
  can: { publish: true },
  ...values,
});

const PEOPLE = { n1: 'Ada Lovelace', n2: 'Grace Hopper', n3: 'Linus Torvalds', n4: 'Ken Thompson' };
const entrant = (id: keyof typeof PEOPLE, status = 'active'): Entrant => ({
  id,
  competitionId: 'c1',
  status,
  displayName: PEOPLE[id],
  members: [],
  createdAt: '',
});
const row = (
  id: keyof typeof PEOPLE,
  rank: number | null,
  score: number | null,
): LeaderboardRow => ({
  rank,
  entrantId: id,
  displayName: PEOPLE[id],
  score,
  rawScore: score,
  entryId: score === null ? null : `x-${id}`,
});
/** Two firsts, a third without a score. */
const RANKED = [row('n1', 1, 50), row('n2', 1, 50), row('n3', null, null)];

const award = (id: string, values: Partial<Award> = {}): Award => ({
  id,
  title: 'Birincilik',
  kind: 'rank_range',
  rankFrom: 1,
  rankTo: 1,
  position: 1,
  recipients: [],
  published: false,
  createdAt: '',
  updatedAt: '',
  ...values,
});
const FIRST = award('a1');
const NEXT = award('a2', { title: 'Mansiyon', rankFrom: 2, rankTo: 10, position: 3 });
const JURY = award('a3', {
  title: 'Jüri ödülü',
  kind: 'manual',
  rankFrom: null,
  rankTo: null,
  position: 4,
  recipients: ['n3', 'n4'],
});
const OLD = award('a4', {
  title: 'Eski ödül',
  position: 2,
  published: true,
  archivedAt: '2026-12-20T10:00:00Z',
});

const state = (values: Partial<AwardCertificates> = {}): AwardCertificates => ({
  latestVersion: 2,
  canIssue: true,
  mailOn: true,
  awards: [
    {
      awardId: 'a1',
      title: 'Birincilik',
      templateId: 't1',
      templateName: 'Derece sertifikası',
      source: 'clubDefault',
    },
  ],
  batches: [],
  certificates: [],
  ...values,
});
const batch = (values: Partial<AwardBatch>): AwardBatch => ({
  id: 'b1',
  awardId: 'a1',
  reason: 'award',
  status: 'completed',
  queuedCount: 0,
  failedCount: 0,
  createdAt: '2026-12-20T09:00:00Z',
  ...values,
});
const issue = (values: Partial<AwardIssue> = {}): AwardIssue => ({
  queued: 0,
  pending: 0,
  unchanged: 0,
  revoked: 0,
  withoutRecipient: 0,
  revokedByHand: 0,
  mailsQueued: 0,
  ...values,
});

const resultRow = (id: keyof typeof PEOPLE, rank: number, titles: string[]): ResultRow => ({
  rank,
  entrantId: id,
  displayName: PEOPLE[id],
  nameState: 'shown',
  score: 50,
  rawScore: 50,
  awards: titles.map((title) => ({ id: title, title })),
});

const refused = (status: number, code?: string, fields: Record<string, unknown> = {}) =>
  new ProblemError(status, 'Refused', { code, fields });

function shown(one: Competition, awards: Award[] = [FIRST, OLD, NEXT, JURY]) {
  competitions.listByEvent.mockImplementation(async (_, lifecycle) => (lifecycle ? [] : [one]));
  competitions.get.mockResolvedValue(one);
  api.list.mockResolvedValue(awards);
}

const show = (props: Partial<React.ComponentProps<typeof CompetitionBoard>> = {}) => ({
  user: userEvent.setup(),
  ...render(<CompetitionBoard eventId="e1" canManage {...props} />),
});

const list = () => screen.findByRole('list', { name: 'Ödüller' });
/** The Award's own row, not one inside it. */
const rowOf = async (title: string) =>
  within(await list())
    .getByText(title)
    .closest('ul[aria-label="Ödüller"] > li') as HTMLElement;
const menu = async (user: ReturnType<typeof userEvent.setup>, title: string, item: string) => {
  await user.click(within(await rowOf(title)).getByRole('button', { name: `${title}: eylemler` }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
};

// jsdom has no PointerEvent; base-ui's Switch sends one on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

beforeEach(() => {
  jest.resetAllMocks();
  window.history.replaceState(null, '', '/events/e1/competition');
  shown(competition());
  competitions.entries.mockResolvedValue([]);
  competitions.adjustments.mockResolvedValue([]);
  competitions.history.mockResolvedValue([]);
  competitions.results.mockResolvedValue([]);
  competitions.candidates.mockResolvedValue([]);
  competitions.entrantsNow.mockImplementation((id) => competitions.entrants(id));
  competitions.entrants.mockResolvedValue([
    entrant('n1'),
    entrant('n2'),
    entrant('n3'),
    entrant('n4', 'withdrawn'),
  ]);
  competitions.leaderboard.mockResolvedValue({
    competitionId: 'c1',
    stageId: 's1',
    strategy: 'manual',
    rows: RANKED,
  });
  api.certificates.mockRejectedValue(refused(404));
  (certificatesApi.batch as jest.Mock).mockResolvedValue({
    jobs: [{ id: 'j1', ticketId: 't-x', status: 'failed', attemptCount: 5 }],
  });
});

describe('the awards of a competition', () => {
  it('lists them in order, with everyone who shares a place', async () => {
    show();
    const rows = within(await list())
      .getAllByRole('listitem')
      .filter((item) => item.parentElement?.getAttribute('aria-label') === 'Ödüller');
    expect(rows.map((item) => within(item).getAllByText(/./)[0].textContent)).toEqual([
      'Birincilik',
      'Mansiyon',
      'Jüri ödülü',
    ]);
    expect(rows[0]).toHaveTextContent('1. derece');
    expect(rows[0]).toHaveTextContent('Şu an 2 kişi: Ada Lovelace, Grace Hopper');
    expect(rows[1]).toHaveTextContent('2–10. derece');
    expect(rows[1]).toHaveTextContent('Şu an alan yok');
    expect(rows[2]).toHaveTextContent('Elle verilir');
    // Who is out of the result is said to get nothing there
    const given = within(rows[2]).getByRole('list', { name: 'Jüri ödülü: verilenler' });
    expect(within(given).getByText('Linus Torvalds')).toHaveTextContent('puanı yok, sonuca girmez');
    expect(await within(given).findByText('Ken Thompson')).toHaveTextContent(
      'yarışmadan çıktı, sonuca girmez',
    );
  });

  it('says a published version keeps its awards', async () => {
    shown(competition({ latestResult: { version: 1, publishedAt: '' } }));
    show();
    await list();
    expect(
      screen.getByText(
        'İlan edilen sürümdeki ödüller değişmez; değişiklik yeni sürüm ilan edilince görünür.',
      ),
    ).toBeInTheDocument();
  });

  it('shows nothing over a core without awards', async () => {
    api.list.mockRejectedValue(refused(404));
    show();
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText('Ödüller')).not.toBeInTheDocument());
    expect(screen.queryByText('Derece sertifikaları')).not.toBeInTheDocument();
  });

  it('gives a reader the list alone, and nothing without one', async () => {
    const reader = competition({ can: { publish: false } });
    shown(reader);
    const { unmount } = show({ canManage: false });
    const awards = await list();
    expect(within(awards).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ödül ekle' })).not.toBeInTheDocument();
    expect(screen.queryByText('Arşivdeki ödüller')).not.toBeInTheDocument();
    unmount();
    shown(reader, []);
    show({ canManage: false });
    await screen.findByText('Sıralama');
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Ödüller')).not.toBeInTheDocument();
  });

  it('lets staff of the competition alone manage them', async () => {
    const { user } = show({ canManage: false });
    await list();
    expect(screen.getByRole('button', { name: 'Birincilik: eylemler' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ödül ekle' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('writes none to a cancelled competition', async () => {
    shown(competition({ status: 'cancelled' }));
    show();
    expect(within(await list()).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ödül ekle' })).not.toBeInTheDocument();
  });

  it('reads the list again after a failure', async () => {
    api.list.mockRejectedValueOnce(new Error('lost'));
    const { user } = show();
    expect(await screen.findByText(/^Ödüller yüklenemedi/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    await list();
  });
});

describe('making and correcting an award', () => {
  it('starts a new one at the first place without an award', async () => {
    api.create.mockResolvedValue(FIRST);
    const { user } = show();
    await list();
    await user.click(screen.getByRole('button', { name: 'Ödül ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Ödül ekle' });
    expect(within(drawer).getByLabelText('İlk derece')).toHaveValue('11');
    expect(drawer).toHaveTextContent('Dereceyi paylaşan herkes ödülü alır; adet sınırı yok.');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('Ödülün adını yaz.');
    await user.type(within(drawer).getByLabelText('Ödülün adı'), ' Üçüncülük ');
    await user.type(within(drawer).getByLabelText('Son derece'), '3');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Dereceleri 1 ile 10000 arasında yaz; son derece ilk dereceden küçük olamaz.',
    );
    expect(api.create).not.toHaveBeenCalled();
    await user.clear(within(drawer).getByLabelText('İlk derece'));
    await user.type(within(drawer).getByLabelText('İlk derece'), '3{Enter}');
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith('c1', {
        title: 'Üçüncülük',
        kind: 'rank_range',
        rankFrom: 3,
        rankTo: 3,
      }),
    );
    expect(await screen.findByText('"Üçüncülük" eklendi')).toBeInTheDocument();
    // What is left to publish changed too
    await waitFor(() => expect(competitions.get).toHaveBeenCalled());
  });

  it('makes one to be given by hand', async () => {
    api.create.mockResolvedValue(JURY);
    const { user } = show();
    await list();
    await user.click(screen.getByRole('button', { name: 'Ödül ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Ödül ekle' });
    await user.type(within(drawer).getByLabelText('Ödülün adı'), 'En iyi sunum');
    await user.click(within(drawer).getByRole('button', { name: 'Elle' }));
    expect(within(drawer).queryByLabelText('İlk derece')).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith('c1', { title: 'En iyi sunum', kind: 'manual' }),
    );
  });

  it('sends only what an edit changed, and says the published version stays', async () => {
    shown(competition({ latestResult: { version: 2, publishedAt: '' } }), [
      { ...NEXT, published: true },
    ]);
    api.update.mockResolvedValue(NEXT);
    const { user } = show();
    await menu(user, 'Mansiyon', 'Düzenle…');
    const drawer = await screen.findByRole('dialog', { name: 'Mansiyon: düzenle' });
    expect(within(drawer).queryByRole('button', { name: 'Elle' })).not.toBeInTheDocument();
    expect(drawer).toHaveTextContent(
      'İlan edilen sürüm 2 değişmez; yeni sürüm ilan edilince güncellenir.',
    );
    await user.clear(within(drawer).getByLabelText('Son derece'));
    await user.type(within(drawer).getByLabelText('Son derece'), '5');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('c1', 'a2', { rankTo: 5 }));
  });

  it('keeps what was typed when core refuses it', async () => {
    api.create.mockRejectedValue(
      refused(400, 'competition_invalid', { reason: 'too_many_awards' }),
    );
    const { user } = show();
    await list();
    await user.click(screen.getByRole('button', { name: 'Ödül ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Ödül ekle' });
    await user.type(within(drawer).getByLabelText('Ödülün adı'), 'Fazla');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Bir yarışmada arşivdekilerle en çok 100 ödül olabilir.',
    );
    expect(within(drawer).getByLabelText('Ödülün adı')).toHaveValue('Fazla');
  });

  it('moves one past its neighbour, over an archived one between them', async () => {
    api.update.mockResolvedValue(NEXT);
    const { user } = show();
    await menu(user, 'Mansiyon', 'Yukarı taşı');
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('c1', 'a2', { position: 1 }));
    await waitFor(() => expect(api.list.mock.calls.length).toBeGreaterThan(1));
    await user.click(
      within(await rowOf('Birincilik')).getByRole('button', { name: 'Birincilik: eylemler' }),
    );
    expect(await screen.findByRole('menuitem', { name: 'Aşağı taşı' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Yukarı taşı' })).not.toBeInTheDocument();
  });

  it('deletes one never published, with whom it was given to', async () => {
    api.remove.mockResolvedValue(undefined);
    const { user } = show();
    await menu(user, 'Jüri ödülü', 'Sil…');
    const question = await screen.findByRole('alertdialog', { name: '"Jüri ödülü" silinsin mi?' });
    expect(question).toHaveTextContent('Kime verildiği de silinir; geri alınmaz.');
    await user.click(within(question).getByRole('button', { name: 'Ödülü sil' }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('c1', 'a3'));
    expect(await screen.findByText('"Jüri ödülü" silindi')).toBeInTheDocument();
  });

  it('says why one published meanwhile is not deleted', async () => {
    api.remove.mockRejectedValue(refused(409, 'award_published'));
    const { user } = show();
    await menu(user, 'Birincilik', 'Sil…');
    const question = await screen.findByRole('alertdialog', { name: '"Birincilik" silinsin mi?' });
    await user.click(within(question).getByRole('button', { name: 'Ödülü sil' }));
    expect(await within(question).findByRole('alert')).toHaveTextContent(
      'Bu ödül bu arada ilan edilmiş; silinmez, arşivleyebilirsin.',
    );
  });

  it('archives a published one, and brings an archived one back', async () => {
    shown(competition({ latestResult: { version: 1, publishedAt: '' } }), [
      { ...FIRST, published: true },
      OLD,
    ]);
    api.archive.mockResolvedValue(FIRST);
    api.restore.mockResolvedValue(OLD);
    const { user } = show();
    await menu(user, 'Birincilik', 'Arşivle…');
    const question = await screen.findByRole('alertdialog', {
      name: '"Birincilik" arşivlensin mi?',
    });
    expect(question).toHaveTextContent('Sonraki ilanlara girmez; ilan edilmiş sürümlerde kalır.');
    await user.click(within(question).getByRole('button', { name: 'Arşivle' }));
    await waitFor(() => expect(api.archive).toHaveBeenCalledWith('c1', 'a1'));

    const section = screen.getByRole('region', { name: 'Arşivdeki ödüller' });
    await user.click(within(section).getByRole('button', { name: 'Göster' }));
    await user.click(within(section).getByRole('button', { name: 'Eski ödül: geri al' }));
    await waitFor(() => expect(api.restore).toHaveBeenCalledWith('c1', 'a4'));
    expect(await screen.findByText('"Eski ödül" geri alındı')).toBeInTheDocument();
  });
});

describe('giving an award by hand', () => {
  const open = async (user: ReturnType<typeof userEvent.setup>) => {
    await list();
    await user.click(screen.getByRole('button', { name: 'Jüri ödülü: ver' }));
    return screen.findByRole('dialog', { name: 'Jüri ödülü: ver' });
  };

  it('offers who is in the ranking and does not have it, one after another', async () => {
    shown(competition(), [{ ...JURY, recipients: ['n2'] }]);
    api.give.mockImplementation(async () => {
      api.list.mockResolvedValue([{ ...JURY, recipients: ['n2', 'n1'] }]);
      return JURY;
    });
    const { user } = show();
    const drawer = await open(user);
    expect(drawer).toHaveTextContent('Verildi: Grace Hopper');
    const people = within(drawer).getByRole('region', { name: 'Katılımcı' });
    expect(within(people).getAllByRole('listitem')).toHaveLength(2);
    expect(people).toHaveTextContent('1. sırada · 50 puan');
    expect(people).toHaveTextContent('Puanı yok, sonuca girmez');
    await user.type(within(drawer).getByRole('searchbox'), 'ADA');
    await user.click(within(drawer).getByRole('button', { name: 'Ada Lovelace: ver' }));
    await waitFor(() => expect(api.give).toHaveBeenCalledWith('c1', 'a3', 'n1'));
    await waitFor(() => expect(drawer).toHaveTextContent('Verildi: Grace Hopper, Ada Lovelace'));
    expect(people).toHaveFocus();
    expect(people).toHaveTextContent('Bu adda kimse yok');
  });

  it('says why core refused it, in the drawer', async () => {
    api.give.mockRejectedValue(refused(403, 'own_entrant'));
    const { user } = show();
    const drawer = await open(user);
    await user.click(within(drawer).getByRole('button', { name: 'Ada Lovelace: ver' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Ada Lovelace: Kendine ya da takımına ödül veremez, verileni geri alamazsın; başka bir yönetici yapar.',
    );
  });

  it('takes one back, and keeps the keyboard on the card', async () => {
    api.take.mockImplementation(async () => {
      api.list.mockResolvedValue([{ ...JURY, recipients: ['n4'] }]);
      return JURY;
    });
    const { user } = show();
    await list();
    await user.click(
      screen.getByRole('button', { name: 'Linus Torvalds: "Jüri ödülü" ödülünü geri al' }),
    );
    await waitFor(() => expect(api.take).toHaveBeenCalledWith('c1', 'a3', 'n3'));
    expect(await screen.findByText('Linus Torvalds: "Jüri ödülü" geri alındı')).toBeInTheDocument();
    expect(document.activeElement).toContainElement(await list());
  });

  it('says on the card why one was not taken back', async () => {
    api.take.mockRejectedValue(refused(404, 'award_not_found'));
    const { user } = show();
    await list();
    await user.click(
      screen.getByRole('button', { name: 'Linus Torvalds: "Jüri ödülü" ödülünü geri al' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Bu ödül bu arada silinmiş ya da arşivlenmiş; liste yenilendi.',
    );
  });
});

describe('awards in the published result', () => {
  const preview: ResultPreview = {
    basedOn: 'x',
    version: 1,
    nothingToPublish: false,
    rows: [resultRow('n1', 1, ['Birincilik', 'Jüri ödülü']), resultRow('n2', 1, [])],
    warnings: [
      { code: 'ranks_without_award', entrantIds: ['n2'] },
      { code: 'awards_without_entrant', entrantIds: [], awardIds: ['a2'] },
      { code: 'recipients_not_in_result', entrantIds: ['n3'] },
      { code: 'organizer_awards', entrantIds: ['n1'] },
    ],
  };

  it('previews who gets which, and what to look at first', async () => {
    competitions.previewResult.mockResolvedValue(preview);
    const { user } = show();
    await user.click(await screen.findByRole('button', { name: 'İlan et…' }));
    const drawer = await screen.findByRole('dialog', { name: 'Sonuç ilanı' });
    expect(await within(drawer).findByText('Birincilik, Jüri ödülü')).toBeInTheDocument();
    const notes = within(drawer).getByRole('list', { name: 'İlandan önce' });
    await waitFor(() => expect(notes).toHaveTextContent('1 ödülü alan yok: Mansiyon.'));
    expect(notes).toHaveTextContent('1 kişinin derecesine ödül tanımlı değil: Grace Hopper.');
    expect(notes).toHaveTextContent(
      'Elle ödül verilen 1 kişi sonuçta yok, ödülü ilan edilmez: Linus Torvalds.',
    );
    expect(notes).toHaveTextContent(
      'Ödül alan 1 kişi yarışmanın düzenlenmesinde görev aldı: Ada Lovelace.',
    );
  });

  it.each([
    [
      'their mails go',
      () => Promise.resolve(state({ issuedVersion: 1 })),
      /^Verilmiş.*iptal edilir\.$/,
    ],
    [
      'their mails wait',
      () => Promise.resolve(state({ issuedVersion: 1, mailOn: false })),
      /^Verilmiş.*Posta kapalı/,
    ],
    [
      'the reader may not see them',
      () => Promise.reject(refused(403)),
      /^Derece sertifikası veril/,
    ],
    ['core failed', () => Promise.reject(refused(500)), /^Derece sertifikası veril/],
    ['nothing was answered', () => Promise.reject(new TypeError('x')), /^Derece sertifikası veril/],
    ['they are still being read', () => new Promise<never>(() => {}), /^Derece sertifikası veril/],
    ['none was given', () => Promise.resolve(state()), null],
    ['core has none', () => Promise.reject(refused(404)), null],
  ])('says what a further version does to the certificates: %s', async (_, answer, line) => {
    shown(competition({ latestResult: { version: 1, publishedAt: '' }, unpublishedChanges: true }));
    competitions.previewResult.mockResolvedValue({ ...preview, version: 2 });
    api.certificates.mockImplementation(answer);
    const { user } = show();
    await user.click(await screen.findByRole('button', { name: 'Yeniden ilan et…' }));
    const notes = await screen.findByRole('list', { name: 'İlandan önce' });
    const said = () => within(notes).queryByText(/kendiliğinden bu sürüme geçer/)?.textContent;
    if (line) await waitFor(() => expect(said()).toMatch(line));
    else {
      await waitFor(() => expect(api.certificates).toHaveBeenCalledTimes(2));
      expect(said()).toBeUndefined();
    }
  });

  it('shows a published version with the awards it gave', async () => {
    const version: Result = {
      competitionId: 'c1',
      version: 1,
      publishedAt: '2026-12-20T10:00:00Z',
      publishedByName: 'Ayşe',
      entrants: 1,
      rows: [{ ...resultRow('n1', 1, ['Eski ödül']), nameHiddenInSeries: true }],
    };
    shown(competition({ latestResult: { version: 1, publishedAt: '' } }), []);
    competitions.results.mockResolvedValue([version]);
    competitions.result.mockResolvedValue(version);
    const { user } = show();
    await user.click(await screen.findByRole('button', { name: 'Sürüm 1: aç' }));
    const drawer = await screen.findByRole('dialog', { name: 'Sürüm 1' });
    expect(await within(drawer).findByText('Eski ödül')).toBeInTheDocument();
    expect(within(drawer).getByText('Seride adı gizli')).toBeInTheDocument();
  });

  it('names the award in the history', async () => {
    const event = (id: string, kind: string, data: object): CompetitionEvent => ({
      id,
      kind,
      at: '2026-12-20T10:00:00Z',
      actorName: 'Ayşe',
      data: { awardId: 'a1', award: 'Birincilik', ...data },
    });
    competitions.history.mockResolvedValue([
      event('1', 'award_created', {}),
      event('2', 'award_updated', { fields: ['title', 'rankTo'] }),
      event('3', 'award_deleted', {}),
      event('4', 'award_given', { entrantId: 'n1' }),
      event('5', 'award_taken', { entrantId: 'n1' }),
    ]);
    const { user } = show();
    await pickCommand(user, 'Geçmiş');
    for (const line of [
      'Ödül eklendi: Birincilik',
      'Ödül düzenlendi: Birincilik (ad, son derece)',
      'Ödül silindi: Birincilik',
      'Ada Lovelace: "Birincilik" ödülü verildi',
      'Ada Lovelace: "Birincilik" ödülü geri alındı',
    ])
      expect(await screen.findByText(line)).toBeInTheDocument();
  });
});

describe('the certificates of the awards', () => {
  const PUBLISHED = competition({ latestResult: { version: 2, publishedAt: '' } });
  const certificate = (
    serial: string,
    values: Partial<AwardCertificate> = {},
  ): AwardCertificate => ({
    serial,
    ticketId: `t-${serial}`,
    recipientName: 'Ada Lovelace',
    award: { awardId: 'a1', title: 'Birincilik', rank: 1 },
    status: 'valid',
    issuedAt: '2026-12-20T10:00:00Z',
    ...values,
  });
  const card = async () =>
    (await screen.findByText('Derece sertifikaları')).closest('div[tabindex]') as HTMLElement;
  /** A published version whose first place got `titles`. */
  const version = (number: number, titles: string[]): Result => ({
    competitionId: 'c1',
    version: number,
    publishedAt: '2026-12-20T10:00:00Z',
    publishedByName: 'Ayşe',
    entrants: 2,
    rows: [resultRow('n1', 1, titles), resultRow('n2', 2, [])],
  });

  beforeEach(() => {
    shown(PUBLISHED);
    competitions.result.mockImplementation(async (_, number) => version(number, ['Birincilik']));
  });

  it.each([
    ['a core without them', refused(404)],
    ['who may not read them', refused(403)],
    ['a core that issues none', refused(503, 'certificate_queue_unavailable')],
  ])('shows nothing over %s', async (_, err) => {
    api.certificates.mockRejectedValue(err);
    show();
    await list();
    await waitFor(() => expect(api.certificates).toHaveBeenCalled());
    expect(screen.queryByText('Derece sertifikaları')).not.toBeInTheDocument();
  });

  it('keeps them for a reader when every award is archived, and asks nothing without one', async () => {
    shown({ ...PUBLISHED, can: { publish: false } }, [OLD]);
    api.certificates.mockResolvedValue(
      state({ canIssue: false, issuedVersion: 2, awards: [], certificates: [certificate('S1')] }),
    );
    const { unmount } = show({ canManage: false });
    expect(await card()).toHaveTextContent('1 geçerli');
    expect(screen.queryByText('Ödüller')).not.toBeInTheDocument();
    unmount();
    api.certificates.mockClear();
    shown(PUBLISHED, []);
    show();
    await screen.findByText('Ödül yok');
    expect(api.certificates).not.toHaveBeenCalled();
  });

  it('stand between the awards and the staff, after the result and before the history', async () => {
    shown({ ...PUBLISHED, can: { publish: true, assignStaff: true } });
    competitions.staff.mockResolvedValue([]);
    api.certificates.mockResolvedValue(state());
    const { user } = show();
    await card();
    await pickCommand(user, 'Geçmiş');
    await screen.findByText('Puan geçmişi');
    const titles = ['Ödüller', 'Derece sertifikaları', 'Görevliler', 'Puan geçmişi'];
    const headings = screen.getAllByRole('heading').map((one) => one.textContent ?? '');
    expect(headings.filter((one) => titles.includes(one))).toEqual(titles);
    expect(headings.findIndex((one) => /sonuç/i.test(one))).toBeLessThan(
      headings.indexOf('Ödüller'),
    );
  });

  it('waits for a published result, and for who may issue', async () => {
    api.certificates.mockResolvedValue(state({ latestVersion: undefined }));
    const { unmount } = show();
    expect(await card()).toHaveTextContent('Sonuç ilan edilince verilir.');
    expect(screen.queryByRole('button', { name: 'Üret ve gönder…' })).not.toBeInTheDocument();
    unmount();
    api.certificates.mockResolvedValue(state({ canIssue: false }));
    show();
    expect(await card()).toHaveTextContent('Henüz verilmedi.');
    expect(screen.queryByRole('button', { name: 'Üret ve gönder…' })).not.toBeInTheDocument();
  });

  it('offers none while the last version gives no award, issued before or not', async () => {
    const reason = 'İlan edilen sonuçta ödül yok. Ödülleri tanımlayıp yeni sürüm ilan et.';
    competitions.result.mockImplementation(async (_, number) =>
      version(number, number === 1 ? ['Birincilik'] : []),
    );
    api.certificates.mockResolvedValue(state());
    const { unmount } = show();
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(competitions.result).toHaveBeenCalledWith('c1', 2);
    expect(await card()).toHaveTextContent('Henüz verilmedi.');
    expect(screen.queryByRole('button', { name: 'Üret ve gönder…' })).not.toBeInTheDocument();
    unmount();
    api.certificates.mockResolvedValue(state({ issuedVersion: 2 }));
    show();
    expect(await screen.findByText(reason)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Eksikleri gönder…' })).not.toBeInTheDocument();
  });

  it('offers none until the last version could be read', async () => {
    competitions.result.mockRejectedValueOnce(new Error('lost'));
    api.certificates.mockResolvedValue(state());
    const { user } = show();
    const failure = await screen.findByText('İlan edilen sonuç yüklenemedi');
    expect(screen.queryByRole('button', { name: 'Üret ve gönder…' })).not.toBeInTheDocument();
    await user.click(
      within(failure.parentElement as HTMLElement).getByRole('button', { name: 'Tekrar dene' }),
    );
    expect(await screen.findByRole('button', { name: 'Üret ve gönder…' })).toBeInTheDocument();
    expect(failure).not.toBeInTheDocument();
  });

  it('issues those of the last version and says who has none', async () => {
    api.certificates.mockResolvedValue(state({ mailOn: false }));
    api.issueCertificates.mockImplementation(async () => {
      api.certificates.mockResolvedValue(
        state({
          mailOn: false,
          issuedVersion: 2,
          batches: [batch({ status: 'queued', queuedCount: 2, failedCount: 0 })],
        }),
      );
      return issue({ queued: 2, withoutRecipient: 1, revokedByHand: 1 });
    });
    const { user } = show();
    expect(await card()).toHaveTextContent(
      'Derece sertifikası postası kapalı; açılınca bekleyenler gönderilir.',
    );
    await user.click(await screen.findByRole('button', { name: 'Üret ve gönder…' }));
    const question = await screen.findByRole('alertdialog', {
      name: 'Sürüm 2 için derece sertifikaları üretilip gönderilsin mi?',
    });
    expect(question).toHaveTextContent(
      'Sonraki sürümlerde yeniden sorulmaz: yeni ödül alanın sertifikası kendiliğinden e-postayla gider, değişen yenilenir ve postayla gider, ödülü kalmayanınki iptal edilir.',
    );
    await user.click(within(question).getByRole('button', { name: 'Üret ve gönder' }));
    await waitFor(() => expect(api.issueCertificates).toHaveBeenCalledWith('c1', 2));
    expect(await screen.findByText('2 sertifika sıraya alındı')).toBeInTheDocument();
    const notes = await screen.findByRole('list', { name: 'Gönderimin sonucu' });
    expect(notes).toHaveTextContent(
      '1 sertifika verilemedi: sahibinin geçerli bileti, adı ya da adresi yok.',
    );
    expect(notes).toHaveTextContent('1 sertifika elle iptal edildiği için yeniden verilmedi.');
    expect(await card()).toHaveTextContent('0 geçerli · 2 hazırlanıyor');
    expect(await screen.findByRole('button', { name: 'Eksikleri gönder…' })).toBeInTheDocument();
  });

  it('says why core refused, and reads the version again', async () => {
    api.certificates.mockResolvedValue(state());
    api.issueCertificates.mockRejectedValue(refused(409, 'result_outdated'));
    const { user } = show();
    await user.click(await screen.findByRole('button', { name: 'Üret ve gönder…' }));
    const question = await screen.findByRole('alertdialog', {
      name: 'Sürüm 2 için derece sertifikaları üretilip gönderilsin mi?',
    });
    const reads = api.certificates.mock.calls.length;
    await user.click(within(question).getByRole('button', { name: 'Üret ve gönder' }));
    expect(await within(question).findByRole('alert')).toHaveTextContent(
      'Bu arada yeni bir sürüm ilan edilmiş; vazgeçip yeniden dene.',
    );
    expect(api.certificates.mock.calls.length).toBeGreaterThan(reads);
  });

  it('lists them with their mails, revoked ones too', async () => {
    api.certificates.mockResolvedValue(
      state({
        issuedVersion: 1,
        batches: [batch({ status: 'partial', queuedCount: 0, failedCount: 1 })],
        certificates: [
          certificate('S1', {
            mail: { status: 'queued', attempts: 0, errorCode: 'award_mail_off', updatedAt: '' },
          }),
          certificate('S2', {
            recipientName: 'Grace Hopper',
            award: { awardId: 'a1', title: 'Birincilik', rank: 1, teamName: 'Kediler' },
            revokedAt: '2026-12-21T10:00:00Z',
          }),
        ],
      }),
    );
    const { user } = show();
    const shownCard = await card();
    expect(shownCard).toHaveTextContent(
      'Sürüm 2 ilan edildi; sertifikalar henüz sürüm 1 sonucuna göre.',
    );
    expect(shownCard).toHaveTextContent('1 geçerli · 1 iptal');
    expect(shownCard).toHaveTextContent('1 sertifika üretilemedi.');
    const issued = within(shownCard).getByRole('region', { name: 'Verilen sertifikalar' });
    await user.click(within(issued).getByRole('button', { name: 'Göster' }));
    const [mine, theirs] = within(issued).getAllByRole('listitem');
    expect(mine).toHaveTextContent('Birincilik · 1. derece');
    expect(mine).toHaveTextContent('Posta kapalı');
    expect(mine).toHaveTextContent('Posta: sırada');
    expect(theirs).toHaveTextContent('Birincilik · 1. derece · Kediler');
    expect(theirs).toHaveTextContent('İptal');
  });

  it('reads the state again while some are being made, and no more after', async () => {
    jest.useFakeTimers();
    try {
      const making = (queuedCount: number) =>
        state({
          issuedVersion: 2,
          batches: [batch({ status: 'running', queuedCount, failedCount: 0 })],
        });
      api.certificates.mockResolvedValue(making(1));
      render(<CompetitionBoard eventId="e1" canManage />);
      const settle = () => act(async () => jest.advanceTimersByTimeAsync(50));
      await settle();
      const reads = api.certificates.mock.calls.length;
      api.certificates.mockResolvedValue(making(0));
      await act(async () => jest.advanceTimersByTimeAsync(10_000));
      expect(api.certificates).toHaveBeenCalledTimes(reads + 1);
      await act(async () => jest.advanceTimersByTimeAsync(30_000));
      expect(api.certificates).toHaveBeenCalledTimes(reads + 1);
    } finally {
      jest.useRealTimers();
    }
  });

  describe('previewing one', () => {
    const pdf = new Blob(['%PDF'], { type: 'application/pdf' });
    const { open } = window;
    beforeEach(() => {
      api.certificates.mockResolvedValue(state());
      URL.createObjectURL = jest.fn(() => 'blob:x');
      URL.revokeObjectURL = jest.fn();
    });
    afterEach(() => {
      window.open = open;
    });
    const press = async (user: ReturnType<typeof userEvent.setup>) =>
      user.click(await screen.findByRole('button', { name: 'Birincilik: sertifikayı önizle' }));

    it('opens the PDF in a tab, or saves it where the browser opens none', async () => {
      const view = { location: { href: '' }, opener: window, close: jest.fn() };
      window.open = jest.fn(() => view as unknown as Window);
      api.previewCertificate.mockResolvedValue(pdf);
      const { user } = show();
      await press(user);
      await waitFor(() => expect(view.location.href).toBe('blob:x'));
      expect(api.previewCertificate).toHaveBeenCalledWith('c1', 'a1');
      window.open = jest.fn(() => null);
      await press(user);
      await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(pdf, 'Birincilik.pdf'));
    });

    it('closes the tab and says why when there is none', async () => {
      const view = { location: { href: '' }, opener: window, close: jest.fn() };
      window.open = jest.fn(() => view as unknown as Window);
      api.previewCertificate.mockRejectedValue(refused(403));
      const { user } = show();
      await press(user);
      expect(await screen.findByRole('alert')).toHaveTextContent(/^Birincilik: /);
      expect(view.close).toHaveBeenCalled();
    });
  });
});
