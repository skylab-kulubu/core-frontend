// Fixtures for the club's board and a Team's status (core docs/team-workspace.md, "Club overview").
import type { ClubOverview, StatusUpdate, TeamOverview } from '@/lib/api/club-overview';
import { tally, tasks, trend } from '@/test/team-report';

const WEEKS = ['2026-11-16', '2026-11-23', '2026-11-30'];

const ARGE = { id: 'arge', code: 'ARGE', path: '/UYELER/ARGE', displayName: { tr: 'AR-GE' } };
const SOSYAL = {
  id: 'sosyal',
  code: 'SOSYAL',
  path: '/UYELER/SOSYAL',
  displayName: { tr: 'Sosyal' },
};

export function statusUpdate(over: Partial<StatusUpdate> = {}): StatusUpdate {
  return {
    id: 's1',
    seasonId: 's1',
    status: 'at_risk',
    note: 'Vize haftası',
    author: { userId: 'u1', firstName: 'Ada', lastName: 'Örnek' },
    writtenAt: '2026-11-30T09:00:00Z',
    ...over,
  };
}

/** A Team by its code; `came` of ten came to each of its two meetings, none in the middle week. */
export function teamOverview(
  id: string,
  came: number,
  over: Partial<TeamOverview> = {},
): TeamOverview {
  const one = tally(came, 0, 0, 10 - came);
  return {
    team: { id, code: id.toUpperCase(), path: `/UYELER/ARGE/${id.toUpperCase()}` },
    area: ARGE,
    members: { total: 12, active: 9 },
    meetings: 2,
    attendance: {
      ...trend(tally(came * 2, 0, 0, 20 - came * 2)),
      weeks: [
        { ...one, week: WEEKS[0], meetings: 1 },
        { ...tally(), week: WEEKS[1], meetings: 0 },
        { ...one, week: WEEKS[2], meetings: 1 },
      ],
    },
    tasks: tasks({ onTime: came, late: 1, missing: 9 - came }),
    lastMeetingAt: '2026-12-01T15:00:00Z',
    status: null,
    alerts: [],
    ...over,
  };
}

export function clubOverview(over: Partial<ClubOverview> = {}): ClubOverview {
  return {
    period: { seasonId: 's1', from: null, to: null, asOf: '2026-12-02T09:00:00Z', noSeason: false },
    areas: [ARGE, SOSYAL],
    club: {
      teams: { total: 3, active: 2, previouslyActive: 1, alerted: 1 },
      members: { total: 30, active: 21 },
      meetings: 4,
      attendance: {
        ...trend(tally(28, 0, 0, 12), tally(15, 0, 0, 5), tally(13, 0, 0, 7)),
        weeks: [
          { ...tally(14, 0, 0, 6), week: WEEKS[0], meetings: 2 },
          { ...tally(), week: WEEKS[1], meetings: 0 },
          { ...tally(14, 0, 0, 6), week: WEEKS[2], meetings: 2 },
        ],
      },
      tasks: tasks({ onTime: 14, late: 2, missing: 4 }),
    },
    teams: [
      teamOverview('weblab', 5, {
        status: statusUpdate(),
        alerts: [
          { code: 'low_attendance', value: 0.45, threshold: 0.6, since: null },
          { code: 'no_leader', value: null, threshold: null, since: null },
        ],
      }),
      teamOverview('airlab', 9),
      teamOverview('muzik', 0, {
        area: SOSYAL,
        meetings: 0,
        attendance: {
          ...trend(tally()),
          weeks: WEEKS.map((week) => ({ ...tally(), week, meetings: 0 })),
        },
        tasks: tasks(),
        lastMeetingAt: null,
      }),
    ],
    ...over,
  };
}
