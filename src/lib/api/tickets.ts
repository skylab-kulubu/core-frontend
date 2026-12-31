import { coreFetch } from './core';
import type { Person } from './identity';

export type CheckIn = {
  id: string;
  ticketId: string;
  sessionId: string;
  eventDayId: string;
  createdAt: string;
  /** The holder's name, where core sends it (the camera scan does not yet). */
  personName?: string;
  /**
   * `entry` when a scan at a session wrote the day's venue entry alone (an event run with one
   * entry a day; core docs/venue-entry.md), `check_in` for the session's attendance.
   */
  kind?: 'check_in' | 'entry';
};

export type DoorEvent = {
  id: string;
  name: string;
  startDate?: string;
  endDate?: string;
  location: string;
  ownerTeam: string;
  coverImageUrl?: string;
  active: boolean;
  ranked: boolean;
  /**
   * What a scan writes now (core docs/venue-entry.md): `venue` (the day's venue entry; always
   * on an event without a live session) or `per_session`. Absent before core #413.
   */
  effectiveEntryMode?: EntryMode;
};

/** The door's mode (core docs/venue-entry.md); `null` on an event is automatic. */
export type EntryMode = 'per_session' | 'venue';

/** One venue day of `GET /v1/events/{id}/entries/summary`: who came in, by how. */
export type VenueEntryDay = {
  /** YYYY-MM-DD, the venue day in Istanbul. */
  date: string;
  eventDayId?: string;
  total: number;
  /** `attendance`: came in without a scan at the door that day (a session's attendance). */
  bySource: { scan: number; desk: number; attendance: number; walk_in: number };
};

/** A ticket's entry into the venue on a day, as the event's door shows it (no ticket id, no e-mail). */
export type VenueEntry = {
  id: string;
  kind: 'entry';
  entryDate: string;
  eventDayId?: string;
  /** `walk_in`: written with a new Ticket at the door (Kapıda kayıt). */
  source: 'scan' | 'desk' | 'attendance' | 'walk_in';
  name: string;
  createdAt: string;
};

/** Sınıf on a walk-in: core's keys (the panel says them in Turkish). */
export type WalkInGrade = 'prep' | '1' | '2' | '3' | '4' | 'masters' | 'phd' | 'graduate' | 'other';

/**
 * Kapıda kayıt: who arrives without a Ticket. First name, last name and e-mail are required; the
 * rest is optional and left out of the request when empty.
 */
export type WalkInBody = {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  university?: string;
  department?: string;
  grade?: WalkInGrade | '';
};

/** Core's names for a walk-in's optional fields: the one place to change them. */
const WALK_IN_WIRE = {
  phone: 'phoneNumber',
  university: 'university',
  department: 'department',
  grade: 'grade',
} as const;

/** The request core reads: the three required fields and the optional ones that are filled. */
export function walkInRequest(body: WalkInBody): Record<string, string> {
  const wire: Record<string, string> = {
    firstName: body.firstName,
    lastName: body.lastName,
    email: body.email,
  };
  for (const key of Object.keys(WALK_IN_WIRE) as (keyof typeof WALK_IN_WIRE)[]) {
    const value = body[key]?.trim();
    if (value) wire[WALK_IN_WIRE[key]] = value;
  }
  return wire;
}

/**
 * Core's answer to a walk-in: `created` wrote a Ticket (201; a cancelled one of the person's own
 * opened again counts too), `existing` found the person's Ticket and opened none (200). `entry`
 * is the day's venue entry on an event run with one entry a day, `null` per session.
 */
export type WalkInResult = {
  result: 'created' | 'existing';
  /** The Ticket's name; an account's own name for a member. */
  name: string;
  ticketCode: string;
  /** The Ticket's mail was queued by this walk-in. */
  ticketMail: boolean;
  entry: VenueEntry | null;
};

/**
 * `door`: the door screen, guests pass one by one (core caps a token at 20). `display`: the
 * attendance QR on the projector or OBS, a whole room scans one frame (cap 400). `static`: the
 * session's one fixed attendance QR, for a printout or a screen that cannot refresh (no cap, the
 * same every time, valid in the session window; core docs/guest-self-check-in.md).
 */
