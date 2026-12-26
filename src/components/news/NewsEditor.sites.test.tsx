import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import NewsRecordPage from '@/app/(authorized)/(panel)/news/[id]/page';
import { ProblemError } from '@/lib/api/core';
import {
  newsApi,
  type NewsCapabilities,
  type NewsSiteRequest,
  type NewsSurfaceOutcome,
  type NewsSurfaceRequest,
  type NewsVersion,
  type NewsView,
} from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';

const ID = '11111111-2222-3333-4444-555555555555';
let capabilities: CapabilitiesState;

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  useParams: () => ({ id: '11111111-2222-3333-4444-555555555555' }),
  usePathname: () => '/news/11111111-2222-3333-4444-555555555555',
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me', groups: [], roles: [] } }),
}));
jest.mock('@/lib/capabilities-context', () => ({ useCapabilities: () => capabilities }));
jest.mock('@/lib/api/news', () => ({
  ...jest.requireActual('@/lib/api/news'),
  newsApi: {
    get: jest.fn(),
    patchDraft: jest.fn(),
    approve: jest.fn(),
    acceptForSite: jest.fn(),
    declineForSite: jest.fn(),
    events: jest.fn(),
    emailCount: jest.fn(),
    featured: jest.fn(),
    surfaces: jest.fn(),
  },
}));
jest.mock('@/lib/api/media', () => ({ mediaApi: { get: jest.fn() } }));
jest.mock('@/components/news/use-news-options', () => ({
  relatedTeamOptions: async () => [],
  useNewsOptions: () => ({ events: [], seasons: [], teams: [] }),
}));
jest.mock('@/components/news/RichTextEditor', () => ({
  RichTextEditor: ({ label }: { label: string }) => <textarea aria-label={label} />,
  RichTextView: ({ html }: { html: string }) => <div>{html}</div>,
}));

const AIRLAB = { id: 'g-airlab', code: 'AIRLAB', path: '/UYELER/ARGE/AIRLAB' };
const ANA = { key: 'ana-site', name: 'Ana site' };
const ARTLAB = { key: 'artlab', name: 'ARTLAB' };
const ARGE = { key: 'arge', name: 'AR-GE' };
const SKYDAYS = { key: 'skydays', name: 'SkyDays' };

function caps(over: Partial<NewsCapabilities> = {}): CapabilitiesState {
  return {
    status: 'ready',
    data: {
      news: {
        mode: 'on',
        writableTeams: [{ ...AIRLAB, basis: 'leader', surfaces: ['ana-site', 'artlab'] }],
        reviewTeams: [AIRLAB],
        canApprove: false,
        canManage: false,
        canReadAll: false,
        surfaces: [ANA, ARTLAB],
        requestableSurfaces: [ARTLAB, ARGE],
        sites: [],
        ...over,
      },
    },
  };
}
const yk = (over: Partial<NewsCapabilities> = {}) =>
  caps({
    writableTeams: [],
    reviewTeams: [],
    canApprove: true,
    canManage: true,
    canReadAll: true,
    surfaces: [ANA, ARTLAB, ARGE, SKYDAYS],
    requestableSurfaces: [],
    sites: [ARTLAB, ARGE, SKYDAYS],
    ...over,
  });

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
    draft: null,
    pending: null,
    live: null,
    inscribed: { state: 'none' },
    state: 'draft',
    publication: 'none',
    can: { read: true },
    people: { u1: { displayName: 'Lale Lider' } },
    ...over,
  };
}

const asked = (
  surface: string,
  state: NewsSurfaceRequest['state'],
  note?: string,
): NewsSurfaceRequest => ({
  surface,
  state,
  note,
  askedAt: '2026-12-20T09:00:00Z',
  ...(state === 'waiting' ? {} : { decidedBy: 'u1', decidedAt: '2026-12-21T09:00:00Z' }),
});

