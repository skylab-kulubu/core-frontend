'use client';

import { BarList, Skeleton, StatCard, cn } from '@skylab-kulubu/skylcn-ui';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { ChartBoundary } from '@/components/chrome/PanelChart';
import { Select } from '@/components/chrome/Select';
import { SideScroll } from '@/components/chrome/SideScroll';
import { StateCard } from '@/components/chrome/StateCard';
import { PageHeader } from '@/components/layout/PageHeader';
import { InPlace, shareText } from '@/components/news/NewsResults';
import { NewsTabs } from '@/components/news/NewsTabs';
import { useNewsYear } from '@/components/news/use-news-summary';
import type { NewsSummaryTeam, NewsSummaryTop, NewsYearSummary } from '@/lib/api/news-summary';
import { seasonsApi, type Season } from '@/lib/api/seasons';
import { useCapabilities } from '@/lib/capabilities-context';
import {
  MEASURES,
  NO_SEASON,
  clicksOf,
  istanbulDay,
  measureOf,
  measureText,
  monthsSoFar,
  noClickersText,
  previousLabel,
  published,
  summaryTeamName,
  teamsBy,
  yearOptions,
  type Measure,
} from '@/lib/news-summary';
import {
  KIND_UNTITLED,
  NEWS_AREA_TITLE,
  NEWS_YEAR_HREF,
  newsBase,
  newsCapabilities,
  readsYear,
} from '@/lib/news-ui';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const chartLoading = () => <Skeleton className="h-80 rounded-xl" />;
const PublishedByMonth = dynamic(
  () => import('@/components/news/NewsYearCharts').then((m) => m.PublishedByMonth),
  { ssr: false, loading: chartLoading },
);
const ClicksByMonth = dynamic(
  () => import('@/components/news/NewsYearCharts').then((m) => m.ClicksByMonth),
  { ssr: false, loading: chartLoading },
);

const number = (value: number) => value.toLocaleString('tr-TR');

/** "Sonuçlar" of the area: what came of a year's News, for who reads them all or leads a Team. */
export function NewsYear() {
  const capabilities = useCapabilities();
  if (capabilities.status === 'loading') return <PageSkeleton />;
  if (capabilities.status === 'failed') {
    return (
      <EmptyState kind="failed" title="Sonuçlar yüklenemedi" onRetry={() => location.reload()} />
    );
  }
  const news = newsCapabilities(capabilities);
  if (!news) return <StateCard title="Haber ve duyuru yazımı kapalı" />;
  if (!readsYear(news)) return <Forbidden pageTitle={NEWS_AREA_TITLE} />;
  return <Year />;
}

