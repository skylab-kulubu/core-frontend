import { ProblemError } from '@/lib/api/core';
import type {
  Membership,
  MembershipMethod,
  MembershipState,
  MembershipYear,
} from '@/lib/api/memberships';
import { coreProblemMessage } from '@/lib/core-problems';
import type { StatusChipKind } from '@/lib/status-chip';
import { formatDay } from '@/lib/subject-requests';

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
