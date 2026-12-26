import { ProblemError } from '@/lib/api/core';
import type {
  Membership,
  MembershipMethod,
  MembershipState,
  MembershipYear,
} from '@/lib/api/memberships';
import type { Season } from '@/lib/api/seasons';
import { locativeAfterTime } from '@/lib/certificate-attendance';
import { coreProblemMessage } from '@/lib/core-problems';
import type { StatusChipKind } from '@/lib/status-chip';
import { formatDay, todayInTurkey } from '@/lib/subject-requests';

export const METHOD_LABELS: Record<MembershipMethod, string> = {
  cash: 'Elden',
  transfer: 'Havale',
};

export const STATE_CHIPS: Record<MembershipState, { kind: StatusChipKind; label: string }> = {
  active: { kind: 'active', label: 'Üye' },
  unlinked: { kind: 'pending', label: 'Hesabını açmamış' },
  duplicate: { kind: 'pending', label: 'Çift kayıt' },
  cancelled: { kind: 'cancelled', label: 'İptal edildi' },
  erased: { kind: 'neutral', label: 'Hesabı silinmiş' },
};

/** Who a record names once their account is erased. */
export const ERASED_NAME = 'Silinmiş kullanıcı';

export const nameOr = (one: { name?: string } | undefined) => one?.name || ERASED_NAME;

/** Kuruş in lira: `960 TL`, `20,50 TL`. */
export function lira(kurus: number): string {
  const whole = kurus % 100 === 0;
  return `${(kurus / 100).toLocaleString('tr-TR', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  })} TL`;
}

export const yearName = (year: Pick<MembershipYear, 'label'>) => `${year.label} yılı`;

/**
 * A year not opened yet. One that would begin and end in the same calendar year (the one before it
 * was cut short) has no "2027–2028" to be called by.
 */
export const nextYearName = (label: string) =>
  label.includes('–') ? yearName({ label }) : 'Sonraki üyelik yılı';

/** Whether the person entered their own payment. */
export const recordedOwn = (row: Membership) =>
  Boolean(row.userId) && row.recordedBy?.id === row.userId;

/** core's refusal of a second record: the one the person has already. */
export type StandingRecord = {
  id: string;
  name: string;
  receivedOn: string;
  recordedBy: string;
};

export function standingRecord(error: unknown): StandingRecord | null {
  if (!(error instanceof ProblemError) || error.code !== 'membership_exists') return null;
  const row = (error.fields.membership ?? {}) as Partial<Membership>;
  return {
    id: row.id ?? '',
    name: row.name ?? '',
    receivedOn: row.receivedOn ?? '',
    recordedBy: nameOr(row.recordedBy),
  };
}

/** The account an address belongs to: the payment is recorded on it, not on the address. */
export function addressAccount(error: unknown): { id: string; name: string } | null {
  if (!(error instanceof ProblemError) || error.code !== 'membership_address_has_account') {
    return null;
  }
  const person = error.fields.person as { id?: string; name?: string } | undefined;
  return person?.id ? { id: person.id, name: person.name || 'Adsız hesap' } : null;
}

/** How long a record waits for its answer before the desk may ask for it again. */
export const ANSWER_WAIT_MS = 25_000;

/**
 * Whether a failed record leaves open if core has the payment. `retried`: an earlier try with the
 * same key is open too, and only a refusal core gives after looking for that key closes it.
 */
export function recordLeftOpen(error: unknown, retried: boolean): boolean {
  if (!(error instanceof ProblemError)) return true;
  if (retried) return ![400, 409, 422, 429].includes(error.status);
  // 408: a proxy gave up on a request core may still have
  if (error.status === 408) return true;
  return error.status >= 500 && error.code !== 'membership_unavailable';
}

/** The form's fields core names in `membership_invalid`. */
export type MembershipField =
  | 'person'
  | 'name'
  | 'email'
  | 'method'
  | 'receivedBy'
  | 'receivedOn'
  | 'seasonId';

