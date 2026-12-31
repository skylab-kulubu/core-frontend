'use client';

import { buttonVariants, cn } from '@skylab-kulubu/skylcn-ui';
import { DoorOpen, MonitorPlay, QrCode } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Forbidden } from '@/components/chrome/PageState';
import { StateCard } from '@/components/chrome/StateCard';
import { useAttendanceDisplays } from '@/components/scheduling/AttendanceDisplays';
import { DoorStaffStatsCard } from '@/components/scheduling/DoorStaffStatsCard';
import { DoorStaffField, EntryModeField } from '@/components/scheduling/EventEditor';
import { useEditsDoorStaff, useEventWorkspace } from '@/components/scheduling/EventWorkspace';
import {
  EventCardFrame,
  EventSettingsCard,
} from '@/components/scheduling/settings/EventSettingsCard';
import { SessionQrDrawer, sessionForQr } from '@/components/scheduling/SessionQrDrawer';
import { VenueEntrySummaryCard } from '@/components/scheduling/VenueEntrySummaryCard';
import type { EventSession } from '@/lib/api/sessions';
import { displayCreateBlock } from '@/lib/attendance-displays';
import { refusedDoorStaff } from '@/lib/core-problems';
import { EVENT_CARDS, eventDoorHref } from '@/lib/event-workspace';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * Kapı: the way into the scanning page (which stays at /door, full screen, for the door staff's
 * saved links), the session QR, for who edits the event the door's layout and its staff, and who
 * wrote what at the door (every door staff for who reads the tickets, one's own for the door staff),
 * and how many came into the venue each day.
 */
export default function EventCheckinPage() {
  const { event, days, sessions, canDesk, canDoor, canMutate, canTickets, editor } =
    useEventWorkspace();
  const editsDoorStaff = useEditsDoorStaff();
  const [qrSession, setQrSession] = useState<EventSession | null>(null);
  const qrTarget = sessionForQr(sessions);
  const displays = useAttendanceDisplays({
    eventId: event.id,
    sessions,
    canRead: canDoor || canTickets,
    canWrite: canDoor,
    createBlock: displayCreateBlock(event),
  });

  // Who only reads the tickets (DK) gets the counts and the screen links' list: no scanning, no QR
  if (!canDesk && !canMutate && !canTickets) return <Forbidden />;

  return (
    <div className="flex max-w-3xl min-w-0 flex-col gap-4">
      {canDesk || (qrTarget && canMutate) || displays.shown ? (
        <EventCardFrame id="tarama" title="Tarama">
          {canDesk || canMutate ? (
            <p className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
              Bilet okutma, kapıda kayıt ve misafir QR’ı tarama sayfasında.
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {canDesk ? (
              <Link
                href={eventDoorHref(event.id)}
                className={cn(buttonVariants({ variant: 'primary', size: 'sm' }), BUTTON_TEXT)}
              >
                <DoorOpen aria-hidden />
                Taramayı aç
              </Link>
            ) : null}
            {qrTarget && (canDesk || canMutate) ? (
              <button
                type="button"
                className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), BUTTON_TEXT)}
                onClick={() => setQrSession(qrTarget)}
              >
                <QrCode aria-hidden />
                Oturum QR
              </button>
            ) : null}
            {displays.shown ? (
              <button
                type="button"
                className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), BUTTON_TEXT)}
                onClick={() => displays.open()}
              >
                <MonitorPlay aria-hidden />
                Yoklama ekranı
              </button>
            ) : null}
          </div>
        </EventCardFrame>
      ) : null}
      {canMutate && !editor.ready ? <StateCard title="Yükleniyor…" isLoading /> : null}
      {canMutate && editor.ready ? (
        <EventSettingsCard id={EVENT_CARDS.entryMode} title="Kapı düzeni" fields={['entryMode']}>
          {(fields) => <EntryModeField {...fields} />}
        </EventSettingsCard>
      ) : null}
      {editsDoorStaff && editor.ready ? (
        <EventSettingsCard
          id={EVENT_CARDS.doorStaff}
          title="Kapı görevlileri"
          fields={['doorStaffIds']}
        >
          {(fields, refusal) => (
            <DoorStaffField
              {...fields}
              eventId={event.id}
              refusedId={refusedDoorStaff(refusal)}
              label={false}
            />
          )}
        </EventSettingsCard>
      ) : null}
      {canTickets || canDesk ? (
        <DoorStaffStatsCard eventId={event.id} eventName={event.name} canExport={canTickets} />
      ) : null}
      {canTickets || canDesk ? <VenueEntrySummaryCard eventId={event.id} days={days} /> : null}
      <SessionQrDrawer
        session={qrSession}
        sessions={sessions}
        canDesk={canDesk}
        onClose={() => setQrSession(null)}
        onDisplays={displays.shown ? () => displays.open() : undefined}
      />
      {displays.drawer}
    </div>
  );
}
