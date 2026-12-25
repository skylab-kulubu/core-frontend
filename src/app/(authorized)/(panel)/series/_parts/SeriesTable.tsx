'use client';

import { MenuItem, cn, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { RowMenu, SummaryStrip } from '@/components/chrome/ListPage';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { EmptyState } from '@/components/chrome/PageState';
import { Select } from '@/components/chrome/Select';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useRead } from '@/components/scheduling/CompetitionAdjustments';
import { HiddenNameNote, unanswered } from '@/components/scheduling/CompetitionResults';
import { ProblemError } from '@/lib/api/core';
import { formatPoints } from '@/lib/api/competitions';
import { seasonsApi, type Season } from '@/lib/api/seasons';
import {
  seriesApi,
  type Series,
  type SeriesLeaderboard,
  type SeriesRound,
  type SeriesRow,
} from '@/lib/api/series';
import { coreProblemMessage } from '@/lib/core-problems';
import { competitionHref, currentPeriod, periodRange, seriesHref } from '@/lib/series-view';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';

const DAY = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Europe/Istanbul',
});

// The figures as wide as what they say: beside the Competitions the list is a phone's width on a
// laptop too, and the rest is the name's
const COLUMNS: DataListColumn<SeriesRow>[] = [
  {
    id: 'rank',
    width: '2rem',
    header: 'Sıra',
    cell: (row) => (
      <span
        className={cn(
          'text-sm font-semibold tabular-nums',
          row.rank === 1 ? 'text-warning' : 'text-secondary-foreground',
        )}
      >
        {row.rank}
      </span>
    ),
  },
  {
    id: 'name',
    width: 'minmax(0,1fr)',
    header: 'Katılımcı',
    cell: (row) => (
      <span className="min-w-0 text-sm break-words">
        <span
          className={cn(
            'block',
            row.nameState === 'shown' ? 'text-foreground' : 'text-subtle-foreground',
          )}
        >
          {row.displayName}
        </span>
        {row.nameHiddenInSeries ? <HiddenNameNote inSeries /> : null}
      </span>
    ),
  },
  {
    id: 'rounds',
    width: '3rem',
    align: 'end',
    header: 'Yarışma',
    cell: (row) => (
      <span className="text-secondary-foreground text-sm tabular-nums">{row.rounds}</span>
    ),
  },
  {
    id: 'total',
    width: '4.5rem',
    align: 'end',
    header: 'Toplam',
    cell: (row) => (
      <span className="text-foreground text-sm font-semibold tabular-nums">
        {formatPoints(row.total)}
      </span>
    ),
  },
];

/**
 * Whether the row's name can be hidden, or shown again: a name core has taken off is neither, and
 * one gone with its account does not come back even where the Series hid it. A team is nobody core
 * could find in the other rounds: its name is hidden in its own result.
 */
const nameable = (row: SeriesRow) =>
  Boolean(row.entrantId) &&
  row.kind !== 'team' &&
  row.nameState !== 'erased' &&
  (row.nameHiddenInSeries || row.nameState === 'shown');

