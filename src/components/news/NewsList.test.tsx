import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import AnnouncementsPage from '@/app/(authorized)/(panel)/announcements/page';
import NewsPage from '@/app/(authorized)/(panel)/news/page';
import { ProblemError } from '@/lib/api/core';
import { newsApi, type NewsCapabilities, type NewsSummary } from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';
import { sceneTitle } from '@/test/error-scenes';

let pathname = '/news';
let search = '';
let capabilities: CapabilitiesState;

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(search),
}));
jest.mock('@/lib/capabilities-context', () => ({
  useCapabilities: () => capabilities,
}));
jest.mock('@/lib/api/news', () => ({
  ...jest.requireActual('@/lib/api/news'),
  newsApi: { list: jest.fn() },
}));

const AIRLAB = {
  id: 'g-airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'Yapay Zekâ' },
};

function news(over: Partial<NewsCapabilities> = {}): CapabilitiesState {
  return {
    status: 'ready',
    data: {
      news: {
        mode: 'on',
        writableTeams: [],
        reviewTeams: [],
        canApprove: false,
        canManage: false,
        canReadAll: false,
        surfaces: [],
        ...over,
      },
    },
  };
}

function row(over: Partial<NewsSummary>): NewsSummary {
  return {
    id: 'n1',
    kind: 'haber',
    ownerTeamId: AIRLAB.id,
    ownerTeam: AIRLAB,
    slug: null,
    state: 'draft',
    title: 'Başlık',
    surfaces: ['ana-site'],
    publishAt: null,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    revision: 1,
    live: false,
    can: {},
    ...over,
  };
}

const ROWS: NewsSummary[] = [
  row({
    id: 'n1',
    title: 'Hackathon sonuçları',
    state: 'live',
    live: true,
    updatedAt: '2026-12-03T10:00:00Z',
  }),
  row({ id: 'n2', title: 'Yeni ekip üyeleri', state: 'draft', updatedAt: '2026-12-02T10:00:00Z' }),
  row({
    id: 'n3',
    title: 'Atölye özeti',
    state: 'draft',
    pendingState: 'in_review',
    updatedAt: '2026-12-04T10:00:00Z',
  }),
];

function at(path: string, query = '') {
  pathname = path;
  search = query;
  window.history.replaceState(null, '', query ? `${path}?${query}` : path);
}

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  at('/news');
  capabilities = news({ canReadAll: true, canApprove: true, canManage: true });
  (newsApi.list as jest.Mock).mockResolvedValue({ items: ROWS, nextCursor: null });
});

