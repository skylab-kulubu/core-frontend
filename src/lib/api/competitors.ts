import { coreFetch } from './core';

export type Competitor = {
  id: string;
  userId: string;
  eventId: string;
  score?: number;
  isWinner: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CompetitorBody = {
  userId: string;
  eventId: string;
  score?: number;
  isWinner: boolean;
};

/**
 * The old competitor records, kept beside core's competitions: read, corrected and withdrawn here,
 * never added. A new one is an Entrant of a competition (competitionsApi).
 */
export const competitorsApi = {
  get: (id: string) => coreFetch<Competitor>(`/v1/competitors/${encodeURIComponent(id)}`),
  update: (id: string, body: CompetitorBody) =>
    coreFetch<Competitor>(`/v1/competitors/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  delete: (id: string) =>
    coreFetch<void>(`/v1/competitors/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Brings back a competitor its delete withdrew (Geri al). */
  reinstate: (id: string) =>
    coreFetch<Competitor>(`/v1/competitors/${encodeURIComponent(id)}/reinstate`, {
      method: 'POST',
    }),
  listByEvent: (eventId: string) =>
    coreFetch<Competitor[]>(`/v1/events/${encodeURIComponent(eventId)}/competitors`),
};
