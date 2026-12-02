'use client';

import { useParams, usePathname } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ObjectPage, ObjectPageHeader } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { Forbidden } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { GroupWorkspace } from '@/components/identity/group/GroupWorkspace';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import { workspacesApi, type WorkspaceSummary, type WorkspaceTeam } from '@/lib/api/workspaces';
import { useCapabilities } from '@/lib/capabilities-context';
import type { WorkspacePage } from '@/lib/group-page';
import { ROLE_LABELS, meetingsHref, workspaceTeamName, workspaceTeams } from '@/lib/team-workspace';

export type TeamWorkspaceValue = {
  teamId: string;
  /** The Team as core's capabilities name it, with the reader's role. */
  team: WorkspaceTeam;
  /** core's GET /v1/workspaces/{id}: role, decisions, Sub-teams, settings; null until read. */
  summary: WorkspaceSummary | null;
  summaryFailed: boolean;
  /** The Group's own pages (Üyeler, Ayarlar, …) are there: the reader leads the Team. */
  groupPages: boolean;
  reload: () => void;
};

const TeamWorkspaceContext = createContext<TeamWorkspaceValue | null>(null);

/** The Team workspace of the open Team page; null for a Team without one (or the switch off). */
export function useTeamWorkspace(): TeamWorkspaceValue | null {
  return useContext(TeamWorkspaceContext);
}

/** The workspace's pages for now (Görevler, Oylamalar, … come with their own tickets). */
export function workspacePages(teamId: string): WorkspacePage[] {
  return [{ href: meetingsHref(teamId), label: 'Toplantılar' }];
}

/**
 * A Team's page under Ekibim. Without a Team workspace (TEAM_WORKSPACE off, or not this
 * Team) it is the Group's pages as before. With one, a Leader keeps the Group's pages and
 * finds Toplantılar after the overview; anyone else in the Team (a member, a Sub-team's
 * Leader, DK) gets the workspace alone: its overview and Toplantılar.
 */
export function TeamWorkspaceLayout({ children }: { children: ReactNode }) {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params.id);
  const capabilities = useCapabilities();
  const team = workspaceTeams(capabilities).find((row) => row.id === id);
  const leads =
    capabilities.status === 'ready' &&
    (capabilities.data.managedTeams ?? []).some((row) => row.id === id);

  const [summary, setSummary] = useState<WorkspaceSummary | null>(null);
  const [summaryFailed, setSummaryFailed] = useState(false);
  const [round, setRound] = useState(0);
  const hasTeam = Boolean(team);

  useEffect(() => {
    if (!hasTeam) return;
    let live = true;
    workspacesApi
      .summary(id)
      .then((answer) => {
        if (!live) return;
        setSummary(answer);
        setSummaryFailed(false);
      })
      .catch(() => live && setSummaryFailed(true));
    return () => {
      live = false;
    };
  }, [hasTeam, id, round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  const value = useMemo<TeamWorkspaceValue | null>(
    () => (team ? { teamId: id, team, summary, summaryFailed, groupPages: leads, reload } : null),
    [id, team, summary, summaryFailed, leads, reload],
  );

  if (capabilities.status === 'loading') return <PageSkeleton variant="workspace" />;
  if (!value) return <GroupWorkspace>{children}</GroupWorkspace>;
  return (
    <TeamWorkspaceContext.Provider value={value}>
      {leads ? (
        <GroupWorkspace work={workspacePages(id)}>{children}</GroupWorkspace>
      ) : (
        <WorkspaceFrame value={value}>{children}</WorkspaceFrame>
      )}
    </TeamWorkspaceContext.Provider>
  );
}

/** The workspace of someone who does not lead the Team: its band and its own menu. */
function WorkspaceFrame({ value, children }: { value: TeamWorkspaceValue; children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const { team, teamId } = value;
  const base = `/my-teams/${encodeURIComponent(teamId)}`;
  const pages = workspacePages(teamId);
  const open = pages.find((page) => pathname === page.href || pathname.startsWith(`${page.href}/`));
  const overview = pathname === base || pathname === `/my-teams/${teamId}`;
  // A workspace page's own list (Toplantılar) fits the screen, as the Group's Üyeler does
  const oneList = Boolean(open && pathname === open.href);
  const name = workspaceTeamName(value.summary?.team ?? team);
  const area = team.path.split('/').filter(Boolean).slice(-2, -1)[0];
  const role = value.summary?.role ?? team.role;
  useChromeCrumbName(`/my-teams/${teamId}`, name);

  return (
    <ObjectPage
      fit={oneList}
      header={
        <ObjectPageHeader
          line={oneList}
          eyebrow={area ? `Ekip · ${area}` : 'Ekip'}
          title={name}
          section={open?.label}
          badges={<StatusChip kind="member" label={ROLE_LABELS[role]} />}
        />
      }
      menu={{
        label: 'Ekip',
        sections: [{ items: [{ href: base, label: 'Genel bakış' }] }, { items: pages }],
        activeHref: open?.href ?? base,
      }}
    >
      {/* The Group's own pages are its Leaders': a member opening one by address is told so */}
      {open || overview ? children : <Forbidden />}
    </ObjectPage>
  );
}
