import { coreFetchBlob } from './core';

export const ticketPreviewApi = {
  /**
   * The Event's PDF ticket with a sample holder, as the Event is saved (core docs/ticket-page.md,
   * "The preview"). core may take about 80 seconds: no shorter limit here, the panel's server has
   * its own.
   */
  draw: (eventId: string, signal?: AbortSignal) =>
    coreFetchBlob(`/v1/events/${encodeURIComponent(eventId)}/ticket-preview`, {
      method: 'POST',
      signal,
    }),
};
