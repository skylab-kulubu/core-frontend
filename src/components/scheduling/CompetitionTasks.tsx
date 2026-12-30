'use client';

import { Button, cn } from '@skylab-kulubu/skylcn-ui';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useCallback, useId, useRef, useState, type FormEvent } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { StatusChip } from '@/components/chrome/StatusChip';
import { Switch } from '@/components/chrome/Switch';
import { TextArea } from '@/components/chrome/TextArea';
import { ReadFailure, useReadOf } from '@/components/scheduling/CompetitionAdjustments';
import { MoreRows } from '@/components/scheduling/CompetitionImportDrawer';
import { unanswered, useDrawerSave } from '@/components/scheduling/CompetitionScoring';
import {
  MAX_FLAGS,
  MAX_FLAG_LENGTH,
  MAX_HINTS,
  MAX_HINT_COST,
  MAX_HINT_LENGTH,
  flagsApi,
  type EntrantAttempts,
  type FlagType,
  type Task,
  type TaskHint,
} from '@/lib/api/competition-flags';
import { questionTitle, type Question } from '@/lib/api/competition-questions';
import { formatPoints, type LeaderboardRow } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { when } from '@/lib/competition-scoring';
import {
  flagState,
  flagsText,
  hintDraft,
  readHints,
  rebasedHints,
  type HintDraft,
  type TaskDraft,
} from '@/lib/competition-tasks';
import { coreProblemMessage } from '@/lib/core-problems';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** Why the flags, the hints or what was tried were refused, with the codes said better here. */
export function taskProblem(err: unknown, fallback: string): string {
  if (err instanceof ProblemError) {
    switch (err.code) {
      case 'competes_here':
        return 'Bu yarışmaya katıldığın için bayrakları ve ipuçlarını başka bir yönetici ayarlar.';
      case 'competition_status':
        return 'Yarışma iptal edilmiş; bayraklar ve ipuçları değişmez.';
      case 'flags_not_taken':
        return 'Puanlama yöntemi bu arada değişti; sayfayı yenile.';
      case 'item_not_found':
        return 'Görev bu arada kaldırılmış; sayfayı yenile.';
      case 'hint_opened':
      case 'hint_not_found':
        return 'İpuçları bu arada değişti ya da biri açıldı. Güncel listeye bakıp yeniden kaydet.';
    }
  }
  return coreProblemMessage(err, fallback);
}

/** Why a save failed; one whose answer was lost may be done, and is done again without harm. */
const saveProblem = (err: unknown, what: string) =>
  unanswered(err)
    ? `Yanıt gelmedi; ${what} kaydedilmiş olabilir. Yeniden kaydedebilirsin.`
    : taskProblem(err, `${what} kaydedilemedi`);

const Note = ({ children, tone }: { children: string; tone?: 'warning' }) => (
  <p
    className={cn(
      tone === 'warning' ? 'text-warning' : 'text-secondary-foreground',
      TEXT_SECONDARY,
    )}
  >
    {children}
  </p>
);

