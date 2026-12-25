import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { useCompetitionCopy } from '@/components/scheduling/CompetitionCopy';
import { useAuth } from '@/context/AuthContext';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { competitionsApi } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { eventsApi } from '@/lib/api/events';

jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/api/capabilities', () => ({ capabilitiesApi: { get: jest.fn() } }));
jest.mock('@/lib/api/events', () => ({ eventsApi: { list: jest.fn() } }));
jest.mock('@/lib/api/competitions', () => ({
  ...jest.requireActual('@/lib/api/competitions'),
  competitionsApi: { listByEvent: jest.fn(), copy: jest.fn() },
}));

const api = competitionsApi as jest.Mocked<typeof competitionsApi>;
const listEvents = eventsApi.list as jest.Mock;
const onCopied = jest.fn();
const onRefused = jest.fn();

const event = (id: string, name: string, month: number, ownerTeam = 'WEBLAB') => ({
  id,
  name,
  ownerTeam,
  startDate: new Date(2026, month, 5, 18).toISOString(),
});
const row = (id: string, name: string, status = 'closed') => ({ id, name, status, stages: [] });

const lists: Record<string, unknown> = {
  hafta1: [row('k1', 'Algoritma yarışı')],
  hafta2: [row('k2', 'Kod yarışı'), row('k3', 'Takım yarışı', 'cancelled')],
  bos: [],
};

function Harness({ canManage = true }: { canManage?: boolean }) {
  const copying = useCompetitionCopy({ eventId: 'e1', canManage, onCopied, onRefused });
  return (
    <>
      {copying.offered ? (
        <button type="button" onClick={copying.ask}>
          Yarışma kopyala…
        </button>
      ) : null}
      {copying.dialog}
    </>
  );
}

async function openDrawer(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Yarışma kopyala…' }));
  return screen.findByRole('dialog', { name: 'Yarışma kopyala' });
}

const answer = {
  teams: [{ team: 'WEBLAB', can: { 'competition.manage': true } }],
  otherTeams: { can: {} },
  features: { competitionCopy: true },
};

beforeEach(() => {
  jest.resetAllMocks();
  (useAuth as jest.Mock).mockReturnValue({ user: { id: 'u1', groups: [] } });
  (capabilitiesApi.get as jest.Mock).mockResolvedValue(answer);
  listEvents.mockResolvedValue([
    event('hafta1', 'Işık Kupası 1', 9),
    event('hafta2', 'Hafta 2', 10),
    event('bos', 'Söyleşi', 11),
    event('baska', 'Başka ekibin etkinliği', 11, 'AIRLAB'),
  ]);
  api.listByEvent.mockImplementation((id) => Promise.resolve(lists[id] as never));
  api.copy.mockResolvedValue({ ...row('yeni', 'Kod yarışı', 'draft') } as never);
});

it.each([
  ['an older core, without the key', true, {}],
  ['a core that does not copy', true, { competitionCopy: false }],
  ['a reader who does not manage', false, { competitionCopy: true }],
])('is not there for %s', async (_who, canManage, features) => {
  (capabilitiesApi.get as jest.Mock).mockResolvedValue({ ...answer, features });
  render(<Harness canManage={canManage} />);
  await act(async () => {});
  expect(capabilitiesApi.get).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Yarışma kopyala…' })).not.toBeInTheDocument();
});

it('lists the Events the reader manages that have a competition, newest first, and searches', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const drawer = await openDrawer(user);
  await within(drawer).findByText('Hafta 2');
  const hafta2 = within(drawer).getByText('Hafta 2');
  const hafta1 = within(drawer).getByText('Işık Kupası 1');
  expect(hafta2.compareDocumentPosition(hafta1) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(drawer).getByText(/2026 · 2 yarışma$/)).toBeInTheDocument();
  expect(within(drawer).getByText(/2026 · 1 yarışma$/)).toBeInTheDocument();
  expect(within(drawer).queryByText('Söyleşi')).not.toBeInTheDocument();
  // Another team's: neither shown nor asked for
  expect(api.listByEvent.mock.calls.map(([id]) => id)).not.toContain('baska');
  expect(listEvents).toHaveBeenCalledWith(undefined, undefined, { drafts: true });

  await user.type(within(drawer).getByRole('searchbox', { name: 'Etkinlik ara' }), 'IŞIK');
  expect(within(drawer).queryByText('Hafta 2')).not.toBeInTheDocument();
  expect(within(drawer).getByText('Işık Kupası 1')).toBeInTheDocument();
  await user.type(within(drawer).getByRole('searchbox', { name: 'Etkinlik ara' }), 'x');
  expect(await within(drawer).findByText('Yarışması olan etkinlik bulunamadı')).toBeInTheDocument();
});

