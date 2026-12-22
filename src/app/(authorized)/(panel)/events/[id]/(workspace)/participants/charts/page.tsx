'use client';

import { LoadError } from '@/components/chrome/LoadError';
import { StateCard } from '@/components/chrome/StateCard';
import { useEventWorkspace } from '@/components/scheduling/EventWorkspace';
import { RosterCharts } from '@/components/scheduling/roster/RosterOverview';

/** Katılımcılar › Grafikler: registrations over time, the door, and guests against members. */
export default function EventParticipantChartsPage() {
  const { tickets, ticketsFailed, canTickets, reload } = useEventWorkspace();
  if (!canTickets) {
    return <StateCard title="Katılımcıları görme yetkin yok" tone="danger" />;
  }
  if (ticketsFailed) return <LoadError title="Kayıtlar yüklenemedi" onRetry={reload} />;
  if (!tickets.length) return <StateCard title="Henüz kayıt yok" />;
  return <RosterCharts tickets={tickets} />;
}
