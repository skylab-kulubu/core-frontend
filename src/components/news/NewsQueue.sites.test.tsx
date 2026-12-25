import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import NewsQueuePage from '@/app/(authorized)/(panel)/news/queue/page';
import { ProblemError } from '@/lib/api/core';
import { newsApi, type NewsCapabilities, type NewsSiteRequest } from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';

const AIRLAB = {
  id: 'g-airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'Yapay Zekâ' },
};
const ARGE_TEAM = { id: 'g-arge', code: 'ARGE', path: '/UYELER/ARGE' };
const ARGE = { key: 'arge', name: 'AR-GE' };
let search = '';
let capabilities: CapabilitiesState;

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  usePathname: () => '/news/queue',
  useSearchParams: () => new URLSearchParams(search),
}));
jest.mock('@/lib/capabilities-context', () => ({ useCapabilities: () => capabilities }));
jest.mock('@/lib/api/news', () => ({
  ...jest.requireActual('@/lib/api/news'),
  newsApi: {
    list: jest.fn(),
    surfaces: jest.fn(),
    siteRequests: jest.fn(),
    siteRequestPreview: jest.fn(),
    acceptForSite: jest.fn(),
    declineForSite: jest.fn(),
  },
}));
jest.mock('@/lib/api/media', () => ({ mediaApi: { get: jest.fn() } }));
jest.mock('@/components/news/RichTextEditor', () => ({
  RichTextView: ({ html }: { html: string }) => <div>{html.replace(/<[^>]+>/g, '')}</div>,
}));

function news(over: Partial<NewsCapabilities> = {}): CapabilitiesState {
  return {
    status: 'ready',
    data: {
      news: {
        mode: 'on',
        writableTeams: [{ ...ARGE_TEAM, basis: 'leader', surfaces: ['ana-site', 'arge'] }],
        reviewTeams: [ARGE_TEAM],
        canApprove: false,
        canManage: false,
        canReadAll: false,
        surfaces: [{ key: 'ana-site', name: 'Ana site' }, ARGE],
        requestableSurfaces: [ARGE],
        sites: [ARGE],
        ...over,
      },
    },
  };
}

function request(over: Partial<NewsSiteRequest> = {}): NewsSiteRequest {
  return {
    newsId: 'n1',
    versionId: 'v1',
    versionNumber: 1,
    kind: 'haber',
    title: 'Hackathon sonuçları',
    summary: 'Kazananlar belli oldu',
    ownerTeam: AIRLAB,
    site: ARGE,
    state: 'waiting',
    askedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    onSite: false,
    canAnswer: true,
    ...over,
  };
}

const answers = (...items: NewsSiteRequest[]) =>
  (newsApi.siteRequests as jest.Mock).mockResolvedValue({
    items,
    people: { u1: { displayName: 'Lale Lider' } },
  });
const panel = () => screen.findByRole('dialog', { name: 'AR-GE isteği' });
const button = (name: string) => screen.queryByRole('button', { name });

beforeEach(() => {
  jest.clearAllMocks();
  search = '';
  capabilities = news();
  (newsApi.surfaces as jest.Mock).mockResolvedValue({ items: [] });
  (newsApi.list as jest.Mock).mockResolvedValue({ items: [], nextCursor: null, people: {} });
  (newsApi.siteRequestPreview as jest.Mock).mockResolvedValue({
    title: 'Hackathon sonuçları',
    summary: 'Kazananlar belli oldu',
    body: '<p>Yirmi dört saat sürdü.</p>',
    cover: null,
    gallery: null,
    attachments: null,
    links: null,
    cta: null,
    author: 'Yapay Zekâ',
    surfaces: [ARGE],
    canonicalUrl: '',
  });
  answers(request());
});

