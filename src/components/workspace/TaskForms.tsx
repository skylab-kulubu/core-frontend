'use client';

import { Button, cn } from '@skylab-kulubu/skylcn-ui';
import { useState, type InputHTMLAttributes } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { Switch } from '@/components/chrome/Switch';
import { TextArea } from '@/components/chrome/TextArea';
import { DatePicker } from '@/components/forms/DatePicker';
import { ModuleSelect } from '@/components/workspace/ModuleSelect';
import { useCourseChoices } from '@/components/workspace/use-learning';
import { ScopePicker } from '@/components/workspace/MeetingForms';
import {
  peopleInScope,
  useSubTeamsOf,
  type RosterPerson,
} from '@/components/workspace/team-roster';
import {
  workspacesApi,
  type SubmissionType,
  type Task,
  type WorkspaceSummary,
} from '@/lib/api/workspaces';
import {
  SUBMISSION_TYPE_LABELS,
  TASK_DESCRIPTION_MAX,
  TASK_PEOPLE_MAX,
  TASK_TITLE_MAX,
  extensionDue,
  taskBody,
  taskProblemMessage,
  type TaskForm,
} from '@/lib/team-tasks';
import { isoToIstanbulLocal, shortWhen } from '@/lib/team-workspace';
import { useNotify } from '@/lib/ui/use-notify';
import { useDirtySince } from '@/lib/ui/use-unsaved-changes';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const CHECKBOX = 'accent-skylab-400 size-3.5 shrink-0';
const TYPES: SubmissionType[] = ['file', 'link', 'text', 'none'];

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
    <label className="block space-y-1">
      <FieldLabel>{label}</FieldLabel>
      <Field value={value} onChange={(event) => onChange(event.target.value)} {...props} />
    </label>
  );
}

function Hint({ children }: { children: string }) {
  return <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>{children}</p>;
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="text-destructive text-sm">
      {text}
    </p>
  ) : null;
}

function initialScope(summary: WorkspaceSummary, scope?: readonly string[]): string[] {
  if (scope) return scope.filter((id) => id !== summary.team.id);
  if (summary.can.manage) return [];
  const first = summary.subTeams.find((team) => team.canManage);
  return first ? [first.id] : [];
}

function taskForm(summary: WorkspaceSummary, task?: Task | null): TaskForm {
  return {
    title: task?.title ?? '',
    description: task?.description ?? '',
    dueLocal: task ? isoToIstanbulLocal(task.dueAt) : '',
    closeLocal: task?.closeAt ? isoToIstanbulLocal(task.closeAt) : '',
    submissionType: task?.submissionType ?? 'file',
    maxScore: task?.maxScore ? String(task.maxScore) : '',
    leadersIncluded: task?.leadersIncluded ?? false,
    scope: initialScope(summary, task?.scope),
    named: Boolean(task?.people.length),
    people: task?.people ?? [],
    moduleId: task?.moduleId ?? '',
  };
}

/**
 * The people of the scope chosen, to name some of them (the task is then for them alone). Who is
 * named already shows also outside it or missing from the roster, so nobody is counted unseen.
 */
function PeoplePicker({
  roster,
  scope,
  value,
  onToggle,
}: {
  roster: readonly RosterPerson[];
  scope: readonly string[];
  value: readonly string[];
  onToggle: (person: string, named: boolean) => void;
}) {
  const [query, setQuery] = useState('');
  const listed = roster
    .filter(
      (p) => !scope.length || value.includes(p.id) || p.subTeams.some((id) => scope.includes(id)),
    )
    .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  // core refuses the task while they are named
  for (const id of value) {
    if (!roster.some((p) => p.id === id)) {
      listed.push({ id, name: 'Üye listesinde olmayan kişi', subTeams: [] });
    }
  }
  const q = query.trim().toLocaleLowerCase('tr-TR');
  const shown = listed.filter((p) => !q || p.name.toLocaleLowerCase('tr-TR').includes(q));
  if (!roster.length) {
    return <Hint>Ekibin üye listesi okunamadı; kişi seçilemiyor.</Hint>;
  }
  return (
    <fieldset className="space-y-2">
      <legend className="sr-only">Kişiler</legend>
      <Field
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Kişi ara"
        aria-label="Kişi ara"
      />
      <div className="border-border-subtle max-h-56 space-y-1 overflow-y-auto rounded-md border p-2">
        {shown.map((person) => (
          <label key={person.id} className={cn('flex items-center gap-2', TEXT_SECONDARY)}>
            <input
              type="checkbox"
              className={CHECKBOX}
              checked={value.includes(person.id)}
              onChange={(event) => onToggle(person.id, event.target.checked)}
            />
            {person.name}
          </label>
        ))}
        {shown.length ? null : <Hint>Kimse bulunamadı.</Hint>}
      </div>
      <Hint>{`${value.length} kişi seçildi (en çok ${TASK_PEOPLE_MAX}).`}</Hint>
    </fieldset>
  );
}

