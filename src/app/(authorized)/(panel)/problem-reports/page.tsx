'use client';

import { DataListTitle, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { ListPage } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { EmptyState, Forbidden } from '@/components/chrome/PageState';
import { Select } from '@/components/chrome/Select';
import { panelNeighbours, SidePanel } from '@/components/chrome/SidePanel';
import { StatusChip } from '@/components/chrome/StatusChip';
import { ReportPanel } from '@/components/problem-reports/ReportPanel';
import { dropCoreReads } from '@/lib/api/core-read-cache';
import type { ProblemReport, ProblemReportSummary } from '@/lib/api/problem-reports';
import { useCapabilities } from '@/lib/capabilities-context';
import { matchesQuery, paginateRows } from '@/lib/list-query';
import {
  PROBLEM_REPORTS_CHANGED,
  PROBLEM_REPORTS_TITLE,
  readProblemReports,
  REPORT_KIND,
  REPORT_STATUS,
  REPORTS_MAX,
  reportPlatform,
  reportProblem,
  reportVersions,
  reportWhen,
} from '@/lib/problem-reports';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useListParams } from '@/lib/ui/use-list-params';
import { useAppCan } from '@/lib/use-app-can';

type View = 'open' | 'closed' | 'all';

const EMPTY: Record<View, string> = {
  open: 'Açık bildirim yok',
  closed: 'Kapalı bildirim yok',
  all: 'Henüz bildirim yok',
};

/**
 * Sorun bildirimleri (core docs/problem-reports.md): what people report from the app, read,
 * answered and closed by the team that owns it, ADMIN and YK; DK reads.
 */
