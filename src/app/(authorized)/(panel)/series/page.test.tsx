import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import SeriesLayout from '@/app/(authorized)/(panel)/series/layout';
import SeriesListPage from '@/app/(authorized)/(panel)/series/page';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { seriesApi } from '@/lib/api/series';
import { teamsApi } from '@/lib/api/teams';
import { sceneTitle } from '@/test/error-scenes';
import { SERIES_ROLES, seriesFixture } from '@/test/series';

// The address is the list's state: the pages write history, and this reads it back
const mockListeners = new Set<() => void>();
function mockSubscribe(listener: () => void) {
  mockListeners.add(listener);
  return () => mockListeners.delete(listener);
}
for (const method of ['pushState', 'replaceState'] as const) {
  const original = window.history[method].bind(window.history);
  window.history[method] = (...args: Parameters<History['pushState']>) => {
    original(...args);
    mockListeners.forEach((listener) => listener());
  };
}

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn() }),
  usePathname: () => '/series',
  useSearchParams: () => {
    const { useSyncExternalStore } = jest.requireActual('react') as typeof import('react');
    const text = useSyncExternalStore(
      mockSubscribe,
      () => window.location.search,
      () => '',
    );
    return new URLSearchParams(text);
  },
}));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/lib/api/series', () => ({
  seriesApi: { list: jest.fn(), create: jest.fn(), restore: jest.fn() },
}));
jest.mock('@/lib/api/teams', () => ({ teamsApi: { ownerTeams: jest.fn() } }));

const api = seriesApi as jest.Mocked<typeof seriesApi>;
const as = (role: keyof typeof SERIES_ROLES) =>
  (capabilitiesApi.get as jest.Mock).mockResolvedValue(SERIES_ROLES[role]);
const reads = { manage: false, attach: false };
const page = () =>
  render(
    <SeriesLayout>
      <SeriesListPage />
    </SeriesLayout>,
  );

describe('Seriler', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/series');
    api.list.mockResolvedValue([
      seriesFixture(),
      seriesFixture({ id: 's2', name: 'Atölye ligi', ownerTeam: 'WEBLAB', public: false }),
      seriesFixture({ id: 's3', name: 'Eski lig', archivedAt: '2026-11-01T10:00:00Z' }),
    ]);
    (teamsApi.ownerTeams as jest.Mock).mockResolvedValue([
      { team: 'AGC', path: '/UYELER/AGC', displayName: { tr: 'AGC' } },
      { team: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB', displayName: { tr: 'Web Geliştirme' } },
    ]);
  });

  it('lists the current ones, each a way into its page, and filters by team', async () => {
    as('yk');
    const user = userEvent.setup();
    page();
    expect(await screen.findByRole('link', { name: 'AGC' })).toHaveAttribute('href', '/series/s1');
    expect(screen.getByRole('link', { name: 'Atölye ligi' })).toBeInTheDocument();
    expect(screen.queryByText('Eski lig')).toBeNull();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Ekip' }), 'WEBLAB');
    expect(screen.queryByRole('link', { name: 'AGC' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Atölye ligi' })).toBeInTheDocument();
    expect(window.location.search).toBe('?ekip=WEBLAB');
  });

  it('adds one for any team as YK, and opens its periods', async () => {
    as('yk');
    api.create.mockResolvedValue(seriesFixture({ id: 's9' }));
    const user = userEvent.setup();
    page();
    await user.click(await screen.findByRole('button', { name: 'Seri ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Seri ekle' });
    const team = within(drawer).getByRole('combobox', { name: 'Sahip ekip' });
    await within(team).findByRole('option', { name: 'WEBLAB · Web Geliştirme' });
    await user.type(within(drawer).getByLabelText('Ad'), ' Lig ');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Sahip ekibi seç.');
    await user.selectOptions(team, 'WEBLAB');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith({ ownerTeam: 'WEBLAB', name: 'Lig' }),
    );
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/series/s9?bolum=donemler'));
  });

  it('offers a Leader their own team alone, chosen already', async () => {
    as('leader');
    api.create.mockResolvedValue(seriesFixture({ id: 's9' }));
    const user = userEvent.setup();
    page();
    await user.click(await screen.findByRole('button', { name: 'Seri ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Seri ekle' });
    const team = within(drawer).getByRole('combobox', { name: 'Sahip ekip' });
    expect(team).toHaveValue('AGC');
    expect(within(team).queryByRole('option', { name: /WEBLAB/ })).toBeNull();
    await user.type(within(drawer).getByLabelText('Ad'), 'Lig');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({ ownerTeam: 'AGC', name: 'Lig' }));
  });

  it.each(['dk', 'member'] as const)('only reads for %s: no add, no archive', async (role) => {
    as(role);
    api.list.mockResolvedValue([seriesFixture({ can: reads })]);
    page();
    expect(await screen.findByRole('link', { name: 'AGC' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Seri ekle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Arşiv/ })).toBeNull();
  });

  it('brings an archived one back', async () => {
    as('leader');
    api.restore.mockResolvedValue(seriesFixture({ id: 's3', name: 'Eski lig' }));
    const user = userEvent.setup();
    page();
    await user.click(await screen.findByRole('button', { name: /^Arşiv/ }));
    expect(await screen.findByText('Eski lig')).toBeInTheDocument();
    // It has no page while archived
    expect(screen.queryByRole('link', { name: 'Eski lig' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Eski lig: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Geri getir' }));
    await waitFor(() => expect(api.restore).toHaveBeenCalledWith('s3'));
    expect(await screen.findAllByText('"Eski lig" geri getirildi')).not.toHaveLength(0);
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it('is no page over a core without Series, and asks it nothing', async () => {
    as('older');
    page();
    expect(await screen.findByRole('heading', { name: sceneTitle('notFound') })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Seriler' })).toBeNull();
    expect(api.list).not.toHaveBeenCalled();
  });

  it('is no page either when the capabilities are unreadable and core answers 404', async () => {
    (capabilitiesApi.get as jest.Mock).mockRejectedValue(new Error('down'));
    api.list.mockRejectedValue(new ProblemError(404, 'Not Found'));
    page();
    expect(await screen.findByRole('heading', { name: sceneTitle('notFound') })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Seriler' })).toBeNull();
  });

  it('says a list that could not be read and reads it again', async () => {
    as('yk');
    api.list.mockRejectedValueOnce(new ProblemError(500, 'Internal'));
    const user = userEvent.setup();
    page();
    await user.click(await screen.findByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByRole('link', { name: 'AGC' })).toBeInTheDocument();
  });
});