const FIELD_REASONS: Record<string, Partial<Record<string, string>> & { any: string }> = {
  person: { any: 'Kişiyi yeniden seç.' },
  userId: { account: 'Bu hesap kapalı; üye yazılamaz.', any: 'Kişiyi yeniden seç.' },
  name: { too_long: 'Ad en çok 200 karakter olabilir.', any: 'Adı yaz.' },
  email: {
    required: 'E-postayı yaz.',
    ascii: 'Adreste Türkçe harf var. Düzeltip yeniden dene.',
    any: 'E-posta adresi geçersiz.',
  },
  method: { any: 'Ödemeyi seç.' },
  receivedBy: { account: 'Bu hesap kapalı; başka birini seç.', any: 'Parayı alanı yeniden seç.' },
  receivedOn: { any: 'Gün geçersiz.' },
  seasonId: { any: 'Yılı seç.' },
};

const CODES: Record<string, string> = {
  membership_year_not_started: 'Bu yıl daha başlamadı.',
  membership_year_not_set: 'Bu yıl açılmamış.',
  membership_unavailable: 'Şu an kaydedilemedi; hiçbir şey yazılmadı. Yeniden dene.',
  membership_record_limit: 'Bir günde en çok 300 kayıt yazabilirsin.',
  membership_not_unlinked: 'Kişi hesabını açmış; posta gerekmiyor.',
  membership_already_cancelled: 'Kayıt iptal edilmiş.',
  membership_mail_limit: 'Bu kişiye en çok üç posta gider; üçü de gönderildi.',
  membership_mail_too_soon: 'Son postadan 24 saat geçmedi. Yarın yeniden dene.',
  idempotency_conflict: 'Kaydedilemedi. Yeniden dene.',
};

/** Why core refused, in the panel's words, and the field it is about. */
export function membershipProblem(
  error: unknown,
  fallback: string,
): { message: string; field?: MembershipField } {
  if (error instanceof ProblemError && error.code) {
    if (error.code === 'membership_invalid') {
      const field = String(error.fields.field);
      const reasons = FIELD_REASONS[field];
      if (reasons) {
        return {
          message: reasons[String(error.fields.reason)] ?? reasons.any,
          field: field === 'userId' ? 'person' : (field as MembershipField),
        };
      }
    }
    if (error.code === 'membership_address_refused') {
      return { message: 'Kulüp adresi yazılamaz; kişinin kendi adresini yaz.', field: 'email' };
    }
    if (error.code === 'membership_received_outside_year') {
      return { message: 'Gün bu yılın içinde olmalı, bugünden sonra olamaz.', field: 'receivedOn' };
    }
    if (CODES[error.code]) return { message: CODES[error.code] };
  }
  return {
    message: coreProblemMessage(error, fallback, {
      403: 'Buna yetkin yok.',
      404: 'Kayıt bulunamadı. Sayfayı yenile.',
    }),
  };
}

/**
 * Why the mail did not go again. core has no such route while its membership mails are off, and
 * its 404 without a code of its own (problemFromResponse) may be that or a record that is gone.
 */
export const mailProblem = (error: unknown) =>
  error instanceof ProblemError && error.status === 404 && !error.code
    ? 'Posta gönderilemedi: kayıt yok ya da postalar kapalı.'
    : membershipProblem(error, 'Posta gönderilemedi. Yeniden dene.').message;

/** "03.10.2026 · işleyen: Elif Kaya", for a record that stands already. */
export const standingLine = (row: StandingRecord) =>
  [formatDay(row.receivedOn), `işleyen: ${row.recordedBy}`].filter(Boolean).join(' · ');

/** What a fee box holds, in kuruş: `20`, `20,50`. Null for what is no such amount. */
export function parseLira(text: string): number | null {
  const match = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(text.trim().replace(/\s*TL$/i, ''));
  if (!match) return null;
  const kurus = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return kurus > 0 ? kurus : null;
}

/** Kuruş as the fee box is typed in: `20`, `20,50`. */
export const liraText = (kurus: number) =>
  kurus % 100 === 0 ? String(kurus / 100) : (kurus / 100).toFixed(2).replace('.', ',');

const LONG_DAY = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** YYYY-MM-DD in words: "1 Eylül 2027". */
export const longDay = (day: string) => LONG_DAY.format(new Date(`${day}T00:00:00Z`));

/** YYYY-MM-DD as a sentence says when: "1 Eylül 2027'de". */
export function onDay(day: string): string {
  const [year] = day.split('-').map(Number);
  // A year is read by its last two digits, like a minute: 2027'de, 2026'da
  return `${longDay(day)}${locativeAfterTime(20, year % 100)}`;
}

