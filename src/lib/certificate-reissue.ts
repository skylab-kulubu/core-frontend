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

/** What to say after the name when nothing was asked for. */
export const GIVEN_ALREADY: Record<Exclude<ReissueOutcome, 'queued'>, string> = {
  waiting: 'yeni sertifikası zaten hazırlanıyor',
  issued: 'yeni sertifikası zaten verildi',
};
