'use client';

import { Progress, cn } from '@skylab-kulubu/skylcn-ui';
import { ChevronRight, MapPin, Video } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { PageHeader } from '@/components/layout/PageHeader';
import { AbsenceNotice } from '@/components/workspace/AbsenceNotice';
import { CheckInForm } from '@/components/workspace/CheckInForm';
import { NoticeItem } from '@/components/workspace/NoticeItem';
import { capabilitiesApi } from '@/lib/api/capabilities';
import { ProblemError } from '@/lib/api/core';
import { seasonsApi } from '@/lib/api/seasons';
import {
  workspacesApi,
  type MyWork,
  type WorkMeeting,
  type WorkPoll,
  type WorkTask,
} from '@/lib/api/workspaces';
import { useCapabilities } from '@/lib/capabilities-context';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  attendanceChipKind,
  attendanceLabel,
  dayLabel,
  meetingHref,
  ratePercent,
  rateFor,
  shortWhen,
  teamHref,
  timeRange,
  workspaceTeams,
  type SeasonFacts,
  workspaceTeamName,
} from '@/lib/team-workspace';
import { pollHref, pollsHref, votedChip, workPollOrder } from '@/lib/team-polls';
import { noticesShown } from '@/lib/team-notices';
import { taskHref, taskStateChip, taskStateLabel, tasksHref } from '@/lib/team-tasks';
import { useRefreshOnReturn } from '@/lib/use-refresh-on-return';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** While a meeting is on today, the page reads core again this often (a code field may open). */
const TODAY_REFRESH_MS = 30_000;

type State =
  | { kind: 'loading' }
  // core 404: `off` once core's capabilities say so too; `closed` while they still name a Team
  | { kind: 'off' }
  | { kind: 'closed' }
  | { kind: 'failed'; message: string }
  | { kind: 'ready'; work: MyWork; seasons: SeasonFacts[] };

function MeetingItem({
  meeting,
  now,
  codeHere,
  onChange,
}: {
  meeting: WorkMeeting;
  now: Date;
  /** The one code field sits in this meeting's row (its attendance is open and awaits them). */
  codeHere: boolean;
  onChange: () => void;
}) {
  const open = meeting.status === 'open';
  const mine = meeting.mine;
  const marked = mine && mine.status !== 'pending' ? attendanceChipKind(mine.status) : null;
  const where = meeting.location || (meeting.onlineUrl ? 'Çevrim içi' : '');
  const Icon = meeting.location || !meeting.onlineUrl ? MapPin : Video;

  return (
    <li className="border-border-subtle flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className={cn(open ? 'text-success' : 'text-muted-foreground', TEXT_SECONDARY)}>
          {open ? 'Yoklama açık · ' : `${dayLabel(meeting.startsAt, now)} · `}
          {timeRange(meeting)}
        </p>
        <Link
          href={meetingHref(meeting.team.id, meeting.id)}
          className="text-foreground-strong block truncate font-medium hover:underline"
        >
          {meeting.title}
        </Link>
        <p className={cn('text-muted-foreground flex min-w-0 items-center gap-1', TEXT_SECONDARY)}>
          {where ? <Icon className="size-3.5 shrink-0" aria-hidden /> : null}
          <span className="truncate">
            {workspaceTeamName(meeting.team)}
            {where ? ` · ${where}` : ''}
          </span>
        </p>
      </div>
      <div className="shrink-0">
        {codeHere ? (
          <CheckInForm onDone={onChange} />
        ) : marked && mine ? (
          <StatusChip kind={marked} label={attendanceLabel(mine.status, mine.markedAt)} />
        ) : (
          <AbsenceNotice teamId={meeting.team.id} meeting={meeting} onChange={onChange} />
        )}
      </div>
    </li>
  );
}

function TaskItem({ task, now }: { task: WorkTask; now: Date }) {
  const a = task.assignment;
  return (
    <li>
      <Link
        href={taskHref(task.team.id, task.id)}
        className="hover:bg-accent -mx-2 flex min-w-0 items-center gap-3 rounded-md px-2 py-2.5"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-foreground-strong truncate font-medium">{task.title}</p>
          <p className={cn('text-muted-foreground truncate', TEXT_SECONDARY)}>
            {workspaceTeamName(task.team)} · son tarih {shortWhen(a.dueAt, now)}
          </p>
        </div>
        <StatusChip kind={taskStateChip(a.state)} label={taskStateLabel(a, task.maxScore)} />
        <ChevronRight className="text-subtle-foreground size-4 shrink-0" aria-hidden />
      </Link>
    </li>
  );
}