/** A task's value and how many wrong flags an Entrant may try, in the task's form. */
export function TaskFields({
  draft,
  onChange,
}: {
  draft: TaskDraft;
  onChange: (change: Partial<TaskDraft>) => void;
}) {
  const noteId = useId();
  const number = (
    field: 'points' | 'initial' | 'minimum' | 'decay' | 'maxAttempts',
    label: string,
    rest: { placeholder?: string; 'aria-describedby'?: string } = {},
  ) => (
    <label className="flex flex-col items-start gap-1">
      <FieldLabel>{label}</FieldLabel>
      <Field
        className="w-28 tabular-nums"
        inputMode="numeric"
        value={draft[field]}
        onChange={(typed) => onChange({ [field]: typed.target.value })}
        {...rest}
      />
    </label>
  );
  return (
    <>
      <label className="block space-y-1">
        <FieldLabel>Değer</FieldLabel>
        <Select
          value={draft.type}
          onChange={(change) => onChange({ type: change.target.value as TaskDraft['type'] })}
        >
          <option value="static">Sabit</option>
          <option value="dynamic">Çözüldükçe düşen</option>
        </Select>
      </label>
      {draft.type === 'static' ? (
        number('points', 'Puan')
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {number('initial', 'Başlangıç puanı')}
            {number('minimum', 'En az puan')}
          </div>
          <label className="block space-y-1">
            <FieldLabel>Düşüş biçimi</FieldLabel>
            <Select
              value={draft.function}
              onChange={(change) =>
                onChange({ function: change.target.value as TaskDraft['function'] })
              }
            >
              <option value="linear">Doğrusal</option>
              <option value="logarithmic">Parabolik (önce yavaş)</option>
            </Select>
          </label>
          {number(
            'decay',
            draft.function === 'linear' ? 'Çözüm başına düşen' : 'Kaç çözümde iner',
            {
              'aria-describedby': `${noteId}-decay`,
            },
          )}
          <p id={`${noteId}-decay`} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            Düşüş ikinci çözümde başlar. Yeni değer, daha önce çözenlere de işler.
          </p>
        </>
      )}
      {number('maxAttempts', 'Yanlış deneme hakkı', {
        placeholder: 'Sınırsız',
        'aria-describedby': `${noteId}-tries`,
      })}
      <p id={`${noteId}-tries`} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
        Takımsa bütün takım için ortak. Boşsa sınırsız.
      </p>
    </>
  );
}

/** Under a task's name: whether it can be solved, and its hints. */
export function TaskState({ task }: { task: Task }) {
  const state = flagState(task);
  return (
    <span className="text-subtle-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs/4">
      {state === 'set' ? (
        <span>
          {task.flags.length > 1 ? `${task.flags.length} bayrak ayarlandı` : 'Bayrak ayarlandı'}
        </span>
      ) : (
        <StatusChip
          kind="pending"
          label={state === 'none' ? 'Bayrak yok' : 'Bayrağı yeniden yaz'}
        />
      )}
      {task.hints.length ? <span>{task.hints.length} ipucu</span> : null}
    </span>
  );
}

/** A task whose flags or hints are open. */
export type TaskTarget = { question: Question; of: 'flags' | 'hints' };

type FlagDraft = { row: number; type: FlagType; flag: string; caseInsensitive: boolean };

const blankFlag = (row: number): FlagDraft => ({
  row,
  type: 'static',
  flag: '',
  caseInsensitive: false,
});

/**
 * A task's flags, typed anew: core tells how many there are and of what type, never the flag. What
 * is typed stays in this form alone, and is gone once it is saved or closed.
 */
