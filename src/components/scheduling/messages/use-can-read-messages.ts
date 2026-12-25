'use client';

import { useEffect, useState } from 'react';
import { eventMessagesApi } from '@/lib/api/event-messages';
import { isMessageLog } from '@/lib/event-messages';

/**
 * Whether core lets who cannot write messages read the Event's: DK. core sends no decision for
 * reading, so the list itself is asked; a core with messages off answers 404 and nothing shows.
 */
export function useCanReadMessages(eventId: string, ask: boolean): boolean {
  const [readable, setReadable] = useState<string | null>(null);
  useEffect(() => {
    if (!ask) return;
    let gone = false;
    eventMessagesApi.list(eventId).then(
      (rows) => {
        if (!gone && isMessageLog(rows)) setReadable(eventId);
      },
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, [ask, eventId]);
  return ask && readable === eventId;
}
