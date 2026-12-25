'use client';

import { Button, DataListTitle, Notice, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { ListPage } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { StateCard } from '@/components/chrome/StateCard';
import { panelNeighbours } from '@/components/chrome/SidePanel';
import { StatusChip } from '@/components/chrome/StatusChip';
import { FlashNotice } from '@/components/news/FlashNotice';
import { readNewsList } from '@/components/news/NewsList';
import { NewsSiteRequestPanel } from '@/components/news/NewsSiteRequestPanel';
import { NewsTabs } from '@/components/news/NewsTabs';
import { useSurfaceRegister } from '@/components/news/use-surface-register';
import {
  newsApi,
  type NewsCapabilities,
  type NewsPeople,
  type NewsSiteRequest,
  type NewsSummary,
} from '@/lib/api/news';
import { useCapabilities } from '@/lib/capabilities-context';
import { matchesQuery, paginateRows } from '@/lib/list-query';
import {
  KIND_LABEL,
  KIND_UNTITLED,
  NEWS_AREA_TITLE,
  NEWS_QUEUE_HREF,
  SITE_REQUEST_STATE,
  isOverdue,
  newsBase,
  newsCapabilities,
  newsProblemMessage,
  personName,
  queueKindOf,
  queueViewsFor,
  showsQueue,
  showsSiteRequests,
  surfaceNamer,
  teamLabel,
  waitedText,
  waitingSince,
  type NewsQueueKind,
} from '@/lib/news-ui';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useListParams } from '@/lib/ui/use-list-params';

type QueueFilter = 'all' | NewsQueueKind | 'site';

const FILTERS: readonly { value: QueueFilter; label: string }[] = [
  { value: 'all', label: 'Tümü' },
  { value: 'approval', label: 'YK onayında' },
  { value: 'review', label: 'Liderde' },
  { value: 'site', label: 'Site istekleri' },
];

/** A decision waiting: a News's version, or what a version asks of a Team's site. */
type QueueRow =
  | { id: string; type: 'news'; news: NewsSummary }
  | { id: string; type: 'site'; request: NewsSiteRequest };

const requestId = (request: NewsSiteRequest) => `${request.newsId}:${request.site.key}`;

/** Since when the row waits; the longest wait comes first (reminded at 48 hours, dropped at 7 days). */
function rowSince(row: QueueRow): string {
  return row.type === 'site'
    ? row.request.askedAt
    : (waitingSince(row.news.pending) ?? row.news.updatedAt);
}

const WAITS_FOR: Record<NewsQueueKind, string> = {
  approval: 'YK onayı',
  review: 'Lider ön onayı',
};

/** A row's waiting version as the queue shows it: the summary's, else the row's own fields. */
function pendingTitle(row: NewsSummary): string {
  return row.pending?.title || row.title || KIND_UNTITLED[row.kind];
}

function rowTitle(row: QueueRow): string {
  return row.type === 'site'
    ? row.request.title || KIND_UNTITLED[row.request.kind]
    : pendingTitle(row.news);
}

/** Who may decide here: YK and ADMIN every row, a Leader their Teams' review; DK none. */
function decidesSome(news: NewsCapabilities): boolean {
  return news.canApprove || (news.reviewTeams?.length ?? 0) > 0;
}

