import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import AnnouncementHistoryPage from '@/app/(authorized)/(panel)/announcements/[id]/history/page';
import NewsHistoryPage from '@/app/(authorized)/(panel)/news/[id]/history/page';
import { ProblemError } from '@/lib/api/core';
import { newsApi, type NewsCapabilities, type NewsVersion, type NewsView } from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';

const ID = '11111111-2222-3333-4444-555555555555';
const push = jest.fn();
const replace = jest.fn();
let capabilities: CapabilitiesState;

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push }),
  useParams: () => ({ id: ID }),
  usePathname: () => `/news/${ID}/history`,
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'yk', groups: [], roles: [] } }),
}));
jest.mock('@/lib/capabilities-context', () => ({
  useCapabilities: () => capabilities,
}));
jest.mock('@/lib/api/news', () => ({
  ...jest.requireActual('@/lib/api/news'),
  newsApi: {
    get: jest.fn(),
    list: jest.fn(),
    versions: jest.fn(),
    events: jest.fn(),
    diff: jest.fn(),
    restoreVersion: jest.fn(),
  },
}));

const AIRLAB = {
  id: 'g-airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'Yapay Zekâ' },
};

function caps(over: Partial<NewsCapabilities> = {}): CapabilitiesState {
  return {
    status: 'ready',
    data: {
      news: {
        mode: 'on',
        writableTeams: [],
        reviewTeams: [],
        canApprove: true,
        canManage: true,
        canReadAll: true,
        surfaces: [
          { key: 'ana-site', name: 'Ana site' },
          { key: 'uygulama', name: 'SkyApp' },
        ],
        ...over,
      },
    },
  };
}

function live(): NewsVersion {
  return {
    id: 'v2',
    newsId: ID,
    number: 2,
    state: 'live',
    createdAt: '2026-12-02T10:00:00Z',
    updatedAt: '2026-12-02T10:00:00Z',
    title: 'Hackathon sonuçları',
    summary: 'Kazananlar',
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
    changeNote: 'Başlık düzeltildi',
  };
}

function record(over: Partial<NewsView> = {}): NewsView {
  return {
    id: ID,
    kind: 'haber',
    ownerTeamId: AIRLAB.id,
    ownerTeam: AIRLAB,
    slug: 'hackathon-sonuclari',
    source: 'panel',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-02T10:00:00Z',
    revision: 7,
    draft: null,
    pending: null,
    live: live(),
    inscribed: { state: 'live' },
    state: 'live',
    publication: 'live',
    can: { read: true, write: true, restrict: true, unpublish: true, archive: true },
    people: { yk: { displayName: 'Yasin YK' } },
    ...over,
  };
}

const PEOPLE = {
  member: { displayName: 'Ece Üye' },
  leader: { displayName: 'Lale Lider' },
  yk: { displayName: 'Yasin YK' },
};

