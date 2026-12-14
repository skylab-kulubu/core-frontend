import { ProblemError } from '@/lib/api/core';
import { teamsApi, type PublicTeam } from '@/lib/api/teams';

/** A Team as the pickers name it: "WEBLAB · Web Geliştirme", its code alone without a Turkish name. */
export function teamOptionLabel(team: Pick<PublicTeam, 'team' | 'displayName'>): string {
  const shown = team.displayName?.tr?.trim();
  return shown && shown !== team.team ? `${team.team} · ${shown}` : team.team;
}

/** Each Team's picker label by its code. */
export function teamOptionLabels(teams: readonly PublicTeam[]): Record<string, string> {
  return Object.fromEntries(teams.map((team) => [team.team, teamOptionLabel(team)]));
}

/**
 * core's Owner team list (every Team), or the sites' list when core does not give the Owner team
 * list to the reader (403: who may create no Event); any other failure is the caller's to show.
 */
export function ownerTeamsOrSitesList(): Promise<PublicTeam[]> {
  return teamsApi
    .ownerTeams()
    .catch((cause: unknown) =>
      cause instanceof ProblemError && cause.status === 403
        ? teamsApi.list()
        : Promise.reject(cause),
    );
}