function PollItem({ poll, now }: { poll: WorkPoll; now: Date }) {
  return (
    <li>
      <Link
        href={pollHref(poll.team.id, poll.id)}
        className="hover:bg-accent -mx-2 flex min-w-0 items-center gap-3 rounded-md px-2 py-2.5"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-foreground-strong truncate font-medium">{poll.title}</p>
          <p className={cn('text-muted-foreground truncate', TEXT_SECONDARY)}>
            {workspaceTeamName(poll.team)} · kapanış {shortWhen(poll.closesAt, now)}
          </p>
        </div>
        <StatusChip {...votedChip(poll.voted)} />
        <ChevronRight className="text-subtle-foreground size-4 shrink-0" aria-hidden />
      </Link>
    </li>
  );
}

function Rates({ work, seasons }: { work: MyWork; seasons: SeasonFacts[] }) {
  return (
    <div className="flex flex-col gap-4">
      {work.teams.map((team) => {
        const rate = rateFor(team.id, work.attendanceRates, work.meetings, seasons);
        const percent = ratePercent(rate);
        const came = rate ? rate.present + rate.late : 0;
        const counted = rate ? came + rate.absent : 0;
        const name = workspaceTeamName(team);
        if (percent === null || !rate) {
          return (
            <div key={team.id} className={cn('flex flex-col gap-1', TEXT_SECONDARY)}>
              <span className="text-foreground">{name}</span>
              <span className="text-subtle-foreground">Kapanmış toplantı yok</span>
            </div>
          );
        }
        return (
          <Progress
            key={team.id}
            value={percent}
            label={`${name} · ${came} / ${counted} toplantı`}
            showValue
            aria-valuetext={`%${percent}`}
          />
        );
      })}
      <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Mazeretli toplantılar sayılmaz.</p>
    </div>
  );
}

/**
 * İşlerim: where a Team workspace's member lands. The one "Yoklama kodu" field, their
 * meetings of today and the next 14 days (core's GET /v1/users/me/work) with their own status
 * or "Katılamayacağım", their attendance rate per Team, their open tasks by their own due, and
 * the open polls they may vote in, under their Teams' last notices.
 */
