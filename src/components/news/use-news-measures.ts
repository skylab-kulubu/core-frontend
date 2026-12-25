'use client';

import { useCallback, useEffect, useState } from 'react';
import { ProblemError } from '@/lib/api/core';
import { newsMeasuresApi, type NewsMeasures } from '@/lib/api/news-measures';

/** The sections the list has a column for. */
export type MeasuredSection = 'email' | 'links';
const SECTIONS: readonly MeasuredSection[] = ['email', 'links'];

/**
 * The sections core has sent to this browser: their columns are there from the first draw on the
 * next visit, instead of coming in after the rows each time.
 */
const SEEN_KEY = 'skylab.admin.news.measured';

function savedSections(): readonly MeasuredSection[] {
  try {
    const saved = (window.localStorage.getItem(SEEN_KEY) ?? '').split(',');
    return SECTIONS.filter((section) => saved.includes(section));
  } catch {
    // Storage can be unavailable: the columns come with the numbers
    return [];
  }
}

function saveSections(sections: readonly MeasuredSection[]) {
  try {
    window.localStorage.setItem(SEEN_KEY, sections.join(','));
  } catch {
    // Not remembering is fine
  }
}

/** An older core has no such route: it answers 404, and reads the list's `measures` as an id (400). */
const noRoute = (error: unknown) =>
  error instanceof ProblemError && (error.status === 404 || error.status === 400);

/**
 * What came of the News in `ids` (the published rows on screen), asked for apart from the list,
 * which does not wait for it. `sections` are those core tells of; `of` answers undefined until
 * core did and null for a News it told nothing about.
 */
export function useNewsMeasures(ids: readonly string[]) {
  const [held, setHeld] = useState<ReadonlyMap<string, NewsMeasures | null>>(new Map());
  const [sections, setSections] = useState<readonly MeasuredSection[]>([]);
  useEffect(() => setSections(savedSections()), []);

  const asked = ids.join(',');
  useEffect(() => {
    if (!asked) return;
    let cancelled = false;
    const rows = asked.split(',');
    newsMeasuresApi.list(rows).then(
      (answer) => {
        if (cancelled) return;
        const items = answer?.items ?? [];
        const byId = new Map(items.map((item) => [item.newsId, item]));
        setHeld(
          (was) => new Map([...was, ...rows.map((id) => [id, byId.get(id) ?? null] as const)]),
        );
        const known = savedSections();
        const told = SECTIONS.filter(
          (section) => known.includes(section) || items.some((item) => item[section]),
        );
        saveSections(told);
        setSections(told);
      },
      (error) => {
        if (cancelled) return;
        // What was read before stays; a row never read says nothing is known
        setHeld((was) => new Map([...rows.map((id) => [id, null] as const), ...was]));
        if (!noRoute(error)) return;
        saveSections([]);
        setSections([]);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [asked]);

  return { sections, of: (id: string) => held.get(id) };
}

export type RecordMeasures =
  /** `none`: never published, or nothing to tell yet; `older`: core has no such route. */
  { status: 'loading' | 'none' | 'older' | 'failed' } | { status: 'ready'; measures: NewsMeasures };

/** What came of one News; `id` is null for one that was never published. */
export function useRecordMeasures(id: string | null): RecordMeasures & { retry: () => void } {
  const [read, setRead] = useState<{ id: string; answer: RecordMeasures } | null>(null);
  const [round, setRound] = useState(0);
  const retry = useCallback(() => {
    setRead(null);
    setRound((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const keep = (answer: RecordMeasures) => {
      if (!cancelled) setRead({ id, answer });
    };
    newsMeasuresApi.get(id).then(
      (measures) =>
        keep(
          measures?.email || measures?.links ? { status: 'ready', measures } : { status: 'none' },
        ),
      (error) => keep({ status: noRoute(error) ? 'older' : 'failed' }),
    );
    return () => {
      cancelled = true;
    };
  }, [id, round]);

  if (!id) return { status: 'none', retry };
  return { ...(read?.id === id ? read.answer : { status: 'loading' as const }), retry };
}