it('copies the chosen competition under a new name, all with the keyboard', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const drawer = await openDrawer(user);
  const search = within(drawer).getByRole('searchbox', { name: 'Etkinlik ara' });
  await within(drawer).findByRole('button', { name: /Hafta 2/ });
  await waitFor(() => expect(search).toHaveFocus());
  await user.tab();
  await user.keyboard('{Enter}');
  // The list is gone: focus is on the first competition, none of them chosen
  const first = await within(drawer).findByRole('radio', { name: /Kod yarışı.*Kapandı/ });
  await waitFor(() => expect(first).toHaveFocus());
  expect(first).not.toBeChecked();
  await user.keyboard(' ');
  const name = within(drawer).getByLabelText('Ad');
  expect(name).toHaveValue('Kod yarışı');
  await user.clear(name);
  await user.type(name, ' Hafta 3 {Enter}');
  await waitFor(() =>
    expect(api.copy).toHaveBeenCalledWith('e1', {
      id: expect.any(String),
      sourceCompetitionId: 'k2',
      name: 'Hafta 3',
    }),
  );
  await waitFor(() =>
    expect(onCopied).toHaveBeenCalledWith(expect.objectContaining({ id: 'yeni' }), true),
  );
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Yarışma kopyala' })).not.toBeInTheDocument(),
  );
});

it('asks for a competition and goes back to the Events', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const drawer = await openDrawer(user);
  await user.click(await within(drawer).findByRole('button', { name: /Hafta 2/ }));
  await user.click(within(drawer).getByRole('button', { name: 'Kopyala' }));
  expect(within(drawer).getByRole('alert')).toHaveTextContent('Yarışma seç.');
  expect(api.copy).not.toHaveBeenCalled();
  await user.click(within(drawer).getByRole('button', { name: 'Etkinliği değiştir' }));
  await waitFor(() =>
    expect(within(drawer).getByRole('searchbox', { name: 'Etkinlik ara' })).toHaveFocus(),
  );
});

it('sends the same id again when the answer was lost, also after closing', async () => {
  const user = userEvent.setup();
  api.copy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  render(<Harness />);
  let drawer = await openDrawer(user);
  await user.click(await within(drawer).findByRole('button', { name: /Işık Kupası 1/ }));
  // The Event's only competition is chosen already
  expect(within(drawer).getByRole('radio', { name: /Algoritma yarışı/ })).toBeChecked();
  await user.click(within(drawer).getByRole('button', { name: 'Kopyala' }));
  expect(await within(drawer).findByRole('alert')).toHaveTextContent('Sunucuya ulaşılamadı');
  await user.keyboard('{Escape}');
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Yarışma kopyala' })).not.toBeInTheDocument(),
  );

  drawer = await openDrawer(user);
  await user.click(await within(drawer).findByRole('button', { name: /Işık Kupası 1/ }));
  await user.click(within(drawer).getByRole('button', { name: 'Kopyala' }));
  await waitFor(() => expect(onCopied).toHaveBeenCalledTimes(1));
  const [first, second] = api.copy.mock.calls;
  expect(first[1]).toEqual({ id: expect.any(String), sourceCompetitionId: 'k1' });
  expect(second).toEqual(first);

  // Copied: the next one is another copy
  drawer = await openDrawer(user);
  await user.click(await within(drawer).findByRole('button', { name: /Işık Kupası 1/ }));
  await user.click(within(drawer).getByRole('button', { name: 'Kopyala' }));
  await waitFor(() => expect(api.copy).toHaveBeenCalledTimes(3));
  expect(api.copy.mock.calls[2][1].id).not.toBe(first[1].id);
});

