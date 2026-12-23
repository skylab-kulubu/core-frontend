'use client';

import { Skeleton, StatCard, cn } from '@skylab-kulubu/skylcn-ui';
import dynamic from 'next/dynamic';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Field } from '@/components/chrome/Field';
import { FilterPills } from '@/components/chrome/ListToolbar';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { ChartBoundary } from '@/components/chrome/PanelChart';
import { Select } from '@/components/chrome/Select';
import { panelNeighbours } from '@/components/chrome/SidePanel';
import { AttendanceMatrix } from '@/components/workspace/AttendanceMatrix';
import { MemberCard } from '@/components/workspace/MemberCard';
import { TeamReportDownload } from '@/components/workspace/TeamReportDownload';
import { TeamStatusCard } from '@/components/workspace/TeamStatusCard';
import type { TeamWorkspaceValue } from '@/components/workspace/TeamWorkspace';
import { ProblemError } from '@/lib/api/core';
import { seasonsApi, type Season } from '@/lib/api/seasons';
import { workspaceReportApi, type ReportQuery, type TeamReport } from '@/lib/api/workspace-report';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  answersQuery,
  attentionText,
  changeText,
  isPast,
  percentText,
  personName,
  readBoardFilters,
  readsWholeReport,
  reportQuery,
  reportScopes,
  trendText,
  weekPoints,
  type BoardFilters,
} from '@/lib/team-report';
import { tasksHref } from '@/lib/team-tasks';
import { workspaceTeamName } from '@/lib/team-workspace';
import { useListParams } from '@/lib/ui/use-list-params';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const chartLoading = () => <Skeleton className="h-72 rounded-xl" />;
const WeeklyAttendance = dynamic(
  () => import('@/components/workspace/TeamReportCharts').then((m) => m.WeeklyAttendance),
  { ssr: false, loading: chartLoading },
);
const TaskDeliveries = dynamic(
  () => import('@/components/workspace/TeamReportCharts').then((m) => m.TaskDeliveries),
  { ssr: false, loading: chartLoading },
);

/** The period picker's row for two days in place of a Season. */
const RANGE = 'range';

/** The board's filters, kept in the address so a reload or a shared link opens the same board. */
function useBoardFilters(): [BoardFilters, (change: Partial<BoardFilters>) => void] {
  const pathname = usePathname() || '/';
  const text = useSearchParams()?.toString() ?? '';
  const filters = useMemo(() => readBoardFilters(new URLSearchParams(text)), [text]);
  const set = useCallback(
    (change: Partial<BoardFilters>) => {
      const params = new URLSearchParams(window.location.search);
      for (const [key, value] of Object.entries(change)) {
        if (value) params.set(key, value);
        else params.delete(key);
      }
      const query = params.toString();
      window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
    },
    [pathname],
  );
  return [filters, set];
}

/** `past` is told once, when the answer comes: a page left open does not turn its period old. */
type Held = { report: TeamReport; query: ReportQuery; past: boolean };

/**
 * The Team's board for whom reads its report: figures against the weeks before, the weekly
 * attendance, who needs attention, who came to which meeting and how the tasks were handed in.
 * A Sub-team's Leader sees their own Sub-team's.
 */
