import { eventTabHref } from '@/lib/event-workspace';
import type { RosterView } from '@/lib/roster-insights';

/**
 * Katılımcılar's views, as the list names them in its address (`?gorunum=girdi`): a link from
 * elsewhere (the overview's figures) opens the list already narrowed.
 */
export type ParticipantView =
  | RosterView
  | 'waitlisted'
  | 'cancelled'
  | 'unticketed'
  | 'formsPending';

export const PARTICIPANT_VIEW_PARAM = 'gorunum';

export const PARTICIPANT_VIEW_SLUGS: Readonly<Record<ParticipantView, string>> = {
  all: 'tumu',
  'checked-in': 'girdi',
  waiting: 'gelmedi',
  guest: 'misafir',
  member: 'uye',
  unsent: 'bilet-gitmedi',
  waitlisted: 'bekleme-listesi',
  cancelled: 'iptal',
  unticketed: 'bileti-yok',
  formsPending: 'forms-onay',
};

/** The view an address names; null for none or one the list does not know. */
export function participantViewFromSlug(slug: string | null | undefined): ParticipantView | null {
  if (!slug) return null;
  const found = (Object.keys(PARTICIPANT_VIEW_SLUGS) as ParticipantView[]).find(
    (view) => PARTICIPANT_VIEW_SLUGS[view] === slug,
  );
  return found ?? null;
}

/** Katılımcılar opened on a view: /events/e1/participants?gorunum=girdi (Tümü is the plain list). */
export function eventParticipantsViewHref(eventId: string, view: ParticipantView): string {
  const list = eventTabHref(eventId, 'participants');
  return view === 'all'
    ? list
    : `${list}?${PARTICIPANT_VIEW_PARAM}=${PARTICIPANT_VIEW_SLUGS[view]}`;
}
