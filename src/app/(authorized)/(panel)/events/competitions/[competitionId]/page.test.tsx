import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import StaffedCompetitionPage from '@/app/(authorized)/(panel)/events/competitions/[competitionId]/page';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { competitionsApi, type Competition } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { sceneTitle } from '@/test/error-scenes';

jest.mock('next/navigation', () => ({
  useParams: () => ({ competitionId: 'c1' }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: {
    mineStaff: jest.fn(),
    get: jest.fn(),
    listByEvent: jest.fn(),
    leaderboard: jest.fn(),
    entrants: jest.fn(),
    results: jest.fn(),
    staff: jest.fn(),
    history: jest.fn(),
    entries: jest.fn(),
    adjustments: jest.fn(),
  },
}));
const api = competitionsApi as jest.Mocked<typeof competitionsApi>;

const competition: Competition = {
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'AGC',
  name: 'Hafta 4',
  description: '',
  entrantMode: 'individual',
  status: 'running',
  stages: [],
  createdAt: '',
  updatedAt: '',
  publicResults: true,
  latestResult: null,
  can: { publish: true, attachSeries: false, assignStaff: false, archive: false },
};

describe('StaffedCompetitionPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ features: { competitionCopy: true } });
    api.mineStaff.mockResolvedValue([
      {
        competition: { id: 'c1', name: 'Hafta 4', status: 'running' },
        event: { id: 'e1', name: 'AGC Gecesi', startDate: '2026-10-03T15:00:00Z' },
        grantedAt: '2026-10-01T10:00:00Z',
      },
    ]);
    api.get.mockResolvedValue(competition);
    api.leaderboard.mockResolvedValue({
      competitionId: 'c1',
      stageId: 's1',
      strategy: 'manual',
      rows: [
        { rank: null, entrantId: 'n1', displayName: 'Grace Hopper', score: null, entryId: null },
      ],
    });
    api.entrants.mockResolvedValue([]);
    api.results.mockResolvedValue([]);
    api.history.mockResolvedValue([]);
    api.entries.mockResolvedValue([]);
    api.staff.mockResolvedValue([
      {
        userId: 'u1',
        name: 'Ada Lovelace',
        grantedAt: '2026-10-01T10:00:00Z',
        grantedByName: 'Leyla Lider',
        status: 'active',
      },
    ]);
  });

  it('runs the one Competition without asking for its Event', async () => {
    const user = userEvent.setup();
    render(<StaffedCompetitionPage />);
    expect(
      await screen.findByRole('heading', { name: 'AGC Gecesi · 3 Eki 2026', level: 1 }),
    ).toBeInTheDocument();
    expect(await screen.findByLabelText('Grace Hopper: puan')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Katılımcı ekle' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'İlan et…' })).toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
    const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
    expect(items).toEqual([
      'Kayıtlıların hepsini ekle…',
      'Yenile',
      'Geçmiş',
      'Düzenle',
      'İptal et…',
    ]);
    expect(api.listByEvent).not.toHaveBeenCalled();
  });

  it('says so when the right has ended', async () => {
    api.get.mockRejectedValue(new ProblemError(403, 'Forbidden', {}));
    render(<StaffedCompetitionPage />);
    expect(
      await screen.findByText('Görevin bitmiş ya da geri alınmış olabilir.'),
    ).toBeInTheDocument();
  });

  it('is a missing page for a Competition that is gone', async () => {
    api.get.mockRejectedValue(new ProblemError(404, 'Not Found', {}));
    render(<StaffedCompetitionPage />);
    expect(
      await screen.findByRole('heading', { level: 1, name: sceneTitle('notFound') }),
    ).toBeInTheDocument();
  });
});
