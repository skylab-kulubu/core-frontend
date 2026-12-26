import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { eventsApi } from '@/lib/api/events';
import { competitionsApi } from '@/lib/api/competitions';
import { pickCommand } from '@/test/competition-menu';

jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));
jest.mock('@/lib/api/events', () => ({ eventsApi: { list: jest.fn() } }));
jest.mock('@/lib/api/competition-awards', () => ({
  ...jest.requireActual('@/lib/api/competition-awards'),
  awardsApi: {
    list: () => Promise.resolve([]),
    certificates: () => Promise.resolve({ awards: [], batches: [], certificates: [] }),
  },
}));
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: {
    listByEvent: jest.fn(),
    create: jest.fn(),
    copy: jest.fn(),
    update: jest.fn(),
    move: jest.fn(),
    cancel: jest.fn(),
    archive: jest.fn(),
    restore: jest.fn(),
    revoke: jest.fn(),
    candidates: jest.fn(),
    addEntrants: jest.fn(),
    score: jest.fn(),
    entries: jest.fn(),
    entrants: jest.fn(),
    adjustments: jest.fn(),
    history: jest.fn(),
    leaderboard: jest.fn(),
    results: jest.fn(),
    staff: jest.fn(),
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

const board = {
  competitionId: 'c1',
  stageId: 'st1',
  strategy: 'manual',
  rows: [
    { rank: 1, entrantId: 'n1', displayName: 'Ada Lovelace', score: 50, entryId: 'x1' },
    { rank: null, entrantId: 'n2', displayName: 'Grace Hopper', score: null, entryId: null },
  ],
};

/** Esc with someone picked: the drawer asks, then closes; what is being saved goes on. */
async function closeDrawer(user: ReturnType<typeof userEvent.setup>) {
  await user.keyboard('{Escape}');
  const ask = await screen.findByRole('alertdialog', {
    name: 'Kaydedilmemiş değişiklikler silinsin mi?',
  });
  await user.click(within(ask).getByRole('button', { name: 'Değişiklikleri sil' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Katılımcı ekle' })).not.toBeInTheDocument(),
  );
}

describe('CompetitionBoard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/events/e1/competition');
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({});
    api.listByEvent.mockResolvedValue([competition]);
    api.leaderboard.mockResolvedValue(board);
    api.entrants.mockResolvedValue([]);
    api.history.mockResolvedValue([]);
    api.score.mockResolvedValue({ id: 'x2', entrantId: 'n2', points: 30, recordedAt: '' });
  });

  it('says there is none yet and offers to add one to who manages', async () => {
    api.listByEvent.mockResolvedValue([]);
    render(<CompetitionBoard eventId="e1" canManage />);
    expect(await screen.findByText('Henüz yarışma yok')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Yarışma ekle' })).toBeInTheDocument();
  });

  it('shows and hides the history, and reads again, from the menu', async () => {
    const user = userEvent.setup();
    api.entries.mockResolvedValue([]);
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByText('Grace Hopper');
    const more = screen.getByRole('button', { name: 'Diğer eylemler' });
    await pickCommand(user, 'Geçmiş');
    expect(await screen.findByText('Puan geçmişi')).toBeInTheDocument();
    await waitFor(() => expect(more).toHaveFocus());
    await pickCommand(user, 'Geçmişi gizle');
    await waitFor(() => expect(screen.queryByText('Puan geçmişi')).not.toBeInTheDocument());

    let answer: (found: typeof board) => void = () => undefined;
    api.leaderboard.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await pickCommand(user, 'Yenile');
    expect(more).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Yenileniyor…')).toBeInTheDocument();
    await act(async () => answer(board));
    expect(more).not.toHaveAttribute('aria-busy');
    expect(screen.queryByText('Yenileniyor…')).not.toBeInTheDocument();
  });

  it.each([
    ['who only reads', false, undefined, true],
    ['its staff', false, { publish: true, assignStaff: false, archive: false }, false],
    ['who manages the Event', true, undefined, false],
  ])(
    'keeps "Yenile" and "Geçmiş" in the menu, unless there is nothing else: %s',
    async (...given) => {
      const [, canManage, can, written] = given;
      api.staff.mockResolvedValue([]);
      api.entries.mockResolvedValue([]);
      api.listByEvent.mockResolvedValue([{ ...competition, can }]);
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage={canManage} />);
      const bar = within(await screen.findByRole('group', { name: 'Yarışma komutları' }));
      const names = () => bar.getAllByRole('button').map((one) => one.textContent);
      if (!written) {
        expect(names()).toContain('Diğer');
        expect(names()).not.toContain('Yenile');
        await user.click(bar.getByRole('button', { name: 'Diğer eylemler' }));
        const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
        expect(items).toEqual(expect.arrayContaining(['Yenile', 'Geçmiş']));
        return;
      }
      expect(names()).toEqual(['Yenile', 'Geçmiş']);
      await user.click(bar.getByRole('button', { name: 'Geçmiş' }));
      expect(await screen.findByText('Puan geçmişi')).toBeInTheDocument();
      expect(bar.getByRole('button', { name: 'Geçmişi gizle' })).toHaveFocus();
      let answer: (found: typeof board) => void = () => undefined;
      api.leaderboard.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      const again = bar.getByRole('button', { name: 'Yenile' });
      await user.click(again);
      expect(again).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByText('Yenileniyor…')).toBeInTheDocument();
      await act(async () => answer(board));
      expect(again).not.toHaveAttribute('aria-busy');
    },
  );

  it('offers a copy where core copies competitions, beside adding one and in the menu', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({ features: { competitionCopy: true } });
    api.listByEvent.mockResolvedValue([]);
    const { unmount } = render(<CompetitionBoard eventId="e1" canManage />);
    expect(await screen.findByRole('button', { name: 'Yarışma kopyala…' })).toBeInTheDocument();
    unmount();
    api.listByEvent.mockResolvedValue([competition]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Yarışma kopyala…' })).toBeInTheDocument();
  });

  it('shows a copy whose answer was lost, once the list is read again', async () => {
    (capabilitiesApi.get as jest.Mock).mockResolvedValue({
      otherTeams: { can: { 'competition.manage': true } },
      features: { competitionCopy: true },
    });
    (eventsApi.list as jest.Mock).mockResolvedValue([
      { id: 'e0', name: 'Hafta 1', ownerTeam: 'GECEKODU' },
    ]);
    let copied = false;
    api.listByEvent.mockImplementation((id) =>
      Promise.resolve(
        id === 'e0'
          ? [{ ...competition, id: 'c0', eventId: 'e0' }]
          : copied
            ? [competition, { ...competition, id: 'c2', name: 'Kopya', status: 'draft' as const }]
            : [competition],
      ),
    );
    api.copy.mockImplementation(() => {
      copied = true;
      return Promise.reject(new TypeError('Failed to fetch'));
    });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Yarışma kopyala…' }));
    const drawer = await screen.findByRole('dialog', { name: 'Yarışma kopyala' });
    await user.click(await within(drawer).findByRole('button', { name: /Hafta 1/ }));
    await user.click(within(drawer).getByRole('button', { name: 'Kopyala' }));
    expect(await within(drawer).findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Kopya')).toBeInTheDocument();
    // The one on screen stays there
    expect(
      screen.getByRole('heading', { name: 'Kod yarışı', level: 2, hidden: true }),
    ).toBeInTheDocument();
  });

  it('creates a competition from its name', async () => {
    api.listByEvent.mockResolvedValue([]);
    api.create.mockResolvedValue({ ...competition, status: 'draft' });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: 'Yarışma ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Yarışma ekle' });
    await user.type(within(drawer).getByLabelText('Ad'), 'Kod yarışı');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(api.create).toHaveBeenCalledWith('e1', { name: 'Kod yarışı', description: '' });
    expect(await screen.findByRole('heading', { name: 'Kod yarışı' })).toBeInTheDocument();
    expect(window.location.search).toBe('?yarisma=c1');
  });

  it('shows the table with its figures and writes a first score in place', async () => {
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    expect((await screen.findAllByText('Ada Lovelace')).length).toBeGreaterThan(0);
    const figures = screen.getByRole('group', { name: 'Özet' });
    expect(within(figures).getByText('Puanlanan').nextSibling).toHaveTextContent('1');
    // The first ones' bars name the score alone: it is no share of anything
    expect(screen.getByText('İlk sıradakiler')).toBeInTheDocument();
    expect(screen.queryByText(/%\d/)).toBeNull();
    await user.type(screen.getByLabelText('Grace Hopper: puan'), '30,5{Enter}');
    await waitFor(() =>
      expect(api.score).toHaveBeenCalledWith('c1', { entrantId: 'n2', points: 30.5 }),
    );
  });

  it('shows a decimal with its comma, and writes no correction for the same score', async () => {
    api.leaderboard.mockResolvedValue({
      ...board,
      rows: board.rows.map((row, index) => (index === 0 ? { ...row, score: 40.5 } : row)),
    });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const cell = await screen.findByLabelText('Ada Lovelace: puan');
    expect(cell).toHaveValue('40,5');
    await user.clear(cell);
    await user.type(cell, '40.50{Enter}');
    expect(cell).toHaveValue('40,5');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(api.score).not.toHaveBeenCalled();
  });

  it('asks whether 1.250 is a thousand or a decimal, and writes neither meanwhile', async () => {
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const cell = await screen.findByLabelText('Grace Hopper: puan');
    await user.type(cell, '1.250{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Binlikse 1250, ondalıksa 1,250 yaz.',
    );
    expect(cell).toBeInvalid();
    expect(cell).toHaveAccessibleDescription(/Binlikse 1250/);
    expect(api.score).not.toHaveBeenCalled();
    await user.clear(cell);
    await user.type(cell, '1250{Enter}');
    await waitFor(() =>
      expect(api.score).toHaveBeenCalledWith('c1', { entrantId: 'n2', points: 1250 }),
    );
  });

  it('asks why before correcting a written score and names the score it replaces', async () => {
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const cell = await screen.findByLabelText('Ada Lovelace: puan');
    await user.clear(cell);
    await user.type(cell, '55{Enter}');
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByLabelText('Neden'), 'Jüri düzeltti');
    await user.click(within(dialog).getByRole('button', { name: 'Puanı düzelt' }));
    await waitFor(() =>
      expect(api.score).toHaveBeenCalledWith('c1', {
        entrantId: 'n1',
        points: 55,
        replacesId: 'x1',
        reason: 'Jüri düzeltti',
      }),
    );
  });

  it('puts the saved score back in the cell when the correction is given up', async () => {
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const cell = await screen.findByLabelText('Ada Lovelace: puan');
    await user.clear(cell);
    await user.type(cell, '55{Enter}');
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Ada Lovelace: puan')).toHaveValue('50');
    expect(api.score).not.toHaveBeenCalled();
  });

  it('writes once for Enter and then leaving the cell before the table reads again', async () => {
    let reads = 0;
    // The table's second read hangs: the cell still shows the typed score, not a saved one
    api.leaderboard.mockImplementation(() => {
      reads += 1;
      return reads === 1 ? Promise.resolve(board) : new Promise(() => undefined);
    });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const cell = await screen.findByLabelText('Grace Hopper: puan');
    await user.type(cell, '30{Enter}');
    await user.tab();
    await waitFor(() => expect(api.leaderboard).toHaveBeenCalledTimes(2));
    expect(api.score).toHaveBeenCalledTimes(1);
    expect(api.score).toHaveBeenCalledWith('c1', { entrantId: 'n2', points: 30 });
  });

  it('says another organizer changed the score meanwhile and reads the table again', async () => {
    api.score.mockRejectedValue(new ProblemError(409, 'Conflict', { code: 'score_changed' }));
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.type(await screen.findByLabelText('Grace Hopper: puan'), '10{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('başka biri puanı değiştirdi');
    await waitFor(() => expect(api.leaderboard).toHaveBeenCalledTimes(2));
  });

  it('leaves the scores read-only for who does not manage', async () => {
    render(<CompetitionBoard eventId="e1" canManage={false} />);
    expect((await screen.findAllByText('Ada Lovelace')).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText('Grace Hopper: puan')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Katılımcı ekle' })).not.toBeInTheDocument();
  });

  it('adds those who came in as entrants', async () => {
    api.candidates.mockResolvedValue([
      {
        ticketId: 't1',
        displayName: 'Linus T',
        ticketType: 'REGISTERED',
        checkedIn: true,
        entrant: false,
      },
      {
        ticketId: 't2',
        displayName: 'Ken T',
        ticketType: 'GUEST',
        checkedIn: false,
        entrant: false,
      },
      {
        ticketId: 't3',
        displayName: 'Ada Lovelace',
        ticketType: 'REGISTERED',
        checkedIn: true,
        entrant: true,
      },
    ]);
    api.addEntrants.mockResolvedValue([]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: 'Katılımcı ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Katılımcı ekle' });
    await user.click(await within(drawer).findByRole('checkbox', { name: /Linus T/ }));
    expect(within(drawer).queryByText('Ken T')).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: '1 kişiyi ekle' }));
    expect(api.addEntrants).toHaveBeenCalledWith('c1', ['t1']);
  });

  it.each([true, false])(
    'says who adds a searched person without a registration, with a way there: %s',
    async (reads) => {
      const ken = {
        ticketId: 't2',
        displayName: 'Ken T',
        ticketType: 'REGISTERED' as const,
        checkedIn: false,
        entrant: false,
      };
      api.candidates.mockImplementation(async (_, q) => (q === 'yok' ? [] : [ken]));
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage canReadTickets={reads} />);
      await user.click(await screen.findByRole('button', { name: 'Katılımcı ekle' }));
      const drawer = await screen.findByRole('dialog', { name: 'Katılımcı ekle' });
      const search = within(drawer).getByRole('searchbox', { name: 'Kayıt ara' });
      const note = /Kaydı olmayan kişiyi önce/;
      // Registered but not come in yet: under Tümü, not missing
      await user.type(search, 'ken');
      expect(
        await within(drawer).findByText('Kapıdan giren, eklenmemiş kayıt yok'),
      ).toBeInTheDocument();
      expect(within(drawer).queryByText(note)).not.toBeInTheDocument();
      await user.clear(search);
      await user.type(search, 'yok');
      expect(await within(drawer).findByText(note)).toHaveTextContent(
        'Eklenmemiş kayıt yok. Kaydı olmayan kişiyi önce Katılımcılar’dan etkinliğin lideri ya da yönetim ekler.',
      );
      const link = within(drawer).queryByRole('link', { name: 'Katılımcılar' });
      if (reads) expect(link).toHaveAttribute('href', '/events/e1/participants');
      else expect(link).toBeNull();
    },
  );

  describe('when a picked person turns out to be an entrant already', () => {
    const linus = {
      ticketId: 't1',
      displayName: 'Linus T',
      ticketType: 'REGISTERED' as const,
      checkedIn: true,
      entrant: false,
    };
    const ken = { ...linus, ticketId: 't2', displayName: 'Ken T' };

    async function addBoth() {
      api.addEntrants.mockRejectedValue(
        new ProblemError(409, 'Conflict', { code: 'ticket_taken' }),
      );
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await user.click(await screen.findByRole('button', { name: 'Katılımcı ekle' }));
      const drawer = await screen.findByRole('dialog', { name: 'Katılımcı ekle' });
      await user.click(await within(drawer).findByRole('checkbox', { name: /Linus T/ }));
      await user.click(within(drawer).getByRole('checkbox', { name: /Ken T/ }));
      await user.click(within(drawer).getByRole('button', { name: '2 kişiyi ekle' }));
      return drawer;
    }

    it('reads the list again and clears the selection', async () => {
      api.candidates
        .mockResolvedValueOnce([linus, ken])
        .mockResolvedValue([{ ...linus, entrant: true }, ken]);
      const drawer = await addBoth();
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(
        'Seçilenlerden biri zaten katılımcı; liste yenilendi, yeniden seç.',
      );
      expect(within(drawer).queryByText('Linus T')).not.toBeInTheDocument();
      expect(within(drawer).getByRole('checkbox', { name: /Ken T/ })).not.toBeChecked();
      expect(within(drawer).getByRole('button', { name: 'Kişi seç' })).toBeDisabled();
    });

    it('does not call the list renewed when it could not be read, until it is', async () => {
      api.candidates
        .mockResolvedValueOnce([linus, ken])
        .mockRejectedValueOnce(new ProblemError(500, 'Internal Server Error'))
        .mockResolvedValue([linus]);
      const drawer = await addBoth();
      expect(await within(drawer).findByRole('alert')).toHaveTextContent(
        'Seçilenlerden biri zaten katılımcı; liste yenilenemedi.',
      );
      expect(within(drawer).getByRole('button', { name: 'Kişi seç' })).toBeDisabled();
      await userEvent.click(within(drawer).getByRole('button', { name: 'Tekrar dene' }));
      await waitFor(() => expect(within(drawer).queryByRole('alert')).not.toBeInTheDocument());
      expect(document.activeElement).toContainElement(within(drawer).getByText('Linus T'));
      expect(document.body).not.toHaveFocus();
    });
  });

  it('keeps saying a picked person was taken when the reader searched during the save', async () => {
    const linus = {
      ticketId: 't1',
      displayName: 'Linus T',
      ticketType: 'REGISTERED' as const,
      checkedIn: true,
      entrant: false,
    };
    const ken = { ...linus, ticketId: 't2', displayName: 'Ken T' };
    api.candidates.mockImplementation(async (_, q) => (q ? [ken] : [linus, ken]));
    let refuse: (reason: Error) => void = () => undefined;
    api.addEntrants.mockReturnValue(
      new Promise((_, reject) => {
        refuse = reject;
      }),
    );
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: 'Katılımcı ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Katılımcı ekle' });
    await user.click(await within(drawer).findByRole('checkbox', { name: /Linus T/ }));
    await user.click(within(drawer).getByRole('button', { name: '1 kişiyi ekle' }));
    await user.type(within(drawer).getByRole('searchbox', { name: 'Kayıt ara' }), 'ken');
    refuse(new ProblemError(409, 'Conflict', { code: 'ticket_taken' }));
    const note = 'Seçilenlerden biri zaten katılımcı; liste yenilendi, yeniden seç.';
    expect(await within(drawer).findByText(note)).toBeInTheDocument();
    // The list is the new search's, read before and after the typing settles
    await new Promise((settled) => setTimeout(settled, 400));
    expect(within(drawer).getByText(note)).toBeInTheDocument();
    expect(within(drawer).queryByText('Linus T')).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('checkbox', { name: /Ken T/ }));
    expect(within(drawer).queryByText(note)).not.toBeInTheDocument();
  });

  it('counts nobody before the entrants list was ever read', async () => {
    api.candidates
      .mockRejectedValueOnce(new ProblemError(503, 'Service Unavailable'))
      .mockResolvedValue([]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: 'Katılımcı ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Katılımcı ekle' });
    expect(await within(drawer).findByRole('alert')).toBeInTheDocument();
    const who = within(drawer).getByRole('group', { name: 'Kimler' });
    expect(who).not.toHaveTextContent('0');
    await user.click(within(drawer).getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(who).toHaveTextContent('Tümü0'));
  });

  it('leaves out the ranking of a competition left before it was read', async () => {
    const second = { ...competition, id: 'c2', name: 'Bilgi yarışı', status: 'open' as const };
    api.listByEvent.mockResolvedValue([competition, second]);
    let answerFirst: (value: typeof board) => void = () => undefined;
    api.leaderboard.mockImplementation((id) =>
      id === 'c1'
        ? new Promise((resolve) => {
            answerFirst = resolve;
          })
        : Promise.resolve({
            ...board,
            competitionId: 'c2',
            rows: [{ ...board.rows[0], displayName: 'Barbara Liskov' }],
          }),
    );
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: /Bilgi yarışı/ }));
    expect((await screen.findAllByText('Barbara Liskov')).length).toBeGreaterThan(0);
    await act(async () => answerFirst(board));
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
    expect(screen.getAllByText('Barbara Liskov').length).toBeGreaterThan(0);
  });

  describe('with a write still running when another competition is picked', () => {
    const second = { ...competition, id: 'c2', name: 'Bilgi yarışı', status: 'open' as const };
    const secondBoard = {
      ...board,
      competitionId: 'c2',
      rows: [{ ...board.rows[0], entrantId: 'n9', displayName: 'Barbara Liskov' }],
    };
    let settleWrite: { resolve: () => void; reject: (reason: Error) => void };
    const running = <T,>(value: T) =>
      new Promise<T>((resolve, reject) => {
        settleWrite = { resolve: () => resolve(value), reject };
      });

    beforeEach(() => {
      api.listByEvent.mockResolvedValue([competition, second]);
      api.leaderboard.mockImplementation(async (id) => (id === 'c1' ? board : secondBoard));
    });

    async function pickSecond(user: ReturnType<typeof userEvent.setup>) {
      await user.click(screen.getByRole('button', { name: /Bilgi yarışı/ }));
      expect((await screen.findAllByText('Barbara Liskov')).length).toBeGreaterThan(0);
    }

    async function writeScore() {
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await user.type(await screen.findByLabelText('Grace Hopper: puan'), '30{Enter}');
      expect(api.score).toHaveBeenCalledTimes(1);
      await pickSecond(user);
    }

    it('does not bring the first ranking back once the score is written', async () => {
      api.score.mockReturnValue(
        running({ id: 'x2', entrantId: 'n2', points: 30, recordedAt: '' }) as never,
      );
      await writeScore();
      await act(async () => settleWrite.resolve());
      expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
      expect(screen.getAllByText('Barbara Liskov').length).toBeGreaterThan(0);
      expect(api.leaderboard.mock.calls.filter(([id]) => id === 'c1')).toHaveLength(1);
    });

    it('says the first one’s refused score by its competition’s name', async () => {
      api.score.mockReturnValue(running(undefined) as never);
      await writeScore();
      await act(async () => settleWrite.reject(new ProblemError(503, 'Service Unavailable')));
      expect(screen.getByRole('alert')).toHaveTextContent(/^Kod yarışı · Grace Hopper: ./);
    });

    it('writes a score on leaving its cell for another competition, and says it failed', async () => {
      api.score.mockRejectedValue(new ProblemError(503, 'Service Unavailable'));
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await user.type(await screen.findByLabelText('Grace Hopper: puan'), '30');
      await pickSecond(user);
      expect(api.score).toHaveBeenCalledWith('c1', { entrantId: 'n2', points: 30 });
      expect(await screen.findByRole('alert')).toHaveTextContent(/^Kod yarışı · Grace Hopper: ./);
      // Said once: back on its own competition the ranking tells
      await user.click(screen.getByRole('button', { name: /Kod yarışı/ }));
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    });

    it('says the first one’s refused status step by its name, not as the ranking’s', async () => {
      api.move.mockReturnValue(running(undefined) as never);
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await user.click(await screen.findByRole('button', { name: 'Kapat' }));
      expect(api.move).toHaveBeenCalledTimes(1);
      await pickSecond(user);
      await act(async () => settleWrite.reject(new ProblemError(503, 'Service Unavailable')));
      expect(screen.getByRole('alert')).toHaveTextContent(/^Kod yarışı · ./);
      expect(screen.getAllByText('Barbara Liskov').length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: 'Tekrar dene' })).not.toBeInTheDocument();
    });

    it('keeps the entrants drawer of the second open, with its own list', async () => {
      const row = {
        ticketType: 'REGISTERED' as const,
        checkedIn: true,
        entrant: false,
      };
      api.candidates.mockImplementation(async (id) =>
        id === 'c1'
          ? [{ ...row, ticketId: 't1', displayName: 'Linus T' }]
          : [{ ...row, ticketId: 't2', displayName: 'Ken T' }],
      );
      api.addEntrants.mockReturnValue(running([]) as never);
      const user = userEvent.setup();
      render(<CompetitionBoard eventId="e1" canManage />);
      await user.click(await screen.findByRole('button', { name: 'Katılımcı ekle' }));
      const first = await screen.findByRole('dialog', { name: 'Katılımcı ekle' });
      await user.click(await within(first).findByRole('checkbox', { name: /Linus T/ }));
      await user.click(within(first).getByRole('button', { name: '1 kişiyi ekle' }));
      await closeDrawer(user);

      await pickSecond(user);
      await user.click(screen.getByRole('button', { name: 'Katılımcı ekle' }));
      const next = await screen.findByRole('dialog', { name: 'Katılımcı ekle' });
      expect(within(next).queryByText('Linus T')).not.toBeInTheDocument();
      await user.click(await within(next).findByRole('checkbox', { name: /Ken T/ }));
      await act(async () => settleWrite.resolve());
      expect(within(next).getByRole('checkbox', { name: /Ken T/ })).toBeChecked();
      expect(within(next).getByRole('button', { name: '1 kişiyi ekle' })).toBeEnabled();
    });
  });

  it('says a refused save on the page, not in the entrants drawer opened since', async () => {
    api.candidates.mockResolvedValue([
      {
        ticketId: 't1',
        displayName: 'Linus T',
        ticketType: 'REGISTERED',
        checkedIn: true,
        entrant: false,
      },
    ]);
    let refuse: (reason: Error) => void = () => undefined;
    api.addEntrants.mockReturnValue(
      new Promise((_, reject) => {
        refuse = reject;
      }),
    );
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: 'Katılımcı ekle' }));
    const first = await screen.findByRole('dialog', { name: 'Katılımcı ekle' });
    await user.click(await within(first).findByRole('checkbox', { name: /Linus T/ }));
    await user.click(within(first).getByRole('button', { name: '1 kişiyi ekle' }));
    await closeDrawer(user);

    await user.click(screen.getByRole('button', { name: 'Katılımcı ekle' }));
    const next = await screen.findByRole('dialog', { name: 'Katılımcı ekle' });
    await user.click(await within(next).findByRole('checkbox', { name: /Linus T/ }));
    await act(async () => refuse(new ProblemError(409, 'Conflict', { code: 'ticket_taken' })));
    expect(within(next).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(next).getByRole('checkbox', { name: /Linus T/ })).toBeChecked();
    expect(within(next).getByRole('button', { name: '1 kişiyi ekle' })).toBeEnabled();
    expect(screen.getByText(/^Katılımcılar eklenmedi: Seçilenlerden biri/)).toBeInTheDocument();
  });

  it('says a score history that could not be read, and reads it again', async () => {
    api.entries
      .mockRejectedValueOnce(new ProblemError(503, 'Service Unavailable'))
      .mockRejectedValueOnce(new ProblemError(503, 'Service Unavailable'))
      .mockResolvedValue([{ id: 'x1', entrantId: 'n1', points: 50, recordedAt: '2026-12-05' }]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await pickCommand(user, 'Geçmiş');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('Puan yazılmadı')).not.toBeInTheDocument();
    // Failed again: the keyboard is still on the button
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(api.entries).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('button', { name: 'Tekrar dene' })).toHaveFocus();
    await user.keyboard('{Enter}');
    const row = await screen.findByText('Ada Lovelace: 50');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toContainElement(row));
    expect(document.body).not.toHaveFocus();
  });

  it('says an archive that could not be read, and reads it again', async () => {
    let refused = true;
    api.listByEvent.mockImplementation(async (_event, lifecycle) => {
      if (lifecycle !== 'inactive') return [];
      if (refused) throw new ProblemError(503, 'Service Unavailable');
      return [{ ...competition, name: 'Geçen yıl' }];
    });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage canArchive />);
    expect(await screen.findByText('Arşivdeki yarışmalar yüklenemedi')).toBeInTheDocument();
    expect(screen.queryByText('Henüz yarışma yok')).not.toBeInTheDocument();
    refused = false;
    await user.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    const archive = await screen.findByRole('button', { name: 'Göster' });
    expect(screen.queryByText('Arşivdeki yarışmalar yüklenemedi')).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toContainElement(archive));
    expect(document.body).not.toHaveFocus();
  });

  it('shows no empty table or zero figures for a ranking that could not be read', async () => {
    api.leaderboard.mockRejectedValueOnce(new ProblemError(503, 'Service Unavailable'));
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const again = await screen.findByRole('button', { name: 'Tekrar dene' });
    expect(screen.queryByRole('group', { name: 'Özet' })).not.toBeInTheDocument();
    expect(screen.queryByText('Puan yazılınca burada görünür')).not.toBeInTheDocument();
    await user.click(again);
    expect((await screen.findAllByText('Ada Lovelace')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Tekrar dene' })).not.toBeInTheDocument();
  });

  it('takes a written score back with its reason, writing none instead', async () => {
    api.revoke.mockResolvedValue({
      id: 'x1',
      entrantId: 'n1',
      points: 50,
      recordedAt: '',
      revokedAt: '2026-12-05T10:00:00Z',
      revokeReason: 'Yanlış kişi',
    });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: 'Ada Lovelace: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Puanı geri al…' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Ada Lovelace: 50 puan geri alınsın mı?',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Puanı geri al' }));
    expect(api.revoke).not.toHaveBeenCalled();
    expect(within(dialog).getByText('Neden gerekli.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Neden'), 'Yanlış kişi');
    await user.click(within(dialog).getByRole('button', { name: 'Puanı geri al' }));
    await waitFor(() => expect(api.revoke).toHaveBeenCalledWith('c1', 'x1', 'Yanlış kişi'));
    expect(api.score).not.toHaveBeenCalled();
    // The table is read again: the row has no live score left
    await waitFor(() => expect(api.leaderboard).toHaveBeenCalledTimes(2));
  });

  it.each([
    ['competition_conflict', 'Bu puan bu arada değişti ya da geri alındı; tablo yenilendi.'],
    [undefined, 'Bu puan zaten geri alınmış; tablo yenilendi.'],
    ['event_cancelled', 'Etkinlik iptal edilmiş.'],
  ])('says why a score was not taken back: 409 %s', async (code, text) => {
    api.revoke.mockRejectedValue(new ProblemError(409, 'Conflict', { code }));
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: 'Ada Lovelace: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Puanı geri al…' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByLabelText('Neden'), 'Yanlış kişi');
    await user.click(within(dialog).getByRole('button', { name: 'Puanı geri al' }));
    expect(await within(dialog).findByText(text)).toBeInTheDocument();
  });

  it('says the reason is missing in the cancel question, then core’s own refusal', async () => {
    api.cancel.mockRejectedValue(
      new ProblemError(400, 'Bad Request', {
        code: 'competition_invalid',
        fields: { reason: 'reason_too_long' },
      }),
    );
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'İptal et…' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Yarışmayı iptal et' }));
    expect(await within(dialog).findByText('Neden gerekli.')).toBeInTheDocument();
    expect(api.cancel).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText('Neden'), 'Hava');
    await user.click(within(dialog).getByRole('button', { name: 'Yarışmayı iptal et' }));
    expect(
      await within(dialog).findByText('Neden en çok 1000 karakter olabilir.'),
    ).toBeInTheDocument();
  });

  it('offers no score menu to a row without a score, nor to who does not manage', async () => {
    const { unmount } = render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByRole('button', { name: 'Ada Lovelace: eylemler' });
    expect(
      screen.queryByRole('button', { name: 'Grace Hopper: eylemler' }),
    ).not.toBeInTheDocument();
    unmount();
    render(<CompetitionBoard eventId="e1" canManage={false} />);
    expect((await screen.findAllByText('Ada Lovelace')).length).toBeGreaterThan(0);
    expect(
      screen.queryByRole('button', { name: 'Ada Lovelace: eylemler' }),
    ).not.toBeInTheDocument();
  });

  it('archives a competition for who may, and offers it back from the archive', async () => {
    api.listByEvent.mockImplementation(async (_event, lifecycle) =>
      lifecycle === 'inactive' ? [] : [competition],
    );
    api.archive.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage canArchive />);
    await screen.findByRole('heading', { name: 'Kod yarışı' });
    await user.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Arşivle…' }));
    const dialog = await screen.findByRole('alertdialog', { name: '"Kod yarışı" arşivlensin mi?' });
    api.listByEvent.mockImplementation(async (_event, lifecycle) =>
      lifecycle === 'inactive' ? [competition] : [],
    );
    await user.click(within(dialog).getByRole('button', { name: 'Arşivle' }));
    expect(api.archive).toHaveBeenCalledWith('c1');
    expect(await screen.findByText('Güncel yarışma yok')).toBeInTheDocument();
    const archive = screen.getByRole('region', { name: 'Arşivdeki yarışmalar' });
    await user.click(within(archive).getByRole('button', { name: 'Göster' }));
    api.restore.mockResolvedValue(competition);
    api.listByEvent.mockImplementation(async (_event, lifecycle) =>
      lifecycle === 'inactive' ? [] : [competition],
    );
    await user.click(within(archive).getByRole('button', { name: 'Geri al' }));
    expect(api.restore).toHaveBeenCalledWith('c1');
    expect(await screen.findByRole('heading', { name: 'Kod yarışı' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Arşivdeki yarışmalar' })).not.toBeInTheDocument();
  });

  it('says there is no current one while one waits in the archive, and why a restore failed', async () => {
    api.listByEvent.mockImplementation(async (_event, lifecycle) =>
      lifecycle === 'inactive' ? [competition] : [],
    );
    api.restore.mockRejectedValue(new ProblemError(403, 'Forbidden'));
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage canArchive />);
    expect(await screen.findByText('Güncel yarışma yok')).toBeInTheDocument();
    const archive = screen.getByRole('region', { name: 'Arşivdeki yarışmalar' });
    await user.click(within(archive).getByRole('button', { name: 'Göster' }));
    await user.click(within(archive).getByRole('button', { name: 'Geri al' }));
    expect(await within(archive).findByRole('alert')).toHaveTextContent(/^Kod yarışı: /);
    // The list itself still reads: no failed state over the page
    expect(screen.getByText('Güncel yarışma yok')).toBeInTheDocument();
  });

  it('neither archives nor reads the archive for who may not archive', async () => {
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByRole('heading', { name: 'Kod yarışı' });
    await user.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Düzenle' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Arşivle…' })).not.toBeInTheDocument();
    expect(api.listByEvent).not.toHaveBeenCalledWith('e1', 'inactive');
  });

  it('takes core’s word on each Competition over the Event’s rights', async () => {
    api.staff.mockResolvedValue([]);
    api.listByEvent.mockResolvedValue([
      { ...competition, can: { publish: true, assignStaff: false, archive: false } },
    ]);
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage={false} canArchive />);
    expect(await screen.findByLabelText('Grace Hopper: puan')).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
    const items = (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
    expect(items).toEqual([
      'Kayıtlıların hepsini ekle…',
      'Yenile',
      'Geçmiş',
      'Düzenle',
      'İptal et…',
    ]);
  });

  it('shows the staff only over a core that has them, and names them in the history', async () => {
    api.history.mockResolvedValue([
      {
        id: 'h1',
        kind: 'staff_granted',
        at: '2026-10-01T10:00:00Z',
        actorName: 'Leyla Lider',
        personName: 'Ada Görevli',
        data: { staffId: 's1' },
      },
      {
        id: 'h2',
        kind: 'staff_revoked',
        at: '2026-10-02T10:00:00Z',
        actorName: 'Leyla Lider',
        personName: 'Ada Görevli',
        data: { staffId: 's1' },
      },
    ]);
    const user = userEvent.setup();
    const { unmount } = render(<CompetitionBoard eventId="e1" canManage />);
    await pickCommand(user, 'Geçmiş');
    expect(await screen.findByText('Ada Görevli görevli oldu')).toBeInTheDocument();
    expect(screen.getByText('Ada Görevli görevden alındı')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Görevliler' })).not.toBeInTheDocument();
    expect(api.staff).not.toHaveBeenCalled();
    unmount();
    api.staff.mockResolvedValue([]);
    api.listByEvent.mockResolvedValue([
      { ...competition, can: { publish: true, assignStaff: true, archive: true } },
    ]);
    render(<CompetitionBoard eventId="e1" canManage />);
    expect(await screen.findByRole('heading', { name: 'Görevliler' })).toBeInTheDocument();
  });

  it('moves the status with its own command', async () => {
    api.move.mockResolvedValue({ ...competition, status: 'closed' });
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: 'Kapat' }));
    expect(api.move).toHaveBeenCalledWith('c1', 'close');
    expect(await screen.findByText('Kapandı')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Yeniden aç' })).toBeInTheDocument();
  });
});
