import { useCallback, useEffect, useState } from 'react';
import { teamInvitationsApi, type TeamInvitation } from '@/lib/api/team-invitations';
import { invitationProblem, invitationsOn, invitationsUnknown } from '@/lib/team-invitations';

export type TeamInvitationsState =
  /**
   * Not read yet, or core takes no invitation here: nothing about them is drawn. `unknown`: the
   * read failed without telling which.
   */
  | { status: 'off'; unknown?: boolean }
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
    let rows: TeamInvitation[];
    try {
      rows = (await teamInvitationsApi.list(groupId)) ?? [];
    } catch (error) {
      const message = invitationProblem(error, 'Davetler yüklenemedi', 'Davetler kapalı.');
      // Once shown, the list stays and says why: a refusal may still be read over it
      setRead((shown) => ({
        groupId,
        state:
          invitationsOn(error) || (shown?.groupId === groupId && shown.state.status !== 'off')
            ? { status: 'failed', message }
            : { status: 'off', unknown: invitationsUnknown(error) },
      }));
      return;
    }
    setRead({ groupId, state: { status: 'ready', rows } });
  }, [groupId]);

  useEffect(() => {
    if (wanted) void reload();
  }, [wanted, reload]);

  return { invitations: wanted && read?.groupId === groupId ? read.state : OFF, reload };
}
