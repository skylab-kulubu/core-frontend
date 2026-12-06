'use client';

import { DataListTitle, Notice, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { ListPage } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { StateCard } from '@/components/chrome/StateCard';
import { StatusChip } from '@/components/chrome/StatusChip';
import { readNewsList } from '@/components/news/NewsList';
import { NewsTabs } from '@/components/news/NewsTabs';
import { useSurfaceRegister } from '@/components/news/use-surface-register';
import type { NewsCapabilities, NewsPeople, NewsSummary } from '@/lib/api/news';
import { useCapabilities } from '@/lib/capabilities-context';
import { matchesQuery, paginateRows } from '@/lib/list-query';
import {
  KIND_LABEL,
  KIND_UNTITLED,
  NEWS_AREA_TITLE,
  NEWS_QUEUE_HREF,
  isOverdue,
  newsBase,
  newsCapabilities,
  newsProblemMessage,
  personName,
  queueKindOf,
  queueViewsFor,
  showsQueue,
  surfaceNamer,
  teamLabel,
  waitedText,
  waitingSince,
  type NewsQueueKind,
} from '@/lib/news-ui';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useListParams } from '@/lib/ui/use-list-params';

type QueueFilter = 'all' | NewsQueueKind;

const FILTERS: readonly { value: QueueFilter; label: string }[] = [
  { value: 'all', label: 'Tümü' },
  { value: 'approval', label: 'YK onayında' },
  { value: 'review', label: 'Liderde' },
];

const WAITS_FOR: Record<NewsQueueKind, string> = {
  approval: 'YK onayı',
  review: 'Lider ön onayı',
};

/** A row's waiting version as the queue shows it: the summary's, else the row's own fields. */
function pendingTitle(row: NewsSummary): string {
  return row.pending?.title || row.title || KIND_UNTITLED[row.kind];
}

/** Who may decide here: YK and ADMIN every row, a Leader their Teams' review; DK none. */
function decidesSome(news: NewsCapabilities): boolean {
  return news.canApprove || (news.reviewTeams?.length ?? 0) > 0;
}

/**
 * Onay bekleyenler (ticket 15): the versions waiting for a decision, oldest first. YK and
 * ADMIN see both kinds of wait (theirs and the Leaders'); a Leader their Teams' members'
 * versions; DK every one, reading only. Each row opens the record, where the decision is
 * made (Onayla, Geri gönder, Reddet; a Leader's YK'ya ilet).
 */
