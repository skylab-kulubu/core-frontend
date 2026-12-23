'use client';

import { DataListTitle, MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import { CalendarPlus, Plus, RefreshCw, Repeat } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { ListBody, RowMenu, useListFitsScreen } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Select } from '@/components/chrome/Select';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { MeetingDrawer, SeriesDrawer } from '@/components/workspace/MeetingForms';
import { MinutesList, useFoundMinutes } from '@/components/workspace/MinutesList';
import {
  LeaveForTeamPage,
  WorkspaceSummaryNotice,
  useTeamWorkspace,
} from '@/components/workspace/TeamWorkspace';
import { seasonsApi, type Season } from '@/lib/api/seasons';
import { workspacesApi, type Meeting, type MeetingSeries } from '@/lib/api/workspaces';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  attendanceChipKind,
  attendanceLabel,
  dayLabel,
  managesSomething,
  meetingHref,
  managesScope,
  meetingProblemMessage,
  meetingStateChip,
  meetingStateLabel,
  scopeLabel,
  shortWhen,
  timeRange,
  weekdayName,
} from '@/lib/team-workspace';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

type View = 'upcoming' | 'past' | 'series' | 'minutes';

type Lists = { meetings: Meeting[]; series: MeetingSeries[] };

/** A meeting still to come or going on: not ended yet, or its attendance still open. */
function isUpcoming(meeting: Meeting, now: number): boolean {
  return meeting.status === 'open' || new Date(meeting.endsAt).getTime() > now;
}

/**
 * Toplantılar: the Team's meetings to come and held (its weekly series' and the ones on their
 * own), its series, and its minutes, searched in core. A manager adds a meeting or a series, cancels one date or takes it
 * back; a member sees their own attendance on the meetings held.
 */
