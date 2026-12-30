import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import NewAnnouncementPage from '@/app/(authorized)/(panel)/announcements/new/page';
import NewsRecordPage from '@/app/(authorized)/(panel)/news/[id]/page';
import NewNewsPage from '@/app/(authorized)/(panel)/news/new/page';
import { AUTOSAVE_DELAY_MS } from '@/components/news/NewsEditor';
import { ProblemError } from '@/lib/api/core';
import { mediaApi } from '@/lib/api/media';
import { newsApi, type NewsCapabilities, type NewsVersion, type NewsView } from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';

const ID = '11111111-2222-3333-4444-555555555555';
const replace = jest.fn();
let params: { id: string } = { id: ID };
let capabilities: CapabilitiesState;
let userId = 'leader';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: jest.fn() }),
  useParams: () => params,
  usePathname: () => `/news/${params.id}`,
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: userId, groups: [], roles: [] } }),
}));
jest.mock('@/lib/capabilities-context', () => ({
  useCapabilities: () => capabilities,
}));
jest.mock('@/lib/api/news', () => ({
  ...jest.requireActual('@/lib/api/news'),
  newsApi: {
    list: jest.fn(),
    get: jest.fn(),
    create: jest.fn(),
    patchDraft: jest.fn(),
    preview: jest.fn(),
    submit: jest.fn(),
    withdraw: jest.fn(),
    forward: jest.fn(),
    leaderReturn: jest.fn(),
    leaderReject: jest.fn(),
    approve: jest.fn(),
    return: jest.fn(),
    reject: jest.fn(),
    unpublish: jest.fn(),
    trash: jest.fn(),
    restrict: jest.fn(),
    archive: jest.fn(),
    unarchive: jest.fn(),
    diff: jest.fn(),
    emailCount: jest.fn(),
    emailTest: jest.fn(),
    removeMedia: jest.fn(),
    featured: jest.fn(),
    surfaces: jest.fn(),
  },
}));
jest.mock('@/lib/api/media', () => ({
  mediaApi: { upload: jest.fn(), get: jest.fn(), list: jest.fn() },
}));
jest.mock('@/components/news/use-news-options', () => ({
  useNewsOptions: () => ({
    events: [
      {
        id: 'e1',
        name: 'Hackathon',
        status: 'published',
        seasonId: 's1',
        formUrl: 'https://forms.example/hackathon',
        startDate: '2026-12-10T09:00:00Z',
      },
    ],
    seasons: [{ id: 's1', name: '2026-2027' }],
    teams: [{ id: 'g-web', code: 'WEBLAB', label: 'WEBLAB' }],
  }),
}));
// Tiptap has its own test; here the body is a plain box writing HTML
jest.mock('@/components/news/RichTextEditor', () => ({
  RichTextEditor: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: string;
    onChange: (html: string) => void;
  }) => (
    <textarea
      aria-label={label}
      value={value}
      onChange={(event) => {
        const text = event.target.value.replace(/<\/?p>/g, '');
        onChange(text ? `<p>${text}</p>` : '');
      }}
    />
  ),
  RichTextView: ({ html }: { html: string }) => <div data-testid="preview-body">{html}</div>,
}));

const AIRLAB = {
  id: 'g-airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'Yapay Zekâ' },
};
const SURFACES = [
  { key: 'ana-site', name: 'Ana site' },
  { key: 'uygulama', name: 'SkyApp' },
];

function caps(over: Partial<NewsCapabilities> = {}): CapabilitiesState {
  return {
    status: 'ready',
    data: {
      news: {
        mode: 'on',
        writableTeams: [{ ...AIRLAB, basis: 'leader' }],
        reviewTeams: [AIRLAB],
        canApprove: false,
        canManage: false,
        canReadAll: false,
        surfaces: SURFACES,
        ...over,
      },
    },
  };
}

function version(over: Partial<NewsVersion> = {}): NewsVersion {
  return {
    id: 'v1',
    newsId: ID,
    number: 1,
    state: 'draft',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    title: 'Hackathon sonuçları',
    summary: 'Kazananlar belli oldu',
    body: '<p>Metin</p>',
    bodyImages: [],
    cover: null,
    gallery: [],
    attachments: [],
    links: [],
    cta: null,
    eventId: null,
    seasonId: null,
    formUrl: null,
    relatedTeamIds: [],
    tags: [],
    surfaces: ['ana-site'],
    publishAt: null,
    expiresAt: null,
    featuredUntil: null,
    seo: null,
    credits: '',
    changeNote: '',
    ...over,
  };
}

function record(over: Partial<NewsView> = {}): NewsView {
  return {
    id: ID,
    kind: 'haber',
    ownerTeamId: AIRLAB.id,
    ownerTeam: AIRLAB,
    slug: null,
    source: 'panel',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    revision: 4,
    draft: version(),
    pending: null,
    live: null,
    inscribed: { state: 'none' },
    state: 'draft',
    publication: 'none',
    can: { read: true, write: true, submit: true, trash: true },
    ...over,
  };
}

