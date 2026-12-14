'use client';

import { useEffect, useState } from 'react';
import { eventsApi, type CoreEvent } from '@/lib/api/events';
import { identityApi } from '@/lib/api/identity';
import type { NewsCapabilities } from '@/lib/api/news';
import { seasonsApi, type Season } from '@/lib/api/seasons';
import { teamsApi } from '@/lib/api/teams';
import { teamLabel } from '@/lib/news-ui';

export type NewsTeamOption = { id: string; code: string; label: string };

export type NewsOptions = {
  /** The Events a News may name: published or cancelled, not archived (core's rule). */
  events: CoreEvent[];
  seasons: Season[];
  /** The Teams a News may name as related: the person's own, every Team for YK and DK. */
  teams: NewsTeamOption[];
};

/**
 * The Teams a related Team is picked from: every Team, listed on the sites or not (core takes any
 * Team as related), for who core gives that list to (who may create an Event, YK and DK); anyone
 * else picks from the sites' list. A list without ids sends YK and DK to the Groups for them, and
 * anyone has the Teams they write for and lead.
 */
export async function relatedTeamOptions(news: NewsCapabilities): Promise<NewsTeamOption[]> {
  const byId = new Map<string, NewsTeamOption>();
  for (const team of [...(news.writableTeams ?? []), ...(news.reviewTeams ?? [])]) {
    byId.set(team.id, { id: team.id, code: team.code, label: teamLabel(team) });
  }
  const teams = await teamsApi
    .ownerTeams()
    .catch(() => teamsApi.list())
    .catch(() => []);
  const named = teams.some((team) => team.id);
  const groups =
    !named && (news.canManage || news.canReadAll)
      ? await identityApi.listGroups().catch(() => [])
      : [];
  const idOf = new Map(groups.map((group) => [group.path, group.id]));
  for (const team of teams) {
    const id = team.id ?? idOf.get(team.path);
    if (id && !byId.has(id)) {
      byId.set(id, {
        id,
        code: team.team,
        label: teamLabel({ code: team.team, displayName: team.displayName }),
      });
    }
  }
  return [...byId.values()].sort((a, b) => a.label.localeCompare(b.label, 'tr'));
}

/** The Events, Seasons and Teams the editor offers; each list stands without the others. */
export function useNewsOptions(news: NewsCapabilities): NewsOptions {
  const [options, setOptions] = useState<NewsOptions>({ events: [], seasons: [], teams: [] });
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      eventsApi.list().catch(() => [] as CoreEvent[]),
      seasonsApi.list().catch(() => [] as Season[]),
      relatedTeamOptions(news).catch(() => [] as NewsTeamOption[]),
    ]).then(([events, seasons, teams]) => {
      if (cancelled) return;
      setOptions({
        events: events
          .filter((event) => event.status !== 'draft')
          .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? '')),
        seasons,
        teams,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [news]);
  return options;
}
