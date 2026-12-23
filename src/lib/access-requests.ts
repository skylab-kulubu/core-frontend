import type { AccessDecision, AccessRequest } from '@/lib/api/access-requests';
import { ProblemError } from '@/lib/api/core';
import { nameList } from '@/lib/ask-each';
import type { CapabilitiesState } from '@/lib/capabilities-context';
import { istanbulDay, termDaysLeft } from '@/lib/management-terms';
import { formatDay } from '@/lib/subject-requests';
import { teamStructureMessage } from '@/lib/sub-teams';

/** Where the requests are decided; core's mails open it. */
export const ACCESS_REQUESTS_HREF = '/my-teams/requests';

/** How many requests the reader may decide; `undefined` while core's access requests are off. */
export function pendingRequestCount(state: CapabilitiesState): number | undefined {
  return state.status === 'ready' ? state.data.pendingAccessRequests : undefined;
}

/**
 * Whether the menu shows the requests: they are on, and the reader reads every Group (YK, DK) or
 * leads a Team. Anyone else would be listed none.
 */
export function showsAccessRequests(state: CapabilitiesState): boolean {
  if (state.status !== 'ready' || state.data.pendingAccessRequests === undefined) return false;
  return state.data.can?.['group.read'] === true || (state.data.managedTeams?.length ?? 0) > 0;
}

export function requesterName({ requester }: Pick<AccessRequest, 'requester'>): string {
  return requester.name.trim() || requester.email;
}

/** One person may ask for several Teams, so a row is named with its Team. */
export function requestName(row: AccessRequest): string {
  return `${requesterName(row)}, ${row.teamName}`;
}

/** The day it came, in Istanbul: 23.12.2026. */
export function requestDay(createdAt: string): string {
  return formatDay(istanbulDay(createdAt));
}

/** "12 gün kaldı"; on its last day "Son gün". */
export function requestTimeLeft(expiresAt: string, today: string): string {
  const left = termDaysLeft(expiresAt, today) ?? 0;
  return left > 0 ? `${left} gün kaldı` : 'Son gün';
}

/** The question before a decision: who, which Team, and what follows. */
export function decisionQuestion(
  rows: readonly AccessRequest[],
  decision: AccessDecision,
): { title: string; description: string } {
  const one = rows.length === 1 ? rows[0]! : null;
  const names = one ? '' : `${nameList(rows.map(requesterName))}.`;
  if (decision === 'deny') {
    return {
      title: one
        ? `${requesterName(one)} için ${one.teamName} talebi reddedilsin mi?`
        : `${rows.length} talep reddedilsin mi?`,
      description: [
        names,
        one
          ? 'Kişi bu ekip için 30 gün yeniden talep açamaz. Karar ona e-postayla bildirilir.'
          : 'Kişiler aynı ekip için 30 gün yeniden talep açamaz. Karar onlara e-postayla bildirilir.',
      ]
        .filter(Boolean)
        .join(' '),
    };
  }
  const unverified = rows.filter((row) => !row.requester.ytuLinked).length;
  return {
    title: one
      ? `${requesterName(one)} ${one.teamName} ekibine eklensin mi?`
      : `${rows.length} talep onaylansın mı?`,
    description: [
      names,
      unverified === 0
        ? ''
        : one
          ? 'Kişinin hesabı YTÜ ile doğrulanmamış.'
          : `${unverified} kişinin hesabı YTÜ ile doğrulanmamış.`,
      one
        ? 'Bu ona e-postayla bildirilir.'
        : 'Herkes istediği ekibe eklenir. Bu onlara e-postayla bildirilir.',
    ]
      .filter(Boolean)
      .join(' '),
  };
}

/** Whether core answered that the access requests are off. */
export function accessRequestsOff(error: unknown): boolean {
  return error instanceof ProblemError && error.status === 404;
}

/** Whether a refusal says the request waits no more: decided, void or gone meanwhile. */
export function requestIsOver(error: unknown): boolean {
  return (
    error instanceof ProblemError &&
    (error.status === 404 ||
      error.code === 'access_request_closed' ||
      error.code === 'access_request_void')
  );
}

/** Why core did not take a decision, in Turkish. */
export function decisionProblem(error: unknown): string {
  return teamStructureMessage(error, 'Karar kaydedilemedi.', {
    403: 'Bu ekibin taleplerine karar veremezsin.',
    404: 'Talep artık yok.',
  });
}