beforeEach(() => {
  jest.clearAllMocks();
  capabilities = caps();
  (newsApi.get as jest.Mock).mockResolvedValue(record());
  (newsApi.versions as jest.Mock).mockResolvedValue({
    items: [
      {
        id: 'v2',
        number: 2,
        state: 'live',
        approval: 'approved',
        title: 'Hackathon sonuçları',
        changeNote: 'Başlık düzeltildi',
        surfaces: ['ana-site'],
        submittedBy: 'member',
        submittedAt: '2026-12-02T08:00:00Z',
        leaderReviewedBy: 'leader',
        leaderReviewedAt: '2026-12-02T09:00:00Z',
        decidedBy: 'yk',
        decidedAt: '2026-12-02T10:00:00Z',
        selfApproved: false,
        publishedAt: '2026-12-02T10:00:00Z',
        createdAt: '2026-12-02T07:00:00Z',
        updatedAt: '2026-12-02T10:00:00Z',
      },
      {
        id: 'v1',
        number: 1,
        state: 'returned',
        title: 'Hackaton sonuçları',
        changeNote: '',
        surfaces: ['ana-site', 'uygulama'],
        submittedBy: 'member',
        submittedAt: '2026-12-01T10:00:00Z',
        decidedBy: 'yk',
        decidedAt: '2026-12-01T12:00:00Z',
        decisionNote: 'Başlıkta yazım hatası',
        selfApproved: false,
        createdAt: '2026-12-01T09:00:00Z',
        updatedAt: '2026-12-01T12:00:00Z',
      },
    ],
    people: PEOPLE,
  });
  (newsApi.events as jest.Mock).mockResolvedValue({
    items: [
      {
        id: 'e1',
        newsId: ID,
        kind: 'submitted',
        occurredAt: '2026-12-01T10:00:00Z',
        actorId: 'member',
        actorBasis: 'member',
        versionNumber: 1,
        source: 'panel',
        selfApproved: false,
      },
      {
        id: 'e2',
        newsId: ID,
        kind: 'returned',
        occurredAt: '2026-12-01T12:00:00Z',
        actorId: 'yk',
        actorBasis: 'approver',
        versionNumber: 1,
        source: 'panel',
        selfApproved: false,
        note: 'Başlıkta yazım hatası',
      },
      {
        id: 'e3',
        newsId: ID,
        kind: 'approved',
        occurredAt: '2026-12-02T10:00:00Z',
        actorId: 'yk',
        actorBasis: 'approver',
        versionNumber: 2,
        source: 'panel',
        surfaces: ['ana-site'],
        selfApproved: true,
      },
      {
        id: 'e4',
        newsId: ID,
        kind: 'synced',
        occurredAt: '2026-12-02T10:00:05Z',
        actorBasis: 'system',
        source: 'system',
        selfApproved: false,
      },
    ],
    people: PEOPLE,
  });
});

