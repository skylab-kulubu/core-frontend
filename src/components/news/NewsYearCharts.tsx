'use client';

import { BarChart } from '@skylab-kulubu/skylcn-ui/charts';
import type { monthsSoFar } from '@/lib/news-summary';

type Months = ReturnType<typeof monthsSoFar>;

// The panel's one chart palette, as Özet's charts
const FIRST = 'var(--chart-categorical-1)';
const SECOND = 'var(--chart-categorical-2)';

/** Counts are whole: an axis of one or two would name halves, which get no label. */
const whole = (value: number) => (Number.isInteger(value) ? value.toLocaleString('tr-TR') : '');

/** The months, or none when all are zero: the chart then says so instead of an empty plot. */
const drawn = (months: Months, count: (row: Months[number]) => number) =>
  months.some((row) => count(row) > 0) ? months : [];

/** How many haber and duyuru were first published each month. */
export function PublishedByMonth({ months }: { months: Months }) {
  return (
    <BarChart
      className="min-w-0"
      title="Aylık yayın"
      stacked
      data={drawn(months, (row) => row.haber + row.duyuru)}
      x="month"
      xLabel="Ay"
      series={{
        haber: { label: 'Haber', color: FIRST },
        duyuru: { label: 'Duyuru', color: SECOND },
      }}
      formatValue={whole}
      emptyMessage="Yayın yok"
    />
  );
}

/** The short links' clicks, by the month their News came out: core has no month of the click. */
export function ClicksByMonth({ months }: { months: Months }) {
  return (
    <BarChart
      className="min-w-0"
      title="Aylık kısa link tıklaması"
      description="Haberin yayımlandığı aya göre"
      data={drawn(months, (row) => row.linkClicks)}
      x="month"
      xLabel="Ay"
      series={{ linkClicks: { label: 'Tıklama', color: FIRST } }}
      formatValue={whole}
      emptyMessage="Tıklama yok"
    />
  );
}
