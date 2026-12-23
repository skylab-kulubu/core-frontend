import { certificatesApi } from '@/lib/api/certificates';
import { ProblemError } from '@/lib/api/core';

/** `queued`: asked for now. The others: somebody, or a request whose answer was lost, did before. */
export type ReissueOutcome = 'queued' | 'waiting' | 'issued';

/**
 * Asks for a new certificate in the place of the one shown. core takes it only while that one is
 * the last, so a request made twice, or by two people, issues and mails once: its refusals then
 * say what the reader wanted is done.
 */
export async function giveAnew(serial: string): Promise<ReissueOutcome> {
  try {
    await certificatesApi.reissue(serial);
    return 'queued';
  } catch (err) {
    if (err instanceof ProblemError && err.status === 409) {
      if (err.code === 'certificate_replaced') return 'issued';
      if (!err.code) return 'waiting';
    }
    throw err;
  }
}

/**
 * What to say after the name when nothing was asked for. core does not say whether the later one
 * still stands: it may be revoked by now.
 */
export const GIVEN_ALREADY: Record<Exclude<ReissueOutcome, 'queued'>, string> = {
  waiting: 'yeni sertifikası zaten hazırlanıyor',
  issued: 'daha yeni bir sertifikası var, listeye bak',
};

/** The serials of each Ticket's last certificate: the only one core gives anew. */
export function lastOfTickets(
  all: readonly { serial: string; ticketId: string; issuedAt: string }[],
): Set<string> {
  const last = new Map<string, number>();
  for (const { ticketId, issuedAt } of all)
    last.set(ticketId, Math.max(last.get(ticketId) ?? -Infinity, Date.parse(issuedAt)));
  return new Set(
    all.filter((one) => Date.parse(one.issuedAt) === last.get(one.ticketId)).map((o) => o.serial),
  );
}