async function rest() {
  await act(async () => {
    jest.advanceTimersByTime(AUTOSAVE_DELAY_MS + 50);
  });
}

function typist() {
  return userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
}

beforeAll(() => {
  // jsdom has no PointerEvent; base-ui's checkbox makes one on a click
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  params = { id: ID };
  userId = 'leader';
  capabilities = caps();
  (newsApi.get as jest.Mock).mockResolvedValue(record());
  (newsApi.patchDraft as jest.Mock).mockImplementation(async (_id, revision) =>
    record({ revision: revision + 1 }),
  );
  (mediaApi.get as jest.Mock).mockRejectedValue(new Error('not needed'));
});

afterEach(() => {
  jest.useRealTimers();
});

describe('Instagram için hazırla', () => {
  const name = 'Instagram için hazırla';
  it('is there for a live record alone', async () => {
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({ live: version({ state: 'live' }), draft: null, publication: 'live' }),
    );
    const { unmount } = render(<NewsRecordPage />);
    expect(await screen.findByRole('button', { name })).toBeInTheDocument();
    unmount();
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({ live: version({ state: 'live' }), draft: null, publication: 'expired' }),
    );
    render(<NewsRecordPage />);
    await screen.findByRole('button', { name: 'Çöpe at' });
    expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
  });
});

describe('A new haber', () => {
  it('a member: the first save creates the draft for their Team, then it goes to the Leaders', async () => {
    const user = typist();
    capabilities = caps({ writableTeams: [{ ...AIRLAB, basis: 'member' }], reviewTeams: [] });
    const created = record({ revision: 1, draft: version({ surfaces: ['ana-site', 'uygulama'] }) });
    (newsApi.create as jest.Mock).mockResolvedValue(created);
    (newsApi.submit as jest.Mock).mockResolvedValue(
      record({ revision: 2, draft: null, pending: version({ state: 'leader_review' }) }),
    );
    render(<NewNewsPage />);
    expect(screen.getByText('Başlık yazınca kaydedilir.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Başlık'), 'Hackathon sonuçları');
    await user.type(screen.getByLabelText('Özet'), 'Kazananlar belli oldu');
    await user.type(screen.getByLabelText('İçerik'), 'Metin');
    await rest();
    await waitFor(() => expect(newsApi.create).toHaveBeenCalledTimes(1));
    const body = (newsApi.create as jest.Mock).mock.calls[0][0];
    expect(body).toMatchObject({
      kind: 'haber',
      ownerTeamId: AIRLAB.id,
      title: 'Hackathon sonuçları',
      summary: 'Kazananlar belli oldu',
      body: '<p>Metin</p>',
    });
    // The surfaces are core's default; the form shows what core chose
    expect(body).not.toHaveProperty('surfaces');
    expect(await screen.findByRole('checkbox', { name: 'SkyApp' })).toBeChecked();
    // The record has its own address now, without opening the page again
    expect(window.location.pathname).toBe(`/news/${ID}`);
    await user.click(screen.getByRole('button', { name: 'Lidere sun' }));
    await waitFor(() => expect(newsApi.submit).toHaveBeenCalledWith(ID, 1));
    expect(newsApi.patchDraft).not.toHaveBeenCalled();
    expect(await screen.findByText('Lidere sunuldu')).toBeInTheDocument();
  });

  it('a duyuru leaves its end to core and offers the club to YK', async () => {
    capabilities = caps({ canManage: true, canApprove: true, canReadAll: true });
    render(<NewAnnouncementPage />);
    expect(screen.getByRole('heading', { name: 'Yeni duyuru' })).toBeInTheDocument();
    // A new record is the club's for YK, the Team's for its Leader
    expect(screen.getByRole('combobox', { name: 'Ekip' })).toHaveValue('');
    expect(screen.getByRole('option', { name: 'SKY LAB (kulüp)' })).toBeInTheDocument();
    expect(screen.getByText('Boşsa yayından 30 gün sonra.')).toBeInTheDocument();
    // featuredUntil is YK's
    expect(screen.getByText('Öne çıkarma bitişi')).toBeInTheDocument();
  });

  it('keeps out one who writes for no Team', () => {
    capabilities = caps({ writableTeams: [], reviewTeams: [], canReadAll: true });
    render(<NewNewsPage />);
    expect(screen.queryByLabelText('Başlık')).not.toBeInTheDocument();
  });
});

