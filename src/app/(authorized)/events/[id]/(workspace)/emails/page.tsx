'use client';

import { EventFeedbackPanel } from '@/components/scheduling/EventFeedbackPanel';
import { useEventWorkspace } from '@/components/scheduling/EventWorkspace';
import { FeedbackSessionList } from '@/components/scheduling/FeedbackSessionList';
import { EventMailList } from '@/components/scheduling/settings/EventMailList';
import {
  EventCardFrame,
  EventSettingsCards,
} from '@/components/scheduling/settings/EventSettingsCard';

/**
 * Postalar: the mails the event sends by itself, with their switches, and its feedback form: its
 * link and QR, how many answered, "Şimdi gönder", and the Sessions its form asks about.
 */
export default function EventEmailsPage() {
  const { event, sessions, canMutate } = useEventWorkspace();
  // The Event's form asks about each Session: their list to copy into the form
  const withSessions = event.feedbackMode === 'event_with_sessions' && sessions.length > 0;
  return (
    <EventSettingsCards>
      <EventMailList />
      {event.feedbackFormUrl || withSessions ? (
        <EventCardFrame id="geri-bildirim-formu" title="Geri bildirim formu">
          <EventFeedbackPanel event={event} canSend={canMutate} titled />
          {withSessions ? <FeedbackSessionList sessions={sessions} /> : null}
        </EventCardFrame>
      ) : null}
    </EventSettingsCards>
  );
}
