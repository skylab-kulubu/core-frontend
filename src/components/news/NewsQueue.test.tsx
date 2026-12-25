import { render, screen, within } from '@testing-library/react';
import React from 'react';
import NewsQueuePage from '@/app/(authorized)/(panel)/news/queue/page';
import { newsApi, type NewsCapabilities, type NewsSummary } from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';

let search = '';
let capabilities: CapabilitiesState;

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  usePathname: () => '/news/queue',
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
        surfaces: [
          { key: 'ana-site', name: 'Ana site' },
          { key: 'uygulama', name: 'SkyApp' },
        ],
        ...over,
      },
    },
  };
}

const HOUR = 60 * 60 * 1000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

function row(over: Partial<NewsSummary>): NewsSummary {
  return {
    id: 'n1',
    kind: 'haber',
    ownerTeamId: AIRLAB.id,
    ownerTeam: AIRLAB,
    slug: null,
    state: 'in_review',
    pendingState: 'in_review',
    title: 'Hackathon sonuçları',
    surfaces: ['ana-site'],
    publishAt: null,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-04T10:00:00Z',
    revision: 3,
    live: false,
    can: { read: true },
    publication: 'none',
    ...over,
  };
}

const approval = row({
  id: 'n-approval',
  title: 'Hackathon sonuçları',
  pending: {
    id: 'v2',
    number: 2,
    state: 'in_review',
    title: 'Hackathon sonuçları',
    surfaces: ['ana-site', 'uygulama'],
    emailRequested: true,
    changeNote: '',
    submittedBy: 'member',
    submittedAt: ago(60),
    leaderReviewedBy: 'leader',
    leaderReviewedAt: ago(50),
  },
});
const review = row({
  id: 'n-review',
  kind: 'duyuru',
  title: 'Atölye kayıtları açıldı',
  state: 'leader_review',
  pendingState: 'leader_review',
  pending: {
    id: 'v1',
    number: 1,
    state: 'leader_review',
    title: 'Atölye kayıtları açıldı',
    surfaces: ['ana-site'],
    emailRequested: false,
    changeNote: '',
    submittedBy: 'member2',
    submittedAt: ago(2),
  },
});
const draft = row({ id: 'n-draft', state: 'draft', pendingState: undefined, pending: undefined });
const PEOPLE = {
  member: { displayName: 'Ece Üye' },
  leader: { displayName: 'Lale Lider' },
  member2: { displayName: 'Mert Üye' },
};

function answer(view: string) {
  switch (view) {
    case 'queue':
      return { items: [approval], nextCursor: null, people: PEOPLE };
    case 'review':
      return { items: [review], nextCursor: null, people: PEOPLE };
    default:
      return { items: [approval, review, draft], nextCursor: null, people: PEOPLE };
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  search = '';
  (newsApi.list as jest.Mock).mockImplementation(async ({ view }: { view: string }) =>
    answer(view),
  );
});

const headers = () => screen.getAllByRole('columnheader').map((one) => one.textContent);

