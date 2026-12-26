'use client';

import { Button, FilterPills, cn } from '@skylab-kulubu/skylcn-ui';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Field } from '@/components/chrome/Field';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useRetryFocus } from '@/components/chrome/use-retry-focus';
import { competitionsApi, type EntrantCandidate } from '@/lib/api/competitions';
import { coreProblemMessage } from '@/lib/core-problems';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * The event's registrations a drawer picks from, searched by core. `atTheDoor`: it starts with
 * those who came in.
 */
export function useCandidates(competitionId: string, open: boolean, atTheDoor = true) {
  const [query, setQuery] = useState('');
  // null until the list is first read: nothing is known of it, so no "0"
  const [rows, setRows] = useState<EntrantCandidate[] | null>(null);
  const [onlyIn, setOnlyIn] = useState(atTheDoor);
  const [error, setError] = useState<string | null>(null);
  // The search whose answer the list shows; an older one that comes late is left out
  const search = useRef(0);
  const { place, retry } = useRetryFocus();

  const read = useCallback(async () => {
    const turn = ++search.current;
    try {
      const found = await competitionsApi.candidates(competitionId, query);
      if (turn === search.current) {
        setRows(found);
        setError(null);
      }
    } catch (err) {
      if (turn === search.current) {
        setError(coreProblemMessage(err, 'Kayıtlar yüklenemedi'));
      }
    }
  }, [competitionId, query]);
  // The search as it is now, for a save that ends after the reader typed on
  const latestRead = useRef(read);
  useEffect(() => {
    latestRead.current = read;
  }, [read]);

  useEffect(() => {
    if (!open) return;
    const handle = window.setTimeout(() => void read(), 250);
    return () => {
      search.current += 1;
      window.clearTimeout(handle);
    };
  }, [open, read]);

  useEffect(() => {
    // Anew at each opening and closing
    setQuery('');
    setError(null);
  }, [open]);

  const free = rows?.filter((row) => !row.entrant);
  return {
    query,
    setQuery,
    onlyIn,
    setOnlyIn,
    /** Those not in the competition yet; undefined until the list is first read. */
    free,
    shown: free?.filter((row) => !onlyIn || row.checkedIn) ?? [],
    error,
    readAgain: () => latestRead.current(),
    retry: () => retry(read),
    /** What holds the list: the keyboard goes on from it once "Tekrar dene" is gone. */
    place,
  };
}

/** The registrations with a box each, below a search and who is shown. */
export function CandidateList({
  candidates,
  picked,
  onPick,
  onPickAll,
  participantsHref,
  children,
}: {
  candidates: ReturnType<typeof useCandidates>;
  picked: { has: (ticketId: string) => boolean };
  onPick: (row: EntrantCandidate, on: boolean) => void;
  /** Picks everyone shown; not offered without it. */
  onPickAll?: (shown: EntrantCandidate[]) => void;
  /**
   * The event's Katılımcılar, for who may open it; left out while something is picked, as the
   * link would leave the drawer without asking.
   */
  participantsHref?: string;
  /** Between the filter and the list: what is wrong with either. */
  children?: ReactNode;
}) {
  const { free, shown, onlyIn } = candidates;
  // Searched, and not among those who only did not come in either
  const notFound = candidates.query.trim() !== '' && !free?.length;
  return (
    <>
      <Field
        type="search"
        aria-label="Kayıt ara"
        placeholder="Ad"
        value={candidates.query}
        onChange={(change) => candidates.setQuery(change.target.value)}
      />
      <div className="flex items-center justify-between gap-2">
        <FilterPills
          aria-label="Kimler"
          value={onlyIn ? 'in' : 'all'}
          onValueChange={(value) => candidates.setOnlyIn(value === 'in')}
          options={[
            {
              value: 'in',
              label: 'Kapıdan girenler',
              count: free?.filter((row) => row.checkedIn).length,
            },
            { value: 'all', label: 'Tümü', count: free?.length },
          ]}
        />
        {onPickAll && shown.length ? (
          <Button variant="ghost" size="sm" onClick={() => onPickAll(shown)}>
            Hepsini seç
          </Button>
        ) : null}
      </div>
      {children}
      {shown.length ? (
        <ul className="border-border-subtle divide-border-subtle divide-y rounded-lg border">
          {shown.map((row) => (
            <li key={row.ticketId}>
              <label className="hover:bg-accent flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2">
                <input
                  type="checkbox"
                  className="accent-skylab-400 size-4"
                  checked={picked.has(row.ticketId)}
                  onChange={(change) => onPick(row, change.target.checked)}
                />
                <span className="text-foreground min-w-0 flex-1 truncate text-sm">
                  {row.displayName}
                </span>
                {row.ticketType === 'GUEST' ? <StatusChip kind="guest" /> : null}
                {row.checkedIn ? <StatusChip kind="checked-in" /> : null}
              </label>
            </li>
          ))}
        </ul>
      ) : candidates.error || !free ? null : (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          {notFound ? (
            <>
              Eklenmemiş kayıt yok. Kaydı olmayan kişiyi önce{' '}
              {participantsHref ? (
                <Link href={participantsHref} className="text-skylab-300 hover:underline">
                  Katılımcılar
                </Link>
              ) : (
                'Katılımcılar'
              )}
              ’dan etkinliğin lideri ya da yönetim ekler.
            </>
          ) : onlyIn ? (
            'Kapıdan giren, eklenmemiş kayıt yok'
          ) : (
            'Eklenmemiş kayıt yok'
          )}
        </p>
      )}
    </>
  );
}
