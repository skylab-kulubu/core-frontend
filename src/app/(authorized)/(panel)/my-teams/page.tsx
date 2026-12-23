'use client';

import { Card } from '@skylab-kulubu/skylcn-ui';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { PageHeader } from '@/components/layout/PageHeader';
import type { ManagedGroup } from '@/lib/api/identity';
import type { WorkspaceTeam } from '@/lib/api/workspaces';
import { useCapabilities } from '@/lib/capabilities-context';
import { CLUB_OVERVIEW_HREF } from '@/lib/club-overview';
import { flattenManagedGroups, useManagedGroups } from '@/lib/managed-groups';
import { teamName } from '@/lib/sub-teams';
import {
  ROLE_LABELS,
  readsClubOverview,
  workspaceTeamName,
  workspaceTeams,
} from '@/lib/team-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

function TeamCard({ team, depth, role }: { team: ManagedGroup; depth: number; role?: string }) {
  const facts = [
    `${team.memberCount ?? 0} üye`,
    `${team.leaderCount ?? 0} lider`,
    team.children?.length ? `${team.children.length} alt ekip` : null,
  ].filter(Boolean);
  return (
    <Card className="p-0">
      <Link
        href={`/my-teams/${encodeURIComponent(team.id)}`}
        className="hover:bg-background flex items-center gap-3 rounded-[inherit] p-4"
      >
        <span className="min-w-0 flex-1 space-y-1">
          <span className="text-foreground-strong block truncate text-sm font-semibold">
            {teamName(team)}
          </span>
          <span className={`text-subtle-foreground block truncate ${TEXT_SECONDARY}`}>
            {depth > 0 ? `${team.path.split('/').slice(-2, -1)[0]} altında · ` : ''}
            {facts.join(' · ')}
          </span>
        </span>
        {role ? <StatusChip kind="member" label={role} className="shrink-0" /> : null}
        {team.leaderCount === 0 ? (
          <span className={`text-warning shrink-0 ${TEXT_SECONDARY}`}>Lider yok</span>
        ) : null}
        <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
      </Link>
    </Card>
  );
}

/** A Team the reader is in but does not lead: its workspace, with their role there. */
function WorkspaceCard({ team }: { team: WorkspaceTeam }) {
  const area = team.path.split('/').filter(Boolean).slice(-2, -1)[0];
  return (
    <Card className="p-0">
      <Link
        href={`/my-teams/${encodeURIComponent(team.id)}`}
        className="hover:bg-background flex items-center gap-3 rounded-[inherit] p-4"
      >
        <span className="min-w-0 flex-1 space-y-1">
          <span className="text-foreground-strong block truncate text-sm font-semibold">
            {workspaceTeamName(team)}
          </span>
          {area ? (
            <span className={`text-subtle-foreground block truncate ${TEXT_SECONDARY}`}>
              {area}
            </span>
          ) : null}
        </span>
        <StatusChip kind="member" label={ROLE_LABELS[team.role]} className="shrink-0" />
        <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
      </Link>
    </Card>
  );
}

/**
 * Ekibim: the Teams the reader leads (core's managed tree, ekip-yetkileri ticket 08) and,
 * with the Team workspace on, the Teams they are in (core's capabilities, with their role).
 * Someone with one Team goes straight to its page; with several they pick one from the cards,
 * the Teams below the led ones included.
 */
export default function MyTeamsPage() {
  const managed = useManagedGroups();
  const capabilities = useCapabilities();
  const router = useRouter();
  const workspaces = workspaceTeams(capabilities);
  const workspaceOn =
    capabilities.status === 'ready' && (capabilities.data.workspace?.mode ?? 'off') !== 'off';
  const roleOf = new Map(workspaces.map((team) => [team.id, team.role]));
  const led = managed.status === 'ready' ? managed.groups : [];
  const ledIds = new Set(flattenManagedGroups(led).map((row) => row.group.id));
  const others = workspaces.filter((team) => !ledIds.has(team.id));
  const only =
    managed.status === 'ready' && led.length + others.length === 1
      ? (led[0]?.id ?? others[0]?.id)
      : undefined;

  // Ekibim is not in the menu of whoever reads the club from above: a Team's trail leads here,
  // and on to the board it was opened from
  const toBoard =
    managed.status === 'ready' && !led.length && !others.length && readsClubOverview(capabilities);

  useEffect(() => {
    if (toBoard) router.replace(CLUB_OVERVIEW_HREF);
  }, [toBoard, router]);

  useEffect(() => {
    if (only) router.replace(`/my-teams/${encodeURIComponent(only)}`);
  }, [only, router]);

  if (managed.status === 'loading' || capabilities.status === 'loading' || only || toBoard) {
    return <PageSkeleton />;
  }
  const rows = flattenManagedGroups(led);

  return (
    <div className="space-y-4">
      <PageHeader title="Ekibim" />
      {managed.status === 'failed' && !others.length ? (
        <EmptyState kind="failed" title="Ekipler yüklenemedi" onRetry={managed.reload} />
      ) : rows.length === 0 && others.length === 0 ? (
        <EmptyState kind="first-use" title={workspaceOn ? 'Ekibin yok' : 'Yönettiğin ekip yok'} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {rows.map(({ group, depth }) => {
            const role = roleOf.get(group.id);
            return (
              <TeamCard
                key={group.id}
                team={group}
                depth={depth}
                role={role ? ROLE_LABELS[role] : undefined}
              />
            );
          })}
          {others.map((team) => (
            <WorkspaceCard key={team.id} team={team} />
          ))}
        </div>
      )}
    </div>
  );
}
