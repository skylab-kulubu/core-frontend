'use client';

import { DataListTitle, MenuItem, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { ArchiveRestore, Plus, RefreshCw } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { DataList } from '@/components/chrome/DataList';
import { ListPage, RowMenu } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState, NotFoundState } from '@/components/chrome/PageState';
import { Select } from '@/components/chrome/Select';
import { StatusChip } from '@/components/chrome/StatusChip';
import { ProblemError } from '@/lib/api/core';
import { seriesApi, type Series } from '@/lib/api/series';
import { useCapabilities } from '@/lib/capabilities-context';
import { coreProblemMessage } from '@/lib/core-problems';
import { matchesQuery, paginateRows } from '@/lib/list-query';
import { currentPeriod, periodRange, ruleText, seriesHref, seriesTeams } from '@/lib/series-view';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useListParams } from '@/lib/ui/use-list-params';
import { useNotify } from '@/lib/ui/use-notify';
import { NewSeriesDrawer } from './_parts/NewSeriesDrawer';

/** The team filter, in the address like the list's search: Geri from a Series comes back to it. */
const TEAM_PARAM = 'ekip';

function writeTeam(team: string) {
  const url = new URL(window.location.href);
  if (team) url.searchParams.set(TEAM_PARAM, team);
  else url.searchParams.delete(TEAM_PARAM);
  url.searchParams.delete('page');
  window.history.replaceState(null, '', `${url.pathname}${url.search}`);
}

