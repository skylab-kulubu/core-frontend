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
 * Whether core takes no invitation of this Group from the reader: the switch is off (404), it is
 * no Team (400), or they may not change its members, as on a protected Team (403).
 */
export function invitationsOff(error: unknown): boolean {
  return error instanceof ProblemError && [400, 403, 404].includes(error.status);
}

/** Why an invitation was not sent, sent again or taken back, in Turkish. */
export function invitationProblem(error: unknown, fallback: string): string {
  return teamStructureMessage(error, fallback, {
    404: 'Davet bulunamadı; listeyi yenile.',
  });
}
