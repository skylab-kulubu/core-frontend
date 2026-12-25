'use client';

import { DataListTitle, Skeleton, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { ColumnPicker, useColumnChoice, type ColumnChoice } from '@/components/chrome/ColumnPicker';
import { DataList } from '@/components/chrome/DataList';
import { ListPage } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { StateCard } from '@/components/chrome/StateCard';
import { StatusChip } from '@/components/chrome/StatusChip';
import { NewsTabs } from '@/components/news/NewsTabs';
import { useNewsMeasures, type MeasuredSection } from '@/components/news/use-news-measures';
import {
  newsApi,
  type NewsKind,
  type NewsListView,
  type NewsPeople,
  type NewsSummary,
} from '@/lib/api/news';
import type { NewsMeasures } from '@/lib/api/news-measures';
import { useCapabilities } from '@/lib/capabilities-context';
import { matchesQuery, paginateRows } from '@/lib/list-query';
import {
  KIND_UNTITLED,
  NEWS_AREA_TITLE,
  NEWS_STATUS,
  canCreateNews,
  hasDraftOverLive,
  listViewsFor,
  matchesFilter,
  newsBase,
  newsCapabilities,
  newsProblemMessage,
  showsNews,
  summaryStatus,
  teamLabel,
  type NewsListFilter,
} from '@/lib/news-ui';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useListParams } from '@/lib/ui/use-list-params';

const COLUMNS: readonly ColumnChoice[] = [
  { id: 'title', label: 'Başlık', fixed: true },
  { id: 'team', label: 'Ekip' },
  { id: 'updated', label: 'Son değişiklik' },
  { id: 'sent', label: 'Gönderilen' },
  { id: 'clicks', label: 'Tıklama' },
  { id: 'status', label: 'Durum', fixed: true },
];

/** The columns core counts, each offered once core tells of its section. */
const MEASURED: readonly {
  id: string;
  section: MeasuredSection;
  width: string;
  header: string;
  count: (measures: NewsMeasures) => number | undefined;
}[] = [
  {
    id: 'sent',
    section: 'email',
    width: '5.5rem',
    header: 'Gönderilen',
    count: ({ email }) => email?.sent,
  },
  {
    id: 'clicks',
    section: 'links',
    width: '4.5rem',
    header: 'Tıklama',
    count: ({ links }) => links?.total,
  },
];

const FILTERS: readonly { value: NewsListFilter; label: string }[] = [
  { value: 'all', label: 'Tümü' },
  { value: 'draft', label: 'Taslak' },
  { value: 'waiting', label: 'Onay bekleyen' },
  { value: 'scheduled', label: 'Zamanlandı' },
  { value: 'live', label: 'Yayında' },
  { value: 'ended', label: 'Yayından kalkan' },
];

/** At most this many pages of 100 a list reads (core's page is 100 at most). */
const MAX_PAGES = 20;

const DAY = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'Europe/Istanbul' });

function shortDate(raw?: string | null): string {
  if (!raw) return '—';
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? '—' : DAY.format(at);
}

/**
 * Every row (of the kind, when given) core gives this person in `views`, the latest change
 * first, with the people the pages name.
 */
export async function readNewsList(
  views: NewsListView[],
  kind?: NewsKind,
): Promise<{ rows: NewsSummary[]; people: NewsPeople }> {
  const byId = new Map<string, NewsSummary>();
  const people: NewsPeople = {};
  for (const view of views) {
    let cursor: string | undefined;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const answer = await newsApi.list({ view, kind, limit: 100, cursor });
      for (const row of answer.items ?? []) byId.set(row.id, row);
      Object.assign(people, answer.people ?? {});
      if (!answer.nextCursor) break;
      cursor = answer.nextCursor;
    }
  }
  const rows = [...byId.values()].sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || ''),
  );
  return { rows, people };
}

/** Every row (of the kind, when given) core gives this person in `views`, the latest change first. */
export async function readNewsRows(views: NewsListView[], kind?: NewsKind): Promise<NewsSummary[]> {
  return (await readNewsList(views, kind)).rows;
}

