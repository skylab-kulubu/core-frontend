import { coreFetch } from './core';

/**
 * The people a door staff let in, each once, by how (core docs/door-staff-stats.md "People, not
 * marks"): a ticket with their entry by its first source, a walk-in with no entry as walkIn.
 */
export type DoorPeopleCounts = { scan: number; desk: number; walkIn: number; total: number };
/** A door staff's Venue entries that stand, by how (core docs/door-staff-stats.md). */
export type DoorEntryCounts = { scan: number; desk: number; walkIn: number; total: number };
/** A door staff's session check-ins that stand, by how. */
export type DoorCheckInCounts = { scan: number; desk: number; total: number };
/** The people a door staff let in in one Istanbul hour (they add up to `people.total`). */
export type DoorHour = { hour: string; count: number };

/** One person's work at the event's door. `name` is the account's, never an e-mail. */
export type DoorStaffRow = {
  userId: string;
  name: string;
  /** The people they let in, each once: the table's Kişi and the chart's bar. */
  people: DoorPeopleCounts;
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

/**
 * A door staff by name, for who may assign them (core docs/door-staff.md). `name` is "Silinmiş
 * kullanıcı" for an account being erased or erased, and empty for an id core has no account of.
 */
export type DoorStaffMember = {
  id: string;
  name: string;
  /** An active account's e-mail, which tells two people of one name apart; an older core sends none. */
  email?: string;
  status?: 'active' | 'deletion_pending' | 'deleted';
  profilePictureUrl?: string;
};

export const doorStaffApi = {
  /** The people of the event's `doorStaffIds`; 403 for who may not assign them. */
  list: (eventId: string) =>
    coreFetch<{ items: DoorStaffMember[] }>(
      `/v1/events/${encodeURIComponent(eventId)}/door-staff`,
      { cache: 'no-store' },
    ),
  /** 403 for who neither reads the event's tickets nor takes check-ins at its door. */
  stats: (eventId: string) =>
    coreFetch<DoorStaffStats>(`/v1/events/${encodeURIComponent(eventId)}/door-staff/stats`, {
      cache: 'no-store',
    }),
};
