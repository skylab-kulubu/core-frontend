import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { ProblemError } from '@/lib/api/core';
import {
  competitionsApi,
  type Competition,
  type Entrant,
  type EntrantCandidate,
  type LeaderboardRow,
  type Result,
  type ResultPreview,
} from '@/lib/api/competitions';
import { saveBlob } from '@/lib/api/exports';
import type { SeriesEvent } from '@/components/scheduling/CompetitionSeries';
import { pickCommand } from '@/test/competition-menu';

jest.mock('@/lib/api/capabilities', () => ({
  capabilitiesApi: { get: () => Promise.resolve({}) },
}));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));
jest.mock('@/lib/api/series', () => ({ seriesApi: { list: () => Promise.resolve([]) } }));
jest.mock('@/lib/api/exports', () => ({ saveBlob: jest.fn() }));
jest.mock('@/lib/attendee-import', () => ({
  ...jest.requireActual('@/lib/attendee-import'),
  decodeImportFile: () => 'Takım;E-posta',
}));
jest.mock('@/lib/api/competition-awards', () => ({
  ...jest.requireActual('@/lib/api/competition-awards'),
  awardsApi: {
    list: () => Promise.resolve([]),
    certificates: () => Promise.resolve({ awards: [], batches: [], certificates: [] }),
  },
}));
jest.mock('@/lib/api/competition-imports', () => ({
  importsApi: { list: () => Promise.resolve(null) },
}));
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: {
    listByEvent: jest.fn(),
    get: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    candidates: jest.fn(),
    addTeam: jest.fn(),
    changeTeam: jest.fn(),
    importTeams: jest.fn(),
    moveEntrant: jest.fn(),
    score: jest.fn(),
    entries: jest.fn(),
    entrants: jest.fn(),
    adjustments: jest.fn(),
    history: jest.fn(),
    leaderboard: jest.fn(),
    previewResult: jest.fn(),
    results: jest.fn(),
    result: jest.fn(),
    hideName: jest.fn(),
  },
}));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;

const competition = (values: Partial<Competition> = {}): Competition => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'GECEKODU',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'team',
  teamMin: 2,
  teamMax: 3,
  status: 'open',
  stages: [],
  createdAt: '',
  updatedAt: '',
  publicResults: true,
  latestResult: null,
  unpublishedChanges: false,
  can: { publish: true },
  ...values,
});

const member = (ticketId: string, displayName: string) => ({
  ticketId,
  ticketType: 'REGISTERED',
  displayName,
});
const ADA = member('t1', 'Ada Lovelace');
const GRACE = member('t2', 'Grace Hopper');
const LINUS = member('t3', 'Linus Torvalds');

const entrant = (id: string, displayName: string, more: Partial<Entrant> = {}): Entrant => ({
  id,
  competitionId: 'c1',
  kind: 'team',
  status: 'active',
  nameHidden: false,
  displayName,
  members: [],
  createdAt: '',
  ...more,
});
const KEDILER = entrant('n1', 'Kediler', { members: [ADA, GRACE] });
const KAPLANLAR = entrant('n2', 'Kaplanlar', { members: [LINUS], status: 'withdrawn' });

const row = (one: Entrant, rank: number | null, score: number | null): LeaderboardRow => ({
  rank,
  entrantId: one.id,
  kind: one.kind,
  displayName: one.displayName,
  members: one.members,
  score,
  rawScore: score,
  entryId: score === null ? null : `x-${one.id}`,
});

const candidate = (
  ticketId: string,
  displayName: string,
  values: Partial<EntrantCandidate> = {},
): EntrantCandidate => ({
  ticketId,
  displayName,
  ticketType: 'REGISTERED',
  checkedIn: false,
  entrant: false,
  ...values,
});
const PEOPLE = [
  candidate('t1', 'Ada Lovelace', { entrant: true }),
  candidate('t2', 'Grace Hopper', { entrant: true }),
  candidate('t4', 'Ken Thompson'),
  candidate('t5', 'Dennis Ritchie'),
  candidate('t6', 'Barbara Liskov', { checkedIn: true }),
];

const EVENT: SeriesEvent = {
  id: 'e1',
  name: 'Gece',
  ownerTeam: 'GECEKODU',
  status: 'published',
  startDate: '2026-12-20T15:00:00Z',
};

const refused = (status: number, code?: string, fields: Record<string, unknown> = {}) =>
  new ProblemError(status, 'Refused', { code, fields });

