'use client';

import { DataListTitle, MenuItem, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { Send, Undo2 } from 'lucide-react';
import { DataList } from '@/components/chrome/DataList';
import { ListBody, ListPager, RowMenu } from '@/components/chrome/ListPage';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import type { TeamInvitationsState } from '@/components/identity/group/use-team-invitations';
import { teamInvitationsApi, type TeamInvitation } from '@/lib/api/team-invitations';
import { paginateRows } from '@/lib/list-query';
import { endLabel } from '@/lib/management-terms';
import { matchesMasked } from '@/lib/masked-address';
import {
  invitationMailNote,
  invitationName,
  invitationProblem,
  invitationStatus,
} from '@/lib/team-invitations';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useConfirm } from '@/lib/ui/use-confirm';
import type { ListParams } from '@/lib/ui/use-list-params';
import { useNotify } from '@/lib/ui/use-notify';

/**
 * Üyeler → Davetler: the Team's e-mail invitations, the waiting ones and those finished in the
 * last 90 days. A waiting one's mail can be sent again and the invitation taken back.
 */
export function GroupInvitations({
  invitations,
  reload,
  params,
  setParams,
  focusAfter,
}: {
  invitations: TeamInvitationsState;
  reload: () => Promise<void>;
  params: ListParams;
  setParams: (change: Partial<ListParams>) => void;
  /** Where focus goes once a row's menu is gone with what it did. */
  focusAfter: () => HTMLElement | null | undefined;
}) {
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const read = invitations.status === 'ready' ? invitations.rows : [];
  const rows = read.filter((row) =>
    matchesMasked(params.q, row.email, row.inviterName, invitationStatus(row.status).label),
  );
  const paged = paginateRows(rows, params.page, params.size);

  /** Reads the list again either way: a refusal often means the row is out of date. */
  async function change(work: () => Promise<unknown>, said: string) {
    try {
      await work();
      notify.success(said);
    } finally {
      await reload();
    }
  }

  function askResend(row: TeamInvitation) {
    confirm({
      title: `${invitationName(row)} adresine davet yeniden gönderilsin mi?`,
      description: `Davetin son günü değişmez: ${endLabel(row.expiresAt)}.`,
      actionLabel: 'Yeniden gönder',
      destructive: false,
      onConfirm: () => change(() => teamInvitationsApi.resend(row.id), 'Davet yeniden gönderildi'),
      failure: (error) => invitationProblem(error, 'Davet yeniden gönderilemedi'),
    });
  }

  function askRevoke(row: TeamInvitation) {
    confirm({
      title: `${invitationName(row)} adresine giden davet geri çekilsin mi?`,
      description: 'Kişi bu davetle ekibe katılamaz.',
      actionLabel: 'Geri çek',
      onConfirm: () => change(() => teamInvitationsApi.revoke(row.id), 'Davet geri çekildi'),
      failure: (error) => invitationProblem(error, 'Davet geri çekilemedi'),
      focusAfter,
    });
  }

  const columns: DataListColumn<TeamInvitation>[] = [
    {
      id: 'address',
      width: 'minmax(0,1fr)',
      header: 'Adres',
      cell: (row) => {
        const note = invitationMailNote(row);
        return (
          <DataListTitle
            title={invitationName(row)}
            subtitle={
              <span className="min-w-0">
                {row.inviterName ? (
                  <span className={`${TEXT_SECONDARY} block break-words md:hidden`}>
                    {`Davet eden: ${row.inviterName}`}
                  </span>
                ) : null}
                <span className={`${TEXT_SECONDARY} block sm:hidden`}>
                  {`Son gün: ${endLabel(row.expiresAt)}`}
                </span>
                {note ? (
                  <span
                    className={`${TEXT_SECONDARY} block ${row.mail === 'not_sent' ? 'text-warning' : ''}`}
                  >
                    {note}
                  </span>
                ) : null}
              </span>
            }
          />
        );
      },
    },
    {
      id: 'inviter',
      width: '12rem',
      from: 'md',
      header: 'Davet eden',
      cell: (row) => (
        <span className={`text-secondary-foreground ${TEXT_SECONDARY} block truncate`}>
          {row.inviterName || '—'}
        </span>
      ),
    },
    {
      id: 'last-day',
      width: '7rem',
      from: 'sm',
      header: 'Son gün',
      cell: (row) => (
        <span className={`text-secondary-foreground ${TEXT_SECONDARY}`}>
          {endLabel(row.expiresAt)}
        </span>
      ),
    },
    {
      id: 'status',
      width: '7.5rem',
      header: 'Durum',
      cell: (row) => <StatusChip {...invitationStatus(row.status)} />,
    },
    {
      id: 'actions',
      width: '2.5rem',
      label: 'Eylemler',
      interactive: true,
      align: 'end',
      cell: (row) =>
        row.status === 'pending' ? (
          <RowMenu rowName={invitationName(row)}>
            <MenuItem icon={Send} disabled={!row.canResend} onClick={() => askResend(row)}>
              Yeniden gönder
            </MenuItem>
            <MenuItem icon={Undo2} onClick={() => askRevoke(row)}>
              Geri çek
            </MenuItem>
          </RowMenu>
        ) : null,
    },
  ];

  return (
    <>
      <ListBody label="Davetler">
        {invitations.status === 'failed' ? (
          <EmptyState kind="failed" title={invitations.message} onRetry={() => void reload()} />
        ) : rows.length ? (
          <DataList columns={columns} rows={paged.slice} getRowId={(row) => row.id} />
        ) : params.q.trim() ? (
          <EmptyState kind="no-results" onClear={() => setParams({ q: '' })} />
        ) : (
          <EmptyState kind="first-use" title="Davet yok" />
        )}
      </ListBody>
      <ListPager
        total={rows.length}
        page={paged.page}
        pageSize={params.size}
        onPage={(page) => setParams({ page })}
        onPageSize={(size) => setParams({ size })}
      />
      {confirmDialog}
    </>
  );
}
