'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { useState } from 'react';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { Select } from '@/components/chrome/Select';
import { Switch } from '@/components/chrome/Switch';
import { DatePicker } from '@/components/forms/DatePicker';
import { FormDrawer, LongField, TextField, useSendOnce } from '@/components/workspace/FormDrawer';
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
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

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
  const sendOnce = useSendOnce<PollInput, Poll>();
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={poll ? 'Oylama ayarları' : 'Oylama aç'}
      action={poll ? 'Kaydet' : 'Oylamayı aç'}
      failure={poll ? 'Kaydedilemedi' : 'Oylama açılamadı'}
      problem={pollProblemMessage}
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
  const sendOnce = useSendOnce<PollOptionInput, Poll>();
  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={`${word} ekle`}
      action="Ekle"
      failure="Eklenemedi"
      problem={pollProblemMessage}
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
      problem={pollProblemMessage}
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
      problem={pollProblemMessage}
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
