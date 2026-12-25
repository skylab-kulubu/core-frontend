import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import NewsYearPage from '@/app/(authorized)/(panel)/news/results/page';
import { NewsTabs } from '@/components/news/NewsTabs';
import type { NewsCapabilities } from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';
import { coreCallUrl } from '@/test/core-call';
import {
  EMPTY_YEAR,
  FEW_YEAR,
  LEADER_YEAR,
  NOW,
  NO_YEAR,
  PAST_YEAR,
  YEAR,
} from '@/test/news-summary';

const SEEN_KEY = 'skylab.admin.news.year';
let mockSearch = '';
jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  usePathname: () => '/news/results',
  useSearchParams: () => new URLSearchParams(mockSearch),
}));

const YK: NewsCapabilities = {
  mode: 'on',
  writableTeams: [],
  reviewTeams: [],
  canApprove: true,
  canManage: true,
  canReadAll: true,
  surfaces: [],
};
let mockCapabilities: CapabilitiesState;
jest.mock('@/lib/capabilities-context', () => ({ useCapabilities: () => mockCapabilities }));

// What a chart is given, as text: its months and each series' counts
jest.mock('@skylab-kulubu/skylcn-ui/charts', () => ({
  BarChart: ({
    title,
    description,
    data,
    x,
    series,
    emptyMessage,
  }: {
    title: string;
    description?: string;
    data: Record<string, string | number>[];
    x: string;
    series: Record<string, unknown>;
    emptyMessage: string;
  }) => (
    <figure aria-label={title}>
      {description} {data.length ? null : emptyMessage}
      {data
        .map(
          (row) =>
            `${row[x]}=${Object.keys(series)
              .map((key) => row[key])
              .join('+')}`,
        )
        .join(', ')}
    </figure>
  ),
}));

type Said = { status: number; body: unknown };
/** The stand-in core's answers to the summary, by the year asked ('' for the one of now). */
let years: Record<string, Said>;
let asked: string[];
const ok = (body: unknown): Said => ({ status: 200, body });
const refuses = (status: number, code?: string): Said => ({
  status,
  body: { status, title: 'x', ...(code ? { code } : {}) },
});

const signedIn = (news: Partial<NewsCapabilities> = {}) => {
  mockCapabilities = { status: 'ready', data: { news: { ...YK, ...news } } };
};

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(NOW), advanceTimers: true });
  window.localStorage.clear();
  mockSearch = '';
  signedIn();
  years = { '': ok(YEAR) };
  asked = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL) => {
    const url = coreCallUrl(input);
    let said = ok([
      { id: 's-2627', name: '2026-2027', startDate: '2026-09-01', endDate: '2027-06-30' },
      { id: 's-2526', name: '2025-2026', startDate: '2025-09-01', endDate: '2026-06-30' },
    ]);
    if (url.pathname === '/v1/news/measures/summary') {
      asked.push(url.search);
      said = years[url.searchParams.get('season') ?? ''] ?? refuses(500);
    }
    return {
      status: said.status,
      ok: said.status < 400,
      text: async () => JSON.stringify(said.body),
    } as Response;
  });
});
afterEach(() => jest.useRealTimers());

const card = (label: string) =>
  screen.getByText(label, { selector: 'p' }).closest('[data-slot="stat-card"]') as HTMLElement;
const teams = () =>
  within(
    screen.getByRole('heading', { name: 'Ekipler' }).closest('[data-slot="card"]') as HTMLElement,
  );
const tabs = () =>
  within(screen.getByRole('navigation', { name: 'Haberler ve duyurular' }))
    .getAllByRole('link')
    .map((link) => link.textContent);