function shown(
  one: Competition | null,
  entrants: Entrant[] = [KEDILER, KAPLANLAR],
  ranked = [row(KEDILER, 1, 50)],
) {
  api.listByEvent.mockImplementation(async (_, lifecycle) => (lifecycle || !one ? [] : [one]));
  if (one) api.get.mockResolvedValue(one);
  api.entrants.mockResolvedValue(entrants);
  api.leaderboard.mockResolvedValue({
    competitionId: 'c1',
    stageId: 'st1',
    strategy: 'manual',
    rows: ranked,
  });
}

const show = (props: Partial<React.ComponentProps<typeof CompetitionBoard>> = {}) =>
  render(<CompetitionBoard eventId="e1" canManage {...props} />);

// jsdom has no PointerEvent; base-ui's Switch sends one on a click
beforeAll(() => {
  if (!('PointerEvent' in window)) {
    Object.defineProperty(window, 'PointerEvent', { value: MouseEvent, configurable: true });
  }
});

beforeEach(() => {
  jest.resetAllMocks();
  window.history.replaceState(null, '', '/events/e1/competition');
  shown(competition());
  api.candidates.mockResolvedValue(PEOPLE);
  api.entries.mockResolvedValue([]);
  api.adjustments.mockResolvedValue([]);
  api.history.mockResolvedValue([]);
  api.results.mockResolvedValue([]);
});

describe('who enters a competition', () => {
  const openForm = async (command: string, title: string) => {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: command }));
    return { user, drawer: await screen.findByRole('dialog', { name: title }) };
  };

  it('asks for the mode and the sizes of a new one, where core takes teams', async () => {
    shown(null);
    api.create.mockResolvedValue(competition({ status: 'draft' }));
    show({ seriesEvent: EVENT });
    const { user, drawer } = await openForm('Yarışma ekle', 'Yarışma ekle');
    await user.type(within(drawer).getByLabelText('Ad'), 'Kod yarışı');
    expect(within(drawer).queryByLabelText('En az üye')).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Takım' }));
    await user.type(within(drawer).getByLabelText('En az üye'), '4');
    await user.type(within(drawer).getByLabelText('En çok üye'), '3');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Üye sayılarını 1 ile 100 arasında yaz; en azı en çoğundan büyük olamaz.',
    );
    expect(api.create).not.toHaveBeenCalled();
    await user.clear(within(drawer).getByLabelText('En az üye'));
    await user.type(within(drawer).getByLabelText('En az üye'), '2');
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(api.create).toHaveBeenCalledWith('e1', {
        name: 'Kod yarışı',
        description: '',
        entrantMode: 'team',
        teamMin: 2,
        teamMax: 3,
      }),
    );
  });

  it.each([
    ['a core without teams', competition({ teamMin: undefined, teamMax: undefined })],
    ['an event without competitions, over a core without Series', null],
  ])('says nothing of teams over %s', async (_, one) => {
    shown(one && { ...one, entrantMode: 'individual' }, [], []);
    show();
    if (one) {
      expect(await screen.findByRole('button', { name: 'Katılımcı ekle' })).toBeInTheDocument();
      expect(screen.queryByText(/takım/i)).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Yarışma ekle' }));
    } else {
      await userEvent.click(await screen.findByRole('button', { name: 'Yarışma ekle' }));
    }
    const drawer = await screen.findByRole('dialog', { name: 'Yarışma ekle' });
    expect(within(drawer).queryByText('Kim yarışır')).not.toBeInTheDocument();
  });

  const edit = async () => {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Düzenle' }));
    return { user, drawer: await screen.findByRole('dialog', { name: 'Yarışmayı düzenle' }) };
  };

  it('keeps the mode once someone is in, and sends the changed limit alone', async () => {
    api.update.mockResolvedValue(competition({ teamMax: null }));
    show();
    await screen.findAllByText('Kediler');
    const { user, drawer } = await edit();
    expect(drawer).toHaveTextContent('Takım · katılımcı eklendiği için değişmez');
    expect(within(drawer).queryByRole('button', { name: 'Bireysel' })).not.toBeInTheDocument();
    await user.clear(within(drawer).getByLabelText('En çok üye'));
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() =>
      expect(api.update).toHaveBeenCalledWith('c1', {
        name: 'Kod yarışı',
        description: '',
        teamMax: 0,
      }),
    );
  });

  it('keeps what was typed when someone was added meanwhile', async () => {
    shown(competition(), [], []);
    api.update.mockRejectedValue(refused(409, 'entrants_exist'));
    show();
    await screen.findByText('Henüz takım yok');
    const { user, drawer } = await edit();
    await user.type(within(drawer).getByLabelText('Açıklama'), 'Haftalık');
    await user.click(within(drawer).getByRole('button', { name: 'Bireysel' }));
    shown(competition());
    await user.click(within(drawer).getByRole('button', { name: 'Kaydet' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Yarışmaya katılımcı eklenmiş; katılım biçimi artık değişmez.',
    );
    expect(
      await within(drawer).findByText('Takım · katılımcı eklendiği için değişmez'),
    ).toBeInTheDocument();
    expect(within(drawer).getByLabelText('Açıklama')).toHaveValue('Haftalık');
  });

  it('leaves the settings out once it runs', async () => {
    shown(competition({ status: 'running' }));
    show();
    const { drawer } = await edit();
    expect(within(drawer).queryByText('Kim yarışır')).not.toBeInTheDocument();
  });
});

