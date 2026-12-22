'use client';

import { GroupOverview } from '@/components/identity/group/GroupOverview';
import { MemberOverview } from '@/components/workspace/MemberOverview';
import { TeamBoard } from '@/components/workspace/TeamBoard';
import { WorkspaceSummaryNotice, useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { readsWholeReport } from '@/lib/team-report';

/**
 * A Team's overview under Ekibim: the Team's board for whom reads its report, over the Group's
 * facts for whom leads it; a member's own summary, with their Sub-team's board under it for a
 * Sub-team's Leader. Without a workspace, the Group's overview as before.
 */
export default function MyTeamPage() {
  const workspace = useTeamWorkspace();
  if (!workspace) return <GroupOverview />;
  const role = workspace.summary?.role ?? workspace.team.role;
  const whole = readsWholeReport(role);
  if (!whole && role !== 'subteam_leader') {
    return workspace.groupPages ? <GroupOverview /> : <MemberOverview />;
  }
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <WorkspaceSummaryNotice workspace={workspace} />
      {whole ? null : <MemberOverview />}
      <TeamBoard workspace={workspace} />
      {workspace.groupPages ? <GroupOverview figures={false} /> : null}
    </div>
  );
}
