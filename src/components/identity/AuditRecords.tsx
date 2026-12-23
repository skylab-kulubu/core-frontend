'use client';

import { Button, DataListTitle, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { ProblemError } from '@/lib/api/core';
import type { TeamAuditPage, TeamAuditRecord } from '@/lib/api/identity';
import { coreProblemMessage } from '@/lib/core-problems';
import { auditOutcomeLabel } from '@/lib/group-page';
import { formatApplicantWhen } from '@/lib/tickets-ui';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** A line that must be read whole: it goes on under itself, also inside skylcn-ui's cut title. */
const WHOLE = 'min-w-0 whitespace-normal [overflow-wrap:anywhere]';

const FAILED = 'Denetim kaydı yüklenemedi';

/**
 * Rows of the audit record, newest first, a page at a time: what changed, who made it, how it
 * ended and when. `read` answers a page (a new one starts the list over); `title`,
 * `subject` and `detail` say a row in the words of the page the list is on.
 */
export function AuditRecords({
  read,
  version = 0,
  title,
  subject,
  detail,
  frame,
}: {
  read: (cursor?: string) => Promise<TeamAuditPage>;
  /** Reads the list again when it changes, after a change made on the page. */
  version?: number;
  title: (row: TeamAuditRecord) => string;
  /** What or whom the change was about, on a line of its own. */
  subject: (row: TeamAuditRecord) => string | null;
  detail: (row: TeamAuditRecord) => string;
  /**
   * Draws what goes around the list on a page that holds more than it. With it nothing shows
   * until core has answered, nor where core does not let the reader read or has no record.
   */
  frame?: (list: ReactNode) => ReactNode;
}) {
  const [rows, setRows] = useState<TeamAuditRecord[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  // An answer to a question asked before the last one is left out
  const round = useRef(0);

  const load = useCallback(async () => {
    const mine = ++round.current;
    setLoading(true);
    setMore(false);
    setFailed(null);
    try {
      const page = await read();
      if (mine !== round.current) return;
      setRows(page.items ?? []);
      setNext(page.next ?? null);
      setShown(true);
    } catch (err) {
      if (mine !== round.current) return;
      setRows([]);
      setNext(null);
      setFailed(coreProblemMessage(err, FAILED));
      setShown(!(err instanceof ProblemError && (err.status === 403 || err.status === 404)));
    } finally {
      if (mine === round.current) setLoading(false);
    }
  }, [read]);

  useEffect(() => {
    void load();
  }, [load, version]);

  async function loadMore() {
    if (!next) return;
    const mine = round.current;
    setMore(true);
    setFailed(null);
    try {
      const page = await read(next);
      if (mine !== round.current) return;
      setRows((current) => [...current, ...(page.items ?? [])]);
      setNext(page.next ?? null);
    } catch (err) {
      if (mine === round.current) setFailed(coreProblemMessage(err, FAILED));
    } finally {
      if (mine === round.current) setMore(false);
    }
  }

  const columns: DataListColumn<TeamAuditRecord>[] = [
    {
      id: 'what',
      width: 'minmax(0,1fr)',
      header: 'Değişiklik',
      cell: (row) => (
        <DataListTitle
          title={<span className={WHOLE}>{title(row)}</span>}
          subtitle={
            <span className={`flex flex-col ${WHOLE} ${TEXT_SECONDARY}`}>
              {subject(row) ? (
                <span className="text-secondary-foreground">{subject(row)}</span>
              ) : null}
              <span>
                {/* A phone has no Sonuç column: what did not simply go through is said here */}
                {row.outcome === 'ok' ? null : (
                  <span className="sm:hidden">{auditOutcomeLabel(row.outcome)} · </span>
                )}
                {detail(row)}
              </span>
            </span>
          }
        />
      ),
    },
    {
      id: 'outcome',
      width: '9rem',
      from: 'sm',
      header: 'Sonuç',
      cell: (row) =>
        row.outcome === 'ok' ? (
          <span className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
            {auditOutcomeLabel(row.outcome)}
          </span>
        ) : (
          <StatusChip
            kind={row.outcome === 'pending' ? 'pending' : 'cancelled'}
            label={auditOutcomeLabel(row.outcome)}
          />
        ),
    },
    {
      id: 'when',
      width: '8.5rem',
      align: 'end',
      header: 'Zaman',
      cell: (row) => (
        <span className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
          {formatApplicantWhen(row.occurredAt)}
        </span>
      ),
    },
  ];

  if (frame && !shown) return null;
  const around = frame ?? ((list: ReactNode) => list);
  if (failed && !rows.length) {
    return around(<EmptyState kind="failed" title={failed} onRetry={() => void load()} />);
  }
  if (!loading && !rows.length) return around(<EmptyState kind="first-use" title="Kayıt yok" />);

  return around(
    <div className="flex flex-col gap-3">
      <DataList
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        loading={loading}
        skeletonRows={6}
      />
      {failed ? (
        <p role="alert" className={`text-destructive text-center ${TEXT_SECONDARY}`}>
          {failed}
        </p>
      ) : null}
      {next && !loading ? (
        <div className="flex justify-center">
          <Button
            className={BUTTON_TEXT}
            size="sm"
            variant="outline"
            pending={more}
            onClick={() => void loadMore()}
          >
            Daha eski kayıtlar
          </Button>
        </div>
      ) : null}
    </div>,
  );
}
