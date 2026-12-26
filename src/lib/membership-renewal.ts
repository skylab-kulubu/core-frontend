import { ProblemError } from '@/lib/api/core';
import type { RenewalMail, RenewalSending } from '@/lib/api/memberships';
import { lira, longDay, onDay, yearName } from '@/lib/club-membership';
import { coreProblemMessage } from '@/lib/core-problems';
import { todayInTurkey } from '@/lib/subject-requests';

const dayOf = (sentAt: string) => todayInTurkey(new Date(sentAt));

/** The day of a sending: "3 Eylül 2027". */
export const sentOn = (sentAt: string) => longDay(dayOf(sentAt));

/** "3 Eylül 2027'de 120 kişiye gönderildi." */
export const lastSentLine = (last: RenewalSending) =>
  `${onDay(dayOf(last.sentAt))} ${last.people} kişiye gönderildi.`;

/** Who is left out, a figure each; those with nobody are not named. */
export const skippedFigures = ({ skipped }: RenewalMail) =>
  [
    { key: 'renewed', label: 'Yenileyen', value: skipped.renewed },
    { key: 'optedOut', label: 'Duyuruları kapatan', value: skipped.optedOut },
    { key: 'waiting', label: 'Postası sırada olan', value: skipped.waiting },
    { key: 'unreachable', label: 'Ulaşılamayan', value: skipped.unreachable },
  ].filter((figure) => figure.value > 0);

function whyNobody(mail: RenewalMail): string {
  const { renewed, optedOut, waiting, unreachable } = mail.skipped;
  const previous = yearName(mail.previousYear);
  if (waiting) return 'Son gönderimin postaları hâlâ sırada.';
  if (optedOut || unreachable) {
    return `${previous} üyelerinden posta gidebilecek kimse kalmadı.`;
  }
  return renewed ? `${previous}nın bütün üyeleri yeniledi.` : `${previous}nın üyesi yok.`;
}

/** The question the preview asks, or why there is none to ask. */
export function renewalQuestion(mail: RenewalMail) {
  if (!mail.recipients) {
    return {
      title: 'Yenileme postası gidecek kimse yok',
      description: whyNobody(mail),
      blocked: true,
    };
  }
  const without = mail.withoutAccount ? `, hesabını açmamış ${mail.withoutAccount} üye dahil` : '';
  return {
    title: `${mail.recipients} kişiye yenileme postası gönderilsin mi?`,
    description: `${yearName(mail.previousYear)}nda üye olup ${yearName(mail.year)} için yenilemeyenler${without}.`,
    blocked: false,
  };
}

/**
 * The mail as it is read. Its words are SkyNotify's template `club.membership-renewal`
 * (skynotify-frontend emails/club-membership-renewal.tsx), which core does not send: a change
 * there is made here too.
 */
export function renewalMail({ year, previousYear }: RenewalMail) {
  return {
    subject: `${year.label} SKY LAB üyeliğini yenile`,
    opening: `${year.label} üyelik yılı başladı. Üyeliğin, bu yılın ücretini ödeyince yenilenir.`,
    fee: `Ücret: ${lira(year.feeKurus)}`,
    /** The year's "Nasıl ödenir"; without it the mail has no such part. */
    payment: year.paymentNote || undefined,
    closing: 'Bu yılın ücretini ödediysen bu e-postayı dikkate alma.',
    reason: `Bu e-postayı ${previousYear.label} yılı SKY LAB üyesi olduğun için alıyorsun.`,
    unsubscribe: 'Abonelikten çık',
  };
}

const code = (error: unknown) => (error instanceof ProblemError ? error.code : undefined);

const CLOSED_CODES: Readonly<Record<string, string>> = {
  membership_renewal_no_year: 'Bu yılın üyeliği açılmamış.',
  membership_renewal_no_previous_year: 'Önceki yıl yok.',
};

/** core has no such mail for this person now: it is off, not theirs to send, or has no year. */
export const renewalClosed = (error: unknown) =>
  error instanceof ProblemError &&
  ([403, 404].includes(error.status) || Boolean(CLOSED_CODES[error.code ?? '']));

/** What the preview counted is no longer so. */
export const renewalMoved = (error: unknown) =>
  code(error) === 'membership_renewal_already_sent' ||
  code(error) === 'membership_renewal_no_recipients';

const WHEN = new Intl.DateTimeFormat('tr-TR', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Europe/Istanbul',
});

/** Nobody can say whether core took it: no answer, or one that names no reason of core's. */
const leftOpen = (error: unknown) =>
  !(error instanceof ProblemError) || error.status === 408 || (error.status >= 500 && !error.code);

/** Why it was not sent, in the panel's words. */
export function renewalProblem(error: unknown): string {
  if (leftOpen(error)) {
    // The same key goes with the next try
    return 'Yanıt gelmedi; posta gönderilmiş olabilir. Yeniden dene, ikinci kez gönderilmez.';
  }
  const problem = error as ProblemError;
  if (problem.code === 'membership_renewal_already_sent') {
    const last = problem.fields.lastSent as RenewalSending | undefined;
    const when = last
      ? `: ${sentOn(last.sentAt)} ${WHEN.format(new Date(last.sentAt))}, ${last.people} kişi`
      : '';
    return `Gönderilmedi. Bu pencere açıkken bir gönderim yapıldı${when}.`;
  }
  if (problem.code === 'membership_renewal_no_recipients') return 'Gidecek kimse kalmadı.';
  if (problem.code && CLOSED_CODES[problem.code]) return CLOSED_CODES[problem.code];
  if (problem.status >= 500) return 'Şu an gönderilemedi. Yeniden dene.';
  return coreProblemMessage(error, 'Gönderilemedi. Yeniden dene.', {
    403: 'Buna yetkin yok.',
    404: 'Yenileme postası kapalı.',
  });
}
