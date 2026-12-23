'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import type { ReactNode } from 'react';
import { TaskText } from '@/components/workspace/TaskText';
import type { Minutes } from '@/lib/api/workspaces';
import { lineName, shortWhen } from '@/lib/team-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-foreground-strong text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** "Yöneten Ayşe Yılmaz · Yazan Ali Koç · Yayımlandı 2 Aralık 20:10 · Düzeltildi 3 Aralık 10:00 (Ali Koç)". */
export function minutesFacts(minutes: Minutes, now: Date): string {
  return [
    minutes.chair ? `Yöneten ${lineName(minutes.chair)}` : null,
    minutes.author ? `Yazan ${lineName(minutes.author)}` : null,
    minutes.publishedAt ? `Yayımlandı ${shortWhen(minutes.publishedAt, now)}` : null,
    minutes.correctedAt
      ? `Düzeltildi ${shortWhen(minutes.correctedAt, now)}${
          minutes.correctedBy ? ` (${lineName(minutes.correctedBy)})` : ''
        }`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The minutes to read: who chaired and wrote them, the agenda, the notes and the decisions. */
export function MinutesText({
  minutes,
  agenda,
  now,
}: {
  minutes: Minutes;
  agenda?: string;
  now: Date;
}) {
  const facts = minutesFacts(minutes, now);
  const text = Boolean(minutes.notes || minutes.decisions.length);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {facts ? <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>{facts}</p> : null}
      {agenda ? (
        <Part title="Gündem">
          <TaskText text={agenda} />
        </Part>
      ) : null}
      {minutes.notes ? (
        <Part title="Notlar">
          <TaskText text={minutes.notes} />
        </Part>
      ) : null}
      {minutes.decisions.length ? (
        <Part title="Kararlar">
          <ol
            className={cn(
              'text-secondary-foreground list-decimal space-y-1 pl-5 break-words',
              TEXT_SECONDARY,
            )}
          >
            {minutes.decisions.map((decision, index) => (
              <li key={index}>{decision}</li>
            ))}
          </ol>
        </Part>
      ) : null}
      {text ? null : (
        <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Not ya da karar yazılmamış.</p>
      )}
    </div>
  );
}