describe('the teams of a competition', () => {
  const openTeam = async () => {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Takım ekle' }));
    const drawer = await screen.findByRole('dialog', { name: 'Takım ekle' });
    await within(drawer).findByRole('checkbox', { name: /Ken Thompson/ });
    return { user, drawer };
  };
  const editTeam = async (name: string) => {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: `${name}: eylemler` }));
    await user.click(await screen.findByRole('menuitem', { name: 'Takımı düzenle…' }));
    return { user, drawer: await screen.findByRole('dialog', { name: `${name}: düzenle` }) };
  };
  const save = (drawer: HTMLElement) => within(drawer).getByRole('button', { name: 'Kaydet' });

  it('shows who is in each, and adds teams instead of people', async () => {
    show();
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Takım' })).toBeInTheDocument();
    expect(await within(table).findByText('Ada Lovelace, Grace Hopper')).toBeInTheDocument();
    const out = await screen.findByRole('list', { name: 'Yarışmadan çıkanlar' });
    expect(out).toHaveTextContent('Linus Torvalds');
    expect(screen.getByText('Takımlar yarışır · 2–3 kişilik')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Katılımcı ekle' })).not.toBeInTheDocument();
    // The list is asked for less often: first in the menu, so the commands keep to one line
    expect(screen.queryByRole('button', { name: 'Listeden takım ekle…' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Diğer eylemler' }));
    expect((await screen.findAllByRole('menuitem'))[0]).toHaveTextContent('Listeden takım ekle…');
  });

  it('adds people and teams where both enter, and says a person cannot join a team later', async () => {
    shown(competition({ entrantMode: 'both' }));
    show();
    expect(await screen.findByRole('button', { name: 'Takım ekle' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Katılımcı ekle' }));
    expect(await screen.findByRole('dialog', { name: 'Katılımcı ekle' })).toHaveTextContent(
      'Tek başına eklenen kişi bu yarışmada sonradan takıma alınamaz.',
    );
  });

  it('shows the members to who only reads, and nothing to change', async () => {
    shown(competition({ can: { publish: false } }));
    show({ canManage: false });
    expect(await screen.findByText('Ada Lovelace, Grace Hopper')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /akım ekle/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kediler: eylemler' })).not.toBeInTheDocument();
  });

  it('makes a team of those picked, over searches, and says when it is too large', async () => {
    api.addTeam.mockResolvedValue([entrant('n3', 'Aslanlar')]);
    show();
    const { user, drawer } = await openTeam();
    // Those in a team already are not to pick; the door's filter is off, a team comes before it
    expect(within(drawer).getAllByRole('checkbox')).toHaveLength(3);
    expect(save(drawer)).toHaveAttribute('aria-disabled', 'true');
    await user.type(within(drawer).getByLabelText('Takım adı'), ' Aslanlar  Ekibi ');
    await user.click(save(drawer));
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Takıma en az bir kişi ekle.');
    await user.click(within(drawer).getByRole('checkbox', { name: /Ken Thompson/ }));
    const members = within(drawer).getByRole('region', { name: 'Üyeler' });
    expect(members).toHaveTextContent('1 kişi, en az 2 olmalı');
    api.candidates.mockResolvedValue([PEOPLE[4]]);
    await user.type(within(drawer).getByLabelText('Kayıt ara'), 'lisk');
    await waitFor(() => expect(within(drawer).getAllByRole('checkbox')).toHaveLength(1));
    await user.click(within(drawer).getByRole('checkbox', { name: /Barbara Liskov/ }));
    expect(members).toHaveTextContent('Ken Thompson');
    expect(members).toHaveTextContent('2 kişi');
    expect(members).not.toHaveTextContent('olmalı');
    await user.click(save(drawer));
    expect(api.addTeam).toHaveBeenCalledWith('c1', 'Aslanlar Ekibi', ['t4', 't6']);
    expect(await screen.findByText('Aslanlar Ekibi: takım eklendi')).toBeInTheDocument();
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
  });

  it('takes a picked person back out by keyboard, which goes on from the members', async () => {
    show();
    const { user, drawer } = await openTeam();
    await user.click(within(drawer).getByRole('checkbox', { name: /Ken Thompson/ }));
    within(drawer).getByRole('button', { name: 'Ken Thompson: çıkar' }).focus();
    await user.keyboard('{Enter}');
    expect(within(drawer).getByRole('checkbox', { name: /Ken Thompson/ })).not.toBeChecked();
    expect(within(drawer).getByRole('region', { name: 'Üyeler' })).toHaveFocus();
  });

  it('names whom another team took meanwhile, and keeps the rest', async () => {
    api.addTeam.mockRejectedValueOnce(refused(409, 'ticket_taken'));
    show();
    const { user, drawer } = await openTeam();
    await user.type(within(drawer).getByLabelText('Takım adı'), 'Aslanlar');
    for (const who of [/Ken Thompson/, /Dennis Ritchie/, /Barbara Liskov/]) {
      await user.click(within(drawer).getByRole('checkbox', { name: who }));
    }
    // Ken is in another team by now, Dennis cancelled
    api.candidates.mockResolvedValue([{ ...PEOPLE[2], entrant: true }, PEOPLE[4]]);
    await user.click(save(drawer));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Zaten yarışmada: Ken Thompson. Geçerli bileti yok: Dennis Ritchie. Seçimden çıkarıldı; kalanları kaydedebilirsin.',
    );
    expect(within(drawer).getByLabelText('Takım adı')).toHaveValue('Aslanlar');
    api.addTeam.mockResolvedValue([entrant('n3', 'Aslanlar')]);
    await user.click(save(drawer));
    expect(api.addTeam).toHaveBeenLastCalledWith('c1', 'Aslanlar', ['t6']);
  });

  it.each([
    [refused(409, 'team_name_taken'), 'Bu yarışmada aynı adda bir takım var; başka bir ad yaz.'],
    [refused(409, 'entrant_mode'), 'Yarışmanın katılım biçimi değişmiş; artık takım eklenmiyor.'],
    [refused(504), 'Yanıt gelmedi; takım kaydedilmiş olabilir. Listeyi denetle.'],
  ])('keeps what was typed after %s', async (err, message) => {
    api.addTeam.mockRejectedValue(err);
    show();
    const { user, drawer } = await openTeam();
    await user.type(within(drawer).getByLabelText('Takım adı'), 'Kediler');
    await user.click(within(drawer).getByRole('checkbox', { name: /Ken Thompson/ }));
    await user.click(save(drawer));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(message);
    expect(within(drawer).getByLabelText('Takım adı')).toHaveValue('Kediler');
    expect(within(drawer).getByRole('region', { name: 'Üyeler' })).toHaveTextContent(
      'Ken Thompson',
    );
  });

  it('says on the page why a team was not added when its drawer is closed by then', async () => {
    let refuse: (err: unknown) => void = () => undefined;
    api.addTeam.mockImplementation(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    show();
    const { user, drawer } = await openTeam();
    await user.type(within(drawer).getByLabelText('Takım adı'), 'Kediler');
    await user.click(within(drawer).getByRole('checkbox', { name: /Ken Thompson/ }));
    await user.click(save(drawer));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
    refuse(refused(409, 'team_name_taken'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Kediler: Bu yarışmada aynı adda bir takım var; başka bir ad yaz.',
    );
  });

  it('leads to Katılımcılar from an empty search, not once a reason is typed', async () => {
    show({ canReadTickets: true });
    const { user, drawer } = await editTeam('Kediler');
    api.candidates.mockResolvedValue([]);
    await user.type(within(drawer).getByLabelText('Kayıt ara'), 'yok');
    const note = await within(drawer).findByText(/Kaydı olmayan kişiyi önce/);
    expect(within(note).getByRole('link', { name: 'Katılımcılar' })).toHaveAttribute(
      'href',
      '/events/e1/participants',
    );
    await user.type(within(drawer).getByLabelText('Neden (isteğe bağlı)'), 'Geç geldi');
    expect(within(note).queryByRole('link')).not.toBeInTheDocument();
    expect(note).toHaveTextContent('Katılımcılar’dan');
  });

  it('renames a team and moves its members in one write', async () => {
    api.changeTeam.mockResolvedValue(KEDILER);
    show();
    const { user, drawer } = await editTeam('Kediler');
    const name = within(drawer).getByLabelText('Takım adı');
    expect(name).toHaveValue('Kediler');
    expect(save(drawer)).toHaveAttribute('aria-disabled', 'true');
    await user.clear(name);
    await user.type(name, 'Van Kedileri');
    await user.click(within(drawer).getByRole('button', { name: 'Grace Hopper: çıkar' }));
    expect(within(drawer).getByText('· takımdan çıkacak')).toBeInTheDocument();
    await user.click(await within(drawer).findByRole('checkbox', { name: /Ken Thompson/ }));
    await user.type(within(drawer).getByLabelText('Neden (isteğe bağlı)'), 'Takım değiştirdi');
    await user.click(save(drawer));
    expect(api.changeTeam).toHaveBeenCalledWith('c1', 'n1', {
      teamName: 'Van Kedileri',
      addTicketIds: ['t4'],
      removeTicketIds: ['t2'],
      reason: 'Takım değiştirdi',
    });
    expect(await screen.findByText('Van Kedileri: takım kaydedildi')).toBeInTheDocument();
  });

  it('does not empty a team, and lets one who was to leave stay', async () => {
    show();
    const { user, drawer } = await editTeam('Kediler');
    for (const who of ['Ada Lovelace', 'Grace Hopper']) {
      await user.click(within(drawer).getByRole('button', { name: `${who}: çıkar` }));
    }
    await user.click(save(drawer));
    expect(within(drawer).getByRole('alert')).toHaveTextContent(
      'Takımda en az bir kişi kalmalı. Son üyeyi çıkarmak için önce takımı yarışmadan çek.',
    );
    expect(api.changeTeam).not.toHaveBeenCalled();
    await user.click(within(drawer).getByRole('button', { name: 'Grace Hopper: kalsın' }));
    expect(within(drawer).getByRole('region', { name: 'Üyeler' })).toHaveTextContent('1 kişi');
  });

  it.each([
    [
      refused(403, 'own_entrant'),
      'Kendi takımını düzenleyemezsin, kendini de takıma ekleyemezsin; başka bir yönetici yapar.',
    ],
    [
      refused(400, 'competition_invalid', { reason: 'ticket_not_member' }),
      'Çıkaracağın kişi bu arada takımdan çıkmış; takım yenilendi.',
    ],
  ])('says why a team was not changed: %s', async (err, message) => {
    api.changeTeam.mockRejectedValue(err);
    show();
    const { user, drawer } = await editTeam('Kediler');
    await user.click(within(drawer).getByRole('button', { name: 'Grace Hopper: çıkar' }));
    // Another organizer took her out before
    shown(competition(), [{ ...KEDILER, members: [ADA] }]);
    await user.click(save(drawer));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(message);
    await waitFor(() => expect(within(drawer).queryByText('Grace Hopper')).not.toBeInTheDocument());
    expect(save(drawer)).toHaveAttribute('aria-disabled', 'true');
  });

  it('corrects only the name once closed, of a team that is out too', async () => {
    shown(competition({ status: 'closed' }));
    api.changeTeam.mockResolvedValue(KAPLANLAR);
    show();
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Takım ekle' })).not.toBeInTheDocument();
    const { user, drawer } = await editTeam('Kaplanlar');
    expect(drawer).toHaveTextContent('Yarışma kapandığı için yalnız ad değişir.');
    expect(within(drawer).queryByRole('button', { name: /çıkar/ })).not.toBeInTheDocument();
    expect(within(drawer).queryByLabelText('Kayıt ara')).not.toBeInTheDocument();
    await user.type(within(drawer).getByLabelText('Takım adı'), ' 2');
    await user.click(save(drawer));
    expect(api.changeTeam).toHaveBeenCalledWith('c1', 'n2', { teamName: 'Kaplanlar 2' });
    expect(api.candidates).not.toHaveBeenCalled();
  });

  it('lets the last member of a withdrawn team go', async () => {
    api.changeTeam.mockResolvedValue({ ...KAPLANLAR, members: [] });
    show();
    const { user, drawer } = await editTeam('Kaplanlar');
    await user.click(within(drawer).getByRole('button', { name: 'Linus Torvalds: çıkar' }));
    await user.click(save(drawer));
    expect(api.changeTeam).toHaveBeenCalledWith('c1', 'n2', { removeTicketIds: ['t3'] });
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
  });

  it('corrects the name of a withdrawn team without members, and says why it stays out', async () => {
    shown(competition(), [KEDILER, { ...KAPLANLAR, members: [] }]);
    api.changeTeam.mockResolvedValue({ ...KAPLANLAR, members: [] });
    show();
    const { user, drawer } = await editTeam('Kaplanlar');
    await user.type(within(drawer).getByLabelText('Takım adı'), ' 2');
    await user.click(save(drawer));
    expect(api.changeTeam).toHaveBeenCalledWith('c1', 'n2', { teamName: 'Kaplanlar 2' });
    await waitFor(() => expect(drawer).not.toBeInTheDocument());

    api.moveEntrant.mockRejectedValue(
      refused(400, 'competition_invalid', { reason: 'team_empty' }),
    );
    await user.click(screen.getByRole('button', { name: 'Kaplanlar: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Yeniden al…' }));
    const ask = await screen.findByRole('alertdialog');
    await user.type(within(ask).getByLabelText('Neden'), 'Döndüler');
    await user.click(within(ask).getByRole('button', { name: 'Yeniden al' }));
    expect(await within(ask).findByRole('alert')).toHaveTextContent(
      'Takımda kimse yok; önce üye ekle.',
    );
  });

  it('says whose ticket keeps a team out', async () => {
    api.moveEntrant.mockRejectedValue(refused(409, 'entrant_ticket_inactive'));
    show();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Kaplanlar: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Yeniden al…' }));
    const ask = await screen.findByRole('alertdialog');
    await user.type(within(ask).getByLabelText('Neden'), 'Döndüler');
    await user.click(within(ask).getByRole('button', { name: 'Yeniden al' }));
    expect(await within(ask).findByRole('alert')).toHaveTextContent(
      'Takımda bileti iptal edilmiş biri var; önce onu takımdan çıkar.',
    );
  });

  it('says a person cannot score their own team', async () => {
    shown(competition({ status: 'running' }), [KEDILER], [row(KEDILER, null, null)]);
    api.score.mockRejectedValue(refused(403, 'own_entrant'));
    show();
    await userEvent.type(await screen.findByLabelText('Kediler: puan'), '10{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Kediler: Kendi takımının puanını yazamazsın; başka bir yönetici yazar.',
    );
  });
});

describe('teams of a list', () => {
  const LIST = 'Takım;E-posta\nAslanlar;ken@example.com\nAslanlar;yok@example.com';
  const team = (teamName: string, ...names: string[]) => ({
    teamName,
    members: names.map((displayName, at) => ({ line: at + 2, ticketId: `t${at}`, displayName })),
  });
  const good = { dryRun: true, teams: [team('Aslanlar', 'Ken Thompson')], errors: [] };

  const open = async () => {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Diğer eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Listeden takım ekle…' }));
    return { user, drawer: await screen.findByRole('dialog', { name: 'Listeden takım ekle' }) };
  };
  const preview = async (text = LIST) => {
    const { user, drawer } = await open();
    await user.click(within(drawer).getByLabelText('Liste'));
    await user.paste(text);
    await user.click(within(drawer).getByRole('button', { name: 'Önizle' }));
    await within(drawer).findByRole('heading', { name: 'Önizleme' });
    return { user, drawer };
  };

  it('gives a sample that names the columns core reads', async () => {
    show();
    const { user, drawer } = await open();
    await user.click(within(drawer).getByRole('button', { name: 'Örnek dosyayı indir' }));
    const [blob, name] = (saveBlob as jest.Mock).mock.calls[0] as [Blob, string];
    expect(name).toBe('takimlar-ornek.csv');
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });
    expect(text.split('\r\n')[0]).toBe('Takım;E-posta');
  });

  it('shows the rows that stop it as they were written, and writes nothing', async () => {
    api.importTeams.mockResolvedValue({ ...good, errors: [{ line: 3, code: 'ticket_invalid' }] });
    show();
    const { user, drawer } = await preview();
    expect(api.importTeams).toHaveBeenCalledWith('c1', LIST, { dryRun: true });
    expect(within(drawer).getByRole('list', { name: 'Hatalı satırlar' })).toHaveTextContent(
      'Satır 3: Bu e-postayla geçerli bilet bulunamadıAslanlar;yok@example.com',
    );
    expect(drawer).toHaveTextContent('Hatasız 1 takım, 1 kişi');
    expect(within(drawer).queryByRole('button', { name: /ekle$/ })).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Listeye dön' }));
    expect(within(drawer).getByLabelText('Liste')).toHaveValue(LIST);
    expect(within(drawer).getByLabelText('Liste')).toHaveFocus();
  });

  it('writes the list it previewed, and says which team is not of the size', async () => {
    api.importTeams.mockResolvedValue(good);
    show();
    const { user, drawer } = await preview();
    expect(within(drawer).getByRole('list', { name: 'Takımlar' })).toHaveTextContent(
      'AslanlarKen Thompson1 kişi, en az 2 olmalı',
    );
    await user.click(within(drawer).getByRole('button', { name: '1 takımı ekle' }));
    expect(api.importTeams).toHaveBeenLastCalledWith('c1', LIST, { dryRun: false });
    expect(await screen.findByText('1 takım eklendi')).toBeInTheDocument();
    await waitFor(() => expect(drawer).not.toBeInTheDocument());
  });

  it.each([
    [
      refused(400, 'team_import_refused', { errors: [] }),
      'Bu arada değişen satırlar var; hiçbir takım eklenmedi.',
    ],
    [
      new TypeError('Failed to fetch'),
      'Yanıt gelmedi; takımlar eklenmiş olabilir. Liste yeniden denendi.',
    ],
  ])('tries the list again after %s, so it is not written twice', async (err, message) => {
    api.importTeams
      .mockResolvedValueOnce(good)
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce({
        dryRun: true,
        teams: [],
        errors: [{ line: 2, code: 'team_name_taken' }],
      });
    show();
    const { user, drawer } = await preview();
    await user.click(within(drawer).getByRole('button', { name: '1 takımı ekle' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(message);
    expect(within(drawer).getByRole('list', { name: 'Hatalı satırlar' })).toHaveTextContent(
      'Satır 2: Bu adda bir takım zaten var',
    );
    expect(within(drawer).queryByRole('button', { name: /ekle$/ })).not.toBeInTheDocument();
  });

  it('reads a CSV file, and says why a list cannot be read', async () => {
    api.importTeams.mockRejectedValue(
      refused(400, 'competition_invalid', { reason: 'import_columns_missing' }),
    );
    const seen = jest.fn();
    Element.prototype.scrollIntoView = function (this: Element, how) {
      seen(this.textContent, how);
    };
    show();
    const { user, drawer } = await open();
    await user.click(within(drawer).getByRole('radio', { name: 'CSV dosyası' }));
    const file = new File([LIST], 'takimlar.csv', { type: 'text/csv' });
    // jsdom reads and decodes no bytes; attendee-import.test.ts does
    file.arrayBuffer = async () => new ArrayBuffer(0);
    await user.upload(
      within(drawer).getByLabelText('CSV dosyası', { selector: 'input[type=file]' }),
      file,
    );
    expect(await within(drawer).findByText('takimlar.csv okundu.')).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Önizle' }));
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      'Listede takım ve e-posta sütunu bulunamadı. İlk satıra "Takım;E-posta" yaz.',
    );
    expect(api.importTeams).toHaveBeenCalledWith('c1', 'Takım;E-posta', { dryRun: true });
    // The button is at the end of the drawer, the line at its top
    expect(seen).toHaveBeenLastCalledWith(expect.stringMatching(/^Listede takım/), {
      block: 'nearest',
    });
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    expect(drawer).toHaveTextContent('takimlar.csv okundu.');
    // Corrected under its name it is picked again: a change only to an empty field
    const field = within(drawer).getByLabelText<HTMLInputElement>('CSV dosyası', {
      selector: 'input[type=file]',
    });
    await user.upload(field, file);
    await waitFor(() => expect(within(drawer).queryByRole('alert')).not.toBeInTheDocument());
    await user.click(field);
    expect(field.files).toHaveLength(0);
    expect(drawer).toHaveTextContent('takimlar.csv okundu.');
  });
});

describe('teams in the published result', () => {
  const closed = competition({
    status: 'closed',
    latestResult: { version: 1, publishedAt: '2026-12-20T15:30:00Z' },
  });
  const resultRow = {
    rank: 1,
    entrantId: 'n1',
    displayName: 'Kediler',
    nameState: 'shown',
    score: 50,
    rawScore: 50,
    members: [
      { ...ADA, nameState: 'shown' },
      { ticketId: 't9', displayName: 'Margaret Hamilton', nameState: 'shown' },
    ],
  };

  it('previews who is in each team, and names those outside the limits', async () => {
    shown(closed);
    const preview: ResultPreview = {
      basedOn: 'ozet',
      version: 2,
      nothingToPublish: false,
      rows: [resultRow],
      warnings: [
        { code: 'unscored_entrants', entrantIds: ['n2'] },
        { code: 'team_too_small', entrantIds: ['n1'] },
        { code: 'team_too_large', entrantIds: ['n2'] },
      ],
    };
    api.previewResult.mockResolvedValue(preview);
    show();
    await screen.findByText('Ada Lovelace, Grace Hopper');
    await userEvent.click(screen.getByRole('button', { name: 'Yeniden ilan et…' }));
    const drawer = await screen.findByRole('dialog', { name: 'Sonuç ilanı' });
    const table = await within(drawer).findByRole('table', { name: 'Önizleme' });
    expect(table).toHaveTextContent('KedilerÜyeler: Ada Lovelace, Margaret Hamilton');
    expect(
      within(within(drawer).getByRole('list', { name: 'İlandan önce' }))
        .getAllByRole('listitem')
        .map((note) => note.textContent),
    ).toEqual([
      'Puanı olmayan 1 takım sonuca girmez: Kaplanlar.',
      'Üyesi 2 kişiden az olan 1 takım var: Kediler.',
      'Üyesi 3 kişiden çok olan 1 takım var: Kaplanlar.',
    ]);
  });

  it('hides one name of a team: its own, a member’s, or one’s who left it', async () => {
    shown(closed);
    const result: Result = {
      competitionId: 'c1',
      version: 1,
      publishedAt: '2026-12-20T15:30:00Z',
      publishedByName: 'Ayşe Örnek',
      entrants: 1,
      rows: [resultRow],
    };
    api.result.mockResolvedValue(result);
    api.hideName.mockResolvedValue(undefined);
    show({ canArchive: true });
    const user = userEvent.setup();
    await screen.findByText('Ada Lovelace, Grace Hopper');
    await user.click(screen.getByRole('button', { name: 'Kediler: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Ad gizle…' }));
    const ask = await screen.findByRole('alertdialog', {
      name: 'Kediler: hangi ad ilan edilen sonuçta gizlensin?',
    });
    const names = within(ask).getByRole('combobox', { name: 'Gizlenecek ad' });
    await within(names).findByRole('option', { name: 'Margaret Hamilton (takımdan çıktı)' });
    expect(
      within(names)
        .getAllByRole('option')
        .map((one) => one.textContent),
    ).toEqual([
      'Kediler (takım adı)',
      'Ada Lovelace',
      'Grace Hopper',
      'Margaret Hamilton (takımdan çıktı)',
    ]);
    await user.selectOptions(names, 'Margaret Hamilton (takımdan çıktı)');
    await user.type(within(ask).getByLabelText('Neden'), 'İtiraz etti');
    await user.click(within(ask).getByRole('button', { name: 'Adı gizle' }));
    expect(api.hideName).toHaveBeenCalledWith('c1', 'n1', 'İtiraz etti', 't9');
    expect(await screen.findByText('Margaret Hamilton: adı gizlendi')).toBeInTheDocument();
  });

  it('hides the team’s own name unless another is picked, and marks a hidden member', async () => {
    const hidden = { ...KEDILER, members: [{ ...ADA, nameHidden: true }, GRACE] };
    shown(competition({ status: 'closed' }), [hidden], [row(hidden, 1, 50)]);
    api.hideName.mockResolvedValue(undefined);
    show({ canArchive: true });
    const user = userEvent.setup();
    expect(
      await screen.findByText('Ada Lovelace (ilanda gizli), Grace Hopper'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Kediler: eylemler' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Ad gizle…' }));
    const ask = await screen.findByRole('alertdialog');
    expect(within(ask).queryByRole('option', { name: /Ada/ })).not.toBeInTheDocument();
    await user.type(within(ask).getByLabelText('Neden'), 'İtiraz ettiler');
    await user.click(within(ask).getByRole('button', { name: 'Adı gizle' }));
    expect(api.hideName).toHaveBeenCalledWith('c1', 'n1', 'İtiraz ettiler', undefined);
    expect(api.result).not.toHaveBeenCalled();
  });

  it('says in the history who joined and left a team, also who is in none now', async () => {
    const event = (id: string, kind: string, data: Record<string, unknown>) => ({
      id,
      kind,
      at: '2026-12-21T10:00:00Z',
      actorName: 'Ayşe Örnek',
      data: { entrantId: 'n1', ...data },
    });
    api.history.mockResolvedValue([
      event('h1', 'member_joined', { ticketId: 't2' }),
      event('h2', 'member_left', { ticketId: 't5', reason: 'Takım değiştirdi' }),
      event('h3', 'member_left', { ticketId: 'gone' }),
      event('h4', 'entrant_renamed', {}),
      event('h5', 'name_hidden', { ticketId: 't1' }),
      event('h6', 'updated', { fields: ['entrantMode', 'teamMin', 'teamMax'] }),
    ]);
    show();
    const user = userEvent.setup();
    await screen.findByText('Ada Lovelace, Grace Hopper');
    await pickCommand(user, 'Geçmiş');
    for (const text of [
      'Kediler: Grace Hopper takıma girdi',
      'Kediler: Dennis Ritchie takımdan çıktı',
      'Kediler: bir üye takımdan çıktı',
      'Kediler: takımın adı değişti',
      'Kediler, Ada Lovelace: adı ilan edilen sonuçta gizlendi',
      'Düzenlendi: katılım biçimi, en az üye, en çok üye',
    ]) {
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
    expect(screen.getByText('Neden: Takım değiştirdi')).toBeInTheDocument();
  });
});
