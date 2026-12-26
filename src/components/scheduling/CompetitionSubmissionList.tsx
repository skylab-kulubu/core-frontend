'use client';

import { cn, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { StatusChip } from '@/components/chrome/StatusChip';
import { MoreRows } from '@/components/scheduling/CompetitionImportDrawer';
import {
  SUBMISSION_CHIPS,
  contentText,
  versionText,
  type SubmissionRow,
} from '@/lib/competition-submissions';

/** How many rows are drawn at first, and with each "Daha fazla". */
export const LIST_ROWS = 10;

const lineOf = ({ last, out }: SubmissionRow) =>
  [last && versionText(last), last && contentText(last), out].filter(Boolean).join(' · ');

const CHIP: DataListColumn<SubmissionRow> = {
  id: 'status',
  width: '6.25rem',
  align: 'end',
  header: 'Durum',
  cell: ({ last }) => <StatusChip {...SUBMISSION_CHIPS[last?.status ?? 'none']} />,
};

/** Entrants with what became of their last version; a row opens it. */
export function SubmissionList({
  rows,
  title,
  onOpen,
}: {
  rows: SubmissionRow[];
  /** What the Entrants are called. */
  title: string;
  onOpen: (row: SubmissionRow) => void;
}) {
  const [shown, setShown] = useState(LIST_ROWS);
  const columns: DataListColumn<SubmissionRow>[] = [
    {
      id: 'name',
      width: 'minmax(0,1fr)',
      header: title,
      cell: (row) => {
        const line = lineOf(row);
        return (
          <span className="block min-w-0 py-0.5">
            <span className="text-foreground block text-sm break-words">{row.name}</span>
            {line ? (
              <span
                className={cn('text-secondary-foreground block text-xs/4 break-words tabular-nums')}
              >
                {line}
              </span>
            ) : null}
          </span>
        );
      },
    },
    CHIP,
  ];
  return (
    <div className="space-y-2">
      <DataList
        className="max-sm:[&_[role=row]]:gap-2 max-sm:[&_[role=row]]:px-0"
        columns={columns}
        rows={rows.slice(0, shown)}
        getRowId={(row) => row.entrantId}
        onRowSelect={onOpen}
        rowLabel={(row) =>
          `${row.name}: ${SUBMISSION_CHIPS[row.last?.status ?? 'none'].label.toLocaleLowerCase('tr-TR')}`
        }
      />
      <MoreRows
        left={rows.length - shown}
        name="Teslimler"
        onMore={() => setShown((now) => now + LIST_ROWS * 2)}
      />
    </div>
  );
}