/**
 * A task, new or changed (core POST …/tasks, PATCH …/tasks/{id}). A new one is saved as a draft
 * and may be published at once; a draft changes every field; a published one its title,
 * description, due and close (its type, score and people are fixed once people work on it).
 */
export function TaskDrawer({
  open,
  onClose,
  summary,
  roster,
  task,
  onSaved,
  onWritten,
}: {
  open: boolean;
  onClose: () => void;
  summary: WorkspaceSummary;
  roster: readonly RosterPerson[];
  task?: Task | null;
  onSaved: (task: Task) => void;
  /** Something was written though the drawer stays open (a draft saved, its publish refused). */
  onWritten?: () => void;
}) {
  const [form, setForm] = useState<TaskForm>(() => taskForm(summary, task));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<'draft' | 'publish' | null>(null);
  // A new task saved as a draft whose publish was refused: the next save changes that draft
  const [created, setCreated] = useState<Task | null>(null);
  const courses = useCourseChoices(summary.team.id, open);
  const dirty = useDirtySince(open, form);
  const notify = useNotify();
  const published = task?.status === 'published';
  const full = useSubTeamsOf(summary, roster, open && !published);
  // Whoever is outside a narrower scope is not sent; a wider one brings them back
  const people = peopleInScope(full ?? [], form.scope, form.people);

  // Each opening starts from the task as it is then
  const [shownOpen, setShownOpen] = useState(open);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) {
      setForm(taskForm(summary, task));
      setError(null);
      setCreated(null);
    }
  }

  async function save(publish: boolean) {
    const result = taskBody({ ...form, people }, { published, now: new Date() });
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setSaving(publish ? 'publish' : 'draft');
    setError(null);
    const target = task ?? created;
    // Only a change goes: a core without courses knows no module
    const body =
      form.moduleId === (target?.moduleId ?? '')
        ? result.body
        : { ...result.body, moduleId: form.moduleId || null };
    let saved: Task | null = null;
    try {
      saved = target
        ? await workspacesApi.updateTask(summary.team.id, target.id, body)
        : await workspacesApi.createTask(summary.team.id, body);
      if (!target) setCreated(saved);
      if (publish) {
        saved = await workspacesApi.publishTask(summary.team.id, saved.id);
        notify.success('Görev yayımlandı');
      } else {
        notify.success(published ? 'Görev kaydedildi' : 'Taslak kaydedildi');
      }
      onSaved(saved);
    } catch (cause) {
      const message = taskProblemMessage(cause, publish ? 'Yayımlanamadı' : 'Kaydedilemedi');
      // Saved but not published: the draft is there; say why it is not out yet
      setError(saved && publish ? `Taslak kaydedildi ama yayımlanamadı. ${message}` : message);
      if (saved) onWritten?.();
    } finally {
      setSaving(null);
    }
  }

  const set = (change: Partial<TaskForm>) => setForm({ ...form, ...change });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={task ? 'Görevi düzenle' : 'Görev ekle'}
      dirty={dirty}
    >
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save(false);
        }}
      >
        <TextField
          label="Başlık"
          value={form.title}
          onChange={(title) => set({ title })}
          maxLength={TASK_TITLE_MAX}
          required
        />
        <label className="block space-y-1">
          <FieldLabel>Açıklama</FieldLabel>
          <TextArea
            rows={6}
            maxLength={TASK_DESCRIPTION_MAX}
            value={form.description}
            onChange={(event) => set({ description: event.target.value })}
          />
        </label>
        <Hint>**kalın**, *eğik*, - liste ve bağlantı yazılabilir.</Hint>
        <DatePicker
          label="Son tarih"
          value={form.dueLocal}
          onChange={(dueLocal) => set({ dueLocal })}
        />
        <DatePicker
          label="Teslim kapanışı (isteğe bağlı)"
          value={form.closeLocal}
          onChange={(closeLocal) => set({ closeLocal })}
        />
        <Hint>
          Kapanış yoksa son tarihten sonra da teslim alınır, Geç işaretlenir. Kapanıştan sonra
          teslim yok.
        </Hint>
        <ModuleSelect
          courses={courses}
          value={form.moduleId}
          onChange={(moduleId) => set({ moduleId })}
        />
        {published ? (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            Teslim: {SUBMISSION_TYPE_LABELS[form.submissionType]}
            {form.maxScore ? ` · ${form.maxScore} puan` : ' · puansız'}. Yayımlanmış görevde teslim
            türü, puan ve kapsam değişmez.
          </p>
        ) : (
          <>
            <label className="block space-y-1">
              <FieldLabel>Teslim türü</FieldLabel>
              <Select
                value={form.submissionType}
                onChange={(event) => set({ submissionType: event.target.value as SubmissionType })}
              >
                {TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type === 'none' ? 'Yalnız "Tamamladım"' : SUBMISSION_TYPE_LABELS[type]}
                  </option>
                ))}
              </Select>
            </label>
            <TextField
              label="Puan üst sınırı (isteğe bağlı)"
              type="number"
              min={1}
              max={1000}
              value={form.maxScore}
              onChange={(maxScore) => set({ maxScore })}
              placeholder="Puansız"
            />
            <ScopePicker
              summary={summary}
              value={form.scope}
              onChange={(scope) => set({ scope })}
            />
            <Switch
              checked={form.named}
              onChange={(named) => set({ named })}
              label="Yalnız seçtiğim kişiler"
            />
            {form.named ? (
              <PeoplePicker
                roster={full ?? roster}
                scope={form.scope}
                value={people}
                onToggle={(person, named) => {
                  // The names a narrower scope hides stay in the form
                  const others = form.people.filter((id) => id !== person);
                  set({ people: named ? [...others, person] : others });
                }}
              />
            ) : null}
            <Switch
              checked={form.leadersIncluded}
              onChange={(leadersIncluded) => set({ leadersIncluded })}
              label="Liderler de görevi alır"
            />
          </>
        )}
        <Problem text={error} />
        <div className="flex flex-wrap gap-2">
          {published ? (
            <SaveButton pending={saving === 'draft'}>Kaydet</SaveButton>
          ) : (
            <>
              <SaveButton
                type="button"
                pending={saving === 'publish'}
                disabled={saving !== null}
                onClick={() => void save(true)}
              >
                Yayımla
              </SaveButton>
              <Button
                type="submit"
                variant="outline"
                className={BUTTON_TEXT}
                disabled={saving !== null}
              >
                Taslak olarak kaydet
              </Button>
            </>
          )}
        </div>
      </form>
    </Drawer>
  );
}

