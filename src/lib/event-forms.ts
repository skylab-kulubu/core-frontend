import { ProblemError } from '@/lib/api/core';
import type { ShortUrl, ShortUrlBody } from '@/lib/api/urls';

export type EventFormMode = 'external' | 'skyforms';

export type EventFormLink = {
  label: string;
  url: string;
  alias?: string;
};

export type EventFormSlot = {
  key: string;
  label: string;
  mode: EventFormMode;
  url: string;
  alias: string;
  urlId?: string;
  /**
   * What the slot's short link and Skyforms title are named after when not its
   * label: a Session's feedback form is named after the Session.
   */
  extra?: string;
  /** The address and alias the Event already saved for this slot. */
  saved?: { url: string; alias: string };
};

export const APPLY_SLOT_KEY = 'apply';
export const APPLY_SLOT_LABEL = 'Başvuru formu';
export const DEFAULT_FORMS_ADMIN_ORIGIN = 'https://forms.yildizskylab.com/admin';
/**
 * The Event's feedback form: not a Form slot (its answers write no Ticket),
 * kept apart from `formSlots` and saved as `feedbackFormUrl`/`feedbackFormAlias`.
 */
export const FEEDBACK_SLOT_KEY = 'feedback';
export const FEEDBACK_SLOT_LABEL = 'Geri bildirim';
/** A Session's feedback form's slot key: the prefix and the Session's id. */
export const SESSION_FEEDBACK_SLOT_PREFIX = 'feedback-session:';

/** The Event's or a Session's feedback form: a fixed slot whose answers write no Ticket. */
export function isFeedbackSlotKey(key: string): boolean {
  return key === FEEDBACK_SLOT_KEY || key.startsWith(SESSION_FEEDBACK_SLOT_PREFIX);
}

/** What a slot's short link and Skyforms title add to the Event's name: nothing for the application form. */
export function slotExtra(slot: Pick<EventFormSlot, 'key' | 'label' | 'extra'>): string {
  if (slot.key === APPLY_SLOT_KEY) return '';
  return slot.extra ?? slot.label;
}

export function emptyApplySlot(): EventFormSlot {
  return {
    key: APPLY_SLOT_KEY,
    label: APPLY_SLOT_LABEL,
    mode: 'external',
    url: '',
    alias: '',
  };
}

export function emptyFeedbackSlot(): EventFormSlot {
  return {
    key: FEEDBACK_SLOT_KEY,
    label: FEEDBACK_SLOT_LABEL,
    mode: 'external',
    url: '',
    alias: '',
  };
}

/** The Event's saved feedback form as the editor's slot. */
export function feedbackSlotFromEvent(
  event: { feedbackFormUrl?: string; feedbackFormAlias?: string },
  origin?: string,
): EventFormSlot {
  const slot = emptyFeedbackSlot();
  slot.url = event.feedbackFormUrl ?? '';
  slot.alias = event.feedbackFormAlias ?? '';
  slot.saved = savedLink(slot);
  if (looksLikeSkyforms(slot.url, origin)) slot.mode = 'skyforms';
  return slot;
}

export function extraFormSlot(label: string, key?: string): EventFormSlot {
  const trimmed = label.trim() || 'Ek form';
  return {
    key:
      key ??
      `extra-${trimmed.toLocaleLowerCase('tr-TR').replace(/\s+/g, '-')}-${Math.random().toString(36).slice(2, 8)}`,
    label: trimmed,
    mode: 'external',
    url: '',
    alias: '',
  };
}

export function aliasYear(startLocal: string, now = new Date()): number {
  const y = Number((startLocal ?? '').slice(0, 4));
  if (y >= 2000 && y <= 2100) return y;
  return now.getFullYear();
}

export function slugYearAlias(name: string, year: number, extra = ''): string {
  const slug = slugPart(name);
  const extraSlug = slugPart(extra);
  const head = [slug, extraSlug].filter(Boolean).join('-') || 'etkinlik';
  return `${head}${year}`;
}

export function humanFormAlias(ownerTeam: string, name: string, year: number, extra = ''): string {
  const team = slugPart(ownerTeam).replace(/-/g, '');
  const event = slugPart(name).replace(/-/g, '');
  const extraSlug = slugPart(extra).replace(/-/g, '');
  const namePart = [event, extraSlug].filter(Boolean).join('');
  if (team && namePart) return `${team}.${namePart}${year}`;
  return slugYearAlias(name || ownerTeam, year, extra);
}