export default function MeetingsPage() {
  const workspace = useTeamWorkspace();
  const fits = useListFitsScreen();
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const [actionError, setActionError] = useState<string | null>(null);
  const [lists, setLists] = useState<Lists | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('upcoming');
  const [query, setQuery] = useState('');
  const [season, setSeason] = useState('');
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [meetingDrawer, setMeetingDrawer] = useState(false);
  const [seriesDrawer, setSeriesDrawer] = useState<{ series: MeetingSeries | null } | null>(null);
  const teamId = workspace?.teamId ?? '';
  const summary = workspace?.summary ?? null;
  const manages = managesSomething(summary);

  const load = useCallback(async () => {
    if (!teamId) return;
    try {
      const [meetings, series] = await Promise.all([
        workspacesApi.listMeetings(teamId),
        workspacesApi.listSeries(teamId),
      ]);
      setLists({ meetings, series });
      setNow(Date.now());
      setError(null);
    } catch (cause) {
      setError(coreProblemMessage(cause, 'Toplantılar yüklenemedi'));
    }
  }, [teamId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Read once whatever the view, so a core without minutes shows no Tutanaklar
  const found = useFoundMinutes(
    teamId,
    view === 'minutes' ? query : '',
    view === 'minutes' ? season : '',
  );
  useEffect(() => {
    if (!found.has) return;
    // Without the Seasons the minutes are searched in all of them
    seasonsApi
      .list()
      .then((rows) => setSeasons(rows ?? []))
      .catch(() => undefined);
  }, [found.has]);

  const split = useMemo(() => {
    const meetings = lists?.meetings ?? [];
    const upcoming = meetings
      .filter((m) => isUpcoming(m, now))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const past = meetings
      .filter((m) => !isUpcoming(m, now))
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
    return { upcoming, past, series: lists?.series ?? [] };
  }, [lists, now]);

  if (!workspace) return <LeaveForTeamPage />;

  // One date of a series (or a meeting on its own) off, with Geri al on the toast and the row
  async function toggleCancel(meeting: Meeting) {
    setActionError(null);
    try {
      if (meeting.status === 'cancelled') {
        await workspacesApi.restoreMeeting(teamId, meeting.id);
        notify.success('İptal geri alındı');
      } else {
        await workspacesApi.cancelMeeting(teamId, meeting.id);
        notify.undoable(
          'Bu tarih iptal edildi',
          async () => {
            await workspacesApi.restoreMeeting(teamId, meeting.id);
            await load();
          },
          'İptal geri alındı',
        );
      }
      await load();
    } catch (cause) {
      setActionError(meetingProblemMessage(cause, 'Kaydedilemedi'));
    }
  }

  function archiveSeries(series: MeetingSeries) {
    confirm({
      title: `"${series.title}" serisi durdurulsun mu?`,
      description:
        'Gelecekteki ve kimsenin tek tek değiştirmediği toplantıları da kalkar. Yapılmış toplantılar kalır.',
      actionLabel: 'Seriyi durdur',
      destructive: true,
      failure: 'Seri durdurulamadı',
      onConfirm: async () => {
        await workspacesApi.archiveSeries(teamId, series.id);
        notify.success('Seri durduruldu');
        await load();
      },
    });
  }

  const q = query.trim().toLocaleLowerCase('tr-TR');
  const shownMeetings = (view === 'past' ? split.past : split.upcoming).filter(
    (m) => !q || m.title.toLocaleLowerCase('tr-TR').includes(q),
  );
  const shownSeries = split.series.filter(
    (s) => !q || s.title.toLocaleLowerCase('tr-TR').includes(q),
  );
  const date = new Date(now);

  const meetingColumns = [
    {
      id: 'title',
      width: 'minmax(0,1fr)',
      header: 'Toplantı',
      cell: (m: Meeting) => (
        <DataListTitle
          title={
            <Link href={meetingHref(teamId, m.id)} className="hover:underline">
              {m.title}
            </Link>
          }
          subtitle={
            <span className={cn('text-muted-foreground block truncate', TEXT_SECONDARY)}>
              {/* The time has its own column from md; on a phone it leads this line */}
              <span className="md:hidden">{shortWhen(m.startsAt, date)} · </span>
              {[scopeLabel(m.scope, summary), m.location || (m.onlineUrl ? 'Çevrim içi' : '')]
                .filter(Boolean)
                .join(' · ')}
            </span>
          }
        />
      ),
    },
    {
      id: 'when',
      width: '13rem',
      from: 'md' as const,
      header: 'Zaman',
      cell: (m: Meeting) => (
        <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {dayLabel(m.startsAt, date)} · {timeRange(m)}
        </span>
      ),
    },
    {
      id: 'state',
      width: '7.5rem',
      header: view === 'past' && !manages ? 'Yoklamam' : 'Durum',
      cell: (m: Meeting) => {
        const mine = m.mine;
        const kind = mine ? attendanceChipKind(mine.status) : null;
        if (view === 'past' && !manages && mine && kind) {
          return <StatusChip kind={kind} label={attendanceLabel(mine.status, mine.markedAt)} />;
        }
        return <StatusChip kind={meetingStateChip(m.status)} label={meetingStateLabel(m.status)} />;
      },
    },
    ...(manages
      ? [
          {
            id: 'menu',
            width: '2.5rem',
            interactive: true,
            cell: (m: Meeting) =>
              m.can.manage && (m.status === 'scheduled' || m.status === 'cancelled') ? (
                <RowMenu rowName={m.title}>
                  <MenuItem
                    destructive={m.status === 'scheduled'}
                    onClick={() => void toggleCancel(m)}
                  >
                    {m.status === 'cancelled' ? 'İptali geri al' : 'Bu tarihi iptal et'}
                  </MenuItem>
                </RowMenu>
              ) : null,
          },
        ]
      : []),
  ];

  const seriesColumns = [
    {
      id: 'title',
      width: 'minmax(0,1fr)',
      header: 'Seri',
      cell: (s: MeetingSeries) => (
        <DataListTitle
          title={s.title}
          subtitle={
            <span className={cn('text-muted-foreground block truncate', TEXT_SECONDARY)}>
              <span className="md:hidden">
                Her {weekdayName(s.weekday).toLocaleLowerCase('tr-TR')} {s.startTime} ·{' '}
              </span>
              {[scopeLabel(s.scope, summary), s.location || (s.onlineUrl ? 'Çevrim içi' : '')]
                .filter(Boolean)
                .join(' · ')}
            </span>
          }
        />
      ),
    },
    {
      id: 'when',
      width: '13rem',
      from: 'md' as const,
      header: 'Zaman',
      cell: (s: MeetingSeries) => (
        <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          Her {weekdayName(s.weekday).toLocaleLowerCase('tr-TR')} {s.startTime} ·{' '}
          {s.durationMinutes} dk
        </span>
      ),
    },
    {
      id: 'range',
      width: '11rem',
      from: 'md' as const,
      header: 'Tarihler',
      cell: (s: MeetingSeries) => (
        <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {s.startsOn} – {s.endsOn ?? 'dönem sonu'}
        </span>
      ),
    },
    ...(manages
      ? [
          {
            id: 'menu',
            width: '2.5rem',
            interactive: true,
            // core lets change a series only whom manages its whole scope: a Sub-team's
            // Leader not the whole Team's series
            cell: (s: MeetingSeries) =>
              managesScope(summary, s.scope) ? (
                <RowMenu rowName={s.title}>
                  <MenuItem onClick={() => setSeriesDrawer({ series: s })}>Düzenle</MenuItem>
                  <MenuItem destructive onClick={() => archiveSeries(s)}>
                    Seriyi durdur
                  </MenuItem>
                </RowMenu>
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <div className={cn('flex min-w-0 flex-col gap-4', fits && 'md:min-h-0 md:flex-1')}>
      <WorkspaceSummaryNotice workspace={workspace} />
      <CommandBar label="Toplantı komutları">
        {manages ? (
          <>
            <Command
              primary
              icon={Plus}
              label="Toplantı ekle"
              onClick={() => setMeetingDrawer(true)}
            />
            <Command
              icon={Repeat}
              label="Seri ekle"
              onClick={() => setSeriesDrawer({ series: null })}
            />
          </>
        ) : null}
        <Command
          icon={RefreshCw}
          label="Yenile"
          onClick={() => {
            void load();
            found.reload();
          }}
        />
      </CommandBar>

      <ListToolbar<View>
        query={query}
        onQuery={setQuery}
        placeholder={view === 'minutes' ? 'Tutanaklarda ara' : 'Toplantı ara'}
        searchLabel={view === 'minutes' ? 'Tutanaklarda ara' : 'Toplantı ara'}
        commitDelay={view === 'minutes' ? 250 : 0}
        views={[
          { value: 'upcoming', label: 'Yaklaşan', count: split.upcoming.length },
          { value: 'past', label: 'Geçmiş', count: split.past.length },
          { value: 'series', label: 'Seriler', count: split.series.length },
          ...(found.has ? [{ value: 'minutes' as const, label: 'Tutanaklar' }] : []),
        ]}
        view={view}
        onView={setView}
        viewsLabel="Toplantılar"
      >
        {view === 'minutes' && seasons.length > 1 ? (
          <Select
            aria-label="Dönem"
            className="w-44"
            value={season}
            onChange={(event) => setSeason(event.target.value)}
          >
            <option value="">Bütün dönemler</option>
            {seasons.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </Select>
        ) : null}
      </ListToolbar>

      {actionError ? (
        <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
          {actionError}
        </p>
      ) : null}

      <ListBody label="Toplantılar">
        {view === 'minutes' ? (
          <MinutesList
            teamId={teamId}
            found={found}
            filtered={Boolean(q || season)}
            onClear={() => {
              setQuery('');
              setSeason('');
            }}
          />
        ) : error ? (
          <EmptyState kind="failed" title={error} onRetry={() => void load()} />
        ) : !lists ? (
          <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>
        ) : view === 'series' ? (
          shownSeries.length ? (
            <DataList
              columns={seriesColumns}
              rows={shownSeries}
              getRowId={(s) => s.id}
              rowLabel={(s) => s.title}
            />
          ) : (
            <EmptyState
              kind={q ? 'no-results' : 'first-use'}
              title={q ? undefined : 'Seri yok'}
              onClear={() => setQuery('')}
            />
          )
        ) : shownMeetings.length ? (
          <DataList
            columns={meetingColumns}
            rows={shownMeetings}
            getRowId={(m) => m.id}
            rowLabel={(m) => m.title}
          />
        ) : (
          <EmptyState
            kind={q ? 'no-results' : 'first-use'}
            title={
              q ? undefined : view === 'past' ? 'Geçmiş toplantı yok' : 'Yaklaşan toplantı yok'
            }
            action={
              manages && !q && view === 'upcoming' ? (
                <Command
                  icon={CalendarPlus}
                  label="Toplantı ekle"
                  onClick={() => setMeetingDrawer(true)}
                />
              ) : undefined
            }
            onClear={() => setQuery('')}
          />
        )}
      </ListBody>

      {summary && manages ? (
        <>
          <MeetingDrawer
            open={meetingDrawer}
            onClose={() => setMeetingDrawer(false)}
            summary={summary}
            onSaved={() => {
              setMeetingDrawer(false);
              void load();
            }}
          />
          <SeriesDrawer
            open={seriesDrawer !== null}
            onClose={() => setSeriesDrawer(null)}
            summary={summary}
            series={seriesDrawer?.series}
            onSaved={() => {
              setSeriesDrawer(null);
              void load();
            }}
          />
        </>
      ) : null}
      {confirmDialog}
    </div>
  );
}