/**
 * A new due: for everyone who has not submitted (`bulk`, core POST …/extensions) or for one person
 * (PATCH …/assignments/{userId}); `onSave` sends it and says what happened.
 */
export function ExtensionDrawer({
  open,
  onClose,
  task,
  title,
  intro,
  bulk,
  current,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  task: Pick<Task, 'dueAt'>;
  title: string;
  intro: string;
  bulk: boolean;
  /** The person's own due now, the field starts from it. */
  current?: string;
  onSave: (dueAt: string) => Promise<void>;
}) {
  const [local, setLocal] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [shownOpen, setShownOpen] = useState(open);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) {
      setLocal('');
      setError(null);
    }
  }

  async function save() {
    const result = extensionDue(local, task, new Date(), bulk);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(result.dueAt);
    } catch (cause) {
      setError(taskProblemMessage(cause, 'Ek süre verilemedi'));
    } finally {
      setSaving(false);
    }
  }

  const now = new Date();
  return (
    <Drawer open={open} onClose={onClose} title={title}>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>{intro}</p>
        <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
          Görevin son tarihi: {shortWhen(task.dueAt, now)}
          {current && current !== task.dueAt ? ` · şimdiki: ${shortWhen(current, now)}` : ''}
        </p>
        <DatePicker label="Yeni son tarih" value={local} onChange={setLocal} />
        <Problem text={error} />
        <SaveButton pending={saving}>Ek süre ver</SaveButton>
      </form>
    </Drawer>
  );
}
