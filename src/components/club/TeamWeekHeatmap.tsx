'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import type { TeamOverview } from '@/lib/api/club-overview';
import type { ReportWeek } from '@/lib/api/workspace-report';
import { weekLabel } from '@/lib/club-overview';
import { teamHref, workspaceTeamName } from '@/lib/team-workspace';
import { STICKY_CELL } from '@/lib/ui/sticky-cell';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const CELL = 'grid h-6 w-full min-w-9 place-items-center rounded-sm text-xs tabular-nums';

/** One chart colour, stronger with the rate; no stronger than its figure reads on. */
const shade = (rate: number) =>
  `color-mix(in srgb, var(--chart-categorical-1) ${Math.round(8 + rate * 56)}%, transparent)`;

/** Which Team met in which week, and how many came: a row per Team, a column per week. */
export function TeamWeekHeatmap({
  weeks,
  teams,
}: {
  weeks: readonly ReportWeek[];
  teams: readonly TeamOverview[];
}) {
  const scroller = useRef<HTMLDivElement>(null);
  // On a narrow screen the rows open at their latest weeks
  useEffect(() => {
    const box = scroller.current;
    if (box) box.scrollLeft = box.scrollWidth;
  }, [weeks.length]);

  return (
    <ObjectCard title="Ekip × hafta">
      <ul
        className={cn('text-muted-foreground flex flex-wrap gap-x-4 gap-y-1', TEXT_SECONDARY)}
        aria-label="Renkler"
      >
        <li className="flex items-center gap-1.5">
          %0
          <span
            aria-hidden
            className="h-3 w-20 rounded-sm"
            style={{ background: `linear-gradient(to right, ${shade(0)}, ${shade(1)})` }}
          />
          %100 devam
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="border-border size-3 rounded-sm border border-dashed" />
          Toplantı yok
        </li>
      </ul>
      <div ref={scroller} className="relative min-w-0 overflow-x-auto">
        <table className={cn('w-full border-collapse', TEXT_SECONDARY)}>
          <caption className="sr-only">Ekiplerin hafta hafta devam oranı, yüzde</caption>
          <thead>
            <tr className="text-subtle-foreground">
              <th scope="col" className={cn(STICKY_CELL, 'py-1 pr-3 text-left font-medium')}>
                Ekip
              </th>
              {weeks.map((week) => (
                <th
                  key={week.week}
                  scope="col"
                  className="px-0.5 py-1 text-center text-xs font-normal whitespace-nowrap"
                >
                  {weekLabel(week.week)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {teams.map(({ team, attendance }) => (
              <tr key={team.id}>
                <th
                  scope="row"
                  className={cn(
                    STICKY_CELL,
                    'max-w-28 py-0.5 pr-3 text-left font-normal sm:max-w-48',
                  )}
                >
                  <Link
                    href={teamHref(team.id)}
                    className="text-foreground focus-visible:ring-ring block truncate rounded-sm outline-hidden hover:underline focus-visible:ring-2"
                  >
                    {workspaceTeamName(team)}
                  </Link>
                </th>
                {weeks.map(({ week }) => {
                  const own = attendance.weeks.find((row) => row.week === week);
                  return (
                    <td key={week} className="px-0.5 py-0.5">
                      {own?.meetings ? (
                        <span
                          className={cn(CELL, 'text-foreground')}
                          style={{ background: shade(own.rate ?? 0) }}
                          title={`${weekLabel(week)}: ${own.meetings} toplantı`}
                        >
                          {own.rate === null ? '—' : Math.round(own.rate * 100)}
                        </span>
                      ) : (
                        <span className={cn(CELL, 'border-border border border-dashed')}>
                          <span className="sr-only">Toplantı yok</span>
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ObjectCard>
  );
}
