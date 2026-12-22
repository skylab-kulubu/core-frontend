import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { ProblemError } from '@/lib/api/core';
import { competitionsApi, type Entrant } from '@/lib/api/competitions';

jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: {
    listByEvent: jest.fn(),
    leaderboard: jest.fn(),
    entrants: jest.fn(),
    moveEntrant: jest.fn(),
  },
}));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;

const competition = {
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'GECEKODU',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'individual',
  status: 'running' as const,
  stages: [],
  createdAt: '',
  updatedAt: '',
};

const row = (entrantId: string, displayName: string, rank: number, score: number) => ({
  entrantId,
  displayName,
  rank,
  score,
  rawScore: score,
  entryId: `x-${entrantId}`,
});
const ADA = row('n1', 'Ada Lovelace', 1, 60);
const LINUS = row('n2', 'Linus Torvalds', 2, 50);
const boardOf = (...rows: ReturnType<typeof row>[]) => ({
  competitionId: 'c1',
  stageId: 'st1',
  strategy: 'manual',
  rows,
});

const entrant = (id: string, displayName: string, more: Partial<Entrant> = {}): Entrant => ({
  id,
  competitionId: 'c1',
  status: 'active',
  displayName,
  members: [],
  createdAt: '',
  ...more,
});
const ACTIVE = [entrant('n1', 'Ada Lovelace'), entrant('n2', 'Linus Torvalds')];
const DENNIS = entrant('n9', 'Dennis Ritchie', {
  status: 'withdrawn',
  statusReason: 'Hastalandı',
  statusChangedAt: '2026-12-22T10:00:00Z',
});
const KEN = entrant('n8', 'Ken Thompson', { status: 'disqualified', statusReason: 'Kopya' });