/** What core does with each surface: `own` are the owner Team's, `answers` whose the reader gives. */
function outcomes(
  pending: NewsVersion,
  { answers, own = [], closed = [] }: { answers: string[]; own?: string[]; closed?: string[] },
): NewsSurfaceOutcome[] {
  return (pending.surfaces ?? []).map((surface) => {
    const canAnswer = answers.includes(surface);
    const request = pending.surfaceRequests?.find((row) => row.surface === surface);
    if (request) {
      const drops = request.state !== 'accepted' || closed.includes(surface);
      return { surface, answer: request.state, drops, canAnswer };
    }
    if (surface === 'ana-site' || own.includes(surface))
      return { surface, answer: 'not_needed', drops: false, canAnswer };
    return { surface, answer: 'not_asked', drops: !closed.includes(surface), canAnswer };
  });
}

function waiting(
  over: Partial<NewsVersion> = {},
  can: NewsView['can'] = {},
  sites: Parameters<typeof outcomes>[1] = { answers: can?.approve ? ALL_SITES : [] },
): NewsView {
  const pending = version({
    state: 'in_review',
    surfaces: ['ana-site', 'artlab', 'arge', 'skydays'],
    surfaceRequests: [asked('artlab', 'waiting'), asked('arge', 'declined', 'Konu dışı')],
    ...over,
  });
  return record({
    pending: {
      ...pending,
      // Only while the version waits for YK
      ...(pending.state === 'in_review' ? { surfaceOutcomes: outcomes(pending, sites) } : {}),
    },
    state: 'in_review',
    pendingState: 'in_review',
    can: { read: true, ...can },
  });
}

const ALL_SITES = ['artlab', 'arge', 'skydays'];
const answered = (
  surface: string,
  state: NewsSiteRequest['state'],
  versionId = 'v1',
): NewsSiteRequest => ({
  newsId: ID,
  versionId,
  versionNumber: 1,
  kind: 'haber',
  title: 'Hackathon sonuçları',
  summary: '',
  ownerTeam: AIRLAB,
  site: { key: surface, name: surface },
  state,
  askedAt: '2026-12-20T09:00:00Z',
  decidedBy: 'u1',
  decidedAt: '2026-12-21T09:00:00Z',
  onSite: false,
  canAnswer: true,
});

const decides = { decide: true, approve: true };
const get = newsApi.get as jest.Mock;

beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

beforeEach(() => {
  jest.clearAllMocks();
  capabilities = caps();
  (newsApi.surfaces as jest.Mock).mockResolvedValue({ items: [ANA, ARTLAB, ARGE, SKYDAYS] });
  (newsApi.featured as jest.Mock).mockResolvedValue({ limit: 5, items: [] });
  (newsApi.events as jest.Mock).mockResolvedValue({ items: [] });
});

async function openApproval(user: ReturnType<typeof userEvent.setup>) {
  const panel = await screen.findByRole('region', { name: 'Karar' });
  await user.click(within(panel).getByRole('button', { name: 'Onayla' }));
  return screen.findByRole('alertdialog');
}

