import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import NewsRecordPage from '@/app/(authorized)/(panel)/news/[id]/page';
import { ProblemError } from '@/lib/api/core';
import {
  newsApi,
  type NewsCapabilities,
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

function waiting(over: Partial<NewsVersion> = {}, can: NewsView['can'] = {}): NewsView {
  return record({
    pending: version({
      state: 'in_review',
      surfaces: ['ana-site', 'artlab', 'arge', 'skydays'],
      surfaceRequests: [asked('artlab', 'waiting'), asked('arge', 'declined', 'Konu dışı')],
      ...over,
    }),
    state: 'in_review',
    pendingState: 'in_review',
    can: { read: true, ...can },
  });
}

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
    get.mockResolvedValue(waiting());
    render(<NewsRecordPage />);
    expect(screen.queryByRole('button', { name: 'AR-GE: kabul et' })).not.toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'ARTLAB: kabul et' }));
    expect(newsApi.acceptForSite).toHaveBeenCalledWith(ID, 'artlab', 'v1');
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
  });
});

describe('YK’s approval', () => {
  it('says before it which site is left out and which is theirs to decide, then names those left out', async () => {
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
    expect(about('SkyDays')).toHaveAccessibleDescription('Bu siteye sorulmadı, karar senin.');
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
  });

  it('asks for the e-mail’s decision and the sites’ in one question, and keeps both when core refuses', async () => {
    const user = userEvent.setup();
    capabilities = yk({ email: { enabled: true, summary: false } });
    get.mockResolvedValue(
      waiting(
        {
          surfaces: ['artlab'],
          surfaceRequests: [asked('artlab', 'waiting')],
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
    expect(within(dialog).getByText(/hiçbiri kabul etmedi/)).toBeInTheDocument();
    const approve = within(dialog).getByRole('button', { name: 'Onayla' });
    await user.click(approve);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('E-posta için karar ver');
    expect(newsApi.approve).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('radio', { name: 'Postasız yayınla' }));
    await user.type(within(dialog).getByLabelText('Not (isteğe bağlı)'), 'Uygun');
    (newsApi.approve as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'x', { code: 'news_surface_not_accepted' }),
    );
    await user.click(approve);
    await waitFor(() =>
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Kabul eden yayın yeri yok'),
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