/**
 * A kind's list (Haberler or Duyurular) under the area's title and its two tabs: core's
 * News of the kind this person may read, with each one's status, the main command and
 * the views by status.
 */
export function NewsList({ kind }: { kind: NewsKind }) {
  const capabilities = useCapabilities();
  const news = newsCapabilities(capabilities);
  const visible = showsNews(news);
  const [rows, setRows] = useState<NewsSummary[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [params, setParams] = useListParams({ view: 'all' });
  const filter: NewsListFilter = FILTERS.some((row) => row.value === params.view)
    ? (params.view as NewsListFilter)
    : 'all';
  const columns = useColumnChoice('skylab.admin.columns.news', COLUMNS);
  const views = useMemo(() => (news && visible ? listViewsFor(news) : []), [news, visible]);
  const viewsKey = views.join(',');

  const base = newsBase(kind);
  const label = kind === 'duyuru' ? 'Duyurular' : 'Haberler';

  const load = useCallback(async () => {
    if (!viewsKey) return;
    setRows(null);
    setFailed(null);
    try {
      setRows(await readNewsRows(viewsKey.split(',') as NewsListView[], kind));
    } catch (error) {
      setRows([]);
      setFailed(newsProblemMessage(error, `${label} yüklenemedi`));
    }
  }, [viewsKey, kind, label]);

  useEffect(() => {
    void load();
  }, [load]);
  const searched = useMemo(
    () =>
      (rows ?? []).filter((row) =>
        matchesQuery(params.q, row.title, row.slug, row.ownerTeam?.code, teamLabel(row.ownerTeam)),
      ),
    [rows, params.q],
  );
  const counts = useMemo(
    () =>
      Object.fromEntries(
        FILTERS.map(({ value }) => [
          value,
          searched.filter((row) => matchesFilter(row, value)).length,
        ]),
      ) as Record<NewsListFilter, number>,
    [searched],
  );
  const shown = searched.filter((row) => matchesFilter(row, filter));
  const paged = paginateRows(shown, params.page, params.size);
  const measures = useNewsMeasures(paged.slice.filter((row) => row.live).map((row) => row.id));
  const untold = MEASURED.filter(({ section }) => !measures.sections.includes(section));
  const offered = COLUMNS.filter(({ id }) => !untold.some((column) => column.id === id));

  if (capabilities.status === 'failed') {
    return (
      <EmptyState kind="failed" title={`${label} yüklenemedi`} onRetry={() => location.reload()} />
    );
  }
  if (capabilities.status === 'ready' && capabilities.data.news?.mode !== 'on') {
    return <StateCard title="Haber ve duyuru yazımı kapalı" />;
  }
  if (capabilities.status === 'ready' && !visible) return <Forbidden pageTitle={NEWS_AREA_TITLE} />;

  const creates = canCreateNews(news);
  const addLabel = kind === 'duyuru' ? 'Duyuru ekle' : 'Haber ekle';
  const loading = capabilities.status === 'loading' || rows === null;

  const listColumns: DataListColumn<NewsSummary>[] = [
    {
      id: 'title',
      width: 'minmax(0,1fr)',
      header: 'Başlık',
      cell: (row) => (
        <DataListTitle
          title={row.title || KIND_UNTITLED[row.kind]}
          subtitle={<span className={TEXT_SECONDARY}>{teamLabel(row.ownerTeam)}</span>}
        />
      ),
    },
    ...(columns.isShown('team')
      ? [
          {
            id: 'team',
            width: '10rem',
            from: 'lg' as const,
            header: 'Ekip',
            cell: (row: NewsSummary) => (
              <span className="text-secondary-foreground truncate text-[13px]/5">
                {row.ownerTeam?.code ?? 'SKY LAB'}
              </span>
            ),
          },
        ]
      : []),
    ...(columns.isShown('updated')
      ? [
          {
            id: 'updated',
            width: '8rem',
            from: 'md' as const,
            header: 'Son değişiklik',
            cell: (row: NewsSummary) => (
              <span className="text-secondary-foreground text-[13px]/5">
                {shortDate(row.updatedAt)}
              </span>
            ),
          },
        ]
      : []),
    ...MEASURED.filter((column) => !untold.includes(column) && columns.isShown(column.id)).map(
      ({ id, width, header, count }) => ({
        id,
        width,
        from: 'xl' as const,
        align: 'end' as const,
        header,
        cell: (row: NewsSummary) => {
          // Not published yet: there is nothing to count
          if (!row.live) return null;
          const read = measures.of(row.id);
          if (read === undefined) return <Skeleton className="h-3 w-8" />;
          return (
            <span className="text-secondary-foreground text-[13px]/5 tabular-nums">
              {(read ? count(read) : undefined)?.toLocaleString('tr-TR') ?? '—'}
            </span>
          );
        },
      }),
    ),
    {
      id: 'status',
      width: { base: 'auto', sm: '12rem' },
      label: 'Durum',
      cell: (row) => {
        const status = NEWS_STATUS[summaryStatus(row)];
        return (
          <span className="flex flex-wrap justify-end gap-1">
            {/* On a phone the row keeps room for its title: the record's page says it */}
            {hasDraftOverLive(row) ? (
              <StatusChip
                kind="pending"
                label="Taslakta değişiklik"
                className="hidden sm:inline-flex"
              />
            ) : null}
            {row.failingSince ? (
              <StatusChip kind={NEWS_STATUS.failing.chip} label={NEWS_STATUS.failing.label} />
            ) : null}
            <StatusChip kind={status.chip} label={status.label} />
          </span>
        );
      },
    },
  ];

  const filtered = Boolean(params.q.trim()) || filter !== 'all';
  const empty = failed ? (
    <EmptyState kind="failed" title={failed} onRetry={() => void load()} />
  ) : filtered ? (
    <EmptyState kind="no-results" onClear={() => setParams({ q: '', view: 'all' })} />
  ) : (
    <EmptyState
      kind="first-use"
      title={kind === 'duyuru' ? 'Henüz duyuru yok' : 'Henüz haber yok'}
      action={
        creates ? (
          <ActionButton href={`${base}/new`} icon={Plus} variant="primary" label={addLabel} />
        ) : null
      }
    />
  );

  return (
    <ListPage
      title={NEWS_AREA_TITLE}
      commands={
        <>
          <NewsTabs active={base} />
          <CommandBar label={`${label} komutları`}>
            {creates ? <Command primary icon={Plus} label={addLabel} href={`${base}/new`} /> : null}
            <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
          </CommandBar>
        </>
      }
      toolbar={
        <ListToolbar
          query={params.q}
          onQuery={(q) => setParams({ q })}
          commitDelay={250}
          placeholder="Başlık, ekip"
          searchLabel={kind === 'duyuru' ? 'Duyuru ara' : 'Haber ara'}
          views={FILTERS.map(({ value, label: name }) => ({
            value,
            label: name,
            count: counts[value],
          }))}
          view={filter}
          onView={(next) => setParams({ view: next })}
          columns={
            <ColumnPicker columns={offered} isShown={columns.isShown} onToggle={columns.toggle} />
          }
        />
      }
      paging={{
        total: shown.length,
        page: paged.page,
        pageSize: params.size,
        onPage: (page) => setParams({ page }),
        onPageSize: (size) => setParams({ size }),
      }}
    >
      {!loading && (failed || shown.length === 0) ? (
        empty
      ) : (
        <DataList
          columns={listColumns}
          rows={paged.slice}
          getRowId={(row) => row.id}
          rowHref={(row) => `${base}/${row.id}`}
          rowLabel={(row) => row.title || KIND_UNTITLED[row.kind]}
          loading={loading}
          skeletonRows={6}
        />
      )}
    </ListPage>
  );
}
