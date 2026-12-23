'use client';

import { DataListTitle, useToast, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { Check, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { DataList } from '@/components/chrome/DataList';
import {
  ListPage,
  SelectionBar,
  selectionColumn,
  useRowSelection,
} from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState } from '@/components/chrome/PageState';
import { StateCard } from '@/components/chrome/StateCard';
import { UNVERIFIED_MARK } from '@/components/identity/use-member-add';
import {
  accessRequestsOff,
  decisionProblem,
  decisionQuestion,
  requestDay,
  requestIsOver,
  requesterName,
  requestName,
  requestTimeLeft,
} from '@/lib/access-requests';
import {
  accessRequestsApi,
  type AccessDecision,
  type AccessRequest,
} from '@/lib/api/access-requests';
import { ASKED_AT_ONCE, askEach, refusedByReason } from '@/lib/ask-each';
import { useCapabilities, useCorrectPendingAccessRequests } from '@/lib/capabilities-context';
import { coreProblemMessage } from '@/lib/core-problems';
import { paginateRows } from '@/lib/list-query';
import { matchesMasked } from '@/lib/masked-address';
import { todayInTurkey } from '@/lib/subject-requests';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useAddressFreeParams } from '@/lib/ui/use-address-free-params';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useListParams } from '@/lib/ui/use-list-params';
import { useNotify } from '@/lib/ui/use-notify';

const TITLE = 'Katılma talepleri';

/** Decisions still running, kept past the page: a second round would ask core for them again. */
let deciding = false;

/** core refused some of the confirmed decisions; the message says whose and why. */
class DecisionsRefused extends Error {}

const DECISIONS = {
  approve: { label: 'Onayla', one: 'Talep onaylandı', many: 'talep onaylandı' },
  deny: { label: 'Reddet', one: 'Talep reddedildi', many: 'talep reddedildi' },
} as const;

/**
 * Katılma talepleri: the waiting requests to join a Team. Whoever may change the Team's members
 * approves or denies them, one by one or chosen together; DK reads them without a button, and
 * nobody decides their own.
 */
