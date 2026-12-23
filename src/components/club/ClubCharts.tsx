'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { BarChart, ChartFrame, LineChart } from '@skylab-kulubu/skylcn-ui/charts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { ClubOverview, TeamOverview } from '@/lib/api/club-overview';
import { attendanceBars, deliveryBars, trendRows } from '@/lib/club-overview';
import { percentText } from '@/lib/team-report';
import { teamHref, workspaceTeamName } from '@/lib/team-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

// The panel's one chart palette, as the Team board's: the categorical colours in a fixed order,
// the muted ink for the club beside its Teams and for what is not there
const COLORS = [
  'var(--chart-categorical-1)',
  'var(--chart-categorical-2)',
  'var(--chart-categorical-3)',
];
const MUTED = 'var(--muted-foreground)';

const percent = (value: number) => `%${Math.round(value)}`;

/**
 * Each Team's attendance rate as a bar, the club's average a line across them; a bar opens its
 * Team. skylcn-ui's BarChart has no reference line, so the bars are drawn here in its frame.
 */
export function TeamAttendance({
  teams,
  average,
}: {
  teams: readonly TeamOverview[];
  average: number | null;
}) {
  const bars = attendanceBars(teams);
  const at = average === null ? null : `${average * 100}%`;
  return (
    <ChartFrame
      className="h-full min-w-0"
      title="Ekiplere göre devam"
      legend={[]}
      legendShape="rect"
      height={Math.max(160, bars.length * 28 + 24)}
      table={{
        head: ['Ekip', 'Devam oranı'],
        rows: [
          ...bars.map((bar) => [bar.name, percentText(bar.rate)]),
          ...(average === null ? [] : [['Kulüp ortalaması', percentText(average)]]),
        ],
      }}
      empty={!bars.length}
      emptyMessage="Kapanmış toplantı yok"
    >
      {() => (
        <div className={cn('px-2', TEXT_SECONDARY)}>
          {at ? (
            <div className="flex gap-3 pr-13 pl-31" aria-hidden>
              <span className="relative h-5 flex-1">
                <span
                  className="text-muted-foreground absolute -translate-x-1/2 text-xs whitespace-nowrap"
                  style={{ left: `clamp(3.5rem, ${at}, calc(100% - 3.5rem))` }}
                >
                  Kulüp ortalaması {percentText(average)}
                </span>
              </span>
            </div>
          ) : null}
          <ul>
            {bars.map((bar) => (
              <li key={bar.id}>
                <Link
                  href={teamHref(bar.id)}
                  title={`${bar.name}: ${bar.of} yoklamanın ${bar.came} tanesinde var`}
                  className="hover:bg-accent focus-visible:ring-ring flex h-7 items-center gap-3 rounded-sm outline-hidden focus-visible:ring-2"
                >
                  <span className="text-secondary-foreground w-28 shrink-0 truncate text-right">
                    {bar.name}
                  </span>
                  <span className="relative h-full min-w-0 flex-1" aria-hidden>
                    <span
                      className="absolute inset-y-1.5 left-0 rounded-r-sm bg-(--chart-categorical-1)"
                      style={{ width: `${bar.rate * 100}%` }}
                    />
                    {at ? (
                      <span
                        className="bg-foreground/70 absolute inset-y-0 w-px"
                        style={{ left: at }}
                      />
                    ) : null}
                  </span>
                  <span className="text-foreground w-10 shrink-0 text-right tabular-nums">
                    {percentText(bar.rate)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ChartFrame>
  );
}

/** The club's attendance week by week, with the Teams picked beside it. */
export function ClubTrend({
  overview,
  compared,
  picker,
}: {
  overview: ClubOverview;
  /** By slot; an empty slot keeps its colour for the next Team. */
  compared: readonly (TeamOverview | undefined)[];
  picker: ReactNode;
}) {
  const rows = trendRows(overview, compared);
  const series: Record<string, { label: string; color: string }> = {
    club: { label: 'Kulüp', color: MUTED },
  };
  compared.forEach((team, slot) => {
    if (team) series[`t${slot}`] = { label: workspaceTeamName(team.team), color: COLORS[slot] };
  });
  return (
    <LineChart
      className="h-full min-w-0"
      title="Devam eğilimi"
      actions={picker}
      data={rows.some((row) => row.club !== null) ? rows : []}
      x="week"
      xLabel="Hafta"
      series={series}
      // A week alone between two without a meeting has no line to be on
      markers
      height={280}
      formatValue={percent}
      emptyMessage="Kapanmış toplantı yok"
    />
  );
}

/** How the assignments that are due went in each Team: on time, late, missing. */
export function TeamDeliveries({ teams }: { teams: readonly TeamOverview[] }) {
  const bars = deliveryBars(teams);
  return (
    <BarChart
      className="min-w-0"
      title="Ekiplere göre teslim"
      description="Son tarihi geçen teslimlerin payı"
      stacked
      orientation="horizontal"
      data={bars}
      x="team"
      xLabel="Ekip"
      series={{
        onTime: { label: 'Zamanında', color: COLORS[0] },
        late: { label: 'Geç', color: COLORS[1] },
        missing: { label: 'Eksik', color: MUTED },
      }}
      height={Math.max(160, 40 + bars.length * 30)}
      formatValue={percent}
      emptyMessage="Teslimi sayılacak görev yok"
    />
  );
}
