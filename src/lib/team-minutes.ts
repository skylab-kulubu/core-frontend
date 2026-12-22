import { ProblemError } from '@/lib/api/core';
import type { Meeting, Minutes, MinutesInput } from '@/lib/api/workspaces';
import { WORKSPACE_PROBLEMS as P } from '@/lib/api/workspaces';
import { coreProblemMessage } from '@/lib/core-problems';
import { taskProblemMessage } from '@/lib/team-tasks';
import { meetingHref } from '@/lib/team-workspace';

/** core's limits on a meeting's minutes (docs/team-workspace.md, "Minutes"). */
export const MINUTES_NOTES_MAX = 20_000;
export const MINUTES_DECISIONS_MAX = 50;
export const MINUTES_DECISION_MAX = 500;
export const MINUTES_QUERY_MAX = 100;

export function minutesHref(teamId: string, meetingId: string): string {
  return `${meetingHref(teamId, meetingId)}/minutes`;
}

/** Why a meeting takes no minutes now, as core decides it; null when it does. */
export function minutesRefusal(
  meeting: Pick<Meeting, 'status' | 'startsAt'>,
  now: Date,
): string | null {
  if (meeting.status === 'cancelled') return 'Toplantı iptal edildi; tutanak yazılmaz.';
  if (meeting.status === 'scheduled' && new Date(meeting.startsAt).getTime() > now.getTime()) {
    return 'Tutanak toplantı başlayınca yazılır.';
  }
  return null;
}

/**
 * What a refused read of the minutes says: they are not published (yet), or this core has no
 * minutes at all (any other 404). null: the read failed.
 */
export function minutesAbsence(error: unknown): 'unpublished' | 'off' | null {
  if (!(error instanceof ProblemError) || error.status !== 404) return null;
  return error.code === P.minutesNotPublished ? 'unpublished' : 'off';
}

/** The minutes as they are typed; the decisions one to a line. */
export type MinutesForm = { notes: string; decisions: string; chairId: string };

export function minutesForm(minutes: Pick<Minutes, 'notes' | 'decisions' | 'chair'>): MinutesForm {
  return {
    notes: minutes.notes,
    decisions: minutes.decisions.join('\n'),
    chairId: minutes.chair?.userId ?? '',
  };
}

export function decisionLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function sameMinutes(a: MinutesForm, b: MinutesForm): boolean {
  return a.notes === b.notes && a.decisions === b.decisions && a.chairId === b.chairId;
}

/** The same text once core has cleaned it: line ends, outer blanks and empty lines aside. */
export function sameWritten(a: MinutesForm, b: MinutesForm): boolean {
  const clean = (form: MinutesForm): MinutesForm => ({
    notes: form.notes.replace(/\r\n?/g, '\n').trim(),
    decisions: decisionLines(form.decisions).join('\n'),
    chairId: form.chairId,
  });
  return sameMinutes(clean(a), clean(b));
}

export function emptyMinutes(form: MinutesForm): boolean {
  return !form.notes.trim() && !decisionLines(form.decisions).length;
}

/** The write for `form` over the version it was read at, or what to correct first. */
export function minutesBody(
  form: MinutesForm,
  version: number,
): { body: MinutesInput } | { error: string } {
  const decisions = decisionLines(form.decisions);
  // As core counts: characters, not UTF-16 units
  if ([...form.notes.trim()].length > MINUTES_NOTES_MAX) {
    return { error: 'Notlar en çok 20.000 karakter olabilir.' };
  }
  if (decisions.length > MINUTES_DECISIONS_MAX) {
    return { error: `En çok ${MINUTES_DECISIONS_MAX} karar yazılabilir.` };
  }
  const long = decisions.findIndex((line) => [...line].length > MINUTES_DECISION_MAX);
  if (long >= 0) {
    return { error: `${long + 1}. karar en çok ${MINUTES_DECISION_MAX} karakter olabilir.` };
  }
  return {
    body: {
      version,
      notes: form.notes,
      decisions,
      ...(form.chairId ? { chairId: form.chairId } : {}),
    },
  };
}

/**
 * What the writer typed over `base`, brought onto the minutes somebody else saved meanwhile: a
 * field they did not touch takes the newer text, so theirs does not undo the other's.
 */
export function rebaseMinutes(
  base: MinutesForm,
  mine: MinutesForm,
  latest: MinutesForm,
): MinutesForm {
  const pick = (field: keyof MinutesForm) =>
    mine[field] === base[field] ? latest[field] : mine[field];
  return { notes: pick('notes'), decisions: pick('decisions'), chairId: pick('chairId') };
}

/**
 * The Idempotency-Key of a request: a repeat of the same body after an unknown outcome (the
 * network, a 5xx) goes with the same key, so core makes one task; another body, or the same one
 * after an answer, gets a new key (core: 409 idempotency_conflict for a key with another body).
 */
export function requestKeys(newKey: () => string = () => crypto.randomUUID()) {
  let last: { body: string; key: string } | null = null;
  return {
    keyFor(body: unknown): string {
      const text = JSON.stringify(body);
      if (last?.body !== text) last = { body: text, key: newKey() };
      return last.key;
    },
    /** The request was answered: `error` undefined for a success. */
    settle(error?: unknown): void {
      const unknown = error !== undefined && !(error instanceof ProblemError && error.status < 500);
      if (!unknown) last = null;
    },
  };
}

/** A command on the minutes refused by core, in the panel's words. */
export function minutesProblemMessage(error: unknown, fallback: string): string {
  if (error instanceof ProblemError) {
    switch (error.code) {
      case P.minutesNotPublished:
        return 'Tutanak yayımlanmadı.';
      case P.minutesPublished:
        return 'Tutanak zaten yayımlanmış.';
      case P.minutesEmpty:
        return 'Tutanak boş. Önce not ya da karar yaz.';
      case P.minutesChanged:
        return 'Tutanak bu arada değişti. Güncel metni okuyup yeniden dene.';
      case P.meetingNotBegun:
        return 'Tutanak toplantı başlayınca yazılır.';
      case P.meetingCancelled:
        return 'Toplantı iptal edildi; tutanak yazılmaz.';
      case P.tooManyDecisions:
        return `En çok ${MINUTES_DECISIONS_MAX} karar yazılabilir.`;
      case P.idempotencyConflict:
        return 'Madde kaydedilemedi. Yeniden dene.';
      case P.peopleInvalid:
        return error.fields.field === 'chairId'
          ? 'Yöneten kişi ekipte değil. Başka birini seç.'
          : 'Seçilen kişi artık toplantının kapsamında değil.';
      case P.taskDuePassed:
        return 'Son tarih geçmiş. İleri bir tarih seç.';
      case P.directoryUnavailable:
        return taskProblemMessage(error, fallback);
    }
  }
  return coreProblemMessage(error, fallback);
}
