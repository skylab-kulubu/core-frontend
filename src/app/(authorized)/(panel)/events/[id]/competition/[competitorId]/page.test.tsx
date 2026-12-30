import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import EditCompetitorPage from '@/app/(authorized)/(panel)/events/[id]/competition/[competitorId]/page';
import { ProblemError } from '@/lib/api/core';
import { competitorsApi } from '@/lib/api/competitors';
import { eventsApi } from '@/lib/api/events';
import { identityApi } from '@/lib/api/identity';
import { ticketsApi } from '@/lib/api/tickets';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
const mockCapabilities: { state: unknown } = { state: { status: 'failed' } };
const mockAuth = { user: { id: 'yk', groups: ['/UYELER/YK'], roles: [] } };

jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@/lib/api/events', () => ({ eventsApi: { get: jest.fn() } }));
jest.mock('@/lib/api/competitors', () => ({
  competitorsApi: { get: jest.fn(), update: jest.fn(), delete: jest.fn(), reinstate: jest.fn() },
}));
jest.mock('@/lib/api/tickets', () => ({
  ASSIGNABLE_USERS_LIMIT: 20,
  ticketsApi: { listAssignableUsers: jest.fn() },
}));
jest.mock('@/lib/capabilities-context', () => ({ useCapabilities: () => mockCapabilities.state }));
jest.mock('@/lib/api/identity', () => ({
  identityApi: { searchPeople: jest.fn(), getUser: jest.fn().mockResolvedValue(undefined) },
}));

const competitor = {
  id: 'c1',
  userId: 'u1',
  eventId: 'e2',
  score: 5,
  isWinner: false,
  createdAt: '',
  updatedAt: '',
};

async function renderEdit(eventId: string) {
  await act(async () => {
    render(<EditCompetitorPage params={Promise.resolve({ id: eventId, competitorId: 'c1' })} />);
  });
}

// jsdom has no PointerEvent; base-ui's Switch sends one to its hidden input on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