it.each([
  [new ProblemError(404, 'x'), 'Etkinlik ya da kaynak yarışma bulunamadı; arşivlenmiş olabilir.'],
  [new ProblemError(403, 'x'), 'Bu yarışmayı kopyalama yetkin yok.'],
  [
    new ProblemError(409, 'x', { code: 'event_cancelled' }),
    'Bu etkinlik iptal edilmiş; yarışma eklenemez.',
  ],
])('says why core refused (%#)', async (problem, text) => {
  const user = userEvent.setup();
  api.copy.mockRejectedValue(problem);
  render(<Harness />);
  const drawer = await openDrawer(user);
  await user.click(await within(drawer).findByRole('button', { name: /Işık Kupası 1/ }));
  await user.click(within(drawer).getByRole('button', { name: 'Kopyala' }));
  expect(await within(drawer).findByRole('alert')).toHaveTextContent(text);
  expect(onCopied).not.toHaveBeenCalled();
  // The answer may be about a copy core made: the Event's list is read again
  expect(onRefused).toHaveBeenCalledTimes(1);
});

it('makes a new id once the name or the source is another after a lost answer', async () => {
  const user = userEvent.setup();
  api.copy.mockRejectedValue(new TypeError('Failed to fetch'));
  render(<Harness />);
  const drawer = await openDrawer(user);
  await user.click(await within(drawer).findByRole('button', { name: /Hafta 2/ }));
  const send = async (times: number) => {
    await user.click(within(drawer).getByRole('button', { name: 'Kopyala' }));
    await waitFor(() => expect(api.copy).toHaveBeenCalledTimes(times));
    expect(await within(drawer).findByRole('alert')).toBeInTheDocument();
    return api.copy.mock.calls[times - 1][1];
  };
  await user.click(within(drawer).getByRole('radio', { name: /Kod yarışı/ }));
  const first = await send(1);
  await user.type(within(drawer).getByLabelText('Ad'), ' 2');
  const renamed = await send(2);
  expect(renamed).toMatchObject({ sourceCompetitionId: 'k2', name: 'Kod yarışı 2' });
  expect(renamed.id).not.toBe(first.id);
  await user.click(within(drawer).getByRole('radio', { name: /Takım yarışı/ }));
  // The typed name stays with another source
  const other = await send(3);
  expect(other).toMatchObject({ sourceCompetitionId: 'k3', name: 'Kod yarışı 2' });
  expect([first.id, renamed.id]).not.toContain(other.id);
  // As it was the first time: that same request again
  await user.click(within(drawer).getByRole('radio', { name: /Kod yarışı/ }));
  await user.clear(within(drawer).getByLabelText('Ad'));
  await user.type(within(drawer).getByLabelText('Ad'), 'Kod yarışı');
  expect(await send(4)).toEqual(first);
});

it('takes a new id when that one is another competition’s', async () => {
  const user = userEvent.setup();
  api.copy.mockRejectedValueOnce(new ProblemError(409, 'x', { code: 'competition_conflict' }));
  render(<Harness />);
  const drawer = await openDrawer(user);
  await user.click(await within(drawer).findByRole('button', { name: /Işık Kupası 1/ }));
  await user.click(within(drawer).getByRole('button', { name: 'Kopyala' }));
  expect(await within(drawer).findByRole('alert')).toHaveTextContent('Yeniden dene.');
  await user.click(within(drawer).getByRole('button', { name: 'Kopyala' }));
  await waitFor(() => expect(onCopied).toHaveBeenCalled());
  const [first, second] = api.copy.mock.calls;
  expect(second[1].id).not.toBe(first[1].id);
});

