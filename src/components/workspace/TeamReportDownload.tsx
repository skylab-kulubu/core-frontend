'use client';

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  MenuGroup,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
} from '@skylab-kulubu/skylcn-ui';
import { ClipboardCheck, Download, UserCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { saveFormat, savedFormat } from '@/components/scheduling/exports/ExportMenu';
import { ProblemError } from '@/lib/api/core';
import type { ExportFormat } from '@/lib/api/exports';
import { workspaceReportApi, type ReportQuery, type TeamExport } from '@/lib/api/workspace-report';
import { coreProblemMessage } from '@/lib/core-problems';
import { BUTTON_TEXT } from '@/lib/ui/type-scale';
import { useNotify } from '@/lib/ui/use-notify';

const UNAVAILABLE = 'Şu an indirilemiyor. Biraz sonra tekrar dene.';

/** "İndir": the board's attendance or tasks as a file, with the board's period and scope. */
export function TeamReportDownload({ teamId, query }: { teamId: string; query: ReportQuery }) {
  const notify = useNotify();
  const [format, setFormat] = useState<ExportFormat>('xlsx');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setFormat(savedFormat()), []);

  async function download(what: TeamExport) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      notify.success('İndirildi', await workspaceReportApi.download(teamId, what, format, query));
    } catch (cause) {
      // core's audit code has words for a message that was not sent; here a file was not made
      setError(
        cause instanceof ProblemError && cause.code === 'audit_unavailable'
          ? UNAVAILABLE
          : coreProblemMessage(cause, 'Dosya hazırlanamadı. Tekrar dene.', {
              403: 'Bu raporu indirmeye yetkin yok.',
              503: UNAVAILABLE,
            }),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      {error ? (
        <p role="alert" className="text-destructive text-[13px]/5">
          {error}
        </p>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button className={BUTTON_TEXT} size="sm" variant="outline" disabled={busy}>
              <Download className="size-4" aria-hidden />
              {busy ? 'Hazırlanıyor…' : 'İndir'}
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="min-w-52">
          <MenuGroup label="Biçim">
            <MenuRadioGroup
              value={format}
              onValueChange={(value) => {
                setFormat(value as ExportFormat);
                saveFormat(value as ExportFormat);
              }}
            >
              <MenuRadioItem value="xlsx">Excel (.xlsx)</MenuRadioItem>
              <MenuRadioItem value="csv">CSV</MenuRadioItem>
            </MenuRadioGroup>
          </MenuGroup>
          <MenuSeparator />
          <MenuItem icon={UserCheck} onClick={() => void download('attendance')}>
            Yoklama
          </MenuItem>
          <MenuItem icon={ClipboardCheck} onClick={() => void download('tasks')}>
            Görevler
          </MenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
