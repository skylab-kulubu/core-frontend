import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import AnnouncementResultsPage from '@/app/(authorized)/(panel)/announcements/[id]/results/page';
import NewsHistoryPage from '@/app/(authorized)/(panel)/news/[id]/history/page';
import NewsResultsPage from '@/app/(authorized)/(panel)/news/[id]/results/page';
import NewsPage from '@/app/(authorized)/(panel)/news/page';
import { newsApi, type NewsSummary, type NewsVersion, type NewsView } from '@/lib/api/news';
import type { NewsMeasures } from '@/lib/api/news-measures';
import type { CapabilitiesState } from '@/lib/capabilities-context';
import { coreCallUrl } from '@/test/core-call';
import { FEW, QUIET, USUAL, inList } from '@/test/news-measures';
import { SHARED_LINK } from '@/test/news-short-link';

const ID = '11111111-2222-3333-4444-555555555555';
const SEEN_KEY = 'skylab.admin.news.measured';
const mockReplace = jest.fn();
let mockSearch = '';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn() }),
  useParams: () => ({ id: '11111111-2222-3333-4444-555555555555' }),
  usePathname: () => '/news',
  useSearchParams: () => new URLSearchParams(mockSearch),
}));
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'yk', groups: [], roles: [] } }),
}));
const mockCan: Record<string, boolean> = {};
const mockCapabilities: CapabilitiesState = {
  status: 'ready',
  data: {
    can: mockCan,
    news: {
      mode: 'on',
      writableTeams: [],
      reviewTeams: [],
      canApprove: true,
      canManage: true,
      canReadAll: true,
      surfaces: [],
    },
  },
};
jest.mock('@/lib/capabilities-context', () => ({ useCapabilities: () => mockCapabilities }));
jest.mock('@/lib/api/news', () => ({
  ...jest.requireActual('@/lib/api/news'),
  newsApi: { list: jest.fn(), get: jest.fn(), versions: jest.fn(), events: jest.fn() },
}));
// What the line is given: a count per day, or none for a withheld one
jest.mock('@skylab-kulubu/skylcn-ui/charts', () => ({
  LineChart: ({
    title,
    description,
    data,
  }: {
    title: React.ReactNode;
    description?: string;
    data: { label: string; count: number | null }[];
  }) => (
    <figure>
      <figcaption>
        {title} {description}
      </figcaption>
      {data.map((row) => `${row.label}=${row.count}`).join(', ')}
    </figure>
  ),
}));

/** The stand-in core's answer to a read of the measures. */
let answer: () => Promise<{ status: number; body: unknown }>;
let asked: URL[];
/** Its answer to a read of the shared Short link, and to a request to open one. */
let link: { GET: typeof answer; PUT: typeof answer };
let linkAsked: string[];
const says = (status: number, body: unknown) => () => Promise.resolve({ status, body });
const noLink = says(404, { status: 404, title: 'Not Found', code: 'news_no_short_link' });
const items = (...measures: NewsMeasures[]) => says(200, { items: measures.map(inList) });

function row(id: string, title: string, live = true): NewsSummary {
  return {
    id,
    kind: 'haber',
    ownerTeamId: null,
    ownerTeam: null,
    slug: null,
    state: live ? 'live' : 'draft',
    title,
    surfaces: ['ana-site'],
    publishAt: null,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    revision: 1,
    live,
    can: {},
  };
}

const VERSION = { id: 'v1', title: 'Hackathon sonuçları', state: 'live' } as NewsVersion;

function record(over: Partial<NewsView> = {}): NewsView {
  return {
    id: ID,
    kind: 'haber',
    ownerTeamId: null,
    ownerTeam: null,
    slug: null,
    source: 'panel',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    revision: 1,
    draft: null,
    pending: null,
    live: VERSION,
    state: 'live',
    publication: 'live',
    can: { read: true },
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  // The area's Sonuçlar tab is known: only the list's own reads are asked here
  window.localStorage.setItem('skylab.admin.news.year', '1');
  mockSearch = '';
  asked = [];
  linkAsked = [];
  mockCan['url.create'] = false;
  answer = items(USUAL, QUIET);
  link = { GET: noLink, PUT: says(201, SHARED_LINK) };
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = coreCallUrl(input);
    const method = init?.method === 'PUT' ? 'PUT' : 'GET';
    const isLink = url.pathname === `/v1/news/${ID}/short-link`;
    if (isLink) linkAsked.push(method);
    else asked.push(url);
    const { status, body } = await (isLink ? link[method] : answer)();
    return { status, ok: status < 400, text: async () => JSON.stringify(body) } as Response;
  });
  (newsApi.list as jest.Mock).mockResolvedValue({
    items: [
      row('usual', 'Hackathon sonuçları'),
      row('quiet', 'Atölye özeti'),
      row('untold', 'Gezi yazısı'),
      row('draft', 'Yeni ekip üyeleri', false),
    ],
    nextCursor: null,
  });
  (newsApi.get as jest.Mock).mockResolvedValue(record());
  (newsApi.versions as jest.Mock).mockResolvedValue({ items: [], people: {} });
  (newsApi.events as jest.Mock).mockResolvedValue({ items: [], people: {} });
});

