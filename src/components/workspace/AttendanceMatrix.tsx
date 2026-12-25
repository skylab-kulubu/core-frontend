'use client';

import { Button, cn } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useRef, useState } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import type { ReportMeeting, ReportPerson } from '@/lib/api/workspace-report';
import type { MarkStatus } from '@/lib/api/workspaces';
import { columnDay, percentText, personName } from '@/lib/team-report';
import { ATTENDANCE_LABELS } from '@/lib/team-workspace';
import { STICKY_CELL } from '@/lib/ui/sticky-cell';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** The meetings shown at first; the older ones come with "Hepsini göster". */
export const MATRIX_MEETINGS = 12;

const STATUSES: MarkStatus[] = ['present', 'late', 'excused', 'absent'];

/** One chart colour in four fills, so a status is not told by hue: full, half, striped, hollow. */
const FILL: Record<MarkStatus, string> = {
  present: 'border-(--chart-categorical-1) bg-(--chart-categorical-1)',
  late: 'border-(--chart-categorical-1) bg-[linear-gradient(to_top,var(--chart-categorical-1)_50%,transparent_50%)]',
  excused:
    'border-(--muted-foreground)/50 bg-[repeating-linear-gradient(135deg,var(--muted-foreground)_0_1px,transparent_1px_4px)]',
  absent: 'border-destructive bg-transparent',
};

function Mark({ status }: { status: MarkStatus }) {
  return (
    <span
      aria-hidden
      className={cn('inline-block size-4 shrink-0 rounded-sm border align-middle', FILL[status])}
    />
  );
}

/**
 * Who came to which meeting: a row per person, a column per meeting (the latest last), and the
 * person's rate at the end. A name opens the person's card.
 */
export function AttendanceMatrix({
  meetings,
  people,
  onPerson,
}: {
  meetings: readonly ReportMeeting[];
  people: readonly ReportPerson[];
  onPerson: (userId: string) => void;
}) {
  const [all, setAll] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const shown = all ? meetings : meetings.slice(-MATRIX_MEETINGS);
  const more = meetings.length > MATRIX_MEETINGS;

  // On a narrow screen the row opens at its latest meetings
  useEffect(() => {
    const box = scroller.current;
    if (box) box.scrollLeft = box.scrollWidth;
  }, [shown.length]);

  return (
    <ObjectCard
      title="Üye × toplantı"
      action={
        more ? (
          <Button
            size="sm"
            variant="ghost"
            className={BUTTON_TEXT}
            onClick={() => setAll((value) => !value)}
          >
            {all ? `Son ${MATRIX_MEETINGS} toplantı` : `Hepsini göster (${meetings.length})`}
          </Button>
        ) : undefined
      }
    >
      {meetings.length && people.length ? (
        <>
          <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="İşaretler">
            {STATUSES.map((status) => (
              <li
                key={status}
                className={cn('text-muted-foreground flex items-center gap-1.5', TEXT_SECONDARY)}
              >
                <Mark status={status} />
                {ATTENDANCE_LABELS[status]}
              </li>
            ))}
          </ul>
          <div ref={scroller} className="relative min-w-0 overflow-x-auto">
            <table className={cn('w-full border-collapse', TEXT_SECONDARY)}>
              <caption className="sr-only">Üyelerin toplantılardaki yoklaması</caption>
              <thead>
                <tr className="text-subtle-foreground">
                  <th scope="col" className={cn(STICKY_CELL, 'py-1 pr-3 text-left')}>
                    <span className="font-medium">Üye</span>
                  </th>
                  {shown.map((meeting) => (
                    <th
                      key={meeting.id}
                      scope="col"
                      title={meeting.title}
                      className="px-1 py-1 text-center text-xs font-normal whitespace-nowrap"
                    >
                      {columnDay(meeting.startsAt)}
                      <span className="sr-only">, {meeting.title}</span>
                    </th>
                  ))}
                  <th scope="col" className="py-1 pl-3 text-right font-medium">
                    Devam
                  </th>
                </tr>
              </thead>
              <tbody>
                {people.map((person) => (
                  <tr key={person.userId} className="border-border-subtle border-t">
                    <th
                      scope="row"
                      className={cn(
                        STICKY_CELL,
                        'max-w-32 py-1 pr-3 text-left font-normal sm:max-w-56',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onPerson(person.userId)}
                        className="text-foreground focus-visible:ring-ring block w-full truncate rounded-sm text-left outline-hidden hover:underline focus-visible:ring-2 pointer-coarse:py-2"
                      >
                        {personName(person)}
                      </button>
                      {person.former ? (
                        <span className="text-subtle-foreground block text-xs">Ayrıldı</span>
                      ) : null}
                    </th>
                    {shown.map((meeting) => {
                      const status = person.meetings[meeting.id];
                      return (
                        <td key={meeting.id} className="px-1 py-1 text-center">
                          {status && FILL[status] ? (
                            <span
                              title={`${columnDay(meeting.startsAt)}: ${ATTENDANCE_LABELS[status]}`}
                            >
                              <Mark status={status} />
                              <span className="sr-only">{ATTENDANCE_LABELS[status]}</span>
                            </span>
                          ) : (
                            <span className="sr-only">Beklenmiyordu</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="text-foreground py-1 pl-3 text-right tabular-nums">
                      {percentText(person.attendance.rate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          {meetings.length ? 'Bu ekipte kimse yok' : 'Kapanmış toplantı yok'}
        </p>
      )}
    </ObjectCard>
  );
}