export function TeamBoard({
  workspace,
  onMissing,
}: {
  workspace: TeamWorkspaceValue;
  /** core has no report for this Team (404: an older core, or the workspace just closed). */
  onMissing: () => void;
}) {
  const { teamId, summary } = workspace;
  const role = summary?.role ?? workspace.team.role;
  const whole = readsWholeReport(role);
  const scopes = useMemo(() => reportScopes(role, summary), [role, summary]);
  const [filters, setFilters] = useBoardFilters();
  const [{ panel }, setList] = useListParams();
  const [range, setRange] = useState(false);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [held, setHeld] = useState<Held | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [seasonsRead, setSeasonsRead] = useState(false);
  // What core counts against the whole Team now, kept while the board shows a Sub-team; null until
  // a report says this core has statuses
  const [alerts, setAlerts] = useState<TeamReport['alerts']>(null);
  const [named, setNamed] = useState<Pick<Season, 'id' | 'name'> | null>(null);
  const missing = useRef(onMissing);
  missing.current = onMissing;
  const heldNow = useRef<Held | null>(null);
  const round = useRef(0);

  // A Sub-team's Leader always names one of theirs; an unknown one in the address is theirs' first
  const known = scopes.some((team) => team.id === filters.scope);
  const scope = whole ? filters.scope : known ? filters.scope : (scopes[0]?.id ?? '');
  const ready = whole || Boolean(scope);
  const { season, from, to } = filters;
  const query = useMemo(() => reportQuery({ season, from, to, scope }), [season, from, to, scope]);

  useEffect(() => {
    let live = true;
    seasonsApi
      .list()
      .then((rows) => live && setSeasons(rows ?? []))
      // Without the list the board still reads the Season of now and a range of days
      .catch(() => {})
      .finally(() => live && setSeasonsRead(true));
    return () => {
      live = false;
    };
  }, []);

  const load = useCallback(async () => {
    const mine = ++round.current;
    setLoading(true);
    setError(null);
    try {
      const report = await workspaceReportApi.report(teamId, query);
      if (mine !== round.current) return;
      heldNow.current = { report, query, past: isPast(report.period, new Date()) };
      setHeld(heldNow.current);
      if (report.alerts !== undefined) setAlerts((known) => report.alerts ?? known ?? []);
    } catch (cause) {
      if (mine !== round.current) return;
      heldNow.current = null;
      setHeld(null);
      if (cause instanceof ProblemError && cause.status === 404) {
        missing.current();
        return;
      }
      // The status does not wait for the figures; a core without statuses answers its own 404
      setAlerts((known) => known ?? []);
      setError(
        coreProblemMessage(cause, 'Ekip raporu yüklenemedi', {
          403: 'Bu raporu görmeye yetkin yok.',
        }),
      );
    } finally {
      if (mine === round.current) setLoading(false);
    }
  }, [teamId, query]);

  useEffect(() => {
    if (!ready) return;
    const last = heldNow.current;
    // Opening a card writes the Season of now into the address: the same report, not read again
    if (
      last &&
      last.report.team.id === teamId &&
      answersQuery({ query: last.query, period: last.report.period }, query)
    ) {
      // Back on what is shown: an answer still under way for other filters is not awaited
      round.current += 1;
      setLoading(false);
      return;
    }
    void load();
  }, [ready, teamId, query, load]);

  // An archived Season is not in the list; the address may still name one
  const unlisted = seasonsRead && season && !seasons.some((row) => row.id === season) ? season : '';
  useEffect(() => {
    if (!unlisted) return;
    let live = true;
    seasonsApi
      .get(unlisted)
      .then((row) => live && setNamed(row))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [unlisted]);

  const report = held?.report ?? null;
  const period = report?.period;
  const people = report?.people ?? [];
  const past = held?.past ?? false;
  const open = panelNeighbours(people, panel, (person) => person.userId);

  const byDays = range || Boolean(from || to);

  /** The card's link names its Season: without one a former member's card may not be found. */
  function openCard(userId: string) {
    if (!season && !byDays && period?.seasonId) setFilters({ season: period.seasonId });
    setList({ panel: userId });
  }

  const seasonValue = byDays ? RANGE : season || period?.seasonId || '';
  const listed = seasons.some((row) => row.id === seasonValue);

  const unlistedLabel = period?.noSeason
    ? 'Dönem seç'
    : !season
      ? 'Bu dönem'
      : named?.id === season
        ? named.name
        : 'Seçili dönem';

  function pickPeriod(value: string) {
    setRange(value === RANGE);
    setFilters(value === RANGE ? { season: '' } : { season: value, from: '', to: '' });
  }

  /** The day boxes stay while a day is cleared, also where a link brought them. */
  function pickDay(change: Partial<BoardFilters>) {
    setRange(true);
    setFilters({ season: '', ...change });
  }

  return (
    <section aria-label="Ekip panosu" className="flex min-w-0 flex-col gap-4">
      {whole && alerts ? (
        <TeamStatusCard teamId={teamId} canWrite={summary?.can.manage === true} alerts={alerts} />
      ) : null}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {scopes.length > (whole ? 0 : 1) ? (
          <div className="-mx-1 max-w-full overflow-x-auto px-1 pb-1 sm:pb-0 [&_button]:whitespace-nowrap">
            <FilterPills
              ariaLabel="Kapsam"
              value={scope}
              onChange={(value) => setFilters({ scope: value })}
              options={[
                ...(whole ? [{ value: '', label: 'Bütün ekip' }] : []),
                ...scopes.map((team) => ({ value: team.id, label: workspaceTeamName(team) })),
              ]}
            />
          </div>
        ) : null}
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto">
          <Select
            aria-label="Dönem"
            className="w-40"
            value={seasonValue}
            onChange={(event) => pickPeriod(event.target.value)}
          >
            {listed || byDays ? null : <option value={seasonValue}>{unlistedLabel}</option>}
            {seasons.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
            <option value={RANGE}>Tarih aralığı</option>
          </Select>
          {byDays ? (
            <>
              <Field
                type="date"
                aria-label="İlk gün"
                className="w-36"
                value={from}
                max={to || undefined}
                onChange={(event) => pickDay({ from: event.target.value })}
              />
              <Field
                type="date"
                aria-label="Son gün"
                className="w-36"
                value={to}
                min={from || undefined}
                onChange={(event) => pickDay({ to: event.target.value })}
              />
            </>
          ) : null}
          {report && !report.period.noSeason ? (
            <TeamReportDownload teamId={teamId} query={query} />
          ) : null}
        </div>
      </div>

      {!ready ? (
        workspace.summaryFailed ? null : (
          <BoardSkeleton />
        )
      ) : error ? (
        <EmptyState kind="failed" title={error} onRetry={() => void load()} />
      ) : !report ? (
        <BoardSkeleton />
      ) : report.period.noSeason ? (
        <EmptyState kind="first-use" title="Bugün dönem yok. Dönem ya da tarih seç." />
      ) : (
        <div
          className={cn('flex min-w-0 flex-col gap-4', loading && 'opacity-60')}
          aria-busy={loading}
        >
          <Figures report={report} teamId={teamId} past={past} />
          <div className="grid min-w-0 gap-4 lg:grid-cols-3">
            <div className={cn('min-w-0', past ? 'lg:col-span-3' : 'lg:col-span-2')}>
              <ChartBoundary title="Haftalık devam">
                <WeeklyAttendance
                  weeks={report.attendance.weeks}
                  average={report.clubAverage?.attendance ?? null}
                />
              </ChartBoundary>
            </div>
            {/* Who needs a Leader now; a period that is over has nobody to call */}
            {past ? null : <AttentionCard report={report} onPerson={openCard} />}
          </div>
          <AttendanceMatrix meetings={report.meetings} people={report.people} onPerson={openCard} />
          <ChartBoundary title="Görev teslimleri">
            <TaskDeliveries items={report.tasks.items} />
          </ChartBoundary>
        </div>
      )}

      <MemberCard
        teamId={teamId}
        userId={panel}
        name={open.row ? personName(open.row) : undefined}
        period={query}
        whole={whole}
        onClose={() => setList({ panel: null })}
        onPrev={open.prev ? () => setList({ panel: open.prev }) : undefined}
        onNext={open.next ? () => setList({ panel: open.next }) : undefined}
      />
    </section>
  );
}

function BoardSkeleton() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Yükleniyor">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-20 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}

/** A figure's line with the club's average after it, when core gives one. */
function withAverage(hint: string | null, average: number | null | undefined) {
  const club = typeof average === 'number' ? `Kulüp ortalaması ${percentText(average)}` : null;
  return [hint, club].filter(Boolean).join(' · ') || undefined;
}

/** The figures, each against what it is a part of or the weeks before. */
function Figures({ report, teamId, past }: { report: TeamReport; teamId: string; past: boolean }) {
  const { members, attendance, tasks } = report;
  const change = changeText(attendance);
  const trend = weekPoints(attendance.weeks).map((point) => point.rate);
  const average = report.clubAverage;
  const counted = tasks.onTime + tasks.late + tasks.missing;
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <StatCard
        label="Üye"
        value={members.total}
        hint={past ? 'Bugünkü üyeler' : `Son 28 günde ${members.active} aktif`}
      />
      <StatCard
        label="Devam oranı"
        value={percentText(attendance.rate)}
        delta={change?.text}
        deltaTone={change?.tone}
        hint={withAverage(
          trendText(attendance, past) ?? (past ? null : 'Son 4 haftada oran yok'),
          average?.attendance,
        )}
        trend={trend.length > 1 ? trend : undefined}
      />
      <StatCard
        label="Zamanında teslim"
        value={percentText(tasks.rate)}
        hint={withAverage(
          counted
            ? `${tasks.onTime} zamanında, ${tasks.late} geç, ${tasks.missing} eksik`
            : 'Teslim yok',
          average?.onTime,
        )}
      />
      <StatCard
        label="Açık görev"
        value={tasks.open}
        hint={`${tasks.pending} teslim bekleniyor`}
        // Görevler lists the whole Team's: no link from a Sub-team's figure
        href={report.scope ? undefined : tasksHref(teamId)}
      />
    </div>
  );
}

function AttentionCard({
  report,
  onPerson,
}: {
  report: TeamReport;
  onPerson: (userId: string) => void;
}) {
  const people = report.people.filter((person) => person.attention.length > 0);
  return (
    <ObjectCard title="Dikkat isteyen üyeler">
      {people.length ? (
        <ul className="divide-border-subtle flex max-h-64 flex-col divide-y overflow-y-auto">
          {people.map((person) => (
            <li key={person.userId}>
              <button
                type="button"
                onClick={() => onPerson(person.userId)}
                className="hover:bg-accent focus-visible:ring-ring flex w-full items-center gap-3 rounded-md px-2 py-2 text-left outline-hidden focus-visible:ring-2 focus-visible:ring-inset"
              >
                <span className="min-w-0 flex-1">
                  <span className="text-foreground block truncate text-sm">
                    {personName(person)}
                  </span>
                  <span className={cn('text-muted-foreground block', TEXT_SECONDARY)}>
                    {person.attention.map(attentionText).join(' · ')}
                  </span>
                </span>
                <span
                  className={cn('text-secondary-foreground shrink-0 tabular-nums', TEXT_SECONDARY)}
                >
                  {percentText(person.attendance.rate)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          Üst üste gelmeyen ya da görevi eksik üye yok.
        </p>
      )}
    </ObjectCard>
  );
}
