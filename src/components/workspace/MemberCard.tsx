'use client';

import { Progress, ProportionBar, cn } from '@skylab-kulubu/skylcn-ui';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { SidePanel } from '@/components/chrome/SidePanel';
import { StatusChip } from '@/components/chrome/StatusChip';
import {
  workspaceReportApi,
  type AttendanceTrend,
  type MemberProgress,
  type PeriodQuery,
  type TaskTally,
} from '@/lib/api/workspace-report';
import { coreProblemMessage } from '@/lib/core-problems';
import { isPast, personName, trendText } from '@/lib/team-report';
import { taskHref, taskStateChip, taskStateLabel } from '@/lib/team-tasks';
import {
  ATTENDANCE_LABELS,
  attendanceChipKind,
  meetingHref,
  ratePercent,
  shortWhen,
} from '@/lib/team-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** The rate as a bar with its counts, and the last four weeks against the four before. */
function AttendanceFigures({ attendance, past }: { attendance: AttendanceTrend; past: boolean }) {
  const percent = ratePercent(attendance);
  if (percent === null) {
    return <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Sayılacak toplantı yok.</p>;
  }
  const came = attendance.present + attendance.late;
  const trend = trendText(attendance, past);
  return (
    <div className="flex flex-col gap-2">
      <Progress
        value={percent}
        label={`${came} / ${came + attendance.absent} toplantı`}
        showValue
        aria-valuetext={`%${percent}`}
      />
      <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
        {[
          attendance.late ? `${attendance.late} kez geç` : null,
          attendance.excused ? `${attendance.excused} mazeretli` : null,
          trend,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </div>
  );
}

/** How a person's tasks went, as one bar in the deliveries chart's colours. */
export function TaskFigures({ tasks }: { tasks: TaskTally }) {
  const segments = [
    {
      key: 'onTime',
      label: 'Zamanında',
      value: tasks.onTime,
      color: 'var(--chart-categorical-1)',
    },
    { key: 'late', label: 'Geç', value: tasks.late, color: 'var(--chart-categorical-2)' },
    { key: 'missing', label: 'Eksik', value: tasks.missing, color: 'var(--muted-foreground)' },
  ];
  if (!segments.some((part) => part.value > 0)) return null;
  return <ProportionBar segments={segments} />;
}

/** The person's tasks, the latest due first; `limit` of them. */
export function AssignmentRows({
  teamId,
  assignments,
  limit,
  now,
}: {
  teamId: string;
  assignments: MemberProgress['assignments'];
  limit?: number;
  now: Date;
}) {
  if (!assignments.length) {
    return <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Görev yok.</p>;
  }
  return (
    <ul className="divide-border-subtle flex flex-col divide-y">
      {[...assignments]
        .sort((a, b) => b.dueAt.localeCompare(a.dueAt))
        .slice(0, limit)
        .map((row) => (
          <li key={row.taskId} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <Link
                href={taskHref(teamId, row.taskId)}
                className="text-foreground block truncate text-sm hover:underline"
              >
                {row.title}
              </Link>
              <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
                Son tarih {shortWhen(row.dueAt, now)}
                {row.late && row.state !== 'late' ? ' · geç teslim' : ''}
              </p>
            </div>
            {row.outOfScope ? (
              <StatusChip kind="neutral" label="Kapsam dışı" />
            ) : (
              <StatusChip
                kind={taskStateChip(row.state)}
                label={taskStateLabel(row, row.maxScore)}
              />
            )}
          </li>
        ))}
    </ul>
  );
}

type CardState =
  | { kind: 'loading' }
  | { kind: 'ready'; progress: MemberProgress; past: boolean }
  | { kind: 'failed'; message: string };

/**
 * One member's card beside the board: their rate and its trend, their meetings and their tasks
 * in the board's period.
 */
export function MemberCard({
  teamId,
  userId,
  name,
  period,
  whole,
  onClose,
  onPrev,
  onNext,
}: {
  teamId: string;
  /** The person in the card; null: closed. */
  userId: string | null;
  /** Their name as the board knows it; without it the card's own answer names them. */
  name?: string;
  period: PeriodQuery;
  /** The reader reads everybody's card: a missing one has no record, it is not kept from them. */
  whole: boolean;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const [state, setState] = useState<CardState>({ kind: 'loading' });
  const { season, from, to } = period;
  const round = useRef(0);

  const load = useCallback(async () => {
    const mine = ++round.current;
    if (!userId) return;
    setState({ kind: 'loading' });
    try {
      const progress = await workspaceReportApi.progress(teamId, userId, { season, from, to });
      if (mine === round.current) {
        setState({ kind: 'ready', progress, past: isPast(progress.period, new Date()) });
      }
    } catch (cause) {
      if (mine !== round.current) return;
      setState({
        kind: 'failed',
        message: coreProblemMessage(cause, 'Üye kartı yüklenemedi', {
          404: whole ? 'Bu kişinin bu dönemde kaydı yok.' : 'Bu kişinin kartını göremezsin.',
        }),
      });
    }
  }, [teamId, userId, season, from, to, whole]);

  useEffect(() => {
    void load();
  }, [load]);

  const progress = state.kind === 'ready' ? state.progress : null;
  const now = new Date();

  return (
    <SidePanel
      open={userId !== null}
      onClose={onClose}
      title={name ?? (progress ? personName(progress.person) : 'Üye')}
      onPrev={onPrev}
      onNext={onNext}
    >
      {state.kind === 'failed' ? (
        <EmptyState kind="failed" title={state.message} onRetry={() => void load()} />
      ) : !progress ? (
        <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>
      ) : (
        <>
          {progress.person.former ? (
            <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Ekipten ayrıldı.</p>
          ) : null}
          <ObjectCard title="Devam">
            <AttendanceFigures
              attendance={progress.attendance}
              past={state.kind === 'ready' && state.past}
            />
          </ObjectCard>
          <ObjectCard title="Toplantılar">
            {progress.meetings.length ? (
              <ul className="divide-border-subtle flex flex-col divide-y">
                {[...progress.meetings]
                  .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
                  .map((row) => (
                    <li key={row.id} className="flex items-center gap-3 py-2">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={meetingHref(teamId, row.id)}
                          className="text-foreground block truncate text-sm hover:underline"
                        >
                          {row.title}
                        </Link>
                        <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
                          {shortWhen(row.startsAt, now)}
                        </p>
                      </div>
                      <StatusChip
                        kind={attendanceChipKind(row.status) ?? 'neutral'}
                        label={ATTENDANCE_LABELS[row.status]}
                      />
                    </li>
                  ))}
              </ul>
            ) : (
              <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Kapanmış toplantı yok.</p>
            )}
          </ObjectCard>
          <ObjectCard title="Görevler">
            <TaskFigures tasks={progress.tasks} />
            <AssignmentRows teamId={teamId} assignments={progress.assignments} now={now} />
          </ObjectCard>
        </>
      )}
    </SidePanel>
  );
}
