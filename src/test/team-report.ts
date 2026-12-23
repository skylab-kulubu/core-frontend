// Fixtures for the Team's board and member card (core docs/team-workspace.md, "Report").
import type {
  AttendanceTally,
  AttendanceTrend,
  MemberProgress,
  ReportPerson,
  TaskTally,
  TeamReport,
} from '@/lib/api/workspace-report';
import { TEAM } from '@/test/team-tasks';

export function tally(present = 0, late = 0, excused = 0, absent = 0): AttendanceTally {
  const counted = present + late + absent;
  return { present, late, excused, absent, rate: counted ? (present + late) / counted : null };
}

export function trend(all: AttendanceTally, recent = all, previous = tally()): AttendanceTrend {
  const change =
    recent.rate === null || previous.rate === null ? null : recent.rate - previous.rate;
  return { ...all, recent, previous, change };
}

export function tasks(over: Partial<TaskTally> = {}): TaskTally {
  const base = { onTime: 0, late: 0, missing: 0, pending: 0, excused: 0, outOfScope: 0, ...over };
  const counted = base.onTime + base.late + base.missing;
  return { ...base, rate: counted ? base.onTime / counted : null };
}

export function person(
  over: Partial<ReportPerson> & Pick<ReportPerson, 'userId' | 'firstName'>,
): ReportPerson {
  return {
    lastName: 'Örnek',
    former: false,
    active: true,
    attendance: trend(tally(2)),
    meetings: { m1: 'present', m2: 'present' },
    tasks: tasks({ onTime: 1 }),
    attention: [],
    ...over,
  };
}

const PERIOD = {
  seasonId: 's1',
  from: null,
  to: null,
  asOf: '2026-12-02T09:00:00Z',
  noSeason: false,
};

export function report(over: Partial<TeamReport> = {}): TeamReport {
  return {
    team: TEAM,
    scope: null,
    alerts: [],
    period: PERIOD,
    members: { total: 12, active: 9, activeSince: '2026-11-04T09:00:00Z' },
    attendance: {
      ...trend(tally(41, 6, 3, 9), tally(18, 2, 1, 2), tally(16, 1, 0, 3)),
      weeks: [
        { ...tally(9, 1, 0, 2), week: '2026-11-16', meetings: 1 },
        { ...tally(), week: '2026-11-23', meetings: 0 },
        { ...tally(10, 1, 1, 0), week: '2026-11-30', meetings: 1 },
      ],
    },
    tasks: {
      ...tasks({ onTime: 20, late: 3, missing: 5, pending: 8 }),
      open: 2,
      items: [
        {
          ...tasks({ onTime: 9, late: 1, missing: 2 }),
          id: 't1',
          title: 'Hafta 3 ödevi',
          dueAt: '2026-11-20T20:59:00Z',
          archived: false,
          scope: [],
        },
      ],
    },
    meetings: [
      { ...tally(9), id: 'm1', title: 'Hafta 3', startsAt: '2026-11-19T15:00:00Z', scope: [] },
      { ...tally(10), id: 'm2', title: 'Hafta 4', startsAt: '2026-12-01T15:00:00Z', scope: [] },
    ],
    people: [
      person({ userId: 'u1', firstName: 'Ada' }),
      person({
        userId: 'u2',
        firstName: 'Bora',
        attendance: trend(tally(0, 1, 1, 3)),
        meetings: { m1: 'excused', m2: 'absent' },
        attention: [
          { reason: 'absent_in_a_row', count: 3 },
          { reason: 'missing_tasks', count: 2 },
        ],
      }),
      person({ userId: 'u3', firstName: 'Cem', former: true, meetings: { m1: 'late' } }),
    ],
    ...over,
  };
}

export function progress(over: Partial<MemberProgress> = {}): MemberProgress {
  return {
    team: TEAM,
    period: PERIOD,
    person: {
      userId: 'u2',
      firstName: 'Bora',
      lastName: 'Örnek',
      former: false,
      active: true,
    },
    attendance: trend(tally(3, 1, 1, 1), tally(3), tally(1, 0, 0, 1)),
    meetings: [
      { id: 'm1', title: 'Hafta 3', startsAt: '2026-11-19T15:00:00Z', status: 'excused' },
      { id: 'm2', title: 'Hafta 4', startsAt: '2026-12-01T15:00:00Z', status: 'absent' },
    ],
    tasks: tasks({ onTime: 1, missing: 1 }),
    assignments: [
      {
        taskId: 't1',
        title: 'Hafta 3 ödevi',
        dueAt: '2026-11-20T20:59:00Z',
        state: 'accepted',
        late: false,
        score: 9,
        maxScore: 10,
        submittedAt: '2026-11-20T10:00:00Z',
        outOfScope: false,
      },
    ],
    ...over,
  };
}
