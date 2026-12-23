import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { coreFetch } from '@/lib/api/core';
import { clearCoreReads } from '@/lib/api/core-read-cache';
import { pickCommand } from '@/test/competition-menu';

jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', groups: [] } }) }));

const COMPETITION = {
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'GECEKODU',
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'individual',
  status: 'running',
  stages: [{ id: 'st1', position: 1, strategy: 'manual', config: {} }],
  createdAt: '',
  updatedAt: '',
};

// jsdom has no Response
const json = (body: unknown, status = 200) =>
  ({
    ok: status < 300,
    status,
    text: async () => JSON.stringify(body),
    json: async () => body,
  }) as Response;

/** Over the real read cache: the other tests of the page give its reads no memory. */
describe('"Yenile" of a competition', () => {
  const realFetch = global.fetch;
  let points = 50;
  let asked: string[] = [];
  let held: Promise<void> | null = null;
  let failed = false;
  let list: object[] = [];
  const times = (path: string) => asked.filter((one) => one === path).length;

  beforeEach(() => {
    points = 50;
    asked = [];
    held = null;
    failed = false;
    list = [COMPETITION];
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const path = url.slice(url.indexOf('/v1'));
      asked.push(path);
      if (path.startsWith('/v1/events/e1/competitions'))
        return json(path.includes('inactive') ? [] : list);
      const entry = { id: 'x1', entrantId: 'n1', points, recordedAt: '2026-12-23T14:00:00Z' };
      if (path === '/v1/competitions/c1/leaderboard') {
        await held;
        if (failed) return json({ title: 'x' }, 500);
        const row = { rank: 1, entrantId: 'n1', displayName: 'Ada Lovelace' };
        return json({
          competitionId: 'c1',
          stageId: 'st1',
          strategy: 'manual',
          rows: [{ ...row, score: points, entryId: 'x1' }],
        });
      }
      if (path === '/v1/competitions/c2/leaderboard')
        return json({
          competitionId: 'c2',
          stageId: 'st1',
          strategy: 'manual',
          rows: [
            { rank: 1, entrantId: 'n2', displayName: 'Grace Hopper', score: 9, entryId: 'x2' },
          ],
        });
      if (path === '/v1/competitions/c1/entries') return json([entry]);
      if (/^\/v1\/competitions\/c[12]\/(entrants|history|adjustments)$/.test(path)) return json([]);
      return path === '/v1/events/e2' ? json({}) : json({ title: 'x' }, 404);
    }) as typeof fetch;
  });
  afterEach(() => {
    global.fetch = realFetch;
    clearCoreReads();
  });

  it('asks core again within the time an answer is kept, once while it runs', async () => {
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    const score = await screen.findByLabelText('Ada Lovelace: puan');
    expect(score).toHaveValue('50');
    await pickCommand(user, 'Geçmiş');
    expect(await screen.findByText('Ada Lovelace: 50')).toBeInTheDocument();
    await coreFetch('/v1/events/e2');
    expect(times('/v1/competitions/c1/leaderboard')).toBe(1);

    points = 70;
    let answer = () => {};
    held = new Promise((resolve) => (answer = resolve));
    for (let press = 0; press < 3; press += 1) await pickCommand(user, 'Yenile');
    expect(times('/v1/competitions/c1/leaderboard')).toBe(2);
    await act(async () => answer());
    await waitFor(() => expect(screen.getByLabelText('Ada Lovelace: puan')).toHaveValue('70'));
    // The history with it
    expect(await screen.findByText('Ada Lovelace: 70')).toBeInTheDocument();
    expect(times('/v1/competitions/c1/entries')).toBe(2);

    // Another page's answer is still kept
    await coreFetch('/v1/events/e2');
    expect(times('/v1/events/e2')).toBe(1);

    points = 80;
    await pickCommand(user, 'Yenile');
    await waitFor(() => expect(screen.getByLabelText('Ada Lovelace: puan')).toHaveValue('80'));
    expect(times('/v1/competitions/c1/leaderboard')).toBe(3);
  });

  const more = () => screen.getByRole('button', { name: 'Diğer eylemler' });
  const hold = () => {
    let answer = () => {};
    held = new Promise((resolve) => (answer = resolve));
    return () => act(async () => answer());
  };

  it('is over when core refuses it, and may be asked again', async () => {
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByLabelText('Ada Lovelace: puan');
    failed = true;
    const answer = hold();
    await pickCommand(user, 'Yenile');
    expect(more()).toHaveAttribute('aria-busy', 'true');
    await answer();
    await waitFor(() => expect(more()).not.toHaveAttribute('aria-busy'));
    const problem = screen.getByRole('button', { name: 'Tekrar dene' });
    failed = false;
    points = 60;
    await pickCommand(user, 'Yenile');
    await waitFor(() => expect(screen.getByLabelText('Ada Lovelace: puan')).toHaveValue('60'));
    expect(problem).not.toBeInTheDocument();
  });

  it('is one competition’s: another opened meanwhile is not waiting, nor gets its answer', async () => {
    list = [COMPETITION, { ...COMPETITION, id: 'c2', name: 'Bilgi yarışı' }];
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage />);
    await user.click(await screen.findByRole('button', { name: /Kod yarışı/ }));
    await screen.findByLabelText('Ada Lovelace: puan');
    const answer = hold();
    await pickCommand(user, 'Yenile');
    expect(more()).toHaveAttribute('aria-busy', 'true');
    await user.click(screen.getByRole('button', { name: /Bilgi yarışı/ }));
    expect(await screen.findByLabelText('Grace Hopper: puan')).toHaveValue('9');
    expect(more()).not.toHaveAttribute('aria-busy');
    await answer();
    expect(screen.getByLabelText('Grace Hopper: puan')).toHaveValue('9');
    expect(screen.queryByLabelText('Ada Lovelace: puan')).not.toBeInTheDocument();
    expect(more()).not.toHaveAttribute('aria-busy');
  });

  it('is not undone by the list kept from before, once the page is opened again', async () => {
    const user = userEvent.setup();
    const page = render(<CompetitionBoard eventId="e1" canManage />);
    await screen.findByLabelText('Ada Lovelace: puan');
    expect(screen.getByText('Sürüyor')).toBeInTheDocument();
    list = [{ ...COMPETITION, status: 'closed' }];
    await pickCommand(user, 'Yenile');
    await waitFor(() => expect(more()).not.toHaveAttribute('aria-busy'));
    page.unmount();
    render(<CompetitionBoard eventId="e1" canManage />);
    expect(await screen.findByText('Kapandı')).toBeInTheDocument();
    expect(screen.queryByText('Sürüyor')).not.toBeInTheDocument();
  });

  it('is for who only reads too, and shows the history where it opens', async () => {
    const can = { publish: false, assignStaff: false, archive: false };
    list = [{ ...COMPETITION, can }];
    const seen = jest.fn();
    Element.prototype.scrollIntoView = function (this: Element, how) {
      seen(this.textContent, how);
    };
    const user = userEvent.setup();
    render(<CompetitionBoard eventId="e1" canManage={false} />);
    await screen.findAllByText('Ada Lovelace');
    expect(screen.queryByLabelText('Ada Lovelace: puan')).not.toBeInTheDocument();
    points = 70;
    await user.click(screen.getByRole('button', { name: 'Yenile' }));
    expect((await screen.findAllByText('70')).length).toBeGreaterThan(0);
    expect(seen).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Geçmiş' }));
    expect(await screen.findByText('Ada Lovelace: 70')).toBeInTheDocument();
    expect(seen.mock.calls).toEqual([[expect.stringMatching(/^Puan geçmişi/), { block: 'start' }]]);
    await user.click(screen.getByRole('button', { name: 'Geçmişi gizle' }));
    expect(seen).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });
});
