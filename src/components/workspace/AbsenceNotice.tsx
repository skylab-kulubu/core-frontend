'use client';

import { Button, Input, cn } from '@skylab-kulubu/skylcn-ui';
import { useId, useState } from 'react';
import { workspacesApi, type Meeting } from '@/lib/api/workspaces';
import { meetingProblemMessage } from '@/lib/team-workspace';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const NOTE_MAX = 200;

/** Whether the person may still say they will not come: in its scope, before it closes, no row. */
export function canSendNotice(meeting: Pick<Meeting, 'status' | 'can' | 'mine'>): boolean {
  return (
    Boolean(meeting.can.self) &&
    (meeting.status === 'scheduled' || meeting.status === 'open') &&
    meeting.mine?.status === 'pending'
  );
}

/**
 * "Katılamayacağım" before a meeting, with a short note (core keeps it 30 days; the status is
 * only Mazeretli), and "Geri al" once sent.
 */
export function AbsenceNotice({
  teamId,
  meeting,
  onChange,
  className,
}: {
  teamId: string;
  meeting: Pick<Meeting, 'id' | 'status' | 'can' | 'mine'>;
  onChange: () => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hintId = useId();
  const notice = meeting.mine?.notice ?? null;
  const editable = meeting.status === 'scheduled' || meeting.status === 'open';

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await action();
      setOpen(false);
      setNote('');
      onChange();
    } catch (cause) {
      setError(meetingProblemMessage(cause, 'Kaydedilemedi'));
    } finally {
      setPending(false);
    }
  }

  const problem = error ? (
    <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
      {error}
    </p>
  ) : null;

  if (notice) {
    return (
      <div className={cn('flex flex-col items-start gap-1', className)}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            Katılamayacağını bildirdin
          </span>
          {editable ? (
            <Button
              size="sm"
              variant="ghost"
              className={BUTTON_TEXT}
              disabled={pending}
              onClick={() => void run(() => workspacesApi.deleteNotice(teamId, meeting.id))}
            >
              Geri al
            </Button>
          ) : null}
        </div>
        {notice.note ? (
          <span className={cn('text-subtle-foreground', TEXT_SECONDARY)}>{notice.note}</span>
        ) : null}
        {problem}
      </div>
    );
  }

  if (!canSendNotice(meeting)) return null;

  if (!open) {
    return (
      <Button
        size="sm"
        variant="ghost"
        className={cn(BUTTON_TEXT, className)}
        onClick={() => setOpen(true)}
      >
        Katılamayacağım
      </Button>
    );
  }

  return (
    <form
      className={cn('flex w-full flex-col gap-2', className)}
      onSubmit={(event) => {
        event.preventDefault();
        void run(() => workspacesApi.putNotice(teamId, meeting.id, note.trim()));
      }}
    >
      <Input
        aria-label="Kısa not"
        placeholder="Kısa not (isteğe bağlı)"
        maxLength={NOTE_MAX}
        aria-describedby={hintId}
        value={note}
        autoFocus
        onChange={(event) => setNote(event.target.value)}
      />
      <p id={hintId} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
        Sağlık bilgisi yazma. Not toplantıdan 30 gün sonra silinir.
      </p>
      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          variant="primary"
          className={BUTTON_TEXT}
          disabled={pending}
        >
          Bildir
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className={BUTTON_TEXT}
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Vazgeç
        </Button>
      </div>
      {problem}
    </form>
  );
}