it('says the Events it could not look into and reads them again', async () => {
  const user = userEvent.setup();
  api.listByEvent.mockRejectedValueOnce(new ProblemError(500, 'x'));
  render(<Harness />);
  const drawer = await openDrawer(user);
  expect(await within(drawer).findByText('Bazı etkinliklere bakılamadı.')).toBeInTheDocument();
  await user.click(within(drawer).getByRole('button', { name: 'Tekrar dene' }));
  await waitFor(() =>
    expect(within(drawer).queryByText('Bazı etkinliklere bakılamadı.')).not.toBeInTheDocument(),
  );
  expect(within(drawer).getByText('Hafta 2')).toBeInTheDocument();
});

it('looks into older Events only when asked', async () => {
  const user = userEvent.setup();
  listEvents.mockResolvedValue(
    Array.from({ length: 30 }, (_, i) => event(`e-${i}`, `Etkinlik ${i}`, -i)),
  );
  api.listByEvent.mockImplementation((id) =>
    Promise.resolve((id === 'e-29' ? [row('k9', 'Eski yarış')] : []) as never),
  );
  render(<Harness />);
  const drawer = await openDrawer(user);
  await within(drawer).findByText('Yarışması olan etkinlik bulunamadı');
  expect(api.listByEvent).toHaveBeenCalledTimes(24);
  await user.click(within(drawer).getByRole('button', { name: 'Daha eski etkinlikler' }));
  expect(await within(drawer).findByText('Etkinlik 29')).toBeInTheDocument();
  expect(api.listByEvent).toHaveBeenCalledTimes(30);
});

it('goes on past an Event that does not answer', async () => {
  const real = window.setTimeout;
  // Not a jest mock: testing-library takes a mocked setTimeout for fake timers.
  window.setTimeout = ((run: () => void, ms?: number) =>
    real(run, ms === 8_000 ? 0 : ms)) as typeof window.setTimeout;
  api.listByEvent.mockImplementation((id, _lifecycle, init) =>
    id === 'hafta2'
      ? new Promise((_answer, refuse) => {
          init?.signal?.addEventListener('abort', () => refuse(new Error('aborted')));
        })
      : Promise.resolve(lists[id] as never),
  );
  try {
    const user = userEvent.setup();
    render(<Harness />);
    const drawer = await openDrawer(user);
    expect(await within(drawer).findByText('Işık Kupası 1')).toBeInTheDocument();
    expect(within(drawer).getByText('Bazı etkinliklere bakılamadı.')).toBeInTheDocument();
    expect(within(drawer).queryByText('Hafta 2')).not.toBeInTheDocument();
  } finally {
    window.setTimeout = real;
  }
});

describe('left while it is copied', () => {
  async function sendAndLeave() {
    let settle: { resolve: (copy: never) => void; reject: (why: Error) => void };
    api.copy.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        settle = { resolve, reject };
      }),
    );
    const user = userEvent.setup();
    render(<Harness />);
    const drawer = await openDrawer(user);
    await user.click(await within(drawer).findByRole('button', { name: /Işık Kupası 1/ }));
    await user.click(within(drawer).getByRole('button', { name: 'Kopyala' }));
    expect(within(drawer).getByRole('button', { name: 'Kopyalanıyor…' })).toBeDisabled();
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Yarışma kopyala' })).not.toBeInTheDocument(),
    );
    return settle!;
  }

  it('says the copy in a toast and does not open it', async () => {
    const { resolve } = await sendAndLeave();
    await act(async () => resolve(row('yeni', 'Algoritma yarışı', 'draft') as never));
    expect(await screen.findByText('"Algoritma yarışı" taslak olarak eklendi')).toBeInTheDocument();
    expect(onCopied).toHaveBeenCalledWith(expect.objectContaining({ id: 'yeni' }), false);
  });

  it('says why it failed in a toast', async () => {
    const { reject } = await sendAndLeave();
    await act(async () => reject(new ProblemError(403, 'x')));
    // The error toast is on screen and in the announcer.
    expect(await screen.findAllByText('"Algoritma yarışı" kopyalanamadı')).not.toHaveLength(0);
    expect(screen.getAllByText('Bu yarışmayı kopyalama yetkin yok.')).not.toHaveLength(0);
    expect(onRefused).toHaveBeenCalledTimes(1);
  });
});