function addDays(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

/**
 * What a year not opened yet is offered as: from the day after the last one, to the 31 August
 * after that, at the last one's fee. The first year has no first day to offer.
 */
export function suggestedYear(years: readonly MembershipYear[], today: string) {
  const last = years.reduce<MembershipYear | null>(
    (latest, year) => (latest && latest.endsOn > year.endsOn ? latest : year),
    null,
  );
  const startsOn = last ? addDays(last.endsOn, 1) : '';
  const from = startsOn > today ? startsOn : today;
  const august = `${from.slice(0, 4)}-08-31`;
  return {
    startsOn,
    endsOn: from <= august ? august : `${Number(from.slice(0, 4)) + 1}-08-31`,
    fee: last ? liraText(last.feeKurus) : '',
    note: last?.paymentNote ?? '',
  };
}

/**
 * Whether a year's days are mostly outside its season record, which is then likely the wrong one.
 * A record without days is read by its name: "2026-2027".
 */
export function outsideSeason(
  season: Pick<Season, 'name' | 'startDate' | 'endDate'>,
  { startsOn, endsOn }: { startsOn: string; endsOn: string },
): boolean {
  const [, first, second] = /(\d{4})\D+(\d{4})/.exec(season.name) ?? [];
  const dayOf = (at: string | undefined, named: string | undefined) =>
    at ? todayInTurkey(new Date(at)) : named;
  const from = dayOf(season.startDate, first && `${first}-09-01`);
  const to = dayOf(season.endDate, second && `${second}-08-31`);
  if (!startsOn || !endsOn || !from || !to) return false;
  const shared =
    Date.parse(endsOn < to ? endsOn : to) - Date.parse(startsOn > from ? startsOn : from);
  return shared * 2 < Date.parse(endsOn) - Date.parse(startsOn);
}

/** How long before a year ends the next one is asked for. */
const REMIND_DAYS = 30;

/** "2027–2028 yılı" while the current year is about to end and no year follows it; else null. */
export function missingNextYear(years: readonly MembershipYear[], today: string): string | null {
  const current = years.find((year) => year.state === 'current');
  if (!current || addDays(today, REMIND_DAYS) < current.endsOn) return null;
  if (years.some((year) => year.startsOn > current.endsOn)) return null;
  const next = suggestedYear(years, today);
  const [from, to] = [next.startsOn.slice(0, 4), next.endsOn.slice(0, 4)];
  return nextYearName(from === to ? from : `${from}–${to}`);
}

/** The fields of a year's settings, as core names them. */
export type YearField = 'startsOn' | 'endsOn' | 'feeKurus' | 'paymentNote';

const YEAR_REASONS: Record<YearField, Partial<Record<string, string>> & { any: string }> = {
  startsOn: { any: 'İlk günü yaz.' },
  endsOn: { range: 'Son gün ilk günden önce olamaz.', any: 'Son günü yaz.' },
  feeKurus: { any: 'Ücreti 20 ya da 20,50 gibi yaz.' },
  paymentNote: { too_long: 'En çok 300 karakter yaz.', any: 'Metinde yazılamayan karakter var.' },
};

/** Why core did not take a year's settings, and the field it is about. */
export function yearProblem(error: unknown): { message: string; field?: YearField } {
  if (!(error instanceof ProblemError)) {
    return { message: 'Yanıt gelmedi. Yeniden dene.' };
  }
  if (error.code === 'membership_invalid') {
    const field = String(error.fields.field) as YearField;
    const reasons = YEAR_REASONS[field];
    if (reasons) return { field, message: reasons[String(error.fields.reason)] ?? reasons.any };
  }
  if (error.code === 'membership_year_closed') {
    return { field: 'endsOn', message: 'Son gün bugünden önce olamaz; biten yıl değişmez.' };
  }
  if (error.code === 'membership_year_has_payments') {
    return { field: 'startsOn', message: 'Bu yılda kayıt var; ilk gün ileri alınamaz.' };
  }
  if (error.code === 'membership_year_overlap') {
    return { field: 'startsOn', message: 'Bu günler başka bir yılla çakışıyor.' };
  }
  return {
    message: coreProblemMessage(error, 'Kaydedilemedi. Yeniden dene.', {
      403: 'Buna yetkin yok.',
      404: 'Yıl kaydı bulunamadı. Sayfayı yenile.',
    }),
  };
}

export const feeProblem = { field: 'feeKurus' as const, message: YEAR_REASONS.feeKurus.any };
