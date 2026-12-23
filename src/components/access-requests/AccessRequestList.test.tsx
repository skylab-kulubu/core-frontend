import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import AccessRequestsPage from '@/app/(authorized)/(panel)/my-teams/requests/page';
import { accessRequestsApi, type AccessRequest } from '@/lib/api/access-requests';
import { ProblemError } from '@/lib/api/core';
import type { CapabilitiesState } from '@/lib/capabilities-context';

let search = '';
let capabilities: CapabilitiesState;
const mockCorrect = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  usePathname: () => '/my-teams/requests',
  useSearchParams: () => new URLSearchParams(search),
}));
jest.mock('@/lib/capabilities-context', () => ({
  useCapabilities: () => capabilities,
  useCorrectPendingAccessRequests: () => mockCorrect,
}));
jest.mock('@/lib/api/access-requests', () => ({
  accessRequestsApi: { pending: jest.fn(), decide: jest.fn() },
}));

const pending = accessRequestsApi.pending as jest.Mock;
const decide = accessRequestsApi.decide as jest.Mock;

const WRITER = { can: { 'group.read': true, 'group.write': true } };
const READER = { can: { 'group.read': true, 'group.write': false } };
const LEADER = {
  can: { 'group.read': false, 'group.write': false },
  managedTeams: [{ id: 'g1', path: '/UYELER/ARGE/WEBLAB', code: 'WEBLAB' }],
};

const DAY = 24 * 60 * 60 * 1000;

function request(id: string, name: string, over: Partial<AccessRequest> = {}): AccessRequest {
  return {
    id,
    groupId: 'g1',
    teamName: 'WEBLAB · Web Geliştirme',
    requester: { name, email: `${id}***@example.com`, ytuLinked: true },
    createdAt: '2026-12-20T09:00:00Z',
    expiresAt: new Date(Date.now() + 5 * DAY).toISOString(),
    canDecide: true,
    ...over,
  };
}

function open(rows: AccessRequest[], data: object = WRITER) {
  capabilities = { status: 'ready', data };
  pending.mockResolvedValue(rows);
  return render(<AccessRequestsPage />);
}

const choose = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(screen.getByRole('checkbox', { name: `${name}, WEBLAB · Web Geliştirme seç` }));

beforeEach(() => {
  jest.clearAllMocks();
  search = '';
  decide.mockResolvedValue({ id: 'x', status: 'approved' });
});

