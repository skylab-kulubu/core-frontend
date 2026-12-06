'use client';

import { Button } from '@skylab-kulubu/skylcn-ui';
import { BarChart } from '@skylab-kulubu/skylcn-ui/charts';
import { useCallback, useEffect, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { SummaryStrip } from '@/components/chrome/ListPage';
import { StateCard } from '@/components/chrome/StateCard';
import { EventCardFrame } from '@/components/scheduling/settings/EventSettingsCard';
import { ProblemError } from '@/lib/api/core';
import type { EventDay } from '@/lib/api/eventDays';
import { ticketsApi, type VenueEntryDay } from '@/lib/api/tickets';
import { coreProblemMessage } from '@/lib/core-problems';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

export const VENUE_SUMMARY_CARD = 'giris-ozeti';

const SERIES = {
  scan: { label: 'Tarama' },
  desk: { label: 'Masa' },
  walkIn: { label: 'Kapıda kayıt' },
  attendance: { label: 'Yoklamadan' },
};

/** "Gün 1" when the day is the Event's, else "12 Aralık Cuma". */
export function venueDayLabel(row: VenueEntryDay, days: readonly EventDay[]): string {
  const named = row.eventDayId ? days.find((day) => day.id === row.eventDayId)?.name : undefined;
  if (named) return named;
  const [year, month, date] = row.date.split('-').map(Number);
  return new Date(year, month - 1, date).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    weekday: 'long',
  });
}

/**
 * Günlük giriş: who came into the venue each day and how (scan, desk, walk-in, or a session's
 * attendance without a scan), from core's `GET /v1/events/{id}/entries/summary`. Who may read
 * the Event's Tickets or work its door reads it; anyone core refuses (403) or a core without
 * the route (404) sees no card.
 */
export function VenueEntrySummaryCard({
  eventId,
  days,
}: {
  eventId: string;
  days: readonly EventDay[];
}) {
  const [rows, setRows] = useState<VenueEntryDay[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  const read = useCallback(async () => {
    setFailed(null);
    try {
      setRows((await ticketsApi.venueEntriesSummary(eventId)).days ?? []);
    } catch (cause) {
      if (cause instanceof ProblemError && (cause.status === 403 || cause.status === 404)) {
        setHidden(true);
      } else setFailed(coreProblemMessage(cause, 'Giriş sayıları okunamadı.'));
    }
  }, [eventId]);

  useEffect(() => {
    void read();
  }, [read]);

  if (hidden) return null;
  const total = rows?.reduce((sum, row) => sum + row.total, 0) ?? 0;

  return (
    <EventCardFrame id={VENUE_SUMMARY_CARD} title="Günlük giriş">
      {failed ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className={`text-destructive ${TEXT_SECONDARY}`}>
            {failed}
          </p>
          <Button className={BUTTON_TEXT} size="sm" variant="outline" onClick={() => void read()}>
            Tekrar dene
          </Button>
        </div>
      ) : !rows ? (
        <StateCard title="Yükleniyor…" isLoading />
      ) : rows.length === 0 ? (
        <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>Henüz giriş yok.</p>
      ) : (
        <div className="flex min-w-0 flex-col gap-4">
          <SummaryStrip
            label="Giriş sayıları"
            items={[
              { key: 'total', label: 'Giriş', value: total },
              { key: 'days', label: 'Gün', value: rows.length },
            ]}
          />
          {rows.length > 1 ? (
            <BarChart
              className="min-w-0"
              title="Gün gün"
              hideTitle
              framed={false}
              stacked
              palette="categorical"
              data={rows.map((row) => ({
                day: venueDayLabel(row, days),
                scan: row.bySource.scan,
                desk: row.bySource.desk,
                walkIn: row.bySource.walk_in,
                attendance: row.bySource.attendance,
              }))}
              x="day"
              xLabel="Gün"
              series={SERIES}
              height={180}
            />
          ) : null}
          <DataList
            aria-label="Günlük giriş"
            rows={rows}
            getRowId={(row) => row.date}
            columns={[
              {
                id: 'day',
                width: 'minmax(0,1fr)',
                header: 'Gün',
                cell: (row) => (
                  <span className="text-foreground truncate text-sm">
                    {venueDayLabel(row, days)}
                  </span>
                ),
              },
              ...(
                [
                  ['total', 'Toplam', (row: VenueEntryDay) => row.total, undefined],
                  ['scan', 'Tarama', (row: VenueEntryDay) => row.bySource.scan, 'sm'],
                  ['desk', 'Masa', (row: VenueEntryDay) => row.bySource.desk, 'sm'],
                  ['walkIn', 'Kapıda kayıt', (row: VenueEntryDay) => row.bySource.walk_in, 'md'],
                  [
                    'attendance',
                    'Yoklamadan',
                    (row: VenueEntryDay) => row.bySource.attendance,
                    'md',
                  ],
                ] as const
              ).map(([id, header, value, from]) => ({
                id,
                width: '6.5rem',
                align: 'end' as const,
                header,
                ...(from ? { from } : {}),
                cell: (row: VenueEntryDay) => (
                  <span className="text-foreground text-sm tabular-nums">{value(row)}</span>
                ),
              })),
            ]}
          />
        </div>
      )}
    </EventCardFrame>
  );
}
