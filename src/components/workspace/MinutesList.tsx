'use client';

import { DataListTitle, cn } from '@skylab-kulubu/skylcn-ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { workspacesApi, type FoundMinutes } from '@/lib/api/workspaces';
import {
  MINUTES_QUERY_MAX,
  minutesAbsence,
  minutesHref,
  minutesProblemMessage,
} from '@/lib/team-minutes';
import { dateLabel } from '@/lib/team-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

type Found = {
  /** This core keeps minutes; false until its first answer. */
  has: boolean;
  rows: FoundMinutes[] | null;
  error: string | null;
  reload: () => void;
};

/**
 * The Team's minutes the reader may read, those that hold `query` in the title, the agenda, the
 * notes or the decisions (core searches, the Turkish letters aside), the latest meeting first.
 */
export function useFoundMinutes(teamId: string, query: string, season: string): Found {
  const [state, setState] = useState<Omit<Found, 'reload'>>({
    has: false,
    rows: null,
    error: null,
  });
  const [round, setRound] = useState(0);
  const q = query.trim().slice(0, MINUTES_QUERY_MAX);
  useEffect(() => {
    if (!teamId) return;
    let live = true;
    workspacesApi
      .findMinutes(teamId, { q, season })
      .then((rows) => live && setState({ has: true, rows, error: null }))
      .catch((cause) => {
        if (!live) return;
        const off = minutesAbsence(cause) === 'off';
        setState({
          has: !off,
          rows: null,
          error: off ? null : minutesProblemMessage(cause, 'Tutanaklar yüklenemedi'),
        });
      });
    return () => {
      live = false;
    };
  }, [teamId, q, season, round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { ...state, reload };
}

/** Tutanaklar: the minutes found, each with the line that holds the text searched. */
export function MinutesList({
  teamId,
  found,
  filtered,
  onClear,
}: {
  teamId: string;
  found: Found;
  /** A text or a Season is chosen: an empty list is then a search without a result. */
  filtered: boolean;
  onClear: () => void;
}) {
  if (found.error) {
    return <EmptyState kind="failed" title={found.error} onRetry={found.reload} />;
  }
  if (!found.rows) {
    return <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>;
  }
  if (!found.rows.length) {
    return (
      <EmptyState
        kind={filtered ? 'no-results' : 'first-use'}
        title={filtered ? undefined : 'Tutanak yok'}
        onClear={onClear}
      />
    );
  }
  return (
    <DataList
      columns={[
        {
          id: 'title',
          width: 'minmax(0,1fr)',
          header: 'Tutanak',
          cell: (row: FoundMinutes) => (
            <DataListTitle
              title={
                <Link href={minutesHref(teamId, row.meetingId)} className="hover:underline">
                  {row.title}
                </Link>
              }
              subtitle={
                <span className={cn('text-muted-foreground block truncate', TEXT_SECONDARY)}>
                  <span className="md:hidden">
                    {dateLabel(row.startsAt)}
                    {row.excerpt ? ' · ' : ''}
                  </span>
                  {row.excerpt}
                </span>
              }
            />
          ),
        },
        {
          id: 'when',
          width: '13rem',
          from: 'md' as const,
          header: 'Toplantı',
          cell: (row: FoundMinutes) => (
            <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
              {dateLabel(row.startsAt)}
            </span>
          ),
        },
        {
          id: 'state',
          width: '7.5rem',
          header: 'Durum',
          cell: (row: FoundMinutes) => (
            <StatusChip
              kind={row.state === 'published' ? 'active' : 'draft'}
              label={row.state === 'published' ? 'Yayımlandı' : 'Taslak'}
            />
          ),
        },
      ]}
      rows={found.rows}
      getRowId={(row) => row.meetingId}
      rowLabel={(row) => row.title}
    />
  );
}
