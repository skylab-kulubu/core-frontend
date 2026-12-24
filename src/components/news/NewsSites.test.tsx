import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import NewsSitePage from '@/app/(authorized)/(panel)/news/site/page';
import { ProblemError } from '@/lib/api/core';
import { newsApi, type NewsCapabilities, type NewsSiteItem } from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';

const AIRLAB = { id: 'g-airlab', code: 'AIRLAB', path: '/UYELER/ARGE/AIRLAB' };
const ARTLAB_TEAM = { id: 'g-artlab', code: 'ARTLAB', path: '/UYELER/ARGE/ARTLAB' };
const ARTLAB = { key: 'artlab', name: 'ARTLAB' };
const ARGE = { key: 'arge', name: 'AR-GE' };
let search = '';
let capabilities: CapabilitiesState;

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  usePathname: () => '/news/site',
  useSearchParams: () => new URLSearchParams(search),
}));
jest.mock('@/lib/capabilities-context', () => ({ useCapabilities: () => capabilities }));
jest.mock('@/lib/api/news', () => ({
  ...jest.requireActual('@/lib/api/news'),
  newsApi: {
    siteNews: jest.fn(),
    removeFromSite: jest.fn(),
    pinOnSite: jest.fn(),
    unpinOnSite: jest.fn(),
  },
}));

function news(over: Partial<NewsCapabilities> = {}): CapabilitiesState {
  return {
    status: 'ready',
    data: {
      news: {
        mode: 'on',
        writableTeams: [{ ...ARTLAB_TEAM, basis: 'leader', surfaces: ['artlab'] }],
        reviewTeams: [ARTLAB_TEAM],
        canApprove: false,
        canManage: false,
        canReadAll: false,
        surfaces: [ARTLAB],
        requestableSurfaces: [ARTLAB, ARGE],
        sites: [ARTLAB],
        ...over,
      },
    },
  };
}

const item = (over: Partial<NewsSiteItem>): NewsSiteItem => ({
  newsId: 'n1',
  kind: 'haber',
  title: 'Hackathon sonuçları',
  ownerTeam: AIRLAB,
  live: true,
  publishedAt: '2026-12-20T09:00:00Z',
  ...over,
});
const PINNED_UNTIL = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
const own = item({ newsId: 'n2', title: 'Sergi açıldı', ownerTeam: ARTLAB_TEAM });
const pinned = item({ newsId: 'n3', title: 'Atölye takvimi', pinnedUntil: PINNED_UNTIL });
const later = item({
  newsId: 'n4',
  title: 'Yılbaşı duyurusu',
  live: false,
  publishedAt: undefined,
  scheduledAt: '2026-12-31T09:00:00Z',
});

function site(items: NewsSiteItem[], over = {}) {
  return {
    site: ARTLAB,
    items,
    pinned: {
      limit: 3,
      items: items
        .filter((row) => row.pinnedUntil)
        .map((row) => ({ id: row.newsId, pinnedUntil: row.pinnedUntil })),
    },
    canManage: true,
    nextCursor: null,
    ...over,
  };
}

async function choose(user: ReturnType<typeof userEvent.setup>, row: string, action: string) {
  await user.click(await screen.findByRole('button', { name: `${row}: eylemler` }));
  await user.click(await screen.findByRole('menuitem', { name: action }));
  return screen.findByRole('alertdialog');
}

beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

beforeEach(() => {
  jest.clearAllMocks();
  search = '';
  capabilities = news();
  (newsApi.siteNews as jest.Mock).mockResolvedValue(site([item({}), own, pinned, later]));
});

