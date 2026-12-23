'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { Switch } from '@/components/chrome/Switch';
import { TextArea } from '@/components/chrome/TextArea';
import { DatePicker } from '@/components/forms/DatePicker';
import { ScopePicker, initialScope } from '@/components/workspace/MeetingForms';
import { TaskText } from '@/components/workspace/TaskText';
import {
  workspacesApi,
  type Poll,
  type PollInput,
  type PollKind,
  type PollOption,
  type PollOptionInput,
  type WorkspaceSummary,
} from '@/lib/api/workspaces';
import {
  POLL_DESCRIPTION_MAX,
  POLL_KIND_LABELS,
  POLL_OPTION_DESCRIPTION_MAX,
  POLL_OUTCOME_MAX,
  POLL_PRIVACY,
  POLL_TITLE_MAX,
  POLL_WEIGHT_MAX,
  VOTES,
  answerLost,
  newPollBody,
  optionBody,
  pollChanges,
  pollForm,
  pollProblemMessage,
  sameOption,
  samePoll,
} from '@/lib/team-polls';
import { LINK_MAX } from '@/lib/team-tasks';
import { istanbulLocalToIso } from '@/lib/team-workspace';
import { useNotify } from '@/lib/ui/use-notify';
import { useDirtySince } from '@/lib/ui/use-unsaved-changes';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

