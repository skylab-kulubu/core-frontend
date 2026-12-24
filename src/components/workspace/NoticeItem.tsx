import { cn } from '@skylab-kulubu/skylcn-ui';
import type { ReactNode } from 'react';
import { StatusChip } from '@/components/chrome/StatusChip';
import { TaskText } from '@/components/workspace/TaskText';
import type { TeamNotice } from '@/lib/api/workspace-notices';
import { noticeAuthor } from '@/lib/team-notices';
import { shortWhen } from '@/lib/team-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** One notice: who wrote it and when, then its text. */
export function NoticeItem({
  notice,
  now,
  place,
  menu,
}: {
  notice: TeamNotice;
  now: Date;
  /** The Team or the scope it is for, where that is not plain. */
  place?: ReactNode;
  menu?: ReactNode;
}) {
  return (
    <li className="flex min-w-0 items-start gap-3 py-3 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p
          className={cn(
            'text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1',
            TEXT_SECONDARY,
          )}
        >
          {notice.pinned && !notice.archivedAt ? (
            <StatusChip kind="featured" label="Sabit" />
          ) : null}
          {place}
          <span className="min-w-0 break-words">
            {noticeAuthor(notice)} · {shortWhen(notice.createdAt, now)}
          </span>
        </p>
        <TaskText text={notice.body} className="text-sm" />
      </div>
      {menu}
    </li>
  );
}
