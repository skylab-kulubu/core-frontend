'use client';

import { Progress, cn } from '@skylab-kulubu/skylcn-ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { AbsenceNotice } from '@/components/workspace/AbsenceNotice';
import { CheckInForm } from '@/components/workspace/CheckInForm';
import { useTeamWorkspace } from '@/components/workspace/TeamWorkspace';
import { seasonsApi } from '@/lib/api/seasons';
import { workspacesApi, type AttendanceRate, type Meeting } from '@/lib/api/workspaces';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  attendanceChipKind,
  attendanceLabel,
  dayLabel,
  meetingHref,
  meetingsHref,
  ratePercent,
  rateFor,
  timeRange,
} from '@/lib/team-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** How many held meetings the overview lists; the rest are under Toplantılar › Geçmiş. */
const HISTORY = 8;

type Data = { meetings: Meeting[]; rate: AttendanceRate | undefined };

/**
 * A member's overview of their Team's workspace: the next meeting (with the code field or
 * "Katılamayacağım"), their own rate this Season, and what was written for them at the last
 * meetings. Nobody else's lines.
 */
export function MemberOverview() {
  const workspace = useTeamWorkspace();
  const teamId = workspace?.teamId ?? '';
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    if (!teamId) return;
    try {
      const [meetings, work, seasons] = await Promise.all([
        workspacesApi.listMeetings(teamId),
        workspacesApi.myWork(),
        seasonsApi.list().catch(() => []),
      ]);
      setData({
        meetings,
        rate: rateFor(teamId, work.attendanceRates, work.meetings, seasons ?? []),
      });
      setNow(new Date());
      setError(null);
    } catch (cause) {
      setError(coreProblemMessage(cause, 'Yüklenemedi'));
    }
  }, [teamId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <EmptyState kind="failed" title={error} onRetry={() => void load()} />;
  if (!data) return <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>;

  const time = now.getTime();
  const next = data.meetings
    .filter(
      (m) =>
        m.status === 'open' || (m.status === 'scheduled' && new Date(m.endsAt).getTime() > time),
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  const held = data.meetings
    .filter((m) => m.status === 'closed' && m.mine)
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    .slice(0, HISTORY);
  const percent = ratePercent(data.rate);
  const came = data.rate ? data.rate.present + data.rate.late : 0;
  const counted = data.rate ? came + data.rate.absent : 0;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <ObjectCard title="Sıradaki toplantı" href={meetingsHref(teamId)} linkLabel="Hepsi">
          {next ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1 space-y-0.5">
                <p
                  className={cn(
                    next.status === 'open' ? 'text-success' : 'text-muted-foreground',
                    TEXT_SECONDARY,
                  )}
                >
                  {next.status === 'open' ? 'Yoklama açık' : dayLabel(next.startsAt, now)} ·{' '}
                  {timeRange(next)}
                </p>
                <Link
                  href={meetingHref(teamId, next.id)}
                  className="text-foreground-strong block truncate font-medium hover:underline"
                >
                  {next.title}
                </Link>
                {next.location ? (
                  <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>{next.location}</p>
                ) : null}
              </div>
              {next.mine?.awaitingCode ? (
                <CheckInForm onDone={() => void load()} />
              ) : next.mine && attendanceChipKind(next.mine.status) ? (
                <StatusChip
                  kind={attendanceChipKind(next.mine.status) ?? 'neutral'}
                  label={attendanceLabel(next.mine.status, next.mine.markedAt)}
                />
              ) : (
                <AbsenceNotice teamId={teamId} meeting={next} onChange={() => void load()} />
              )}
            </div>
          ) : (
            <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Planlı toplantı yok.</p>
          )}
        </ObjectCard>
        <ObjectCard title="Devam oranım">
          {percent === null ? (
            <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Kapanmış toplantı yok.</p>
          ) : (
            <div className="flex flex-col gap-3">
              <Progress
                value={percent}
                label={`${came} / ${counted} toplantı`}
                showValue
                aria-valuetext={`%${percent}`}
              />
              <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
                Mazeretli toplantılar sayılmaz.
              </p>
            </div>
          )}
        </ObjectCard>
      </div>
      <ObjectCard title="Yoklama geçmişim">
        {held.length ? (
          <ul className="divide-border-subtle flex flex-col divide-y">
            {held.map((m) => {
              const mine = m.mine;
              const kind = mine ? attendanceChipKind(mine.status) : null;
              return (
                <li key={m.id} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <Link
                      href={meetingHref(teamId, m.id)}
                      className="text-foreground block truncate hover:underline"
                    >
                      {m.title}
                    </Link>
                    <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
                      {dayLabel(m.startsAt, now)} · {timeRange(m)}
                    </p>
                  </div>
                  {mine && kind ? (
                    <StatusChip kind={kind} label={attendanceLabel(mine.status, mine.markedAt)} />
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            Henüz kapanmış toplantı yok.
          </p>
        )}
      </ObjectCard>
    </div>
  );
}
