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

/** The old competitor records, read only. People compete as Entrants now (competitionsApi). */
export const competitorsApi = {
  listByEvent: (eventId: string) =>
    coreFetch<Competitor[]>(`/v1/events/${encodeURIComponent(eventId)}/competitors`),
};
