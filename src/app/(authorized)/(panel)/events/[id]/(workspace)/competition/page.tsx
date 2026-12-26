'use client';

import { useState } from 'react';
import { ListItem } from '@/components/chrome/ListItem';
import { ListPanel } from '@/components/chrome/ListPanel';
import { EmptyState } from '@/components/chrome/PageState';
import { SectionHeading } from '@/components/chrome/PanelChart';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useRetryFocus } from '@/components/chrome/use-retry-focus';
import { personLabel } from '@/components/identity/PersonPick';
import { CompetitionBoard } from '@/components/scheduling/CompetitionBoard';
import { useEventWorkspace } from '@/components/scheduling/EventWorkspace';
import { useAuth } from '@/context/AuthContext';
import { formatPoints } from '@/lib/api/competitions';
import { canManageCompetitors } from '@/lib/auth/groups';
import { useCapabilities } from '@/lib/capabilities-context';
import { personExpiry } from '@/lib/event-organizers';
import { eventTabHref } from '@/lib/event-workspace';
import { listStatus } from '@/lib/list-status';
import { knowsSeries } from '@/lib/series-view';
import { eventDecision } from '@/lib/use-app-can';

/**
 * Yarışma tab: the event's competitions in core's competition module (ADR-0068). The records of
 * the old competitor list stay readable below while an event still has them.
 */
export default function EventCompetitionPage() {
  const {
    event,
    competitors,
    competitorsFailed,
    personById,
    canMutate,
    canCompetitors,
    canTickets,
    canBindCertificate,
    canRevokeCertificate,
    reload,
  } = useEventWorkspace();
  const { place, retry } = useRetryFocus();
  const capabilities = useCapabilities();
  const { user } = useAuth();
  // core's competition.manage for the Owner team; the competitor right when it cannot be read
  const canManage = eventDecision(capabilities, event, 'competition.manage', canCompetitors);
  // Archiving is the organizers' (ADMIN, YK, the Leaders, a Co-organizer person), never the
  // members' team setting: core's competition.archive; when it cannot be read, the group rule
  // for the organizers alone (not the Event's competition.manage, which the setting widens)
  const canArchive = eventDecision(
    capabilities,
    event,
    'competition.archive',
    canManageCompetitors(user?.groups ?? [], event.ownerTeam),
  );
  const [legacy, setLegacy] = useState(false);

  return (
    <div ref={place} tabIndex={-1} className="space-y-6 outline-hidden">
      <CompetitionBoard
        eventId={event.id}
        canManage={canManage}
        canArchive={canArchive}
        canReadTickets={canTickets}
        // Who edits the event chooses its certificate templates too (core)
        certificateRights={{
          bindTemplate: canMutate || canBindCertificate,
          revoke: canRevokeCertificate,
        }}
        seriesEvent={knowsSeries(capabilities) ? event : null}
        eventDated={personExpiry(event) !== null}
        // A judge's rights end with those of the staff
        judgesUntil={personExpiry(event)}
      />
      {competitorsFailed ? (
        <EmptyState
          kind="failed"
          title="Eski yarışmacı kayıtları yüklenemedi"
          onRetry={() => retry(reload)}
        />
      ) : competitors.length ? (
        <section aria-label="Eski yarışmacı kayıtları" className="space-y-2">
          <SectionHeading
            title="Eski yarışmacı kayıtları"
            meta={`${competitors.length} kişi`}
            actions={
              <button
                type="button"
                className="text-skylab-300 text-[13px]/5 hover:underline"
                aria-expanded={legacy}
                onClick={() => setLegacy((open) => !open)}
              >
                {legacy ? 'Gizle' : 'Göster'}
              </button>
            }
          />
          {legacy ? (
            <ListPanel
              status={listStatus({
                loading: false,
                rowCount: competitors.length,
                emptyMessage: '',
              })}
            >
              {competitors.map((row) => {
                const person = personById.get(row.userId);
                return (
                  <ListItem
                    key={row.id}
                    href={`${eventTabHref(event.id, 'competition')}/${encodeURIComponent(row.id)}`}
                    title={person ? personLabel(person) : row.userId}
                    subtitle={
                      row.score !== undefined ? `${formatPoints(row.score)} puan` : 'Puansız'
                    }
                    trailing={row.isWinner ? <StatusChip kind="winner" /> : undefined}
                  />
                );
              })}
            </ListPanel>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
