'use client';

import { DataListTitle, Sparkline, cn, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { TriangleAlert } from 'lucide-react';
import { DataList } from '@/components/chrome/DataList';
import { StatusChip } from '@/components/chrome/StatusChip';
import type { TeamOverview } from '@/lib/api/club-overview';
import { TEAM_STATUSES, alertText, daysAgo, statusFacts } from '@/lib/club-overview';
import { percentText } from '@/lib/team-report';
import { teamHref, workspaceTeamName } from '@/lib/team-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const FIGURE = cn('text-secondary-foreground tabular-nums', TEXT_SECONDARY);

/** Every alert in full, a line each: nothing waits behind a pointer. */
function Alerts({ team, className }: { team: TeamOverview; className?: string }) {
  if (!team.alerts.length) return null;
  return (
    <ul aria-label="Uyarılar" className={cn('text-warning min-w-0', TEXT_SECONDARY, className)}>
      {team.alerts.map((alert) => (
        <li key={alert.code} className="flex items-start gap-1.5">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 text-pretty">{alertText(alert)}</span>
        </li>
      ))}
    </ul>
  );
}

function Status({ team }: { team: TeamOverview }) {
  const facts = statusFacts(team.status);
  return <StatusChip kind={facts.chip} label={facts.label} />;
}

// The figures come from lg up and the alerts' own column from xl: under them the menu beside the
// page leaves a tablet a phone's width
const COLUMNS: DataListColumn<TeamOverview>[] = [
  {
    id: 'team',
    width: 'minmax(0,1.2fr)',
    header: 'Ekip',
    sortValue: (row) => workspaceTeamName(row.team),
    cell: (row) => (
      <div className="min-w-0">
        <DataListTitle
          title={workspaceTeamName(row.team)}
          subtitle={
            <span className={TEXT_SECONDARY}>
              {workspaceTeamName(row.area)} ·{' '}
              {row.lastMeetingAt
                ? `son toplantı ${daysAgo(row.lastMeetingAt, new Date())}`
                : 'toplantı yok'}
            </span>
          }
        />
        {/* Until there is room for their own columns */}
        <div className="mt-1 sm:hidden">
          <Status team={row} />
        </div>
        <Alerts team={row} className="mt-1 xl:hidden" />
      </div>
    ),
  },
  {
    id: 'members',
    width: '6rem',
    from: 'lg',
    align: 'end',
    header: 'Aktif üye',
    sortValue: (row) => row.members.active,
    cell: (row) => (
      <span className={FIGURE}>
        {row.members.active} / {row.members.total}
      </span>
    ),
  },
  {
    id: 'attendance',
    width: { base: '4rem', xl: '9rem' },
    align: 'end',
    header: 'Devam',
    sortValue: (row) => row.attendance.rate,
    cell: (row) => {
      const rates = row.attendance.weeks.flatMap(({ rate }) => (rate === null ? [] : [rate]));
      return (
        <span className={cn(FIGURE, 'flex items-center gap-2')}>
          {rates.length > 1 ? (
            <span className="hidden xl:block" aria-hidden>
              <Sparkline values={rates} className="h-5 w-16" />
            </span>
          ) : null}
          <span className="w-10 text-right">{percentText(row.attendance.rate)}</span>
        </span>
      );
    },
  },
  {
    id: 'tasks',
    width: '6rem',
    from: 'lg',
    align: 'end',
    header: 'Teslim',
    sortValue: (row) => row.tasks.rate,
    cell: (row) => <span className={FIGURE}>{percentText(row.tasks.rate)}</span>,
  },
  {
    id: 'status',
    width: '8rem',
    from: 'sm',
    header: 'Durum',
    sortValue: (row) => (row.status ? TEAM_STATUSES.indexOf(row.status.status) : null),
    cell: (row) => <Status team={row} />,
  },
  {
    id: 'alerts',
    width: 'minmax(0,1fr)',
    from: 'xl',
    header: 'Uyarılar',
    sortValue: (row) => row.alerts.length,
    cell: (row) => <Alerts team={row} />,
  },
];

/** The Teams in core's order, the most alerts first; a row opens the Team's own board. */
export function TeamOverviewList({ teams }: { teams: readonly TeamOverview[] }) {
  return (
    <DataList
      columns={COLUMNS}
      rows={[...teams]}
      getRowId={(row) => row.team.id}
      rowHref={(row) => teamHref(row.team.id)}
      rowLabel={(row) => workspaceTeamName(row.team)}
    />
  );
}
