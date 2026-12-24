import { ProblemError } from '@/lib/api/core';
import type {
  EventMessage,
  EventMessageDraft,
  EventMessageGroup,
  EventMessageStatus,
} from '@/lib/api/event-messages';
import { coreProblemMessage } from '@/lib/core-problems';
import { eventEndsAt, eventStatusOf, type DatedEvent } from '@/lib/events-view';
import { serverNow } from '@/lib/server-clock';
import type { StatusChipKind } from '@/lib/status-chip';

/** core's limits, in characters as it counts them (an emoji is one). */
export const MESSAGE_TITLE_MAX = 80;
export const MESSAGE_BODY_MAX = 1000;

/** core takes a message until this long after the Event ends. */
const WRITES_AFTER_END_MS = 7 * 24 * 60 * 60 * 1000;

export const messageLength = (text: string) => [...text].length;

/** Whether core takes `text`: something visible in it, and not too long. */
export function messageTextFits(text: string, max: number): boolean {
  return text.trim() !== '' && messageLength(text) <= max;
}

/** Why no message can be written to this Event now, or null when one can (core `Event.Check`). */
export function messagesShut(
  event: Pick<DatedEvent, 'status' | 'startDate' | 'endDate'>,
  now = Date.now(),
): string | null {
  const status = eventStatusOf(event);
  if (status === 'cancelled') return 'Etkinlik iptal edildi; mesaj gönderilemez.';
  if (status === 'draft') return 'Etkinlik yayında değil; mesaj gönderilemez.';
  const end = eventEndsAt(event);
  if (end !== null && now >= end + WRITES_AFTER_END_MS) return ENDED;
  return null;
}

const ENDED = 'Etkinlik biteli 7 günden fazla oldu; mesaj gönderilemez.';

export const AUDIENCE_LABELS: Record<EventMessageGroup, string> = {
  active: 'Kayıtlılar',
  waitlisted: 'Bekleme listesi',
};

/** "Kayıtlılar, Bekleme listesi", in that order whatever core's. */
export function audienceLine(audience: readonly EventMessageGroup[]): string {
  return (Object.keys(AUDIENCE_LABELS) as EventMessageGroup[])
    .filter((group) => audience.includes(group))
    .map((group) => AUDIENCE_LABELS[group])
    .join(', ');
}

export const MESSAGE_STATUS: Record<EventMessageStatus, { label: string; kind: StatusChipKind }> = {
  queued: { label: 'Sırada', kind: 'draft' },
  sending: { label: 'Gönderiliyor', kind: 'pending' },
  sent: { label: 'Gönderildi', kind: 'active' },
  cancelled: { label: 'Geri alındı', kind: 'draft' },
  failed: { label: 'Gönderilemedi', kind: 'passive' },
};

/** Whether core may still change the message by itself: the list is read again meanwhile. */
export const messageMoves = (message: Pick<EventMessage, 'status'>) =>
  message.status === 'queued' || message.status === 'sending';

/**
 * Whom the message has reached, or null before its delivery starts. A failed one says how far it
 * got: core keeps no reason, and may have reached some before it gave up.
 */
export function messageReach(message: Pick<EventMessage, 'status' | 'counts'>): string | null {
  const { status, counts } = message;
  if (!counts || status === 'queued' || status === 'cancelled') return null;
  if (status === 'failed') {
    return counts.people
      ? `${counts.people} kişiye gitti, kalanlara gönderilemedi.`
      : 'Kimseye gitmedi.';
  }
  return [
    `${counts.people} kişi`,
    counts.guests ? `${counts.guests} misafir` : '',
    counts.emailOff ? `${counts.emailOff} kişinin e-postası kapalı` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Whether core's answer is a list for this page, not a Ticket holder's own messages. */
export const isMessageLog = (messages: readonly Partial<EventMessage>[]) =>
  messages.every((message) => message.status !== undefined);

/** A message sent without an answer: core may have it, may still get it, or never will. */
export type LostMessage = {
  /** The request's Idempotency-Key: the same text goes again only with it. */
  key: string;
  draft: EventMessageDraft;
  /** The messages the list had before it was sent. */
  known: ReadonlySet<string>;
  /** When it was first and last sent, by this device's clock. */
  firstAt: number;
  lastAt: number;
  /** The list, read LOST_FOR_MS after the last try, does not have it. */
  absent: boolean;
};

/** Longer than the panel's server waits for core (100 s): a request this old arrives no more. */
export const LOST_FOR_MS = 2 * 60_000;

/** Between the two clocks, and the seconds an answer's `Date` leaves out. */
const CLOCK_SLACK_MS = 5_000;

const sorted = (audience: readonly EventMessageGroup[]) => [...audience].sort().join();

/** Whether `a` and `b` are one message: the same words to the same people. */
export const sameMessage = (
  a: Pick<EventMessageDraft, 'title' | 'body' | 'audience'>,
  b: Pick<EventMessageDraft, 'title' | 'body' | 'audience'>,
) =>
  a.title.trim() === b.title.trim() &&
  a.body.trim() === b.body.trim() &&
  sorted(a.audience) === sorted(b.audience);

/** The lost message in a list read now, or undefined; an older one with the same words is not it. */
export function findLost(
  messages: readonly EventMessage[],
  lost: LostMessage,
): EventMessage | undefined {
  const since = lost.firstAt + (serverNow() - Date.now()) - CLOCK_SLACK_MS;
  return messages.find(
    (message) =>
      !lost.known.has(message.id) &&
      Date.parse(message.createdAt) >= since &&
      sameMessage(message, lost.draft),
  );
}

/**
 * Whether a failed send leaves open if core has the message. `retried`: an earlier try of the same
 * message is open too, and only a refusal core gives after looking for that one closes it.
 */
export function sendLeftOpen(error: unknown, retried: boolean): boolean {
  if (!(error instanceof ProblemError)) return true;
  if (retried) {
    return !(
      error.status === 400 ||
      error.status === 409 ||
      error.code === 'event_message_rate_limited'
    );
  }
  return error.status >= 500 && error.code !== 'event_message_directory_unavailable';
}

const FIELD_REASONS: Record<string, string> = {
  title: `Başlık tek satır ve en çok ${MESSAGE_TITLE_MAX} karakter olmalı.`,
  body: `Mesaj boş olamaz ve en çok ${MESSAGE_BODY_MAX} karakter olabilir.`,
  audience: 'Kime gideceğini seç.',
};

/** core's refusal of a message's reading, sending or taking back, in Turkish. */
export function messageProblem(error: unknown, fallback: string): string {
  if (error instanceof ProblemError) {
    // On this route it is about writing, not cancelling, an Event
    if (error.code === 'event_ended') return ENDED;
    if (error.code === 'event_message_invalid') {
      const fields = Array.isArray(error.fields.fields) ? error.fields.fields : [];
      const reasons = fields.map((field) => FIELD_REASONS[String(field)]).filter(Boolean);
      if (reasons.length) return reasons.join(' ');
    }
  }
  return coreProblemMessage(error, fallback, {
    403: 'Bu etkinliğin mesajlarına yetkin yok.',
    404: 'Etkinlik bulunamadı ya da etkinlik mesajları kapalı.',
  });
}
