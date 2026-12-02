'use client';

import { Button, Input, cn } from '@skylab-kulubu/skylcn-ui';
import { useState } from 'react';
import { StatusChip } from '@/components/chrome/StatusChip';
import { workspacesApi, type CheckInMeeting, type CheckInResult } from '@/lib/api/workspaces';
import {
  attendanceChipKind,
  attendanceLabel,
  checkInFailure,
  normalizeCheckInCode,
  workspaceTeamName,
} from '@/lib/team-workspace';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

type Sent = { code: string; via: 'code' | 'qr' };

/**
 * Sends a code to core's check-in: the person's open meetings decide which one (no meeting to
 * pick), core's refusal in the person's words, and a choice when the code is open at two.
 */
export function useCheckIn(onDone?: (result: CheckInResult) => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [options, setOptions] = useState<CheckInMeeting[]>([]);
  const [last, setLast] = useState<Sent | null>(null);
  const [result, setResult] = useState<CheckInResult | null>(null);

  async function send(sent: Sent, meetingId?: string) {
    setPending(true);
    setError(null);
    setLast(sent);
    try {
      const answer = await workspacesApi.checkIn({ ...sent, ...(meetingId ? { meetingId } : {}) });
      setOptions([]);
      setResult(answer);
      onDone?.(answer);
    } catch (cause) {
      const failure = checkInFailure(cause);
      setError(failure.message);
      setOptions(failure.options ?? []);
    } finally {
      setPending(false);
    }
  }

  return {
    pending,
    error,
    options,
    result,
    send,
    /** Sends the last code again for the meeting the person picked. */
    pick: (meetingId: string) => (last ? send(last, meetingId) : Promise.resolve()),
    fail: (message: string) => {
      setError(message);
      setOptions([]);
    },
  };
}

/** "Var · 18:04" and the meeting it was for. */
export function CheckInDone({ result }: { result: CheckInResult }) {
  const kind = attendanceChipKind(result.status);
  return (
    <p
      role="status"
      className={cn('text-foreground flex flex-wrap items-center gap-2', TEXT_SECONDARY)}
    >
      {kind ? (
        <StatusChip kind={kind} label={attendanceLabel(result.status, result.markedAt)} />
      ) : null}
      <span>
        {workspaceTeamName(result.meeting.team)} · {result.meeting.title}
        {result.already ? ' · yoklaman zaten vardı' : ''}
      </span>
    </p>
  );
}

/** The code's refusal and, when the code is open at two meetings, a button for each. */
export function CheckInProblem({
  check,
}: {
  check: Pick<ReturnType<typeof useCheckIn>, 'error' | 'options' | 'pick' | 'pending'>;
}) {
  if (!check.error) return null;
  return (
    <div className="flex flex-col gap-2">
      <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
        {check.error}
      </p>
      {check.options.length ? (
        <div className="flex flex-wrap gap-2">
          {check.options.map((option) => (
            <Button
              key={option.id}
              size="sm"
              variant="outline"
              className={BUTTON_TEXT}
              disabled={check.pending}
              onClick={() => void check.pick(option.id)}
            >
              {workspaceTeamName(option.team)} · {option.title}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The one "Yoklama kodu" field: six digits from the screen (a number pad on a phone), sent with
 * "Katıldım". Spaces are left out, so "482 913" reads as typed from the screen.
 */
export function CheckInForm({
  onDone,
  className,
  autoFocus,
}: {
  onDone?: (result: CheckInResult) => void;
  className?: string;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState('');
  const check = useCheckIn((result) => {
    setText('');
    onDone?.(result);
  });

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      {/* The form checks the code itself: "482 913" and "482-913" are both six digits */}
      <form
        noValidate
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const code = normalizeCheckInCode(text);
          if (!code) {
            check.fail('Ekrandaki 6 haneli kodu yaz.');
            return;
          }
          void check.send({ code, via: 'code' });
        }}
      >
        <Input
          aria-label="Yoklama kodu"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          placeholder="6 haneli kod"
          value={text}
          autoFocus={autoFocus}
          onChange={(event) => setText(event.target.value)}
          className="w-36 font-mono tracking-widest placeholder:font-sans placeholder:tracking-normal"
        />
        <Button type="submit" variant="outline" className={BUTTON_TEXT} disabled={check.pending}>
          Katıldım
        </Button>
      </form>
      {check.result && !check.error ? <CheckInDone result={check.result} /> : null}
      <CheckInProblem check={check} />
    </div>
  );
}