describe('Haberler: Gönderilen ve Tıklama', () => {
  const rowOf = (title: string) =>
    screen.getByRole('link', { name: title }).closest('[data-slot="data-list-row"]') as HTMLElement;
  const header = (name: string) => screen.queryByRole('columnheader', { name });
  async function offered() {
    await userEvent.click(screen.getByRole('button', { name: 'Sütunlar' }));
    return (await screen.findAllByRole('menuitemcheckbox')).map((item) => item.textContent);
  }

  it('draws the rows first, then what core counts of the published ones', async () => {
    let tell: (told: { status: number; body: unknown }) => void = () => undefined;
    answer = () => new Promise((resolve) => (tell = resolve));
    render(<NewsPage />);
    expect(await screen.findByRole('link', { name: 'Hackathon sonuçları' })).toBeInTheDocument();
    expect(header('Gönderilen')).toBeNull();

    await act(async () => tell({ status: 200, body: { items: [inList(USUAL), inList(QUIET)] } }));
    expect(await screen.findByRole('columnheader', { name: 'Gönderilen' })).toHaveClass(
      'hidden',
      'xl:flex',
    );
    expect(header('Tıklama')).toHaveClass('hidden', 'xl:flex');
    expect(within(rowOf('Hackathon sonuçları')).getByText('209')).toBeInTheDocument();
    expect(within(rowOf('Hackathon sonuçları')).getByText('1.340')).toBeInTheDocument();
    // None is a count; a News core told nothing about has a dash, an unpublished one nothing
    expect(within(rowOf('Atölye özeti')).getByText('0')).toBeInTheDocument();
    expect(within(rowOf('Gezi yazısı')).getAllByText('—')).toHaveLength(2);
    expect(within(rowOf('Yeni ekip üyeleri')).queryByText('—')).toBeNull();
    expect(asked.map((url) => url.pathname + url.search)).toEqual([
      '/v1/news/measures?ids=usual,quiet,untold',
    ]);
  });

  it('hides a column from Sütunlar', async () => {
    render(<NewsPage />);
    await screen.findByRole('columnheader', { name: 'Tıklama' });
    expect(await offered()).toEqual(['Ekip', 'Son değişiklik', 'Gönderilen', 'Tıklama']);
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Tıklama' }));
    await waitFor(() =>
      expect(screen.queryByRole('columnheader', { name: 'Tıklama', hidden: true })).toBeNull(),
    );
    expect(
      screen.getByRole('columnheader', { name: 'Gönderilen', hidden: true }),
    ).toBeInTheDocument();
  });

  it('offers no column for a section core tells nothing of', async () => {
    answer = items({ ...USUAL, links: null }, { ...QUIET, links: null });
    render(<NewsPage />);
    await screen.findByRole('columnheader', { name: 'Gönderilen' });
    expect(await offered()).toEqual(['Ekip', 'Son değişiklik', 'Gönderilen']);
  });

  // An older core takes `measures` for an id (400), or has no route at all (404)
  it.each([400, 404])('stays as it was with an older core (%s)', async (status) => {
    window.localStorage.setItem(SEEN_KEY, 'email,links');
    answer = says(status, { status, title: 'Yok' });
    render(<NewsPage />);
    await screen.findByRole('link', { name: 'Hackathon sonuçları' });
    await waitFor(() => expect(header('Gönderilen')).toBeNull());
    expect(header('Tıklama')).toBeNull();
    expect(await offered()).toEqual(['Ekip', 'Son değişiklik']);
  });

  it('keeps the list when the numbers fail, a dash in their place', async () => {
    window.localStorage.setItem(SEEN_KEY, 'email,links');
    answer = says(503, { status: 503, title: 'Meşgul' });
    render(<NewsPage />);
    await screen.findByRole('link', { name: 'Hackathon sonuçları' });
    await waitFor(() =>
      expect(within(rowOf('Hackathon sonuçları')).getAllByText('—')).toHaveLength(2),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('asks only for the page on screen', async () => {
    const many = Array.from({ length: 130 }, (_, i) => row(`n${i}`, `Haber ${i}`));
    (newsApi.list as jest.Mock).mockResolvedValue({ items: many, nextCursor: null });
    mockSearch = 'size=50&page=3';
    render(<NewsPage />);
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].searchParams.get('ids')?.split(',')).toEqual(
      many.slice(100).map(({ id }) => id),
    );
  });
});

describe('Sonuçlar', () => {
  const tabs = () =>
    within(screen.getByRole('navigation', { name: 'Hackathon sonuçları' }))
      .getAllByRole('link')
      .map((link) => link.textContent);
  const card = async (label: string) =>
    (await screen.findByText(label)).closest('[data-slot="stat-card"]') as HTMLElement;

  it('shows whom it reached and who clicked, with the days and the channels', async () => {
    answer = says(200, USUAL);
    render(<NewsResultsPage />);
    expect(within(await card('Gönderilen')).getAllByText('209')).not.toHaveLength(0);
    expect(within(await card('Ulaşmayan')).getAllByText('3')).not.toHaveLength(0);
    const clicked = await card('Bağlantıya tıklayan');
    expect(within(clicked).getAllByText('31')).not.toHaveLength(0);
    // Of those whose clicks are counted, not of everyone it went to
    expect(clicked).toHaveTextContent('Takip edilen 180 kişide %17');
    const link = await card('Kısa link tıklaması');
    expect(within(link).getAllByText('1.340')).not.toHaveLength(0);
    expect(link).toHaveTextContent('QR: 25');
    expect(screen.getByText('Açan: 96. Eksik sayılır.')).toBeInTheDocument();
    expect(screen.getByText('E-posta sayıları: 25 Ara 09:00')).toBeInTheDocument();

    const days = await screen.findByRole('figure');
    expect(days).toHaveTextContent('20 Ara=1210, 21 Ara=118, 22 Ara=0, 23 Ara=12');
    expect(days).toHaveTextContent('En çok 20 Ara: 1.210');
    expect(days).not.toHaveTextContent('gösterilmiyor');
    expect(screen.getByText('Instagram')).toBeInTheDocument();
    expect(screen.getByText('Diğer')).toBeInTheDocument();
    expect(tabs()).toEqual(['İçerik', 'Geçmiş', 'Sonuçlar']);
    expect(screen.getByRole('link', { name: 'Sonuçlar' })).toHaveAttribute('aria-current', 'page');
    expect(asked.map((url) => url.pathname)).toEqual([`/v1/news/${ID}/measures`]);
  });

  it('tells none, not known and fewer than ten apart', async () => {
    answer = says(200, QUIET);
    const { unmount } = render(<NewsResultsPage />);
    const none = await card('Bağlantıya tıklayan');
    expect(within(none).getAllByText('0')).not.toHaveLength(0);
    expect(none).toHaveTextContent('Takip edilen 41 kişide %0');
    expect(await card('Ulaşmayan')).toHaveTextContent('Bilinmiyor');
    // Nothing was clicked: the card says so, and no empty chart is drawn
    expect(await card('Kısa link tıklaması')).toHaveTextContent('QR: 0');
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Kısa link' })).toBeNull());
    unmount();

    answer = says(200, FEW);
    render(<NewsResultsPage />);
    const few = await card('Bağlantıya tıklayan');
    expect(few).toHaveTextContent('10 kişiden az, gösterilmiyor');
    expect(few).not.toHaveTextContent('%');
    expect(within(await card('Ulaşmayan')).getAllByText('0')).not.toHaveLength(0);
    expect(screen.queryByText(/^Açan/)).toBeNull();
  });

  // core withholds 31 QR clicks of 40 as it does 9: the other part is the small one
  it('gives no size to a withheld count of clicks', async () => {
    const links = { total: 40, scans: null, automated: 0, smallGroup: true };
    answer = says(200, { ...USUAL, links: { ...links, daily: null, sources: null } });
    render(<NewsResultsPage />);
    expect(await card('Kısa link tıklaması')).toHaveTextContent('QR: Gösterilmiyor');
    for (const title of ['Günlük tıklama', 'Kanala göre tıklama']) {
      expect(screen.getByText(title).parentElement).toHaveTextContent(`${title}Gösterilmiyor`);
    }
    expect(screen.queryByText(/10 kişiden az/)).toBeNull();
    expect(screen.queryByRole('figure')).toBeNull();
  });

  it.each([
    [1, 300, "%1'den az"],
    [3, 300, '%1'],
    [0, 300, '%0'],
  ])('writes %i of %i as %s', async (clickers, tracked, share) => {
    answer = says(200, { ...USUAL, email: { ...USUAL.email, clickers, tracked } });
    render(<NewsResultsPage />);
    expect(await screen.findByText(`Takip edilen ${tracked} kişide ${share}`)).toBeInTheDocument();
  });

  it('gives the line no count for a withheld day, and says how many there are', async () => {
    answer = says(200, FEW);
    render(<NewsResultsPage />);
    const days = await screen.findByRole('figure');
    expect(days).toHaveTextContent('20 Ara=41, 21 Ara=null, 22 Ara=null');
    expect(days).toHaveTextContent('· 2 gün gösterilmiyor');
    expect(screen.getByText('Kanala göre tıklama').parentElement).toHaveTextContent(
      'Kanala göre tıklamaGösterilmiyor',
    );
  });

  it('says when the News was not e-mailed, and leaves out what core does not count', async () => {
    const email = { ...QUIET.email, sends: 0, recipients: 0, sent: 0, undelivered: 0 };
    answer = says(200, { ...QUIET, email, links: null });
    render(<NewsResultsPage />);
    expect(await card('Gönderilen')).toHaveTextContent('E-posta gönderilmedi');
    expect(screen.queryByText('Ulaşmayan')).toBeNull();
    expect(screen.queryByText(/Kısa link/)).toBeNull();
    expect(screen.queryByText(/E-posta sayıları/)).toBeNull();
  });

  it.each([
    ['with an older core', says(404, { status: 404, title: 'Not Found' })],
    ['before anything is counted', says(200, { newsId: ID, email: null, links: null })],
  ])('has no tab %s', async (_, told) => {
    answer = told;
    render(<NewsHistoryPage />);
    await screen.findByRole('navigation', { name: 'Hackathon sonuçları' });
    await waitFor(() => expect(asked).toHaveLength(1));
    await act(async () => undefined);
    expect(tabs()).toEqual(['İçerik', 'Geçmiş']);
  });

  describe('the Short link its sharers use', () => {
    const uncounted = says(200, { newsId: ID, email: null, links: null });
    const button = () => screen.queryByRole('button', { name: 'Kısa link oluştur' });

    it.each([true, false])('is copied for a channel (may create: %s)', async (may) => {
      mockCan['url.create'] = may;
      answer = says(200, USUAL);
      link.GET = says(200, SHARED_LINK);
      const user = userEvent.setup();
      render(<NewsResultsPage />);
      const address = await screen.findByLabelText('Adres');
      expect(address).toHaveValue('https://skyl.app/bahar-2/ig');
      const channel = screen.getByRole('combobox', { name: 'Paylaşacağın kanal' });
      expect(
        within(channel)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Instagram', 'WhatsApp', 'LinkedIn', 'YouTube', 'E-posta']);
      await user.selectOptions(channel, 'WhatsApp');
      expect(address).toHaveValue('https://skyl.app/bahar-2/wa');
      await user.click(screen.getByRole('button', { name: 'Linki kopyala' }));
      await expect(navigator.clipboard.readText()).resolves.toBe('https://skyl.app/bahar-2/wa');
      expect(button()).toBeNull();
      // The chart above says it is of the clicks, each channel as its share of them all
      const chart = screen.getByText('Kanala göre tıklama').parentElement!;
      expect(within(chart).getByText('Instagram').closest('li')).toHaveTextContent('1.190 · %88,8');
      // In one card with its clicks
      expect(screen.getAllByRole('heading', { name: 'Kısa link' })).toHaveLength(1);
      expect(linkAsked).toEqual(['GET']);
    });

    it('goes without a channel when core names none', async () => {
      answer = says(200, USUAL);
      link.GET = says(200, { ...SHARED_LINK, channels: undefined });
      render(<NewsResultsPage />);
      expect(await screen.findByLabelText('Adres')).toHaveValue('https://skyl.app/bahar-2');
      expect(screen.queryByRole('combobox', { name: 'Paylaşacağın kanal' })).toBeNull();
    });

    it('is opened by the button alone, before anything is counted', async () => {
      mockCan['url.create'] = true;
      answer = uncounted;
      const { unmount } = render(<NewsHistoryPage />);
      await screen.findByRole('link', { name: 'Sonuçlar' });
      expect(linkAsked).toEqual([]);
      unmount();
      render(<NewsResultsPage />);
      await screen.findByRole('button', { name: 'Kısa link oluştur' });
      expect(screen.getByText('Henüz sonuç yok')).toBeInTheDocument();
      expect(linkAsked).toEqual(['GET']);
      await userEvent.click(button()!);
      expect(await screen.findByLabelText('Adres')).toHaveFocus();
      expect(linkAsked).toEqual(['GET', 'PUT']);
    });

    it('is not offered to who may not open one', async () => {
      answer = uncounted;
      render(<NewsResultsPage />);
      expect(await screen.findByText('Henüz sonuç yok')).toBeInTheDocument();
      expect(button()).toBeNull();
      expect(tabs()).toEqual(['İçerik', 'Geçmiş']);
    });

    it.each(['expired', 'unpublished', 'archived'] as const)(
      'is neither copied nor opened for a News off the sites (%s), its counts staying',
      async (publication) => {
        mockCan['url.create'] = true;
        answer = says(200, USUAL);
        link.GET = says(200, SHARED_LINK);
        (newsApi.get as jest.Mock).mockResolvedValue(record({ publication }));
        render(<NewsResultsPage />);
        expect(await screen.findByText('Haber yayında değil')).toBeInTheDocument();
        expect(within(await card('Kısa link tıklaması')).getAllByText('1.340')).not.toHaveLength(0);
        expect(await screen.findByRole('figure')).toBeInTheDocument();
        expect(screen.queryByLabelText('Adres')).toBeNull();
        expect(button()).toBeNull();
        expect(linkAsked).toEqual([]);
      },
    );

    it('does not hold the counts back, and comes below them', async () => {
      answer = says(200, USUAL);
      let tell: (told: { status: number; body: unknown }) => void = () => undefined;
      link.GET = () => new Promise((resolve) => (tell = resolve));
      render(<NewsResultsPage />);
      expect(await card('Ulaşmayan')).toBeInTheDocument();
      const days = await screen.findByRole('figure');
      expect(screen.getByRole('status', { name: 'Yükleniyor' })).toBeInTheDocument();
      await act(async () => tell({ status: 200, body: SHARED_LINK }));
      const address = await screen.findByLabelText('Adres');
      expect(screen.queryByRole('status', { name: 'Yükleniyor' })).toBeNull();
      expect(days.compareDocumentPosition(address)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it("says whose clicks they are when only the sharers' own links have them", async () => {
      const note = 'Haberin bütün kısa linkleri sayılır.';
      answer = says(200, USUAL);
      const { unmount } = render(<NewsResultsPage />);
      expect(await screen.findByText(note)).toBeInTheDocument();
      unmount();
      link.GET = says(200, SHARED_LINK);
      render(<NewsResultsPage />);
      await screen.findByLabelText('Adres');
      expect(screen.queryByText(note)).toBeNull();
    });

    it('is left out with an older core, the counts as they were', async () => {
      mockCan['url.create'] = true;
      answer = says(200, { ...USUAL, links: null });
      link.GET = says(404, { status: 404, title: 'Not Found' });
      render(<NewsResultsPage />);
      expect(await card('Ulaşmayan')).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Kısa link' })).toBeNull());
    });

    it('is read again after a failure, the counts staying', async () => {
      answer = says(200, USUAL);
      link.GET = says(503, { status: 503, title: 'Meşgul' });
      render(<NewsResultsPage />);
      expect(await screen.findByText('Kısa link okunamadı')).toBeInTheDocument();
      expect(await card('Ulaşmayan')).toBeInTheDocument();
      link.GET = says(200, SHARED_LINK);
      await userEvent.click(screen.getByRole('button', { name: 'Yeniden dene' }));
      expect(await screen.findByLabelText('Adres')).toBeInTheDocument();
      expect(linkAsked).toEqual(['GET', 'GET']);
    });
  });

  it('does not ask about a News that was never out', async () => {
    (newsApi.get as jest.Mock).mockResolvedValue(
      record({ live: null, draft: VERSION, state: 'draft', publication: 'none' }),
    );
    render(<NewsResultsPage />);
    expect(await screen.findByText('Henüz sonuç yok')).toBeInTheDocument();
    expect(tabs()).toEqual(['İçerik', 'Geçmiş']);
    expect([...asked, ...linkAsked]).toHaveLength(0);
  });

  it('asks again after a failure', async () => {
    answer = says(503, { status: 503, title: 'Meşgul' });
    render(<NewsResultsPage />);
    expect(await screen.findByText('Sonuçlar yüklenemedi')).toBeInTheDocument();
    answer = says(200, USUAL);
    await userEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await card('Ulaşmayan')).toBeInTheDocument();
  });

  it('keeps the tab when the address names the other kind', async () => {
    render(<AnnouncementResultsPage />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(`/news/${ID}/results`));
  });
});
