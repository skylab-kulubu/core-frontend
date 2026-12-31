'use client';

import { MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import {
  Check,
  CircleDashed,
  Flag,
  Lightbulb,
  Minus,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { ReadFailure, type Read } from '@/components/scheduling/CompetitionAdjustments';
import {
  REASON_REQUIRED,
  ReasonField,
  asksReason,
  scoringProblem,
  useDrawerSave,
} from '@/components/scheduling/CompetitionScoring';
import { StageItems } from '@/components/scheduling/CompetitionStageItems';
import {
  FlagsDrawer,
  HintsDrawer,
  TaskFields,
  TaskState,
  taskProblem,
  type TaskTarget,
} from '@/components/scheduling/CompetitionTasks';
import type { Task } from '@/lib/api/competition-flags';
import {
  changesParts,
  isFlagged,
  itemWords,
  methodOf,
  methodsOf,
  misfits,
  questionTitle,
  questionsApi,
  subtasksOf,
  sumOf,
  type Question,
  type QuestionInput,
  type QuestionResult,
  type Stage,
  type Strategy,
  type Worth,
  worthOf,
} from '@/lib/api/competition-questions';
import {
  formatPoints,
  parsePoints,
  pointsProblem,
  pointsText,
  type Competition,
  type CompetitionEntry,
  type QuestionScore,
} from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { clockText, partsText, scoringSummary, worthText } from '@/lib/competition-scoring';
import {
  dropText,
  flagState,
  readTask,
  sameTask,
  taskDraft,
  taskPoints,
  taskValueOf,
  type TaskDraft,
} from '@/lib/competition-tasks';
import { coreProblemMessage } from '@/lib/core-problems';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** What an Entrant did on a question, in a sentence. */
function resultText(result: QuestionResult, flagged: boolean): string {
  const { key, solved, attempts, points, subtasks, minute, penaltyTime } = result;
  // A wrong flag is not among a task's submissions: their number says nothing
  if (flagged)
    return solved ? `${key}: çözüldü, ${formatPoints(points)} puan` : `${key}: çözülmedi`;
  if (!attempts) return `${key}: deneme yok`;
  if (subtasks) {
    const parts = subtasks.length > 1 ? ` (${partsText(subtasks)})` : '';
    return `${key}: ${solved ? 'tam puan, ' : ''}${formatPoints(points)} puan${parts}, ${attempts} deneme`;
  }
  if (!solved) return `${key}: çözülmedi, ${attempts} deneme`;
  return [
    `${key}: çözüldü`,
    `${attempts} deneme`,
    minute === undefined ? '' : `${minute}. dakika`,
    penaltyTime === undefined
      ? `${formatPoints(points)} puan`
      : `ceza ${formatPoints(penaltyTime)} dk`,
  ]
    .filter(Boolean)
    .join(', ');
}

const toneOf = ({ solved, attempts, points }: QuestionResult) =>
  solved
    ? 'border-success/40 bg-success/10 text-success'
    : points
      ? 'border-warning/40 bg-warning/10 text-warning'
      : attempts
        ? 'border-destructive/40 bg-destructive/10 text-destructive'
        : 'border-border-subtle text-subtle-foreground';

function ResultIcon({ result: { solved, attempts, points } }: { result: QuestionResult }) {
  const Icon = solved ? Check : points ? CircleDashed : attempts ? X : Minus;
  return <Icon aria-hidden className="size-3.5 shrink-0" />;
}

/**
 * An Entrant's result on each question: cells of one width, so they stand under each other row
 * after row and go on to another line where they do not fit. A task's key is a word, not a letter:
 * its cell is as wide as that.
 */
export function QuestionCells({
  items = [],
  flagged = false,
}: Pick<QuestionScore, 'items'> & {
  /** They are tasks solved by their flag. */
  flagged?: boolean;
}) {
  return items.length ? (
    <ul
      aria-label={flagged ? 'Görev sonuçları' : 'Soru sonuçları'}
      className="flex flex-wrap gap-1 py-0.5"
    >
      {items.map((result) => {
        const text = resultText(result, flagged);
        return (
          <li
            key={result.itemId}
            title={text}
            className={cn(
              flagged ? 'max-w-full min-w-[4.5rem]' : 'w-[4.5rem]',
              'rounded-md border px-1.5 py-1',
              toneOf(result),
            )}
          >
            <span className="sr-only">{text}</span>
            <span aria-hidden className="flex items-center justify-between gap-1 text-xs/4">
              <span className="truncate font-semibold">{result.key}</span>
              <ResultIcon result={result} />
            </span>
            {flagged ? null : (
              <span
                aria-hidden
                className="text-secondary-foreground block text-xs/4 whitespace-nowrap tabular-nums"
              >
                {result.attempts ? `${result.attempts} deneme` : ' '}
              </span>
            )}
            <span
              aria-hidden
              className="text-secondary-foreground block truncate text-xs/4 whitespace-nowrap tabular-nums"
            >
              {result.solved || result.points
                ? result.penaltyTime === undefined
                  ? `${formatPoints(result.points)} puan`
                  : `${formatPoints(result.penaltyTime)} dk`
                : ' '}
            </span>
          </li>
        );
      })}
    </ul>
  ) : null;
}

/** The same on a phone: the questions tried alone, each with its number of attempts. */
export function QuestionChips({
  items = [],
  flagged = false,
  className,
}: Pick<QuestionScore, 'items'> & { flagged?: boolean; className?: string }) {
  const tried = items.filter(({ attempts, solved }) => (flagged ? solved : attempts));
  return tried.length ? (
    <ul
      aria-label={flagged ? 'Görev sonuçları' : 'Soru sonuçları'}
      className={cn('flex flex-wrap gap-1 pt-1', className)}
    >
      {tried.map((result) => (
        <li
          key={result.itemId}
          className={cn(
            'flex max-w-full items-center gap-0.5 rounded border px-1 text-xs/4 tabular-nums',
            toneOf(result),
          )}
        >
          <span className="sr-only">{resultText(result, flagged)}</span>
          <span aria-hidden className="min-w-0 truncate font-semibold">
            {result.key}
          </span>
          <ResultIcon result={result} />
          {/* Where parts are worth points, those say more than the attempts */}
          <span aria-hidden>
            {result.subtasks || flagged ? formatPoints(result.points) : result.attempts}
          </span>
        </li>
      ))}
    </ul>
  ) : null;
}

/** Under a score: its penalty time, by a rule that has one. */
export const PenaltyTime = ({
  penaltyTime,
  penaltySeconds,
}: Pick<QuestionScore, 'penaltyTime' | 'penaltySeconds'>) =>
  penaltyTime === undefined && penaltySeconds === undefined ? null : (
    <span className="text-subtle-foreground text-right text-xs/4 tabular-nums">
      ceza süresi{' '}
      {penaltyTime === undefined
        ? clockText(penaltySeconds ?? 0)
        : `${formatPoints(penaltyTime)}\u00a0dk`}
    </span>
  );

/** The key of the next question: the first letter none has. */
function nextKey(questions: Question[]): string {
  const taken = new Set(
    questions.filter((one) => !one.archivedAt).map((one) => one.key.toUpperCase()),
  );
  return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((letter) => !taken.has(letter)) ?? '';
}

/** A new question, or `question` as it is. */
type QuestionTarget = { question: Question | null };

type Draft = { key: string; name: string; worth: string; task: TaskDraft; reason: string };

/** What a question is worth as it is typed: "2,5", or its parts "10 30 60". */
const typedWorth = ({ points, subtasks }: Question['config']) =>
  subtasks?.map(pointsText).join(' ') ?? pointsText(points ?? null);

const MAX_PARTS = 50;

/** The typed worth as core takes it, `{}` for none, or what is wrong with it. */
function readWorth(
  text: string,
  kind: Worth,
): { config: Question['config'] } | { problem: string } {
  if (!kind || !text.trim()) return { config: {} };
  if (kind === 'points') {
    const points = parsePoints(text);
    if (points === null) return { problem: pointsProblem(text) };
    return points > 0 ? { config: { points } } : { problem: 'Puan sıfırdan büyük olmalı.' };
  }
  // "10 30 60", and "10, 30, 60" or "10 + 30 + 60" too
  const parts = text.split(/[\s;+]+|,\s+/).filter(Boolean);
  const subtasks = parts.map((part) => parsePoints(part.replace(/,$/, '')));
  if (subtasks.length > MAX_PARTS) return { problem: `En çok ${MAX_PARTS} alt görev olabilir.` };
  return subtasks.length &&
    subtasks.every((one) => one !== null && one > 0 && /^\d+(\.\d{1,2})?$/.test(String(one)))
    ? { config: { subtasks: subtasks as number[] } }
    : {
        problem:
          'Alt görev puanlarını boşlukla ayır: 10 30 60. Her biri sıfırdan büyük, en çok iki ondalıklı olur.',
      };
}

const draftOf = (target: QuestionTarget | null, questions: Question[], stage: Stage): Draft => ({
  // A task is named by its kind, "web-1": there is no next one
  key: target?.question?.key ?? (isFlagged(stage) ? '' : nextKey(questions)),
  name: target?.question?.name ?? '',
  worth: target?.question ? typedWorth(target.question.config) : '',
  task: taskDraft(target?.question?.config ?? {}, stage.config),
  reason: '',
});

/** A question's key, name and points. A new one saved leaves the drawer open for the next. */
function QuestionDrawer({
  competition,
  stage,
  kind,
  target,
  questions,
  ledger,
  asks,
  onClose,
  onChanged,
}: {
  competition: Competition;
  stage: Stage;
  /** What a question is worth by the Stage's rule. */
  kind: Worth;
  /** Null: closed. */
  target: QuestionTarget | null;
  questions: Question[];
  /** What is written to the competition; null while it is not read. */
  ledger: CompetitionEntry[] | null;
  /** Whether a change of the points needs its reason. */
  asks: boolean;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const [shown, setShown] = useState<QuestionTarget | null>(null);
  const [draft, setDraft] = useState<Draft>(() => draftOf(null, [], stage));
  if (target && target !== shown) {
    setShown(target);
    setDraft(draftOf(target, questions, stage));
  }
  const words = itemWords(isFlagged(stage));
  const { saving, error, setError, save } = useDrawerSave(target);
  const name = useRef<HTMLDivElement>(null);
  const question = shown?.question ?? null;
  const [confirm, dialog] = useConfirm();
  const worth = kind === 'task' ? readTask(draft.task, stage.config) : readWorth(draft.worth, kind);
  const noteId = useId();
  // The settings the panel does not show stay as they are
  const {
    points: _points,
    subtasks: _subtasks,
    value: _value,
    maxAttempts: _maxAttempts,
    ...hidden
  } = question?.config ?? {};
  const config = { ...hidden, ...('config' in worth ? worth.config : {}) };
  const rescored =
    question !== null &&
    Boolean(kind) &&
    'config' in worth &&
    (kind === 'task'
      ? !sameTask(worth.config, question.config, stage.config)
      : typedWorth(worth.config) !== typedWorth(question.config));
  // Submissions keep what they got from each part by its place in the list
  const placed =
    kind === 'subtasks' &&
    question !== null &&
    (ledger === null ||
      ledger.some(
        (entry) => entry.itemId === question.id && !entry.revokedAt && entry.subtasks?.length,
      ));
  const misread = placed && rescored && changesParts(subtasksOf(question), subtasksOf({ config }));
  const start = draftOf(shown, questions, stage);
  const dirty =
    (question !== null && draft.key !== start.key) ||
    draft.name !== start.name ||
    draft.worth !== start.worth ||
    JSON.stringify(draft.task) !== JSON.stringify(start.task);
  const type = (change: Partial<Draft>) => setDraft((typed) => ({ ...typed, ...change }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const key = draft.key.trim();
    if (!key) {
      setError('Kod yaz.');
      return;
    }
    if ('problem' in worth) {
      setError(worth.problem);
      return;
    }
    if (rescored && asks && !draft.reason.trim()) {
      setError(REASON_REQUIRED);
      return;
    }
    if (misread) {
      setError(null);
      confirm({
        title: 'Alt görev listesi değişsin mi?',
        description: `Yazılmış puanlar aynen kalır; alt görevi tam yapan da eski puanında kalır. 2. alt görevden alınan puan yeni listenin 2. alt görevine sayılır; onun puanını aşan ya da listede yeri kalmayan sayılmaz. Eski liste: ${partsText(subtasksOf(question))}. Yeni liste: ${partsText(subtasksOf({ config }))}.`,
        actionLabel: 'Yine de kaydet',
        focusAfter: () => name.current?.querySelector('input'),
        onConfirm: () => {
          void store(key);
        },
      });
      return;
    }
    void store(key);
  }

  async function store(key: string) {
    const body: QuestionInput = question
      ? {
          ...(key !== question.key ? { key } : {}),
          ...(draft.name.trim() !== question.name ? { name: draft.name.trim() } : {}),
          ...(rescored ? { config } : {}),
          ...(rescored && draft.reason.trim() ? { reason: draft.reason.trim() } : {}),
        }
      : { key, name: draft.name.trim(), ...(Object.keys(config).length ? { config } : {}) };
    if (question && !Object.keys(body).length) {
      onClose();
      return;
    }
    const done = await save(
      async () => {
        try {
          if (question) await questionsApi.update(competition.id, stage.id, question.id, body);
          else await questionsApi.create(competition.id, stage.id, body);
        } finally {
          await onChanged();
        }
        notify.success(question ? `${words.one} kaydedildi` : `${key} ${words.of} eklendi`);
      },
      {
        failed: `${key} ${words.of} kaydedilemedi`,
        why: (err) => scoringProblem(err, `${words.one} kaydedilemedi`),
      },
    );
    if (!done) return;
    if (question) {
      onClose();
      return;
    }
    // The next one: its key by those there are now, this one with them
    setDraft({
      key: isFlagged(stage) ? '' : nextKey([...questions, { key } as Question]),
      name: '',
      worth: draft.worth,
      task: draft.task,
      reason: '',
    });
    name.current?.querySelector('input')?.focus();
  }

  return (
    <Drawer
      open={target !== null}
      onClose={onClose}
      title={question ? `${question.key} ${words.of}` : `${words.one} ekle`}
      dirty={!saving && (question ? dirty : Boolean(draft.name.trim()))}
    >
      <form className="space-y-3" noValidate onSubmit={submit}>
        <label className="flex flex-col items-start gap-1">
          <FieldLabel>Kod</FieldLabel>
          <Field
            className="w-24"
            maxLength={32}
            autoCapitalize={isFlagged(stage) ? 'none' : 'characters'}
            placeholder={isFlagged(stage) ? 'web-1' : undefined}
            value={draft.key}
            onChange={(typed) => type({ key: typed.target.value })}
          />
        </label>
        <div ref={name}>
          <label className="block space-y-1">
            <FieldLabel>Ad</FieldLabel>
            <Field
              maxLength={200}
              value={draft.name}
              onChange={(typed) => type({ name: typed.target.value })}
            />
          </label>
        </div>
        {kind === 'subtasks' ? (
          <div className="space-y-1">
            <label className="block space-y-1">
              <FieldLabel>Alt görevlerin puanları</FieldLabel>
              <Field
                className="tabular-nums"
                placeholder="100"
                aria-describedby={noteId}
                value={draft.worth}
                onChange={(typed) => type({ worth: typed.target.value })}
              />
            </label>
            <div id={noteId} className={cn('text-subtle-foreground space-y-1', TEXT_SECONDARY)}>
              <p>
                {'config' in worth && worth.config.subtasks
                  ? `${worth.config.subtasks.length} alt görev, toplam ${formatPoints(sumOf(worth.config.subtasks))} puan.`
                  : 'Boşlukla ayır: 10 30 60. Boşsa soru tek parça ve 100 puandır.'}
              </p>
              {placed && (misread || !rescored) ? (
                <p className="text-warning">
                  Puanlar listedeki sıraya göre okunur. Yeni alt görevi sona ekle, sırayı
                  değiştirme.
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
        {kind === 'points' ? (
          <label className="flex flex-col items-start gap-1">
            <FieldLabel>Puan</FieldLabel>
            <Field
              className="w-32 tabular-nums"
              inputMode="decimal"
              placeholder="1"
              value={draft.worth}
              onChange={(typed) => type({ worth: typed.target.value })}
            />
          </label>
        ) : null}
        {kind === 'task' ? (
          <TaskFields
            draft={draft.task}
            onChange={(change) => type({ task: { ...draft.task, ...change } })}
          />
        ) : null}
        {rescored && asks ? (
          <ReasonField value={draft.reason} onChange={(reason) => type({ reason })} />
        ) : null}
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        <SaveButton focusableWhenDisabled disabled={saving}>
          {saving ? 'Kaydediliyor…' : question ? 'Kaydet' : 'Ekle'}
        </SaveButton>
      </form>
      {dialog}
    </Drawer>
  );
}

/**
 * The questions of a competition scored by them, in their order: added, edited, moved, taken out
 * of the scoring and brought back; of tasks their flags and hints too. Who only reads the
 * competition reads the list.
 */
export function CompetitionQuestions({
  competition,
  stage,
  strategies,
  questions,
  tasks,
  ledger,
  editable,
  onScoring,
  onChanged,
}: {
  competition: Competition;
  stage: Stage;
  strategies: Strategy[];
  questions: Read<Question[]>;
  /** Their flags and hints; nothing where core has none, or does not tell the reader. */
  tasks: Read<Task[] | null>;
  /** What is written to the competition; null while it is not read. */
  ledger: CompetitionEntry[] | null;
  editable: boolean;
  /** Opens the settings of the scoring; absent while core's methods are not read. */
  onScoring?: () => void;
  /** Reads the ranking and the competition again. */
  onChanged: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const [target, setTarget] = useState<QuestionTarget | null>(null);
  const [task, setTask] = useState<TaskTarget | null>(null);
  const [error, setError] = useState<string | null>(null);
  const moving = useRef(false);
  const reason = useRef('');
  const all = questions.found ?? [];
  const asks = asksReason(competition, ledger);
  const kind = worthOf(methodOf(methodsOf(strategies), stage));
  const flagged = isFlagged(stage);
  const words = itemWords(flagged);
  const taskOf = (question: Question) =>
    tasks.found?.find((one) => one.itemId === question.id) ?? null;
  // None is left once core tells the reader no more of them, nor opens by itself when it does again
  if (task && !taskOf(task.question)) setTask(null);
  const changed = () => Promise.all([questions.read(), onChanged()]);

  async function move(question: Question, to: Question) {
    if (moving.current) return;
    moving.current = true;
    setError(null);
    try {
      await questionsApi.update(competition.id, stage.id, question.id, { position: to.position });
    } catch (err) {
      setError(`${question.key} ${words.of}: ${scoringProblem(err, 'sırası değiştirilemedi')}`);
    } finally {
      await changed();
      moving.current = false;
    }
  }

  /** Takes a question out of the scoring, or back into it. */
  function askArchived(question: Question, out: boolean) {
    // Points from before a rule that does not take them: core brings it back without them alone
    const clears = !out && misfits(question, kind);
    reason.current = '';
    setError(null);
    confirm({
      title: `${question.key} ${words.of} ${out ? 'kaldırılsın mı' : 'geri getirilsin mi'}?`,
      description: out
        ? flagged
          ? 'Çözümleri ve açılan ipuçlarının bedeli silinmez ama sayılmaz. "Kaldırılan görevler"den geri getirebilirsin.'
          : 'Gönderimleri silinmez ama sayılmaz. "Kaldırılan sorular"dan geri getirebilirsin.'
        : `${flagged ? 'Çözümleri ve açılan ipuçlarının bedeli' : 'Gönderimleri'} yeniden sayılır.${
            clears ? ` Eski puanı (${worthText(question.config)}) bu kurala uymuyor; silinir.` : ''
          }`,
      content: asks ? (
        <ReasonBox
          onChange={(typed) => {
            reason.current = typed;
          }}
        />
      ) : undefined,
      actionLabel: out ? 'Kaldır' : 'Geri getir',
      destructive: out,
      failure: (err) =>
        scoringProblem(err, `${words.one} ${out ? 'kaldırılamadı' : 'geri getirilemedi'}`),
      focusAfter: () => questions.place.current,
      onConfirm: async () => {
        const why = reason.current.trim();
        if (asks && !why) throw new Error(REASON_REQUIRED);
        try {
          await questionsApi.update(competition.id, stage.id, question.id, {
            archived: out,
            ...(clears ? { config: {} } : {}),
            ...(why ? { reason: why } : {}),
          });
        } finally {
          await changed();
        }
        notify.success(`${question.key} ${words.of} ${out ? 'kaldırıldı' : 'geri getirildi'}`);
      },
    });
  }

  return (
    <div ref={questions.place} tabIndex={-1} className="outline-hidden">
      <ObjectCard
        title={words.many}
        action={
          editable ? (
            <span className="flex gap-2">
              {onScoring ? (
                <ActionButton
                  icon={SlidersHorizontal}
                  label="Puanlama"
                  showLabel
                  iconOnlyOnPhone
                  onClick={onScoring}
                />
              ) : null}
              {questions.found ? (
                <ActionButton
                  icon={Plus}
                  label={`${words.one} ekle`}
                  showLabel
                  onClick={() => setTarget({ question: null })}
                />
              ) : null}
            </span>
          ) : undefined
        }
      >
        <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {scoringSummary(stage, strategies)}
        </p>
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        {flagged && tasks.error ? (
          tasks.error instanceof ProblemError && tasks.error.code === 'competes_here' ? (
            <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
              {taskProblem(tasks.error, '')}
            </p>
          ) : (
            <ReadFailure
              message={taskProblem(tasks.error, 'Bayraklar ve ipuçları yüklenemedi')}
              onRetry={tasks.retry}
            />
          )
        ) : null}
        {questions.error ? (
          <ReadFailure
            message={coreProblemMessage(questions.error, `${words.many} yüklenemedi`)}
            onRetry={questions.retry}
          />
        ) : questions.found === null ? (
          <PageSkeleton variant="list" />
        ) : (
          <StageItems
            items={all}
            label={words.many}
            none={flagged ? 'Henüz görev yok' : 'Henüz soru yok'}
            goneLabel={flagged ? 'Kaldırılan görevler' : 'Kaldırılan sorular'}
            nameOf={(question) => `${question.key} ${words.of}`}
            titleOf={(question) => (
              <>
                <span className="font-semibold">{question.key}</span>
                {question.name ? ` · ${question.name}` : null}
              </>
            )}
            stateOf={(question) => {
              const found = taskOf(question);
              return found ? <TaskState task={found} /> : null;
            }}
            menuOf={(question) => {
              const found = taskOf(question);
              return found ? (
                <>
                  <MenuItem icon={Flag} onClick={() => setTask({ question, of: 'flags' })}>
                    {flagState(found) === 'none' ? 'Bayrak yaz…' : 'Bayrağı değiştir…'}
                  </MenuItem>
                  <MenuItem
                    icon={Lightbulb}
                    onClick={() => {
                      setTask({ question, of: 'hints' });
                      // They are written as a list: one somebody added since would be taken out
                      void tasks.read();
                    }}
                  >
                    İpuçları…
                  </MenuItem>
                </>
              ) : null;
            }}
            goneTitleOf={questionTitle}
            worthOf={(question) =>
              kind === 'task' ? (
                <TaskWorth question={question} stage={stage} />
              ) : kind ? (
                <>
                  {formatPoints(
                    kind === 'points' ? (question.config.points ?? 1) : sumOf(subtasksOf(question)),
                  )}{' '}
                  puan
                  {kind === 'subtasks' && subtasksOf(question).length > 1 ? (
                    <span className="text-subtle-foreground block text-xs/4">
                      {partsText(subtasksOf(question))}
                    </span>
                  ) : null}
                </>
              ) : null
            }
            editable={editable}
            onEdit={(question) => setTarget({ question })}
            onMove={(question, to) => void move(question, to)}
            onArchived={askArchived}
          />
        )}
      </ObjectCard>
      {editable ? (
        <QuestionDrawer
          competition={competition}
          stage={stage}
          kind={kind}
          target={target}
          questions={all}
          ledger={ledger}
          asks={asks}
          onClose={() => setTarget(null)}
          onChanged={changed}
        />
      ) : null}
      {editable && flagged ? (
        <>
          <FlagsDrawer
            competitionId={competition.id}
            stageId={stage.id}
            question={task?.of === 'flags' ? task.question : null}
            task={task && taskOf(task.question)}
            onClose={() => setTask(null)}
            onChanged={tasks.read}
          />
          <HintsDrawer
            competitionId={competition.id}
            stageId={stage.id}
            question={task?.of === 'hints' ? task.question : null}
            task={task && taskOf(task.question)}
            onClose={() => setTask(null)}
            onChanged={tasks.read}
          />
        </>
      ) : null}
      {dialog}
    </div>
  );
}

/** At the end of a task's line: its value, how that drops, and the wrong flags it takes. */
function TaskWorth({ question, stage }: { question: Question; stage: Stage }) {
  const value = taskValueOf(question.config, stage.config);
  const limit = question.config.maxAttempts;
  const more = [dropText(value), limit ? `en çok ${formatPoints(limit)} yanlış` : null]
    .filter(Boolean)
    .join(', ');
  return (
    <>
      {taskPoints(value)} puan
      {more ? <span className="text-subtle-foreground block text-xs/4">{more}</span> : null}
    </>
  );
}

/** A reason inside a question asked: kept by its caller, who reads it when it is answered. */
export function ReasonBox({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState('');
  return (
    <ReasonField
      value={value}
      onChange={(typed) => {
        setValue(typed);
        onChange(typed);
      }}
    />
  );
}
