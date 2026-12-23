import { emptyEventForm, type EventFormState } from '@/components/scheduling/EventEditor';
import type { CoreEvent } from '@/lib/api/events';
import { toDatetimeLocal } from '@/lib/datetime-local';
import { pointOf, pointPatch } from '@/lib/event-location';
import { personStorage } from '@/lib/person-storage';
import {
  APPLY_SLOT_KEY,
  FEEDBACK_SLOT_KEY,
  applyFormHandoff,
  emptyApplySlot,
  emptyFeedbackSlot,
  feedbackSlotFromEvent,
  persistableFormFields,
  slotsFromEvent,
  withFormSlot,
  type EventFormSlot,
} from '@/lib/event-forms';

export const EVENT_DRAFT_PREFIX = 'superadmin:eventDraft';

/** Where a person's drafts are kept in the tab; every read and write takes it as its storage. */
export const eventDraftStorage = (person: string | undefined) =>
  personStorage(`${EVENT_DRAFT_PREFIX}:`, person);

export const EVENT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type EventDraftStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export function isEventId(value: string | undefined | null): value is string {
  return Boolean(value && EVENT_ID_RE.test(value));
}

export function eventIdFromHref(href: string): string | null {
  try {
    const path = new URL(href, 'https://admin.yildizskylab.com').pathname;
    const parts = path.split('/').filter(Boolean);
    if (parts[0] !== 'events' || parts.length < 2) return null;
    const id = decodeURIComponent(parts[1] ?? '');
    if (!id || id === 'new') return null;
    return id;
  } catch {
    return null;
  }
}

export function eventIdForForms(href: string, reservedId?: string): string | undefined {
  return eventIdFromHref(href) ?? (isEventId(reservedId) ? reservedId : undefined);
}

export function ensureReservedEventId(
  draft: EventFormState,
  randomUUID: () => string = () => crypto.randomUUID(),
): EventFormState {
  if (isEventId(draft.reservedId)) return draft;
  return { ...draft, reservedId: randomUUID() };
}

export function eventDraftStorageKey(returnTo: string): string {
  const id = eventIdFromHref(returnTo);
  return `${EVENT_DRAFT_PREFIX}:${id ?? 'new'}`;
}

export function editorReturnTo(currentHref: string, slotKey = APPLY_SLOT_KEY): string {
  try {
    const url = new URL(currentHref);
    const id = eventIdFromHref(currentHref);
    const path = id ? `/events/${id}` : '/events/new';
    return withFormSlot(`${url.origin}${path}`, slotKey);
  } catch {
    return withFormSlot(currentHref, slotKey);
  }
}

export function writeEventDraft(
  storage: EventDraftStorage | null | undefined,
  returnTo: string,
  draft: EventFormState,
): void {
  if (!storage || !returnTo) return;
  try {
    storage.setItem(eventDraftStorageKey(returnTo), JSON.stringify(draft));
  } catch {
    return;
  }
}

export function readEventDraft(
  storage: EventDraftStorage | null | undefined,
  returnTo: string,
): EventFormState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(eventDraftStorageKey(returnTo));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EventFormState> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    return normalizeDraft(parsed);
  } catch {
    return null;
  }
}

export function clearEventDraft(
  storage: EventDraftStorage | null | undefined,
  returnTo: string,
): void {
  if (!storage) return;
  try {
    storage.removeItem(eventDraftStorageKey(returnTo));
  } catch {
    return;
  }
}

export function formStateFromEvent(ev: CoreEvent): EventFormState {
  const slots = slotsFromEvent(ev);
  return {
    ...emptyEventForm(ev.ownerTeam),
    name: ev.name,
    description: ev.description,
    location: ev.location,
    locationAddress: ev.locationAddress ?? '',
    ...pointPatch(pointOf(ev)),
    ownerTeam: ev.ownerTeam,
    formUrl: ev.formUrl || '',
    formAlias: ev.formAlias || '',
    extraFormUrls: ev.extraFormUrls ?? [],
    formSlots: slots,
    externalRegistrationUrl: ev.externalRegistrationUrl ?? '',
    feedbackMode: ev.feedbackMode ?? 'event',
    feedbackAutoSend: ev.feedbackAutoSend ?? true,
    feedbackSlot: feedbackSlotFromEvent(ev),
    capacity: ev.capacity,
    waitlistEnabled: ev.waitlistEnabled,
    // Undefined while core sends none: nothing is written back
    entryMode: ev.entryMode,
    attendanceWelcomeMail: ev.attendanceWelcomeMail,
    attendanceRecordedMail: ev.attendanceRecordedMail,
    attendanceSummaryMail: ev.attendanceSummaryMail,
    attendeeNote: ev.attendeeNote,
    ticketNote: ev.ticketNote,
    formResponsesAutoTicket: ev.formResponsesAutoTicket,
    // Undefined while core sends none (left out when empty, or an older core): nothing is written back
    theme: ev.theme,
    ticketAccentColor: ev.ticketAccentColor,
    startDate: toDatetimeLocal(ev.startDate),
    endDate: toDatetimeLocal(ev.endDate),
    linkedin: ev.linkedin ?? '',
    ranked: ev.ranked,
    prizeInfo: ev.prizeInfo ?? '',
    seasonId: ev.seasonId ?? '',
    coverImageId: ev.coverImageId ?? '',
    imageIds: (ev.images ?? []).map((image) => image.id),
    attendanceRule: ev.attendanceRule ?? 'none',
    attendanceRatio: ev.attendanceRatio,
    attendanceMinCount: ev.attendanceMinCount ?? null,
    // Undefined while core sends none: the switch is not offered
    attendanceAutoFinalize: ev.attendanceAutoFinalize,
    doorStaffIds: ev.doorStaffIds ?? [],
    registrationClosesAt: toDatetimeLocal(ev.registrationClosesAt),
    // Undefined while core sends none: nothing is written back
    registrationClosed: ev.registrationClosed,
    reservedId: ev.id,
  };
}

