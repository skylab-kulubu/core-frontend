import { render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { GroupOverview } from '@/components/identity/group/GroupOverview';
import { accessRequestsApi } from '@/lib/api/access-requests';
import type { CapabilitiesState } from '@/lib/capabilities-context';

let capabilities: CapabilitiesState;
let mockIsTeam = true;

jest.mock('@/lib/capabilities-context', () => ({ useCapabilities: () => capabilities }));
jest.mock('@/lib/api/access-requests', () => ({ accessRequestsApi: { pending: jest.fn() } }));
jest.mock('@/lib/api/identity', () => ({ identityApi: { groupAudit: jest.fn() } }));
jest.mock('@/components/identity/group/GroupWorkspace', () => ({
  useGroupWorkspace: () => ({
    id: 'g1',
    base: '/my-teams',
    group: { id: 'g1', name: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB' },
    members: [],
    leaders: [],
    roles: [],
    rolesReadable: false,
    managed: undefined,
    isTeam: mockIsTeam,
    canReadAudit: false,
  }),
}));

const pending = accessRequestsApi.pending as jest.Mock;
const waiting = (id: string, groupId: string, teamName: string) => ({ id, groupId, teamName });

beforeEach(() => {
  jest.clearAllMocks();
  mockIsTeam = true;
  capabilities = {
    status: 'ready',
    data: { can: { 'group.read': true }, pendingAccessRequests: 3 },
  };
});

describe('GroupOverview: katılma talepleri', () => {
  it('counts this Team’s waiting requests and opens the page on them', async () => {
    pending.mockResolvedValue([
      waiting('a', 'g1', 'WEBLAB · Web Geliştirme'),
      waiting('b', 'g2', 'AIRLAB'),
      waiting('c', 'g1', 'WEBLAB · Web Geliştirme'),
    ]);
    render(<GroupOverview />);
    expect(await screen.findByText('2 talep bekliyor')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Katılma taleplerini aç' })).toHaveAttribute(
      'href',
      `/my-teams/requests?q=${encodeURIComponent('WEBLAB · Web Geliştirme')}`,
    );
  });

  it('draws nothing when none waits for it, or the list cannot be read', async () => {
    pending.mockResolvedValueOnce([waiting('b', 'g2', 'AIRLAB')]);
    const { unmount } = render(<GroupOverview />);
    await waitFor(() => expect(pending).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Katılma talepleri')).not.toBeInTheDocument();
    unmount();
    pending.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    render(<GroupOverview />);
    await waitFor(() => expect(pending).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Katılma talepleri')).not.toBeInTheDocument();
  });

  it('does not ask while the requests are off, nor for a Group that is no Team', () => {
    mockIsTeam = false;
    const { unmount } = render(<GroupOverview />);
    unmount();
    mockIsTeam = true;
    capabilities = { status: 'ready', data: { can: { 'group.read': true } } };
    render(<GroupOverview />);
    expect(pending).not.toHaveBeenCalled();
  });
});
