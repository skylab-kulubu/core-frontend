// Fixtures for the tests of a meeting's minutes (core docs/team-workspace.md, "Minutes").
import type { Meeting, Minutes, PersonName } from '@/lib/api/workspaces';

export function person(userId: string, firstName: string, lastName: string): PersonName {
  return { userId, firstName, lastName, erased: false, removed: false };
}

export const ERASED: PersonName = {
  userId: null,
  firstName: '',
  lastName: '',
  erased: true,
  removed: false,
};
export const REMOVED: PersonName = { ...ERASED, erased: false, removed: true };

export function meeting(over: Partial<Meeting> = {}): Meeting {
  return {
    id: 'm1',
    teamId: 'airlab',
    seriesId: null,
    seasonId: 's1',
    title: 'Haftalık toplantı',
    startsAt: '2026-12-01T15:00:00Z',
    endsAt: '2026-12-01T16:30:00Z',
    durationMinutes: 90,
    location: 'B-201',
    onlineUrl: '',
    agenda: 'CNN ödevi',
    status: 'closed',
    lateAfterMinutes: 10,
    leadersIncluded: true,
    detached: false,
    scope: [],
    can: { manage: true, self: false },
    mine: null,
    ...over,
  };
}

export function minutes(over: Partial<Minutes> = {}): Minutes {
  return {
    meetingId: 'm1',
    state: 'draft',
    version: 3,
    notes: 'Veri kümesi konuşuldu.',
    decisions: ['YOLO ile başlanacak', 'Toplantı salıya alınacak'],
    createdAt: '2026-12-01T16:40:00Z',
    updatedAt: '2026-12-01T16:50:00Z',
    publishedAt: null,
    correctedAt: null,
    correctedBy: null,
    author: person('u9', 'Deneme', 'Yazan'),
    chair: person('u1', 'Ada', 'Ateş'),
    participants: {
      counts: { present: 2, late: 1, excused: 0, absent: 4, pending: 0, notices: 0 },
      people: [
        { ...person('u1', 'Ada', 'Ateş'), status: 'present' },
        { ...person('u2', 'Berk', 'Koç'), status: 'late' },
      ],
    },
    actionItems: [],
    can: { manage: true },
    ...over,
  };
}