export function NewsQueue() {
  const capabilities = useCapabilities();
  const news = newsCapabilities(capabilities);
  const register = useSurfaceRegister();
  const visible = showsQueue(news);
  const [rows, setRows] = useState<NewsSummary[] | null>(null);
  const [people, setPeople] = useState<NewsPeople>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [params, setParams] = useListParams({ view: 'all' });
  const filter: QueueFilter = FILTERS.some((row) => row.value === params.view)
    ? (params.view as QueueFilter)
    : 'all';
  const views = useMemo(() => (news && visible ? queueViewsFor(news) : []), [news, visible]);
  const viewsKey = views.join(',');

  const load = useCallback(async () => {
    if (!viewsKey) return;
    setRows(null);
    setFailed(null);
    try {
      const answer = await readNewsList(viewsKey.split(',') as ReturnType<typeof queueViewsFor>);
      setRows(answer.rows.filter((row) => row.state !== 'trashed' && queueKindOf(row) !== null));
      setPeople(answer.people);
      setNow(new Date());
    } catch (error) {
      setRows([]);
      setFailed(newsProblemMessage(error, 'Onay bekleyenler yüklenemedi'));
    }
  }, [viewsKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const searched = useMemo(
    () =>
      (rows ?? [])
        .filter((row) =>
          matchesQuery(
            params.q,
            pendingTitle(row),
            row.ownerTeam?.code,
            teamLabel(row.ownerTeam),
            personName(people, row.pending?.submittedBy),
          ),
        )
        // The longest wait first: it is reminded at 48 hours and drops at seven days
        .sort((a, b) =>
          (waitingSince(a.pending) ?? a.updatedAt).localeCompare(
            waitingSince(b.pending) ?? b.updatedAt,
          ),
        ),
    [rows, params.q, people],
  );
  const counts = useMemo(
    () =>
      Object.fromEntries(
        FILTERS.map(({ value }) => [
          value,
          value === 'all'
            ? searched.length
            : searched.filter((row) => queueKindOf(row) === value).length,
        ]),
      ) as Record<QueueFilter, number>,
    [searched],
  );
  const shown = filter === 'all' ? searched : searched.filter((row) => queueKindOf(row) === filter);
  const paged = paginateRows(shown, params.page, params.size);

  if (capabilities.status === 'failed') {
    return (
      <EmptyState
        kind="failed"
        title="Onay bekleyenler yüklenemedi"
        onRetry={() => location.reload()}
      />
    );
  }
  if (capabilities.status === 'ready' && capabilities.data.news?.mode !== 'on') {
    return <StateCard title="Haber ve duyuru yazımı kapalı" />;
  }
  if (capabilities.status === 'ready' && !visible) return <Forbidden pageTitle={NEWS_AREA_TITLE} />;

  const loading = capabilities.status === 'loading' || rows === null;
  // Both kinds of wait only where both are read: YK, ADMIN and DK
  const bothKinds = Boolean(news && (news.canApprove || news.canReadAll));
  const readOnly = Boolean(news && !decidesSome(news));
  const surfaceName = surfaceNamer(news?.surfaces, register);

  const columns: DataListColumn<NewsSummary>[] = [
    {
      id: 'title',
      width: 'minmax(0,1fr)',
      header: 'Başlık',
      cell: (row) => (
        <DataListTitle
          title={pendingTitle(row)}
          subtitle={
            <span className={TEXT_SECONDARY}>
              {KIND_LABEL[row.kind]} · {teamLabel(row.ownerTeam)}
            </span>
          }
        />
      ),
    },
    {
      id: 'submitter',
      width: '10rem',
      from: 'md',
      header: 'Gönderen',
      cell: (row) => (
        <span className="text-secondary-foreground truncate text-[13px]/5">
          {personName(people, row.pending?.submittedBy)}
        </span>
      ),
    },
    {
      id: 'reviewer',
      width: '10rem',
      from: 'xl',
      header: 'Ön onaylayan',
      cell: (row) => (
        <span className="text-secondary-foreground truncate text-[13px]/5">
          {row.pending?.leaderReviewedBy ? personName(people, row.pending.leaderReviewedBy) : '—'}
        </span>
      ),
    },
    {
      id: 'surfaces',
      width: '11rem',
      from: 'lg',
      header: 'Yayın yeri',
      cell: (row) => {
        const keys = row.pending?.surfaces ?? row.surfaces ?? [];
        return (
          <span className="text-secondary-foreground truncate text-[13px]/5">
            {keys.length ? keys.map(surfaceName).join(', ') : '—'}
            {row.pending?.emailRequested ? ' · e-posta' : ''}
          </span>
        );
      },
    },
    {
      id: 'waiting',
      width: { base: 'auto', sm: '13rem' },
      label: 'Bekleyen',
      cell: (row) => {
        const kind = queueKindOf(row);
        const since = waitingSince(row.pending);
        const late = isOverdue(since, now);
        return (
          <span className="flex flex-wrap items-center justify-end gap-1">
            <span
              className={`inline-flex items-center gap-1 text-[13px]/5 ${late ? 'text-warning font-medium' : 'text-secondary-foreground'}`}
            >
              {late ? (
                <TriangleAlert
                  className="size-3.5 shrink-0"
                  role="img"
                  aria-label="48 saati geçti"
                />
              ) : null}
              {waitedText(since, now)}
            </span>
            {kind ? <StatusChip kind="pending" label={WAITS_FOR[kind]} /> : null}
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
    <EmptyState kind="first-use" title="Onay bekleyen haber ya da duyuru yok" />
  );

  return (
    <ListPage
      title={NEWS_AREA_TITLE}
      commands={
        <>
          <NewsTabs active={NEWS_QUEUE_HREF} />
          <CommandBar label="Onay bekleyenler komutları">
            <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
          </CommandBar>
        </>
      }
      summary={
        readOnly ? (
          <Notice tone="info" title="Salt okur">
            <p className={TEXT_SECONDARY}>Kararları YK ve ekiplerin liderleri verir.</p>
          </Notice>
        ) : undefined
      }
      toolbar={
        <ListToolbar
          query={params.q}
          onQuery={(q) => setParams({ q })}
          commitDelay={250}
          placeholder="Başlık, ekip, gönderen"
          searchLabel="Onay bekleyenlerde ara"
          views={
            bothKinds
              ? FILTERS.map(({ value, label }) => ({ value, label, count: counts[value] }))
              : undefined
          }
          view={bothKinds ? filter : undefined}
          onView={(next) => setParams({ view: next })}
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
          columns={columns}
          rows={paged.slice}
          getRowId={(row) => row.id}
          rowHref={(row) => `${newsBase(row.kind)}/${row.id}`}
          rowLabel={(row) => pendingTitle(row)}
          loading={loading}
          skeletonRows={4}
        />
      )}
    </ListPage>
  );
}
