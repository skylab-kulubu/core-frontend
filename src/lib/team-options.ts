import type { PublicTeam } from '@/lib/api/teams';

/** A Team as the pickers name it: "WEBLAB · Web Geliştirme", its code alone without a Turkish name. */
export function teamOptionLabel(team: Pick<PublicTeam, 'team' | 'displayName'>): string {
  const shown = team.displayName?.tr?.trim();
  return shown && shown !== team.team ? `${team.team} · ${shown}` : team.team;
}

/** Each Team's picker label by its code. */
export function teamOptionLabels(teams: readonly PublicTeam[]): Record<string, string> {
  return Object.fromEntries(teams.map((team) => [team.team, teamOptionLabel(team)]));
}
