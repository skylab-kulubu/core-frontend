import { coreFetch } from './core';

/** A door staff's Venue entries that stand, by how (core docs/door-staff-stats.md). */
export type DoorEntryCounts = { scan: number; desk: number; walkIn: number; total: number };
/** A door staff's session check-ins that stand, by how. */
export type DoorCheckInCounts = { scan: number; desk: number; total: number };
/** The people a door staff let in (their venue entries) in one Istanbul hour; `hour` is its start. */
export type DoorHour = { hour: string; count: number };

/** One person's work at the event's door. `name` is the account's, never an e-mail. */
export type DoorStaffRow = {
  userId: string;
  name: string;
  entries: DoorEntryCounts;
  checkIns: DoorCheckInCounts;
  /** Tickets they wrote at the door (Kapıda kayıt). */
  walkIns: number;
  /** Their marks the door took back. */
  undone: number;
  /** The marks they took back. */
  undid: number;
  firstAt: string | null;
  lastAt: string | null;
  hours: DoorHour[];
};

/** The marks no door staff is named on: the people's own, and those whose writer is not known. */
export type DoorStatsOthers = {
  selfEntries: number;
  selfCheckIns: number;
  unattributedEntries: number;
  unattributedCheckIns: number;
};

export type DoorStaffStats = {
  /** `all` for who reads the event's tickets; `self` for its door staff, their own row alone. */
  scope: 'all' | 'self';
  staff: DoorStaffRow[];
  others: DoorStatsOthers | null;
};

export const doorStaffApi = {
  /** 403 for who neither reads the event's tickets nor takes check-ins at its door. */
  stats: (eventId: string) =>
    coreFetch<DoorStaffStats>(`/v1/events/${encodeURIComponent(eventId)}/door-staff/stats`, {
      cache: 'no-store',
    }),
};
