import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import CertificateDefaultsPage from '@/app/(authorized)/(panel)/certificates/defaults/page';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { certificatesApi } from '@/lib/api/certificates';
import { teamsApi } from '@/lib/api/teams';
import { ProblemError } from '@/lib/api/core';

const mockAuth = { user: { id: 'yk', groups: ['/UYELER/YK'], roles: [] } };
jest.mock('@/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@/lib/api/teams', () => ({
  teamsApi: {
    ownerTeams: jest.fn().mockResolvedValue([{ team: 'GECEKODU' }]),
    list: jest.fn().mockResolvedValue([]),
  },
}));
// Unreadable unless a test sets core's answer (the group rule stands)
jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: jest.fn(() => Promise.reject(new TypeError('Failed to fetch'))) },
}));
jest.mock('@/lib/api/certificates', () => ({
  certificatesApi: {
    templates: jest.fn(),
    bindings: jest.fn(),
    setBinding: jest.fn(),
    clearBinding: jest.fn(),
  },
}));

/** Opens the GECEKODU row's panel: the club row comes first. */
async function openTeam(user: ReturnType<typeof userEvent.setup>) {
  const change = await screen.findAllByRole('button', { name: 'Değiştir' });
  await user.click(change[1]);
  await screen.findByRole('dialog', { name: 'GECEKODU varsayılanı' });
}

