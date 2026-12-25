'use client';

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  MenuCheckboxItem,
  Skeleton,
  StatCard,
  cn,
} from '@skylab-kulubu/skylcn-ui';
import { Download, Plus, RefreshCw } from 'lucide-react';
import dynamic from 'next/dynamic';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FilterPills } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState } from '@/components/chrome/PageState';
import { ChartBoundary } from '@/components/chrome/PanelChart';
import { Select } from '@/components/chrome/Select';
import { TeamOverviewList } from '@/components/club/TeamOverviewList';
import { TeamWeekHeatmap } from '@/components/club/TeamWeekHeatmap';
import { PageHeader } from '@/components/layout/PageHeader';
import { clubOverviewApi, type ClubOverview } from '@/lib/api/club-overview';
import { ProblemError } from '@/lib/api/core';
import { seasonsApi, type Season } from '@/lib/api/seasons';
import {
  CLUB_WEEKS,
  COMPARED,
  clubQuery,
  readClubFilters,
  toggleCompared,
  type ClubFilters,
} from '@/lib/club-overview';
import { coreProblemMessage } from '@/lib/core-problems';
import { changeText, isPast, percentText, trendText } from '@/lib/team-report';
import { workspaceTeamName } from '@/lib/team-workspace';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useNotify } from '@/lib/ui/use-notify';

const chartLoading = () => <Skeleton className="h-72 rounded-xl" />;
const TeamAttendance = dynamic(
  () => import('@/components/club/ClubCharts').then((m) => m.TeamAttendance),
  { ssr: false, loading: chartLoading },
);
const ClubTrend = dynamic(() => import('@/components/club/ClubCharts').then((m) => m.ClubTrend), {
  ssr: false,
  loading: chartLoading,
});
const TeamDeliveries = dynamic(
  () => import('@/components/club/ClubCharts').then((m) => m.TeamDeliveries),
  { ssr: false, loading: chartLoading },
);

/** The board's filters, kept in the address so a reload or a shared link opens the same board. */
function useClubFilters(): [ClubFilters, (change: Partial<ClubFilters>) => void] {
  const pathname = usePathname() || '/';
  const text = useSearchParams()?.toString() ?? '';
  const filters = useMemo(() => readClubFilters(new URLSearchParams(text)), [text]);
  const set = useCallback(
    (change: Partial<ClubFilters>) => {
      const params = new URLSearchParams(window.location.search);
      for (const [key, value] of Object.entries(change)) {
        const written = Array.isArray(value) ? value.join(',') : String(value ?? '');
        // Core's own length is not written
        if (written && !(key === 'weeks' && value === CLUB_WEEKS[0])) params.set(key, written);
        else params.delete(key);
      }
      const query = params.toString();
      window.history.replaceState(null, '', query ? `${pathname}?${query}` : pathname);
    },
    [pathname],
  );
  return [filters, set];
}

/**
 * Every open Team side by side: the club's figures, each Team's attendance against the club's
 * average, the weeks, who met when, the deliveries, and the list with statuses and alerts. A
 * Team opens its own board.
 */
