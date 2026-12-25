'use client';

import { Card, Skeleton } from '@skylab-kulubu/skylcn-ui';
import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import { ChartBoundary } from '@/components/chrome/PanelChart';
import type { Ticket } from '@/lib/api/tickets';
import { registrationsByDay, rosterViewCounts } from '@/lib/roster-insights';

// The chart library loads after the page, as in PanelChart: the list is usable before it comes,
// and a chart that cannot be fetched says so in its place (ChartBoundary) while the page stays.
function ChartPlaceholder({ height }: { height: number }) {
  return (
    <div className="space-y-3">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="w-full" style={{ height }} />
    </div>
  );
}

function ChartFailed() {
  return (
    <p role="alert" className="text-subtle-foreground py-6 text-center text-[13px]/5">
      Grafik yüklenemedi.
    </p>
  );
}

const AreaChart = dynamic(
  () => import('@skylab-kulubu/skylcn-ui/charts').then((m) => m.AreaChart),
  {
    ssr: false,
    loading: ({ error }) => (error ? <ChartFailed /> : <ChartPlaceholder height={180} />),
  },
);
const DonutChart = dynamic(
  () => import('@skylab-kulubu/skylcn-ui/charts').then((m) => m.DonutChart),
  {
    ssr: false,
    loading: ({ error }) => (error ? <ChartFailed /> : <ChartPlaceholder height={150} />),
  },
);

function ChartTitle({ children }: { children: ReactNode }) {
  return <span className="text-subtle-foreground text-[13px]/5 font-medium">{children}</span>;
}

/** Registrations over time beside the two splits, in one card. */
export function RosterCharts({ tickets }: { tickets: readonly Ticket[] }) {
  const counts = rosterViewCounts(tickets);
  const days = registrationsByDay(tickets);
  return (
    <Card className="grid gap-6 p-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <ChartBoundary title="Kayıtlar">
        <AreaChart
          title={<ChartTitle>Kayıtlar</ChartTitle>}
          framed={false}
          height={180}
          data={days.map((day) => ({ label: day.label, total: day.total }))}
          x="label"
          series={{ total: { label: 'Toplam kayıt' } }}
          emptyMessage="Kayıt yok"
        />
      </ChartBoundary>
      <ChartBoundary title="Kapı">
        <DonutChart
          title={<ChartTitle>Kapı</ChartTitle>}
          framed={false}
          height={150}
          data={[
            { key: 'in', label: 'Girdi', value: counts['checked-in'] },
            { key: 'waiting', label: 'Gelmedi', value: counts.waiting },
          ]}
          emptyMessage="Kayıt yok"
        />
      </ChartBoundary>
      <ChartBoundary title="Misafir / hesabıyla">
        <DonutChart
          title={<ChartTitle>Misafir / hesabıyla</ChartTitle>}
          framed={false}
          height={150}
          data={[
            { key: 'guest', label: 'Misafir', value: counts.guest },
            { key: 'member', label: 'Hesabıyla', value: counts.member },
          ]}
          emptyMessage="Kayıt yok"
        />
      </ChartBoundary>
    </Card>
  );
}