it('is the Varsayılanlar tab of Sertifika şablonları', async () => {
  (certificatesApi.templates as jest.Mock).mockResolvedValue([]);
  (certificatesApi.bindings as jest.Mock).mockResolvedValue([]);
  render(<CertificateDefaultsPage />);
  expect(await screen.findByRole('heading', { name: 'Sertifika şablonları' })).toBeInTheDocument();
  const tabs = screen.getByRole('navigation', { name: 'Sertifika şablonları' });
  expect(within(tabs).getByRole('link', { name: 'Varsayılanlar' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

describe('Certificate defaults: the table', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (certificatesApi.templates as jest.Mock).mockResolvedValue([
      { id: 't0', name: 'Kulüp şablonu', ownerTeam: '', publishedVersion: { version: 2 } },
      {
        id: 't1',
        name: 'GECEKODU şablonu',
        ownerTeam: 'GECEKODU',
        publishedVersion: { version: 1 },
      },
    ]);
    (certificatesApi.bindings as jest.Mock).mockResolvedValue([
      { id: 'b0', scope: 'club', scopeKey: 'SKY_LAB', templateId: 't0', updatedAt: '' },
    ]);
    (certificatesApi.setBinding as jest.Mock).mockImplementation(async (body) => ({
      id: 'b1',
      updatedAt: '2026-11-23T09:00:00Z',
      ...body,
    }));
  });

  it('lists every default at once, a team without one on the club default', async () => {
    render(<CertificateDefaultsPage />);
    expect(await screen.findByText('SKY LAB (kulüp)')).toBeInTheDocument();
    expect(screen.getByText('Kulüp şablonu')).toBeInTheDocument();
    expect(screen.getByText('Kulüp varsayılanı: Kulüp şablonu')).toBeInTheDocument();
    expect(screen.getByText('Sıra: etkinlik → ekip → kulüp')).toBeInTheDocument();
  });

  it('gives a team its own default from the panel', async () => {
    const user = userEvent.setup();
    render(<CertificateDefaultsPage />);
    await openTeam(user);
    await user.click(screen.getByRole('radio', { name: /GECEKODU şablonu/ }));
    await user.click(screen.getByRole('button', { name: 'Varsayılan yap' }));
    await waitFor(() =>
      expect(certificatesApi.setBinding).toHaveBeenCalledWith({
        scope: 'ownerTeam',
        scopeKey: 'GECEKODU',
        templateId: 't1',
      }),
    );
    expect(await screen.findByText('GECEKODU varsayılanı güncellendi')).toBeInTheDocument();
  });
});

describe('Certificate defaults: remove a team default', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (certificatesApi.templates as jest.Mock).mockResolvedValue([
      { id: 't1', name: 'GECEKODU', ownerTeam: 'GECEKODU', publishedVersion: { version: 1 } },
    ]);
    (certificatesApi.bindings as jest.Mock).mockResolvedValue([
      { id: 'b1', scope: 'ownerTeam', scopeKey: 'GECEKODU', templateId: 't1', updatedAt: '' },
    ]);
    (certificatesApi.clearBinding as jest.Mock).mockResolvedValue(undefined);
  });

  it('asks in a dialog that names the team and what follows', async () => {
    const user = userEvent.setup();
    render(<CertificateDefaultsPage />);
    await openTeam(user);
    await user.click(screen.getByRole('button', { name: 'Kulüp varsayılanını kullan' }));
    const confirm = await screen.findByRole('alertdialog', {
      name: 'GECEKODU varsayılanı kaldırılsın mı?',
    });
    expect(confirm).toHaveTextContent('SKY LAB varsayılanını kullanır');
    await user.click(within(confirm).getByRole('button', { name: 'Vazgeç' }));
    expect(certificatesApi.clearBinding).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Kulüp varsayılanını kullan' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Varsayılanı kaldır',
      }),
    );
    await waitFor(() =>
      expect(certificatesApi.clearBinding).toHaveBeenCalledWith('ownerTeam', 'GECEKODU'),
    );
    // A finished write is a toast, not a status line on the page
    expect(
      await screen.findByText('GECEKODU varsayılanı kaldırıldı; SKY LAB varsayılanı geçerli.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('says a refused removal inside the dialog, which stays open', async () => {
    const user = userEvent.setup();
    (certificatesApi.clearBinding as jest.Mock).mockRejectedValue(
      new ProblemError(403, 'Forbidden', { detail: 'missing role certificate:bind' }),
    );
    render(<CertificateDefaultsPage />);
    await openTeam(user);
    await user.click(screen.getByRole('button', { name: 'Kulüp varsayılanını kullan' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Varsayılanı kaldır' }));
    expect(await within(confirm).findByRole('alert')).toHaveTextContent(
      'Bu işlem için yetkin yok.',
    );
    expect(confirm).not.toHaveTextContent(/Forbidden|missing role/);
  });
});

describe('Certificate defaults: the teams to choose from', () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => {
    mockAuth.user.groups = ['/UYELER/YK'];
  });

  it('adds a Sub-team core says the Leader leads, without reading the page again', async () => {
    mockAuth.user.groups = ['/UYELER/ARGE/WEBLAB/LIDERLER'];
    (teamsApi.ownerTeams as jest.Mock).mockResolvedValue([
      { team: 'GECEKODU' },
      { team: 'WEBLAB' },
      { team: 'MOBIL' },
    ]);
    (certificatesApi.templates as jest.Mock).mockResolvedValue([]);
    (certificatesApi.bindings as jest.Mock).mockResolvedValue([]);
    let answer: (value: unknown) => void = () => undefined;
    (capabilitiesApi.get as jest.Mock).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<CertificateDefaultsPage />);
    await waitFor(() => expect(teamsApi.ownerTeams).toHaveBeenCalledTimes(1));
    answer({
      teams: [
        { team: 'MOBIL', levels: ['LEADER'], can: {} },
        { team: 'WEBLAB', levels: ['LEADER', 'MEMBER'], can: {} },
      ],
    });
    expect(await screen.findByText('MOBIL')).toBeInTheDocument();
    expect(screen.getByText('WEBLAB')).toBeInTheDocument();
    expect(screen.queryByText('GECEKODU')).toBeNull();
    expect(teamsApi.ownerTeams).toHaveBeenCalledTimes(1);
    expect(certificatesApi.templates).toHaveBeenCalledTimes(1);
  });

  it('adds no area core’s answer names (UYELER, ARGE) as a team', async () => {
    mockAuth.user.groups = ['/UYELER/ARGE/WEBLAB/LIDERLER'];
    (teamsApi.ownerTeams as jest.Mock).mockResolvedValue([
      { team: 'WEBLAB' },
      { team: 'GECEKODU' },
    ]);
    (certificatesApi.templates as jest.Mock).mockResolvedValue([]);
    (certificatesApi.bindings as jest.Mock).mockResolvedValue([]);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      teams: [
        { team: 'UYELER', levels: ['MEMBER'], can: {} },
        { team: 'ARGE', levels: ['MEMBER'], can: {} },
        { team: 'WEBLAB', levels: ['LEADER', 'MEMBER'], can: {} },
      ],
    });
    render(<CertificateDefaultsPage />);
    expect(await screen.findByText('WEBLAB')).toBeInTheDocument();
    expect(screen.queryByText('UYELER')).toBeNull();
    expect(screen.queryByText('ARGE')).toBeNull();
    expect(screen.queryByText('GECEKODU')).toBeNull();
  });

  it('keeps a Leader’s page open when the Owner team list cannot be read, and reads it again', async () => {
    mockAuth.user.groups = ['/UYELER/ARGE/WEBLAB/LIDERLER'];
    (teamsApi.ownerTeams as jest.Mock)
      .mockRejectedValueOnce(
        new ProblemError(503, 'Service Unavailable', { code: 'directory_unavailable' }),
      )
      .mockResolvedValue([{ team: 'WEBLAB' }, { team: 'MOBIL' }, { team: 'GECEKODU' }]);
    (certificatesApi.templates as jest.Mock).mockResolvedValue([]);
    (certificatesApi.bindings as jest.Mock).mockResolvedValue([]);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      teams: [
        { team: 'WEBLAB', levels: ['LEADER', 'MEMBER'], can: {} },
        { team: 'MOBIL', levels: ['LEADER'], can: {} },
      ],
    });
    const user = userEvent.setup();
    render(<CertificateDefaultsPage />);
    // The Leader's own Teams come from core's answer
    expect(await screen.findByText('WEBLAB')).toBeInTheDocument();
    expect(await screen.findByText('MOBIL')).toBeInTheDocument();
    expect(
      screen.getByText('Ekip listesi okunamadı; biraz sonra tekrar dene.'),
    ).toBeInTheDocument();
    expect(teamsApi.list).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Yeniden dene' }));
    await waitFor(() =>
      expect(screen.queryByText('Ekip listesi okunamadı; biraz sonra tekrar dene.')).toBeNull(),
    );
    expect(teamsApi.ownerTeams).toHaveBeenCalledTimes(2);
    expect(certificatesApi.templates).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('GECEKODU')).toBeNull();
  });

  it('reads the sites’ list when core does not give the Owner team list', async () => {
    mockAuth.user.groups = ['/UYELER/ARGE/WEBLAB'];
    (teamsApi.ownerTeams as jest.Mock).mockRejectedValue(new ProblemError(403, 'Forbidden'));
    (teamsApi.list as jest.Mock).mockResolvedValue([{ team: 'WEBLAB' }, { team: 'GECEKODU' }]);
    (certificatesApi.templates as jest.Mock).mockResolvedValue([]);
    (certificatesApi.bindings as jest.Mock).mockResolvedValue([]);
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      teams: [
        { team: 'UYELER', levels: ['MEMBER'], can: {} },
        { team: 'ARGE', levels: ['MEMBER'], can: {} },
        { team: 'WEBLAB', levels: ['MEMBER'], can: {} },
      ],
    });
    render(<CertificateDefaultsPage />);
    expect(await screen.findByText('WEBLAB')).toBeInTheDocument();
    expect(teamsApi.list).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('UYELER')).toBeNull();
    expect(screen.queryByText('GECEKODU')).toBeNull();
  });
});
