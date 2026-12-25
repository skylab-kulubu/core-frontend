'use client';

import { useState } from 'react';
import { GroupOverview } from '@/components/identity/group/GroupOverview';
import { MemberOverview } from '@/components/workspace/MemberOverview';
import { TeamBoard } from '@/components/workspace/TeamBoard';
import { TeamNotices } from '@/components/workspace/TeamNotices';
import { WorkspaceSummaryNotice, useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { readsWholeReport } from '@/lib/team-report';

/**
 * A Team's overview under Ekibim: the Team's board for whom reads its report, over the Group's
 * facts for whom leads it. Anyone else in the workspace has their own summary first, with the
 * board under it for a Sub-team's Leader, Privileged and DK; who reads the Team from above has
 * the board alone. Without a workspace, or with a core
 * that has no report yet, the overviews as they were before the board. The Team's notices are
 * over all of it: their notification opens this page.
 */
export default function MyTeamPage() {
  const workspace = useTeamWorkspace();
  // The Team whose report core does not know (404)
  const [withoutReport, setWithoutReport] = useState<string | null>(null);
  if (!workspace) return <GroupOverview />;
  const role = workspace.summary?.role ?? workspace.team.role;
  const board =
    (readsWholeReport(role) || role === 'subteam_leader') && withoutReport !== workspace.teamId;
  const own =
    !workspace.groupPages && !workspace.outside && (workspace.team.role !== 'leader' || !board);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {board ? <WorkspaceSummaryNotice workspace={workspace} /> : null}
      <TeamNotices key={`notices-${workspace.teamId}`} workspace={workspace} />
      {own ? <MemberOverview /> : null}
      {board ? (
        <TeamBoard
          key={workspace.teamId}
          workspace={workspace}
          onMissing={() => setWithoutReport(workspace.teamId)}
        />
      ) : null}
      {workspace.groupPages ? <GroupOverview figures={!board} /> : null}
    </div>
  );
}