export type DoorQrUse = 'door' | 'display' | 'static';
/** Core's SESSION_QR_MODE: in `qr` the static (printed) session QR no longer checks anyone in. */
export type SessionQrMode = 'open' | 'qr';

/** A short-lived QR the door shows for guests to check themselves in; token and url are secrets. */
export type DoorQr = {
  token: string;
  url: string;
  /** Older cores leave these out. */
  use?: DoorQrUse;
  maxUses?: number;
  sessionQrMode?: SessionQrMode;
  svg: string;
  sessionId: string;
  eventId: string;
  issuedAt: string;
  expiresAt: string;
  refreshAfterSeconds: number;
  /** `static` only: when it checks anyone in (the session window). */
  validFrom?: string;
  validUntil?: string;
};

export type DoorCheckIn = {
  id: string;
  sessionId: string;
  eventDayId: string;
  personName: string;
  createdAt: string;
};

export type DoorActivity = {
  total: number;
  items: DoorCheckIn[];
};

export type DoorAttendee = {
  personId?: string;
  name: string;
  email: string;
};

export type TicketOwner = Pick<Person, 'id' | 'email' | 'firstName' | 'lastName'>;

export type Ticket = {
  id: string;
  eventId: string;
  ticketType: 'REGISTERED' | 'GUEST' | string;
  ownerId?: string;
  owner?: TicketOwner;
  guestFirstName?: string;
  guestLastName?: string;
  guestEmail?: string;
  guestPhoneNumber?: string;
  guestUniversity?: string;
  guestFaculty?: string;
  guestDepartment?: string;
  guestGrade?: string;
  /** The Ticket's code, `XXXX-XXXX` (Crockford Base32): found at the desk, not a credential. */
  code?: string;
  sent?: boolean;
  formId?: string;
  formUrl?: string;
  formAlias?: string;
  checkIns?: CheckIn[];
  /**
   * The Ticket has a venue entry on an Event without a live session: its attendance there, which no
   * check-in says (core docs/ticket-cancellation.md). Absent otherwise and before core wrote it.
   */
  venueAttended?: boolean;
  createdAt: string;
  updatedAt: string;
  event?: { id?: string; name?: string; startDate?: string };
  /** core docs/ticket-cancellation.md: only an active Ticket passes the door. Absent before core #405. */
  status?: TicketStatus;
  cancelledAt?: string;
  cancelledBy?: 'holder' | 'operator' | 'form' | string;
  cancelReason?: string;
  /** When a waitlisted Ticket went on the list: its place in it (core docs/event-capacity.md). */
  waitlistedAt?: string;
  /** On the answer of a panel write that went past the Event's capacity; never stored. */
  overCapacity?: boolean;
  /**
   * The answer's state in Forms for a Ticket a form answer wrote (core docs/form-respondents.md);
   * absent otherwise and before core's form respondents.
   */
  formsStatus?: 'accepted' | 'pending' | 'declined';
  /** Forms declined the answer after the Ticket was written: kept, not cancelled (K6, core #460). */
  formsRejectedAt?: string;
};

export type TicketStatus = 'active' | 'waitlisted' | 'cancelled';

/** "Bileti yeniden gönder": the n-th resend; `replayed` when the same key was sent before. */
export type TicketResend = { resend: number; replayed: boolean; queued: boolean };

/** "Bağlantıyı yenile": the Ticket (its code, never its key) and whether its mail was queued. */
export type RenewedTicket = Ticket & { notificationQueued: boolean; resend?: number };

export type GuestApplyBody = {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber?: string;
};

/** One row of an attendee list and what it does (preview) or did (import); core docs/attendee-import.md. */
export type ImportOutcome = 'active' | 'waitlisted' | 'full' | 'existing' | 'duplicate' | 'invalid';

