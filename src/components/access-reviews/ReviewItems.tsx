'use client';

import { Button, DataListTitle, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { ArrowLeft, Check, X } from 'lucide-react';
import { Fragment, useRef } from 'react';
import type { ReviewFrame } from '@/components/access-reviews/ReviewTargets';
import { DataList } from '@/components/chrome/DataList';
import {
  ListPage,
  SelectionBar,
  selectionColumn,
  useRowSelection,
} from '@/components/chrome/ListPage';
import { ListToolbar, type ListView } from '@/components/chrome/ListToolbar';
import { Command } from '@/components/chrome/object-page/CommandBar';
import { EmptyState } from '@/components/chrome/PageState';
import { UNVERIFIED_MARK } from '@/components/identity/use-member-add';
import {
  DECISION_LABELS,
  decidedLine,
  itemName,
  itemState,
  outcomeText,
  reviewedName,
  targetName,
} from '@/lib/access-reviews';
import type { ReviewDecision, ReviewItem, ReviewTarget } from '@/lib/api/access-reviews';
import { paginateRows } from '@/lib/list-query';
import { endLabel } from '@/lib/management-terms';
import { matchesMasked } from '@/lib/masked-address';
import { roleName } from '@/lib/role-labels';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useAddressFreeParams } from '@/lib/ui/use-address-free-params';
import { useListParams } from '@/lib/ui/use-list-params';

type ItemView = 'all' | 'undecided' | 'decided';

const isView: Record<ItemView, (item: ReviewItem) => boolean> = {
  all: () => true,
  undecided: (item) => !item.gone && !item.decision,
  decided: (item) => !item.gone && Boolean(item.decision),
};

export type ReviewItemsState =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; rows: ReviewItem[] };

