'use client';

import { Button } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useState } from 'react';
import { StatusChip } from '@/components/chrome/StatusChip';
import type { EventMessage } from '@/lib/api/event-messages';
import { audienceLine, MESSAGE_STATUS, messageReach } from '@/lib/event-messages';
import { formatApplicantWhen } from '@/lib/tickets-ui';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** Whole seconds left to take the message back, by core's clock; 0 once they are over. */
function secondsLeft(message: EventMessage, now: number): number {
  if (message.status !== 'queued') return 0;
  return Math.max(0, Math.ceil((Date.parse(message.sendsAt) - now) / 1000));
}

function MessageRow({
  message,
  clockOffset,
  focusUndo,
  onUndo,
  onRewrite,
}: {
  message: EventMessage;
  clockOffset: number;
  focusUndo: boolean;
  onUndo?: (message: EventMessage) => Promise<void>;
  onRewrite?: (message: EventMessage) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [undoing, setUndoing] = useState(false);
  const left = onUndo ? secondsLeft(message, now + clockOffset) : 0;
  const counting = left > 0;
  useEffect(() => {
    if (!counting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [counting]);

  const reach = messageReach(message);
  const { label, kind } = MESSAGE_STATUS[message.status];
  const rewrite = onRewrite && (message.status === 'failed' || message.status === 'cancelled');
  return (
    <li className="space-y-1.5 py-3 first:pt-0">
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 text-sm font-medium break-words">{message.title}</h3>
        <StatusChip kind={kind} label={label} className="shrink-0" />
      </div>
      <p className="text-secondary-foreground text-sm break-words whitespace-pre-line">
        {message.body}
      </p>
      <p className={`text-muted-foreground ${TEXT_SECONDARY}`}>
        {[
          formatApplicantWhen(message.sentAt ?? message.createdAt),
          message.createdBy?.name,
          audienceLine(message.audience),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {reach ? <p className={`text-muted-foreground ${TEXT_SECONDARY}`}>{reach}</p> : null}
      {counting ? (
        <Button
          size="sm"
          className={BUTTON_TEXT}
          pending={undoing}
          // The row a message was just sent to: its way back is the next thing to reach
          autoFocus={focusUndo}
          onClick={async () => {
            setUndoing(true);
            try {
              await onUndo?.(message);
            } finally {
              setUndoing(false);
            }
          }}
        >
          Geri al
          {/* Not part of the name: a screen reader would read it again every second */}
          <span aria-hidden className="tabular-nums">
            ({left} sn)
          </span>
        </Button>
      ) : null}
      {rewrite ? (
        <Button size="sm" className={BUTTON_TEXT} onClick={() => onRewrite(message)}>
          Yeniden yaz
        </Button>
      ) : null}
    </li>
  );
}

/** The Event's messages, newest first: each one's state, whom it reached, and its way back. */
export function MessageLog({
  messages,
  clockOffset,
  justSent,
  onUndo,
  onRewrite,
}: {
  messages: readonly EventMessage[];
  /** What to add to this device's clock to read core's. */
  clockOffset: number;
  /** The message sent from this drawer now. */
  justSent: string | null;
  /** Taking back; not given to who only reads. */
  onUndo?: (message: EventMessage) => Promise<void>;
  /** Writes a failed or taken back message again; not given where none can be written. */
  onRewrite?: (message: EventMessage) => void;
}) {
  return (
    <ul className="divide-border-subtle divide-y">
      {messages.map((message) => (
        <MessageRow
          key={message.id}
          message={message}
          clockOffset={clockOffset}
          focusUndo={message.id === justSent}
          onUndo={onUndo}
          onRewrite={onRewrite}
        />
      ))}
    </ul>
  );
}