export default function MyWorkPage() {
  const router = useRouter();
  // The menu's answer (kept up to five minutes): while it names a Team, Özet would send the
  // member back here, so the page stays and says the workspace is closed
  const menuNamesTeam = workspaceTeams(useCapabilities()).length > 0;
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [now, setNow] = useState<Date | null>(null);
  const [allNotices, setAllNotices] = useState(false);

  const load = useCallback(async () => {
    try {
      // The Seasons only tell which rate is this Season's; without them the rate may be left out
      const [work, seasons] = await Promise.all([
        workspacesApi.myWork(),
        seasonsApi.list().catch(() => []),
      ]);
      setState({ kind: 'ready', work, seasons: seasons ?? [] });
      setNow(new Date());
    } catch (cause) {
      if (cause instanceof ProblemError && cause.status === 404) {
        // Ask core again, past the kept answer: the switch may have just gone off (or back on)
        const fresh = await capabilitiesApi.get(true).catch(() => null);
        const off = fresh !== null && workspaceTeams({ status: 'ready', data: fresh }).length === 0;
        setState({ kind: off ? 'off' : 'closed' });
      } else setState({ kind: 'failed', message: coreProblemMessage(cause, 'Yüklenemedi') });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useRefreshOnReturn(() => void load());

  const work = state.kind === 'ready' ? state.work : null;
  const today = Boolean(
    work && now && work.meetings.some((m) => dayLabel(m.startsAt, now) === 'Bugün'),
  );
  // The workspace off (core 404, its capabilities too): the page does not exist; the panel's home
  // decides where to go. Not while the menu still names a Team: home would send back here
  const leave = state.kind === 'off' && !menuNamesTeam;
  useEffect(() => {
    if (leave) router.replace('/dashboard');
  }, [leave, router]);

  useEffect(() => {
    if (!today) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, TODAY_REFRESH_MS);
    return () => clearInterval(timer);
  }, [today, load]);

  if (state.kind === 'loading' || leave || (work && !now)) {
    return <PageSkeleton variant="detail" />;
  }
  if (state.kind === 'off' || state.kind === 'closed') {
    return (
      <div className="space-y-4">
        <PageHeader title="İşlerim" />
        <EmptyState kind="first-use" title="Ekip çalışma alanı kapalı" />
      </div>
    );
  }
  if (state.kind === 'failed') {
    return (
      <div className="space-y-4">
        <PageHeader title="İşlerim" />
        <EmptyState kind="failed" title={state.message} onRetry={() => void load()} />
      </div>
    );
  }
  if (!work || !now) return null;

  const codeHost = work.meetings.find((m) => m.mine?.awaitingCode);
  const names = work.teams.map(workspaceTeamName).join(' · ');

  return (
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-4">
      <PageHeader title="İşlerim" description={names || undefined} />
      {work.teams.length === 0 ? (
        <EmptyState kind="first-use" title="Çalışma alanı olan ekibin yok" />
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <ObjectCard title="Toplantılar">
            <div className="flex flex-col gap-3">
              {codeHost ? null : (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <span className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yoklama kodu</span>
                  <CheckInForm onDone={() => void load()} />
                </div>
              )}
              {work.meetings.length ? (
                <ul className="flex flex-col gap-3">
                  {work.meetings.map((meeting) => (
                    <MeetingItem
                      key={meeting.id}
                      meeting={meeting}
                      now={now}
                      codeHere={meeting.id === codeHost?.id}
                      onChange={() => void load()}
                    />
                  ))}
                </ul>
              ) : (
                <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                  Önümüzdeki 14 günde toplantı yok.
                </p>
              )}
            </div>
          </ObjectCard>
          <ObjectCard title="Devam oranım">
            <Rates work={work} seasons={state.kind === 'ready' ? state.seasons : []} />
          </ObjectCard>
          {work.notices?.length ? (
            <ObjectCard title="Notlar" className="lg:col-span-2">
              <ul
                aria-label="Notlar"
                className="divide-border-subtle flex min-w-0 flex-col divide-y"
              >
                {(allNotices ? work.notices : noticesShown(work.notices)).map((notice) => (
                  <NoticeItem
                    key={notice.id}
                    notice={notice}
                    now={now}
                    place={
                      <Link
                        href={teamHref(notice.team.id)}
                        className="text-foreground-strong font-medium hover:underline"
                      >
                        {workspaceTeamName(notice.team)}
                      </Link>
                    }
                  />
                ))}
              </ul>
              {noticesShown(work.notices).length < work.notices.length ? (
                <button
                  type="button"
                  aria-expanded={allNotices}
                  onClick={() => setAllNotices((value) => !value)}
                  className={cn(
                    'text-skylab-300 hover:text-foreground focus-visible:ring-ring self-start rounded-sm outline-hidden focus-visible:ring-2',
                    TEXT_SECONDARY,
                  )}
                >
                  {allNotices ? 'Daha az göster' : `Hepsini göster (${work.notices.length})`}
                </button>
              ) : null}
            </ObjectCard>
          ) : null}
          {work.tasks ? (
            <ObjectCard
              title="Görevlerim"
              className="lg:col-span-2"
              href={work.teams.length === 1 ? tasksHref(work.teams[0].id) : undefined}
              linkLabel="Hepsi"
              linkName="Bütün görevler"
            >
              {work.tasks.length ? (
                <ul className="divide-border-subtle flex flex-col divide-y">
                  {work.tasks.map((task) => (
                    <TaskItem key={`${task.team.id}-${task.id}`} task={task} now={now} />
                  ))}
                </ul>
              ) : (
                <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Açık görevin yok.</p>
              )}
            </ObjectCard>
          ) : null}
          {work.polls ? (
            <ObjectCard
              title="Açık oylamalar"
              className="lg:col-span-2"
              href={work.teams.length === 1 ? pollsHref(work.teams[0].id) : undefined}
              linkLabel="Hepsi"
              linkName="Bütün oylamalar"
            >
              {work.polls.length ? (
                <ul className="divide-border-subtle flex flex-col divide-y">
                  {workPollOrder(work.polls).map((poll) => (
                    <PollItem key={`${poll.team.id}-${poll.id}`} poll={poll} now={now} />
                  ))}
                </ul>
              ) : (
                <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Açık oylama yok.</p>
              )}
            </ObjectCard>
          ) : null}
        </div>
      )}
    </div>
  );
}