function Year() {
  const pathname = usePathname() || NEWS_YEAR_HREF;
  const season = useSearchParams()?.get('season') ?? '';
  const { answer, loading, retry } = useNewsYear(season);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const today = istanbulDay(new Date());

  useEffect(() => {
    let live = true;
    seasonsApi
      .list()
      .then((rows) => live && setSeasons(rows ?? []))
      // Without the list the year core answers is still there
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const summary = answer?.status === 'ready' ? answer.data : null;
  const years = useMemo(
    () => yearOptions(seasons, summary?.season ?? null, today),
    [seasons, summary?.season, today],
  );

  if (answer?.status === 'denied') return <Forbidden pageTitle={NEWS_AREA_TITLE} />;
  if (answer?.status === 'none') return <StateCard title="Haber sonuçları henüz açılmadı" />;

  // The one asked for while it is read, else the one answered
  const chosen = season || (summary ? (summary.season?.id ?? NO_SEASON) : '');
  const listed = chosen === NO_SEASON || years.some((year) => year.id === chosen);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3">
        <PageHeader title={NEWS_AREA_TITLE} />
        <NewsTabs active={NEWS_YEAR_HREF} />
        <Select
          aria-label="Yıl"
          className="w-44"
          value={chosen}
          onChange={(event) =>
            window.history.replaceState(null, '', `${pathname}?season=${event.target.value}`)
          }
        >
          {listed ? null : (
            <option value={chosen} disabled>
              Yıl seç
            </option>
          )}
          {years.map((year) => (
            <option key={year.id} value={year.id}>
              {year.name}
            </option>
          ))}
          <option value={NO_SEASON}>Yılı olmayanlar</option>
        </Select>
      </div>

      {!answer ? (
        <Loading />
      ) : answer.status === 'unknown' ? (
        <EmptyState kind="no-results" title="Bu yıl bulunamadı" />
      ) : answer.status !== 'ready' ? (
        <EmptyState kind="failed" title="Sonuçlar yüklenemedi" onRetry={retry} />
      ) : (
        <div
          className={cn('flex min-w-0 flex-col gap-4', loading && 'opacity-60')}
          aria-busy={loading}
        >
          <Results summary={answer.data} today={today} />
        </div>
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Yükleniyor">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-20 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-80 rounded-xl" />
    </div>
  );
}

function Results({ summary, today }: { summary: NewsYearSummary; today: string }) {
  if (!published(summary.totals)) {
    return (
      <EmptyState
        kind="first-use"
        title={summary.season ? 'Bu yılda yayın yok' : 'Yılı olmayan haber yok'}
      />
    );
  }
  const months = monthsSoFar(summary, today);
  return (
    <>
      <Cards summary={summary} today={today} />
      {months.length ? (
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          <ChartBoundary title="Aylık yayın">
            <PublishedByMonth months={months} />
          </ChartBoundary>
          <ChartBoundary title="Aylık kısa link tıklaması">
            <ClicksByMonth months={months} />
          </ChartBoundary>
        </div>
      ) : null}
      <div className={cn('grid min-w-0 gap-4', summary.byTeam.length > 1 && 'lg:grid-cols-2')}>
        {summary.byTeam.length > 1 ? <Teams rows={summary.byTeam} /> : null}
        <Top rows={summary.top} />
      </div>
      <TeamTable rows={summary.byTeam} />
    </>
  );
}

/** A card's lines under its number; a line that is not there is left out. */
function lines(...rows: (string | null | false | undefined)[]): ReactNode {
  const said = rows.filter(Boolean);
  if (!said.length) return undefined;
  return said.map((line, i) => (
    <span key={i} className="block">
      {line}
    </span>
  ));
}

function Cards({ summary, today }: { summary: NewsYearSummary; today: string }) {
  const { totals, previous } = summary;
  const before = previousLabel(summary, today);
  const was = previous?.totals;
  /** The line of the Season before; none without one, or without its number. */
  const against = (value: number | null | undefined, more = '') =>
    before && typeof value === 'number' ? `${before}: ${number(value)}${more}` : null;
  const share = (counts: typeof totals) =>
    counts.clickers !== null && counts.tracked ? shareText(counts.clickers, counts.tracked) : '';

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        className="items-start"
        label="Yayımlanan"
        value={published(totals)}
        hint={lines(
          `${number(totals.haber)} haber, ${number(totals.duyuru)} duyuru`,
          against(was && published(was)),
        )}
      />
      <StatCard
        className="items-start"
        label="Giden e-posta"
        value={totals.sent ?? <InPlace>Bilinmiyor</InPlace>}
        hint={lines('Aynı kişi her haberde yeniden sayılır.', against(was?.sent))}
      />
      <StatCard
        className="items-start"
        label="Bağlantıya tıklayan"
        value={totals.clickers ?? <InPlace>{noClickersText(totals)}</InPlace>}
        hint={lines(
          share(totals) && `Takip edilen ${number(totals.tracked ?? 0)} alıcıda ${share(totals)}`,
          against(was?.clickers, was && share(was) ? ` (${share(was)})` : ''),
          totals.excluded > 0 &&
            `${number(totals.excluded)} haber 10 kişiden az olduğu için orana girmedi.`,
        )}
      />
      <StatCard
        className="items-start"
        label="Kısa link tıklaması"
        value={totals.linkClicks}
        // None may mean the club had no short links yet
        hint={lines(against(was?.linkClicks || null))}
      />
    </div>
  );
}

/** The Teams as bars of the measure chosen; one without its number has words and no bar. */
function Teams({ rows }: { rows: readonly NewsSummaryTeam[] }) {
  const [measure, setMeasure] = useState<Measure>('published');
  return (
    <ObjectCard
      title="Ekipler"
      action={
        <Select
          size="sm"
          aria-label="Ölçü"
          className="w-48"
          value={measure}
          onChange={(event) => setMeasure(event.target.value as Measure)}
        >
          {MEASURES.map((row) => (
            <option key={row.value} value={row.value}>
              {row.label}
            </option>
          ))}
        </Select>
      }
    >
      <BarList
        className="-mx-2.5"
        highlightTop
        max={Math.max(1, ...rows.map((row) => measureOf(row, measure) ?? 0))}
        items={teamsBy(rows, measure).map((row) => ({
          key: row.ownerTeamId ?? 'club',
          label: summaryTeamName(row),
          value: measureOf(row, measure) ?? 0,
          detail: measureText(row, measure),
        }))}
      />
    </ObjectCard>
  );
}

function Top({ rows }: { rows: readonly NewsSummaryTop[] }) {
  const items = rows.map((row) => ({ row, clicks: clicksOf(row) }));
  return (
    <ObjectCard title="En çok tıklanan haberler">
      {items.length ? (
        <BarList
          className="-mx-2.5"
          highlightTop
          max={Math.max(1, ...items.map(({ clicks }) => clicks.total))}
          items={items.map(({ row, clicks }) => ({
            key: row.id,
            value: clicks.total,
            detail: number(clicks.total),
            // Read whole: the list cuts a label at one line
            label: (
              <span className="block whitespace-normal">
                <Link
                  href={`${newsBase(row.kind)}/${row.id}`}
                  className="text-foreground focus-visible:ring-ring rounded-sm outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-inset"
                >
                  {row.title || KIND_UNTITLED[row.kind]}
                </Link>
                <span className="text-subtle-foreground block">{clicks.text}</span>
              </span>
            ),
          }))}
        />
      ) : (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Tıklanan haber yok</p>
      )}
    </ObjectCard>
  );
}

const COLUMNS = [
  'Haber',
  'Duyuru',
  'Giden e-posta',
  'Bağlantıya tıklayan',
  'Oran',
  'Kısa link tıklaması',
];

/** Every number of every Team, for who wants them; closed at first. */
function TeamTable({ rows }: { rows: readonly NewsSummaryTeam[] }) {
  return (
    <details className="min-w-0">
      <summary className={cn('text-muted-foreground cursor-pointer', TEXT_SECONDARY)}>
        Ekip tablosu
      </summary>
      <SideScroll
        className="focus-visible:ring-ring mt-2 rounded-md outline-hidden focus-visible:ring-2 focus-visible:ring-inset"
        role="region"
        aria-label="Ekip tablosu"
        tabIndex={0}
      >
        <table className={cn('w-full border-collapse', TEXT_SECONDARY)}>
          <caption className="sr-only">Ekiplere göre haber sonuçları</caption>
          <thead>
            <tr className="text-subtle-foreground">
              <th scope="col" className="py-1.5 pr-3 text-left font-medium">
                Ekip
              </th>
              {COLUMNS.map((name) => (
                <th
                  key={name}
                  scope="col"
                  className="px-3 py-1.5 text-right font-medium whitespace-nowrap"
                >
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {teamsBy(rows, 'published').map((row) => (
              <tr key={row.ownerTeamId ?? 'club'} className="border-border-subtle border-t">
                <th
                  scope="row"
                  className="text-foreground py-1.5 pr-3 text-left font-normal whitespace-nowrap"
                >
                  {summaryTeamName(row)}
                </th>
                {[
                  number(row.haber),
                  number(row.duyuru),
                  measureText(row, 'sent'),
                  measureText(row, 'clickers'),
                  row.clickers !== null && row.tracked ? shareText(row.clickers, row.tracked) : '—',
                  number(row.linkClicks),
                ].map((text, i) => (
                  <td
                    key={COLUMNS[i]}
                    className="text-secondary-foreground px-3 py-1.5 text-right whitespace-nowrap tabular-nums"
                  >
                    {text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </SideScroll>
    </details>
  );
}
