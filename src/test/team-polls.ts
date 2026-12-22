// Fixtures for the tests of a Team's polls (core docs/team-workspace.md, "Polls").
import type { Poll, PollOption } from '@/lib/api/workspaces';
import { person } from '@/test/team-minutes';

export function option(over: Partial<PollOption> = {}): PollOption {
  return {
    id: 'o1',
    title: 'Drone',
    description: '',
    link: '',
    proposedBy: person('u1', 'Ada', 'Ateş'),
    mine: null,
    result: { support: 3, neutral: 1, against: 2, score: 22 },
    taskId: null,
    ...over,
  };
}

export function poll(over: Partial<Poll> = {}): Poll {
  return {
    id: 'p1',
    teamId: 'airlab',
    seasonId: 's1',
    title: 'Sıradaki proje',
    description: '',
    kind: 'ideas',
    weights: { support: 10, neutral: 2, against: -5 },
    membersMayAdd: true,
    resultVisibility: 'live',
    closesAt: '2026-12-08T18:00:00Z',
    status: 'open',
    closedAt: null,
    outcome: '',
    scope: [],
    voters: 6,
    resultsVisible: true,
    options: [
      option(),
      option({
        id: 'o2',
        title: 'Robot kol',
        result: { support: 1, neutral: 0, against: 0, score: 10 },
      }),
    ],
    can: { manage: false, vote: true, addOption: true },
    ...over,
  };
}

/** A choice of one or of several: no weights, the count is the score. */
export function choice(kind: 'single' | 'multi', over: Partial<Poll> = {}): Poll {
  const result = (support: number) => ({ support, neutral: 0, against: 0, score: support });
  return poll({
    kind,
    title: 'Toplantı günü',
    weights: null,
    membersMayAdd: false,
    voters: 4,
    options: [
      option({ id: 'o1', title: 'Salı', mine: 1, result: result(3) }),
      option({ id: 'o2', title: 'Perşembe', result: result(1) }),
    ],
    can: { manage: false, vote: true, addOption: false },
    ...over,
  });
}
