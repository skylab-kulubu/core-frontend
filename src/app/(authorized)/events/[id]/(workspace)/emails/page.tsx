'use client';

import { StateCard } from '@/components/chrome/StateCard';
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
 * link and QR, how many answered, "Şimdi gönder", and the Sessions its form asks about. Who reads
 * every event without editing it (DK) sees the feedback form alone, read only.
 */
export default function EventEmailsPage() {
  const { event, sessions, canMutate, editor } = useEventWorkspace();
  if (!canMutate) {
    if (!editor.privileged) {
      return <StateCard title="Bu etkinliği düzenleme yetkin yok" tone="danger" />;
    }
    return event.feedbackFormUrl ? (
      <div className="flex max-w-3xl min-w-0 flex-col gap-4">
        <EventCardFrame id="geri-bildirim-formu" title="Geri bildirim formu">
          <EventFeedbackPanel event={event} canSend={false} titled />
        </EventCardFrame>
      </div>
    ) : (
      <StateCard title="Bu etkinlikte geri bildirim formu yok" />
    );
  }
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