export function ClubBoard() {
  const notify = useNotify();
  const [filters, setFilters] = useClubFilters();
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [overview, setOverview] = useState<ClubOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const round = useRef(0);

  const { season, weeks, area } = filters;
  const query = useMemo(() => clubQuery({ season, weeks, area }), [season, weeks, area]);

  useEffect(() => {
    let live = true;
    seasonsApi
      .list()
      .then((rows) => live && setSeasons(rows ?? []))
      // Without the list the board still reads the Season of now
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const load = useCallback(async () => {
    const mine = ++round.current;
    setLoading(true);
    setError(null);
    try {
      const answer = await clubOverviewApi.get(query);
      if (mine === round.current) setOverview(answer);
    } catch (cause) {
      if (mine !== round.current) return;
      // An area that is gone, from an old link: the whole club instead
      if (cause instanceof ProblemError && cause.code === 'area_invalid' && query.area) {
        setFilters({ area: '' });
        return;
      }
      setOverview(null);
      setError(coreProblemMessage(cause, 'Ekipler yüklenemedi'));
    } finally {
      if (mine === round.current) setLoading(false);
    }
  }, [query, setFilters]);

  useEffect(() => void load(), [load]);

  async function download() {
    setDownloading(true);
    setDownloadError(null);
    try {
      notify.success('İndirildi', await clubOverviewApi.download(query));
    } catch (cause) {
      setDownloadError(
        cause instanceof ProblemError && cause.code === 'audit_unavailable'
          ? 'Şu an indirilemiyor. Biraz sonra tekrar dene.'
          : coreProblemMessage(cause, 'Dosya hazırlanamadı. Tekrar dene.'),
      );
    } finally {
      setDownloading(false);
    }
  }

  const seasonValue = season || overview?.period.seasonId || '';
  const listed = seasons.some((row) => row.id === seasonValue);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader title="Ekip panosu" />
      <CommandBar label="Ekip panosu komutları">
        <Command
          icon={Download}
          label={downloading ? 'Hazırlanıyor…' : 'CSV indir'}
          disabled={downloading || !overview}
          onClick={() => void download()}
        />
        <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
      </CommandBar>
      {downloadError ? (
        <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
          {downloadError}
        </p>
      ) : null}

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {overview && overview.areas.length > 1 ? (
          <div className="-mx-1 max-w-full overflow-x-auto px-1 pb-1 sm:pb-0 [&_button]:whitespace-nowrap">
            <FilterPills
              ariaLabel="Alan"
              value={area}
              onChange={(value) => setFilters({ area: value })}
              options={[
                { value: '', label: 'Bütün alanlar' },
                ...overview.areas.map((row) => ({ value: row.id, label: workspaceTeamName(row) })),
              ]}
            />
          </div>
        ) : null}
        <div className="flex min-w-0 items-center gap-2 sm:ml-auto">
          <Select
            aria-label="Dönem"
            className="w-40"
            value={seasonValue}
            onChange={(event) => setFilters({ season: event.target.value })}
          >
            {listed ? null : (
              <option value={seasonValue}>
                {overview?.period.noSeason ? 'Dönem seç' : season ? 'Seçili dönem' : 'Bu dönem'}
              </option>
            )}
            {seasons.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {error ? (
        <EmptyState kind="failed" title={error} onRetry={() => void load()} />
      ) : !overview ? (
        <BoardSkeleton />
      ) : !overview.club.teams.total ? (
        <EmptyState kind="first-use" title="Açık ekip yok" />
      ) : (
        <div
          className={cn('flex min-w-0 flex-col gap-4', loading && 'opacity-60')}
          aria-busy={loading}
        >
          <ClubFigures overview={overview} narrowed={Boolean(area)} />
          <Charts overview={overview} filters={filters} onFilters={setFilters} />
          <section aria-label="Ekipler" className="flex min-w-0 flex-col gap-2">
            <h2 className="text-foreground-strong text-sm font-semibold">Ekipler</h2>
            {isPast(overview.period, new Date()) ? (
              <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
                Üye, son toplantı, durum ve uyarılar bugünkü; devam ve teslim seçilen dönemin.
              </p>
            ) : null}
            <TeamOverviewList teams={overview.teams} />
          </section>
        </div>
      )}
    </div>
  );
}

function Charts({
  overview,
  filters: { compare, weeks },
  onFilters,
}: {
  overview: ClubOverview;
  filters: ClubFilters;
  onFilters: (change: Partial<ClubFilters>) => void;
}) {
  const { teams, club, period } = overview;
  // A Season none holds today counts nothing: only the statuses and the alerts are left
  if (period.noSeason) {
    return <EmptyState kind="first-use" title="Bugün dönem yok. Dönem seç." />;
  }
  const compared = compare.map((id) => teams.find((row) => row.team.id === id));
  const full = compared.filter(Boolean).length >= COMPARED;
  // A pick the board does not show (another area's, a closed Team) holds no place
  const shown = compared.map((team) => team?.team.id ?? '');
  return (
    <>
      <div className="grid min-w-0 gap-4 xl:grid-cols-2">
        <ChartBoundary title="Ekiplere göre devam">
          <TeamAttendance teams={teams} average={club.attendance.rate} />
        </ChartBoundary>
        <ChartBoundary title="Ekiplere göre teslim">
          <TeamDeliveries teams={teams} />
        </ChartBoundary>
      </div>
      <section aria-label="Haftalar" className="flex min-w-0 flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-foreground-strong text-sm font-semibold">Hafta hafta</h2>
          <Select
            aria-label="Hafta sayısı"
            className="w-32"
            value={String(weeks)}
            onChange={(event) => onFilters({ weeks: Number(event.target.value) })}
          >
            {[...CLUB_WEEKS]
              .sort((a, b) => a - b)
              .map((count) => (
                <option key={count} value={count}>
                  {count} hafta
                </option>
              ))}
          </Select>
        </div>
        <ChartBoundary title="Devam eğilimi">
          <ClubTrend
            overview={overview}
            compared={compared}
            picker={
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button variant="outline" size="sm" className={BUTTON_TEXT}>
                      <Plus className="size-4" aria-hidden />
                      Ekip ekle
                    </Button>
                  }
                />
                <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
                  {teams.map(({ team }) => {
                    const checked = compare.includes(team.id);
                    return (
                      <MenuCheckboxItem
                        key={team.id}
                        checked={checked}
                        disabled={full && !checked}
                        onCheckedChange={() =>
                          onFilters({ compare: toggleCompared(shown, team.id) })
                        }
                      >
                        {workspaceTeamName(team)}
                      </MenuCheckboxItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            }
          />
        </ChartBoundary>
        <TeamWeekHeatmap weeks={club.attendance.weeks} teams={teams} />
      </section>
    </>
  );
}

/** The club's figures; they count every open Team, also while the board shows one area. */
function ClubFigures({ overview, narrowed }: { overview: ClubOverview; narrowed: boolean }) {
  const { teams, members, meetings, attendance, tasks } = overview.club;
  const past = isPast(overview.period, new Date());
  // Core counts these three as of now in every period
  const now = (hint: string) => (past ? `Bugün: ${hint.toLocaleLowerCase('tr')}` : hint);
  const change = changeText(attendance);
  const more = teams.active - teams.previouslyActive;
  const trend = attendance.weeks.flatMap((week) => (week.rate === null ? [] : [week.rate * 100]));
  return (
    <section aria-label="Kulüp geneli" className="flex flex-col gap-2">
      {narrowed ? (
        <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Kulüp geneli</p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        <StatCard
          label="Aktif ekip"
          value={`${teams.active} / ${teams.total}`}
          delta={more ? `${more > 0 ? '+' : '−'}${Math.abs(more)}` : undefined}
          deltaTone={more > 0 ? 'positive' : 'negative'}
          hint={now('Son 21 günde toplandı')}
        />
        <StatCard
          label="Aktif ekip üyesi"
          value={`${members.active} / ${members.total}`}
          hint={now('Son 28 gün')}
        />
        <StatCard label="Toplantı" value={meetings} hint="Dönemde kapanan" />
        <StatCard
          label="Ortalama devam"
          value={percentText(attendance.rate)}
          delta={change?.text}
          deltaTone={change?.tone}
          hint={trendText(attendance, past) ?? undefined}
          trend={trend.length > 1 ? trend : undefined}
        />
        <StatCard
          label="Zamanında teslim"
          value={percentText(tasks.rate)}
          hint={`${tasks.onTime} zamanında, ${tasks.late} geç, ${tasks.missing} eksik`}
        />
        <StatCard
          label="Uyarılı ekip"
          value={`${teams.alerted} / ${teams.total}`}
          hint={past ? 'Bugün' : undefined}
        />
      </div>
    </section>
  );
}

function BoardSkeleton() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Yükleniyor">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="h-20 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}