function TextField({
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

function LongField({
  label,
  value,
  onChange,
  rows = 4,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  maxLength?: number;
}) {
  return (
    <label className="block space-y-1">
      <FieldLabel>{label}</FieldLabel>
      <TextArea
        rows={rows}
        maxLength={maxLength}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

/** A drawer with one form in it: what stops it is said over the button that sends it. */
function FormDrawer<T>({
  open,
  onClose,
  title,
  action,
  initial,
  unsaved = false,
  failure,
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
  failure: string;
  /** Sends it, told what the form opened with; a text it answers is what to correct first. */
  onSend: (form: T, start: T) => Promise<string | void>;
  /** core refused it, or its answer was lost: what is on the page may be old. */
  onFailed: () => void;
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
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const correct = await onSend(form, start);
      if (correct) setError(correct);
    } catch (cause) {
      setError(pollProblemMessage(cause, failure));
      onFailed();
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
        <SaveButton pending={saving}>{action}</SaveButton>
      </form>
    </Drawer>
  );
}

type Once = {
  /** What was there before it went. */
  known: readonly string[];
  send: () => Promise<Poll>;
  /** The poll that has it now, told what was there before; null without one. */
  find: (known: readonly string[]) => Promise<Poll | null>;
};

/**
 * Sends a new poll or option, which core has no key against sending twice for. When the answer is
 * lost, what core has is read, then and before the same goes again, so it is not written twice.
 */
function useSendOnce<T>(): (body: T, once: Once) => Promise<Poll> {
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

/**
 * A new poll, or an open one's settings (core POST …/polls, PATCH …/polls/{id}). Its kind, scope
 * and first options are the new poll's only; a change sends only the fields that changed.
 */
export function PollDrawer({
  open,
  onClose,
  summary,
  poll = null,
  onSaved,
  onFailed,
}: {
  open: boolean;
  onClose: () => void;
  summary: WorkspaceSummary;
  poll?: Poll | null;
  onSaved: (poll: Poll) => void;
  onFailed: () => void;
}) {
  const notify = useNotify();
  const teamId = summary.team.id;
  const sendOnce = useSendOnce<PollInput>();
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={poll ? 'Oylama ayarları' : 'Oylama aç'}
      action={poll ? 'Kaydet' : 'Oylamayı aç'}
      failure={poll ? 'Kaydedilemedi' : 'Oylama açılamadı'}
      initial={() => pollForm(poll, initialScope(summary))}
      onSend={async (form, start) => {
        const result = poll ? pollChanges(form, start, new Date()) : newPollBody(form, new Date());
        if ('error' in result) return result.error;
        if (!poll) {
          const { body } = result;
          const created = await sendOnce(body, {
            known: [],
            send: () => workspacesApi.createPoll(teamId, body),
            find: async () => {
              const polls = await workspacesApi.listPolls(teamId, { status: 'open' });
              return polls.find((row) => samePoll(body, row)) ?? null;
            },
          });
          notify.success('Oylama açıldı');
          onSaved(created);
        } else if (Object.keys(result.body).length) {
          const saved = await workspacesApi.updatePoll(teamId, poll.id, result.body);
          notify.success('Oylama kaydedildi');
          onSaved(saved);
        } else onClose();
      }}
      onFailed={onFailed}
    >
      {(form, setForm) => {
        const ideas = form.kind === 'ideas';
        const voted = Boolean(poll?.voters);
        return (
          <>
            {poll ? null : (
              <label className="block space-y-1">
                <FieldLabel>Tür</FieldLabel>
                <Select
                  value={form.kind}
                  onChange={(event) => {
                    const kind = event.target.value as PollKind;
                    setForm({ ...form, kind, membersMayAdd: kind === 'ideas' });
                  }}
                >
                  {(['ideas', 'single', 'multi'] as const).map((kind) => (
                    <option key={kind} value={kind}>
                      {POLL_KIND_LABELS[kind]}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            <TextField
              label="Başlık"
              value={form.title}
              onChange={(title) => setForm({ ...form, title })}
              maxLength={POLL_TITLE_MAX}
              required
            />
            <LongField
              label="Açıklama"
              value={form.description}
              onChange={(description) => setForm({ ...form, description })}
              rows={3}
              maxLength={POLL_DESCRIPTION_MAX}
            />
            {poll ? null : (
              <LongField
                label={
                  ideas ? 'Fikirler (isteğe bağlı, her satıra bir)' : 'Seçenekler (her satıra bir)'
                }
                value={form.options}
                onChange={(options) => setForm({ ...form, options })}
              />
            )}
            <DatePicker
              label="Kapanış"
              value={form.closesLocal}
              onChange={(closesLocal) => setForm({ ...form, closesLocal })}
            />
            {poll ? null : (
              <ScopePicker
                summary={summary}
                value={form.scope}
                onChange={(scope) => setForm({ ...form, scope })}
              />
            )}
            <Switch
              checked={form.membersMayAdd}
              onChange={(membersMayAdd) => setForm({ ...form, membersMayAdd })}
              label={ideas ? 'Üyeler fikir ekleyebilir' : 'Üyeler seçenek ekleyebilir'}
            />
            <Switch
              checked={form.afterClose}
              onChange={(afterClose) => setForm({ ...form, afterClose })}
              label="Sayılar kapanana kadar gizli"
              hint={voted ? 'Oy verildikten sonra değişmez.' : undefined}
              disabled={voted}
            />
            {ideas ? (
              <fieldset>
                <legend>
                  <FieldLabel>Oyların puanı</FieldLabel>
                </legend>
                <div className="grid grid-cols-3 gap-2">
                  {VOTES.map((vote) => (
                    <TextField
                      key={vote.key}
                      label={vote.label}
                      type="number"
                      min={-POLL_WEIGHT_MAX}
                      max={POLL_WEIGHT_MAX}
                      step={1}
                      value={form.weights[vote.key]}
                      onChange={(weight) =>
                        setForm({ ...form, weights: { ...form.weights, [vote.key]: weight } })
                      }
                    />
                  ))}
                </div>
              </fieldset>
            ) : null}
            {poll ? null : (
              <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>{POLL_PRIVACY}</p>
            )}
          </>
        );
      }}
    </FormDrawer>
  );
}

/** One more idea or choice on an open poll (core POST …/options). */
export function OptionDrawer({
  open,
  onClose,
  teamId,
  poll,
  onAdded,
  onFailed,
}: {
  open: boolean;
  onClose: () => void;
  teamId: string;
  poll: Pick<Poll, 'id' | 'kind' | 'options'>;
  onAdded: () => void;
  onFailed: () => void;
}) {
  const notify = useNotify();
  const word = poll.kind === 'ideas' ? 'Fikir' : 'Seçenek';
  const sendOnce = useSendOnce<PollOptionInput>();
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={`${word} ekle`}
      action="Ekle"
      failure="Eklenemedi"
      initial={() => ({ title: '', description: '', link: '' })}
      onSend={async (form) => {
        const result = optionBody(form);
        if ('error' in result) return result.error;
        const { body } = result;
        await sendOnce(body, {
          known: poll.options.map((option) => option.id),
          send: () => workspacesApi.addPollOption(teamId, poll.id, body),
          find: async (known) => {
            const read = await workspacesApi.getPoll(teamId, poll.id);
            const added = read.options.some(
              (option) => !known.includes(option.id) && sameOption(body, option),
            );
            return added ? read : null;
          },
        });
        notify.success(`${word} eklendi`);
        onAdded();
      }}
      onFailed={onFailed}
    >
      {(form, setForm) => (
        <>
          <TextField
            label="Başlık"
            value={form.title}
            onChange={(title) => setForm({ ...form, title })}
            maxLength={POLL_TITLE_MAX}
            required
          />
          <LongField
            label="Açıklama (isteğe bağlı)"
            value={form.description}
            onChange={(description) => setForm({ ...form, description })}
            maxLength={POLL_OPTION_DESCRIPTION_MAX}
          />
          <TextField
            label="Bağlantı (isteğe bağlı)"
            type="url"
            value={form.link}
            onChange={(link) => setForm({ ...form, link })}
            maxLength={LINK_MAX}
            placeholder="https://"
          />
        </>
      )}
    </FormDrawer>
  );
}

/** A closed poll's option as a draft task (core POST …/to-task): only its due is asked. */
export function OptionTaskDrawer({
  option,
  onClose,
  teamId,
  pollId,
  onMade,
  onFailed,
}: {
  /** The option to turn into a task; none while closed. */
  option: PollOption | null;
  onClose: () => void;
  teamId: string;
  pollId: string;
  onMade: (taskId: string) => void;
  onFailed: () => void;
}) {
  async function make(optionId: string, dueAt: string): Promise<string> {
    try {
      return (await workspacesApi.optionToTask(teamId, pollId, optionId, dueAt)).id;
    } catch (cause) {
      if (!answerLost(cause)) throw cause;
      const read = await workspacesApi.getPoll(teamId, pollId).catch(() => null);
      const made = read?.options.find((row) => row.id === optionId)?.taskId;
      if (!made) throw cause;
      return made;
    }
  }

  return (
    <FormDrawer
      open={option !== null}
      onClose={onClose}
      title="Göreve çevir"
      action="Taslak görev aç"
      failure="Görev açılamadı"
      initial={() => ''}
      onSend={async (local) => {
        const dueAt = istanbulLocalToIso(local);
        if (!dueAt) return 'Son tarihi yaz.';
        if (new Date(dueAt).getTime() <= Date.now()) return 'Son tarih gelecekte olmalı.';
        if (option) onMade(await make(option.id, dueAt));
      }}
      onFailed={onFailed}
    >
      {(local, setLocal) => (
        <>
          <p className="text-foreground font-medium break-words">{option?.title}</p>
          <DatePicker label="Son tarih" value={local} onChange={setLocal} />
        </>
      )}
    </FormDrawer>
  );
}

/** What was decided, written with the close; the question reads it from `onChange`. */
export function OutcomeField({ onChange }: { onChange: (text: string) => void }) {
  const [text, setText] = useState('');
  return (
    <LongField
      label="Karar (isteğe bağlı)"
      value={text}
      onChange={(next) => {
        setText(next);
        onChange(next);
      }}
      maxLength={POLL_OUTCOME_MAX}
    />
  );
}

/**
 * A closed poll's decision, written or corrected. `draft` is one typed for a close that somebody
 * else, or the date, was ahead of: it opens here, not saved yet.
 */
export function OutcomeDrawer({
  open,
  onClose,
  teamId,
  poll,
  draft,
  onSaved,
  onFailed,
}: {
  open: boolean;
  onClose: () => void;
  teamId: string;
  poll: Pick<Poll, 'id' | 'outcome'>;
  draft: string | null;
  onSaved: (poll: Poll) => void;
  onFailed: () => void;
}) {
  const notify = useNotify();
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title="Karar"
      action="Kaydet"
      failure="Kaydedilemedi"
      initial={() => draft ?? poll.outcome}
      unsaved={draft !== null}
      onSend={async (outcome) => {
        const saved = await workspacesApi.updatePoll(teamId, poll.id, { outcome });
        notify.success('Karar kaydedildi');
        onSaved(saved);
      }}
      onFailed={onFailed}
    >
      {(outcome, setOutcome) => (
        <>
          {draft !== null ? (
            <p className={cn('text-foreground', TEXT_SECONDARY)}>
              Oylama bu arada kapandı. Kararın henüz kaydedilmedi.
            </p>
          ) : null}
          {draft !== null && poll.outcome ? (
            <div className="space-y-1">
              <FieldLabel>Kayıtlı karar</FieldLabel>
              <TaskText text={poll.outcome} />
            </div>
          ) : null}
          <LongField
            label="Karar metni"
            value={outcome}
            onChange={setOutcome}
            rows={6}
            maxLength={POLL_OUTCOME_MAX}
          />
        </>
      )}
    </FormDrawer>
  );
}