describe('The editor’s surfaces', () => {
  const draft = () =>
    record({ draft: version(), can: { read: true, write: true, submit: true, trash: true } });

  it('offers another Team’s site, saying whose acceptance it waits for', async () => {
    const user = userEvent.setup();
    get.mockResolvedValue(draft());
    (newsApi.patchDraft as jest.Mock).mockResolvedValue(draft());
    render(<NewsRecordPage />);
    const arge = await screen.findByRole('checkbox', { name: 'AR-GE' });
    expect(arge).toHaveAccessibleDescription('Ekibin Lideri kabul ederse yayımlanır.');
    // Their own site asks nobody
    expect(screen.getByRole('checkbox', { name: 'ARTLAB' })).not.toHaveAccessibleDescription();
    await user.click(arge);
    await waitFor(
      () =>
        expect(newsApi.patchDraft).toHaveBeenCalledWith(ID, 4, { surfaces: ['ana-site', 'arge'] }),
      { timeout: 4000 },
    );
  });

  it('stays as it was over an older core', async () => {
    capabilities = caps({
      requestableSurfaces: undefined,
      sites: undefined,
      writableTeams: [{ ...AIRLAB, basis: 'leader' }],
    });
    get.mockResolvedValue(draft());
    render(<NewsRecordPage />);
    await screen.findByRole('checkbox', { name: 'ARTLAB' });
    expect(screen.queryByRole('checkbox', { name: 'AR-GE' })).not.toBeInTheDocument();
    expect(screen.queryByText(/kabul ederse/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Site yanıtları' })).not.toBeInTheDocument();
  });
});

describe('The sites’ answers on the News', () => {
  it('whoever sent it reads each state and reason, and answers none', async () => {
    get.mockResolvedValue(waiting());
    render(<NewsRecordPage />);
    const card = await screen.findByRole('region', { name: 'Site yanıtları' });
    expect(within(card).getByText('Yanıt bekliyor')).toBeInTheDocument();
    expect(within(card).getByText('Geri çevirdi')).toBeInTheDocument();
    expect(within(card).getByText('Gerekçe: Konu dışı')).toBeInTheDocument();
    expect(within(card).getByText(/^Lale Lider · /)).toBeInTheDocument();
    expect(within(card).queryByRole('button')).not.toBeInTheDocument();
  });

  it('says a scheduled one was taken off a site without a reason', async () => {
    get.mockResolvedValue(
      waiting({ state: 'approved', surfaceRequests: [asked('artlab', 'removed')] }),
    );
    render(<NewsRecordPage />);
    expect(await screen.findByText('Haber bu siteden kaldırıldı')).toBeInTheDocument();
    expect(screen.getByText('Kaldırıldı')).toBeInTheDocument();
  });

  it('keeps the reason once the News is published, from the audit record', async () => {
    get.mockResolvedValue(
      record({
        live: version({ state: 'live', approvedSurfaces: ['ana-site'] }),
        state: 'live',
        publication: 'live',
      }),
    );
    const event = (id: string, kind: string, note?: string) => ({
      id,
      newsId: ID,
      kind,
      note,
      versionNumber: 1,
      surfaces: ['artlab'],
      occurredAt: '2026-12-21T09:00:00Z',
      actorId: 'u1',
      source: 'panel',
      selfApproved: false,
    });
    (newsApi.events as jest.Mock).mockResolvedValue({
      items: [event('e1', 'surface_declined', 'Konu dışı'), event('e2', 'approved')],
      people: { u1: { displayName: 'Lale Lider' } },
    });
    render(<NewsRecordPage />);
    expect(await screen.findByText('Yayında olmadığı siteler')).toBeInTheDocument();
    expect(screen.getByText('Gerekçe: Konu dışı')).toBeInTheDocument();
  });

  it('who leads the site’s Team too answers here, and the record is read again', async () => {
    const user = userEvent.setup();
    capabilities = caps({ sites: [ARTLAB] });
    get.mockResolvedValue(waiting({}, {}, { answers: ['artlab'] }));
    (newsApi.acceptForSite as jest.Mock).mockResolvedValue(answered('artlab', 'accepted'));
    render(<NewsRecordPage />);
    const accept = await screen.findByRole('button', { name: 'ARTLAB: kabul et' });
    expect(screen.queryByRole('button', { name: 'AR-GE: kabul et' })).not.toBeInTheDocument();
    get.mockResolvedValue(
      waiting({ surfaceRequests: [asked('artlab', 'accepted')] }, {}, { answers: ['artlab'] }),
    );
    await user.click(accept);
    expect(newsApi.acceptForSite).toHaveBeenCalledWith(ID, 'artlab', 'v1');
    const answer = await screen.findByText('Kabul etti');
    expect(get).toHaveBeenCalledTimes(2);
    // The pressed button is gone with its answer: the keyboard is on what the site says now
    await waitFor(() => expect(answer.closest('p[tabindex]')).toHaveFocus());
  });

  it('shows the answer even when the sites cannot be read again', async () => {
    const user = userEvent.setup();
    get.mockResolvedValueOnce(waiting({}, {}, { answers: ['artlab'] }));
    get.mockRejectedValue(new ProblemError(503, 'x'));
    (newsApi.acceptForSite as jest.Mock).mockResolvedValue(answered('artlab', 'accepted'));
    render(<NewsRecordPage />);
    await user.click(await screen.findByRole('button', { name: 'ARTLAB: kabul et' }));
    expect(await screen.findByText('Kabul etti')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Refused as old, and not read either: the page does not claim to be up to date
    (newsApi.declineForSite as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'x', { code: 'news_version_changed' }),
    );
    await user.click(screen.getByRole('button', { name: 'ARTLAB: geri çevir' }));
    const question = await screen.findByRole('alertdialog');
    await user.type(within(question).getByLabelText('Gerekçe'), 'Konu dışı');
    await user.click(within(question).getByRole('button', { name: 'Geri çevir' }));
    expect(
      await screen.findByText('Yanıt kaydedilmedi, sitelerin güncel hâli de okunamadı.'),
    ).toBeInTheDocument();
  });

  it('YK accepts for a site nobody asked, and it is no longer left out', async () => {
    const user = userEvent.setup();
    capabilities = yk();
    get.mockResolvedValue(waiting({}, decides));
    (newsApi.acceptForSite as jest.Mock).mockResolvedValue(answered('skydays', 'accepted'));
    render(<NewsRecordPage />);
    const card = await screen.findByRole('region', { name: 'Site yanıtları' });
    expect(within(card).getByText('Sorulmadı')).toBeInTheDocument();
    const requests = [asked('artlab', 'waiting'), asked('skydays', 'accepted')];
    get.mockResolvedValue(
      waiting({ surfaces: ['artlab', 'skydays'], surfaceRequests: requests }, decides),
    );
    await user.click(within(card).getByRole('button', { name: 'SkyDays: kabul et' }));
    expect(newsApi.acceptForSite).toHaveBeenCalledWith(ID, 'skydays', 'v1');
    await waitFor(() => expect(within(card).queryByText('Sorulmadı')).not.toBeInTheDocument());
    const dialog = await openApproval(user);
    expect(within(dialog).getByRole('checkbox', { name: 'SkyDays' })).toHaveAccessibleDescription(
      'Site kabul etti.',
    );
  });

  it('says nothing of the owner Team’s own site, though YK could answer for it', async () => {
    const user = userEvent.setup();
    capabilities = yk();
    get.mockResolvedValue(
      waiting({ surfaces: ['ana-site', 'artlab'], surfaceRequests: [] }, decides, {
        answers: ALL_SITES,
        own: ['artlab'],
      }),
    );
    render(<NewsRecordPage />);
    const dialog = await openApproval(user);
    expect(screen.queryByText('Site yanıtları')).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole('checkbox', { name: 'ARTLAB' }),
    ).not.toHaveAccessibleDescription();
    expect(within(dialog).queryByText(/sorulmadı|yayımlanmaz/)).not.toBeInTheDocument();
  });

  /** As core answers while it cannot read the Teams. */
  const unread = (view: NewsView): NewsView => {
    const { surfaceOutcomes: _, ...pending } = view.pending!;
    return { ...view, pending };
  };

  it('says that nobody can answer now, and still warns of those who did not accept', async () => {
    const user = userEvent.setup();
    capabilities = yk();
    get.mockResolvedValue(unread(waiting({}, decides)));
    render(<NewsRecordPage />);
    const card = await screen.findByRole('region', { name: 'Site yanıtları' });
    expect(within(card).getByText('Site yanıtları şu an verilemiyor.')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: /kabul et/ })).not.toBeInTheDocument();
    const dialog = await openApproval(user);
    const about = (name: string) => within(dialog).getByRole('checkbox', { name });
    expect(about('ARTLAB')).toHaveAccessibleDescription(/Siteden yanıt bekleniyor/);
    expect(about('AR-GE')).toHaveAccessibleDescription(/Site geri çevirdi/);
    // Nobody asked it: core alone knows
    expect(about('SkyDays')).not.toHaveAccessibleDescription();
    expect(get).toHaveBeenCalledTimes(2);
    // Read again as the question opens: it says all once core does
    await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
    get.mockResolvedValue(waiting({}, decides));
    const again = await openApproval(user);
    await waitFor(() =>
      expect(within(again).getByRole('checkbox', { name: 'SkyDays' })).toHaveAccessibleDescription(
        /sorulmadı/,
      ),
    );
  });

  it('reads the sites again from the card', async () => {
    const user = userEvent.setup();
    capabilities = yk();
    get.mockResolvedValue(unread(waiting({}, decides)));
    render(<NewsRecordPage />);
    const card = await screen.findByRole('region', { name: 'Site yanıtları' });
    get.mockResolvedValue(waiting({}, decides));
    await user.click(within(card).getByRole('button', { name: 'Yenile' }));
    expect(
      await within(card).findByRole('button', { name: 'SkyDays: kabul et' }),
    ).toBeInTheDocument();
    expect(within(card).queryByText('Site yanıtları şu an verilemiyor.')).not.toBeInTheDocument();
    await waitFor(() => expect(card).toHaveFocus());
  });

  it('the keyboard goes to the card though the next frame comes before the new answers', async () => {
    const user = userEvent.setup();
    capabilities = yk();
    get.mockResolvedValue(unread(waiting({}, decides)));
    render(<NewsRecordPage />);
    const card = await screen.findByRole('region', { name: 'Site yanıtları' });
    get.mockResolvedValue(waiting({}, decides));
    // As on a busy page: the frame does not wait for React to draw what was just read
    const frames = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => {
      frame(performance.now());
      return 0;
    });
    try {
      await user.click(within(card).getByRole('button', { name: 'Yenile' }));
      await within(card).findByRole('button', { name: 'SkyDays: kabul et' });
      await waitFor(() => expect(card).toHaveFocus());
    } finally {
      frames.mockRestore();
    }
  });

  it('an acceptance core refuses leaves the keyboard on its button', async () => {
    const user = userEvent.setup();
    capabilities = caps({ sites: [ARTLAB] });
    get.mockResolvedValue(waiting({}, {}, { answers: ['artlab'] }));
    let refuse: () => void = () => {};
    (newsApi.acceptForSite as jest.Mock).mockReturnValue(
      new Promise((_, reject) => {
        refuse = () => reject(new ProblemError(503, 'Service Unavailable', {}));
      }),
    );
    render(<NewsRecordPage />);
    const accept = await screen.findByRole('button', { name: 'ARTLAB: kabul et' });
    // As on a busy page: the frame does not wait for React to draw the button enabled again
    const frames = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => {
      frame(performance.now());
      return 0;
    });
    try {
      await user.click(accept);
      await waitFor(() => expect(accept).toBeDisabled());
      // A browser takes the focus from a button that goes dead; jsdom leaves it there
      act(() => accept.blur());
      refuse();
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      await waitFor(() => expect(accept).toBeEnabled());
      await waitFor(() => expect(accept).toHaveFocus());
    } finally {
      frames.mockRestore();
    }
  });

  it('a later read without core’s word keeps the buttons and the warnings', async () => {
    const user = userEvent.setup();
    capabilities = yk();
    get.mockResolvedValueOnce(waiting({}, decides));
    get.mockResolvedValue(
      unread(
        waiting(
          {
            surfaceRequests: [asked('artlab', 'accepted'), asked('arge', 'declined', 'Konu dışı')],
          },
          decides,
        ),
      ),
    );
    render(<NewsRecordPage />);
    const dialog = await openApproval(user);
    const about = (name: string) => within(dialog).getByRole('checkbox', { name });
    await waitFor(() => expect(about('ARTLAB')).toHaveAccessibleDescription('Site kabul etti.'));
    expect(about('AR-GE')).toHaveAccessibleDescription(/Site geri çevirdi/);
    expect(about('SkyDays')).toHaveAccessibleDescription(/sorulmadı/);
    await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByRole('button', { name: 'SkyDays: kabul et' })).toBeInTheDocument();
  });

  it('keeps the sites’ reasons beside the draft a version came back as', async () => {
    get.mockResolvedValue(
      record({
        draft: version({ id: 'v2', number: 2 }),
        lastDecided: version({ state: 'returned', decisionNote: 'Afişi değiştir' }),
        can: { read: true, write: true },
      }),
    );
    (newsApi.events as jest.Mock).mockResolvedValue({
      items: [
        {
          id: 'e1',
          newsId: ID,
          kind: 'surface_declined',
          note: 'Konu dışı',
          versionNumber: 1,
          surfaces: ['arge'],
          occurredAt: '2026-12-21T09:00:00Z',
          source: 'panel',
          selfApproved: false,
        },
      ],
    });
    render(<NewsRecordPage />);
    expect(await screen.findByText('Geri dönen sürümü kabul etmeyenler')).toBeInTheDocument();
    expect(screen.getByText('Gerekçe: Konu dışı')).toBeInTheDocument();
  });

  describe('beside a draft being written', () => {
    const beside = (over: Partial<NewsVersion> = {}, pendingId = 'v1') => {
      const view = waiting({ id: pendingId, ...over }, {}, { answers: ['artlab'] });
      return {
        ...view,
        draft: version({ id: 'v9', number: 9 }),
        can: { read: true, write: true, submit: true },
      };
    };
    const title = () => screen.findByRole('textbox', { name: 'Başlık' });

    it('what is typed while the answer is on its way stays, unsaved or not', async () => {
      const user = userEvent.setup();
      get.mockResolvedValue(beside());
      (newsApi.patchDraft as jest.Mock).mockRejectedValue(new ProblemError(503, 'x'));
      let answer: (value: NewsSiteRequest) => void = () => undefined;
      (newsApi.acceptForSite as jest.Mock).mockReturnValue(
        new Promise((resolve) => (answer = resolve)),
      );
      render(<NewsRecordPage />);
      const field = await title();
      await user.click(await screen.findByRole('button', { name: 'ARTLAB: kabul et' }));
      await user.type(field, ' ve ödüller');
      get.mockResolvedValue(beside({ surfaceRequests: [asked('artlab', 'accepted')] }));
      await act(async () => answer(answered('artlab', 'accepted')));
      expect(await screen.findByText('Kabul etti')).toBeInTheDocument();
      // The same field, with the keyboard in it: the editor did not open anew
      expect(field).toBeInTheDocument();
      expect(field).toHaveValue('Hackathon sonuçları ve ödüller');
      expect(field).toHaveFocus();
    });

    it('what is typed while the new version is read stays, though all before it was saved', async () => {
      const user = userEvent.setup();
      get.mockResolvedValue(beside());
      (newsApi.patchDraft as jest.Mock).mockResolvedValue(beside());
      (newsApi.acceptForSite as jest.Mock).mockRejectedValue(
        new ProblemError(409, 'x', { code: 'news_version_changed' }),
      );
      render(<NewsRecordPage />);
      const field = await title();
      const next = beside({ surfaceRequests: [asked('artlab', 'waiting')] }, 'v3');
      let read: (value: NewsView) => void = () => undefined;
      get.mockResolvedValueOnce(next);
      get.mockReturnValueOnce(new Promise((resolve) => (read = resolve)));
      const before = get.mock.calls.length;
      await user.click(screen.getByRole('button', { name: 'ARTLAB: kabul et' }));
      await waitFor(() => expect(get).toHaveBeenCalledTimes(before + 2));
      await user.type(field, ' ve ödüller');
      await act(async () => read(next));
      expect(field).toBeInTheDocument();
      expect(field).toHaveValue('Hackathon sonuçları ve ödüller');
    });

    it('another version waiting opens the editor anew when nothing is left to save', async () => {
      const user = userEvent.setup();
      get.mockResolvedValue(beside());
      (newsApi.acceptForSite as jest.Mock).mockRejectedValue(
        new ProblemError(409, 'x', { code: 'news_version_changed' }),
      );
      render(<NewsRecordPage />);
      const field = await title();
      get.mockResolvedValue(beside({ surfaceRequests: [asked('artlab', 'waiting')] }, 'v3'));
      await user.click(screen.getByRole('button', { name: 'ARTLAB: kabul et' }));
      await waitFor(() => expect(field).not.toBeInTheDocument());
      expect(screen.getByText(/Bekleyen sürüm değişti/)).toBeInTheDocument();
    });

    it('another version waiting opens the editor anew only once the typing is saved', async () => {
      const user = userEvent.setup();
      get.mockResolvedValue(beside());
      (newsApi.patchDraft as jest.Mock).mockRejectedValue(new ProblemError(503, 'x'));
      (newsApi.acceptForSite as jest.Mock).mockRejectedValue(
        new ProblemError(409, 'x', { code: 'news_version_changed' }),
      );
      render(<NewsRecordPage />);
      const field = await title();
      await user.type(field, ' ve ödüller');
      get.mockResolvedValue(beside({ surfaceRequests: [asked('artlab', 'waiting')] }, 'v3'));
      await user.click(screen.getByRole('button', { name: 'ARTLAB: kabul et' }));
      expect(await screen.findByText(/Bekleyen sürüm değişti/)).toBeInTheDocument();
      expect(field).toBeInTheDocument();
      expect(field).toHaveValue('Hackathon sonuçları ve ödüller');
      // The card answers for the version waiting now
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'ARTLAB: kabul et' })).toBeEnabled(),
      );
      await user.click(screen.getByRole('button', { name: 'ARTLAB: kabul et' }));
      expect(newsApi.acceptForSite).toHaveBeenLastCalledWith(ID, 'artlab', 'v3');
    });
  });
});