export type ImportRow = {
  /** The row's line in the list, the header's being 1. */
  line: number;
  firstName: string;
  lastName: string;
  email: string;
  sessions?: { id: string; title: string }[];
  unknownSessions?: string[];
  outcome: ImportOutcome;
  /** Why an invalid row is: missing_first_name, missing_last_name, invalid_email, name_too_long, account_unavailable. */
  problem?: string;
  /** An account holds the e-mail: the Ticket is the member's. */
  account: boolean;
  /** The Ticket already there, on an existing row. */
  ticketStatus?: 'active' | 'waitlisted' | 'cancelled';
  overCapacity?: boolean;
};

export type ImportReport = {
  imported: boolean;
  columns: {
    header: boolean;
    delimiter: 'comma' | 'semicolon' | 'tab';
    firstName?: string;
    lastName?: string;
    fullName?: string;
    email: string;
    session?: string;
  };
  summary: {
    rows: number;
    active: number;
    waitlisted: number;
    full: number;
    existing: number;
    duplicates: number;
    invalid: number;
    overCapacity: number;
    members: number;
    guests: number;
    unknownSessions: number;
  };
  capacity: { capacity: number; active: number; free: number; waitlistEnabled: boolean };
  /** queued, off (the reader turned it off), notifications_off (core sends none), on_publish (a draft). */
  mail: 'queued' | 'off' | 'notifications_off' | 'on_publish';
  rows: ImportRow[];
};

export type ImportBody = {
  /** A CSV file's text or the pasted rows; core keeps none of it. */
  text: string;
  /** On when left out. */
  sendMail?: boolean;
  pastCapacity?: boolean;
};

/** core answers a search of `assignable-users` with this many people at most. */
export const ASSIGNABLE_USERS_LIMIT = 20;