describe('A Leader’s draft', () => {
  it('saves only what changed, naming the revision it read, then goes to YK', async () => {
    const user = typist();
    (newsApi.submit as jest.Mock).mockResolvedValue(
      record({ revision: 6, draft: null, pending: version({ state: 'in_review' }) }),
    );
    render(<NewsRecordPage />);
    const summary = await screen.findByLabelText('Özet');
    // Opening it changes nothing: nothing is written
    await rest();
    expect(newsApi.patchDraft).not.toHaveBeenCalled();
    await user.clear(summary);
    await user.type(summary, 'Yeni özet');
    await user.click(screen.getByRole('checkbox', { name: 'SkyApp' }));
    await rest();
    await waitFor(() =>
      expect(newsApi.patchDraft).toHaveBeenCalledWith(ID, 4, {
        summary: 'Yeni özet',
        surfaces: ['ana-site', 'uygulama'],
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Onaya sun' }));
    await waitFor(() => expect(newsApi.submit).toHaveBeenCalledWith(ID, 5));
    expect(await screen.findByText('Onaya sunuldu')).toBeInTheDocument();
  });

  it('only offers the surfaces core lets the person target', async () => {
    render(<NewsRecordPage />);
    await screen.findByLabelText('Özet');
    const surfaces = screen.getByRole('group', { name: 'Yayın yeri' });
    expect(
      within(surfaces)
        .getAllByRole('checkbox')
        .map((box) => box.getAttribute('aria-label') ?? box.textContent),
    ).toHaveLength(2);
    expect(within(surfaces).queryByText('ARTLAB')).not.toBeInTheDocument();
  });

  it('stops at a change made elsewhere (412) and opens the record again on Yenile', async () => {
    const user = typist();
    (newsApi.patchDraft as jest.Mock).mockRejectedValueOnce(
      new ProblemError(412, 'Precondition Failed', { code: 'news_version_conflict' }),
    );
    render(<NewsRecordPage />);
    await user.type(await screen.findByLabelText('Başlık'), '!');
    await rest();
    // Said in the notice and beside the save state
    expect(
      await screen.findAllByText('Bu kayıt başka bir yerde değişti. Yenileyip devam et.'),
    ).not.toHaveLength(0);
    // No later save goes over the other change
    await user.type(screen.getByLabelText('Başlık'), '?');
    await rest();
    expect(newsApi.patchDraft).toHaveBeenCalledTimes(1);
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({ revision: 9, draft: version({ title: 'Başka biri yazdı' }) }),
    );
    await user.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(await screen.findByDisplayValue('Başka biri yazdı')).toBeInTheDocument();
  });

  it('says what keeps the draft from being sent, and core’s refusal in Turkish', async () => {
    const user = typist();
    (newsApi.get as jest.Mock).mockResolvedValue(record({ draft: version({ summary: '' }) }));
    render(<NewsRecordPage />);
    await screen.findByLabelText('Özet');
    await user.click(screen.getByRole('button', { name: 'Onaya sun' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Özet yaz.');
    expect(newsApi.submit).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Özet'), 'Var');
    (newsApi.submit as jest.Mock).mockRejectedValueOnce(
      new ProblemError(422, 'Unprocessable', {
        code: 'news_alt_required',
        fields: { field: 'cover.alt' },
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Onaya sun' }));
    expect(await screen.findByText('Kapak görselinin açıklamasını yaz.')).toBeInTheDocument();
  });

  it('a published record asks for a change note and takes it off the sites on request', async () => {
    const user = typist();
    const live = version({ id: 'v1', state: 'live' });
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({
        draft: null,
        live,
        state: 'live',
        publication: 'live',
        can: { read: true, write: true, unpublish: true, restrict: true },
      }),
    );
    (newsApi.unpublish as jest.Mock).mockResolvedValue(record());
    render(<NewsRecordPage />);
    expect(await screen.findByLabelText('Değişiklik notu')).toBeInTheDocument();
    expect(screen.getByText('Yayında')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Yayından kaldır' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Sitelerden ve uygulamadan kalkar.');
    await user.click(within(dialog).getByRole('button', { name: 'Yayından kaldır' }));
    await waitFor(() => expect(newsApi.unpublish).toHaveBeenCalledWith(ID, undefined));
  });
});

describe('YK’s decision', () => {
  const waiting = () =>
    record({
      draft: null,
      pending: version({
        id: 'v2',
        number: 2,
        state: 'in_review',
        submittedBy: 'yk',
        submittedAt: '2026-12-03T10:00:00Z',
      }),
      state: 'in_review',
      pendingState: 'in_review',
      can: { read: true, write: true, decide: true, withdraw: true, approve: true },
    });

  it('approves the version waiting, its own included, naming it', async () => {
    const user = typist();
    userId = 'yk';
    capabilities = caps({ canApprove: true, canManage: true, canReadAll: true });
    (newsApi.get as jest.Mock).mockResolvedValue(waiting());
    (newsApi.approve as jest.Mock).mockResolvedValue(record());
    render(<NewsRecordPage />);
    const panel = await screen.findByRole('region', { name: 'Karar' });
    expect(panel).toHaveTextContent('Kendi onayın olarak kaydedilecek.');
    await user.click(within(panel).getByRole('button', { name: 'Onayla' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Onaylanınca hemen yayımlanır.');
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(newsApi.approve).toHaveBeenCalledWith(ID, { versionId: 'v2' }));
  });

  it('approves with YK’s terms: fewer surfaces, a featuring, as the approval’s body', async () => {
    const user = typist();
    capabilities = caps({ canApprove: true, canManage: true, canReadAll: true });
    const ask = waiting();
    (newsApi.get as jest.Mock).mockResolvedValue({
      ...ask,
      pending: { ...ask.pending, surfaces: ['ana-site', 'uygulama'] },
    });
    (newsApi.approve as jest.Mock).mockResolvedValue(record());
    render(<NewsRecordPage />);
    const panel = await screen.findByRole('region', { name: 'Karar' });
    await user.click(within(panel).getByRole('button', { name: 'Onayla' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('checkbox', { name: 'SkyApp' }));
    await user.type(within(dialog).getByLabelText('Öne çıkarma bitişi'), '10.12.2026 18:00');
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    await waitFor(() =>
      expect(newsApi.approve).toHaveBeenCalledWith(ID, {
        versionId: 'v2',
        surfaces: ['ana-site'],
        featuredUntil: new Date('2026-12-10T18:00+03:00').toISOString(),
      }),
    );
  });

  it('keeps an approval on some surface', async () => {
    const user = typist();
    capabilities = caps({ canApprove: true, canManage: true, canReadAll: true });
    (newsApi.get as jest.Mock).mockResolvedValue(waiting());
    render(<NewsRecordPage />);
    const panel = await screen.findByRole('region', { name: 'Karar' });
    await user.click(within(panel).getByRole('button', { name: 'Onayla' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Ana site' }));
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'En az bir yayın yeri bırak.',
    );
    expect(newsApi.approve).not.toHaveBeenCalled();
  });

  it('locks the form while the version waits for the approver: it is read, and nothing is written', async () => {
    capabilities = caps({ canApprove: true, canManage: true, canReadAll: true });
    (newsApi.get as jest.Mock).mockResolvedValue(waiting());
    render(<NewsRecordPage />);
    expect(await screen.findByRole('article', { name: 'Önizleme' })).toHaveTextContent(
      'Hackathon sonuçları',
    );
    expect(screen.queryByLabelText('Başlık')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Onaya sun' })).not.toBeInTheDocument();
    await rest();
    expect(newsApi.patchDraft).not.toHaveBeenCalled();
  });

  it('asks for a reason to return, and reloads when the version changed meanwhile', async () => {
    const user = typist();
    capabilities = caps({ canApprove: true, canManage: true, canReadAll: true });
    (newsApi.get as jest.Mock).mockResolvedValue(waiting());
    (newsApi.return as jest.Mock).mockRejectedValueOnce(
      new ProblemError(409, 'Conflict', { code: 'news_version_changed' }),
    );
    render(<NewsRecordPage />);
    const panel = await screen.findByRole('region', { name: 'Karar' });
    await user.click(within(panel).getByRole('button', { name: 'Geri gönder' }));
    let dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Geri gönder' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Gerekçe yaz.');
    expect(newsApi.return).not.toHaveBeenCalled();
    dialog = screen.getByRole('alertdialog');
    await user.type(within(dialog).getByLabelText('Gerekçe'), 'Görseli değiştir');
    await user.click(within(dialog).getByRole('button', { name: 'Geri gönder' }));
    await waitFor(() => expect(newsApi.return).toHaveBeenCalledWith(ID, 'v2', 'Görseli değiştir'));
    expect(
      await screen.findByText('Bekleyen sürüm değişti. Güncel hâli yüklendi; yeniden bak.'),
    ).toBeInTheDocument();
    expect(newsApi.get).toHaveBeenCalledTimes(2);
  });

  it('a Leader forwards a member’s version to YK', async () => {
    const user = typist();
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({
        draft: null,
        pending: version({ id: 'v3', state: 'leader_review', submittedBy: 'member' }),
        pendingState: 'leader_review',
        can: { read: true, write: true, forward: true, leaderReview: true },
      }),
    );
    (newsApi.forward as jest.Mock).mockResolvedValue(record());
    render(<NewsRecordPage />);
    const panel = await screen.findByRole('region', { name: 'Karar' });
    expect(panel).toHaveTextContent('Ön onayını bekliyor');
    await user.click(within(panel).getByRole('button', { name: "YK'ya ilet" }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: "YK'ya ilet" }));
    await waitFor(() => expect(newsApi.forward).toHaveBeenCalledWith(ID, 'v3', undefined));
  });

  it('DK reads the record and decides nothing', async () => {
    capabilities = caps({ writableTeams: [], reviewTeams: [], canReadAll: true });
    (newsApi.get as jest.Mock).mockResolvedValue(record({ can: { read: true } }));
    render(<NewsRecordPage />);
    expect(await screen.findByRole('article', { name: 'Önizleme' })).toHaveTextContent(
      'Hackathon sonuçları',
    );
    expect(screen.queryByLabelText('Başlık')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Karar' })).not.toBeInTheDocument();
  });
});

describe('Old addresses', () => {
  it('opens an imported record by its slug under its own id', async () => {
    params = { id: 'bahar-senligi' };
    capabilities = caps({ canReadAll: true, canManage: true });
    (newsApi.list as jest.Mock).mockResolvedValue({
      items: [
        { id: ID, kind: 'haber', slug: 'bahar-senligi', title: 'Bahar şenliği', updatedAt: '' },
      ],
      nextCursor: null,
    });
    render(<NewsRecordPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/news/${ID}`));
    expect(newsApi.get).not.toHaveBeenCalled();
  });

  it('finds an old slug among both kinds, a duyuru under its own tab', async () => {
    params = { id: 'kayitlar-acildi' };
    capabilities = caps({ canReadAll: true, canManage: true });
    (newsApi.list as jest.Mock).mockResolvedValue({
      items: [{ id: ID, kind: 'duyuru', slug: 'kayitlar-acildi', title: 'Kayıt', updatedAt: '' }],
      nextCursor: null,
    });
    render(<NewsRecordPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/announcements/${ID}`));
    expect(newsApi.list).toHaveBeenCalledWith(expect.not.objectContaining({ kind: 'haber' }));
  });

  it('sends a duyuru opened under Haberler to its own tab', async () => {
    (newsApi.get as jest.Mock).mockResolvedValue(record({ kind: 'duyuru' }));
    render(<NewsRecordPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/announcements/${ID}`));
  });
});

describe('Writes', () => {
  it('opening a published record writes nothing; it shows YK’s terms and no old change note', async () => {
    const live = version({
      state: 'live',
      approval: 'approved',
      surfaces: ['ana-site', 'uygulama'],
      approvedSurfaces: ['ana-site'],
      changeNote: 'Tarih düzeltildi',
    });
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({
        draft: null,
        live,
        state: 'live',
        publication: 'live',
        can: { read: true, write: true },
      }),
    );
    render(<NewsRecordPage />);
    expect(await screen.findByLabelText('Değişiklik notu')).toHaveValue('');
    expect(screen.getByRole('checkbox', { name: 'Ana site' })).toBeChecked();
    // YK took SkyApp off at the approval: an edit does not put it back
    expect(screen.getByRole('checkbox', { name: 'SkyApp' })).not.toBeChecked();
    await rest();
    await rest();
    expect(newsApi.patchDraft).not.toHaveBeenCalled();
    expect(newsApi.create).not.toHaveBeenCalled();
  });

  it('waits for the save on its way, then saves what came after with the revision it answered', async () => {
    const user = typist();
    let answer: (view: NewsView) => void = () => undefined;
    (newsApi.patchDraft as jest.Mock).mockImplementationOnce(
      () =>
        new Promise<NewsView>((resolve) => {
          answer = resolve;
        }),
    );
    render(<NewsRecordPage />);
    const title = await screen.findByLabelText('Başlık');
    await user.type(title, '!');
    await rest();
    expect(newsApi.patchDraft).toHaveBeenCalledTimes(1);
    await user.type(title, '?');
    await rest();
    // The second write waits: it would name a revision the first one is about to replace
    expect(newsApi.patchDraft).toHaveBeenCalledTimes(1);
    await act(async () => answer(record({ revision: 5 })));
    await rest();
    await waitFor(() => expect(newsApi.patchDraft).toHaveBeenCalledTimes(2));
    expect((newsApi.patchDraft as jest.Mock).mock.calls[1]).toEqual([
      ID,
      5,
      { title: 'Hackathon sonuçları!?' },
    ]);
  });

  it('throws away a record only after the save on its way, naming the revision that save answered', async () => {
    const user = typist();
    let answer: (view: NewsView) => void = () => undefined;
    (newsApi.patchDraft as jest.Mock).mockImplementationOnce(
      () =>
        new Promise<NewsView>((resolve) => {
          answer = resolve;
        }),
    );
    (newsApi.trash as jest.Mock).mockResolvedValue(record());
    render(<NewsRecordPage />);
    await user.type(await screen.findByLabelText('Başlık'), '!');
    await rest();
    await user.click(screen.getByRole('button', { name: 'Çöpe at' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Çöpe at' }));
    expect(newsApi.trash).not.toHaveBeenCalled();
    await act(async () => answer(record({ revision: 5 })));
    await waitFor(() => expect(newsApi.trash).toHaveBeenCalledWith(ID, 5));
  });

  it('says a narrowing of the live record went out at once', async () => {
    const user = typist();
    const live = version({ id: 'v1', state: 'live', approval: 'approved' });
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({
        draft: version({
          id: 'v2',
          number: 2,
          changeNote: 'SkyApp çıkarıldı',
          surfaces: ['ana-site'],
        }),
        live,
        publication: 'live',
        can: { read: true, write: true, submit: true, restrict: true },
      }),
    );
    (newsApi.submit as jest.Mock).mockResolvedValue(
      record({
        draft: null,
        pending: null,
        live: version({ id: 'v2', state: 'live', approval: 'restricted' }),
      }),
    );
    render(<NewsRecordPage />);
    expect(await screen.findByText(/onaysız hemen yayına girer/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Onaya sun' }));
    expect(await screen.findByText('Yayına girdi')).toBeInTheDocument();
  });

  it('does not open the editor anew when core’s answer is read again', async () => {
    const user = typist();
    const { rerender } = render(<NewsRecordPage />);
    await user.type(await screen.findByLabelText('Özet'), ' yazılıyor');
    // The same answer, read again on return to the tab: a new object
    capabilities = caps();
    rerender(<NewsRecordPage />);
    expect(screen.getByLabelText('Özet')).toHaveValue('Kazananlar belli oldu yazılıyor');
    expect(newsApi.get).toHaveBeenCalledTimes(1);
  });

  it('saves what was just typed before taking the version back, never drops it', async () => {
    const user = typist();
    const order: string[] = [];
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({
        pending: version({ id: 'v2', number: 2, state: 'in_review', submittedBy: 'leader' }),
        pendingState: 'in_review',
        can: { read: true, write: true, submit: true, withdraw: true },
      }),
    );
    (newsApi.patchDraft as jest.Mock).mockImplementation(async (_id, revision) => {
      order.push(`patch ${revision}`);
      return record({ revision: revision + 1 });
    });
    (newsApi.withdraw as jest.Mock).mockImplementation(async () => {
      order.push('withdraw');
      return record();
    });
    render(<NewsRecordPage />);
    await user.type(await screen.findByLabelText('Başlık'), '!');
    // Within the autosave's wait
    await user.click(screen.getByRole('button', { name: 'Geri çek' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Geri çek' }));
    await waitFor(() => expect(order).toEqual(['patch 4', 'withdraw']));
    expect((newsApi.patchDraft as jest.Mock).mock.calls[0][2]).toEqual({
      title: 'Hackathon sonuçları!',
    });
  });
});

describe('Narrowing, the archive and the change against the live version (ticket 15)', () => {
  const liveRecord = (over: Partial<NewsView> = {}) =>
    record({
      draft: null,
      live: version({
        id: 'v1',
        state: 'live',
        approval: 'approved',
        surfaces: ['ana-site', 'uygulama'],
        approvedSurfaces: ['ana-site', 'uygulama'],
        expiresAt: '2026-12-20T10:00:00Z',
      }),
      state: 'live',
      publication: 'live',
      can: { read: true, write: true, unpublish: true, restrict: true },
      ...over,
    });

  it('a Leader narrows the live record at once: one surface off', async () => {
    const user = typist();
    (newsApi.get as jest.Mock).mockResolvedValue(liveRecord());
    (newsApi.restrict as jest.Mock).mockResolvedValue(liveRecord());
    render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'Kısıtla' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('onay beklemeden yayına girer');
    await user.click(within(dialog).getByRole('checkbox', { name: 'SkyApp' }));
    await user.click(within(dialog).getByRole('button', { name: 'Kısıtla' }));
    await waitFor(() =>
      expect(newsApi.restrict).toHaveBeenCalledWith(ID, { surfaces: ['ana-site'] }),
    );
    expect(await screen.findByText('Kısıtlandı')).toBeInTheDocument();
  });

  it('asks for a change, and keeps the record on some surface', async () => {
    const user = typist();
    (newsApi.get as jest.Mock).mockResolvedValue(liveRecord());
    render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'Kısıtla' }));
    let dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Kısıtla' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Bir değişiklik seç.');
    dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('checkbox', { name: 'SkyApp' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Ana site' }));
    await user.click(within(dialog).getByRole('button', { name: 'Kısıtla' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'En az bir yayın yeri bırak; tamamen kaldırmak için Yayından kaldır.',
    );
    expect(newsApi.restrict).not.toHaveBeenCalled();
  });

  it('offers no narrowing to who may not, nor on a record off the sites', async () => {
    (newsApi.get as jest.Mock).mockResolvedValue(
      liveRecord({ publication: 'expired', can: { read: true, write: true, restrict: true } }),
    );
    render(<NewsRecordPage />);
    await screen.findByLabelText('Değişiklik notu');
    expect(screen.queryByRole('button', { name: 'Kısıtla' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Yayından kaldır' })).not.toBeInTheDocument();
  });

  it('YK archives a record, and brings an archived one back', async () => {
    const user = typist();
    capabilities = caps({ canApprove: true, canManage: true, canReadAll: true });
    (newsApi.get as jest.Mock).mockResolvedValue(
      liveRecord({ can: { read: true, write: true, archive: true, restrict: true } }),
    );
    (newsApi.archive as jest.Mock).mockResolvedValue(liveRecord());
    const view = render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'Arşivle' }));
    let dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Arşivle' }));
    await waitFor(() => expect(newsApi.archive).toHaveBeenCalledWith(ID, undefined));
    view.unmount();

    (newsApi.get as jest.Mock).mockResolvedValue(
      liveRecord({
        publication: 'archived',
        archivedAt: '2026-12-05T10:00:00Z',
        can: { read: true, unarchive: true },
      }),
    );
    (newsApi.unarchive as jest.Mock).mockResolvedValue(liveRecord());
    render(<NewsRecordPage />);
    expect(screen.queryByRole('button', { name: 'Arşivle' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Arşivden çıkar' }));
    dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('YK onaylar');
    await user.click(within(dialog).getByRole('button', { name: 'Arşivden çıkar' }));
    await waitFor(() => expect(newsApi.unarchive).toHaveBeenCalledWith(ID, undefined));
  });

  it('names who sent the version and who forwarded it, and shows its change against the live one', async () => {
    const user = typist();
    capabilities = caps({ canApprove: true, canManage: true, canReadAll: true });
    (newsApi.get as jest.Mock).mockResolvedValue(
      liveRecord({
        pending: version({
          id: 'v2',
          number: 2,
          state: 'in_review',
          title: 'Hackathon sonuçları (güncel)',
          submittedBy: 'member',
          submittedAt: '2026-12-03T10:00:00Z',
          leaderReviewedBy: 'leader',
          leaderReviewedAt: '2026-12-03T12:00:00Z',
        }),
        pendingState: 'in_review',
        can: { read: true, write: true, decide: true, approve: true },
        people: { member: { displayName: 'Ece Üye' }, leader: { displayName: 'Lale Lider' } },
      }),
    );
    (newsApi.diff as jest.Mock).mockResolvedValue({
      from: 1,
      to: 2,
      changes: [
        { field: 'title', from: 'Hackathon sonuçları', to: 'Hackathon sonuçları (güncel)' },
      ],
      classification: { restrictive: [], expansive: ['title'] },
    });
    render(<NewsRecordPage />);
    const panel = await screen.findByRole('region', { name: 'Karar' });
    expect(panel).toHaveTextContent('Gönderen: Ece Üye · Ön onay: Lale Lider');
    await user.click(within(panel).getByRole('button', { name: 'Yayındakiyle farkı' }));
    await waitFor(() => expect(newsApi.diff).toHaveBeenCalledWith(ID, 1, 2));
    const table = await within(panel).findByRole('table');
    expect(table).toHaveTextContent('Başlık');
    expect(table).toHaveTextContent('Hackathon sonuçları (güncel)');
    expect(panel).toHaveTextContent('YK onayı gerektiren değişiklik: Başlık.');
  });
});

describe('Review fixes (ticket 15)', () => {
  it('YK writes a new record for any Team, not only the club', async () => {
    const user = typist();
    capabilities = caps({
      writableTeams: [],
      reviewTeams: [],
      canManage: true,
      canApprove: true,
      canReadAll: true,
    });
    (newsApi.create as jest.Mock).mockResolvedValue(record({ revision: 1 }));
    render(<NewNewsPage />);
    const team = screen.getByRole('combobox', { name: 'Ekip' });
    expect(within(team).getByRole('option', { name: 'SKY LAB (kulüp)' })).toBeInTheDocument();
    await user.selectOptions(team, 'WEBLAB');
    await user.type(screen.getByLabelText('Başlık'), 'Web atölyesi');
    await rest();
    await waitFor(() => expect(newsApi.create).toHaveBeenCalledTimes(1));
    expect((newsApi.create as jest.Mock).mock.calls[0][0]).toMatchObject({ ownerTeamId: 'g-web' });
  });

  it('says how to publish again a record taken off the sites', async () => {
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({
        draft: null,
        live: version({ state: 'live', approval: 'approved' }),
        state: 'live',
        publication: 'unpublished',
        unpublishedAt: '2026-12-04T10:00:00Z',
        can: { read: true, write: true },
      }),
    );
    render(<NewsRecordPage />);
    expect(
      await screen.findByText('Yeniden yayımlamak için değişiklik notu yaz, sonra onaya sun.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Sitelerde değil\. Gönderince onaya gider/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Onaya sun' })).toBeDisabled();
  });

  it('a member reads their own record after the Team keeps News to its Leaders again', async () => {
    capabilities = caps({ writableTeams: [], reviewTeams: [] });
    (newsApi.get as jest.Mock).mockResolvedValue(record({ can: { read: true } }));
    render(<NewsRecordPage />);
    expect(await screen.findByRole('article', { name: 'Önizleme' })).toHaveTextContent(
      'Hackathon sonuçları',
    );
  });

  it('opens the record anew when it was taken off meanwhile', async () => {
    const user = typist();
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({
        draft: null,
        live: version({ state: 'live', approval: 'approved' }),
        state: 'live',
        publication: 'live',
        can: { read: true, write: true, unpublish: true },
      }),
    );
    (newsApi.unpublish as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'Conflict', { code: 'news_not_published' }),
    );
    render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'Yayından kaldır' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Yayından kaldır' }));
    expect(await screen.findByText('Kayıt yayında değil.')).toBeInTheDocument();
    expect(newsApi.get).toHaveBeenCalledTimes(2);
  });
});

describe('Görseli kaldır and the featuring count (core #582)', () => {
  const withImages = (can: NewsView['can']) =>
    record({
      draft: null,
      live: version({
        id: 'v1',
        state: 'live',
        approval: 'approved',
        cover: { mediaId: 'm-cover', alt: 'Takım' },
        gallery: [{ mediaId: 'm-photo', alt: 'Salon' }],
        approvedSurfaces: ['ana-site'],
      }),
      state: 'live',
      publication: 'live',
      can,
    });

  it('YK takes an image off the record: it is chosen, the reason goes with it', async () => {
    const user = typist();
    capabilities = caps({ canApprove: true, canManage: true, canReadAll: true });
    (newsApi.get as jest.Mock).mockResolvedValue(
      withImages({ read: true, write: true, restrict: true, removeMedia: true }),
    );
    (newsApi.removeMedia as jest.Mock).mockResolvedValue(record());
    render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'Görseli kaldır' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('7 gün içinde silinir');
    expect(within(dialog).getAllByRole('radio')).toHaveLength(2);
    await user.click(within(dialog).getByRole('button', { name: 'Görseli kaldır' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Kaldırılacak görseli seç.');
    await user.click(within(dialog).getByRole('radio', { name: 'Galeri' }));
    await user.type(within(dialog).getByLabelText('Gerekçe (isteğe bağlı)'), 'izin yok');
    await user.click(within(dialog).getByRole('button', { name: 'Görseli kaldır' }));
    await waitFor(() =>
      expect(newsApi.removeMedia).toHaveBeenCalledWith(ID, 'm-photo', 'izin yok'),
    );
    expect(await screen.findByText('Görsel kaldırıldı')).toBeInTheDocument();
  });

  it('offers it to no one core does not let, nor on a record without images', async () => {
    (newsApi.get as jest.Mock).mockResolvedValue(
      withImages({ read: true, write: true, restrict: true }),
    );
    const view = render(<NewsRecordPage />);
    await screen.findByRole('button', { name: 'Kısıtla' });
    expect(screen.queryByRole('button', { name: 'Görseli kaldır' })).not.toBeInTheDocument();
    view.unmount();
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({ can: { read: true, removeMedia: true } }),
    );
    render(<NewsRecordPage />);
    await screen.findAllByText('Hackathon sonuçları');
    expect(screen.queryByRole('button', { name: 'Görseli kaldır' })).not.toBeInTheDocument();
  });

  it("lists an older version's image from core's list, and opens the record anew when it went meanwhile", async () => {
    const user = typist();
    capabilities = caps({ canApprove: true, canManage: true, canReadAll: true });
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({
        draft: null,
        live: version({ state: 'live', approval: 'approved' }),
        state: 'live',
        publication: 'live',
        can: { read: true, write: true, removeMedia: true },
        media: [
          { mediaId: 'm-old', roles: ['gallery'] },
          { mediaId: 'm-file', roles: ['attachment'] },
        ],
      }),
    );
    (newsApi.removeMedia as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'Conflict', { code: 'news_media_removed' }),
    );
    render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'Görseli kaldır' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getAllByRole('radio')).toHaveLength(1);
    await user.click(within(dialog).getByRole('radio', { name: 'Galeri' }));
    await user.click(within(dialog).getByRole('button', { name: 'Görseli kaldır' }));
    expect(
      await screen.findByText('Bu görsel zaten kaldırılmış. Güncel hâli yüklendi.'),
    ).toBeInTheDocument();
    expect(newsApi.get).toHaveBeenCalledTimes(2);
  });

  it("YK's approval says how many of the five are featured, this record left out", async () => {
    const user = typist();
    capabilities = caps({ canApprove: true, canManage: true, canReadAll: true });
    (newsApi.featured as jest.Mock).mockResolvedValue({
      limit: 5,
      items: [
        {
          id: 'a',
          kind: 'haber',
          title: 'A',
          featuredUntil: '2026-12-10T10:00:00Z',
          publication: 'live',
        },
        {
          id: 'b',
          kind: 'duyuru',
          title: 'B',
          featuredUntil: '2026-12-11T10:00:00Z',
          publication: 'scheduled',
        },
        {
          id: ID,
          kind: 'haber',
          title: 'Bu',
          featuredUntil: '2026-12-12T10:00:00Z',
          publication: 'live',
        },
      ],
    });
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({
        draft: null,
        pending: version({ id: 'v2', number: 2, state: 'in_review' }),
        state: 'in_review',
        pendingState: 'in_review',
        can: { read: true, write: true, decide: true, approve: true },
      }),
    );
    render(<NewsRecordPage />);
    const panel = await screen.findByRole('region', { name: 'Karar' });
    await user.click(within(panel).getByRole('button', { name: 'Onayla' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(await within(dialog).findByText("Öne çıkan: 5'ten 2'si dolu.")).toBeInTheDocument();
  });
});
