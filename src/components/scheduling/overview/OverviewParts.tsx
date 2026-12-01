'use client';

import {
  CopyButton,
  DescriptionList,
  IconButton,
  ListItem,
  ListPanel,
  cn,
  type DescriptionItem,
} from '@skylab-kulubu/skylcn-ui';
import { CheckCircle2, Circle, Link2, QrCode } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { QrPreview } from '@/components/chrome/QrPreview';
import type { CoreEvent } from '@/lib/api/events';
import type { EventSession } from '@/lib/api/sessions';
import type { Ticket } from '@/lib/api/tickets';
import { shortQrFileName, shortQrPath, shortQrUrl } from '@/lib/api/urls';
import {
  checkInsBySession,
  checkedInCount,
  eventShareLinks,
  sessionNowAndNext,
  eventWhenLong,
  sessionWhen,
  type ReadinessItem,
} from '@/lib/event-overview';
import { organizersLine } from '@/lib/event-organizers';
import { rosterViewCounts } from '@/lib/roster-insights';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const percent = (part: number, whole: number) =>
  whole ? `%${Math.round((part / whole) * 100)}` : '—';

/** The things an event needs, ticked when done; each open one goes where it is filled. */
export function ReadinessList({
  items,
  columns = 1,
}: {
  items: readonly ReadinessItem[];
  columns?: 1 | 2 | 4;
}) {
  return (
    <ul
      className={cn(
        'grid gap-1',
        columns === 2 && 'sm:grid-cols-2',
        columns === 4 && 'sm:grid-cols-2 lg:grid-cols-4',
      )}
    >
      {items.map((item) => (
        <li key={item.key}>
          <Link
            href={item.href}
            className="hover:bg-accent flex items-center gap-2 rounded-md px-2 py-1.5 text-sm"
          >
            {item.done ? (
              <CheckCircle2 className="text-success size-4 shrink-0" aria-hidden />
            ) : (
              <Circle className="text-warning size-4 shrink-0" aria-hidden />
            )}
            <span className={item.done ? 'text-muted-foreground' : 'text-foreground'}>
              {item.label}
            </span>
            <span className="sr-only">{item.done ? 'tamam' : 'eksik'}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** One thing left to do: what, where it is done, and the way there. */
export type ToDo = { key: string; title: string; where?: string; href: string };

/** What is left to do, each a row that opens where it is done. */
export function ToDoList({ items }: { items: readonly ToDo[] }) {
  return (
    <ListPanel status={{ kind: 'ready' }}>
      {items.map((item) => (
        <ListItem
          key={item.key}
          href={item.href}
          title={item.title}
          subtitle={item.where}
          leading={<Circle className="text-warning size-4 shrink-0" aria-hidden />}
        />
      ))}
    </ListPanel>
  );
}

/** The session running now and the next one; how many came in to the running one. */
export function SessionNowNext({
  sessions,
  tickets,
  ended,
  showEntries,
}: {
  sessions: readonly EventSession[];
  tickets: readonly Ticket[];
  ended: boolean;
  /** Writes how many entered the running session; only for a reader who sees the registrations. */
  showEntries: boolean;
}) {
  const { current, next } = sessionNowAndNext(sessions);
  if (!sessions.length) {
    return <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Program yok</p>;
  }
  const entered = checkInsBySession(tickets);
  const rows = [
    current ? { tag: 'Sürüyor', session: current, live: true } : null,
    next ? { tag: 'Sıradaki', session: next, live: false } : null,
  ].filter((row): row is { tag: string; session: EventSession; live: boolean } => Boolean(row));
  if (!rows.length) {
    return (
      <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
        {ended ? `${sessions.length} oturum yapıldı` : 'Saati belli oturum yok'}
      </p>
    );
  }
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {rows.map(({ tag, session, live }) => (
        <li
          key={tag}
          className={cn(
            'min-w-0 rounded-lg border px-3 py-2.5',
            live ? 'border-success/30 bg-success/5' : 'border-border-subtle bg-card',
          )}
        >
          <p
            className={cn(
              'text-2xs tabular-nums',
              live ? 'text-success font-medium' : 'text-subtle-foreground',
            )}
          >
            {tag} · {sessionWhen(session)}
          </p>
          <p className="text-foreground-strong mt-0.5 truncate text-sm font-semibold">
            {session.title}
          </p>
          {live && showEntries ? (
            <p className="text-subtle-foreground text-2xs mt-0.5 tabular-nums">
              {entered.get(session.id) ?? 0} kişi girdi
            </p>
          ) : session.speakerName ? (
            <p className="text-subtle-foreground text-2xs mt-0.5 truncate">{session.speakerName}</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** The event's links to hand out, each copied in one press, with its QR beside it. */
export function ShareLinks({ event }: { event: CoreEvent }) {
  const links = eventShareLinks(event);
  const [qrAlias, setQrAlias] = useState<string | null>(null);
  if (!links.length) {
    return <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Paylaşılacak bağlantı yok</p>;
  }
  return (
    <>
      <ul className="space-y-3">
        {links.map((link) => (
          <li key={link.key} className="space-y-1.5">
            <p className="text-subtle-foreground text-2xs">{link.label}</p>
            <div className="border-input bg-background/60 flex h-9 min-w-0 items-center gap-1.5 rounded-lg border pr-1 pl-2.5">
              <Link2 className="text-subtle-foreground size-3.5 shrink-0" aria-hidden />
              <a
                href={link.url}
                target="_blank"
                rel="noreferrer"
                className="text-skylab-300 hover:text-foreground min-w-0 flex-1 truncate font-mono text-xs"
              >
                {link.url.replace(/^https?:\/\//, '')}
              </a>
              <CopyButton value={link.url} label={`${link.label} bağlantısını kopyala`} />
              {link.alias ? (
                <IconButton
                  icon={QrCode}
                  variant="ghost"
                  size="icon-sm"
                  label={`${link.label} QR`}
                  onClick={() => setQrAlias(link.alias ?? null)}
                />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <Drawer open={qrAlias !== null} onClose={() => setQrAlias(null)} title="QR">
        {qrAlias ? (
          <QrPreview
            imageUrl={shortQrUrl(qrAlias)}
            downloadPath={shortQrPath(qrAlias, { size: 1024 })}
            fileName={shortQrFileName(qrAlias)}
            label={`QR ${qrAlias}`}
          />
        ) : null}
      </Drawer>
    </>
  );
}

/**
 * The event's facts for who reads it without editing it (DK, a door staff member): what the
 * editors set under Ayarlar, read only. Empty facts are left out.
 */
export function EventFacts({ event, seasonName }: { event: CoreEvent; seasonName?: string }) {
  const doorStaff = event.doorStaffIds?.length ?? 0;
  const closes = event.registrationClosesAt
    ? eventWhenLong({ startDate: event.registrationClosesAt })
    : '';
  const items: DescriptionItem[] = [
    { label: 'Ekip', value: organizersLine(event) },
    ...(seasonName ? [{ label: 'Sezon', value: seasonName }] : []),
    ...(closes ? [{ label: 'Kayıt kapanışı', value: closes }] : []),
    { label: 'Kapı görevlisi', value: doorStaff ? `${doorStaff} kişi` : 'Yok' },
    ...(event.locationAddress?.trim() ? [{ label: 'Adres', value: event.locationAddress }] : []),
    ...(event.description?.trim()
      ? [
          {
            label: 'Açıklama',
            value: <span className="whitespace-pre-wrap">{event.description}</span>,
          },
        ]
      : []),
  ];
  return <DescriptionList items={items} columns={1} />;
}

/** Registrations, entries and what is waiting, as the participant page counts them. */
export function attendanceFigures(tickets: readonly Ticket[]) {
  const counts = rosterViewCounts(tickets);
  const entered = checkedInCount(tickets);
  return { counts, entered, enteredShare: percent(entered, counts.all) };
}
