'use client';

import { Button, DataListTitle, MenuItem, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { Pin, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { ListPage, RowMenu } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { StateCard } from '@/components/chrome/StateCard';
import { StatusChip } from '@/components/chrome/StatusChip';
import { DatePicker } from '@/components/forms/DatePicker';
import { NoteField } from '@/components/news/NewsNoteField';
import { FlashNotice, type Flash } from '@/components/news/FlashNotice';
import { NewsTabs } from '@/components/news/NewsTabs';
import { ProblemError } from '@/lib/api/core';
import {
  newsApi,
  type NewsCapabilities,
  type NewsSiteItem,
  type NewsSitePage,
} from '@/lib/api/news';
import { useCapabilities } from '@/lib/capabilities-context';
import { toDatetimeLocal, toRfc3339 } from '@/lib/datetime-local';
import { matchesQuery, paginateRows } from '@/lib/list-query';
import {
  KIND_LABEL,
  KIND_UNTITLED,
  NEWS_AREA_TITLE,
  NEWS_SITE_HREF,
  NEWS_STATUS,
  newsBase,
  newsCapabilities,
  newsProblemMessage,
  showsSites,
  sitesLabel,
  teamLabel,
} from '@/lib/news-ui';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useListParams } from '@/lib/ui/use-list-params';
import { useNotify } from '@/lib/ui/use-notify';

const DAY_MS = 24 * 60 * 60 * 1000;
/** core's longest pin, and the one the question starts with. */
export const PIN_MAX_DAYS = 30;
const PIN_DEFAULT_DAYS = 7;
/** A hundred News a page: so many are read at once, the rest with "Daha fazla". */
const MAX_PAGES = 5;

const PIN_END_INVALID = new Error('until');

const DAY = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeZone: 'Europe/Istanbul' });

function day(raw?: string | null): string {
  if (!raw) return '—';
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? '—' : DAY.format(at);
}

/**
 * What is on the site, the pinned ones first in the site's own order; `after` reads on from
 * where an earlier read stopped.
 */
export async function readSite(surface: string, after?: NewsSitePage): Promise<NewsSitePage> {
  const first = await newsApi.siteNews(surface, after?.nextCursor ?? undefined);
  const items = [...(after?.items ?? []), ...(first.items ?? [])];
  let cursor = first.nextCursor;
  for (let page = 1; cursor && page < MAX_PAGES; page += 1) {
    const next = await newsApi.siteNews(surface, cursor);
    items.push(...(next.items ?? []));
    cursor = next.nextCursor;
  }
  const order = new Map((first.pinned?.items ?? []).map((item, index) => [item.id, index]));
  const place = (item: NewsSiteItem) => order.get(item.newsId) ?? order.size;
  return { ...first, items: items.sort((a, b) => place(a) - place(b)), nextCursor: cursor };
}

/** Whether the person reads the News itself: another Team's is not a site Leader's to open. */
function readsNews(news: NewsCapabilities, item: NewsSiteItem): boolean {
  return (
    news.canReadAll ||
    news.canApprove ||
    news.canManage ||
    news.reviewTeams.some((team) => team.id === item.ownerTeam?.id)
  );
}

function titleOf(item: NewsSiteItem): string {
  return item.title || KIND_UNTITLED[item.kind];
}

/** When the pin ends, asked in the question that pins. */
function PinField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [until, setUntil] = useState(value);
  const [now] = useState(() => Date.now());
  return (
    <DatePicker
      label="Sabitleme bitişi"
      value={until}
      min={toDatetimeLocal(new Date(now).toISOString()).slice(0, 10)}
      max={toDatetimeLocal(new Date(now + PIN_MAX_DAYS * DAY_MS).toISOString()).slice(0, 10)}
      onChange={(next) => {
        setUntil(next);
        onChange(next);
      }}
    />
  );
}

/**
 * Sitemiz (Ekip siteleri for YK and ADMIN): what a Team's own site shows, whoever wrote it. Its
 * Leaders take a News off that one site without approval and keep up to three at its top, each
 * for at most 30 days.
 */
