'use client';

import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { TaskText } from '@/components/workspace/TaskText';
import type { Meeting, Minutes } from '@/lib/api/workspaces';
import { dateLabel, lineName, timeOf, timeRange } from '@/lib/team-workspace';

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-1">
      <dt className="w-32 shrink-0 font-semibold">{name}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h2 className="break-after-avoid text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

// Also given to TaskText, which otherwise writes at the screen's 13px
const SHEET_TEXT = 'text-[11pt]/[1.45]';

/**
 * The minutes on paper (A4): the only thing on the page while it prints, and never on the
 * screen (`.print-sheet` in globals.css). It sits beside the app in the body, so the shell's own
 * scrolling and heights do not cut it.
 */
export function MinutesSheet({
  minutes,
  meeting,
  team,
}: {
  minutes: Minutes;
  meeting: Meeting;
  team: string;
}) {
  const { counts, people } = minutes.participants;
  const came = (counts.present ?? 0) + (counts.late ?? 0);
  return createPortal(
    <article className={`print-sheet space-y-5 ${SHEET_TEXT}`}>
      <header className="space-y-2 border-b pb-3">
        <h1 className="text-xl font-semibold">{team} · Toplantı tutanağı</h1>
        {minutes.state === 'published' ? null : <p>Taslak</p>}
        <dl>
          <Row name="Amaç">{meeting.title}</Row>
          <Row name="Tarih">
            {dateLabel(meeting.startsAt)} {timeRange(meeting)}
          </Row>
          {meeting.location ? <Row name="Yer">{meeting.location}</Row> : null}
          {minutes.chair ? <Row name="Yöneten">{lineName(minutes.chair)}</Row> : null}
          {minutes.author ? <Row name="Yazan">{lineName(minutes.author)}</Row> : null}
          <Row name="Katılımcı">{came} kişi</Row>
        </dl>
      </header>
      {meeting.agenda ? (
        <Part title="Konular">
          <TaskText text={meeting.agenda} className={SHEET_TEXT} />
        </Part>
      ) : null}
      {minutes.notes ? (
        <Part title="Notlar">
          <TaskText text={minutes.notes} className={SHEET_TEXT} />
        </Part>
      ) : null}
      {minutes.decisions.length ? (
        <Part title="Kararlar">
          <ol className="list-decimal space-y-1 pl-5">
            {minutes.decisions.map((decision, index) => (
              <li key={index} className="break-inside-avoid break-words">
                {decision}
              </li>
            ))}
          </ol>
        </Part>
      ) : null}
      {minutes.actionItems.length ? (
        <Part title="Aksiyon maddeleri">
          <ul className="list-disc space-y-1 pl-5">
            {minutes.actionItems.map((item) => (
              <li key={item.taskId} className="break-inside-avoid break-words">
                {item.title} · {lineName(item.assignee)} · {dateLabel(item.dueAt)}{' '}
                {timeOf(item.dueAt)}
              </li>
            ))}
          </ul>
        </Part>
      ) : null}
      {people?.length ? (
        <Part title="Katılımcılar">
          <p>{people.map((person) => lineName(person)).join(', ')}</p>
        </Part>
      ) : null}
    </article>,
    document.body,
  );
}