describe('Katılma talepleri', () => {
  it('lists who asks for which Team, with their words and what is left', async () => {
    open([
      request('a', 'Ada K', { justification: 'React öğreniyorum.' }),
      request('b', 'Bora K', {
        requester: { name: 'Bora K', email: 'b***@example.com', ytuLinked: false },
      }),
    ]);
    expect(await screen.findByText('Ada K')).toBeInTheDocument();
    expect(screen.getByText('React öğreniyorum.')).toBeInTheDocument();
    expect(screen.getAllByText(/YTÜ ile doğrulanmamış/)).toHaveLength(1);
    expect(screen.getAllByText('20.12.2026')).toHaveLength(2);
    expect(screen.getAllByText('5 gün kaldı').length).toBeGreaterThanOrEqual(2);
    expect(mockCorrect).toHaveBeenLastCalledWith(2);
  });

  it('approves one after the question, and the row and the count go', async () => {
    const user = userEvent.setup();
    open([request('a', 'Ada K'), request('b', 'Bora K')]);
    await user.click(
      await screen.findByRole('button', { name: 'Onayla: Ada K, WEBLAB · Web Geliştirme' }),
    );
    const ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent('Ada K WEBLAB · Web Geliştirme ekibine eklensin mi?');
    expect(decide).not.toHaveBeenCalled();
    await user.click(within(ask).getByRole('button', { name: 'Onayla' }));
    await waitFor(() => expect(screen.queryByText('Ada K')).not.toBeInTheDocument());
    expect(decide.mock.calls).toEqual([['a', 'approve']]);
    expect(screen.getByText('Bora K')).toBeInTheDocument();
    expect(mockCorrect).toHaveBeenLastCalledWith(1);
    expect(pending).toHaveBeenCalledTimes(1);
  });

  it('denies one, saying the person cannot ask again for 30 days', async () => {
    const user = userEvent.setup();
    open([request('a', 'Ada K')]);
    await user.click(await screen.findByRole('button', { name: /^Reddet: Ada K/ }));
    const ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent('30 gün yeniden talep açamaz');
    await user.click(within(ask).getByRole('button', { name: 'Reddet' }));
    expect(await screen.findByText('Bekleyen talep yok')).toBeInTheDocument();
    expect(decide.mock.calls).toEqual([['a', 'deny']]);
  });

  it('approves the chosen ones together; a refused one stays chosen with its reason', async () => {
    const user = userEvent.setup();
    decide.mockImplementation((id: string) =>
      id === 'b'
        ? Promise.reject(new ProblemError(409, 'Conflict', { code: 'group_limit' }))
        : Promise.resolve({ id, status: 'approved' }),
    );
    open([request('a', 'Ada K'), request('b', 'Bora K'), request('c', 'Cem K')]);
    await screen.findByText('Ada K');
    await choose(user, 'Ada K');
    await choose(user, 'Bora K');
    await user.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Onayla' }));
    const ask = await screen.findByRole('alertdialog');
    expect(ask).toHaveTextContent('2 talep onaylansın mı?');
    expect(ask).toHaveTextContent('Ada K, Bora K.');
    await user.click(within(ask).getByRole('button', { name: 'Onayla' }));
    expect(await within(ask).findByRole('alert')).toHaveTextContent(
      'Bora K: Kişi çok sayıda grupta; bu ekleme yapılamaz.',
    );
    // The question goes on with the one left
    expect(ask).toHaveTextContent('Bora K WEBLAB · Web Geliştirme ekibine eklensin mi?');
    await user.click(within(ask).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByText('Ada K')).not.toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'Bora K, WEBLAB · Web Geliştirme seç' }),
    ).toBeChecked();
    expect(screen.getByText('Kişi çok sayıda grupta; bu ekleme yapılamaz.')).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: 'Cem K, WEBLAB · Web Geliştirme seç' }),
    ).not.toBeChecked();
  });

  it.each([
    [409, 'access_request_closed', 'Bu talep sonuçlanmış.'],
    [410, 'access_request_void', 'Bu talep artık geçerli değil.'],
    [404, undefined, 'Talep artık yok.'],
  ])('drops a request that is over meanwhile (%i %s)', async (status, code, text) => {
    const user = userEvent.setup();
    decide.mockRejectedValue(new ProblemError(status, 'x', { code }));
    open([request('a', 'Ada K'), request('b', 'Bora K')]);
    await user.click(await screen.findByRole('button', { name: /^Onayla: Ada K/ }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Onayla' }));
    expect(await screen.findByText(`Ada K: ${text}`)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByText('Ada K')).not.toBeInTheDocument();
    expect(screen.getByText('Bora K')).toBeInTheDocument();
    expect(mockCorrect).toHaveBeenLastCalledWith(1);
  });

  it('keeps the reason on a row decided from its own button', async () => {
    const user = userEvent.setup();
    decide.mockRejectedValue(new ProblemError(409, 'Conflict', { code: 'group_limit' }));
    open([request('a', 'Ada K'), request('b', 'Bora K')]);
    await user.click(await screen.findByRole('button', { name: /^Onayla: Ada K/ }));
    const ask = await screen.findByRole('alertdialog');
    await user.click(within(ask).getByRole('button', { name: 'Onayla' }));
    await within(ask).findByRole('alert');
    await user.click(within(ask).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    const reason = 'Kişi çok sayıda grupta; bu ekleme yapılamaz.';
    expect(screen.getByText(reason)).toBeInTheDocument();
    // Another row's choice does not take it away
    await choose(user, 'Bora K');
    await choose(user, 'Bora K');
    expect(screen.getByText(reason)).toBeInTheDocument();
  });

  it.each([
    ['a Leader’s approvals one at a time', LEADER, 'Onayla', 1],
    ['a writer’s approvals at most four at once', WRITER, 'Onayla', 4],
    ['a Leader’s denials at most four at once', LEADER, 'Reddet', 4],
  ])('sends %s', async (_what, data, action, limit) => {
    const user = userEvent.setup();
    let inFlight = 0;
    let most = 0;
    decide.mockImplementation(async () => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight -= 1;
    });
    open(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => request(id, `Kişi ${id}`)),
      data,
    );
    await user.click(await screen.findByRole('checkbox', { name: 'Sayfadakilerin hepsini seç' }));
    await user.click(within(screen.getByRole('toolbar')).getByRole('button', { name: action }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: action }),
    );
    expect(await screen.findByText('Bekleyen talep yok')).toBeInTheDocument();
    expect(decide).toHaveBeenCalledTimes(6);
    expect(most).toBe(limit);
  });

  it('gives DK the list without a button or a box', async () => {
    open([request('a', 'Ada K', { canDecide: false })], READER);
    expect(await screen.findByText('Ada K')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Onayla|Reddet)/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Kendi talebin')).not.toBeInTheDocument();
    expect(mockCorrect).toHaveBeenLastCalledWith(0);
  });

  it('lets nobody decide their own request', async () => {
    open([request('a', 'Ada K', { canDecide: false }), request('b', 'Bora K')]);
    expect(await screen.findByText('Kendi talebin')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ada K/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Ada K/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Onayla: Bora K/ })).toBeInTheDocument();
  });

  it('says it is closed while core serves no requests', async () => {
    capabilities = { status: 'ready', data: WRITER };
    pending.mockRejectedValue(new ProblemError(404, 'Not Found'));
    render(<AccessRequestsPage />);
    expect(await screen.findByText('Katılma talepleri kapalı')).toBeInTheDocument();
    expect(mockCorrect).not.toHaveBeenCalled();
  });

  it('offers another try when the list cannot be read', async () => {
    const user = userEvent.setup();
    capabilities = { status: 'ready', data: WRITER };
    pending
      .mockRejectedValueOnce(
        new ProblemError(503, 'Service Unavailable', { code: 'access_request_unavailable' }),
      )
      .mockResolvedValueOnce([request('a', 'Ada K')]);
    render(<AccessRequestsPage />);
    expect(await screen.findByText(/Talepler şu an okunamıyor/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(await screen.findByText('Ada K')).toBeInTheDocument();
  });

  it('finds a whole address behind its mask and keeps it out of the browser’s address', async () => {
    const user = userEvent.setup();
    open([request('a', 'Ada K'), request('b', 'Bora K')]);
    await screen.findByText('Ada K');
    await user.type(screen.getByRole('searchbox', { name: 'Talep ara' }), 'biri@example.com');
    await waitFor(() => expect(screen.queryByText('Ada K')).not.toBeInTheDocument());
    expect(screen.getByText('Bora K')).toBeInTheDocument();
    expect(window.location.href).not.toMatch(/biri|%40|@/);
  });

  it('opens on the Team a link names', async () => {
    search = 'q=AIRLAB';
    open([request('a', 'Ada K'), request('b', 'Bora K', { groupId: 'g2', teamName: 'AIRLAB' })]);
    expect(await screen.findByText('Bora K')).toBeInTheDocument();
    expect(screen.queryByText('Ada K')).not.toBeInTheDocument();
  });
});
