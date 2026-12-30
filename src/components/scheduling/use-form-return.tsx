'use client';

import type { ReactNode } from 'react';
import { readFormTitle } from '@/lib/api/skyforms';
import { eventIdFromHref } from '@/lib/event-draft';
import { APPLY_SLOT_KEY, FEEDBACK_SLOT_KEY, skyformsFormId } from '@/lib/event-forms';
import { useConfirm } from '@/lib/ui/use-confirm';

const TRIP_KEY = 'superadmin:formTrip';

const tripOf = (slotKey: string, href: string) => `${eventIdFromHref(href) ?? 'new'} ${slotKey}`;

/** This tab leaves for Skyforms from an Event's form slot: the form it brings back is expected. */
export function startFormTrip(slotKey: string, href = window.location.href): void {
  try {
    sessionStorage.setItem(TRIP_KEY, tripOf(slotKey, href));
  } catch {
    // Without the mark the return is asked about
  }
}

/** Ends the tab's trip, if any; whether it left from this Event's `slotKey`. */
export function endFormTrip(slotKey: string | undefined, href = window.location.href): boolean {
  try {
    const trip = sessionStorage.getItem(TRIP_KEY);
    sessionStorage.removeItem(TRIP_KEY);
    return slotKey !== undefined && trip === tripOf(slotKey, href);
  } catch {
    return false;
  }
}

/** The form Skyforms sent back leaves the address: a reload would not try it again. */
export function dropFormReturn(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete('formUrl');
  url.searchParams.delete('formSlot');
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

/** A form slot as the question names it; `label` is an extra slot's own name. */
export function formPlace(slotKey: string, label: string | undefined): string {
  if (slotKey === FEEDBACK_SLOT_KEY) return 'Geri bildirim formu';
  if (slotKey === APPLY_SLOT_KEY) return 'Başvuru formu';
  return label ? `"${label}" formu` : 'Ek form';
}

export type FormReturn = {
  formUrl: string;
  /** The place it comes to, as the question names it (`formPlace`). */
  place: string;
  /** The form or address in that place now. */
  current: string | undefined;
  /** The Event's other forms: one of them is not linked again. */
  others: (string | undefined)[];
  /** Linked without asking. */
  expected: boolean;
  link: () => void | Promise<void>;
  /** The form is on the Event already; nothing is written. */
  onLinked: () => void;
};

/**
 * The one rule for a form the address brings. Anybody can write such a link, so only a form
 * this tab went to Skyforms for is linked at once; any other is asked about by its name.
 */
export function useFormReturn(): [take: (back: FormReturn) => Promise<void>, dialog: ReactNode] {
  const [confirm, dialog] = useConfirm();

  async function take(back: FormReturn) {
    const formId = skyformsFormId(back.formUrl)?.toLowerCase();
    const linked = [back.current, ...back.others].some(
      (url) => skyformsFormId(url?.trim() ?? '')?.toLowerCase() === formId,
    );
    if (linked) return back.onLinked();
    if (back.expected) return back.link();
    const filled = Boolean(back.current?.trim());
    // Not waited for: the page goes on loading behind the question
    void readFormTitle(formId ?? '')
      .catch(() => '')
      .then((name) =>
        confirm({
          title: `${back.place} ${filled ? 'değişsin mi' : 'bağlansın mı'}?`,
          description: `Gelen form: ${name.trim() || back.formUrl}`,
          actionLabel: filled ? 'Formu değiştir' : 'Formu bağla',
          destructive: filled,
          onConfirm: back.link,
          onCancel: dropFormReturn,
        }),
      );
  }

  return [take, dialog];
}
