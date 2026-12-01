'use client';

import { TabsNav } from '@skylab-kulubu/skylcn-ui';
import { usePathname } from 'next/navigation';
import { useEventWorkspace } from '@/components/scheduling/EventWorkspace';
import { EVENT_SETTINGS_PAGES, eventSettingsHref } from '@/lib/event-workspace';

/**
 * The event's Ayarlar as tabs: one item in the event's menu, each page of it a tab (each address
 * stays its own). Who may not edit the event gets no tabs: its pages say so.
 */
export function EventSettingsTabs() {
  const { event, canMutate } = useEventWorkspace();
  // The page's own part of the address: /events/[id]/settings/<page>
  const open = (usePathname() ?? '').replace(/\/$/, '').split('/').pop();
  if (!canMutate) return null;
  const page = EVENT_SETTINGS_PAGES.find((row) => row.key === open) ?? EVENT_SETTINGS_PAGES[0];
  return (
    <TabsNav
      aria-label="Ayarlar"
      className="mb-4"
      items={EVENT_SETTINGS_PAGES.map((row) => ({
        href: eventSettingsHref(event.id, row.key),
        label: row.label,
      }))}
      activeHref={eventSettingsHref(event.id, page.key)}
    />
  );
}