describe('Event Yarışma: edit competitor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (competitorsApi.get as jest.Mock).mockResolvedValue(competitor);
    (eventsApi.get as jest.Mock).mockResolvedValue({
      id: 'e2',
      name: 'Hackathon',
      ownerTeam: 'GECEKODU',
      active: true,
    });
  });

  it('opens the competitor under its own event when the address names another', async () => {
    await renderEdit('e1');
    expect(mockRouter.replace).toHaveBeenCalledWith('/events/e2/competition/c1');
    expect(eventsApi.get).not.toHaveBeenCalled();
  });

  it('shows the competitor of the event in the address', async () => {
    await renderEdit('e2');
    expect(await screen.findByText('Hackathon')).toBeInTheDocument();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('lets a Leader choose from the event’s people and shows no id', async () => {
    const user = userEvent.setup();
    const team = { team: 'GECEKODU', can: { 'competitor.update': true } };
    mockCapabilities.state = { status: 'ready', data: { can: {}, teams: [team] } };
    mockAuth.user.groups = ['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER'];
    (ticketsApi.listAssignableUsers as jest.Mock).mockResolvedValue([
      { id: 'u2', firstName: 'Ada', lastName: 'Kişi', email: 'ada@example.com' },
    ]);
    (competitorsApi.update as jest.Mock).mockResolvedValue(competitor);
    try {
      await renderEdit('e2');
      const box = await screen.findByRole('button', { name: 'Kişi seç' });
      expect(box).toHaveTextContent('Adı yüklenemedi');
      expect(screen.queryByText('u1')).not.toBeInTheDocument();
      await user.click(box);
      await user.type(await screen.findByRole('searchbox'), 'Ada');
      await user.click(await screen.findByRole('button', { name: 'Ada Kişi' }));
      expect(ticketsApi.listAssignableUsers).toHaveBeenLastCalledWith('e2', 'Ada');
      expect(identityApi.getUser).not.toHaveBeenCalled();
      expect(identityApi.searchPeople).not.toHaveBeenCalled();
      await waitFor(() => expect(box).toHaveTextContent('Ada Kişi'));
      await waitFor(() => expect(screen.queryByRole('searchbox')).not.toBeInTheDocument());
      await user.click(screen.getByRole('button', { name: 'Kaydet' }));
      await waitFor(() =>
        expect(competitorsApi.update).toHaveBeenCalledWith(
          'c1',
          expect.objectContaining({ userId: 'u2' }),
        ),
      );
    } finally {
      mockCapabilities.state = { status: 'failed' };
      mockAuth.user.groups = ['/UYELER/YK'];
    }
  });

  it('keeps the form when saving fails, with the error beside it', async () => {
    const user = userEvent.setup();
    (competitorsApi.update as jest.Mock).mockRejectedValue(
      new ProblemError(409, 'Conflict', { detail: 'competitor exists' }),
    );
    await renderEdit('e2');
    await user.click(await screen.findByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Yarışmacı kaydedilemedi; kişiyi ve etkinliğin durumunu denetle.',
    );
    expect(screen.getByLabelText('Puan')).toHaveValue('5');
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it.each([
    [40.5, '40,5'],
    // An old record may have more decimals than a new score takes
    [12.3456, '12,3456'],
  ])('keeps the saved score %p when only the winner changes', async (score, shown) => {
    const user = userEvent.setup();
    (competitorsApi.get as jest.Mock).mockResolvedValue({ ...competitor, score });
    (competitorsApi.update as jest.Mock).mockResolvedValue(competitor);
    await renderEdit('e2');
    expect(await screen.findByLabelText('Puan')).toHaveValue(shown);
    await user.click(screen.getByRole('switch', { name: 'Kazanan' }));
    await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(competitorsApi.update).toHaveBeenCalledWith('c1', {
        userId: 'u1',
        eventId: 'e2',
        score,
        isWinner: true,
      }),
    );
  });

  it('takes a comma, asks about 1.250 and clears an emptied score', async () => {
    const user = userEvent.setup();
    (competitorsApi.update as jest.Mock).mockResolvedValue(competitor);
    await renderEdit('e2');
    const box = await screen.findByLabelText('Puan');
    const save = async (text: string) => {
      await user.clear(box);
      if (text) await user.type(box, text);
      await user.click(screen.getByRole('button', { name: 'Kaydet' }));
    };
    await save('1.250');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Binlikse 1250, ondalıksa 1,250 yaz.',
    );
    expect(competitorsApi.update).not.toHaveBeenCalled();
    await save('87,25');
    await waitFor(() =>
      expect(competitorsApi.update).toHaveBeenLastCalledWith(
        'c1',
        expect.objectContaining({ score: 87.25 }),
      ),
    );
    await save('');
    await waitFor(() => expect(competitorsApi.update).toHaveBeenCalledTimes(2));
    expect((competitorsApi.update as jest.Mock).mock.calls[1][1].score).toBeUndefined();
  });

  it('says the competitor was saved and deleted', async () => {
    const user = userEvent.setup();
    (competitorsApi.update as jest.Mock).mockResolvedValue(competitor);
    (competitorsApi.delete as jest.Mock).mockResolvedValue(undefined);
    await renderEdit('e2');
    await user.click(await screen.findByRole('button', { name: 'Kaydet' }));
    expect(await screen.findByText('Yarışmacı kaydedildi')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sil' }));
    const confirm = await screen.findByRole('alertdialog', {
      name: 'Yarışmacı Hackathon yarışmasından silinsin mi?',
    });
    expect(competitorsApi.delete).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Yarışmacıyı sil' }));
    await waitFor(() => expect(competitorsApi.delete).toHaveBeenCalledWith('c1'));
    expect(await screen.findByText('Yarışmacı silindi')).toBeInTheDocument();
    expect(mockRouter.push).toHaveBeenLastCalledWith('/events/e2/competition');
  });

  it('brings a deleted competitor back with Geri al and opens it', async () => {
    const user = userEvent.setup();
    (competitorsApi.delete as jest.Mock).mockResolvedValue(undefined);
    (competitorsApi.reinstate as jest.Mock).mockResolvedValue(competitor);
    await renderEdit('e2');
    await user.click(await screen.findByRole('button', { name: 'Sil' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Yarışmacıyı sil',
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(competitorsApi.reinstate).toHaveBeenCalledWith('c1'));
    expect(await screen.findByText('Yarışmacı geri alındı')).toBeInTheDocument();
    expect(mockRouter.push).toHaveBeenLastCalledWith('/events/e2/competition/c1');
  });

  it('shows a refused delete instead of failing silently', async () => {
    const user = userEvent.setup();
    (competitorsApi.delete as jest.Mock).mockRejectedValue(
      new ProblemError(403, 'Forbidden', { detail: 'missing role' }),
    );
    await renderEdit('e2');
    await user.click(await screen.findByRole('button', { name: 'Sil' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Yarışmacıyı sil' }));
    expect(await within(confirm).findByRole('alert')).toHaveTextContent(
      'Bu işlem için yetkin yok.',
    );
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('offers no Geri al when the event is not active, as core cannot reinstate there', async () => {
    const user = userEvent.setup();
    (eventsApi.get as jest.Mock).mockResolvedValue({
      id: 'e2',
      name: 'Hackathon',
      ownerTeam: 'GECEKODU',
      active: false,
    });
    (competitorsApi.delete as jest.Mock).mockResolvedValue(undefined);
    await renderEdit('e2');
    await user.click(await screen.findByRole('button', { name: 'Sil' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(confirm).toHaveTextContent('Etkinlik aktif olmadığı için geri alınamaz.');
    expect(confirm).not.toHaveTextContent('Geri al ile');
    await user.click(within(confirm).getByRole('button', { name: 'Yarışmacıyı sil' }));
    await waitFor(() => expect(competitorsApi.delete).toHaveBeenCalledWith('c1'));
    expect(await screen.findByText('Yarışmacı silindi')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Geri al' })).not.toBeInTheDocument();
  });
});