describe('Geçmiş', () => {
  it('lists the versions with who sent, reviewed and decided each, and the notes', async () => {
    render(<NewsHistoryPage />);
    expect(await screen.findByText('Sürüm 2')).toBeInTheDocument();
    expect(screen.getAllByText(/Gönderen: Ece Üye/)).toHaveLength(2);
    expect(screen.getAllByText(/Ön onay: Lale Lider/)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/Karar: Yasin YK/)).toHaveLength(2);
    expect(screen.getByText('Değişiklik notu: Başlık düzeltildi')).toBeInTheDocument();
    expect(screen.getAllByText('Not: Başlıkta yazım hatası').length).toBeGreaterThan(0);
    expect(screen.getByText('Geri gönderildi')).toBeInTheDocument();
    const tabs = screen.getByRole('navigation', { name: 'Hackathon sonuçları' });
    expect(within(tabs).getByRole('link', { name: 'İçerik' })).toHaveAttribute(
      'href',
      `/news/${ID}`,
    );
  });

  it('shows the audit record, the latest first, naming people and the self-approval', async () => {
    render(<NewsHistoryPage />);
    const audit = (await screen.findByRole('heading', { name: 'Kayıt' })).closest(
      '[data-slot="card"]',
    ) as HTMLElement;
    await within(audit).findByText('Sitelere yazıldı');
    const text = audit.textContent ?? '';
    expect(text.indexOf('Sitelere yazıldı')).toBeLessThan(text.indexOf('Onaylandı'));
    expect(text.indexOf('Onaylandı')).toBeLessThan(text.indexOf('YK geri gönderdi'));
    expect(audit).toHaveTextContent('Yasin YK (YK) · Sürüm 2 · kendi onayı · Ana site');
    expect(audit).toHaveTextContent('Ece Üye (ekip üyesi) · Sürüm 1');
    expect(audit).toHaveTextContent('Sistem');
  });

  it('names a site’s answer and the end of its pin', async () => {
    const row = (id: string, kind: string, note?: string) => ({
      id,
      newsId: ID,
      kind,
      occurredAt: '2026-12-02T10:00:00Z',
      actorBasis: 'leader',
      versionNumber: 2,
      source: 'panel',
      surfaces: ['ana-site'],
      selfApproved: false,
      note,
    });
    (newsApi.events as jest.Mock).mockResolvedValue({
      items: [
        row('e1', 'surface_declined', 'Konu dışı'),
        row('e2', 'surface_pinned', 'until 2026-12-30T09:00:00Z'),
      ],
      people: PEOPLE,
    });
    render(<NewsHistoryPage />);
    expect(await screen.findByText('Site geri çevirdi')).toBeInTheDocument();
    expect(screen.getByText('Not: Konu dışı')).toBeInTheDocument();
    expect(screen.getByText('Sitede sabitlendi')).toBeInTheDocument();
    expect(screen.getByText('Bitiş: 30 Ara 2026 12:00')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('until');
  });

  it('shows a version’s change from the one before', async () => {
    const user = userEvent.setup();
    (newsApi.diff as jest.Mock).mockResolvedValue({
      from: 1,
      to: 2,
      changes: [
        { field: 'title', from: 'Hackaton sonuçları', to: 'Hackathon sonuçları' },
        { field: 'surfaces', from: ['ana-site', 'uygulama'], to: ['ana-site'] },
      ],
      classification: { restrictive: ['surfaces'], expansive: ['title'] },
    });
    render(<NewsHistoryPage />);
    await user.click(await screen.findByRole('button', { name: 'Sürüm 1 ile farkı' }));
    await waitFor(() => expect(newsApi.diff).toHaveBeenCalledWith(ID, 1, 2));
    const table = await screen.findByRole('table');
    expect(table).toHaveTextContent('Yayın yeri');
    expect(table).toHaveTextContent('Ana site, SkyApp');
    expect(screen.getByText('YK onayı gerektiren değişiklik: Başlık.')).toBeInTheDocument();
  });

  it('opens a new draft from an old version with the revision read, then goes to the editor', async () => {
    const user = userEvent.setup();
    (newsApi.restoreVersion as jest.Mock).mockResolvedValue(record());
    render(<NewsHistoryPage />);
    const restore = await screen.findAllByRole('button', { name: 'Bu sürümden taslak' });
    await user.click(restore[1]);
    const dialog = await screen.findByRole('alertdialog', {
      name: "Sürüm 1'den yeni taslak açılsın mı?",
    });
    await user.click(within(dialog).getByRole('button', { name: 'Taslak aç' }));
    await waitFor(() => expect(newsApi.restoreVersion).toHaveBeenCalledWith(ID, 1, 7));
    expect(push).toHaveBeenCalledWith(`/news/${ID}`);
  });

  it('DK reads the history and restores nothing', async () => {
    capabilities = caps({ canApprove: false, canManage: false });
    (newsApi.get as jest.Mock).mockResolvedValue(record({ can: { read: true } }));
    render(<NewsHistoryPage />);
    expect(await screen.findByText('Sürüm 2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bu sürümden taslak' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sürüm 1 ile farkı' })).toBeInTheDocument();
  });

  it('sends a haber opened under Duyurular to its own history', async () => {
    render(<AnnouncementHistoryPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/news/${ID}/history`));
  });

  it('reads the record again when it changed before the restore, and says so', async () => {
    const user = userEvent.setup();
    (newsApi.restoreVersion as jest.Mock).mockRejectedValue(
      new ProblemError(412, 'Precondition Failed', { code: 'news_version_conflict' }),
    );
    render(<NewsHistoryPage />);
    const restore = await screen.findAllByRole('button', { name: 'Bu sürümden taslak' });
    await user.click(restore[0]);
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Taslak aç' }));
    expect(
      await screen.findByText('Bu kayıt başka bir yerde değişti. Yenileyip devam et.'),
    ).toBeInTheDocument();
    expect(newsApi.get).toHaveBeenCalledTimes(2);
    expect(push).not.toHaveBeenCalled();
  });
});
