'use client';

import { Button, Progress, Section, StatCard, cn } from '@skylab-kulubu/skylcn-ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useEventWorkspace } from '@/components/scheduling/EventWorkspace';
import { eventReadiness } from '@/lib/event-overview';
import { eventTabHref, type EventTab } from '@/lib/event-workspace';
import { attendanceFinalizeOpen, eventDisplayStatus } from '@/lib/events-view';
import { eventParticipantsViewHref } from '@/lib/participant-views';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import {
  EventFacts,
  ReadinessList,
  SessionNowNext,
  ShareLinks,
  ToDoList,
  attendanceFigures,
  type ToDo,
} from './OverviewParts';

/** What the overview reads, worked out once. */
function useOverview() {
  const ws = useEventWorkspace();
  const { event, sessions, tickets } = ws;
  const status = eventDisplayStatus(event);
  const href = (tab: EventTab) => eventTabHref(event.id, tab);
  const readiness = eventReadiness(event, sessions.length);
  const certificate = ws.canCertificates ? ws.certificateSummary : { summary: null, failed: false };
  const hasRule = Boolean(event.attendanceRule && event.attendanceRule !== 'none');
  return { ws, event, status, href, readiness, certificate, hasRule };
}

type Overview = ReturnType<typeof useOverview>;

/** A section's way into its page, at the end of its header: "Program →". */
function SectionLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Button size="sm" variant="ghost" render={<Link href={href} />}>
      {children}
      <ArrowRight aria-hidden />
    </Button>
  );
}

/** "5/6 hazır" over a bar, and what the draft has and lacks. */
function PublishReadiness({ o }: { o: Overview }) {
  const done = o.readiness.filter((item) => item.done).length;
  return (
    <Section
      title="Yayına hazırlık"
      action={
        <span className={`text-subtle-foreground tabular-nums ${TEXT_SECONDARY}`}>
          {done}/{o.readiness.length} hazır
        </span>
      }
    >
      <div className="space-y-3">
        {/* The count is in the header: the bar writes no share of its own */}
        <Progress
          value={done}
          max={o.readiness.length}
          showValue={false}
          aria-label="Yayına hazırlık"
        />
        <ReadinessList items={o.readiness} columns={4} />
      </div>
    </Section>
  );
}

/** What runs now and next; before and after the event, its programme in one line. */
function Now({ o }: { o: Overview }) {
  const live = o.status === 'live';
  return (
    <Section
      title={live ? 'Şimdi' : 'Program'}
      action={<SectionLink href={o.href('program')}>{live ? 'Program' : 'Aç'}</SectionLink>}
    >
      <SessionNowNext
        sessions={o.ws.sessions}
        tickets={o.ws.tickets}
        ended={o.status === 'ended'}
        showEntries={o.ws.canTickets}
      />
    </Section>
  );
}

/** The four figures, each opening the page that lists them, Katılımcılar on the view they count. */
function Figures({ o }: { o: Overview }) {
  const { counts, entered } = attendanceFigures(o.ws.tickets);
  const participants = o.href('participants');
  const { capacity, waitlistCount } = o.event;
  const summary = o.certificate.summary;
  const cards = [
    <StatCard
      key="registered"
      href={participants}
      label="Kayıt"
      dot="brand"
      value={capacity > 0 ? `${counts.all} / ${capacity}` : counts.all}
      hint={waitlistCount ? `${waitlistCount} bekliyor` : undefined}
    />,
    <StatCard
      key="entered"
      href={eventParticipantsViewHref(o.event.id, 'checked-in')}
      label="Girdi"
      dot="success"
      value={entered}
    />,
    <StatCard
      key="unsent"
      href={eventParticipantsViewHref(o.event.id, 'unsent')}
      label="Bilet gitmedi"
      dot={counts.unsent ? 'warning' : 'neutral'}
      valueTone={counts.unsent ? 'warning' : 'default'}
      value={counts.unsent}
    />,
    // Who will get a certificate and has not yet, where the event gives them
    o.ws.canCertificates && o.hasRule ? (
      <StatCard
        key="certificates"
        href={o.href('certificates')}
        label="Sertifika alacak"
        dot="neutral"
        value={summary ? Math.max(0, summary.eligibleCount - summary.issuedCount) : '—'}
        hint={summary?.issuedCount ? `${summary.issuedCount} verildi` : undefined}
      />
    ) : null,
  ].filter(Boolean);
  return (
    <div
      role="group"
      aria-label="Sayılar"
      className={cn(
        'grid grid-cols-2 gap-2',
        cards.length === 4 ? 'lg:grid-cols-4' : 'lg:grid-cols-3',
      )}
    >
      {cards}
    </div>
  );
}

/** What is left on a published event: its missing parts, then the certificates once it is over. */
function ToDos({ o }: { o: Overview }) {
  const ended = o.status === 'ended';
  const summary = o.certificate.summary;
  // Attendance is closed once, after the event, and only where a certificate rule asks for it
  const finalize =
    ended &&
    o.hasRule &&
    o.ws.canIssueCertificate &&
    attendanceFinalizeOpen(o.event) &&
    summary !== null &&
    !summary.attendanceFinalizedAt;
  // Certificates are given once the event is over
  const toGive =
    ended && o.hasRule && summary ? Math.max(0, summary.eligibleCount - summary.issuedCount) : 0;
  const items: ToDo[] = [
    ...o.readiness
      .filter((item) => !item.done)
      .map((item) => ({
        key: item.key,
        title: item.todo ?? item.label,
        where: item.where,
        href: item.href,
      })),
    ...(finalize || toGive
      ? [
          {
            key: 'certificates-todo',
            title: finalize ? 'Katılımı kapat' : `${toGive} sertifika ver`,
            where: 'Sertifikalar',
            href: o.href('certificates'),
          },
        ]
      : []),
  ];
  return (
    <Section title="Yapılacaklar">
      {items.length ? (
        <ToDoList items={items} />
      ) : (
        <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Eksik yok</p>
      )}
    </Section>
  );
}

/**
 * The event's overview, after Forms' dashboard: what runs now, four figures that open their lists,
 * what is left to do and the links to hand out. Its details sit on their own pages (the
 * registrations and their charts in Katılımcılar, the settings in Ayarlar, the feedback form in
 * Postalar); a draft starts with what it lacks before it is published. Who reads the event without
 * editing it gets its facts (Bilgiler) where the editors' to-dos stand: they cannot open Ayarlar.
 */
export function EventOverview({ previous }: { previous: ReactNode }) {
  const o = useOverview();
  const { ws, event } = o;
  const draft = o.status === 'draft';
  const seasonName = ws.editor.seasons.find((season) => season.id === event.seasonId)?.name;
  const left = ws.canMutate ? (
    draft ? null : (
      <ToDos o={o} />
    )
  ) : (
    <Section title="Bilgiler">
      <EventFacts event={event} seasonName={seasonName} />
    </Section>
  );
  return (
    <div className="space-y-6">
      {previous}
      {draft ? <PublishReadiness o={o} /> : null}
      <Now o={o} />
      {ws.canTickets && !draft ? <Figures o={o} /> : null}
      {left || !draft ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {left}
          {draft ? null : (
            <Section title="Paylaş">
              <ShareLinks event={event} />
            </Section>
          )}
        </div>
      ) : null}
    </div>
  );
}
