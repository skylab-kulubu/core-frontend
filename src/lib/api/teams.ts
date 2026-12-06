import { coreFetch } from './core';

export type PublicTeam = {
  /** The Team's Group id, once core names it here (a News's related Teams are named by it). */
  id?: string;
  team: string;
  path: string;
  displayName: { tr: string; en?: string };
};

export const teamsApi = {
  list: () => coreFetch<PublicTeam[]>('/v1/teams'),
};
