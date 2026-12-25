'use client';

import { DataListTitle, MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import { CalendarX, Monitor, Pencil, Play, RefreshCw, RotateCcw, Square } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { RowMenu, SummaryStrip } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import { AbsenceNotice } from '@/components/workspace/AbsenceNotice';
import { AttendanceChanges } from '@/components/workspace/AttendanceChanges';
import {
  AttendanceScreen,
  CodeBlock,
  useMeetingCode,
} from '@/components/workspace/AttendanceScreen';
import { CheckInForm } from '@/components/workspace/CheckInForm';
import { MeetingDrawer } from '@/components/workspace/MeetingForms';
import { MeetingTabs, useHasMinutes } from '@/components/workspace/MeetingTabs';
import {
  LeaveForTeamPage,
  WorkspaceSummaryNotice,
  useTeamWorkspace,
} from '@/components/workspace/TeamWorkspace';
import {
  workspacesApi,
  type AttendanceLine,
  type AttendanceList,
  type AttendanceStatus,
  type MarkStatus,
  type Meeting,
} from '@/lib/api/workspaces';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  ATTENDANCE_LABELS,
  OPEN_BEFORE_MS,
  asKnown,
  attendanceChipKind,
  attendanceOpensNow,
  attendanceLabel,
  dateLabel,
  lineName,
  meetingHref,
  meetingProblemMessage,
  scopeLabel,
  sourceLabel,
  timeOf,
  timeRange,
  workspaceTeamName,
} from '@/lib/team-workspace';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** While the attendance is open, its managers' list is read again this often. */
const LIVE_MS = 5_000;
/** While a meeting is scheduled, the clock is looked at this often ("Yoklamayı aç" waits for it). */
const CLOCK_MS = 30_000;

/** A line with a key of its own: an erased person's lines have no id. */
type Line = AttendanceLine & { key: string };

type View = 'all' | AttendanceStatus;

const MARKS: MarkStatus[] = ['present', 'late', 'excused', 'absent'];

function StatusCell({ line }: { line: Pick<AttendanceLine, 'status' | 'markedAt'> }) {
  const kind = attendanceChipKind(line.status);
  if (!kind) {
    return <span className={cn('text-muted-foreground', TEXT_SECONDARY)}>Bekleniyor</span>;
  }
  const time = line.status === 'present' || line.status === 'late' ? line.markedAt : undefined;
  return <StatusChip kind={kind} label={attendanceLabel(line.status, time)} />;
}

function stateLine(meeting: Meeting, manages: boolean): { text: string; tone: string } {
  switch (meeting.status) {
    case 'open': {
      const late = new Date(
        new Date(meeting.startsAt).getTime() + meeting.lateAfterMinutes * 60_000,
      );
      return {
        text: `Yoklama açık · ${timeOf(late.toISOString())}’dan sonra giren Geç sayılır`,
        tone: 'text-success',
      };
    }
    case 'closed':
      return {
        text: meeting.closedAt
          ? `Yoklama kapandı · ${timeOf(meeting.closedAt)}`
          : 'Yoklama kapandı',
        tone: 'text-muted-foreground',
      };
    case 'cancelled':
      return { text: 'İptal edildi', tone: 'text-destructive' };
    default: {
      if (!manages) return { text: 'Planlandı', tone: 'text-muted-foreground' };
      const from = new Date(new Date(meeting.startsAt).getTime() - OPEN_BEFORE_MS);
      return {
        text: `Planlandı · yoklama ${timeOf(from.toISOString())}’ten itibaren açılabilir`,
        tone: 'text-muted-foreground',
      };
    }
  }
}

/**
 * One meeting: when, where, for whom and its agenda; its attendance. Its managers open the
 * attendance (from 15 minutes before), show the code (and the projector's screen), follow the
 * list live, write any line Var / Geç / Mazeretli / Yok and close it. A member sees the counts
 * and their own line, checks in or says they will not come. DK reads, writes nothing. Managers
 * and DK read who changed which line, and when (Yoklama değişiklikleri).
 */