export const ticketsApi = {
  listDoorEvents: () => coreFetch<DoorEvent[]>('/v1/door/events'),
  /** Live: a guest who just applied must show in the next search, never from the kept reads. */
  searchDoorAttendees: (eventId: string, query: string) => {
    const params = new URLSearchParams({ q: query.trim() });
    return coreFetch<DoorAttendee[]>(
      `/v1/events/${encodeURIComponent(eventId)}/door-attendees?${params.toString()}`,
      { cache: 'no-store' },
    );
  },
  listAssignableUsers: (eventId: string, query: string) => {
    const params = new URLSearchParams({ q: query.trim() });
    return coreFetch<Person[]>(
      `/v1/events/${encodeURIComponent(eventId)}/assignable-users?${params.toString()}`,
    );
  },
  /** The Event's active Tickets; `status` reads the cancelled (or waitlisted) ones instead. */
  listByEvent: (eventId: string, status?: Exclude<TicketStatus, 'active'>) =>
    coreFetch<Ticket[]>(
      `/v1/events/${encodeURIComponent(eventId)}/tickets${status ? `?status=${status}` : ''}`,
    ),
  /**
   * A person's active Tickets on every Event the reader may read (core docs/ticket-search.md):
   * `userId` the account's, `email` the address's (the account's and those written as a guest);
   * both together their intersection. The address goes in the body, never in the address bar.
   */
  search: (query: { email?: string; userId?: string }) => {
    const body: { email?: string; userId?: string } = {};
    if (query.email?.trim()) body.email = query.email.trim();
    if (query.userId?.trim()) body.userId = query.userId.trim();
    return coreFetch<Ticket[]>('/v1/tickets/search', {
      method: 'POST',
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  },
  get: (id: string) => coreFetch<Ticket>(`/v1/tickets/${encodeURIComponent(id)}`),
  applyForOther: (eventId: string, userId: string) =>
    coreFetch<Ticket>(
      `/v1/events/${encodeURIComponent(eventId)}/applications/users/${encodeURIComponent(userId)}`,
      { method: 'POST' },
    ),
  applyGuest: (eventId: string, body: GuestApplyBody) =>
    coreFetch<Ticket>(`/v1/events/${encodeURIComponent(eventId)}/applications/guest`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  checkIn: (ticketId: string, sessionId: string) =>
    coreFetch<CheckIn>(
      `/v1/tickets/${encodeURIComponent(ticketId)}/sessions/${encodeURIComponent(sessionId)}/check-in`,
      { method: 'POST' },
    ),
  resolveAndCheckIn: (sessionId: string, target: { personId?: string; query?: string }) =>
    coreFetch<DoorCheckIn>(`/v1/sessions/${encodeURIComponent(sessionId)}/check-in/resolve`, {
      method: 'POST',
      body: JSON.stringify(target),
    }),
  /**
   * What the door's camera read: a Ticket QR or a SkyPass code (core-backend
   * docs/ticket-qr.md). 401 `ticket_qr_invalid`, 410 `ticket_qr_superseded`,
   * 410 `skypass_apple_pass_revoked` (core docs/skypass-apple-wallet.md),
   * 409 when the holder is already in. `checkIn` asks for the session's attendance on an event
   * run with one entry a day too, where a scan writes the day's venue entry alone without it
   * (core docs/venue-entry.md).
   */
  scanCheckIn: (sessionId: string, token: string, options?: { checkIn?: boolean }) =>
    coreFetch<CheckIn>(`/v1/sessions/${encodeURIComponent(sessionId)}/check-in/scan`, {
      method: 'POST',
      body: JSON.stringify(options?.checkIn ? { token, checkIn: true } : { token }),
    }),
  /**
   * Takes back an entry the door wrote by mistake (204); who may write the entry may take it
   * back while the Event takes entries. 404 when the entry is gone or of another session.
   */
  undoCheckIn: (sessionId: string, checkInId: string) =>
    coreFetch<void>(
      `/v1/sessions/${encodeURIComponent(sessionId)}/check-ins/${encodeURIComponent(checkInId)}`,
      { method: 'DELETE' },
    ),
  createDoorQr: (sessionId: string, use: DoorQrUse = 'door') =>
    coreFetch<DoorQr>(
      `/v1/sessions/${encodeURIComponent(sessionId)}/door-qr?svg=1${use === 'door' ? '' : `&use=${use}`}`,
      { method: 'POST' },
    ),
  /**
   * The Ticket's "biletin hazır" mail again (core docs/ticket-resend.md):
   * 429 `ticket_resend_rate_limited` (3 an hour, 6 a day), 409 for a draft,
   * cancelled or ended Event, mails off or an erased holder, 503
   * `audit_unavailable`. The same `Idempotency-Key` sends one mail.
   */
  resend: (ticketId: string, idempotencyKey: string) =>
    coreFetch<TicketResend>(`/v1/tickets/${encodeURIComponent(ticketId)}/notification`, {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  /**
   * A new link and QR, the old ones void, and the mail with the new link; the
   * same refusals as `resend`, in which case nothing is renewed.
   */
  renewLink: (ticketId: string, idempotencyKey: string) =>
    coreFetch<RenewedTicket>(`/v1/tickets/${encodeURIComponent(ticketId)}/access-key/rotate`, {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  /**
   * An operator cancels the Ticket (core docs/ticket-cancellation.md): the door refuses it.
   * 409 `event_ended`, `ticket_checked_in`, `ticket_in_competition`; 403 for who may not edit
   * the Event. A cancelled Ticket answers 200 as it is.
   */
  cancel: (ticketId: string, { reason, notify }: { reason?: string; notify?: boolean } = {}) =>
    coreFetch<Ticket>(`/v1/tickets/${encodeURIComponent(ticketId)}/cancel`, {
      method: 'POST',
      // `notify`: the holder is told (core #412; core before it ignores the field)
      body: JSON.stringify({
        ...(reason ? { reason } : {}),
        ...(notify !== undefined ? { notify } : {}),
      }),
    }),
  /** Takes the cancellation back: active again with a new link and QR. 409 `event_ended`. */
  restore: (ticketId: string) =>
    coreFetch<Ticket>(`/v1/tickets/${encodeURIComponent(ticketId)}/restore`, { method: 'POST' }),
  /**
   * "Öne al": a waitlisted Ticket becomes active, past the capacity if it must (`overCapacity`).
   * An active one answers as it is; 409 `ticket_cancelled`, `event_ended`; 403 as cancel.
   */
  /** What importing the list would do; writes nothing (core docs/attendee-import.md). */
  previewImport: (eventId: string, body: ImportBody) =>
    coreFetch<ImportReport>(`/v1/events/${encodeURIComponent(eventId)}/attendee-imports/preview`, {
      method: 'POST',
      body: JSON.stringify(body),
      cache: 'no-store',
    }),
  /** Writes the list's Tickets; the same list again writes nothing. */
  importAttendees: (eventId: string, body: ImportBody) =>
    coreFetch<ImportReport>(`/v1/events/${encodeURIComponent(eventId)}/attendee-imports`, {
      method: 'POST',
      body: JSON.stringify(body),
      cache: 'no-store',
    }),
  promote: (ticketId: string) =>
    coreFetch<Ticket>(`/v1/tickets/${encodeURIComponent(ticketId)}/promote`, { method: 'POST' }),
  /**
   * The event's own door, no session picked (core docs/venue-entry.md): the day's venue entry
   * from a Ticket QR or SkyPass code. 409 `already_entered` (with `name`) for a second one that
   * day; 403 `event_closed`; the session scan's other refusals.
   */
  scanEntry: (eventId: string, token: string) =>
    coreFetch<VenueEntry>(`/v1/events/${encodeURIComponent(eventId)}/entries/scan`, {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  /** The event desk: a ticket code, a name, an e-mail or a person; as `scanEntry`. */
  resolveEntry: (eventId: string, target: { personId?: string; query?: string }) =>
    coreFetch<VenueEntry>(`/v1/events/${encodeURIComponent(eventId)}/entries/resolve`, {
      method: 'POST',
      body: JSON.stringify(target),
    }),
  /**
   * Kapıda kayıt: a Ticket for who arrives without one and, on an event run with one entry a
   * day, the day's venue entry. 400 `guest_fields_required`, `email_invalid`, `phone_invalid`; 403 (not door
   * staff), `event_closed`; 409 `event_full` (never the waitlist), `ticket_waitlisted`,
   * `ticket_cancelled`, `already_entered`; 429 `walk_in_rate_limited`; 503 `audit_unavailable`.
   */
  walkIn: (eventId: string, body: WalkInBody) =>
    coreFetch<WalkInResult>(`/v1/events/${encodeURIComponent(eventId)}/entries/walk-in`, {
      method: 'POST',
      body: JSON.stringify(walkInRequest(body)),
    }),
  /** Takes a venue entry back (204); the day's session check-ins stay. */
  undoEntry: (eventId: string, entryId: string) =>
    coreFetch<void>(
      `/v1/events/${encodeURIComponent(eventId)}/entries/${encodeURIComponent(entryId)}`,
      { method: 'DELETE' },
    ),
  /** The venue entries day by day, by source (core docs/venue-entry.md); DK reads it too. */
  venueEntriesSummary: (eventId: string) =>
    coreFetch<{ days: VenueEntryDay[] }>(
      `/v1/events/${encodeURIComponent(eventId)}/entries/summary`,
      { cache: 'no-store' },
    ),
  /**
   * Live: all of a venue day's entries, newest first; without `date` (YYYY-MM-DD) core picks the
   * day the event is on now.
   */
  venueEntries: (eventId: string, date?: string) =>
    coreFetch<VenueEntry[]>(
      `/v1/events/${encodeURIComponent(eventId)}/entries${date ? `?date=${encodeURIComponent(date)}` : ''}`,
      { cache: 'no-store' },
    ),
  /**
   * Live: the session's attendance alone (`kind=check_in`), never the day's venue entries core
   * adds to it on an event run with one entry a day (core docs/venue-entry.md). The door page asks
   * every few seconds, never from the kept reads.
   */
  doorActivity: (sessionId: string) =>
    coreFetch<DoorActivity>(
      `/v1/sessions/${encodeURIComponent(sessionId)}/check-ins?kind=check_in`,
      { cache: 'no-store' },
    ),
};
