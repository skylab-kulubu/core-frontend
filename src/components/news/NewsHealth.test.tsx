import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import NewsHealthPage from '@/app/(authorized)/(panel)/news/health/page';
import { ProblemError } from '@/lib/api/core';
import { newsApi, type NewsCapabilities } from '@/lib/api/news';
import type { CapabilitiesState } from '@/lib/capabilities-context';

let capabilities: CapabilitiesState;

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  usePathname: () => '/news/health',
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/capabilities-context', () => ({
  useCapabilities: () => capabilities,
}));
jest.mock('@/lib/api/news', () => ({
  ...jest.requireActual('@/lib/api/news'),
  newsApi: { list: jest.fn(), consistencyReport: jest.fn(), runConsistencyCheck: jest.fn() },
}));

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
        surfaces: [],
        ...over,
      },
    },
  };
}

const REPORT = {
  id: 'c1',
  trigger: 'nightly',
  startedAt: '2026-12-05T01:15:00Z',
  finishedAt: '2026-12-05T01:15:04Z',
  counts: { live: 21, archived: 3, checked: 24, pending: 1, missing: 1 },
  differences: [
    { kind: 'missing', newsId: 'n9', slug: 'atolye-duyurusu' },
    { kind: 'stale', newsId: 'n8', slug: 'eski-ad' },
  ],
  refreshed: 1,
  reapplied: 0,
};

beforeEach(() => {
  jest.clearAllMocks();
  capabilities = caps();
  (newsApi.list as jest.Mock).mockResolvedValue({
    items: [
      {
        id: 'n1',
        kind: 'duyuru',
        ownerTeamId: null,
        ownerTeam: null,
        slug: 'kayitlar',
        state: 'live',
        title: 'Kayıtlar açıldı',
        surfaces: ['ana-site'],
        publishAt: null,
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-04T10:00:00Z',
        revision: 2,
        live: true,
        can: { read: true },
        publication: 'live',
        failingSince: '2026-12-05T08:00:00Z',
      },
      {
        id: 'n2',
        kind: 'haber',
        ownerTeamId: null,
        ownerTeam: null,
        slug: 'iyi',
        state: 'live',
        title: 'Yazılmış haber',
        surfaces: ['ana-site'],
        publishAt: null,
        createdAt: '2026-12-01T10:00:00Z',
        updatedAt: '2026-12-04T10:00:00Z',
        revision: 2,
        live: true,
        can: { read: true },
        publication: 'live',
      },
    ],
    nextCursor: null,
    people: {},
  });
  (newsApi.consistencyReport as jest.Mock).mockResolvedValue(REPORT);
});

describe('Yayın durumu', () => {
  it('lists what fails to reach the sites and the latest check’s differences', async () => {
    render(<NewsHealthPage />);
    const failing = await screen.findByRole('link', { name: 'Kayıtlar açıldı' });
    expect(failing).toHaveAttribute('href', '/announcements/n1');
    expect(screen.queryByRole('link', { name: 'Yazılmış haber' })).not.toBeInTheDocument();
    expect(await screen.findByText('Gece denetimi', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Sitelerde yok')).toBeInTheDocument();
    // A stale record the check mends itself is no difference to look at
    expect(screen.queryByText('Güncellenecek')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'atolye-duyurusu' })).toHaveAttribute(
      'href',
      '/news/n9',
    );
  });

  it('YK runs the check and writes core’s state over the differences, each after asking', async () => {
    const user = userEvent.setup();
    (newsApi.runConsistencyCheck as jest.Mock).mockResolvedValue({
      ...REPORT,
      trigger: 'manual',
      differences: [],
      reapplied: 1,
    });
    render(<NewsHealthPage />);
    await user.click(await screen.findByRole('button', { name: 'Denetimi çalıştır' }));
    let dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Denetimi çalıştır' }));
    await waitFor(() => expect(newsApi.runConsistencyCheck).toHaveBeenCalledWith(false));
    expect(await screen.findByText('core ile siteler aynı.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Farkları yeniden yaz' }));
    dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent("core'un bilmediği kayıtlara dokunulmaz");
    await user.click(within(dialog).getByRole('button', { name: 'Yeniden yaz' }));
    await waitFor(() => expect(newsApi.runConsistencyCheck).toHaveBeenCalledWith(true));
  });

  it('DK reads the report and runs nothing', async () => {
    capabilities = caps({ canApprove: false, canManage: false });
    render(<NewsHealthPage />);
    expect(await screen.findByText('Sitelerde yok')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Denetimi çalıştır' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Farkları yeniden yaz' })).not.toBeInTheDocument();
  });

  it('says when no check ran yet, and when no publisher is configured', async () => {
    (newsApi.consistencyReport as jest.Mock).mockRejectedValueOnce(
      new ProblemError(404, 'Not Found'),
    );
    const view = render(<NewsHealthPage />);
    expect(await screen.findByText(/Henüz denetim yapılmadı/)).toBeInTheDocument();
    view.unmount();

    (newsApi.consistencyReport as jest.Mock).mockRejectedValueOnce(
      new ProblemError(503, 'Service Unavailable', { code: 'news_publisher_off' }),
    );
    render(<NewsHealthPage />);
    expect(await screen.findByText('Yayıncı kurulu değil')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Denetimi çalıştır' })).toBeDisabled();
  });

  it('keeps out a Leader', () => {
    capabilities = caps({
      canApprove: false,
      canManage: false,
      canReadAll: false,
      reviewTeams: [{ id: 'g', code: 'AIRLAB', path: '/UYELER/ARGE/AIRLAB' }],
    });
    render(<NewsHealthPage />);
    expect(screen.queryByRole('button', { name: 'Denetimi çalıştır' })).not.toBeInTheDocument();
    expect(newsApi.consistencyReport).not.toHaveBeenCalled();
  });
});