export function FlagsDrawer({
  competitionId,
  stageId,
  question,
  task,
  onClose,
  onChanged,
}: {
  competitionId: string;
  stageId: string;
  /** Null: closed. */
  question: Question | null;
  task: Task | null;
  onClose: () => void;
  /** Reads the tasks again. */
  onChanged: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const nextRow = useRef(1);
  const [shown, setShown] = useState<{ question: Question; task: Task } | null>(null);
  const [was, setWas] = useState<Question | null>(null);
  const [flags, setFlags] = useState<FlagDraft[]>([blankFlag(0)]);
  if (question !== was) {
    setWas(question);
    // Closed too: nothing typed outlives its drawer
    setFlags([blankFlag(0)]);
  }
  if (question && task && (question !== shown?.question || task !== shown.task))
    setShown({ question, task });
  const { saving, error, setError, save } = useDrawerSave(question);
  const list = useRef<HTMLDivElement>(null);
  const type = (row: number, change: Partial<FlagDraft>) =>
    setFlags((typed) => typed.map((one) => (one.row === row ? { ...one, ...change } : one)));
  const state = shown ? flagState(shown.task) : 'none';
  const limited = Boolean(shown?.question.config.maxAttempts);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!shown) return;
    const empty = flags.findIndex(({ flag }) => !flag.trim());
    if (empty >= 0) {
      setError(flags.length > 1 ? `${empty + 1}. bayrağı yaz ya da kaldır.` : 'Bayrağı yaz.');
      return;
    }
    // Said, not cut off while it is pasted: a saved flag is never seen again
    const long = flags.findIndex(({ flag }) => [...flag.trim()].length > MAX_FLAG_LENGTH);
    if (long >= 0) {
      setError(
        `${flags.length > 1 ? `${long + 1}. bayrak` : 'Bayrak'} en çok ${MAX_FLAG_LENGTH} karakter olur.`,
      );
      return;
    }
    const { key } = shown.question;
    const done = await save(
      async () => {
        try {
          await flagsApi.setFlags(
            competitionId,
            stageId,
            shown.question.id,
            flags.map(({ type: kind, flag, caseInsensitive }) => ({
              type: kind,
              flag: flag.trim(),
              ...(caseInsensitive ? { caseInsensitive } : {}),
            })),
          );
        } finally {
          await onChanged();
        }
        notify.success(`${key}: bayrak kaydedildi`);
      },
      {
        failed: `${key}: bayrak kaydedilemedi`,
        why: (err) => saveProblem(err, 'bayrak'),
      },
    );
    if (done) onClose();
  }

  return (
    <Drawer
      open={question !== null}
      onClose={onClose}
      title={shown ? `${shown.question.key} bayrağı` : 'Bayrak'}
      dirty={!saving && flags.some(({ flag }) => flag)}
    >
      <form
        className="space-y-4"
        noValidate
        autoComplete="off"
        onSubmit={(sent) => void submit(sent)}
      >
        {shown && state !== 'none' ? (
          <div className="space-y-1">
            <p className="text-foreground text-sm">
              {state === 'set' ? 'Ayarlandı: ' : 'Artık okunamıyor, yeniden yaz: '}
              {flagsText(shown.task.flags)}
            </p>
            <Note>
              Kayıtlı bayrak geri okunmaz. Kaydedince hepsinin yerine buraya yazdıkların geçer.
            </Note>
            <Note tone="warning">
              {`Önceki çözümler ve yanlış denemeler olduğu gibi kalır.${
                limited
                  ? ' Yanlış bayrak yüzünden hakkı bitenler için görevin yanlış deneme hakkını artır.'
                  : ''
              }`}
            </Note>
          </div>
        ) : null}
        <div ref={list} tabIndex={-1} className="space-y-4 outline-hidden">
          {flags.map((one, at) => {
            const nth = flags.length > 1 ? `${at + 1}. bayrak` : 'Bayrak';
            return (
              <fieldset key={one.row} className="space-y-2">
                <legend className="sr-only">{nth}</legend>
                <div className="flex items-end gap-2">
                  <label className="block min-w-0 flex-1 space-y-1">
                    <FieldLabel>{nth}</FieldLabel>
                    <Field
                      className="font-mono"
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder={one.type === 'regex' ? 'SKY\\{[0-9a-f]{8}\\}' : 'SKY{…}'}
                      value={one.flag}
                      onChange={(typed) => type(one.row, { flag: typed.target.value })}
                    />
                  </label>
                  {flags.length > 1 ? (
                    <ActionButton
                      icon={Trash2}
                      label={`${nth}: kaldır`}
                      onClick={() => {
                        setFlags((typed) => typed.filter(({ row }) => row !== one.row));
                        list.current?.focus();
                      }}
                    />
                  ) : null}
                </div>
                <label className="block space-y-1">
                  <FieldLabel>Tür</FieldLabel>
                  <Select
                    value={one.type}
                    onChange={(change) => type(one.row, { type: change.target.value as FlagType })}
                  >
                    <option value="static">Sabit metin</option>
                    <option value="regex">Düzenli ifade (RE2)</option>
                  </Select>
                </label>
                {one.type === 'regex' ? <Note>Denenen metnin tamamı ifadeye uymalı.</Note> : null}
                <Switch
                  checked={one.caseInsensitive}
                  onChange={(caseInsensitive) => type(one.row, { caseInsensitive })}
                  label="Büyük/küçük harf fark etmesin"
                  hint="Kapalıyken sky{a}, SKY{A} yerine geçmez."
                />
                {one.caseInsensitive && /[İı]/.test(one.flag) ? (
                  <Note tone="warning">
                    I ile i aynı sayılır; İ ve ı yalnız kendileriyle eşleşir.
                  </Note>
                ) : null}
              </fieldset>
            );
          })}
        </div>
        {flags.length < MAX_FLAGS ? (
          <div>
            <Button
              type="button"
              className={BUTTON_TEXT}
              size="sm"
              variant="outline"
              onClick={() => {
                const row = nextRow.current++;
                setFlags((typed) => [...typed, blankFlag(row)]);
              }}
            >
              <Plus aria-hidden />
              Başka bayrak ekle
            </Button>
          </div>
        ) : null}
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        <SaveButton focusableWhenDisabled disabled={saving}>
          {saving ? 'Kaydediliyor…' : state === 'none' ? 'Kaydet' : 'Değiştir'}
        </SaveButton>
      </form>
    </Drawer>
  );
}

