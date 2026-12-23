'use client';

import { Button, Notice } from '@skylab-kulubu/skylcn-ui';
import {
  ClipboardCheck,
  GraduationCap,
  Library,
  MessagesSquare,
  RotateCw,
  Vote,
} from 'lucide-react';
import { useParams, usePathname, useRouter } from 'next/navigation';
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
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { GroupWorkspace } from '@/components/identity/group/GroupWorkspace';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import { workspacesApi, type WorkspaceSummary, type WorkspaceTeam } from '@/lib/api/workspaces';
import { useCapabilities } from '@/lib/capabilities-context';
import { GROUP_SECTION_ICONS, GROUP_SECTION_LABELS, type WorkspacePage } from '@/lib/group-page';
import { ROLE_LABELS, meetingsHref, workspaceTeamName, workspaceTeams } from '@/lib/team-workspace';
import { useHasLearning } from '@/components/workspace/use-learning';
import { useHasPolls } from '@/components/workspace/use-poll';
import { learningHref } from '@/lib/team-learning';
import { pollsHref } from '@/lib/team-polls';
import { resourcesHref } from '@/lib/team-resources';
import { tasksHref } from '@/lib/team-tasks';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';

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

/**
 * Says the workspace's summary (role, Sub-teams, settings) could not be read, with a way to read
 * it again: without it the pages offer no command that writes (Toplantı ekle, Düzenle).
 */
export function WorkspaceSummaryNotice({
  workspace,
}: {
  workspace: Pick<TeamWorkspaceValue, 'summaryFailed' | 'reload'> | null;
}) {
  if (!workspace?.summaryFailed) return null;
  return (
    <Notice
      tone="danger"
      title="Ekip bilgisi yüklenemedi"
      action={
        <Button size="sm" variant="outline" className={BUTTON_TEXT} onClick={workspace.reload}>
          <RotateCw aria-hidden />
          Yeniden dene
        </Button>
      }
    >
      Ekleme ve düzenleme bu bilgi gelene kadar kapalı.
    </Notice>
  );
}

/**
 * A workspace page opened where the Team has no workspace (the switch off, a Team outside the
 * pilot): back to the Team's own page, as if the address did not exist.
 */
export function LeaveForTeamPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const capabilities = useCapabilities();
  const ready = capabilities.status === 'ready';
  const href = `/my-teams/${encodeURIComponent(decodeURIComponent(params.id))}`;
  useEffect(() => {
    if (ready) router.replace(href);
  }, [ready, href, router]);
  if (capabilities.status === 'failed') {
    return <EmptyState kind="failed" title="Ekip çalışma alanı okunamadı" />;
  }
  return <PageSkeleton />;
}

/** The workspace's pages; Oylamalar, Öğrenme and Kaynaklar with a core that has them. */
export function workspacePages(
  teamId: string,
  { polls = false, learning = false }: { polls?: boolean; learning?: boolean } = {},
): WorkspacePage[] {
  return [
    { href: meetingsHref(teamId), label: 'Toplantılar', icon: MessagesSquare },
    { href: tasksHref(teamId), label: 'Görevler', icon: ClipboardCheck },
    ...(polls ? [{ href: pollsHref(teamId), label: 'Oylamalar', icon: Vote }] : []),
    ...(learning
      ? [
          { href: learningHref(teamId), label: 'Öğrenme', icon: GraduationCap },
          { href: resourcesHref(teamId), label: 'Kaynaklar', icon: Library },
        ]
      : []),
  ];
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

  // Its own page is there meanwhile, so an address opened directly is not refused
  const pathname = usePathname() ?? '';
  const hasPolls = useHasPolls(id, hasTeam) || pathname.startsWith(pollsHref(id));
  const hasLearning =
    useHasLearning(id, hasTeam) ||
    pathname.startsWith(learningHref(id)) ||
    pathname.startsWith(resourcesHref(id));
  const pages = useMemo(
    () => workspacePages(id, { polls: hasPolls, learning: hasLearning }),
    [id, hasPolls, hasLearning],
  );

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
        <GroupWorkspace work={pages}>{children}</GroupWorkspace>
      ) : (
        <WorkspaceFrame value={value} pages={pages}>
          {children}
        </WorkspaceFrame>
      )}
    </TeamWorkspaceContext.Provider>
  );
}

/** The workspace of someone who does not lead the Team: its band and its own menu. */
function WorkspaceFrame({
  value,
  pages,
  children,
}: {
  value: TeamWorkspaceValue;
  pages: WorkspacePage[];
  children: ReactNode;
}) {
  const pathname = usePathname() ?? '';
  const { team, teamId } = value;
  const base = `/my-teams/${encodeURIComponent(teamId)}`;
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
        sections: [
          {
            items: [
              {
                href: base,
                label: GROUP_SECTION_LABELS.overview,
                icon: GROUP_SECTION_ICONS.overview,
              },
            ],
          },
          { items: pages },
        ],
        activeHref: open?.href ?? base,
      }}
    >
      {/* The Group's own pages are its Leaders': a member opening one by address is told so */}
      {open || overview ? children : <Forbidden />}
    </ObjectPage>
  );
}
