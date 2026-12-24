import { coreFetch } from './core';

/** Whom a message goes to: the active Tickets, the waiting list. */
export type EventMessageGroup = 'active' | 'waitlisted';

export type EventMessageStatus = 'queued' | 'sending' | 'sent' | 'cancelled' | 'failed';

/** What the organizer writes; core takes no channel and no single recipient. */
export type EventMessageDraft = {
  title: string;
  body: string;
  audience: EventMessageGroup[];
  /** The organizer says the message is about this Event alone and promotes nothing. */
  aboutThisEvent: boolean;
};

/** A message as its creation answers it. */
export type EventMessageCreated = {
  id: string;
  title: string;
  body: string;
  audience: EventMessageGroup[];
  status: EventMessageStatus;
  /** Until then the message can be taken back. */
  sendsAt: string;
  createdAt: string;
};

/** A message in the list of who edits the Event, or reads every Event (DK). */
export type EventMessage = EventMessageCreated & {
  sentAt?: string;
  /** `id` null: the author's account was erased. */
  createdBy?: { id: string | null; name: string };
  /** Whom it has reached so far; `guests` and `emailOff` are among `people`. */
  counts?: { people: number; guests: number; emailOff: number };
};

/** core docs/event-messages.md; without EVENT_MESSAGES core has none of these routes (404). */
export const eventMessagesApi = {
  /**
   * Newest first. A Ticket holder's rows carry no status: only a list read by an organizer or by
   * who reads every Event is one for this page.
   */
  list: (eventId: string) =>
    coreFetch<{ items: EventMessage[] }>(`/v1/events/${encodeURIComponent(eventId)}/messages`, {
      cache: 'no-store',
    }).then((answer) => answer?.items ?? []),
  /** `key`: a repeat with the same key after a lost answer sends once. */
  send: (eventId: string, draft: EventMessageDraft, key: string) =>
    coreFetch<EventMessageCreated>(`/v1/events/${encodeURIComponent(eventId)}/messages`, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(draft),
    }),
  cancel: (eventId: string, messageId: string) =>
    coreFetch<void>(
      `/v1/events/${encodeURIComponent(eventId)}/messages/${encodeURIComponent(messageId)}/cancel`,
      { method: 'POST' },
    ),
};