/** A task's hints in their order; one an Entrant has opened is read, and moved, alone. */
export function HintsDrawer({
  competitionId,
  stageId,
  question,
  task,
  onClose,
  onChanged,
}: {
  competitionId: string;
  stageId: string;
  /** Null: closed. */
  question: Question | null;
  task: Task | null;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const added = useRef(0);
  const [was, setWas] = useState<Question | null>(null);
  const [title, setTitle] = useState('');
  const [base, setBase] = useState<TaskHint[]>([]);
  const [hints, setHints] = useState<HintDraft[]>([]);
  const [start, setStart] = useState('[]');
  const contentOf = (typed: HintDraft[]) =>
    JSON.stringify(typed.map(({ id, cost, text }) => [id, cost, text]));
  const saved = task?.hints ?? [];
  if (question !== was) {
    setWas(question);
    if (question) {
      const drafts = saved.map(hintDraft);
      setTitle(`${question.key} ipuçları`);
      setBase(saved);
      setHints(drafts);
      setStart(contentOf(drafts));
    }
  } else if (question && JSON.stringify(saved) !== JSON.stringify(base)) {
    setHints(rebasedHints(hints, base, saved));
    setBase(saved);
    setStart(contentOf(saved.map(hintDraft)));
  }
  const { saving, error, setError, save } = useDrawerSave(question);
  const list = useRef<HTMLOListElement>(null);
  const type = (row: string, change: Partial<HintDraft>) =>
    setHints((typed) => typed.map((one) => (one.row === row ? { ...one, ...change } : one)));
  const dirty = contentOf(hints) !== start;

  function move(at: number, by: 1 | -1) {
    setHints((typed) => {
      const next = [...typed];
      [next[at], next[at + by]] = [next[at + by], next[at]];
      return next;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!question) return;
    if (!dirty) {
      onClose();
      return;
    }
    const read = readHints(hints, MAX_HINT_COST);
    if ('problem' in read) {
      setError(read.problem);
      return;
    }
    const { key, id } = question;
    const done = await save(
      async () => {
        try {
          await flagsApi.setHints(competitionId, stageId, id, read.hints);
        } finally {
          await onChanged();
        }
        notify.success(`${key}: ipuçları kaydedildi`);
      },
      {
        failed: `${key}: ipuçları kaydedilemedi`,
        why: (err) => saveProblem(err, 'ipuçları'),
      },
    );
    if (done) onClose();
  }

  return (
    <Drawer
      open={question !== null}
      onClose={onClose}
      title={title || 'İpuçları'}
      dirty={!saving && dirty}
    >
      <form className="space-y-4" noValidate onSubmit={(sent) => void submit(sent)}>
        <Note>
          Yarışmacı ipucunu açınca bedeli puanından düşer; puanı yetmezse açamaz. Metni ancak açınca
          görür.
        </Note>
        {hints.length ? (
          <ol ref={list} tabIndex={-1} aria-label="İpuçları" className="space-y-4 outline-hidden">
            {hints.map((one, at) => {
              const nth = `${at + 1}. ipucu`;
              const openedBy = saved.find(({ id }) => id !== undefined && id === one.id)?.openedBy;
              return (
                <li key={one.row} className="space-y-2">
                  <div className="flex items-center gap-1">
                    <span className="text-foreground flex-1 text-sm font-semibold">{nth}</span>
                    {at > 0 ? (
                      <ActionButton
                        icon={ArrowUp}
                        label={`${nth}: yukarı taşı`}
                        onClick={() => move(at, -1)}
                      />
                    ) : null}
                    {at < hints.length - 1 ? (
                      <ActionButton
                        icon={ArrowDown}
                        label={`${nth}: aşağı taşı`}
                        onClick={() => move(at, 1)}
                      />
                    ) : null}
                    {openedBy ? null : (
                      <ActionButton
                        icon={Trash2}
                        label={`${nth}: kaldır`}
                        onClick={() => {
                          setHints((typed) => typed.filter(({ row }) => row !== one.row));
                          list.current?.focus();
                        }}
                      />
                    )}
                  </div>
                  {openedBy ? (
                    <>
                      <p className="text-foreground text-sm break-words whitespace-pre-line">
                        {one.text}
                      </p>
                      <Note>
                        {`Bedeli ${formatPoints(Number(one.cost))} puan. ${openedBy} yarışmacı açtı; değiştirilemez ve kaldırılamaz.`}
                      </Note>
                    </>
                  ) : (
                    <>
                      <label className="block space-y-1">
                        <FieldLabel>Metin</FieldLabel>
                        <TextArea
                          rows={2}
                          maxLength={MAX_HINT_LENGTH}
                          value={one.text}
                          onChange={(typed) => type(one.row, { text: typed.target.value })}
                        />
                      </label>
                      <label className="flex flex-col items-start gap-1">
                        <FieldLabel>Bedel (puan)</FieldLabel>
                        <Field
                          className="w-28 tabular-nums"
                          inputMode="numeric"
                          placeholder="0"
                          value={one.cost}
                          onChange={(typed) => type(one.row, { cost: typed.target.value })}
                        />
                      </label>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Henüz ipucu yok</p>
        )}
        {hints.length < MAX_HINTS ? (
          <div>
            <Button
              type="button"
              className={BUTTON_TEXT}
              size="sm"
              variant="outline"
              onClick={() => {
                const row = ++added.current;
                setHints((typed) => [...typed, { row: `yeni-${row}`, cost: '', text: '' }]);
              }}
            >
              <Plus aria-hidden />
              İpucu ekle
            </Button>
          </div>
        ) : null}
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        <div>
          <SaveButton focusableWhenDisabled disabled={saving}>
            {saving ? 'Kaydediliyor…' : 'Kaydet'}
          </SaveButton>
        </div>
      </form>
    </Drawer>
  );
}

/** How many tries are drawn at first, and with each "Daha fazla". */
const ATTEMPT_ROWS = 50;

/** What an Entrant tried on the tasks: when, and whether it was right; what was typed is not kept. */
export function AttemptsDrawer({
  competitionId,
  stageId,
  row,
  questions,
  onClose,
}: {
  competitionId: string;
  stageId: string;
  /** Theirs in the ranking; null: closed. */
  row: LeaderboardRow | null;
  questions: Question[];
  onClose: () => void;
}) {
  const [shown, setShown] = useState(row);
  const [rows, setRows] = useState(ATTEMPT_ROWS);
  if (row && row !== shown) {
    setShown(row);
    setRows(ATTEMPT_ROWS);
  }
  const id = shown?.entrantId;
  const solves = (itemId: string) =>
    shown?.items?.some((one) => one.itemId === itemId && one.solved) ?? false;
  const load = useCallback(
    () => flagsApi.attempts(competitionId, stageId, id ?? ''),
    [competitionId, stageId, id],
  );
  const tries = useReadOf<EntrantAttempts>(id, load, row !== null, row);
  const taskOf = (itemId: string) => questions.find((one) => one.id === itemId);
  const nameOf = (itemId: string) => taskOf(itemId)?.key ?? 'Bir görev';
  const wrong = (tries.found?.wrong ?? [])
    .filter((one) => one.wrong > 0)
    .sort((a, b) => (taskOf(a.itemId)?.position ?? 0) - (taskOf(b.itemId)?.position ?? 0));
  const attempts = tries.found?.attempts ?? [];
  const usedUp = wrong.some(
    ({ itemId, wrong: count }) => !solves(itemId) && isUsedUp(taskOf(itemId), count),
  );
  return (
    <Drawer
      open={row !== null}
      onClose={onClose}
      title={shown ? `${shown.displayName}: denemeler` : 'Denemeler'}
    >
      <div ref={tries.place} tabIndex={-1} className="space-y-4 outline-hidden">
        {tries.error ? (
          <ReadFailure
            message={taskProblem(tries.error, 'Denemeler yüklenemedi')}
            onRetry={tries.retry}
          />
        ) : tries.found === null ? (
          <PageSkeleton variant="list" />
        ) : (
          <>
            {wrong.length ? (
              <section className="space-y-1">
                <h3 className="text-foreground text-sm font-semibold">Yanlış denemeler</h3>
                <ul aria-label="Yanlış denemeler" className="divide-border-subtle divide-y text-sm">
                  {wrong.map(({ itemId, wrong: count }) => {
                    const task = taskOf(itemId);
                    const limit = task?.config.maxAttempts;
                    return (
                      <li key={itemId} className="flex min-h-10 items-center gap-3 py-1">
                        <span className="text-foreground min-w-0 flex-1 break-words">
                          {task ? questionTitle(task) : 'Bir görev'}
                        </span>
                        {!solves(itemId) && isUsedUp(task, count) ? (
                          <StatusChip kind="passive" label="Hakkı bitti" />
                        ) : null}
                        <span className="text-secondary-foreground shrink-0 tabular-nums">
                          {formatPoints(count)}
                          {limit ? ` / ${formatPoints(limit)}` : ''}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                {usedUp ? (
                  <Note>Yeniden deneyebilmesi için görevin yanlış deneme hakkını artır.</Note>
                ) : null}
              </section>
            ) : null}
            {attempts.length ? (
              <section className="space-y-1">
                <h3 className="text-foreground text-sm font-semibold">Sırayla</h3>
                <div className="space-y-2">
                  <ul aria-label="Denemeler" className="divide-border-subtle divide-y text-sm">
                    {attempts.slice(0, rows).map((one) => (
                      <li key={one.id} className="flex min-h-10 items-center gap-3 py-1">
                        <span className="text-foreground min-w-0 flex-1 break-words">
                          {nameOf(one.itemId)}
                        </span>
                        <StatusChip
                          kind={one.correct ? 'active' : 'passive'}
                          label={one.correct ? 'Doğru' : 'Yanlış'}
                        />
                        <span className="text-subtle-foreground shrink-0 text-xs/4 tabular-nums">
                          {when(one.submittedAt, true)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <MoreRows
                    left={attempts.length - rows}
                    name="Denemeler"
                    onMore={() => setRows((now) => now + ATTEMPT_ROWS)}
                  />
                </div>
              </section>
            ) : (
              <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                {wrong.length
                  ? 'Tek tek denemeler etkinlikten 90 gün sonra silinir; sayıları kalır.'
                  : 'Henüz deneme yok'}
              </p>
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}

const isUsedUp = (task: Question | undefined, wrong: number) =>
  Boolean(task?.config.maxAttempts) && wrong >= (task?.config.maxAttempts ?? 0);
