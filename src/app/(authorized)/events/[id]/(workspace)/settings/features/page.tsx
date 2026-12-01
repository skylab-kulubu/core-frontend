'use client';

import { ListItem, ListPanel } from '@skylab-kulubu/skylcn-ui';
import { FileText, Gift, type LucideIcon } from 'lucide-react';
import { useEventWorkspace } from '@/components/scheduling/EventWorkspace';
import {
  EventCardFrame,
  EventSettingsCards,
} from '@/components/scheduling/settings/EventSettingsCard';
import { eventTabHref } from '@/lib/event-workspace';

type Part = { key: string; icon: LucideIcon; title: string; state?: string; href: string };

/**
 * Ayarlar › Özellikler: the parts an event may not use. Each opens its page; once the event has
 * some (a file, a raffle), the part takes its place in the event's menu.
 */
export default function EventFeaturesSettingsPage() {
  const { event, raffleCount, canAssign, canMutate } = useEventWorkspace();
  const files = event.files?.length ?? event.fileCount ?? 0;
  const videos = event.videos?.length ?? event.videoCount ?? 0;
  const media = [files ? `${files} dosya` : '', videos ? `${videos} video` : '']
    .filter(Boolean)
    .join(' · ');
  const parts: Part[] = [
    {
      key: 'content',
      icon: FileText,
      title: 'Dosyalar',
      state: media || 'Kullanılmıyor',
      href: eventTabHref(event.id, 'content'),
    },
    ...(canMutate || canAssign
      ? [
          {
            key: 'raffles',
            icon: Gift,
            title: 'Çekiliş',
            state:
              raffleCount === null
                ? undefined
                : raffleCount
                  ? `${raffleCount} çekiliş`
                  : 'Kullanılmıyor',
            href: eventTabHref(event.id, 'raffles'),
          },
        ]
      : []),
  ];
  return (
    <EventSettingsCards>
      <EventCardFrame id="ozellikler" title="Ek bölümler">
        <ListPanel status={{ kind: 'ready' }}>
          {parts.map(({ key, icon: Icon, title, state, href }) => (
            <ListItem
              key={key}
              href={href}
              title={title}
              subtitle={state}
              leading={<Icon className="text-subtle-foreground size-4 shrink-0" aria-hidden />}
            />
          ))}
        </ListPanel>
      </EventCardFrame>
    </EventSettingsCards>
  );
}
