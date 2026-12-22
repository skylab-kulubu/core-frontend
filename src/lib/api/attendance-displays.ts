import { coreFetch } from './core';

/** What a link's screen shows now (core docs/attendance-display.md). */
export type AttendanceDisplayState =
  | 'active'
  | 'between_sessions'
  | 'overlap_pick_needed'
  | 'not_started'
  | 'ended'
  | 'revoked';

/** An attendance display's link, as the list has it: never its address. */
export type AttendanceDisplay = {
  id: string;
  label: string;
  /** The session it is pinned to; absent when it follows the clock. */
  sessionId?: string;
  sessionTitle?: string;
  ttlSeconds: number;
  state: AttendanceDisplayState;
  createdByName: string;
  createdAt: string;
  /** When a screen last asked, to the minute; absent when none has. */
  lastSeenAt?: string;
  revokedAt?: string;
};

/** A new link: `url` holds its key and comes in this answer alone. Never stored or logged. */
export type CreatedAttendanceDisplay = AttendanceDisplay & { url: string };

export type AttendanceDisplayBody = { label: string; sessionId?: string; ttlSeconds: number };

const path = (eventId: string) => `/v1/events/${encodeURIComponent(eventId)}/attendance-displays`;

export const attendanceDisplaysApi = {
  /** Latest first, the revoked ones too. 404 from a core without the feature. */
  list: (eventId: string) =>
    coreFetch<{ items: AttendanceDisplay[] }>(path(eventId), { cache: 'no-store' }),
  create: (eventId: string, body: AttendanceDisplayBody) =>
    coreFetch<CreatedAttendanceDisplay>(path(eventId), {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  /** Its screen shows no QR from its next question on. 204 for one already revoked. */
  revoke: (eventId: string, displayId: string) =>
    coreFetch<void>(`${path(eventId)}/${encodeURIComponent(displayId)}`, { method: 'DELETE' }),
};