/** Seriler: the standing tables of the Teams' Competitions; a row opens the Series' own page. */
export default function SeriesListPage() {
  const router = useRouter();
  const notify = useNotify();
  const setsUp = seriesTeams(useCapabilities());
  const canCreate = setsUp.everyTeam || setsUp.teams.length > 0;
  const [all, setAll] = useState<Series[]>([]);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const team = useSearchParams()?.get(TEAM_PARAM) ?? '';
  const [params, setParams] = useListParams({ view: 'current' });
  const view = params.view === 'archived' ? 'archived' : 'current';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setAll(await seriesApi.list('all'));
      setFailed(null);
    } catch (error) {
      if (error instanceof ProblemError && error.status === 404) setMissing(true);
      else setFailed(coreProblemMessage(error, 'Seriler yüklenemedi'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const teams = useMemo(
    () => [...new Set(all.map((one) => one.ownerTeam))].sort((a, b) => a.localeCompare(b, 'tr')),
    [all],
  );
  if (missing) return <NotFoundState />;

  const searched = all.filter(
    (one) => (!team || one.ownerTeam === team) && matchesQuery(params.q, one.name, one.ownerTeam),
  );
  const current = searched.filter((one) => !one.archivedAt);
  // The archive is for who may bring a Series back
  const archived = searched.filter((one) => one.archivedAt && one.can.manage);
  const rows = view === 'archived' ? archived : current;
  const paged = paginateRows(rows, params.page, params.size);
  const filtered = Boolean(params.q.trim() || team);
  const now = new Date();

  async function restore(one: Series) {
    setRowError(null);
    try {
      await seriesApi.restore(one.id);
      notify.success(`"${one.name}" geri getirildi`);
      await load();
    } catch (error) {
      setRowError(`${one.name}: ${coreProblemMessage(error, 'Seri geri getirilemedi')}`);
    }
  }

  const columns: DataListColumn<Series>[] = [
    {
      id: 'name',
      width: 'minmax(0,1fr)',
      header: 'Seri',
      cell: (one) => (
        <DataListTitle
          title={one.name}
          subtitle={<span className={TEXT_SECONDARY}>{one.ownerTeam}</span>}
        />
      ),
    },
    {
      id: 'period',
      width: '15rem',
      from: 'md',
      header: 'Dönem',
      cell: (one) => {
        const period = currentPeriod(one.periods, now);
        return period ? (
          <DataListTitle
            title={period.name}
            subtitle={<span className={TEXT_SECONDARY}>{periodRange(period)}</span>}
          />
        ) : (
          <span className="text-subtle-foreground text-sm">—</span>
        );
      },
    },
    {
      id: 'rule',
      width: '14rem',
      from: 'lg',
      header: 'Puanlama',
      cell: (one) => <span className="text-secondary-foreground text-sm">{ruleText(one)}</span>,
    },
    {
      id: 'public',
      width: { base: 'auto', sm: '7.5rem' },
      align: 'end',
      label: 'Görünürlük',
      cell: (one) => (one.public ? <StatusChip kind="active" label="Herkese açık" /> : null),
    },
    ...(view === 'archived'
      ? [
          {
            id: 'actions',
            width: '2.5rem',
            align: 'end' as const,
            label: 'Eylemler',
            interactive: true,
            cell: (one: Series) => (
              <RowMenu rowName={one.name}>
                <MenuItem icon={ArchiveRestore} onClick={() => void restore(one)}>
                  Geri getir
                </MenuItem>
              </RowMenu>
            ),
          },
        ]
      : []),
  ];

  const empty = failed ? (
    <EmptyState kind="failed" title={failed} onRetry={() => void load()} />
  ) : filtered ? (
    <EmptyState
      kind="no-results"
      onClear={() => {
        writeTeam('');
        setParams({ q: '' });
      }}
    />
  ) : (
    <EmptyState
      kind="first-use"
      title={view === 'archived' ? 'Arşivde seri yok' : 'Henüz seri yok'}
      action={
        canCreate && view === 'current' ? (
          <ActionButton
            icon={Plus}
            variant="primary"
            label="Seri ekle"
            showLabel
            onClick={() => setAdding(true)}
          />
        ) : null
      }
    />
  );

  return (
    <ListPage
      title="Seriler"
      commands={
        <CommandBar label="Seri komutları">
          {canCreate ? (
            <Command primary icon={Plus} label="Seri ekle" onClick={() => setAdding(true)} />
          ) : null}
          <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
        </CommandBar>
      }
      toolbar={
        <ListToolbar
          query={params.q}
          onQuery={(q) => setParams({ q })}
          commitDelay={250}
          placeholder="Seri adı"
          searchLabel="Seri ara"
          viewsLabel="Seri durumu"
          views={
            canCreate
              ? [
                  { value: 'current', label: 'Güncel', count: current.length },
                  { value: 'archived', label: 'Arşiv', count: archived.length },
                ]
              : undefined
          }
          view={view}
          onView={(next) => setParams({ view: next })}
        >
          {teams.length > 1 ? (
            <Select
              size="sm"
              aria-label="Ekip"
              className="w-40"
              value={team}
              onChange={(change) => writeTeam(change.target.value)}
            >
              <option value="">Bütün ekipler</option>
              {teams.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </Select>
          ) : null}
        </ListToolbar>
      }
      paging={{
        total: rows.length,
        page: paged.page,
        pageSize: params.size,
        onPage: (page) => setParams({ page }),
        onPageSize: (size) => setParams({ size }),
      }}
    >
      {rowError ? (
        <p role="alert" className="text-destructive text-sm">
          {rowError}
        </p>
      ) : null}
      {!loading && (failed || rows.length === 0) ? (
        empty
      ) : (
        <DataList
          columns={columns}
          rows={paged.slice}
          getRowId={(one) => one.id}
          // An archived Series has no page until it is back
          rowHref={view === 'archived' ? undefined : (one) => seriesHref(one.id)}
          rowLabel={(one) => one.name}
          loading={loading}
          skeletonRows={3}
        />
      )}
      <NewSeriesDrawer
        open={adding}
        setsUp={setsUp}
        onClose={() => setAdding(false)}
        onCreated={(one) => {
          setAdding(false);
          router.push(seriesHref(one.id, 'donemler'));
        }}
      />
    </ListPage>
  );
}