describe('What a Team’s site is asked', () => {
  it('its Leader finds the request on the queue without a link to the News, and accepts it', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<NewsQueuePage />);
    const row = await screen.findByRole('button', { name: 'Hackathon sonuçları · AR-GE' });
    expect(screen.queryByText('Onay bekleyen haber ya da duyuru yok')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Site istekleri/ })).toHaveTextContent('1');
    expect(screen.queryByRole('link', { name: /Hackathon/ })).not.toBeInTheDocument();
    // Neither is told of a request: the title has their room
    expect(screen.queryByText('Gönderen')).not.toBeInTheDocument();
    expect(screen.queryByText('Ön onaylayan')).not.toBeInTheDocument();
    expect(screen.getByText('Yayın yeri')).toBeInTheDocument();
    await user.click(row);
    search = window.location.search;
    expect(new URLSearchParams(search).get('panel')).toBe('n1:arge');
    rerender(<NewsQueuePage />);
    const side = await panel();
    expect(await within(side).findByText('Yirmi dört saat sürdü.')).toBeInTheDocument();
    expect(newsApi.siteRequestPreview).toHaveBeenCalledWith('n1', 'arge');
    expect(within(side).queryByRole('link')).not.toBeInTheDocument();
    const taken = request({
      state: 'accepted',
      decidedBy: 'u1',
      decidedAt: '2026-12-23T09:00:00Z',
    });
    answers(taken);
    (newsApi.acceptForSite as jest.Mock).mockResolvedValue(taken);
    await user.click(within(side).getByRole('button', { name: 'Kabul et' }));
    expect(newsApi.acceptForSite).toHaveBeenCalledWith('n1', 'arge', 'v1');
    expect(await within(side).findByText('Kabul etti')).toBeInTheDocument();
    expect(within(side).getByText(/Lale Lider/)).toBeInTheDocument();
    // The answer may still change until YK decides
    expect(button('Kabul et')).not.toBeInTheDocument();
    expect(button('Geri çevir')).toBeInTheDocument();
    // The pressed button is gone: the keyboard is on the site's answer
    await waitFor(() =>
      expect(within(side).getByText('Kabul etti').closest('p[tabindex]')).toHaveFocus(),
    );
  });

  it('declining asks why, and keeps what was typed when core does not take it', async () => {
    const user = userEvent.setup();
    search = 'panel=n1:arge';
    render(<NewsQueuePage />);
    await user.click(within(await panel()).getByRole('button', { name: 'Geri çevir' }));
    const question = await screen.findByRole('alertdialog');
    const send = within(question).getByRole('button', { name: 'Geri çevir' });
    await user.click(send);
    expect(await within(question).findByRole('alert')).toHaveTextContent('Gerekçe yaz.');
    expect(newsApi.declineForSite).not.toHaveBeenCalled();
    await user.type(within(question).getByLabelText('Gerekçe'), 'Konu dışı');
    (newsApi.declineForSite as jest.Mock).mockRejectedValueOnce(
      new ProblemError(503, 'x', { code: 'directory_unavailable' }),
    );
    await user.click(send);
    await waitFor(() =>
      expect(within(question).getByRole('alert')).toHaveTextContent('Ekip bilgisi okunamadı'),
    );
    expect(within(question).getByLabelText('Gerekçe')).toHaveValue('Konu dışı');
    const refused = request({ state: 'declined', note: 'Konu dışı' });
    answers(refused);
    (newsApi.declineForSite as jest.Mock).mockResolvedValue(refused);
    await user.click(send);
    expect(newsApi.declineForSite).toHaveBeenLastCalledWith('n1', 'arge', 'v1', 'Konu dışı');
    expect(await screen.findByText('Gerekçe: Konu dışı')).toBeInTheDocument();
  });

  it('shows the newer version when the one it answered is gone', async () => {
    const user = userEvent.setup();
    search = 'panel=n1:arge';
    render(<NewsQueuePage />);
    const side = await panel();
    (newsApi.acceptForSite as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'x', { code: 'news_version_changed' }),
    );
    answers(request({ versionId: 'v2', versionNumber: 2 }));
    await user.click(within(side).getByRole('button', { name: 'Kabul et' }));
    expect(await within(side).findByRole('status')).toHaveTextContent('Bekleyen sürüm değişti');
    await waitFor(() => expect(newsApi.siteRequestPreview).toHaveBeenCalledTimes(2));
    (newsApi.acceptForSite as jest.Mock).mockResolvedValue(request());
    await user.click(within(side).getByRole('button', { name: 'Kabul et' }));
    expect(newsApi.acceptForSite).toHaveBeenLastCalledWith('n1', 'arge', 'v2');
  });

  it('closes the request and says so when YK decided meanwhile', async () => {
    const user = userEvent.setup();
    search = 'panel=n1:arge';
    render(<NewsQueuePage />);
    const side = await panel();
    (newsApi.acceptForSite as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'x', { code: 'news_not_pending' }),
    );
    answers();
    await user.click(within(side).getByRole('button', { name: 'Kabul et' }));
    expect(
      await screen.findByText('Bu sürüm için karar verilmiş. Güncel hâli yüklendi.'),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('a list read before the answer does not undo it on screen', async () => {
    const user = userEvent.setup();
    search = 'panel=n1:arge';
    render(<NewsQueuePage />);
    const side = await panel();
    let late: (value: unknown) => void = () => undefined;
    (newsApi.siteRequests as jest.Mock)
      .mockReturnValueOnce(new Promise((resolve) => (late = resolve)))
      .mockRejectedValue(new ProblemError(503, 'x'));
    // The refresh is still on its way as they accept, and the read after the answer fails
    await user.click(screen.getByRole('button', { name: 'Yenile', hidden: true }));
    (newsApi.acceptForSite as jest.Mock).mockResolvedValue(request({ state: 'accepted' }));
    await user.click(within(side).getByRole('button', { name: 'Kabul et' }));
    expect(await within(side).findByText('Kabul etti')).toBeInTheDocument();
    await act(async () => late({ items: [request()] }));
    expect(within(side).getByText('Kabul etti')).toBeInTheDocument();
  });

  it('an error belongs to the request it was said for', async () => {
    const user = userEvent.setup();
    answers(request(), request({ newsId: 'n2', versionId: 'v2', title: 'İkinci haber' }));
    search = 'panel=n1:arge';
    const { rerender } = render(<NewsQueuePage />);
    const side = await panel();
    (newsApi.acceptForSite as jest.Mock).mockRejectedValue(new ProblemError(503, 'x'));
    await user.click(within(side).getByRole('button', { name: 'Kabul et' }));
    expect(await within(side).findByRole('alert')).toBeInTheDocument();
    search = 'panel=n2:arge';
    rerender(<NewsQueuePage />);
    await waitFor(() => expect(within(side).queryByRole('alert')).not.toBeInTheDocument());
  });

  it('warns before declining that the version on the site goes too', async () => {
    const user = userEvent.setup();
    answers(request({ onSite: true }));
    search = 'panel=n1:arge';
    render(<NewsQueuePage />);
    await user.click(within(await panel()).getByRole('button', { name: 'Geri çevir' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(
      'sitendeki önceki sürüm de kalkar',
    );
  });

  it('DK reads a request without the answers', async () => {
    capabilities = news({ writableTeams: [], reviewTeams: [], canReadAll: true, sites: [] });
    answers(request({ canAnswer: false }));
    search = 'view=site&panel=n1:arge';
    render(<NewsQueuePage />);
    const side = await panel();
    expect(await within(side).findByText('Yirmi dört saat sürdü.')).toBeInTheDocument();
    expect(within(side).queryByRole('button', { name: 'Kabul et' })).not.toBeInTheDocument();
    expect(within(side).queryByRole('button', { name: 'Geri çevir' })).not.toBeInTheDocument();
  });

  it('a failed read leaves the rest of the queue and offers to try again', async () => {
    const user = userEvent.setup();
    (newsApi.siteRequests as jest.Mock).mockRejectedValueOnce(new ProblemError(503, 'x'));
    render(<NewsQueuePage />);
    const retry = await screen.findByRole('button', { name: 'Tekrar dene' });
    expect(screen.queryByText('Onay bekleyen haber ya da duyuru yok')).not.toBeInTheDocument();
    await user.click(retry);
    expect(
      await screen.findByRole('button', { name: 'Hackathon sonuçları · AR-GE' }),
    ).toBeInTheDocument();
  });

  it('asks an older core nothing', async () => {
    capabilities = news({ sites: undefined, requestableSurfaces: undefined });
    render(<NewsQueuePage />);
    expect(await screen.findByText('Onay bekleyen haber ya da duyuru yok')).toBeInTheDocument();
    expect(newsApi.siteRequests).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Site istekleri/ })).not.toBeInTheDocument();
  });
});
