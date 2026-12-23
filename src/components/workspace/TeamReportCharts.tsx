'use client';

import { BarChart, LineChart } from '@skylab-kulubu/skylcn-ui/charts';
import type { ReportTask, ReportWeek } from '@/lib/api/workspace-report';
import { TASK_BARS, taskBars, weekPoints } from '@/lib/team-report';

// The panel's one chart palette, as Özet's charts: the categorical colours in a fixed order,
// the muted ink for what is not there
const FIRST = 'var(--chart-categorical-1)';
const SECOND = 'var(--chart-categorical-2)';
const NONE = 'var(--muted-foreground)';

/** The attendance rate week by week, over the club's average when there is one. */
export function WeeklyAttendance({
  weeks,
  average = null,
}: {
  weeks: readonly ReportWeek[];
  average?: number | null;
}) {
  const points = weekPoints(weeks);
  const data =
    average === null
      ? points
      : points.map((point) => ({ ...point, club: Math.round(average * 100) }));
  return (
    <LineChart
      className="h-full min-w-0"
      title="Haftalık devam"
      description="Var ve geç gelenlerin payı; mazeretliler sayılmaz"
      data={data}
      x="week"
      xLabel="Hafta"
      series={{
        rate: { label: 'Devam oranı', color: FIRST },
        ...(average === null ? {} : { club: { label: 'Kulüp ortalaması', color: NONE } }),
      }}
      markers={data.length <= 12}
      formatValue={(value) => `%${value}`}
      emptyMessage="Kapanmış toplantı yok"
    />
  );
}

/** Each task's deliveries as one bar: on time, late, missing. */
export function TaskDeliveries({ items }: { items: readonly ReportTask[] }) {
  const data = taskBars(items);
  return (
    <BarChart
      className="min-w-0"
      title="Görev teslimleri"
      description={`Son tarihine göre son ${TASK_BARS} görev; bekleyen teslimler çizilmez`}
      stacked
      orientation="horizontal"
      data={data}
      x="task"
      xLabel="Görev"
      series={{
        onTime: { label: 'Zamanında', color: FIRST },
        late: { label: 'Geç', color: SECOND },
        missing: { label: 'Eksik', color: NONE },
      }}
      height={Math.max(160, 48 + data.length * 36)}
      emptyMessage="Teslimi sayılacak görev yok"
    />
  );
}
