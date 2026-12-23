import { useCallback, useEffect, useState } from 'react';
import { teamInvitationsApi, type TeamInvitation } from '@/lib/api/team-invitations';
import { invitationProblem, invitationsOff } from '@/lib/team-invitations';

export type TeamInvitationsState =
  /** Not read yet, or core takes no invitation here: nothing about them is drawn. */
  | { status: 'off' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; rows: TeamInvitation[] };

const OFF: TeamInvitationsState = { status: 'off' };

/** The Team's e-mail invitations, for whoever may change its members (`wanted`). */
export function useTeamInvitations(
  groupId: string,
  wanted: boolean,
): { invitations: TeamInvitationsState; reload: () => Promise<void> } {
  const [read, setRead] = useState<{ groupId: string; state: TeamInvitationsState } | null>(null);

  const reload = useCallback(async () => {
    let state: TeamInvitationsState;
    try {
      state = { status: 'ready', rows: (await teamInvitationsApi.list(groupId)) ?? [] };
    } catch (error) {
      state = invitationsOff(error)
        ? OFF
        : { status: 'failed', message: invitationProblem(error, 'Davetler yüklenemedi') };
    }
    setRead({ groupId, state });
  }, [groupId]);

  useEffect(() => {
    if (wanted) void reload();
  }, [wanted, reload]);

  return { invitations: wanted && read?.groupId === groupId ? read.state : OFF, reload };
}