describe('Sonuçlar', () => {
  it('draws the cards, charts and table from one answer', async () => {
    render(<NewsYearPage />);
    expect(await screen.findByText('14 haber, 15 duyuru')).toBeInTheDocument();
    expect(card('Yayımlanan')).toHaveTextContent("Geçen yıl 25 Aralık'a kadar yayımlananlar: 30");
    expect(card('Giden e-posta')).toHaveTextContent('Aynı kişi her haberde yeniden sayılır.');
    expect(card('Giden e-posta')).toHaveTextContent(
      "Geçen yıl 25 Aralık'a kadar yayımlananlar: 6.020",
    );
    const clicked = card('Bağlantıya tıklayan');
    // Of the 5115 tracked, not of the 8106 sent
    expect(clicked).toHaveTextContent('Takip edilen 5.115 alıcıda %15');
    expect(clicked).toHaveTextContent("Geçen yıl 25 Aralık'a kadar yayımlananlar: 512 (%13)");
    // The year before had no short links
    expect(card('Kısa link tıklaması')).not.toHaveTextContent('Geçen yıl');
    expect(clicked).toHaveTextContent('3 haber 10 kişiden az olduğu için orana girmedi.');

    // The months to come are not drawn as zeros
    expect(await screen.findByRole('figure', { name: 'Aylık yayın' })).toHaveTextContent(
      'Eyl=3+4, Eki=5+6, Kas=4+3, Ara=2+2',
    );
    expect(
      await screen.findByRole('figure', { name: 'Aylık kısa link tıklaması' }),
    ).toHaveTextContent('Haberin yayımlandığı aya göre Eyl=430, Eki=901, Kas=612, Ara=260');

    const top = screen.getByRole('link', { name: 'Hackathon takım başvurusu' });
    expect(top).toHaveAttribute('href', '/announcements/n2');
    expect(screen.getByRole('link', { name: /Yapay Zekâ Zirvesi/ })).toHaveAttribute(
      'href',
      '/news/n1',
    );
    expect(screen.getByText('Kısa link 57 · e-posta gösterilmiyor')).toBeInTheDocument();
    expect(asked).toEqual(['']);
    expect(tabs()).toContain('Sonuçlar');
  });

  it('draws the Teams by the measure chosen, one withheld in words', async () => {
    render(<NewsYearPage />);
    const measure = await screen.findByRole('combobox', { name: 'Ölçü' });
    const rows = () =>
      teams()
        .getAllByRole('listitem')
        .map((row) => row.textContent);
    expect(rows()).toEqual(['AIRLAB14', 'SKY LAB10', 'WEBLAB5']);
    await userEvent.selectOptions(measure, 'Bağlantıya tıklayan');
    expect(rows()).toEqual(['SKY LAB401', 'AIRLAB342', 'WEBLABGösterilmiyor']);
    expect(asked).toEqual(['']);
  });

  it('has every Team’s numbers in a table that is closed at first', async () => {
    render(<NewsYearPage />);
    const summary = await screen.findByText('Ekip tablosu', { selector: 'summary' });
    const details = summary.closest('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    const row = within(details).getByRole('rowheader', { name: 'WEBLAB', hidden: true });
    const cells = within(row.closest('tr') as HTMLElement).getAllByRole('cell', { hidden: true });
    expect(cells.map((cell) => cell.textContent)).toEqual([
      '3',
      '2',
      '96',
      'Gösterilmiyor',
      '—',
      '187',
    ]);
  });

  it('draws no Teams for one, no line without a Season before, and no 0 for a withheld count', async () => {
    years[''] = ok(FEW_YEAR);
    render(<NewsYearPage />);
    expect(await screen.findByText('1 haber, 2 duyuru')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Ekipler' })).toBeNull();
    expect(screen.queryByText(/Geçen yıl/)).toBeNull();
    const clicked = card('Bağlantıya tıklayan');
    expect(clicked).toHaveTextContent('Gösterilmiyor');
    expect(clicked).not.toHaveTextContent('Takip edilen');
  });

  it('has no line of a year before without News, and no months without a click', async () => {
    const none = { ...FEW_YEAR.totals, haber: 0, duyuru: 0, sent: 0, linkClicks: 0 };
    years[''] = ok({
      ...YEAR,
      previous: { ...YEAR.previous!, totals: none },
      byMonth: YEAR.byMonth.map((row) => ({ ...row, linkClicks: 0 })),
    });
    render(<NewsYearPage />);
    expect(await screen.findByText('14 haber, 15 duyuru')).toBeInTheDocument();
    expect(screen.queryByText(/Geçen yıl/)).toBeNull();
    const clicks = await screen.findByRole('figure', { name: 'Aylık kısa link tıklaması' });
    expect(clicks).toHaveTextContent('Tıklama yok');
    expect(await screen.findByRole('figure', { name: 'Aylık yayın' })).toHaveTextContent('Eyl=3+4');
  });

  it('gives a Leader their Teams, a mail not read yet as not known', async () => {
    signedIn({
      canApprove: false,
      canManage: false,
      canReadAll: false,
      reviewTeams: [{ id: 'g-AIRLAB', code: 'AIRLAB', path: '/ARGE/AIRLAB' }],
    } as Partial<NewsCapabilities>);
    years[''] = ok(LEADER_YEAR);
    render(<NewsYearPage />);
    await userEvent.selectOptions(
      await screen.findByRole('combobox', { name: 'Ölçü' }),
      'Giden e-posta',
    );
    expect(
      teams()
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual(['AIRLAB3.210', 'Bilgisayarlı GörüBilinmiyor']);
    expect(screen.queryByText('SKY LAB')).toBeNull();
  });

  it('reads the year of the address; the choice goes into it', async () => {
    mockSearch = 'season=s-2526';
    years['s-2526'] = ok(PAST_YEAR);
    const replace = jest.spyOn(window.history, 'replaceState').mockImplementation(() => undefined);
    render(<NewsYearPage />);
    await screen.findByText('14 haber, 15 duyuru');
    expect(card('Yayımlanan')).toHaveTextContent('2024-2025 yılında yayımlananlar: 11');
    expect(asked).toEqual(['?season=s-2526']);
    const year = screen.getByRole('combobox', { name: 'Yıl' });
    expect(year).toHaveDisplayValue('2025-2026');
    await userEvent.selectOptions(year, 'Yılı olmayanlar');
    expect(replace).toHaveBeenCalledWith(null, '', '/news/results?season=none');
    replace.mockRestore();
  });

  it('keeps the numbers while another year is read', async () => {
    years.none = ok(NO_YEAR);
    const { rerender } = render(<NewsYearPage />);
    await screen.findByText('14 haber, 15 duyuru');
    mockSearch = 'season=none';
    rerender(<NewsYearPage />);
    expect(screen.getByText('14 haber, 15 duyuru')).toBeInTheDocument();
    expect(await screen.findByText('2 haber, 1 duyuru')).toBeInTheDocument();
    expect(screen.queryByRole('figure')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Yıl' })).toHaveDisplayValue('Yılı olmayanlar');
  });

  it('says so of a year without News, and of one that is not there', async () => {
    years[''] = ok(EMPTY_YEAR);
    const { unmount } = render(<NewsYearPage />);
    expect(await screen.findByText('Bu yılda yayın yok')).toBeInTheDocument();
    unmount();
    mockSearch = 'season=gone';
    years.gone = refuses(404, 'news_season_not_found');
    render(<NewsYearPage />);
    expect(await screen.findByText('Bu yıl bulunamadı')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Yıl' })).toBeInTheDocument();
  });

  it('asks again when it failed', async () => {
    years[''] = refuses(503);
    render(<NewsYearPage />);
    const again = await screen.findByRole('button', { name: 'Tekrar dene' });
    years[''] = ok(YEAR);
    await userEvent.click(again);
    expect(await screen.findByText('14 haber, 15 duyuru')).toBeInTheDocument();
  });

  it('is not there for who may not read it, nor asked for', async () => {
    signedIn({ canApprove: false, canManage: false, canReadAll: false });
    render(<NewsYearPage />);
    expect(screen.queryByRole('combobox')).toBeNull();
    await act(async () => undefined);
    expect(asked).toEqual([]);
  });

  it('is not there over an older core or once core refuses, and the tab goes', async () => {
    for (const said of [refuses(404), refuses(400, 'invalid_id'), refuses(403, 'forbidden')]) {
      window.localStorage.setItem(SEEN_KEY, '1');
      years[''] = said;
      const { unmount } = render(<NewsYearPage />);
      await waitFor(() => expect(window.localStorage.getItem(SEEN_KEY)).toBeNull());
      await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull());
      unmount();
    }
  });
});

describe('the tab', () => {
  it('comes with core’s answer, and is not asked for again', async () => {
    const { unmount } = render(<NewsTabs active="/news" />);
    expect(tabs()).not.toContain('Sonuçlar');
    await waitFor(() => expect(tabs()).toContain('Sonuçlar'));
    unmount();
    render(<NewsTabs active="/announcements" />);
    await waitFor(() => expect(tabs()).toContain('Sonuçlar'));
    expect(asked).toEqual(['']);
  });

  it.each([refuses(404), refuses(400, 'invalid_id'), refuses(403), refuses(500), ok([])])(
    'is not there when core has none for them (%#)',
    async (said) => {
      years[''] = said;
      render(<NewsTabs active="/news" />);
      await waitFor(() => expect(asked).toEqual(['']));
      await act(async () => undefined);
      expect(tabs()).not.toContain('Sonuçlar');
    },
  );

  it('is not asked for a member', async () => {
    signedIn({ canApprove: false, canManage: false, canReadAll: false });
    window.localStorage.setItem(SEEN_KEY, '1');
    render(<NewsTabs active="/news" />);
    await act(async () => undefined);
    expect(asked).toEqual([]);
    expect(tabs()).not.toContain('Sonuçlar');
  });
});