/** A target's people. An answer marked here is a draft until Kaydet sends it. */
export function ReviewItems({
  frame,
  target,
  items,
  open,
  closed,
  saving,
  drafts,
  onMark,
  onBack,
  onRetry,
}: {
  frame: ReviewFrame;
  target: ReviewTarget;
  items: ReviewItemsState;
  /** The review takes answers. */
  open: boolean;
  closed: boolean;
  saving: boolean;
  drafts: ReadonlyMap<string, { decision: ReviewDecision }>;
  /** The same answer again takes a draft back. */
  onMark: (items: readonly ReviewItem[], decision: ReviewDecision) => void;
  /** Back to every target; left out for whoever sees only this one. */
  onBack?: () => void;
  onRetry: () => void;
}) {
  const [params, setParams] = useAddressFreeParams(useListParams());
  const commands = useRef<HTMLDivElement>(null);
  const all = items.status === 'ready' ? items.rows : [];
  const view = (['undecided', 'decided'] as const).find((which) => which === params.view) ?? 'all';
  const rows = all.filter(
    (item) => isView[view](item) && matchesMasked(params.q, item.email, itemName(item)),
  );
  const paged = paginateRows(rows, params.page, params.size);
  const selection = useRowSelection(`${params.q}|${view}|${paged.page}|${params.size}`);
  const answers = (item: ReviewItem) => open && item.canDecide && !item.self && !item.gone;
  const markable = paged.slice.filter(answers);
  const chosen = markable.filter((item) => selection.selected.has(item.id));

  function markChosen(decision: ReviewDecision) {
    // An answer already given is not asked for again
    onMark(
      chosen.filter((item) => (drafts.get(item.id)?.decision ?? item.decision) !== decision),
      decision,
    );
    selection.clear();
    // The bulk bar is gone: on to Kaydet
    requestAnimationFrame(() => commands.current?.querySelector('button')?.focus());
  }

  const columns: DataListColumn<ReviewItem>[] = [
    ...(markable.length
      ? [
          selectionColumn<ReviewItem>({
            selection,
            pageIds: markable.map((item) => item.id),
            idOf: (item) => item.id,
            nameOf: itemName,
          }),
        ]
      : []),
    {
      id: 'person',
      width: 'minmax(0,1fr)',
      header: 'Kişi',
      cell: (item) => (
        <DataListTitle
          title={reviewedName(item)}
          subtitle={
            <span className="min-w-0">
              {item.role ? (
                <span className={`${TEXT_SECONDARY} block break-words`}>
                  {roleName(item.role, item.clientId)}
                </span>
              ) : null}
              <span className={`${TEXT_SECONDARY} block break-words`}>
                {item.email?.split('@').map((part, at) => (
                  // A narrow line breaks after the @, not inside the domain
                  <Fragment key={at}>
                    {at ? (
                      <>
                        @<wbr />
                      </>
                    ) : null}
                    {part}
                  </Fragment>
                ))}
                {item.ytuLinked || !item.email ? null : (
                  <span className="text-warning"> · {UNVERIFIED_MARK}</span>
                )}
              </span>
              {item.since ? (
                <span className={`${TEXT_SECONDARY} block md:hidden`}>
                  Eklendi: {endLabel(item.since)}
                </span>
              ) : null}
            </span>
          }
        />
      ),
    },
    {
      id: 'since',
      width: '7rem',
      from: 'md',
      header: 'Eklendi',
      cell: (item) => (
        <span className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
          {item.since ? endLabel(item.since) : '—'}
        </span>
      ),
    },
    {
      id: 'decision',
      width: { base: '8.25rem', sm: '12rem' },
      header: 'Karar',
      interactive: true,
      cell: (item) => {
        const draft = drafts.get(item.id)?.decision;
        const state = itemState(item, closed);
        const why = item.gone ? undefined : outcomeText(item.outcome);
        const note = draft ? 'Kaydedilmedi' : answers(item) ? decidedLine(item) : state.note;
        return (
          <span className="min-w-0 py-0.5">
            {answers(item) ? (
              <span role="group" aria-label={itemName(item)} className="flex gap-1">
                {(['keep', 'remove'] as const).map((decision) => {
                  const pressed = (draft ?? item.decision) === decision;
                  return (
                    <Button
                      key={decision}
                      size="sm"
                      variant={
                        pressed ? (decision === 'keep' ? 'primary' : 'destructive') : 'outline'
                      }
                      className={`${BUTTON_TEXT} px-2`}
                      aria-pressed={pressed}
                      disabled={saving}
                      onClick={() => onMark([item], decision)}
                    >
                      {DECISION_LABELS[decision]}
                    </Button>
                  );
                })}
              </span>
            ) : (
              <span className={`text-foreground ${TEXT_SECONDARY} block`}>{state.text}</span>
            )}
            {note ? (
              <span
                className={`${TEXT_SECONDARY} block break-words ${draft ? 'text-warning' : 'text-subtle-foreground'}`}
              >
                {note}
              </span>
            ) : null}
            {why && !draft ? (
              <span className="text-destructive block text-[13px] break-words">
                Çıkarılmadı: {why}
              </span>
            ) : null}
          </span>
        );
      },
    },
  ];

  const count = (which: ItemView) => all.filter(isView[which]).length;
  const views: ListView<ItemView>[] = [
    { value: 'all', label: 'Tümü', count: all.length },
    { value: 'undecided', label: 'Yanıtsız', count: count('undecided') },
    { value: 'decided', label: 'Yanıtlanan', count: count('decided') },
  ];

  return (
    <ListPage
      title={frame.title}
      badge={frame.badge}
      commands={
        <div ref={commands} className="contents">
          {chosen.length ? (
            <SelectionBar count={chosen.length} onClear={selection.clear}>
              <Command
                icon={Check}
                label="Kalsın"
                disabled={saving}
                onClick={() => markChosen('keep')}
              />
              <Command
                icon={X}
                label="Çıksın"
                disabled={saving}
                onClick={() => markChosen('remove')}
              />
            </SelectionBar>
          ) : (
            frame.commands
          )}
        </div>
      }
      summary={
        <div className="flex flex-col gap-3">
          {frame.summary}
          <div className="flex min-w-0 items-center gap-2">
            {onBack ? (
              <Button variant="ghost" size="sm" className={BUTTON_TEXT} onClick={onBack}>
                <ArrowLeft aria-hidden />
                Hepsi
              </Button>
            ) : null}
            <h2 className="text-foreground min-w-0 text-base font-semibold break-words">
              {targetName(target)}
            </h2>
          </div>
        </div>
      }
      toolbar={
        <ListToolbar
          query={params.q}
          onQuery={(q) => setParams({ q })}
          commitDelay={250}
          placeholder="Ad veya e-posta"
          searchLabel="Kişi ara"
          views={views}
          view={view}
          onView={(next) => setParams({ view: next })}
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
      {items.status === 'failed' ? (
        <EmptyState kind="failed" title={items.message} onRetry={onRetry} />
      ) : items.status === 'ready' && !rows.length ? (
        params.q.trim() || view !== 'all' ? (
          <EmptyState kind="no-results" onClear={() => setParams({ q: '', view: 'all' })} />
        ) : (
          <EmptyState kind="first-use" title="Kimse yok" />
        )
      ) : (
        <DataList
          columns={columns}
          rows={paged.slice}
          getRowId={(item) => item.id}
          loading={items.status === 'loading'}
          skeletonRows={6}
        />
      )}
    </ListPage>
  );
}
