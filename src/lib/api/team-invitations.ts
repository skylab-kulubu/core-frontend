import { coreFetch } from './core';

export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'expired' | 'revoked' | 'void';

/** One e-mail invitation of a Team, as whoever may change its members reads it. */
export type TeamInvitation = {
  id: string;
  /** Masked (a***@example.com); core lets go of the address once the invitation is finished. */
  email?: string;
  status: InvitationStatus;
  /** Empty for an account that is no longer active. */
  inviterName: string;
  createdAt: string;
  /** The end of its last day in Istanbul. */
  expiresAt: string;
  finishedAt?: string;
  mail: 'queued' | 'sent' | 'not_sent';
  /** The mail may be sent again now: once a day, twice in all. */
  canResend: boolean;
};

/** The same whether or not the address has an account. */
export type InvitationReceipt = { id: string; status: InvitationStatus; expiresAt: string };

const one = (id: string) => `/v1/invitations/${encodeURIComponent(id)}`;

/**
 * core serves these only with TEAM_INVITATIONS on (404 otherwise), to whoever may change the
 * Team's members; a Privileged reader (DK) is answered 403.
 */
export const teamInvitationsApi = {
  /** The waiting ones and those finished in the last 90 days, newest first. */
  list: (groupId: string) =>
    coreFetch<TeamInvitation[]>(`/v1/groups/${encodeURIComponent(groupId)}/invitations`),
  /** The same address again answers the invitation that waits; no second mail goes. */
  create: (groupId: string, email: string) =>
    coreFetch<InvitationReceipt>(`/v1/groups/${encodeURIComponent(groupId)}/invitations`, {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resend: (id: string) => coreFetch<InvitationReceipt>(`${one(id)}/resend`, { method: 'POST' }),
  revoke: (id: string) => coreFetch<void>(one(id), { method: 'DELETE' }),
};
