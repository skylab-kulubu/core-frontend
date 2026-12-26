'use client';

import { ListItem, PRESS_THROUGH_END } from '@/components/chrome/ListItem';
import { ListPanel } from '@/components/chrome/ListPanel';
import { SectionHeading } from '@/components/chrome/PanelChart';
import { StatusChip } from '@/components/chrome/StatusChip';
import { ReadFailure, useRead } from '@/components/scheduling/CompetitionAdjustments';
import {
  COMPETITION_STATUS_KIND,
  COMPETITION_STATUS_LABELS,
  competitionsApi,
  staffedCompetitionHref,
  type StaffedCompetition,
} from '@/lib/api/competitions';
import { coreProblemMessage } from '@/lib/core-problems';

const DAY = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'Europe/Istanbul' });

const readMine = () => competitionsApi.mineStaff();

/** "Hafta 4 · 3 Eki 2026", or the Event's name alone without a date. */
export const staffedEventLine = ({ event }: StaffedCompetition) =>
  [event.name, event.startDate ? DAY.format(new Date(event.startDate)) : null]
    .filter(Boolean)
    .join(' · ');

/**
 * The Competitions the reader is staff of. Their Events are closed to them, so each opens on its
 * own page. Nothing for whom has none.
 */
export function StaffedCompetitions() {
  const mine = useRead<StaffedCompetition[]>(readMine, true, null);
  if (!mine.error && !mine.found?.length) return null;
  return (
    <section
      ref={mine.place}
      tabIndex={-1}
      aria-label="Görevli olduğum yarışmalar"
      className="space-y-2 outline-hidden"
    >
      <SectionHeading title="Görevli olduğum yarışmalar" />
      {mine.error ? (
        <ReadFailure
          message={coreProblemMessage(mine.error, 'Görevli olduğun yarışmalar yüklenemedi')}
          onRetry={mine.retry}
        />
      ) : (
        <ListPanel status={{ kind: 'ready' }}>
          {mine.found?.map((row) => (
            <ListItem
              key={row.competition.id}
              className={PRESS_THROUGH_END}
              href={staffedCompetitionHref(row.competition.id)}
              title={row.competition.name}
              subtitle={staffedEventLine(row)}
              trailing={
                <StatusChip
                  kind={COMPETITION_STATUS_KIND[row.competition.status]}
                  label={COMPETITION_STATUS_LABELS[row.competition.status]}
                />
              }
            />
          ))}
        </ListPanel>
      )}
    </section>
  );
}