/**
 * Onay bekleyenler (ticket 15): the versions waiting for a decision, oldest first. YK and
 * ADMIN see both kinds of wait (theirs and the Leaders'); a Leader their Teams' members'
 * versions; DK every one, reading only. Each row opens the record, where the decision is
 * made (Onayla, Geri gönder, Reddet; a Leader's YK'ya ilet). With them what the versions of
 * other Teams ask of the person's site: those open beside the list, with a preview and the
 * answer, as the News itself is not theirs to read. An older core sends no `sites`: none shown.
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
  const filter: QueueFilter = FILTERS.some(({ value }) => value === params.view)
    ? (params.view as QueueFilter)
    : 'all';
  const views = useMemo(() => (news && visible ? queueViewsFor(news) : []), [news, visible]);
  const viewsKey = views.join(',');
  const asksSites = visible && showsSiteRequests(news);
  const [requests, setRequests] = useState<NewsSiteRequest[]>([]);
  const [requestsFailed, setRequestsFailed] = useState<string | null>(null);
  // What changed under the person while they answered a site's request
  const [flash, setFlash] = useState<{ id: string; text: string } | null>(null);
  // An answer that comes late, behind a newer read, is not shown
  const reading = useRef(0);

  const readRequests = useCallback(async () => {
    if (!asksSites) {
      setRequests([]);
      return;
    }
    const turn = (reading.current += 1);
    try {
      const answer = await newsApi.siteRequests();
      if (turn !== reading.current) return;
      setRequests(answer.items ?? []);
      setPeople((current) => ({ ...current, ...answer.people }));
      setRequestsFailed(null);
      setNow(new Date());
    } catch (error) {
      if (turn !== reading.current) return;
      setRequestsFailed(newsProblemMessage(error, 'Site istekleri yüklenemedi'));
    }
  }, [asksSites]);

  const load = useCallback(async () => {
    if (!viewsKey && !asksSites) return;
    setRows(null);
    setFailed(null);
    setFlash(null);
    try {
      const [answer] = await Promise.all([
        viewsKey
          ? readNewsList(viewsKey.split(',') as ReturnType<typeof queueViewsFor>)
          : { rows: [], people: {} },
        readRequests(),
      ]);
      setRows(answer.rows.filter((row) => row.state !== 'trashed' && queueKindOf(row) !== null));
      setPeople((current) => ({ ...current, ...answer.people }));
      setNow(new Date());
    } catch (error) {
      setRows([]);
      setFailed(newsProblemMessage(error, 'Onay bekleyenler yüklenemedi'));
    }
  }, [viewsKey, asksSites, readRequests]);

  useEffect(() => {
    void load();
  }, [load]);

  // Both kinds of wait only where both are read: YK, ADMIN and DK
  const bothKinds = Boolean(news && (news.canApprove || news.canReadAll));
  const searched = useMemo(
    () =>
      [
        ...(rows ?? []).map((row): QueueRow => ({ id: row.id, type: 'news', news: row })),
        ...requests.map((row): QueueRow => ({ id: requestId(row), type: 'site', request: row })),
      ]
        .filter((row) =>
          row.type === 'site'
            ? matchesQuery(
                params.q,
                rowTitle(row),
                row.request.ownerTeam?.code,
                teamLabel(row.request.ownerTeam),
                row.request.site.name,
              )
            : matchesQuery(
                params.q,
                rowTitle(row),
                row.news.ownerTeam?.code,
                teamLabel(row.news.ownerTeam),
                personName(people, row.news.pending?.submittedBy),
              ),
        )
        .sort((a, b) => rowSince(a).localeCompare(rowSince(b))),
    [rows, requests, params.q, people],
  );
  const inView = useCallback(
    (row: QueueRow, view: QueueFilter) => {
      if (row.type === 'news') return view === 'all' || queueKindOf(row.news) === view;
      if (view === 'site') return true;
      // An answered one stays before the site's Leaders, who may change it; for YK, who see the
      // version itself as well, only what still waits
      return view === 'all' && (!bothKinds || row.request.state === 'waiting');
    },
    [bothKinds],
  );
  const counts = useMemo(
    () =>
      Object.fromEntries(
        FILTERS.map(({ value }) => [value, searched.filter((row) => inView(row, value)).length]),
      ) as Record<QueueFilter, number>,
    [searched, inView],
  );
  const shown = searched.filter((row) => inView(row, filter));
  const paged = paginateRows(shown, params.page, params.size);
  const opened = requests.find((row) => requestId(row) === params.panel) ?? null;
  const beside = panelNeighbours(
    paged.slice.filter((row) => row.type === 'site'),
    params.panel,
    (row) => row.id,
  );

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

  const ofOpened = opened !== null && flash?.id === requestId(opened);
  const strayFlash = ofOpened ? null : flash;
  /** Opens another request, or none: what was said of the one before goes with it. */
  const show = (panel: string | null | undefined) => {
    setFlash(null);
    setParams({ panel: panel ?? null });
  };

  const loading = capabilities.status === 'loading' || rows === null;
  const readOnly = Boolean(news && !decidesSome(news));
  const surfaceName = surfaceNamer(news?.surfaces, news?.sites, register);
  const filters = FILTERS.filter(
    ({ value }) => (value !== 'site' || asksSites) && (value !== 'approval' || bothKinds),
  );

  const text = 'text-secondary-foreground truncate text-[13px]/5';
  const names = {
    submitter: (row: QueueRow) => (row.type === 'news' ? row.news.pending?.submittedBy : undefined),
    reviewer: (row: QueueRow) =>
      row.type === 'news' ? row.news.pending?.leaderReviewedBy : undefined,
  };
  // A Leader's list may name nobody (sites' requests alone, versions no one passed on yet): its
  // title takes the room of a column of dashes
  const namesNobody = (id: string) =>
    !bothKinds &&
    shown.length > 0 &&
    (id === 'submitter' || id === 'reviewer') &&
    !shown.some(names[id]);
  const allColumns: DataListColumn<QueueRow>[] = [
    {
      id: 'title',
      width: 'minmax(0,1fr)',
      header: 'Başlık',
      cell: (row) => {
        const { kind, ownerTeam } = row.type === 'site' ? row.request : row.news;
        return (
          <DataListTitle
            title={rowTitle(row)}
            subtitle={
              <span className={TEXT_SECONDARY}>
                {KIND_LABEL[kind]} · {teamLabel(ownerTeam)}
              </span>
            }
          />
        );
      },
    },
    {
      id: 'submitter',
      width: '10rem',
      from: 'md',
      header: 'Gönderen',
      cell: (row) => (
        <span className={text}>
          {row.type === 'site' ? '—' : personName(people, names.submitter(row))}
        </span>
      ),
    },
    {
      id: 'reviewer',
      width: '10rem',
      from: 'xl',
      header: 'Ön onaylayan',
      cell: (row) => (
        <span className={text}>
          {names.reviewer(row) ? personName(people, names.reviewer(row)) : '—'}
        </span>
      ),
    },
    {
      id: 'surfaces',
      width: '11rem',
      from: 'lg',
      header: 'Yayın yeri',
      cell: (row) => {
        if (row.type === 'site') return <span className={text}>{row.request.site.name}</span>;
        const keys = row.news.pending?.surfaces ?? row.news.surfaces ?? [];
        return (
          <span className={text}>
            {keys.length ? keys.map(surfaceName).join(', ') : '—'}
            {row.news.pending?.emailRequested ? ' · e-posta' : ''}
          </span>
        );
      },
    },
    {
      id: 'waiting',
      width: { base: 'auto', sm: '13rem' },
      label: 'Bekleyen',
      cell: (row) => {
        const answered = row.type === 'site' && row.request.state !== 'waiting';
        const since = row.type === 'site' ? row.request.askedAt : waitingSince(row.news.pending);
        const late = !answered && isOverdue(since, now);
        const kind = row.type === 'news' ? queueKindOf(row.news) : null;
        return (
          <span className="flex flex-wrap items-center justify-end gap-1">
            {answered ? null : (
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
            )}
            {kind ? <StatusChip kind="pending" label={WAITS_FOR[kind]} /> : null}
            {row.type === 'site' ? (
              <StatusChip
                kind={SITE_REQUEST_STATE[row.request.state]?.chip ?? 'neutral'}
                label={
                  answered
                    ? (SITE_REQUEST_STATE[row.request.state]?.label ?? row.request.state)
                    : 'Site yanıtı'
                }
              />
            ) : null}
          </span>
        );
      },
    },
  ];
  const columns = allColumns.filter(({ id }) => !namesNobody(id));

  const filtered = Boolean(params.q.trim()) || filter !== 'all';
  const nothing = shown.length === 0;
  // Without the requests an empty list says nothing of them: the failure is the page's answer
  const requestsMissing =
    requestsFailed && nothing && (filter === 'all' || filter === 'site') ? requestsFailed : null;
  const empty = failed ? (
    <EmptyState kind="failed" title={failed} onRetry={() => void load()} />
  ) : requestsMissing ? (
    <EmptyState kind="failed" title={requestsMissing} onRetry={() => void readRequests()} />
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
        readOnly || (requestsFailed && !requestsMissing) || strayFlash ? (
          <div className="flex flex-col gap-2">
            {readOnly ? (
              <Notice tone="info" title="Salt okur">
                <p className={TEXT_SECONDARY}>Kararları YK ve ekiplerin liderleri verir.</p>
              </Notice>
            ) : null}
            {strayFlash ? <FlashNotice flash={strayFlash} /> : null}
            {requestsFailed && !requestsMissing ? (
              <Notice
                tone="danger"
                title={requestsFailed}
                action={
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className={BUTTON_TEXT}
                    onClick={() => void readRequests()}
                  >
                    Tekrar dene
                  </Button>
                }
              />
            ) : null}
          </div>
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
            bothKinds || asksSites
              ? filters.map(({ value, label }) => ({
                  value,
                  label: value === 'review' && !bothKinds ? 'Ön onayında' : label,
                  count: counts[value],
                }))
              : undefined
          }
          view={bothKinds || asksSites ? filter : undefined}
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
      {!loading && (failed || nothing) ? (
        empty
      ) : (
        <DataList
          columns={columns}
          rows={paged.slice}
          getRowId={(row) => row.id}
          rowHref={(row) =>
            row.type === 'news' ? `${newsBase(row.news.kind)}/${row.news.id}` : undefined
          }
          onRowSelect={(row) => {
            if (row.type !== 'site') return;
            show(row.id);
          }}
          rowLabel={(row) =>
            row.type === 'site' ? `${rowTitle(row)} · ${row.request.site.name}` : rowTitle(row)
          }
          loading={loading}
          skeletonRows={4}
        />
      )}
      {asksSites ? (
        <NewsSiteRequestPanel
          request={opened}
          people={people}
          notice={ofOpened ? flash : null}
          onClose={() => show(null)}
          onPrev={beside.prev ? () => show(beside.prev) : undefined}
          onNext={beside.next ? () => show(beside.next) : undefined}
          onAnswered={async (answer) => {
            setFlash(null);
            setRequests((held) =>
              held.map((row) =>
                requestId(row) === requestId(answer) ? { ...row, ...answer } : row,
              ),
            );
            await readRequests();
          }}
          onStale={async (message, ask) => {
            setFlash({ id: `${ask.newsId}:${ask.surface}`, text: message });
            await readRequests();
          }}
        />
      ) : null}
    </ListPage>
  );
}
