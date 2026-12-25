'use client';

import { EventAppearanceFields } from '@/components/scheduling/EventEditor';
import { EventTicketPreview } from '@/components/scheduling/EventTicketPreview';
import {
  EventSettingsCard,
  EventSettingsCards,
} from '@/components/scheduling/settings/EventSettingsCard';
import { EVENT_CARDS } from '@/lib/event-workspace';

/** Etkinlik ayarları › Görünüm: the theme of the event's pages, forms and ticket. */
export default function EventAppearanceSettingsPage() {
  return (
    <EventSettingsCards>
      <EventSettingsCard
        id={EVENT_CARDS.theme}
        title="Tema"
        fields={['theme', 'ticketAccentColor']}
      >
        {(fields) => (
          <>
            <EventAppearanceFields {...fields} />
            <EventTicketPreview />
          </>
        )}
      </EventSettingsCard>
    </EventSettingsCards>
  );
}
