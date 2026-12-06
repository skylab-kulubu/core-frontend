'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { useCallback, useEffect, useState } from 'react';
import { workspacesApi, type AttendanceChange, type AttendanceLine } from '@/lib/api/workspaces';
import { coreProblemMessage } from '@/lib/core-problems';
import { ATTENDANCE_LABELS, lineName, timeOf } from '@/lib/team-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const BASIS_LABELS: Record<string, string> = {
  leader: 'Lider',
  privileged: 'Yönetim',
};

/** "5 Ara 18:04": the day and the time a mark was changed, in Istanbul. */
function changedAtLabel(iso: string): string {
  const day = new Date(iso).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Europe/Istanbul',
  });
  return `${day} ${timeOf(iso)}`;
}

/**
 * Yoklama değişiklikleri: each mark a manager wrote on the meeting, newest first, with the old
 * and the new status, who changed it and on what basis (core docs/team-workspace.md, managers
 * and Privileged readers). Read when opened; `version` reads it again after the list changed.
 */
export function AttendanceChanges({
  teamId,
  meetingId,
  rows,
  version,
}: {
  teamId: string;
  meetingId: string;
  /** The meeting's lines: the names of the people a change is about and of who changed it. */
  rows: readonly AttendanceLine[];
  /** Changes whenever the list was read again. */
  version: unknown;
}) {
  const [open, setOpen] = useState(false);
  const [changes, setChanges] = useState<AttendanceChange[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const read = useCallback(async () => {
    try {
      setChanges(await workspacesApi.attendanceChanges(teamId, meetingId));
      setError(null);
    } catch (cause) {
      setError(coreProblemMessage(cause, 'Değişiklikler yüklenemedi'));
    }
  }, [teamId, meetingId]);

  useEffect(() => {
    if (open) void read();
  }, [open, read, version]);

  const nameOf = (userId: string | null) => {
    const line = userId ? rows.find((row) => row.userId === userId) : undefined;
    return line ? lineName(line) : null;
  };

  return (
    <section aria-label="Yoklama değişiklikleri" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-foreground text-sm font-semibold">
          Yoklama değişiklikleri
          {changes ? (
            <span className="text-subtle-foreground ml-1 font-normal tabular-nums">
              {changes.length}
            </span>
          ) : null}
        </h2>
        <button
          type="button"
          className="text-skylab-300 text-[13px]/5 hover:underline"
          aria-expanded={open}
          onClick={() => setOpen((shown) => !shown)}
        >
          {open ? 'Gizle' : 'Göster'}
        </button>
      </div>
      {open ? (
        <div className="border-border-subtle rounded-lg border px-3 py-1">
          {error ? (
            <p role="alert" className={cn('text-destructive py-2', TEXT_SECONDARY)}>
              {error}
            </p>
          ) : changes === null ? (
            <p className={cn('text-muted-foreground py-2', TEXT_SECONDARY)}>Yükleniyor…</p>
          ) : changes.length === 0 ? (
            <p className={cn('text-muted-foreground py-2', TEXT_SECONDARY)}>
              Henüz değişiklik yok.
            </p>
          ) : (
            <ul className="divide-border-subtle divide-y">
              {[...changes].reverse().map((change, index) => {
                const who = nameOf(change.userId) ?? 'Silinmiş kullanıcı';
                const by = nameOf(change.changedBy);
                const basis = BASIS_LABELS[change.basis] ?? change.basis;
                return (
                  <li
                    key={`${change.changedAt}-${index}`}
                    className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-center sm:gap-3"
                  >
                    <span className="text-foreground min-w-0 flex-1 truncate text-sm">
                      {who}: {change.oldStatus ? `${ATTENDANCE_LABELS[change.oldStatus]} → ` : ''}
                      {ATTENDANCE_LABELS[change.newStatus]}
                    </span>
                    <span className={cn('text-subtle-foreground shrink-0', TEXT_SECONDARY)}>
                      {[by ? `${by} (${basis})` : basis, changedAtLabel(change.changedAt)].join(
                        ' · ',
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
