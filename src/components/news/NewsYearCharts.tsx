'use client';

import { BarChart } from '@skylab-kulubu/skylcn-ui/charts';
import type { monthsSoFar } from '@/lib/news-summary';

type Months = ReturnType<typeof monthsSoFar>;

// The panel's one chart palette, as Özet's charts
const FIRST = 'var(--chart-categorical-1)';
const SECOND = 'var(--chart-categorical-2)';

/** How many haber and duyuru were first published each month. */
export function PublishedByMonth({ months }: { months: Months }) {
  return (
    <BarChart
      className="min-w-0"
      title="Aylık yayın"
      stacked
      data={months}
      x="month"
      xLabel="Ay"
      series={{
        haber: { label: 'Haber', color: FIRST },
        duyuru: { label: 'Duyuru', color: SECOND },
      }}
      emptyMessage="Yayın yok"
    />
  );
}

/** The short links' clicks, by the month their News came out: core has no month of the click. */
export function ClicksByMonth({ months }: { months: Months }) {
  return (
    <BarChart
      className="min-w-0"
      title="Aylık kısa bağlantı tıklaması"
      description="Haberin yayımlandığı aya göre"
      data={months}
      x="month"
      xLabel="Ay"
      series={{ linkClicks: { label: 'Tıklama', color: FIRST } }}
      emptyMessage="Tıklama yok"
    />
  );
}