describe('Haberler ve duyurular', () => {
  it('lists core’s haber records under the area’s title, with Haberler and Duyurular as tabs', async () => {
    render(<NewsPage />);
    expect(screen.getByRole('heading', { name: 'Haberler ve duyurular' })).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Haberler ve duyurular' });
    expect(within(tabs).getByRole('link', { name: 'Haberler' })).toHaveAttribute('href', '/news');
    expect(within(tabs).getByRole('link', { name: 'Duyurular' })).toHaveAttribute(
      'href',
      '/announcements',
    );
    expect(within(tabs).getByRole('link', { name: 'Haberler' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await screen.findByRole('link', { name: 'Hackathon sonuçları' })).toHaveAttribute(
      'href',
      '/news/n1',
    );
    expect(newsApi.list).toHaveBeenCalledWith({
      view: 'all',
      kind: 'haber',
      limit: 100,
      cursor: undefined,
    });
  });

  it('reads the duyuru records on Duyurular, each opening under its own address', async () => {
    at('/announcements');
    (newsApi.list as jest.Mock).mockResolvedValue({
      items: [row({ id: 'd1', kind: 'duyuru', title: 'Kayıtlar açıldı' })],
      nextCursor: null,
    });
    render(<AnnouncementsPage />);
    expect(await screen.findByRole('link', { name: 'Kayıtlar açıldı' })).toHaveAttribute(
      'href',
      '/announcements/d1',
    );
    expect(newsApi.list).toHaveBeenCalledWith(expect.objectContaining({ kind: 'duyuru' }));
    const bar = screen.getByRole('group', { name: 'Duyurular komutları' });
    expect(within(bar).getByRole('link', { name: /Duyuru ekle/ })).toHaveAttribute(
      'href',
      '/announcements/new',
    );
  });

  it('writes each row’s status and the latest change first', async () => {
    render(<NewsPage />);
    await screen.findByRole('link', { name: 'Atölye özeti' });
    const titles = screen
      .getAllByRole('link')
      .map((link) => link.textContent)
      .filter((text) => ROWS.some((r) => text?.includes(r.title)));
    expect(titles[0]).toContain('Atölye özeti');
    // The chips in the rows, beside the views of the same names
    const chips = (text: string) =>
      screen.getAllByText(text).filter((node) => node.closest('button') === null);
    expect(chips('Onayda')).toHaveLength(1);
    expect(chips('Yayında')).toHaveLength(1);
    expect(chips('Taslak')).toHaveLength(1);
  });

  it('narrows to those waiting for a decision, kept in the address', async () => {
    const pointer = userEvent.setup();
    at('/news', 'view=waiting');
    render(<NewsPage />);
    expect(await screen.findByRole('link', { name: 'Atölye özeti' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Hackathon sonuçları' })).not.toBeInTheDocument();
    await pointer.click(screen.getByRole('button', { name: /^Tümü/ }));
    expect(window.location.search).toBe('');
  });

  it('reads the Teams a Leader leads and their own, follows the pages, and drops repeats', async () => {
    capabilities = news({ writableTeams: [{ ...AIRLAB, basis: 'leader' }], reviewTeams: [AIRLAB] });
    (newsApi.list as jest.Mock).mockImplementation(async ({ view, cursor }) => {
      if (view === 'team' && !cursor) return { items: [ROWS[0]], nextCursor: 'c2' };
      if (view === 'team') return { items: [ROWS[1]], nextCursor: null };
      return { items: [ROWS[1], ROWS[2]], nextCursor: null };
    });
    render(<NewsPage />);
    await screen.findByRole('link', { name: 'Atölye özeti' });
    expect(
      (newsApi.list as jest.Mock).mock.calls.map(([params]) => [params.view, params.cursor]),
    ).toEqual([
      ['team', undefined],
      ['team', 'c2'],
      ['mine', undefined],
    ]);
    expect(screen.getAllByRole('link', { name: 'Yeni ekip üyeleri' })).toHaveLength(1);
  });

  it('offers no new record to one who writes none', async () => {
    capabilities = news({ canReadAll: true });
    render(<NewsPage />);
    await screen.findByRole('link', { name: 'Hackathon sonuçları' });
    expect(screen.queryByRole('link', { name: /Haber ekle/ })).not.toBeInTheDocument();
  });

  it('says core’s refusal in Turkish, with a retry', async () => {
    const pointer = userEvent.setup();
    (newsApi.list as jest.Mock).mockRejectedValueOnce(
      new ProblemError(403, 'Forbidden', { code: 'news_view_not_allowed' }),
    );
    render(<NewsPage />);
    expect(await screen.findByText('Bu listeyi görme yetkin yok.')).toBeInTheDocument();
    await pointer.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByRole('link', { name: 'Hackathon sonuçları' })).toBeInTheDocument();
  });

  it('keeps out one with no News to do, and says so when the switch is off', () => {
    capabilities = news();
    const { unmount } = render(<NewsPage />);
    expect(screen.getByRole('heading', { name: sceneTitle('forbidden') })).toBeInTheDocument();
    unmount();
    capabilities = { status: 'ready', data: { news: { mode: 'off' } as NewsCapabilities } };
    render(<NewsPage />);
    expect(screen.getByText('Haber ve duyuru yazımı kapalı')).toBeInTheDocument();
    expect(newsApi.list).not.toHaveBeenCalled();
  });
});
