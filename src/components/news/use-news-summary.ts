import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ProblemError } from '@/lib/api/core';
import { newsSummaryApi, type NewsYearSummary } from '@/lib/api/news-summary';

/**
 * core answered this browser a year's results before: the tab is there from the first draw, and
 * no page of the area asks for it again.
 */
const SEEN_KEY = 'skylab.admin.news.year';
const watchers = new Set<() => void>();
/** Stands in for the storage where there is none. */
let unsaved = false;

function seenBefore(): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return unsaved;
  }
}

function keepSeen(seen: boolean) {
  try {
    if (seen) window.localStorage.setItem(SEEN_KEY, '1');
    else window.localStorage.removeItem(SEEN_KEY);
  } catch {
    unsaved = seen;
  }
  watchers.forEach((tell) => tell());
}

function watch(tell: () => void) {
  watchers.add(tell);
  return () => {
    watchers.delete(tell);
  };
}

/** Whether core answered a year's results here before, as the tabs and the menu read it. */
export const useYearSeen = () => useSyncExternalStore(watch, seenBefore, () => false);

/** Whether "Sonuçlar" is among the area's tabs: core has it and answers this person. */
export function useYearTab(may: boolean): boolean {
  const seen = useYearSeen();
  useEffect(() => {
    if (!may || seenBefore()) return;
    newsSummaryApi.get().then(
      (summary) => {
        if (summary?.totals) keepSeen(true);
      },
      // Not there or not theirs; one that failed is asked for again with the next page
      () => undefined,
    );
  }, [may]);
  return may && seen;
}

export type YearAnswer =
  /** `none`: an older core; `denied`: not theirs; `unknown`: no such Season. */
  { status: 'none' | 'denied' | 'unknown' | 'failed' } | { status: 'ready'; data: NewsYearSummary };

function refusal(error: unknown): YearAnswer {
  if (!(error instanceof ProblemError)) return { status: 'failed' };
  if (error.status === 403) return { status: 'denied' };
  if (error.code === 'news_season_not_found' || error.code === 'invalid_query') {
    return { status: 'unknown' };
  }
  // An older core has no such route: it answers 404, or reads `measures` as an id (400)
  return { status: error.status === 404 || error.status === 400 ? 'none' : 'failed' };
}

/**
 * A year's results; null until core answers. The numbers of the last year stay while another is
 * read, and `loading` says that one is.
 */
export function useNewsYear(season: string) {
  const [held, setHeld] = useState<{ key: string; answer: YearAnswer } | null>(null);
  const [round, setRound] = useState(0);
  const retry = useCallback(() => setRound((value) => value + 1), []);
  const key = `${season}#${round}`;

  useEffect(() => {
    let cancelled = false;
    const keep = (answer: YearAnswer) => {
      if (answer.status === 'ready') keepSeen(true);
      if (answer.status === 'none' || answer.status === 'denied') keepSeen(false);
      if (!cancelled) setHeld({ key, answer });
    };
    newsSummaryApi.get(season || undefined).then(
      (data) => keep(data?.totals ? { status: 'ready', data } : { status: 'none' }),
      (error) => keep(refusal(error)),
    );
    return () => {
      cancelled = true;
    };
  }, [season, key]);

  const loading = held?.key !== key;
  // Numbers stay, dimmed, until the next ones; an answer without any does not
  const answer = held && (!loading || held.answer.status === 'ready') ? held.answer : null;
  return { answer, loading, retry };
}
