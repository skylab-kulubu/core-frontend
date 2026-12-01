'use client';

import { TabsNav } from '@skylab-kulubu/skylcn-ui';
import { usePathname } from 'next/navigation';
import { useEventWorkspace } from '@/components/scheduling/EventWorkspace';
import {
  eventParticipantChartsHref,
  eventRegistrationSettingsHref,
  eventTabHref,
} from '@/lib/event-workspace';

/**
 * Katılımcılar's parts: the list, its charts, and the settings of registering (form, capacity,
 * ticket) for who edits the event. A reader with the list alone sees no tabs.
 */
export function ParticipantsTabs() {
  const { event, canMutate, canTickets } = useEventWorkspace();
  const pathname = (usePathname() ?? '').replace(/\/$/, '');
  const list = eventTabHref(event.id, 'participants');
  const settings = eventRegistrationSettingsHref(event.id);
  const charts = eventParticipantChartsHref(event.id);
  const items = [
    { href: list, label: 'Liste' },
    ...(canMutate ? [{ href: settings, label: 'Kayıt ayarları' }] : []),
    ...(canTickets ? [{ href: charts, label: 'Grafikler' }] : []),
  ];
  // One part alone needs no tabs
  if (items.length < 2) return null;
  const active = pathname.endsWith('/settings')
    ? settings
    : pathname.endsWith('/charts')
      ? charts
      : list;
  return <TabsNav aria-label="Katılımcılar" className="mb-4" items={items} activeHref={active} />;
}
