'use client';

import { CalendarRange, RefreshCw, Settings2, Trophy, type LucideIcon } from 'lucide-react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { ObjectPage, ObjectPageHeader } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { EmptyState, Forbidden, NotFoundState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useRetryFocus } from '@/components/chrome/use-retry-focus';
import { PageHeader } from '@/components/layout/PageHeader';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import { ReadFailure } from '@/components/scheduling/CompetitionAdjustments';
import { ProblemError } from '@/lib/api/core';
import { seriesApi, type Series } from '@/lib/api/series';
import { coreProblemMessage } from '@/lib/core-problems';
import { ruleText, seriesHref, seriesSection, type SeriesSection } from '@/lib/series-view';
import { useNotify } from '@/lib/ui/use-notify';
import { SeriesPeriods } from '../_parts/SeriesPeriods';
import { SeriesPublicPage } from '../_parts/SeriesPublicPage';
import { SeriesSettings } from '../_parts/SeriesSettings';
import { SeriesTable } from '../_parts/SeriesTable';

const SECTIONS: Record<SeriesSection, { label: string; icon: LucideIcon }> = {
  tablo: { label: 'Tablo', icon: Trophy },
  donemler: { label: 'Dönemler', icon: CalendarRange },
  ayarlar: { label: 'Ayarlar', icon: Settings2 },
};

type Load =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'forbidden' }
  | { kind: 'failed'; message: string }
  | { kind: 'ready'; series: Series };

/**
 * A Series' own page: its table by period or season with the Competitions it counts, and, for
 * who sets it up (core's `can.manage`), its periods and settings.
 */
export default function SeriesPage() {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params.id);
  const asked = seriesSection(useSearchParams()?.get('bolum') ?? null);
  const router = useRouter();
  const notify = useNotify();
  const [state, setState] = useState<Load>({ kind: 'loading' });
  // Yenile that could not read: said over what was read before, with what is typed in it
  const [stale, setStale] = useState<string | null>(null);
  const { place, retry } = useRetryFocus();
  // Yenile and a changed setting read the table again
  const [turn, setTurn] = useState(0);
  // A write's answer is newer than a read that left before it
  const reads = useRef(0);

  const load = useCallback(async () => {
    const mine = ++reads.current;
    try {
      const series = await seriesApi.get(id);
      if (mine !== reads.current) return;
      setState({ kind: 'ready', series });
      setStale(null);
    } catch (error) {
      if (mine !== reads.current) return;
      const status = error instanceof ProblemError ? error.status : 0;
      if (status === 404 || status === 403) {
        setState({ kind: status === 404 ? 'missing' : 'forbidden' });
        return;
      }
      setStale(coreProblemMessage(error, 'Seri yenilenemedi'));
      setState((shown) =>
        shown.kind === 'ready' && shown.series.id === id
          ? shown
          : { kind: 'failed', message: coreProblemMessage(error, 'Seri yüklenemedi') },
      );
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const series = state.kind === 'ready' ? state.series : null;
  useChromeCrumbName(seriesHref(id), series?.name);

  const replace = useCallback((next: Series) => {
    reads.current += 1;
    setState({ kind: 'ready', series: next });
    setStale(null);
  }, []);

  if (state.kind === 'missing') return <NotFoundState />;
  if (state.kind === 'forbidden') return <Forbidden pageTitle="Seri" />;
  if (state.kind === 'failed') {
    return (
      <div className="space-y-6">
        <PageHeader title="Seri" />
        <EmptyState kind="failed" title={state.message} onRetry={() => void load()} />
      </div>
    );
  }
  if (!series) return <PageSkeleton variant="detail" />;

  const section = series.can.manage ? asked : 'tablo';
  const shown: SeriesSection[] = series.can.manage ? ['tablo', 'donemler', 'ayarlar'] : ['tablo'];

  async function archive(target: Series) {
    await seriesApi.archive(target.id);
    notify.undoable(
      'Seri arşivlendi',
      async () => {
        await seriesApi.restore(target.id);
        router.push(seriesHref(target.id));
      },
      'Seri geri getirildi',
    );
    router.push('/series');
  }

  return (
    <ObjectPage
      header={
        <ObjectPageHeader
          eyebrow={`Seri · ${series.ownerTeam}`}
          title={series.name}
          section={section === 'tablo' ? undefined : SECTIONS[section].label}
          badges={
            series.public ? (
              <StatusChip kind="active" label="Herkese açık" />
            ) : (
              <StatusChip kind="neutral" label="Herkese kapalı" />
            )
          }
          meta={ruleText(series)}
        />
      }
      commands={
        <CommandBar label="Seri komutları">
          <Command
            icon={RefreshCw}
            label="Yenile"
            onClick={() => {
              setTurn((n) => n + 1);
              void load();
            }}
          />
        </CommandBar>
      }
      notices={stale ? <ReadFailure message={stale} onRetry={() => retry(load)} /> : null}
      menu={{
        label: 'Seri',
        sections: [
          {
            items: shown.map((key) => ({
              href: seriesHref(series.id, key),
              ...SECTIONS[key],
              badge: key === 'donemler' ? series.periods.length : undefined,
            })),
          },
        ],
        activeHref: seriesHref(series.id, section),
      }}
    >
      <div ref={place} tabIndex={-1} className="outline-hidden">
        {section === 'donemler' ? (
          <SeriesPeriods series={series} onSaved={replace} />
        ) : section === 'ayarlar' ? (
          <SeriesSettings
            series={series}
            onSaved={(next) => {
              replace(next);
              notify.success('Seri kaydedildi');
            }}
            onArchive={() => archive(series)}
          />
        ) : (
          <>
            <SeriesPublicPage series={series} />
            <SeriesTable series={series} turn={turn} />
          </>
        )}
      </div>
    </ObjectPage>
  );
}
