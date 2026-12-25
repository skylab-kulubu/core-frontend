/** What the strip over the pages says to a team member who has not paid this year's fee. */
export type MembershipReminder = {
  /** "2026–2027" */
  label: string;
  feeKurus: number;
  /** How to pay, in the club's own words; empty when it wrote nothing. */
  note: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * core's own-membership answer (GET /v1/users/me/membership, docs/club-membership.md) as a
 * reminder, or null for no reminder. Telling someone who paid that they are no member is the
 * worst mistake here, so an answer that is not the documented one, or that contradicts itself,
 * says nothing.
 */
export function reminderFrom(answer: unknown): MembershipReminder | null {
  if (!isRecord(answer) || answer.status !== 'not_member' || answer.reminder !== true) return null;
  const { year, payment } = answer;
  if (!isRecord(year) || (payment !== undefined && payment !== null)) return null;
  const { label, feeKurus, paymentNote = '' } = year;
  if (typeof label !== 'string' || !label.trim()) return null;
  if (typeof feeKurus !== 'number' || !Number.isSafeInteger(feeKurus) || feeKurus <= 0) return null;
  if (typeof paymentNote !== 'string') return null;
  return { label, feeKurus, note: paymentNote.trim() };
}
