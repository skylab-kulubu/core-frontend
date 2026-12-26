'use client';

import { Checkbox, Notice } from '@skylab-kulubu/skylcn-ui';
import { useId, type Ref } from 'react';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { TextArea } from '@/components/chrome/TextArea';
import type { EventMessageDraft, EventMessageGroup } from '@/lib/api/event-messages';
import {
  AUDIENCE_LABELS,
  MESSAGE_BODY_MAX,
  MESSAGE_TITLE_MAX,
  messageLength,
  messageTextFits,
} from '@/lib/event-messages';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="text-secondary-foreground flex items-start gap-2 text-sm">
      <Checkbox className="mt-0.5" checked={checked} onCheckedChange={onChange} />
      {label}
    </label>
  );
}

/** "12/80" beside a field's name; red once past the limit. */
function Counter({ id, length, max }: { id: string; length: number; max: number }) {
  return (
    <span
      id={id}
      className={`${TEXT_SECONDARY} tabular-nums ${length > max ? 'text-destructive' : 'text-muted-foreground'}`}
    >
      {length}/{max}
    </span>
  );
}

/** Writing a message to the Event's Ticket holders. */
export function MessageForm({
  draft,
  onDraft,
  counts,
  sending,
  problem,
  again,
  held,
  notice,
  titleRef,
  onSend,
}: {
  draft: EventMessageDraft;
  onDraft: (draft: EventMessageDraft) => void;
  /** How many Tickets each choice has now; undefined where the list could not be read. */
  counts: Record<EventMessageGroup, number | undefined>;
  sending: boolean;
  problem: string | null;
  /** How many people have this message from its first sending and get it once more. */
  again: number | null;
  /** Nothing can be sent until an earlier message's fate is known. */
  held: boolean;
  /** What is known of that earlier message. */
  notice: string | null;
  titleRef: Ref<HTMLInputElement>;
  onSend: () => void;
}) {
  const id = useId();
  // The waiting list is no choice while nobody waits; one that could not be read stays a choice
  const groups = (Object.keys(AUDIENCE_LABELS) as EventMessageGroup[]).filter(
    (group) => group === 'active' || counts[group] !== 0 || draft.audience.includes(group),
  );
  const ready =
    messageTextFits(draft.title, MESSAGE_TITLE_MAX) &&
    messageTextFits(draft.body, MESSAGE_BODY_MAX) &&
    draft.audience.length > 0 &&
    draft.aboutThisEvent;

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !sending && !held) onSend();
      }}
    >
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={`${id}-title`}>
            <FieldLabel>Başlık</FieldLabel>
          </label>
          <Counter
            id={`${id}-title-count`}
            length={messageLength(draft.title)}
            max={MESSAGE_TITLE_MAX}
          />
        </div>
        <Field
          id={`${id}-title`}
          ref={titleRef}
          aria-describedby={`${id}-title-count`}
          aria-invalid={messageLength(draft.title) > MESSAGE_TITLE_MAX}
          value={draft.title}
          onChange={(event) => onDraft({ ...draft, title: event.target.value })}
        />
      </div>
      <div className="space-y-1">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={`${id}-body`}>
            <FieldLabel>Mesaj</FieldLabel>
          </label>
          <Counter
            id={`${id}-body-count`}
            length={messageLength(draft.body)}
            max={MESSAGE_BODY_MAX}
          />
        </div>
        <TextArea
          id={`${id}-body`}
          rows={5}
          aria-describedby={`${id}-body-count`}
          aria-invalid={messageLength(draft.body) > MESSAGE_BODY_MAX}
          value={draft.body}
          onChange={(event) => onDraft({ ...draft, body: event.target.value })}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1">
          <FieldLabel>Kime</FieldLabel>
        </legend>
        {groups.map((group) => (
          <Check
            key={group}
            label={
              counts[group] === undefined
                ? AUDIENCE_LABELS[group]
                : `${AUDIENCE_LABELS[group]} (${counts[group]} bilet)`
            }
            checked={draft.audience.includes(group)}
            onChange={(checked) =>
              onDraft({
                ...draft,
                audience: checked
                  ? [...draft.audience, group]
                  : draft.audience.filter((chosen) => chosen !== group),
              })
            }
          />
        ))}
      </fieldset>
      <Check
        label="Bu mesaj yalnız bu etkinlikle ilgili, tanıtım içermiyor."
        checked={draft.aboutThisEvent}
        onChange={(aboutThisEvent) => onDraft({ ...draft, aboutThisEvent })}
      />
      <p className={`text-muted-foreground ${TEXT_SECONDARY}`}>
        Uygulamada görünür; e-posta ve telefon bildirimi kişinin tercihine göre gider.
      </p>
      {again ? (
        <Notice tone="warning" title={`${again} kişi bu mesajı almıştı, yeniden alır.`} />
      ) : null}
      {notice ? <Notice tone="warning" title={notice} role="alert" /> : null}
      {problem ? <DrawerProblem>{problem}</DrawerProblem> : null}
      <SaveButton pending={sending} disabled={!ready || sending || held}>
        Gönder
      </SaveButton>
    </form>
  );
}
