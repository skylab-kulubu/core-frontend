import { ProblemError } from '@/lib/api/core';
import type { InvitationStatus, TeamInvitation } from '@/lib/api/team-invitations';
import type { StatusChipKind } from '@/lib/status-chip';
import { teamStructureMessage } from '@/lib/sub-teams';

const STATUS: Record<InvitationStatus, { label: string; kind: StatusChipKind }> = {
  pending: { label: 'Bekliyor', kind: 'pending' },
  accepted: { label: 'Kabul edildi', kind: 'active' },
  declined: { label: 'Reddedildi', kind: 'neutral' },
  expired: { label: 'Süresi doldu', kind: 'neutral' },
  revoked: { label: 'Geri çekildi', kind: 'neutral' },
  void: { label: 'Geçersiz', kind: 'neutral' },
};

export function invitationStatus(status: InvitationStatus): {
  label: string;
  kind: StatusChipKind;
} {
  return STATUS[status] ?? { label: status, kind: 'neutral' };
}

/** The address as core shows it, or what stands for it once core let go of it. */
export function invitationName({ email }: Pick<TeamInvitation, 'email'>): string {
  return email || 'Adres silindi';
}

/** Where a waiting invitation's mail is, when it is not with the person yet. */
export function invitationMailNote({
  status,
  mail,
}: Pick<TeamInvitation, 'status' | 'mail'>): string | undefined {
  if (status !== 'pending') return undefined;
  if (mail === 'queued') return 'Posta sırada';
  return mail === 'not_sent' ? 'Posta gönderilemedi' : undefined;
}

/** Whether the text reads as a whole address, not a name being searched. */
export function looksLikeAddress(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());
}

/**
 * Whether a first read that failed is one of core's invitations at all. Anything else may come
 * from a core whose switch is off (404), a Group that is no Team (400) or one whose members the
 * reader may not change (403), or say nothing about it (a bare 5xx): no command is drawn on it.
 * core looks at a Group's protection only once its switch is on.
 */
export function invitationsOn(error: unknown): boolean {
  return (
    error instanceof ProblemError &&
    error.status >= 500 &&
    (error.code === 'protection_unverified' || (error.code?.startsWith('invitation_') ?? false))
  );
}

/** Whether a failed read says nothing about core's invitations, so another may tell. */
export function invitationsUnknown(error: unknown): boolean {
  return !(error instanceof ProblemError) || (error.status >= 500 && !error.code);
}

/** Why the waiting invitation was not sent again or taken back, in Turkish. */
export function invitationProblem(
  error: unknown,
  fallback: string,
  notFound = 'Davet bulunamadı; listeyi yenile.',
): string {
  return teamStructureMessage(error, fallback, { 404: notFound });
}