export default function MeetingPage() {
  const params = useParams<{ meetingId: string }>();
  const meetingId = decodeURIComponent(params.meetingId);
  const workspace = useTeamWorkspace();
  const teamId = workspace?.teamId ?? '';
  const summary = workspace?.summary ?? null;
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [list, setList] = useState<AttendanceList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [screen, setScreen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState<View>('all');
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    if (!teamId) return;
    try {
      const [m, a] = await Promise.all([
        workspacesApi.getMeeting(teamId, meetingId),
        workspacesApi.attendance(teamId, meetingId),
      ]);
      setMeeting(asKnown(m));
      setList(a);
      setError(null);
    } catch (cause) {
      setError(coreProblemMessage(cause, 'Toplantı yüklenemedi'));
    }
  }, [teamId, meetingId]);

  useEffect(() => {
    void load();
  }, [load]);

  const manages = Boolean(meeting?.can.manage);
  const open = meeting?.status === 'open';
  // A manager reads the lines even when core answers none (never the member's view)
  const readsRows = Boolean(list?.rows) || manages;
  const scheduled = meeting?.status === 'scheduled';
  useEffect(() => {
    if (!scheduled) return;
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), CLOCK_MS);
    return () => clearInterval(timer);
  }, [scheduled]);
  useEffect(() => {
    if (!open || !readsRows) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, LIVE_MS);
    return () => clearInterval(timer);
  }, [open, readsRows, load]);

  const hasMinutes = useHasMinutes(teamId, meetingId);
  const code = useMeetingCode(teamId, meetingId, open && manages);
  useChromeCrumbName(meetingHref(teamId, meetingId), meeting?.title);

  const counts = list?.counts;
  const came = (counts?.present ?? 0) + (counts?.late ?? 0);
  const expected = counts
    ? counts.present + counts.late + counts.excused + counts.absent + counts.pending
    : 0;
  const rows = useMemo<Line[]>(
    () =>
      (list?.rows ?? []).map((line, index) => ({
        ...line,
        key: line.userId ?? `silinmis-${index}`,
      })),
    [list],
  );
  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    return rows.filter(
      (line) =>
        (view === 'all' || line.status === view) &&
        (!q || lineName(line).toLocaleLowerCase('tr-TR').includes(q)),
    );
  }, [rows, view, query]);

  if (!workspace) return <LeaveForTeamPage />;
  if (error && !meeting) {
    return <EmptyState kind="failed" title={error} onRetry={() => void load()} />;
  }
  if (!meeting || !list) {
    return <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>;
  }

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      notify.success(done);
      await load();
    } catch (cause) {
      setActionError(meetingProblemMessage(cause, 'Kaydedilemedi'));
    } finally {
      setBusy(false);
    }
  }

  async function mark(line: AttendanceLine, status: MarkStatus) {
    if (!line.userId || line.status === status) return;
    setActionError(null);
    try {
      await workspacesApi.mark(teamId, meetingId, line.userId, status);
      await load();
    } catch (cause) {
      setActionError(meetingProblemMessage(cause, 'Yoklama yazılamadı'));
    }
  }

  const noticed = rows.filter((line) => line.status === 'pending' && line.notice).length;
  const excusedAtClose = summary?.settings?.absenceNoticeExcused !== false;
  const pending = counts?.pending ?? 0;
  const closeWords =
    excusedAtClose && noticed
      ? `Bekleyen ${pending - noticed} kişi Yok, önceden bildiren ${noticed} kişi Mazeretli olur.`
      : `Bekleyen ${pending} kişi Yok olur.`;

  function closeAttendance() {
    confirm({
      title: 'Yoklama kapatılsın mı?',
      description: `${closeWords} Kapanan yoklama yeniden açılmaz; satırları sonra da değiştirebilirsin.`,
      actionLabel: 'Yoklamayı kapat',
      failure: 'Yoklama kapatılamadı',
      onConfirm: async () => {
        await workspacesApi.closeAttendance(teamId, meetingId);
        setScreen(false);
        notify.success('Yoklama kapandı');
        await load();
      },
    });
  }

  const state = stateLine(meeting, manages);
  const teamName = workspaceTeamName(summary?.team ?? workspace.team);
  const where = [timeRange(meeting), meeting.location, scopeLabel(meeting.scope, summary)]
    .filter(Boolean)
    .join(' · ');
  const mine = list.mine ?? meeting.mine;
  // A meeting that is off waits for nobody: only a line already written is shown
  const off = meeting.status === 'cancelled';
  const own = meeting.can.self && !manages && mine && !(off && mine.status === 'pending');

  const columns = [
    {
      id: 'name',
      width: 'minmax(0,1fr)',
      header: 'Üye',
      cell: (line: Line) => (
        <DataListTitle
          title={lineName(line)}
          subtitle={
            line.notice ? (
              <span className={cn('text-muted-foreground block truncate', TEXT_SECONDARY)}>
                Katılamayacağını bildirdi{line.notice.note ? `: ${line.notice.note}` : ''}
              </span>
            ) : undefined
          }
        />
      ),
    },
    {
      id: 'state',
      width: '9.5rem',
      header: 'Yoklama',
      cell: (line: Line) => <StatusCell line={line} />,
    },
    {
      id: 'source',
      width: '9rem',
      from: 'md' as const,
      header: 'Nasıl',
      cell: (line: Line) => (
        <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {line.status === 'pending' ? '—' : sourceLabel(line.source)}
        </span>
      ),
    },
    ...(manages && meeting.status !== 'cancelled'
      ? [
          {
            id: 'menu',
            width: '2.5rem',
            interactive: true,
            cell: (line: Line) =>
              line.userId && (meeting.status === 'open' || line.status !== 'pending') ? (
                <RowMenu rowName={lineName(line)}>
                  {MARKS.map((status) => (
                    <MenuItem
                      key={status}
                      disabled={line.status === status}
                      destructive={status === 'absent'}
                      onClick={() => void mark(line, status)}
                    >
                      {ATTENDANCE_LABELS[status]}
                    </MenuItem>
                  ))}
                </RowMenu>
              ) : null,
          },
        ]
      : []),
  ];

  const views: Array<{ value: View; label: string; count: number }> = [
    { value: 'all', label: 'Tümü', count: rows.length },
    { value: 'present', label: 'Var', count: counts?.present ?? 0 },
    { value: 'late', label: 'Geç', count: counts?.late ?? 0 },
    { value: 'excused', label: 'Mazeretli', count: counts?.excused ?? 0 },
    { value: 'absent', label: 'Yok', count: counts?.absent ?? 0 },
    ...(meeting.status === 'closed'
      ? []
      : [{ value: 'pending' as const, label: 'Bekleniyor', count: pending }]),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <WorkspaceSummaryNotice workspace={workspace} />
      {hasMinutes ? <MeetingTabs teamId={teamId} meetingId={meetingId} active="meeting" /> : null}
      {manages ? (
        <CommandBar label="Toplantı komutları">
          {meeting.status === 'scheduled' ? (
            <>
              <Command
                primary
                icon={Play}
                label="Yoklamayı aç"
                disabled={busy || !attendanceOpensNow(meeting, now)}
                title={
                  attendanceOpensNow(meeting, now)
                    ? undefined
                    : 'Yoklama başlangıçtan en çok 15 dakika önce açılır.'
                }
                onClick={() =>
                  void run(() => workspacesApi.openAttendance(teamId, meetingId), 'Yoklama açıldı')
                }
              />
              {summary ? (
                <Command icon={Pencil} label="Düzenle" onClick={() => setEditing(true)} />
              ) : null}
              <Command
                icon={CalendarX}
                label="Bu tarihi iptal et"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => workspacesApi.cancelMeeting(teamId, meetingId),
                    'Toplantı iptal edildi',
                  )
                }
              />
            </>
          ) : null}
          {meeting.status === 'open' ? (
            <>
              <Command primary icon={Square} label="Yoklamayı kapat" onClick={closeAttendance} />
              <Command icon={Monitor} label="Yoklama ekranı" onClick={() => setScreen(true)} />
              {summary ? (
                <Command icon={Pencil} label="Düzenle" onClick={() => setEditing(true)} />
              ) : null}
            </>
          ) : null}
          {/* An archived one comes back with its series alone */}
          {meeting.status === 'cancelled' && !meeting.archivedAt ? (
            <Command
              icon={RotateCcw}
              label="İptali geri al"
              disabled={busy}
              onClick={() =>
                void run(() => workspacesApi.restoreMeeting(teamId, meetingId), 'İptal geri alındı')
              }
            />
          ) : null}
          <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
        </CommandBar>
      ) : null}

      {actionError ? (
        <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
          {actionError}
        </p>
      ) : null}

      {/* Beside each other by the room the page has: the menus beside it take theirs from the window */}
      <div className="@container min-w-0">
        <div
          className={cn(
            'grid min-w-0 gap-4',
            open && manages ? '@2xl:grid-cols-[minmax(0,1fr)_22rem]' : undefined,
          )}
        >
          <ObjectCard title={`${meeting.title} · ${dateLabel(meeting.startsAt)}`}>
            <div className="flex flex-col gap-1">
              <p className="text-foreground-strong font-medium">{where}</p>
              {meeting.onlineUrl ? (
                <a
                  href={meeting.onlineUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={cn('text-skylab-300 truncate hover:underline', TEXT_SECONDARY)}
                >
                  {meeting.onlineUrl}
                </a>
              ) : null}
              {meeting.agenda ? (
                <p className={cn('text-muted-foreground whitespace-pre-line', TEXT_SECONDARY)}>
                  Gündem: {meeting.agenda}
                </p>
              ) : null}
              <p className={cn(state.tone, TEXT_SECONDARY)}>{state.text}</p>
            </div>
          </ObjectCard>
          {open && manages ? (
            <ObjectCard title="Yoklama kodu">
              <CodeBlock state={code} />
            </ObjectCard>
          ) : null}
        </div>
      </div>

      {own ? (
        <ObjectCard title="Yoklamam">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <StatusCell line={mine} />
            </div>
            {mine.awaitingCode ? (
              <CheckInForm onDone={() => void load()} />
            ) : (
              <AbsenceNotice
                teamId={teamId}
                meeting={{ ...meeting, mine }}
                onChange={() => void load()}
              />
            )}
          </div>
        </ObjectCard>
      ) : null}

      {meeting.status !== 'cancelled' ? (
        <SummaryStrip
          label="Yoklama sayıları"
          items={[
            { key: 'expected', label: 'Beklenen', value: expected },
            { key: 'came', label: 'Geldi', value: came },
            ...(counts?.notices
              ? [{ key: 'notices', label: 'Katılamayacağını bildiren', value: counts.notices }]
              : []),
          ]}
        />
      ) : null}

      {(list.rows || manages) && meeting.status !== 'cancelled' ? (
        <section className="flex flex-col gap-3">
          <ListToolbar<View>
            query={query}
            onQuery={setQuery}
            placeholder="Üye ara"
            searchLabel="Üye ara"
            views={views}
            view={view}
            onView={setView}
            viewsLabel="Yoklama"
          />
          {shown.length ? (
            <DataList
              columns={columns}
              rows={shown}
              getRowId={(line) => line.key}
              rowLabel={(line) => lineName(line)}
            />
          ) : (
            <EmptyState
              kind={rows.length ? 'no-results' : 'first-use'}
              title={rows.length ? undefined : 'Beklenen kimse yok'}
              onClear={() => {
                setView('all');
                setQuery('');
              }}
            />
          )}
          {manages && open ? (
            <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
              Kapatınca {closeWords.charAt(0).toLocaleLowerCase('tr-TR')}
              {closeWords.slice(1)}
            </p>
          ) : null}
        </section>
      ) : null}

      {list.rows && meeting.status !== 'cancelled' ? (
        <AttendanceChanges teamId={teamId} meetingId={meetingId} rows={list.rows} version={list} />
      ) : null}

      {screen && open ? (
        <AttendanceScreen
          heading={`${teamName} · ${meeting.title} · ${dateLabel(meeting.startsAt)} ${timeOf(meeting.startsAt)}`}
          state={code}
          came={came}
          expected={expected}
          onClose={() => setScreen(false)}
        />
      ) : null}
      {summary && manages ? (
        <MeetingDrawer
          open={editing}
          onClose={() => setEditing(false)}
          summary={summary}
          meeting={meeting}
          onSaved={() => {
            setEditing(false);
            void load();
          }}
        />
      ) : null}
      {confirmDialog}
    </div>
  );
}
