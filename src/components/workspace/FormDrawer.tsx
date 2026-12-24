'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { TextArea } from '@/components/chrome/TextArea';
import { answerLost } from '@/lib/team-polls';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useDirtySince } from '@/lib/ui/use-unsaved-changes';

export function TextField({
  label,
  value,
  onChange,
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return (
    <label className="block min-w-0 space-y-1">
      <FieldLabel>{label}</FieldLabel>
      <Field value={value} onChange={(event) => onChange(event.target.value)} {...props} />
    </label>
  );
}

export function LongField({
  label,
  value,
  onChange,
  rows = 4,
  maxLength,
  hint,
  count,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  maxLength?: number;
  hint?: string;
  /** How much of its room is used: a longer text stays, and says so. */
  count?: { used: number; max: number };
}) {
  const hintId = useId();
  const over = count !== undefined && count.used > count.max;
  return (
    <div className="space-y-1">
      <label className="block space-y-1">
        <FieldLabel>{label}</FieldLabel>
        <TextArea
          rows={rows}
          maxLength={maxLength}
          aria-invalid={over || undefined}
          aria-describedby={hint || count ? hintId : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {hint || count ? (
        <p
          id={hintId}
          className={cn(
            'text-subtle-foreground flex items-start justify-between gap-3',
            TEXT_SECONDARY,
          )}
        >
          <span>{hint}</span>
          {count ? (
            <span className={cn('tabular-nums', over && 'text-destructive')}>
              {`${count.used}/${count.max}`}
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

/** A drawer with one form in it: what stops it is said over the button that sends it. */
export function FormDrawer<T>({
  open,
  onClose,
  title,
  action,
  initial,
  unsaved = false,
  blocked,
  failure,
  problem,
  onSend,
  onFailed,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  action: string;
  /** What each opening starts from. */
  initial: () => T;
  /** What it starts from was typed elsewhere and is not saved: closing asks. */
  unsaved?: boolean;
  /** What is typed cannot go as it is, and the form shows why. */
  blocked?: (form: T) => boolean;
  failure: string;
  /** What a refusal says, `failure` where nothing better is known. */
  problem: (cause: unknown, failure: string) => string;
  /** Sends it, told what the form opened with; a text it answers is what to correct first. */
  onSend: (form: T, start: T) => Promise<string | void>;
  /** core refused it, or its answer was lost: what is on the page may be old. */
  onFailed: (cause: unknown) => void;
  children: (form: T, setForm: (form: T) => void) => ReactNode;
}) {
  const [form, setForm] = useState<T>(initial);
  const [start, setStart] = useState<T>(form);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = useDirtySince(open, form);

  // Each opening starts afresh (a read meanwhile does not reset typing)
  const [shownOpen, setShownOpen] = useState(open);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) {
      const first = initial();
      setStart(first);
      setForm(first);
      setError(null);
    }
  }

  async function send() {
    if (saving || blocked?.(form)) return;
    setSaving(true);
    setError(null);
    try {
      const correct = await onSend(form, start);
      if (correct) setError(correct);
    } catch (cause) {
      setError(problem(cause, failure));
      onFailed(cause);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer open={open} onClose={onClose} title={title} dirty={dirty || unsaved}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        {children(form, setForm)}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <SaveButton pending={saving} disabled={blocked?.(form)}>
          {action}
        </SaveButton>
      </form>
    </Drawer>
  );
}

type Once<A> = {
  /** What was there before it went. */
  known: readonly string[];
  send: () => Promise<A>;
  /** What core has of it now, told what was there before; null without it. */
  find: (known: readonly string[]) => Promise<A | null>;
};

/**
 * Sends a new record, which core has no key against sending twice for. When the answer is lost,
 * what core has is read, then and before the same goes again, so it is not written twice.
 */
export function useSendOnce<T, A>(): (body: T, once: Once<A>) => Promise<A> {
  // The one whose answer never came
  const lost = useRef<{ body: string; known: readonly string[] } | null>(null);
  return async (sent, { known, send, find }) => {
    const body = JSON.stringify(sent);
    if (lost.current?.body !== body) lost.current = null;
    let answer = lost.current && (await find(lost.current.known));
    if (!answer) {
      try {
        answer = await send();
      } catch (cause) {
        if (!answerLost(cause)) throw cause;
        lost.current ??= { body, known };
        answer = await find(lost.current.known).catch(() => null);
        if (!answer) throw cause;
      }
    }
    lost.current = null;
    return answer;
  };
}