/**
 * Whether the form holds anything typed since `base`. The reserved id is not
 * typed work, and a slot's generated key is no change either.
 */
export function eventFormChanged(base: EventFormState, next: EventFormState): boolean {
  const comparable = (form: EventFormState) =>
    JSON.stringify({
      ...form,
      reservedId: undefined,
      formSlots: (form.formSlots ?? []).map((slot) => ({ ...slot, key: undefined })),
      feedbackSlot: form.feedbackSlot ? { ...form.feedbackSlot, key: undefined } : undefined,
    });
  return comparable(base) !== comparable(next);
}

export function restoreEventEditor(
  storage: EventDraftStorage | null | undefined,
  returnTo: string,
  fallback: EventFormState,
  handoff: { formUrl: string; formSlot: string } | null,
): EventFormState {
  const existingId = eventIdFromHref(returnTo);
  const draft = existingId ? null : readEventDraft(storage, returnTo);
  const base = draft ?? fallback;
  if (!handoff) return base;
  if (handoff.formSlot === FEEDBACK_SLOT_KEY) {
    // The feedback form is no Form slot: it comes back to its own field
    const feedbackSlot = base.feedbackSlot ?? emptyFeedbackSlot();
    return { ...base, feedbackSlot: { ...feedbackSlot, url: handoff.formUrl, mode: 'skyforms' } };
  }
  const slots = base.formSlots?.length ? base.formSlots : [emptyApplySlot()];
  const formSlots = applyFormHandoff(slots, handoff);
  return { ...base, formSlots, ...persistableFormFields(formSlots) };
}

function normalizeDraft(parsed: Partial<EventFormState>): EventFormState {
  const base = emptyEventForm(typeof parsed.ownerTeam === 'string' ? parsed.ownerTeam : '');
  const formSlots = Array.isArray(parsed.formSlots)
    ? parsed.formSlots.map(normalizeSlot)
    : base.formSlots;
  return {
    ...base,
    ...parsed,
    name: typeof parsed.name === 'string' ? parsed.name : base.name,
    description: typeof parsed.description === 'string' ? parsed.description : base.description,
    location: typeof parsed.location === 'string' ? parsed.location : base.location,
    locationAddress: typeof parsed.locationAddress === 'string' ? parsed.locationAddress : '',
    ...pointPatch(pointOf(parsed as EventFormState)),
    ownerTeam: typeof parsed.ownerTeam === 'string' ? parsed.ownerTeam : base.ownerTeam,
    formSlots: formSlots.length ? formSlots : [emptyApplySlot()],
    feedbackSlot:
      parsed.feedbackSlot && typeof parsed.feedbackSlot === 'object'
        ? { ...normalizeSlot(parsed.feedbackSlot), key: FEEDBACK_SLOT_KEY }
        : base.feedbackSlot,
    imageIds: Array.isArray(parsed.imageIds)
      ? parsed.imageIds.filter((id) => typeof id === 'string')
      : [],
    doorStaffIds: Array.isArray(parsed.doorStaffIds)
      ? parsed.doorStaffIds.filter((id) => typeof id === 'string')
      : [],
    reservedId: isEventId(parsed.reservedId) ? parsed.reservedId : undefined,
  };
}

function normalizeSlot(slot: Partial<EventFormSlot> | null | undefined): EventFormSlot {
  const fallback = emptyApplySlot();
  return {
    key: typeof slot?.key === 'string' && slot.key ? slot.key : fallback.key,
    label: typeof slot?.label === 'string' && slot.label ? slot.label : fallback.label,
    mode: slot?.mode === 'skyforms' ? 'skyforms' : 'external',
    url: typeof slot?.url === 'string' ? slot.url : '',
    alias: typeof slot?.alias === 'string' ? slot.alias : '',
    urlId: typeof slot?.urlId === 'string' ? slot.urlId : undefined,
  };
}