export function NewsSites() {
  const capabilities = useCapabilities();
  const news = newsCapabilities(capabilities);
  const visible = showsSites(news);
  const sites = useMemo(() => news?.sites ?? [], [news]);
  const [params, setParams] = useListParams({ view: sites[0]?.key ?? '' });
  const site = sites.find((row) => row.key === params.view) ?? sites[0];
  const siteKey = visible ? site?.key : undefined;
  const [page, setPage] = useState<{ key: string; data: NewsSitePage } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const notify = useNotify();
  // A row taken off the site is gone with its menu: focus goes back to the list
  const list = useRef<HTMLDivElement>(null);
  const reading = useRef(0);
  const [reads, setReads] = useState(false);
  const [moreFailed, setMoreFailed] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!siteKey) return;
    const turn = (reading.current += 1);
    setFailed(null);
    setReads(false);
    setMoreFailed(null);
    try {
      const data = await readSite(siteKey);
      if (turn === reading.current) setPage({ key: siteKey, data });
    } catch (error) {
      if (turn !== reading.current) return;
      setPage(null);
      setFailed(newsProblemMessage(error, 'Sitedeki haberler yüklenemedi'));
    }
  }, [siteKey]);

  useEffect(() => {
    setFlash(null);
    void load();
  }, [load]);

  /** Reads on past the News read at once. */
  async function readOn(from: { key: string; data: NewsSitePage }) {
    const turn = (reading.current += 1);
    setReads(true);
    setMoreFailed(null);
    try {
      const data = await readSite(from.key, from.data);
      if (turn === reading.current) setPage({ key: from.key, data });
    } catch (error) {
      if (turn === reading.current)
        setMoreFailed(newsProblemMessage(error, 'Sitedeki haberler yüklenemedi'));
    } finally {
      if (turn === reading.current) setReads(false);
    }
  }

  const data = page && page.key === siteKey ? page.data : null;
  const shown = useMemo(
    () =>
      (data?.items ?? []).filter((row) =>
        matchesQuery(params.q, titleOf(row), row.ownerTeam?.code, teamLabel(row.ownerTeam)),
      ),
    [data, params.q],
  );
  const paged = paginateRows(shown, params.page, params.size);

  if (capabilities.status === 'failed') {
    return (
      <EmptyState
        kind="failed"
        title="Sitedeki haberler yüklenemedi"
        onRetry={() => location.reload()}
      />
    );
  }
  if (capabilities.status === 'ready' && capabilities.data.news?.mode !== 'on') {
    return <StateCard title="Haber ve duyuru yazımı kapalı" />;
  }
  if (capabilities.status === 'ready' && !visible) return <Forbidden pageTitle={NEWS_AREA_TITLE} />;

  const siteName = site?.name || site?.key || '';
  const loading = !failed && data === null;
  const pins = data?.pinned;

  /** Runs a change on the site; a News gone from it meanwhile reads the list again and says so. */
  async function change(run: () => Promise<unknown>, done: string) {
    try {
      await run();
      setFlash(null);
      notify.success(done);
    } catch (err) {
      // Someone pinned meanwhile: the list behind the question shows which three
      if (err instanceof ProblemError && err.code === 'news_pin_limit') await load();
      if (!(err instanceof ProblemError) || err.status !== 404) throw err;
      setFlash({ text: 'Site bu arada değişti. Güncel hâli yüklendi.' });
    }
    await load();
  }

  const backToList = () => list.current?.querySelector<HTMLElement>('input') ?? null;

  function askPin(row: NewsSiteItem) {
    if (!site) return;
    const chosen = {
      until: toDatetimeLocal(
        row.pinnedUntil ?? new Date(Date.now() + PIN_DEFAULT_DAYS * DAY_MS).toISOString(),
      ),
    };
    confirm({
      title: row.pinnedUntil
        ? `"${titleOf(row)}" sabitlemesinin bitişi değişsin mi?`
        : `"${titleOf(row)}" sabitlensin mi?`,
      description: `${siteName} sitesinde en üstte durur. En çok ${pins?.limit ?? 3} haber, her biri en çok ${PIN_MAX_DAYS} gün.`,
      content: <PinField value={chosen.until} onChange={(until) => (chosen.until = until)} />,
      actionLabel: row.pinnedUntil ? 'Kaydet' : 'Sabitle',
      destructive: false,
      onConfirm: async () => {
        const until = toRfc3339(chosen.until);
        const left = until ? Date.parse(until) - Date.now() : 0;
        if (!until || left <= 0 || left > PIN_MAX_DAYS * DAY_MS) throw PIN_END_INVALID;
        await change(
          () => newsApi.pinOnSite(row.newsId, site.key, until),
          row.pinnedUntil ? 'Bitiş kaydedildi' : 'Sabitlendi',
        );
      },
      failure: (err) =>
        err === PIN_END_INVALID ||
        (err instanceof ProblemError && err.code === 'news_schedule_invalid')
          ? `Bitiş ileri bir tarih olmalı ve ${PIN_MAX_DAYS} günü geçmemeli.`
          : newsProblemMessage(err, 'Sabitlenemedi'),
    });
  }

  function askUnpin(row: NewsSiteItem) {
    if (!site) return;
    confirm({
      title: `"${titleOf(row)}" sabitlemesi kaldırılsın mı?`,
      description: 'Haber sitede kalır, sırasına döner.',
      actionLabel: 'Sabitlemeyi kaldır',
      destructive: false,
      onConfirm: () =>
        change(() => newsApi.unpinOnSite(row.newsId, site.key), 'Sabitleme kaldırıldı'),
      failure: (err) => newsProblemMessage(err, 'Sabitleme kaldırılamadı'),
    });
  }

  function askRemove(row: NewsSiteItem) {
    if (!site) return;
    const note = { value: '' };
    confirm({
      title: `"${titleOf(row)}" ${siteName} sitesinden kaldırılsın mı?`,
      description:
        'Onay beklemez. Başka yayın yerlerinde kalır; tek yayın yeri burasıysa yayından kalkar. Yeniden göstermek için ekibin haberi yeniden göndermesi gerekir.',
      content: <NoteField label="Gerekçe" onChange={(value) => (note.value = value)} />,
      actionLabel: 'Siteden kaldır',
      onConfirm: () =>
        change(
          () => newsApi.removeFromSite(row.newsId, site.key, note.value.trim() || undefined),
          'Siteden kaldırıldı',
        ),
      focusAfter: backToList,
      failure: (err) => newsProblemMessage(err, 'Siteden kaldırılamadı'),
    });
  }

  const chips = (row: NewsSiteItem) => (
    <>
      {row.pinnedUntil ? (
        <StatusChip kind="featured" label={`Sabit · ${day(row.pinnedUntil)}`} />
      ) : null}
      <StatusChip
        kind={NEWS_STATUS[row.live ? 'live' : 'scheduled'].chip}
        label={NEWS_STATUS[row.live ? 'live' : 'scheduled'].label}
      />
    </>
  );

  const columns: DataListColumn<NewsSiteItem>[] = [
    {
      id: 'title',
      width: 'minmax(0,1fr)',
      header: 'Başlık',
      cell: (row) => (
        <DataListTitle
          // On phones the whole title is read, over the chips
          className="max-sm:[&_p]:break-words max-sm:[&_p]:whitespace-normal"
          title={titleOf(row)}
          subtitle={
            <span className="min-w-0">
              <span className={`${TEXT_SECONDARY} block`}>
                {KIND_LABEL[row.kind]} · {teamLabel(row.ownerTeam)}
              </span>
              <span className="mt-1 flex flex-wrap gap-1 sm:hidden">{chips(row)}</span>
            </span>
          }
        />
      ),
    },
    {
      id: 'date',
      width: '8rem',
      from: 'lg',
      header: 'Yayın',
      cell: (row) => (
        <span className="text-secondary-foreground text-[13px]/5 tabular-nums">
          {day(row.live ? row.publishedAt : row.scheduledAt)}
        </span>
      ),
    },
    {
      id: 'status',
      width: '15rem',
      from: 'sm',
      label: 'Durum',
      cell: (row) => (
        <span className="flex flex-wrap items-center justify-end gap-1">{chips(row)}</span>
      ),
    },
    ...(data?.canManage
      ? [
          {
            id: 'actions',
            width: '2.25rem',
            label: 'Eylemler',
            interactive: true,
            align: 'end' as const,
            cell: (row: NewsSiteItem) => (
              <RowMenu rowName={titleOf(row)}>
                {row.live ? (
                  <MenuItem onClick={() => askPin(row)}>
                    {row.pinnedUntil ? 'Sabitleme bitişini değiştir' : 'Sabitle'}
                  </MenuItem>
                ) : null}
                {row.pinnedUntil ? (
                  <MenuItem onClick={() => askUnpin(row)}>Sabitlemeyi kaldır</MenuItem>
                ) : null}
                <MenuItem destructive onClick={() => askRemove(row)}>
                  Siteden kaldır
                </MenuItem>
              </RowMenu>
            ),
          },
        ]
      : []),
  ];

  const empty = failed ? (
    <EmptyState kind="failed" title={failed} onRetry={() => void load()} />
  ) : params.q.trim() ? (
    <EmptyState kind="no-results" onClear={() => setParams({ q: '' })} />
  ) : (
    <EmptyState kind="first-use" title="Bu sitede haber ya da duyuru yok" />
  );

  return (
    <ListPage
      title={NEWS_AREA_TITLE}
      commands={
        <>
          <NewsTabs active={NEWS_SITE_HREF} />
          <CommandBar label={`${sitesLabel(news)} komutları`}>
            <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
          </CommandBar>
        </>
      }
      summary={
        flash || pins ? (
          <div className="flex flex-col gap-2">
            {flash ? <FlashNotice flash={flash} /> : null}
            {pins ? (
              <p
                className={`text-secondary-foreground inline-flex items-center gap-1.5 ${TEXT_SECONDARY}`}
              >
                <Pin className="size-3.5 shrink-0" aria-hidden />
                {siteName}: {pins.items.length}/{pins.limit} sabit haber
              </p>
            ) : null}
            {page && data?.nextCursor ? (
              <p
                className={`text-secondary-foreground flex flex-wrap items-center gap-2 ${TEXT_SECONDARY}`}
              >
                İlk {data.items.length} kayıt listelendi.
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className={BUTTON_TEXT}
                  pending={reads}
                  onClick={() => void readOn(page)}
                >
                  Daha fazla
                </Button>
                {moreFailed ? <span role="alert">{moreFailed}</span> : null}
              </p>
            ) : null}
          </div>
        ) : undefined
      }
      toolbar={
        <div ref={list}>
          <ListToolbar
            query={params.q}
            onQuery={(q) => setParams({ q })}
            commitDelay={250}
            placeholder="Başlık, ekip"
            searchLabel="Sitedeki haberlerde ara"
            views={
              sites.length > 1
                ? sites.map((row) => ({ value: row.key, label: row.name || row.key }))
                : undefined
            }
            view={sites.length > 1 ? site?.key : undefined}
            viewsLabel="Site"
            onView={(view) => setParams({ view })}
          />
        </div>
      }
      paging={{
        total: shown.length,
        page: paged.page,
        pageSize: params.size,
        onPage: (next) => setParams({ page: next }),
        onPageSize: (size) => setParams({ size }),
      }}
    >
      {!loading && (failed || shown.length === 0) ? (
        empty
      ) : (
        <DataList
          columns={columns}
          rows={paged.slice}
          getRowId={(row) => row.newsId}
          rowHref={(row) =>
            news && readsNews(news, row) ? `${newsBase(row.kind)}/${row.newsId}` : undefined
          }
          rowLabel={titleOf}
          loading={loading}
          skeletonRows={4}
        />
      )}
      {confirmDialog}
    </ListPage>
  );
}
