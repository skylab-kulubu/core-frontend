'use client';

import {
  Award,
  ClipboardList,
  DoorOpen,
  FileText,
  Gift,
  LayoutDashboard,
  Mail,
  Settings2,
  Trophy,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Command, CommandBar, CommandMenu } from '@/components/chrome/object-page/CommandBar';
import { ObjectPage, ObjectPageHeader } from '@/components/chrome/object-page/ObjectPage';
import { StatusChip } from '@/components/chrome/StatusChip';
import type { CoreEvent } from '@/lib/api/events';
import { eventInitials, eventWhenLong } from '@/lib/event-overview';
import {
  eventDoorHref,
  eventSettingsHref,
  eventTabHref,
  type EventPage,
  type EventTab,
} from '@/lib/event-workspace';
import { eventDisplayStatus } from '@/lib/events-view';

/** The event's pages as its menu names them. */
export const EVENT_TAB_LABELS: Record<EventTab, string> = {
  overview: 'Genel bakış',
  participants: 'Katılımcılar',
  program: 'Program',
  checkin: 'Kapı',
  competition: 'Yarışma',
  emails: 'Postalar',
  certificates: 'Sertifikalar',
  content: 'Dosyalar',
  raffles: 'Çekiliş',
};

/** The icon before each page's name in the menu; the one the panel draws for it elsewhere. */
const EVENT_TAB_ICONS: Record<EventTab, LucideIcon> = {
  overview: LayoutDashboard,
  participants: Users,
  program: ClipboardList,
  checkin: DoorOpen,
  competition: Trophy,
  emails: Mail,
  certificates: Award,
  content: FileText,
  raffles: Gift,
};

/** The menu's one item for the event's own settings; its pages are tabs on the page. */
export const EVENT_SETTINGS_LABEL = 'Ayarlar';

/** What the reader may open, and the counts written beside each page. */
export type EventShellPages = {
  participants: boolean;
  certificates: boolean;
  /** Dosyalar: once the event has files (or while it is open, reached from Ayarlar › Özellikler). */
  content: boolean;
  competition: boolean;
  /** Çekiliş: once the event has a raffle (or while it is open). */
  raffles: boolean;
  /** The scanning page (/door), the bar's Kapı command. */
  door: boolean;
  /** Kapı in the menu: the door's layout, staff and QR. */
  checkin: boolean;
  /** Ayarlar: who edits the event. */
  settings: boolean;
  /** Postalar: who edits the event, and who reads every event (its feedback form, read only). */
  emails: boolean;
  counts: Partial<Record<EventTab, number>>;
};

export type EventShellProps = {
  event: CoreEvent;
  coverSrc?: string;
  /** The open page. */
  page: EventPage;
  pages: EventShellPages;
  /** How many applied, when the reader may see it; written among the badges. */
  registrations?: number;
  /** "Yayınla", when the event may be published now. */
  publish?: ReactNode;
  /** Mails the registrations, when the reader may. */
  onMail?: () => void;
  mailing?: boolean;
  /** Kopyala, Taslağa al, Kayıtları kapat, İptal et, Sil… as menu items. */
  menuItems: ReactNode[];
  /** Cancellation, copy and error bands under the header. */
  notices: ReactNode;
  /**
   * The open page is one list (Katılımcılar' Liste): the list fits the screen. The band is one
   * line on all of Katılımcılar' parts (Liste, Grafikler, Kayıt ayarları), so their tab row
   * stays where it is from one to the next.
   */
  listPage?: boolean;
  children: ReactNode;
};

/** The open page's name after the event's, and the menu item marked current. */
function openPage(eventId: string, page: EventPage): { section?: string; href: string } {
  // Every settings page is a tab of the one Ayarlar item
  if (page.kind === 'settings') {
    return { section: EVENT_SETTINGS_LABEL, href: eventSettingsHref(eventId) };
  }
  return {
    section: page.tab === 'overview' ? undefined : EVENT_TAB_LABELS[page.tab],
    // Kayıt ayarları is a part of Katılımcılar: the menu marks Katılımcılar
    href: eventTabHref(eventId, page.tab),
  };
}

/**
 * An event as an object page (the admin centre's resource page): its cover band, a bar of
 * written commands, and the event's own menu on the left: the overview, the pages of its work in
 * the order they are used, and Ayarlar last. Each page keeps its own settings; the event's name,
 * time, team and look sit under Ayarlar. Dosyalar and Çekiliş take no place until the event has
 * some. While the event runs, the door is the command to use and is drawn as the main one. Past
 * the overview, the cover shrinks on a phone so the open page starts higher.
 */
export function EventShell({
  event,
  coverSrc,
  page,
  pages,
  registrations,
  publish,
  onMail,
  mailing,
  menuItems,
  notices,
  listPage = false,
  children,
}: EventShellProps) {
  const status = eventDisplayStatus(event);
  const item = (tab: EventTab) => ({
    href: eventTabHref(event.id, tab),
    label: EVENT_TAB_LABELS[tab],
    icon: EVENT_TAB_ICONS[tab],
    badge: pages.counts[tab],
  });
  const sections = [
    { items: [item('overview')] },
    {
      items: [
        ...(pages.participants ? [item('participants')] : []),
        item('program'),
        ...(pages.checkin ? [item('checkin')] : []),
        ...(pages.emails ? [item('emails')] : []),
        ...(pages.certificates ? [item('certificates')] : []),
        ...(pages.competition ? [item('competition')] : []),
        ...(pages.raffles ? [item('raffles')] : []),
        ...(pages.content ? [item('content')] : []),
      ],
    },
    {
      items: pages.settings
        ? [{ href: eventSettingsHref(event.id), label: EVENT_SETTINGS_LABEL, icon: Settings2 }]
        : [],
    },
  ].filter((section) => section.items.length > 0);
  const open = openPage(event.id, page);
  const facts = [event.location, eventWhenLong(event)].filter(Boolean).join(' · ');

  return (
    <ObjectPage
      header={
        <ObjectPageHeader
          eyebrow={`Etkinlik · ${event.ownerTeam || 'Genel'}`}
          title={event.name}
          section={open.section}
          cover={{ src: coverSrc, initials: eventInitials(event.name) }}
          compact={!(page.kind === 'tab' && page.tab === 'overview')}
          line={listPage || (page.kind === 'tab' && page.tab === 'participants')}
          badges={
            <>
              <StatusChip kind={status} />
              {event.active && event.registrationOpen === false ? (
                <StatusChip kind="neutral" label="Kayıt kapalı" />
              ) : null}
              {event.active && event.registrationOpen ? (
                <StatusChip kind="active" label="Kayıt açık" />
              ) : null}
              {registrations !== undefined ? (
                <StatusChip kind="neutral" label={`${registrations} kayıt`} />
              ) : null}
            </>
          }
          meta={facts || undefined}
        />
      }
      commands={
        <CommandBar label="Etkinlik komutları">
          {pages.door && status === 'live' ? (
            <Command icon={DoorOpen} label="Kapı" href={eventDoorHref(event.id)} primary />
          ) : null}
          {publish}
          {pages.door && status !== 'live' ? (
            <Command icon={DoorOpen} label="Kapı" href={eventDoorHref(event.id)} />
          ) : null}
          {onMail ? (
            <Command icon={Mail} label="E-posta gönder" onClick={onMail} disabled={mailing} />
          ) : null}
          <CommandMenu items={menuItems} />
        </CommandBar>
      }
      notices={notices}
      fit={listPage}
      menu={{
        label: 'Etkinlik',
        sections,
        activeHref: open.href,
      }}
    >
      {children}
    </ObjectPage>
  );
}
