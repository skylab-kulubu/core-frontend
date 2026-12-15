import { coreFetch } from './core';

export type PublicTeam = {
  /** The Team's Group id, once core names it here (a News's related Teams are named by it). */
  id?: string;
  team: string;
  path: string;
  displayName: { tr: string; en?: string };
};

export const teamsApi = {
  /** The Teams the sites list (their `public_listing` setting): the sites' Team pages, not a picker. */
  list: () => coreFetch<PublicTeam[]>('/v1/teams'),
  /**
   * Every Team a record may name as its Owner team or as a Co-organizer, listed on the sites or
   * not; no Leader group, management group (YK, BASKAN…) or area. Who may create an Event, or YK
   * and DK, read it; anyone else gets 403.
   */
  ownerTeams: () => coreFetch<PublicTeam[]>('/v1/owner-teams'),
};
