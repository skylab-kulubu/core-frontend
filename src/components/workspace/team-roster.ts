'use client';

import { useEffect, useMemo, useState } from 'react';
import { identityApi, type Person } from '@/lib/api/identity';
import type { WorkspaceSummary } from '@/lib/api/workspaces';
import { workspaceTeamName } from '@/lib/team-workspace';

/** A person of the Team as its roster reads: their name and the Sub-teams they sit in. */
export type RosterPerson = { id: string; name: string; subTeams: string[] };

type Summary = Pick<WorkspaceSummary, 'team' | 'can' | 'role' | 'subTeams'>;

function subTeamOf(path: string | undefined, summary: Summary): string | undefined {
  if (!path) return undefined;
  return summary.subTeams.find((sub) => path === sub.path || path.startsWith(`${sub.path}/`))?.id;
}

function add(map: Map<string, RosterPerson>, person: Person, subTeam: string | undefined) {
  const name =
    `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim() || person.email || 'Adsız';
  const row = map.get(person.id) ?? { id: person.id, name, subTeams: [] };
  if (subTeam && !row.subTeams.includes(subTeam)) row.subTeams.push(subTeam);
  map.set(person.id, row);
}

/**
 * The Team's people with their Sub-teams, as core's Group rosters answer the reader (a roster
 * names each person's Source group): the whole Team's for whom manages it (and ADMIN, YK, DK when
 * core lets them read it), else each Sub-team the reader leads. A roster the reader may not read
 * is left out: the task pages then show no Sub-team and offer no named people.
 */
export async function readRoster(summary: Summary): Promise<RosterPerson[]> {
  const map = new Map<string, RosterPerson>();
  const whole = summary.can.manage || summary.role === 'privileged' || summary.role === 'reader';
  if (whole) {
    const people = await identityApi.members(summary.team.id).catch(() => null);
    if (people) {
      for (const person of people) add(map, person, subTeamOf(person.sourceGroupPath, summary));
      return [...map.values()];
    }
  }
  const led = summary.subTeams.filter((sub) => sub.canManage);
  const rosters = await Promise.all(
    led.map((sub) =>
      identityApi
        .members(sub.id)
        .then((people) => ({ sub, people }))
        .catch(() => null),
    ),
  );
  for (const roster of rosters) {
    if (!roster) continue;
    for (const person of roster.people) {
      add(map, person, subTeamOf(person.sourceGroupPath, summary) ?? roster.sub.id);
    }
  }
  return [...map.values()];
}

/** The roster of the open workspace, read once its summary is there; [] until then. */
export function useTeamRoster(summary: Summary | null, enabled = true): RosterPerson[] {
  const [roster, setRoster] = useState<RosterPerson[]>([]);
  useEffect(() => {
    if (!summary || !enabled) return;
    let live = true;
    void readRoster(summary).then((people) => live && setRoster(people));
    return () => {
      live = false;
    };
  }, [summary, enabled]);
  return roster;
}

/**
 * The people of the Sub-teams `scope` names, each roster read on its own: the Team's roster names
 * one Sub-team for a person who sits in two. One that cannot be read is left out.
 */
export function useScopePeople(
  scope: readonly string[],
  enabled = true,
): Pick<RosterPerson, 'id' | 'name'>[] {
  const [people, setPeople] = useState<RosterPerson[]>([]);
  const key = scope.join(',');
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const ids = key ? key.split(',') : [];
    void Promise.all(ids.map((id) => identityApi.members(id).catch(() => []))).then((rosters) => {
      if (!live) return;
      const map = new Map<string, RosterPerson>();
      for (const person of rosters.flat()) add(map, person, undefined);
      setPeople([...map.values()]);
    });
    return () => {
      live = false;
    };
  }, [key, enabled]);
  return people;
}

/** "CV, RL": the Sub-teams a person sits in, by name. */
export function subTeamNames(
  person: RosterPerson | undefined,
  summary: Pick<WorkspaceSummary, 'subTeams'> | null,
): string {
  if (!person || !summary) return '';
  return person.subTeams
    .map((id) => summary.subTeams.find((sub) => sub.id === id))
    .filter((sub): sub is NonNullable<typeof sub> => Boolean(sub))
    .map(workspaceTeamName)
    .join(', ');
}

/**
 * The people named who are still inside the scope (`[]`: the whole Team) as the roster reads
 * them; without a roster the names stay as they are (core checks them: 400 people_invalid).
 */
export function peopleInScope(
  roster: readonly RosterPerson[],
  scope: readonly string[],
  people: readonly string[],
): string[] {
  if (!scope.length || !roster.length) return [...people];
  return people.filter((id) =>
    roster.find((person) => person.id === id)?.subTeams.some((sub) => scope.includes(sub)),
  );
}

/**
 * `roster` with everyone's every Sub-team: the Team's roster names one for a person who sits in
 * two, so each Sub-team the reader manages is read on its own. Null until all are, and when one
 * cannot be: nobody is then taken for outside the scope by mistake.
 */
export function useSubTeamsOf(
  summary: Pick<WorkspaceSummary, 'subTeams'>,
  roster: readonly RosterPerson[],
  enabled: boolean,
): RosterPerson[] | null {
  const [read, setRead] = useState<{ id: string; people: Person[] }[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const managed = summary.subTeams.filter((sub) => sub.canManage);
    void Promise.all(
      managed.map(({ id }) => identityApi.members(id).then((people) => ({ id, people }))),
    )
      .catch(() => null)
      .then((rosters) => live && setRead(rosters));
    return () => {
      live = false;
    };
  }, [summary, enabled]);
  return useMemo(() => {
    if (!read) return null;
    const map = new Map(
      roster.map((person) => [person.id, { ...person, subTeams: [...person.subTeams] }]),
    );
    for (const { id, people } of read) for (const person of people) add(map, person, id);
    return [...map.values()];
  }, [read, roster]);
}