export function AccessRequestList() {
  const capabilities = useCapabilities();
  const can = capabilities.status === 'ready' ? (capabilities.data.can ?? {}) : null;
  const canWrite = can?.['group.write'] === true;
  // Only a reader (DK) is listed others' requests they may not decide; for anyone else it is theirs
  const undecidableIsOwn = can !== null && (canWrite || can['group.read'] !== true);
  const correctCount = useCorrectPendingAccessRequests();
  const notify = useNotify();
  const { add: toast } = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const [params, setParams] = useAddressFreeParams(useListParams());
  const [rows, setRows] = useState<AccessRequest[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [off, setOff] = useState(false);
  const [today, setToday] = useState(() => todayInTurkey());
  // Why core did not take the last decision on a row that still waits
  const [kept, setKept] = useState<ReadonlyMap<string, string>>(new Map());
  const [running, setRunning] = useState(false);
  const commands = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setRows(null);
    setKept(new Map());
    setFailed(null);
    try {
      setRows((await accessRequestsApi.pending()) ?? []);
      setOff(false);
      setToday(todayInTurkey());
    } catch (error) {
      setOff(accessRequestsOff(error));
      setFailed(coreProblemMessage(error, 'Katılma talepleri yüklenemedi'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // The menu's count is a hint kept a while; the list is what waits now
  useEffect(() => {
    if (rows) correctCount(rows.filter((row) => row.canDecide).length);
  }, [rows, correctCount]);

  // Leaving halfway would drop the decisions not sent yet: the browser asks first
  useEffect(() => {
    if (!running) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers ask only when returnValue is set
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [running]);

  const shown = useMemo(
    () =>
      (rows ?? []).filter((row) =>
        matchesMasked(params.q, row.requester.email, row.requester.name, row.teamName),
      ),
    [rows, params.q],
  );
  const paged = paginateRows(shown, params.page, params.size);
  const selection = useRowSelection(`${params.q}|${paged.page}|${params.size}`);
  // A chosen row's reason goes with the choice; one decided from its own buttons keeps it
  const { selected } = selection;
  const chosenBefore = useRef(selected);
  useEffect(() => {
    const before = chosenBefore.current;
    chosenBefore.current = selected;
    setKept((current) => {
      const stay = [...current].filter(([id]) => selected.has(id) || !before.has(id));
      return stay.length === current.size ? current : new Map(stay);
    });
  }, [selected]);

  /**
   * Asks, then sends the decisions, a few at once. The ones core refuses stay, named in the
   * question and with the reason on their row, and the question goes on with them. A request that
   * is over meanwhile leaves the list, and a toast says so.
   */
  function ask(asked: readonly AccessRequest[], decision: AccessDecision) {
    if (!asked.length) return;
    if (deciding) {
      toast({ title: 'Önceki kararlar gönderiliyor. Bitince tekrar dene.', type: 'info' });
      return;
    }
    const words = DECISIONS[decision];
    let left = [...asked];
    confirm({
      ...decisionQuestion(left, decision),
      actionLabel: words.label,
      destructive: decision === 'deny',
      onConfirm: async (answered) => {
        deciding = true;
        setRunning(true);
        try {
          const { done, refused } = await askEach(
            left.map((row) => row.id),
            // An approval adds a member, and core takes a Leader's changes one at a time
            decision === 'approve' && !canWrite ? 1 : ASKED_AT_ONCE,
            (id) => accessRequestsApi.decide(id, decision),
            answered,
          );
          const reasons = new Map([...refused].map(([id, error]) => [id, decisionProblem(error)]));
          const over = left.filter((row) => requestIsOver(refused.get(row.id)));
          const gone = [...done, ...over.map((row) => row.id)];
          left = left.filter((row) => !gone.includes(row.id));
          setKept(
            (current) =>
              new Map([
                ...[...current].filter(([id]) => !gone.includes(id)),
                ...left.map((row) => [row.id, reasons.get(row.id)!] as const),
              ]),
          );
          selection.drop(gone);
          setRows((current) => current?.filter((row) => !gone.includes(row.id)) ?? null);
          if (done.length) {
            notify.success(done.length === 1 ? words.one : `${done.length} ${words.many}`);
          }
          if (over.length) {
            toast({
              title: refusedByReason(
                over.map((row) => ({ id: row.id, name: requesterName(row) })),
                reasons,
              ),
              type: 'info',
            });
          }
          if (left.length) {
            throw new DecisionsRefused(
              refusedByReason(
                left.map((row) => ({ id: row.id, name: requesterName(row) })),
                reasons,
              ),
            );
          }
        } finally {
          deciding = false;
          setRunning(false);
        }
      },
      failure: (error) =>
        error instanceof DecisionsRefused ? error.message : decisionProblem(error),
      afterFailure: () => decisionQuestion(left, decision),
      // The row or the bulk bar that asked is gone
      focusAfter: () => commands.current?.querySelector('button'),
    });
  }

  const decidable = paged.slice.filter((row) => row.canDecide);
  const chosen = decidable.filter((row) => selection.selected.has(row.id));

  const columns: DataListColumn<AccessRequest>[] = [
    ...(decidable.length
      ? [
          selectionColumn<AccessRequest>({
            selection,
            pageIds: decidable.map((row) => row.id),
            idOf: (row) => row.id,
            nameOf: requestName,
          }),
        ]
      : []),
    {
      id: 'person',
      width: 'minmax(0,1fr)',
      header: 'Kişi',
      cell: (row) => (
        <DataListTitle
          title={requesterName(row)}
          subtitle={
            <span className="min-w-0">
              {/* A phone has no room for these columns */}
              <span className={`${TEXT_SECONDARY} block break-words md:hidden`}>
                <span className="sm:hidden">{row.teamName} · </span>
                {requestTimeLeft(row.expiresAt, today)}
              </span>
              <span className={`${TEXT_SECONDARY} block break-words`}>
                {row.requester.email}
                {row.requester.ytuLinked ? null : (
                  <span className="text-warning"> · {UNVERIFIED_MARK}</span>
                )}
              </span>
              {row.justification ? (
                <span
                  className={`${TEXT_SECONDARY} text-secondary-foreground block break-words whitespace-pre-line`}
                >
                  {row.justification}
                </span>
              ) : null}
              {kept.has(row.id) ? (
                <span className="text-destructive block text-[13px] break-words">
                  {kept.get(row.id)}
                </span>
              ) : null}
            </span>
          }
        />
      ),
    },
    {
      id: 'team',
      width: '13rem',
      from: 'sm',
      header: 'Ekip',
      cell: (row) => (
        <span className={`text-secondary-foreground ${TEXT_SECONDARY} block break-words`}>
          {row.teamName}
        </span>
      ),
    },
    {
      id: 'created',
      width: '7rem',
      from: 'lg',
      header: 'Tarih',
      cell: (row) => (
        <span className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
          {requestDay(row.createdAt)}
        </span>
      ),
    },
    {
      id: 'left',
      width: '7.5rem',
      from: 'md',
      header: 'Kalan süre',
      cell: (row) => (
        <span className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
          {requestTimeLeft(row.expiresAt, today)}
        </span>
      ),
    },
    ...(shown.some((row) => row.canDecide || undecidableIsOwn)
      ? [
          {
            id: 'decision',
            width: '5.5rem',
            label: 'Karar',
            interactive: true,
            align: 'end' as const,
            cell: (row: AccessRequest) =>
              row.canDecide ? (
                <span className="flex items-center justify-end gap-1">
                  <ActionButton
                    icon={Check}
                    label={`Onayla: ${requestName(row)}`}
                    title="Onayla"
                    onClick={() => ask([row], 'approve')}
                  />
                  <ActionButton
                    icon={X}
                    label={`Reddet: ${requestName(row)}`}
                    title="Reddet"
                    onClick={() => ask([row], 'deny')}
                  />
                </span>
              ) : undecidableIsOwn ? (
                <span className={`text-subtle-foreground ${TEXT_SECONDARY}`}>Kendi talebin</span>
              ) : null,
          },
        ]
      : []),
  ];

  if (off) return <StateCard title="Katılma talepleri kapalı" level={1} />;

  const loading = rows === null && !failed;
  return (
    <ListPage
      title={TITLE}
      commands={
        <div ref={commands} className="contents">
          {chosen.length ? (
            <SelectionBar count={chosen.length} onClear={selection.clear}>
              <Command icon={Check} label="Onayla" onClick={() => ask(chosen, 'approve')} />
              <Command icon={X} label="Reddet" onClick={() => ask(chosen, 'deny')} />
            </SelectionBar>
          ) : (
            <CommandBar label="Talep komutları">
              <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
            </CommandBar>
          )}
        </div>
      }
      toolbar={
        <ListToolbar
          query={params.q}
          onQuery={(q) => setParams({ q })}
          commitDelay={250}
          placeholder="Kişi veya ekip"
          searchLabel="Talep ara"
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
      {failed ? (
        <EmptyState kind="failed" title={failed} onRetry={() => void load()} />
      ) : !loading && shown.length === 0 ? (
        params.q.trim() ? (
          <EmptyState kind="no-results" onClear={() => setParams({ q: '' })} />
        ) : (
          <EmptyState kind="first-use" title="Bekleyen talep yok" />
        )
      ) : (
        <DataList
          columns={columns}
          rows={paged.slice}
          getRowId={(row) => row.id}
          loading={loading}
          skeletonRows={4}
        />
      )}
      {confirmDialog}
    </ListPage>
  );
}
