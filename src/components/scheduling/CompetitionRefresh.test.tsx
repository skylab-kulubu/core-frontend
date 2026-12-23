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
  const times = (path: string) => asked.filter((one) => one === path).length;

  beforeEach(() => {
    points = 50;
    asked = [];
    held = null;
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const path = url.slice(url.indexOf('/v1'));
      asked.push(path);
      if (path.startsWith('/v1/events/e1/competitions'))
        return json(path.includes('inactive') ? [] : [COMPETITION]);
      const entry = { id: 'x1', entrantId: 'n1', points, recordedAt: '2026-12-23T14:00:00Z' };
      if (path === '/v1/competitions/c1/leaderboard') {
        await held;
        const row = { rank: 1, entrantId: 'n1', displayName: 'Ada Lovelace' };
        return json({
          competitionId: 'c1',
          stageId: 'st1',
          strategy: 'manual',
          rows: [{ ...row, score: points, entryId: 'x1' }],
        });
      }
      if (path === '/v1/competitions/c1/entries') return json([entry]);
      if (/^\/v1\/competitions\/c1\/(entrants|history|adjustments)$/.test(path)) return json([]);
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
});