const user = () => userEvent.setup();
const menu = async (who: ReturnType<typeof user>, name: string) => {
  await who.click(await screen.findByRole('button', { name: `${name}: eylemler` }));
  return (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
};
const outList = () => screen.findByRole('list', { name: 'Yarışmadan çıkanlar' });

describe('taking entrants out of a competition and back', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    window.history.replaceState(null, '', '/events/e1/competition');
    api.listByEvent.mockResolvedValue([competition]);
    api.leaderboard.mockResolvedValue(boardOf(ADA, LINUS));
    api.entrants.mockResolvedValue([...ACTIVE, DENNIS, KEN]);
  });

  it('shows who is out apart from the ranking, with their status and its reason', async () => {
    render(<CompetitionBoard eventId="e1" canManage />);
    const items = within(await outList()).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Dennis Ritchie');
    expect(items[0]).toHaveTextContent('Çekildi');
    expect(items[0]).toHaveTextContent('Hastalandı · 22 Ara');
    expect(items[1]).toHaveTextContent('Diskalifiye');
    expect(items[1]).toHaveTextContent('Kopya');
    expect(screen.queryByLabelText('Dennis Ritchie: puan')).not.toBeInTheDocument();
  });

  it('offers only the changes the status takes', async () => {
    const who = user();
    render(<CompetitionBoard eventId="e1" canManage />);
    await outList();
    expect(await menu(who, 'Ada Lovelace')).toEqual([
      'Ceza ya da ek puan…',
      'Puanı geri al…',
      'Yarışmadan çek…',
      'Diskalifiye et…',
    ]);
    await who.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menuitem')).not.toBeInTheDocument());
    expect(await menu(who, 'Dennis Ritchie')).toEqual(['Yeniden al…', 'Diskalifiye et…']);
    await who.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menuitem')).not.toBeInTheDocument());
    expect(await menu(who, 'Ken Thompson')).toEqual(['Yeniden al…']);
  });

  it('takes a person out with a reason, and the keyboard goes where they are now', async () => {
    api.entrants.mockResolvedValue(ACTIVE);
    const who = user();
    render(<CompetitionBoard eventId="e1" canManage />);
    await menu(who, 'Ada Lovelace');
    await who.click(screen.getByRole('menuitem', { name: 'Yarışmadan çek…' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Ada Lovelace yarışmadan çekilsin mi?',
    });
    await who.click(within(dialog).getByRole('button', { name: 'Yarışmadan çek' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Neden gerekli.');
    expect(api.moveEntrant).not.toHaveBeenCalled();
    api.leaderboard.mockResolvedValue(boardOf(LINUS));
    api.entrants.mockResolvedValue([
      { ...ACTIVE[0], status: 'withdrawn', statusReason: 'İşi çıktı' },
      ACTIVE[1],
    ]);
    await who.type(within(dialog).getByLabelText('Neden'), ' İşi çıktı ');
    await who.click(within(dialog).getByRole('button', { name: 'Yarışmadan çek' }));
    expect(await screen.findByText('Ada Lovelace yarışmadan çekildi')).toBeInTheDocument();
    expect(api.moveEntrant).toHaveBeenCalledWith('c1', 'n1', 'withdraw', 'İşi çıktı');
    expect(await outList()).toHaveTextContent('Ada Lovelace');
    expect(screen.queryByLabelText('Ada Lovelace: puan')).not.toBeInTheDocument();
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByRole('list', { name: 'Yarışmadan çıkanlar' })).toContainElement(
        document.activeElement as HTMLElement,
      ),
    );
  });

  it('keeps the reason and reads the lists again when the status changed meanwhile', async () => {
    api.moveEntrant.mockRejectedValue(
      new ProblemError(409, 'Conflict', { code: 'entrant_status' }),
    );
    const who = user();
    render(<CompetitionBoard eventId="e1" canManage />);
    await outList();
    await menu(who, 'Dennis Ritchie');
    await who.click(screen.getByRole('menuitem', { name: 'Yeniden al…' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Dennis Ritchie yarışmaya yeniden alınsın mı?',
    });
    await who.type(within(dialog).getByLabelText('Neden'), 'İyileşti');
    api.entrants.mockResolvedValue([...ACTIVE, { ...DENNIS, status: 'disqualified' }]);
    await who.click(within(dialog).getByRole('button', { name: 'Yeniden al' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'durumu bu arada değişmiş; liste yenilendi',
    );
    expect(within(dialog).getByLabelText('Neden')).toHaveValue('İyileşti');
    expect(api.leaderboard).toHaveBeenCalledTimes(2);
    await who.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(await outList()).toHaveTextContent('Diskalifiye');
    expect(screen.queryByText('Çekildi')).not.toBeInTheDocument();
  });

  it.each([
    ['entrant_ticket_inactive', 409, 'bileti iptal edilmiş'],
    ['own_entrant', 403, 'Kendi durumunu değiştiremezsin'],
  ])('says why it was refused: %s', async (code, status, text) => {
    api.moveEntrant.mockRejectedValue(new ProblemError(status, 'Refused', { code }));
    const who = user();
    render(<CompetitionBoard eventId="e1" canManage />);
    await outList();
    await menu(who, 'Ken Thompson');
    await who.click(screen.getByRole('menuitem', { name: 'Yeniden al…' }));
    const dialog = await screen.findByRole('alertdialog');
    await who.type(within(dialog).getByLabelText('Neden'), 'İtiraz');
    await who.click(within(dialog).getByRole('button', { name: 'Yeniden al' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(text);
  });

  it('says so when everyone is out', async () => {
    api.leaderboard.mockResolvedValue(boardOf());
    api.entrants.mockResolvedValue([DENNIS]);
    render(<CompetitionBoard eventId="e1" canManage />);
    expect(await outList()).toBeInTheDocument();
    expect(screen.getByText('Sıralamada kimse yok')).toBeInTheDocument();
  });

  it('says when they could not be read, and reads them again', async () => {
    api.entrants
      .mockRejectedValueOnce(new ProblemError(503, 'Service Unavailable'))
      .mockResolvedValue([DENNIS]);
    const who = user();
    render(<CompetitionBoard eventId="e1" canManage />);
    await who.click(await screen.findByRole('button', { name: 'Tekrar dene' }));
    expect(await outList()).toHaveTextContent('Dennis Ritchie');
  });

  it.each([
    ['who may only read', false, 'running' as const],
    ['a cancelled competition', true, 'cancelled' as const],
  ])('shows them without a button: %s', async (_, canManage, status) => {
    api.listByEvent.mockResolvedValue([{ ...competition, status }]);
    render(<CompetitionBoard eventId="e1" canManage={canManage} />);
    expect(await outList()).toHaveTextContent('Dennis Ritchie');
    expect(screen.queryByRole('button', { name: /: eylemler$/ })).not.toBeInTheDocument();
  });

  it('leaves no trace over a core that takes nobody out', async () => {
    const old = [ADA, LINUS].map((one) => ({
      rank: one.rank,
      entrantId: one.entrantId,
      displayName: one.displayName,
      score: one.score,
      entryId: one.entryId,
    }));
    api.leaderboard.mockResolvedValue({ ...boardOf(), rows: old });
    api.entrants.mockRejectedValue(new ProblemError(503, 'Service Unavailable'));
    const who = user();
    render(<CompetitionBoard eventId="e1" canManage />);
    expect(await menu(who, 'Ada Lovelace')).toEqual(['Puanı geri al…']);
    expect(screen.queryByText('Yarışmadan çıkanlar')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
