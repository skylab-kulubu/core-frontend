'use client';

import { DataListTitle, cn } from '@skylab-kulubu/skylcn-ui';
import { useCallback, useEffect, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { EmptyState } from '@/components/chrome/PageState';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { StatusChip } from '@/components/chrome/StatusChip';
import { ProblemError } from '@/lib/api/core';
import { ticketsApi, type Ticket } from '@/lib/api/tickets';
import { coreProblemMessage } from '@/lib/core-problems';
import { hasCheckIn } from '@/lib/roster-insights';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { CardSection } from './UserCardView';

function dayOf(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The Event's start, or the Ticket's when the Event has none: newest first. */
function when(ticket: Ticket): number {
  const at = Date.parse(ticket.event?.startDate ?? ticket.createdAt);
  return Number.isNaN(at) ? 0 : at;
}

/**
 * The person's active Tickets on the Events the reader may read (core `POST /v1/tickets/search`):
 * the account's and those written as a guest with its e-mail address, each once. A row opens
 * the Ticket on its Event.
 */
export function PersonTickets({ userId, email }: { userId: string; email?: string }) {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const reads = [ticketsApi.search({ userId })];
      if (email?.trim()) reads.push(ticketsApi.search({ email }));
      const found = new Map<string, Ticket>();
      for (const list of await Promise.all(reads)) {
        for (const ticket of list) if (!found.has(ticket.id)) found.set(ticket.id, ticket);
      }
      setTickets([...found.values()].sort((a, b) => when(b) - when(a)));
    } catch (err) {
      setError(
        err instanceof ProblemError && err.status === 403
          ? 'Bu kişinin biletlerini okuma yetkin yok.'
          : coreProblemMessage(err, 'Biletler yüklenemedi'),
      );
    }
  }, [userId, email]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <CardSection title="Biletler" count={tickets?.length}>
      {error ? (
        <EmptyState kind="failed" title={error} onRetry={() => void load()} />
      ) : tickets === null ? (
        <PageSkeleton variant="list" />
      ) : tickets.length === 0 ? (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          Okuyabildiğin etkinliklerde bileti yok.
        </p>
      ) : (
        <DataList
          aria-label="Biletler"
          rows={tickets}
          getRowId={(ticket) => ticket.id}
          rowHref={(ticket) =>
            `/events/${encodeURIComponent(ticket.eventId)}/tickets/${encodeURIComponent(ticket.id)}`
          }
          rowLabel={(ticket) => ticket.event?.name ?? 'Etkinlik'}
          columns={[
            {
              id: 'event',
              width: 'minmax(0,1fr)',
              header: 'Etkinlik',
              cell: (ticket) => (
                <DataListTitle
                  title={ticket.event?.name ?? 'Etkinlik'}
                  subtitle={ticket.code ? `Bilet ${ticket.code}` : undefined}
                />
              ),
            },
            {
              id: 'kind',
              width: '7rem',
              header: 'Tür',
              from: 'sm',
              cell: (ticket) =>
                ticket.ticketType === 'GUEST' ? (
                  <StatusChip kind="guest" />
                ) : (
                  <StatusChip kind="member" />
                ),
            },
            {
              id: 'in',
              width: '7rem',
              header: 'Giriş',
              cell: (ticket) =>
                hasCheckIn(ticket) ? (
                  <StatusChip kind="checked-in" />
                ) : (
                  <span className={cn('text-subtle-foreground', TEXT_SECONDARY)}>—</span>
                ),
            },
            {
              id: 'at',
              width: '8rem',
              header: 'Kayıt',
              from: 'md',
              align: 'end',
              cell: (ticket) => (
                <span className={cn('text-secondary-foreground tabular-nums', TEXT_SECONDARY)}>
                  {dayOf(ticket.createdAt)}
                </span>
              ),
            },
          ]}
        />
      )}
    </CardSection>
  );
}