export default function ProblemReportsPage() {
  const capabilities = useCapabilities();
  const can = useAppCan(false);
  const canRead = can('problemReport.read');
  const canManage = can('problemReport.manage');
  const [rows, setRows] = useState<ProblemReportSummary[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [version, setVersion] = useState('');
  const [dirty, setDirty] = useState(false);
  const [params, setParams] = useListParams({ view: 'open' });
  const view: View = params.view === 'closed' || params.view === 'all' ? params.view : 'open';

  const load = useCallback(async () => {
    setRows(null);
    setFailed(null);
    try {
      const read = await readProblemReports();
      setRows(read.rows);
      setMore(read.more);
      // The menu's count is as old as its own read: it takes this one, the open ones come first
      const open = read.rows.filter((row) => row.status === 'open').length;
      window.dispatchEvent(new CustomEvent(PROBLEM_REPORTS_CHANGED, { detail: open }));
    } catch (err) {
      setRows([]);
      setFailed(reportProblem(err, 'Bildirimler yüklenemedi.'));
    }
  }, []);
  useEffect(() => {
    if (canRead) void load();
  }, [canRead, load]);

  const changed = useCallback((id: string, report: ProblemReport | null) => {
    setRows(
      (shown) =>
        shown &&
        (report
          ? shown.map((row) => (row.id === id ? { ...row, status: report.status } : row))
          : shown.filter((row) => row.id !== id)),
    );
    window.dispatchEvent(new Event(PROBLEM_REPORTS_CHANGED));
  }, []);

  const versions = useMemo(() => reportVersions(rows ?? []), [rows]);
  // A version whose last report went is no longer a choice
  const picked = versions.includes(version) ? version : '';
  const searched = useMemo(
    () =>
      (rows ?? []).filter(
        (row) => (!picked || row.appVersion === picked) && matchesQuery(params.q, row.preview),
      ),
    [rows, picked, params.q],
  );
  const shown = searched.filter((row) => view === 'all' || row.status === view);
  const paged = paginateRows(shown, params.page, params.size);
  const neighbours = panelNeighbours(paged.slice, params.panel, (row) => row.id);

  if (capabilities.status === 'loading') return <PageSkeleton />;
  if (!canRead) return <Forbidden pageTitle={PROBLEM_REPORTS_TITLE} />;

  const count = (status: View) =>
    status === 'all' ? searched.length : searched.filter((row) => row.status === status).length;
  const filtered = Boolean(params.q.trim() || picked);
  const loading = rows === null;

  const columns: DataListColumn<ProblemReportSummary>[] = [
    {
      id: 'preview',
      width: 'minmax(0,1fr)',
      header: 'Bildirim',
      cell: (row) => (
        <DataListTitle
          title={row.preview}
          subtitle={
            <span className={TEXT_SECONDARY}>
              {[REPORT_KIND[row.kind], reportPlatform(row.platform), row.appVersion]
                .filter(Boolean)
                .join(' · ')}
            </span>
          }
        />
      ),
    },
    {
      id: 'created',
      width: '11rem',
      from: 'md',
      header: 'Gönderildi',
      cell: (row) => (
        <span className="text-secondary-foreground text-[13px]/5 tabular-nums">
          {reportWhen(row.createdAt)}
        </span>
      ),
    },
    {
      id: 'status',
      width: { base: 'auto', sm: '6rem' },
      align: 'end',
      label: 'Durum',
      cell: (row) => (
        <StatusChip kind={REPORT_STATUS[row.status].kind} label={REPORT_STATUS[row.status].label} />
      ),
    },
  ];

  return (
    <ListPage
      title={PROBLEM_REPORTS_TITLE}
      commands={
        <CommandBar label="Bildirim komutları">
          <Command
            icon={RefreshCw}
            label="Yenile"
            onClick={() => {
              dropCoreReads('/v1/problem-reports');
              void load();
            }}
          />
        </CommandBar>
      }
      summary={
        more ? (
          <p className={`text-muted-foreground ${TEXT_SECONDARY}`}>
            İlk {REPORTS_MAX} bildirim gösteriliyor.
          </p>
        ) : null
      }
      toolbar={
        <ListToolbar
          query={params.q}
          onQuery={(q) => setParams({ q })}
          commitDelay={250}
          placeholder="Bildirim metni"
          searchLabel="Bildirim ara"
          viewsLabel="Bildirim durumu"
          views={[
            { value: 'open', label: 'Açık', count: count('open') },
            { value: 'closed', label: 'Kapalı', count: count('closed') },
            { value: 'all', label: 'Tümü', count: count('all') },
          ]}
          view={view}
          onView={(next) => setParams({ view: next })}
        >
          {versions.length > 1 ? (
            <Select
              aria-label="Uygulama sürümü"
              className="w-40"
              size="sm"
              value={picked}
              onChange={(change) => {
                setVersion(change.target.value);
                setParams({ page: 1 });
              }}
            >
              <option value="">Tüm sürümler</option>
              {versions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          ) : null}
        </ListToolbar>
      }
      paging={{
        total: shown.length,
        page: paged.page,
        pageSize: params.size,
        onPage: (page) => setParams({ page }),
        onPageSize: (size) => setParams({ size }),
      }}
    >
      {failed ? (
        <EmptyState kind="failed" title={failed} onRetry={() => void load()} />
      ) : !loading && shown.length === 0 ? (
        filtered ? (
          <EmptyState
            kind="no-results"
            onClear={() => {
              setVersion('');
              setParams({ q: '' });
            }}
          />
        ) : (
          <EmptyState kind="first-use" title={EMPTY[view]} />
        )
      ) : (
        <DataList
          columns={columns}
          rows={paged.slice}
          getRowId={(row) => row.id}
          onRowSelect={(row) => setParams({ panel: row.id })}
          rowLabel={(row) => row.preview}
          loading={loading}
          skeletonRows={6}
        />
      )}
      <SidePanel
        open={Boolean(params.panel)}
        title="Sorun bildirimi"
        dirty={dirty}
        onPrev={neighbours.prev ? () => setParams({ panel: neighbours.prev }) : undefined}
        onNext={neighbours.next ? () => setParams({ panel: neighbours.next }) : undefined}
        onClose={() => setParams({ panel: null })}
      >
        {params.panel ? (
          <ReportPanel
            key={params.panel}
            id={params.panel}
            canManage={canManage}
            onChanged={changed}
            onDirty={setDirty}
          />
        ) : null}
      </SidePanel>
    </ListPage>
  );
}
