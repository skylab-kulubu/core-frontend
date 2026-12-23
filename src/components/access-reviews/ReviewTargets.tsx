'use client';

import { DataListTitle, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import type { ReactNode } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { ListPage } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { EmptyState } from '@/components/chrome/PageState';
import {
  notCarriedOut,
  reviewProgress,
  SCOPE_LABELS,
  sortTargets,
  targetKey,
  targetName,
} from '@/lib/access-reviews';
import type { ReviewTarget } from '@/lib/api/access-reviews';
import { matchesQuery, paginateRows } from '@/lib/list-query';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import type { ListParams } from '@/lib/ui/use-list-params';

export type ReviewFrame = {
  title: string;
  badge: ReactNode;
  commands: ReactNode;
  summary: ReactNode;
  /** The period picker, when there is more than one. */
  periods: ReactNode;
  /** The last request's refusal, over the list. */
  alert: ReactNode;
};

/** The Teams, packages and apps of a review and how far each one is; pressing one opens its items. */
export function ReviewTargets({
  frame,
  targets,
  open,
  applying,
  empty,
  params,
  setParams,
  onOpen,
}: {
  frame: ReviewFrame;
  targets: readonly ReviewTarget[];
  /** The review takes answers; else the columns say what became of them. */
  open: boolean;
  /** Closed to answers, and core is carrying the removals out. */
  applying: boolean;
  /** What stands in place of an empty list. */
  empty: string;
  params: ListParams;
  setParams: (change: Partial<ListParams>) => void;
  /** Left out once the items are deleted: only the counts stay. */
  onOpen?: (target: ReviewTarget) => void;
}) {
  const rows = sortTargets(targets).filter((target) =>
    matchesQuery(params.q, targetName(target), SCOPE_LABELS[target.scope]),
  );
  const paged = paginateRows(rows, params.page, params.size);

  const figure = (value: ReactNode) => (
    <span className={`text-secondary-foreground ${TEXT_SECONDARY} tabular-nums`}>{value}</span>
  );
  const figures: { id: string; header: string; value: (target: ReviewTarget) => ReactNode }[] = open
    ? [
        { id: 'progress', header: 'Yanıtlanan', value: reviewProgress },
        { id: 'pending', header: 'Seni bekleyen', value: (target) => target.pending || '—' },
      ]
    : [
        applying
          ? { id: 'waiting', header: 'Uygulanacak', value: (target) => target.remove }
          : { id: 'keep', header: 'Kalsın', value: (target) => target.keep },
        { id: 'removed', header: 'Çıkarılan', value: (target) => target.removed },
        { id: 'left', header: 'Çıkarılmayan', value: (target) => notCarriedOut(target, applying) },
        { id: 'undecided', header: 'Yanıtsız', value: (target) => target.undecided },
      ];

  const columns: DataListColumn<ReviewTarget>[] = [
    {
      id: 'target',
      width: 'minmax(0,1fr)',
      header: 'Ekip, paket ya da uygulama',
      cell: (target) => (
        <DataListTitle
          title={targetName(target)}
          subtitle={
            <span className={`${TEXT_SECONDARY} min-w-0 break-words`}>
              {SCOPE_LABELS[target.scope]}
              {target.undecidedTwice ? (
                <span className="text-warning"> · İki dönemdir yanıtsız</span>
              ) : null}
              {/* A phone has no room for the figures' columns */}
              <span className="block sm:hidden">
                {figures
                  .map(({ header, value }) => [header, value(target)] as const)
                  .filter(([, value]) => value !== '—' && value !== 0)
                  .map(([header, value]) => `${header} ${String(value)}`)
                  .join(' · ')}
              </span>
            </span>
          }
        />
      ),
    },
    ...figures.map(({ id, header, value }) => ({
      id,
      width: '7rem',
      from: 'sm' as const,
      align: 'end' as const,
      header,
      cell: (target: ReviewTarget) => figure(value(target)),
    })),
  ];

  return (
    <ListPage
      title={frame.title}
      badge={frame.badge}
      commands={frame.commands}
      summary={frame.summary}
      toolbar={
        <ListToolbar
          query={params.q}
          onQuery={(q) => setParams({ q })}
          commitDelay={250}
          placeholder="Ekip, paket ya da uygulama"
          searchLabel="Listede ara"
        >
          {frame.periods}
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
      {frame.alert}
      {rows.length ? (
        <DataList
          columns={columns}
          rows={paged.slice}
          getRowId={targetKey}
          onRowSelect={onOpen}
          rowLabel={targetName}
        />
      ) : params.q.trim() ? (
        <EmptyState kind="no-results" onClear={() => setParams({ q: '' })} />
      ) : (
        <EmptyState kind="first-use" title={empty} />
      )}
    </ListPage>
  );
}