/** The Series' table: of a period or a season picked in the address, else core's own choice. */
export function SeriesTable({ series, turn }: { series: Series; turn: number }) {
  const search = useSearchParams();
  const router = useRouter();
  const period = search?.get('donem') ?? '';
  const season = search?.get('sezon') ?? '';
  const [seasons, setSeasons] = useState<Season[]>([]);
  const read = useCallback(
    () => seriesApi.leaderboard(series.id, { period, season }),
    [series.id, period, season],
  );
  const table = useRead<SeriesLeaderboard>(read, true, turn, series.updatedAt);

  // Without the seasons the periods still pick
  useEffect(() => {
    seasonsApi
      .list()
      .then(setSeasons)
      .catch(() => setSeasons([]));
  }, []);

  // What was read for another choice is not shown under this one
  const board =
    table.found &&
    (season
      ? table.found.seasonId === season
      : !table.found.seasonId && (!period || table.found.period?.slug === period))
      ? table.found
      : null;
  const picked = season ? `s:${season}` : `d:${period || board?.period?.slug || ''}`;
  const pick = (value: string) => {
    const [kind, of] = [value.slice(0, 1), encodeURIComponent(value.slice(2))];
    const base = seriesHref(series.id);
    router.replace(of ? `${base}?${kind === 's' ? 'sezon' : 'donem'}=${of}` : base, {
      scroll: false,
    });
  };
  const known = picked === 'd:' || series.periods.some((one) => `d:${one.slug}` === picked);
  const gone = table.error instanceof ProblemError && table.error.code === 'period_not_found';
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const askName = ({ entrantId = '', displayName, nameHiddenInSeries: hidden }: SeriesRow) =>
    confirm({
      title: hidden
        ? `${displayName}: adı seride yeniden gösterilsin mi?`
        : `${displayName}: adı seride gizlensin mi?`,
      description: hidden
        ? 'Ad, serinin herkese açık sonuçlarında ve tablosunda yeniden görünür. Tek yarışmanın sonucundan kaldırılmış ad geri gelmez.'
        : 'Serinin ilan edilmiş ve edilecek bütün sonuçlarında ve herkese açık tablosunda "Gizli yarışmacı" yazar. Burada görünmeye devam eder; yeniden gösterebilirsin.',
      actionLabel: hidden ? 'Adı göster' : 'Adı gizle',
      destructive: !hidden,
      failure: (err) =>
        unanswered(err)
          ? `Yanıt gelmedi; ad ${hidden ? 'yeniden görünüyor' : 'gizlenmiş'} olabilir. Yeniden deneyebilirsin.`
          : coreProblemMessage(err, hidden ? 'Ad gösterilemedi' : 'Ad gizlenemedi'),
      focusAfter: () =>
        table.place.current?.querySelector<HTMLElement>(`[data-entrant="${entrantId}"]`) ??
        table.place.current,
      onConfirm: async () => {
        try {
          await (hidden ? seriesApi.showName : seriesApi.hideName)(series.id, entrantId);
        } finally {
          await table.read();
        }
        notify.success(`${displayName}: adı ${hidden ? 'yeniden görünüyor' : 'seride gizlendi'}`);
      },
    });
  const columns: DataListColumn<SeriesRow>[] =
    series.can.hideNames && board?.rows.some(nameable)
      ? [
          ...COLUMNS,
          {
            id: 'menu',
            width: { base: '2.25rem', sm: '2.5rem' },
            interactive: true,
            cell: (row) =>
              nameable(row) ? (
                <span data-entrant={row.entrantId}>
                  <RowMenu rowName={row.displayName}>
                    <MenuItem
                      icon={row.nameHiddenInSeries ? Eye : EyeOff}
                      destructive={!row.nameHiddenInSeries}
                      onClick={() => askName(row)}
                    >
                      {row.nameHiddenInSeries ? 'Adını yeniden göster…' : 'Adını gizle…'}
                    </MenuItem>
                  </RowMenu>
                </span>
              ) : null,
          },
        ]
      : COLUMNS;
  const unnamed = board?.rows.some((row) => row.nameState !== 'shown');

  return (
    <div ref={table.place} tabIndex={-1} className="space-y-4 outline-hidden">
      <label className="flex max-w-xs flex-col gap-1">
        <FieldLabel>Dönem ya da sezon</FieldLabel>
        <Select value={picked} onChange={(change) => pick(change.target.value)}>
          {/* core's own choice while no period has begun, and until its answer names one */}
          {picked === 'd:' || !currentPeriod(series.periods, new Date()) ? (
            <option value="d:">Bütün yarışmalar</option>
          ) : null}
          {!known && !season ? (
            <option value={picked}>{board?.period?.name ?? 'Bu dönem yok'}</option>
          ) : null}
          {series.periods.length ? (
            <optgroup label="Dönemler">
              {[...series.periods].reverse().map((one) => (
                <option key={one.slug} value={`d:${one.slug}`}>
                  {one.name}
                </option>
              ))}
            </optgroup>
          ) : null}
          {season && !seasons.some((one) => one.id === season) ? (
            <option value={picked}>Seçili sezon</option>
          ) : null}
          {seasons.length ? (
            <optgroup label="Sezonlar">
              {seasons.map((one) => (
                <option key={one.id} value={`s:${one.id}`}>
                  {one.name}
                </option>
              ))}
            </optgroup>
          ) : null}
        </Select>
      </label>
      {gone ? (
        <EmptyState
          kind="no-results"
          title="Bu dönem artık yok"
          onClear={() => router.replace(seriesHref(series.id), { scroll: false })}
        />
      ) : table.error ? (
        <EmptyState
          kind="failed"
          title={coreProblemMessage(table.error, 'Tablo yüklenemedi')}
          onRetry={table.retry}
        />
      ) : !board ? (
        <PageSkeleton variant="list" />
      ) : (
        <>
          <SummaryStrip
            items={[
              ...(board.period
                ? [{ key: 'period', label: 'Dönem', value: periodRange(board.period) }]
                : []),
              { key: 'people', label: 'Katılımcı', value: board.rows.length },
              { key: 'rounds', label: 'Yarışma', value: board.competitions.length },
            ]}
          />
          {board.outsidePeriods ? (
            <p className={cn('text-warning', TEXT_SECONDARY)}>
              {board.outsidePeriods} yarışma hiçbir döneme girmiyor: etkinliğinin tarihi yok ya da
              tarihi dönemlerin dışında.
              {series.can.manage ? (
                <>
                  {' '}
                  <Link href={seriesHref(series.id, 'donemler')} className="underline">
                    Dönemleri düzenle
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <ObjectCard title="Sıralama">
              {board.rows.length ? (
                <>
                  <DataList
                    aria-label="Sıralama"
                    className="max-sm:[&_[role=row]]:gap-2 max-sm:[&_[role=row]]:px-0"
                    columns={columns}
                    rows={board.rows.map((row, at) => ({ ...row, at }))}
                    // core names no person here, so a row is its place in the table
                    getRowId={(row) => String(row.at)}
                  />
                  {unnamed ? (
                    <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                      Adı tek yarışmada gizlenen ya da hesabı silinen kişi her yarışma için ayrı
                      satırdır.
                    </p>
                  ) : null}
                </>
              ) : (
                <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                  İlan edilen sonuç yok
                </p>
              )}
            </ObjectCard>
            <ObjectCard title="Sayılan yarışmalar">
              <Rounds rounds={board.competitions} />
            </ObjectCard>
          </div>
        </>
      )}
      {dialog}
    </div>
  );
}

/** The Competitions in the table, the latest first; each opens on its Event. */
function Rounds({ rounds }: { rounds: SeriesRound[] }) {
  if (!rounds.length) {
    return (
      <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
        Bağlı yarışma, sonucu ilan edilince burada görünür
      </p>
    );
  }
  return (
    <ul className="divide-border-subtle divide-y">
      {[...rounds].reverse().map((round) => (
        <li key={round.competitionId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
          <div className="min-w-0 flex-1">
            <Link
              href={competitionHref(round.eventId, round.competitionId)}
              className="text-skylab-300 text-sm break-words hover:underline"
            >
              {round.name}
            </Link>
            <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
              {round.startsAt ? DAY.format(Date.parse(round.startsAt)) : 'Tarih yok'} · sürüm{' '}
              {round.version}
            </p>
          </div>
          {round.publicResults ? null : <StatusChip kind="neutral" label="Sonucu herkese kapalı" />}
        </li>
      ))}
    </ul>
  );
}