export function shortAliasFromSlug(slug: string): string {
  return slug
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function slugPart(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function formsAdminOrigin(env = process.env.NEXT_PUBLIC_FORMS_ADMIN_URL): string {
  const trimmed = (env ?? '').trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_FORMS_ADMIN_ORIGIN;
}

export function withFormSlot(returnTo: string, slotKey: string): string {
  try {
    const url = new URL(returnTo);
    url.searchParams.set('formSlot', slotKey);
    url.searchParams.delete('formUrl');
    return url.toString();
  } catch {
    return returnTo;
  }
}

/** Said when a link brings an address that is no Skyforms form's (`formReturnRefused`). */
export const FORM_RETURN_REFUSED = 'Bağlantıdaki adres bir Skyforms formu değil; form bağlanmadı.';

/**
 * The form Skyforms sends the editor back with: `?formUrl=https://<forms host>/<id>`. Anybody can
 * write such a link, so any other address is refused (null), another site's above all.
 */
export function formHandoffFromSearch(
  search: { get(name: string): string | null },
  origin = formsAdminOrigin(),
): { formUrl: string; formSlot: string } | null {
  const given = (search.get('formUrl') ?? '').trim();
  const formId = skyformsFormId(given, origin);
  if (!formId || new URL(given).origin !== new URL(origin).origin) return null;
  const formUrl = skyformsPublicUrl(formId, origin);
  const formSlot = (search.get('formSlot') ?? '').trim() || APPLY_SLOT_KEY;
  return { formUrl, formSlot };
}

/** Whether the address brings a form that `formHandoffFromSearch` refuses. */
export function formReturnRefused(search: { get(name: string): string | null }): boolean {
  return Boolean(search.get('formUrl')?.trim()) && !formHandoffFromSearch(search);
}

/** Whether linking `formUrl` takes the place of another form or address; the same form does not. */
export function replacesForm(current: string | undefined, formUrl: string): boolean {
  const kept = (current ?? '').trim();
  if (!kept || kept === formUrl) return false;
  return skyformsFormId(kept)?.toLowerCase() !== skyformsFormId(formUrl)?.toLowerCase();
}

export function applyFormHandoff(
  slots: EventFormSlot[],
  handoff: { formUrl: string; formSlot: string },
): EventFormSlot[] {
  const rows = slots.length ? slots : [emptyApplySlot()];
  let found = false;
  const next = rows.map((slot) => {
    if (slot.key !== handoff.formSlot) return slot;
    found = true;
    return { ...slot, url: handoff.formUrl, mode: 'skyforms' as const };
  });
  if (found) return next;
  if (handoff.formSlot === APPLY_SLOT_KEY) {
    return [
      { ...emptyApplySlot(), url: handoff.formUrl, mode: 'skyforms' },
      ...rows.filter((slot) => slot.key !== APPLY_SLOT_KEY),
    ];
  }
  const extra = extraFormSlot(handoff.formSlot, handoff.formSlot);
  extra.url = handoff.formUrl;
  extra.mode = 'skyforms';
  return [...next, extra];
}

export function skyformsCreateHref(
  origin: string,
  returnTo: string,
  extras?: { title?: string; ownerTeam?: string; eventId?: string; fromForm?: string },
): string | null {
  const trimmed = origin.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  const url = new URL(`${trimmed}/forms/new-form`);
  if (returnTo) url.searchParams.set('returnTo', returnTo);
  if (extras?.title) url.searchParams.set('title', extras.title);
  if (extras?.ownerTeam) url.searchParams.set('ownerTeam', extras.ownerTeam);
  if (extras?.eventId) url.searchParams.set('eventId', extras.eventId);
  // Skyforms fills the new form with this form's questions (event-handoff.js)
  if (extras?.fromForm) url.searchParams.set('fromForm', extras.fromForm);
  return url.toString();
}

export function skyformsEditHref(origin: string, formId: string, returnTo: string): string | null {
  const trimmed = origin.trim().replace(/\/+$/, '');
  const id = formId.trim();
  if (!trimmed || !id) return null;
  const url = new URL(`${trimmed}/forms/${id}/edit`);
  if (returnTo) url.searchParams.set('returnTo', returnTo);
  return url.toString();
}

export function skyformsFormId(url: string, origin = formsAdminOrigin()): string | null {
  if (!looksLikeSkyforms(url, origin)) return null;
  try {
    const path = new URL(url).pathname.split('/').filter(Boolean);
    const id = path[0] ?? '';
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return id;
    }
    return null;
  } catch {
    return null;
  }
}

export function eventFormTitle(ownerTeam: string, name: string, year: number, extra = ''): string {
  const head = [ownerTeam.trim(), name.trim(), year || ''].filter(Boolean).join(' ');
  const slot = extra.trim();
  if (head && slot) return `${head} ${slot}`;
  return head || slot || 'Etkinlik formu';
}

export function aliasFallbacks(alias: string, year: number): string[] {
  const base = shortAliasFromSlug(alias);
  const seen = new Set<string>(base ? [base] : []);
  const out: string[] = [];
  const push = (value: string) => {
    const next = shortAliasFromSlug(value);
    if (!next || seen.has(next)) return;
    seen.add(next);
    out.push(next);
  };
  const yearText = String(year);
  if (base && !base.includes(yearText)) push(`${base}${yearText}`);
  if (base) push(`${base}-${yearText}`);
  for (let i = 2; i <= 9; i += 1) {
    if (base) push(`${base}-${i}`);
  }
  return out;
}

export function looksLikeSkyforms(url: string, origin = formsAdminOrigin()): boolean {
  if (!url.trim()) return false;
  try {
    const host = new URL(url).hostname;
    if (origin) {
      return host === new URL(origin).hostname;
    }
    return host.endsWith('yildizskylab.com') && host.startsWith('forms.');
  } catch {
    return false;
  }
}

export function slotsFromEvent(
  event: {
    formUrl?: string;
    formAlias?: string;
    extraFormUrls?: EventFormLink[];
  },
  origin?: string,
): EventFormSlot[] {
  const apply = emptyApplySlot();
  apply.url = event.formUrl ?? '';
  apply.alias = event.formAlias ?? '';
  apply.saved = savedLink(apply);
  if (looksLikeSkyforms(apply.url, origin)) apply.mode = 'skyforms';
  const extras = (event.extraFormUrls ?? []).map((row, index) => {
    const slot = extraFormSlot(row.label || 'Ek form', `extra-${index}-${row.label || 'form'}`);
    slot.url = row.url ?? '';
    slot.alias = row.alias ?? '';
    slot.saved = savedLink(slot);
    if (looksLikeSkyforms(slot.url, origin)) slot.mode = 'skyforms';
    return slot;
  });
  return [apply, ...extras];
}

function savedLink(slot: EventFormSlot): EventFormSlot['saved'] {
  const url = slot.url.trim();
  const alias = slot.alias.trim();
  return url && alias ? { url, alias } : undefined;
}

export function persistableFormFields(slots: EventFormSlot[]): {
  formUrl: string;
  formAlias: string;
  extraFormUrls: EventFormLink[];
} {
  const [apply, ...extras] = slots.length ? slots : [emptyApplySlot()];
  return {
    formUrl: apply?.url.trim() ?? '',
    formAlias: apply?.alias.trim() ?? '',
    extraFormUrls: extras
      .filter((slot) => slot.url.trim() || slot.label.trim())
      .map((slot) => ({
        label: slot.label.trim() || 'Ek form',
        url: slot.url.trim(),
        alias: slot.alias.trim() || undefined,
      })),
  };
}

export function existingShortFor(
  url: string,
  alias: string,
  rows: ShortUrl[],
): ShortUrl | undefined {
  const dest = url.trim();
  const slug = alias.trim();
  return rows.find((row) => (slug && row.alias === slug) || (dest && row.url === dest));
}

export async function createAliasWithRetry(
  create: (body: ShortUrlBody) => Promise<ShortUrl>,
  url: string,
  alias: string,
  year: number,
): Promise<ShortUrl> {
  const first = shortAliasFromSlug(alias);
  const candidates = first
    ? [first, ...aliasFallbacks(first, year)]
    : aliasFallbacks('etkinlik', year);
  let last: unknown;
  for (const candidate of candidates) {
    try {
      return await create({ url, alias: candidate });
    } catch (err) {
      last = err;
      if (!(err instanceof ProblemError) || err.status !== 409) throw err;
    }
  }
  throw last instanceof Error ? last : new ProblemError(409, 'Conflict');
}

/**
 * Creates the slot's link under `alias`. The alias the Event already saved for
 * the same address is its own link (core binds a form's link to the Event), so
 * a 409 on it must not move the slot to a numbered alias: one attempt only.
 */
export async function createSlotAlias(
  create: (body: ShortUrlBody) => Promise<ShortUrl>,
  slot: EventFormSlot,
  url: string,
  alias: string,
  year: number,
): Promise<ShortUrl> {
  const own = shortAliasFromSlug(alias);
  if (slot.saved && slot.saved.url === url && slot.saved.alias === own) {
    return create({ url, alias: own });
  }
  return createAliasWithRetry(create, url, alias, year);
}

export async function attachFormAliases(
  slots: EventFormSlot[],
  name: string,
  startLocal: string,
  create: (body: ShortUrlBody) => Promise<ShortUrl>,
  ownerTeam = '',
): Promise<EventFormSlot[]> {
  const year = aliasYear(startLocal);
  const out: EventFormSlot[] = [];
  for (const slot of slots) {
    const url = slot.url.trim();
    if (!url || slot.urlId) {
      out.push({ ...slot, url });
      continue;
    }
    const extra = slotExtra(slot);
    const alias =
      slot.alias.trim() ||
      humanFormAlias(ownerTeam, name, year, extra) ||
      slugYearAlias(name, year, extra);
    try {
      const row = await createSlotAlias(create, slot, url, alias, year);
      out.push({ ...slot, url, alias: row.alias, urlId: row.id });
    } catch {
      out.push({ ...slot, url, alias: shortAliasFromSlug(alias) });
    }
  }
  return out;
}

/** A Skyforms form's public address, as a form slot keeps it: `https://<forms host>/<id>`. */
export function skyformsPublicUrl(formId: string, origin = formsAdminOrigin()): string {
  return `${new URL(origin).origin}/${formId}`;
}
