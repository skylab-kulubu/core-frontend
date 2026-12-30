'use client';

import { Notice } from '@skylab-kulubu/skylcn-ui';
import Link from 'next/link';
import { EventScheduleFields, type EventFormState } from '@/components/scheduling/EventEditor';
import { useEventWorkspace } from '@/components/scheduling/EventWorkspace';
import {
  EventSettingsCard,
  EventSettingsCards,
} from '@/components/scheduling/settings/EventSettingsCard';
import { toRfc3339 } from '@/lib/datetime-local';
import { eventTabHref } from '@/lib/event-workspace';
import { outsideProgram, outsideProgramLine } from '@/lib/program-range';

/** The days and sessions the dates leave behind: they do not move with the event. */
function OutsideProgramNotice({ value }: { value: EventFormState }) {
  const { event, days, sessions } = useEventWorkspace();
  // The form's times are read as the save reads them; the program's are instants
  const typed = {
    startDate: toRfc3339(value.startDate ?? ''),
    endDate: toRfc3339(value.endDate ?? ''),
  };
  const line = outsideProgramLine(outsideProgram(typed, days, sessions));
  if (!line) return null;
  return (
    <Notice
      tone="warning"
      action={
        <Link
          href={eventTabHref(event.id, 'program')}
          className="text-skylab-300 text-[13px]/5 hover:underline"
        >
          Program’da düzelt
        </Link>
      }
    >
      {line}
    </Notice>
  );
}

/** Etkinlik ayarları › Zaman ve yer: when the event starts and ends, and where. */
export default function EventScheduleSettingsPage() {
  return (
    <EventSettingsCards>
      <EventSettingsCard
        id="zaman"
        title="Zaman ve yer"
        fields={[
          'startDate',
          'endDate',
          'location',
          'locationAddress',
          'locationLat',
          'locationLng',
        ]}
      >
        {(fields) => (
          <EventScheduleFields {...fields} notice={<OutsideProgramNotice value={fields.value} />} />
        )}
      </EventSettingsCard>
    </EventSettingsCards>
  );
}