describe('YK’s approval', () => {
  it('says before it which site is left out, then names those left out', async () => {
    const user = userEvent.setup();
    capabilities = yk();
    get.mockResolvedValue(waiting({}, decides));
    render(<NewsRecordPage />);
    const dialog = await openApproval(user);
    const about = (name: string) => within(dialog).getByRole('checkbox', { name });
    expect(about('ARTLAB')).toHaveAccessibleDescription(
      'Siteden yanıt bekleniyor. Şimdi onaylarsan burada yayımlanmaz.',
    );
    expect(about('AR-GE')).toHaveAccessibleDescription(
      'Site geri çevirdi (Gerekçe: Konu dışı). Onaylarsan burada yayımlanmaz.',
    );
    expect(about('SkyDays')).toHaveAccessibleDescription(
      'Bu siteye sorulmadı. Kabul etmezsen burada yayımlanmaz.',
    );
    expect(about('Ana site')).not.toHaveAccessibleDescription();
    (newsApi.approve as jest.Mock).mockResolvedValue(
      record({
        warnings: [
          {
            code: 'news_surfaces_dropped',
            field: 'surfaces',
            count: 2,
            detail: 'approved without the sites whose Leaders did not accept it: artlab, arge',
          },
        ],
      }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    expect(
      await screen.findByText('Kabul edilmediği için şu sitelerde yayımlanmaz: ARTLAB, AR-GE'),
    ).toBeInTheDocument();
    expect(newsApi.approve).toHaveBeenCalledWith(ID, { versionId: 'v1' });
  });

  it('reads the answers again as it opens', async () => {
    const user = userEvent.setup();
    capabilities = yk();
    get.mockResolvedValueOnce(waiting({}, decides));
    get.mockResolvedValue(waiting({ surfaceRequests: [asked('artlab', 'accepted')] }, decides));
    render(<NewsRecordPage />);
    const dialog = await openApproval(user);
    await waitFor(() =>
      expect(within(dialog).getByRole('checkbox', { name: 'ARTLAB' })).toHaveAccessibleDescription(
        'Site kabul etti.',
      ),
    );
    // The page behind says the same
    expect(screen.getByRole('region', { name: 'Site yanıtları', hidden: true })).toHaveTextContent(
      'Kabul etti',
    );
  });

  it('goes by what core would do, not by the answer', async () => {
    const user = userEvent.setup();
    capabilities = yk();
    get.mockResolvedValue(
      waiting({ surfaceRequests: [asked('artlab', 'accepted')] }, decides, {
        answers: [],
        closed: ['artlab', 'skydays'],
      }),
    );
    render(<NewsRecordPage />);
    const dialog = await openApproval(user);
    const about = (name: string) => within(dialog).getByRole('checkbox', { name });
    expect(about('ARTLAB')).toHaveAccessibleDescription(
      'Bu site artık haber alamıyor, burada yayımlanmaz.',
    );
    expect(about('SkyDays')).not.toHaveAccessibleDescription();
    expect(screen.getByRole('region', { name: 'Site yanıtları', hidden: true })).toHaveTextContent(
      'Bu site artık haber alamıyor, burada yayımlanmaz.',
    );
  });

  it('opens the version waiting now when the one asked about is gone', async () => {
    const user = userEvent.setup();
    capabilities = yk();
    const only = (id: string) =>
      waiting({ id, surfaces: ['artlab'], surfaceRequests: [asked('artlab', 'waiting')] }, decides);
    get.mockResolvedValue(only('v1'));
    render(<NewsRecordPage />);
    const dialog = await openApproval(user);
    get.mockResolvedValue(only('v2'));
    await user.click(within(dialog).getByRole('button', { name: 'Onayla' }));
    expect(
      await screen.findByText('Bekleyen sürüm değişti. Güncel hâli yüklendi.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(newsApi.approve).not.toHaveBeenCalled();
    // The page decides the new one, once its site accepted
    get.mockResolvedValue(
      waiting(
        { id: 'v2', surfaces: ['artlab'], surfaceRequests: [asked('artlab', 'accepted')] },
        decides,
      ),
    );
    (newsApi.approve as jest.Mock).mockResolvedValue(record());
    const next = await openApproval(user);
    await user.click(within(next).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(newsApi.approve).toHaveBeenCalledWith(ID, { versionId: 'v2' }));
  });

  it('does not ask core for an approval no site is left for, unless one accepted since', async () => {
    const user = userEvent.setup();
    capabilities = yk();
    const only = (state: NewsSurfaceRequest['state']) =>
      waiting({ surfaces: ['artlab'], surfaceRequests: [asked('artlab', state)] }, decides);
    get.mockResolvedValue(only('waiting'));
    render(<NewsRecordPage />);
    const dialog = await openApproval(user);
    expect(within(dialog).getByText(/hiçbirinde yayımlanmaz/)).toBeInTheDocument();
    const approve = within(dialog).getByRole('button', { name: 'Onayla' });
    await user.click(approve);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Kabul eden yayın yeri yok');
    expect(newsApi.approve).not.toHaveBeenCalled();
    get.mockResolvedValue(only('accepted'));
    (newsApi.approve as jest.Mock).mockResolvedValue(record());
    await user.click(approve);
    await waitFor(() => expect(newsApi.approve).toHaveBeenCalledWith(ID, { versionId: 'v1' }));
  });

  it('asks for the e-mail’s decision and the sites’ in one question, and keeps both when core refuses', async () => {
    const user = userEvent.setup();
    capabilities = yk({ email: { enabled: true, summary: false } });
    get.mockResolvedValue(
      waiting(
        {
          surfaces: ['artlab'],
          surfaceRequests: [asked('artlab', 'accepted')],
          email: { requested: true, audience: { all: true }, format: 'full' },
        },
        decides,
      ),
    );
    (newsApi.emailCount as jest.Mock).mockResolvedValue({
      audience: { all: true },
      counts: { members: 42, followers: 0, total: 42 },
      format: 'full',
      sentFormat: 'full',
      alreadySent: false,
    });
    render(<NewsRecordPage />);
    const dialog = await openApproval(user);
    const approve = within(dialog).getByRole('button', { name: 'Onayla' });
    await user.click(approve);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('E-posta için karar ver');
    expect(newsApi.approve).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('radio', { name: 'Postasız yayınla' }));
    await user.type(within(dialog).getByLabelText('Not (isteğe bağlı)'), 'Uygun');
    (newsApi.approve as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'x', { code: 'news_surface_not_accepted' }),
    );
    // The site changed its answer as the approval went out
    const read = get.mock.calls.length;
    get.mockResolvedValue(
      waiting(
        { surfaces: ['artlab'], surfaceRequests: [asked('artlab', 'declined', 'Konu dışı')] },
        decides,
      ),
    );
    await user.click(approve);
    await waitFor(() =>
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Kabul eden yayın yeri yok'),
    );
    expect(get).toHaveBeenCalledTimes(read + 1);
    expect(within(dialog).getByRole('checkbox', { name: 'ARTLAB' })).toHaveAccessibleDescription(
      /Site geri çevirdi/,
    );
    expect(newsApi.approve).toHaveBeenCalledWith(ID, {
      versionId: 'v1',
      email: { approved: false },
      note: 'Uygun',
    });
    expect(within(dialog).getByRole('radio', { name: 'Postasız yayınla' })).toBeChecked();
    expect(within(dialog).getByLabelText('Not (isteğe bağlı)')).toHaveValue('Uygun');
  });
});
