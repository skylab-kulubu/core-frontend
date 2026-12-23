'use client';

import { GroupOverview } from '@/components/identity/group/GroupOverview';
import { MemberOverview } from '@/components/workspace/MemberOverview';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';

/**
 * A Team's overview under Ekibim: the Group's own for whom leads it; for anyone else in its
 * workspace (a member, a Sub-team's Leader, DK) their own summary.
 */
export default function MyTeamPage() {
  const workspace = useTeamWorkspace();
  if (workspace && !workspace.groupPages) return <MemberOverview />;
  return <GroupOverview />;
}