describe('Sitemiz', () => {
  it('a Leader sees what their site shows, the pinned first; another Team’s News has no link', async () => {
    render(<NewsSitePage />);
    expect(await screen.findByText('Hackathon sonuçları')).toBeInTheDocument();
    expect(newsApi.siteNews).toHaveBeenCalledWith('artlab', undefined);
    const text = document.body.textContent ?? '';
    expect(text.indexOf('Atölye takvimi')).toBeLessThan(text.indexOf('Hackathon sonuçları'));
    expect(screen.getByText('ARTLAB: 1/3 sabit haber')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sergi açıldı' })).toHaveAttribute('href', '/news/n2');
    expect(screen.queryByRole('link', { name: 'Hackathon sonuçları' })).not.toBeInTheDocument();
    // Beside the row, and under its title on phones
    expect(screen.getAllByText('Zamanlandı')).toHaveLength(2);
    const tabs = screen.getByRole('navigation', { name: 'Haberler ve duyurular' });
    expect(within(tabs).getByRole('link', { name: 'Sitemiz' })).toBeInTheDocument();
  });

  it('takes one off the site, the reason optional', async () => {
    const user = userEvent.setup();
    render(<NewsSitePage />);
    const question = await choose(user, 'Hackathon sonuçları', 'Siteden kaldır');
    expect(question).toHaveTextContent('Başka yayın yerlerinde kalır');
    await user.type(within(question).getByRole('textbox'), 'Eskidi');
    (newsApi.siteNews as jest.Mock).mockResolvedValue(site([own]));
    await user.click(within(question).getByRole('button', { name: 'Siteden kaldır' }));
    expect(newsApi.removeFromSite).toHaveBeenCalledWith('n1', 'artlab', 'Eskidi');
    await waitFor(() => expect(screen.queryByText('Hackathon sonuçları')).not.toBeInTheDocument());
  });

  it('pins one for a week at first, and keeps the question open when three are pinned', async () => {
    const user = userEvent.setup();
    (newsApi.pinOnSite as jest.Mock).mockRejectedValueOnce(
      new ProblemError(409, 'x', { code: 'news_pin_limit' }),
    );
    render(<NewsSitePage />);
    const question = await choose(user, 'Hackathon sonuçları', 'Sabitle');
    const save = within(question).getByRole('button', { name: 'Sabitle' });
    await user.click(save);
    expect(await within(question).findByRole('alert')).toHaveTextContent('3 sabit haber var');
    // Someone else's pins: the list behind is read again
    expect(newsApi.siteNews).toHaveBeenCalledTimes(2);
    const [id, surface, until] = (newsApi.pinOnSite as jest.Mock).mock.calls[0];
    expect([id, surface]).toEqual(['n1', 'artlab']);
    const days = (Date.parse(until) - Date.now()) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);
    // Past thirty days core would refuse: said before it is sent
    const end = within(question).getByLabelText('Sabitleme bitişi');
    await user.clear(end);
    await user.type(end, '01.01.2099 10:00');
    await user.click(save);
    await waitFor(() =>
      expect(within(question).getByRole('alert')).toHaveTextContent('30 günü geçmemeli'),
    );
    expect(newsApi.pinOnSite).toHaveBeenCalledTimes(1);
  });

  it('ends a pin early; one waiting for its time cannot be pinned', async () => {
    const user = userEvent.setup();
    render(<NewsSitePage />);
    const question = await choose(user, 'Atölye takvimi', 'Sabitlemeyi kaldır');
    await user.click(within(question).getByRole('button', { name: 'Sabitlemeyi kaldır' }));
    await waitFor(() => expect(newsApi.unpinOnSite).toHaveBeenCalledWith('n3', 'artlab'));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Yılbaşı duyurusu: eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Siteden kaldır' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Sabitle' })).not.toBeInTheDocument();
  });

  it('reads the site again when the News left it meanwhile', async () => {
    const user = userEvent.setup();
    (newsApi.removeFromSite as jest.Mock).mockRejectedValue(new ProblemError(404, 'x'));
    render(<NewsSitePage />);
    const question = await choose(user, 'Hackathon sonuçları', 'Siteden kaldır');
    await user.click(within(question).getByRole('button', { name: 'Siteden kaldır' }));
    expect(
      await screen.findByText('Site bu arada değişti. Güncel hâli yüklendi.'),
    ).toBeInTheDocument();
    expect(newsApi.siteNews).toHaveBeenCalledTimes(2);
  });

  it('reads on past the News read at once when asked', async () => {
    const user = userEvent.setup();
    const titled = (n: number) => item({ newsId: `s${n}`, title: `Haber ${n}` });
    for (let n = 1; n <= 5; n += 1)
      (newsApi.siteNews as jest.Mock).mockResolvedValueOnce(
        site([titled(n)], { nextCursor: `c${n}` }),
      );
    render(<NewsSitePage />);
    expect(await screen.findByText(/İlk 5 kayıt listelendi/)).toBeInTheDocument();
    (newsApi.siteNews as jest.Mock).mockRejectedValueOnce(new ProblemError(503, 'x'));
    await user.click(screen.getByRole('button', { name: 'Daha fazla' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    (newsApi.siteNews as jest.Mock).mockResolvedValueOnce(site([titled(1)], { nextCursor: 'c5' }));
    (newsApi.siteNews as jest.Mock).mockResolvedValueOnce(site([], { nextCursor: 'c5' }));
    (newsApi.siteNews as jest.Mock).mockResolvedValueOnce(site([], { nextCursor: 'c5' }));
    (newsApi.siteNews as jest.Mock).mockResolvedValueOnce(site([], { nextCursor: 'c5' }));
    (newsApi.siteNews as jest.Mock).mockResolvedValueOnce(site([], { nextCursor: 'c5' }));
    await user.click(screen.getByRole('button', { name: 'Yenile' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(await screen.findByText(/İlk 1 kayıt listelendi/)).toBeInTheDocument();
    (newsApi.siteNews as jest.Mock).mockResolvedValueOnce(site([titled(6)]));
    await user.click(screen.getByRole('button', { name: 'Daha fazla' }));
    expect(await screen.findByText('Haber 6')).toBeInTheDocument();
    expect(newsApi.siteNews).toHaveBeenLastCalledWith('artlab', 'c5');
    expect(screen.getByText('Haber 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Daha fazla' })).not.toBeInTheDocument();
  });

  it('who answers for several sites picks one', async () => {
    capabilities = news({ sites: [ARTLAB, ARGE] });
    search = 'view=arge';
    render(<NewsSitePage />);
    await waitFor(() => expect(newsApi.siteNews).toHaveBeenCalledWith('arge', undefined));
    expect(screen.getByRole('button', { name: 'ARTLAB' })).toBeInTheDocument();
  });

  it('keeps out who answers for no site, and an older core', () => {
    capabilities = news({ sites: undefined });
    render(<NewsSitePage />);
    expect(newsApi.siteNews).not.toHaveBeenCalled();
    expect(screen.queryByRole('navigation', { name: 'Haberler ve duyurular' })).toBeNull();
  });
});