describe('Onay bekleyenler', () => {
  it('YK reads the approval queue and every Team’s review, the longest wait first, with names', async () => {
    capabilities = news({ canApprove: true, canManage: true, canReadAll: true });
    render(<NewsQueuePage />);
    const first = await screen.findByRole('link', { name: 'Hackathon sonuçları' });
    expect(newsApi.list).toHaveBeenCalledWith(expect.objectContaining({ view: 'queue' }));
    expect(newsApi.list).toHaveBeenCalledWith(expect.objectContaining({ view: 'review' }));
    const links = screen.getAllByRole('link', { name: /Hackathon|Atölye/ });
    expect(links.map((link) => link.textContent)).toEqual([
      expect.stringContaining('Hackathon sonuçları'),
      expect.stringContaining('Atölye kayıtları açıldı'),
    ]);
    expect(first).toHaveAttribute('href', '/news/n-approval');
    expect(screen.getByRole('link', { name: 'Atölye kayıtları açıldı' })).toHaveAttribute(
      'href',
      '/announcements/n-review',
    );
    expect(screen.getByText('Ece Üye')).toBeInTheDocument();
    expect(screen.getByText('Lale Lider')).toBeInTheDocument();
    expect(screen.getByText('Ana site, SkyApp · e-posta')).toBeInTheDocument();
    // 50 hours since the Leader forwarded it: past the 48-hour reminder
    expect(screen.getByText('2 gün')).toContainElement(
      screen.getByRole('img', { name: '48 saati geçti' }),
    );
    expect(screen.getByText('YK onayı')).toBeInTheDocument();
    expect(screen.getByText('Lider ön onayı')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^YK onayında/ })).toBeInTheDocument();
  });

  it('keeps one kind of wait on its view', async () => {
    capabilities = news({ canApprove: true, canManage: true, canReadAll: true });
    search = 'view=review';
    render(<NewsQueuePage />);
    expect(await screen.findByRole('link', { name: 'Atölye kayıtları açıldı' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Hackathon sonuçları' })).not.toBeInTheDocument();
  });

  it('a Leader reads their Teams’ review only', async () => {
    capabilities = news({
      writableTeams: [{ ...AIRLAB, basis: 'leader' }],
      reviewTeams: [AIRLAB],
    });
    render(<NewsQueuePage />);
    expect(await screen.findByRole('link', { name: 'Atölye kayıtları açıldı' })).toBeVisible();
    expect(newsApi.list).toHaveBeenCalledTimes(1);
    expect(newsApi.list).toHaveBeenCalledWith(expect.objectContaining({ view: 'review' }));
    expect(screen.queryByText('Salt okur')).not.toBeInTheDocument();
    // Nobody has passed one on yet: no column of dashes
    expect(headers()).toContain('Gönderen');
    expect(headers()).not.toContain('Ön onaylayan');
  });

  it('YK keeps every column, also where it names nobody', async () => {
    capabilities = news({ canApprove: true, canReadAll: true });
    (newsApi.list as jest.Mock).mockImplementation(async ({ view }: { view: string }) =>
      view === 'review' ? answer(view) : { items: [], nextCursor: null, people: PEOPLE },
    );
    render(<NewsQueuePage />);
    await screen.findByRole('link', { name: 'Atölye kayıtları açıldı' });
    expect(headers()).toEqual(expect.arrayContaining(['Gönderen', 'Ön onaylayan']));
  });

  it('DK reads every waiting version and is told the decisions are not theirs', async () => {
    capabilities = news({ canReadAll: true });
    render(<NewsQueuePage />);
    expect(await screen.findByRole('link', { name: 'Hackathon sonuçları' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Atölye kayıtları açıldı' })).toBeVisible();
    // The draft waits for no one
    expect(screen.getAllByRole('link', { name: /Hackathon|Atölye/ })).toHaveLength(2);
    expect(newsApi.list).toHaveBeenCalledWith(expect.objectContaining({ view: 'all' }));
    expect(screen.getByText('Salt okur')).toBeInTheDocument();
  });

  it('says nothing waits', async () => {
    capabilities = news({ canApprove: true, canManage: true, canReadAll: true });
    (newsApi.list as jest.Mock).mockResolvedValue({ items: [], nextCursor: null, people: {} });
    render(<NewsQueuePage />);
    expect(await screen.findByText('Onay bekleyen haber ya da duyuru yok')).toBeInTheDocument();
  });

  it('keeps out a member who decides nothing', () => {
    capabilities = news({ writableTeams: [{ ...AIRLAB, basis: 'member' }] });
    render(<NewsQueuePage />);
    expect(screen.queryByRole('link', { name: /Hackathon|Atölye/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Haberler ve duyurular' })).toBeNull();
    expect(newsApi.list).not.toHaveBeenCalled();
  });

  it('shows the queue tab beside the kinds to who decides', async () => {
    capabilities = news({ canApprove: true, canManage: true, canReadAll: true });
    render(<NewsQueuePage />);
    const tabs = await screen.findByRole('navigation', { name: 'Haberler ve duyurular' });
    expect(within(tabs).getByRole('link', { name: 'Onay bekleyenler' })).toHaveAttribute(
      'href',
      '/news/queue',
    );
    expect(within(tabs).getByRole('link', { name: 'Yayın durumu' })).toBeInTheDocument();
  });
});
