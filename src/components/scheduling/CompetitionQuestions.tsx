'use client';

import { Button, MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CircleDashed,
  Minus,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { RowMenu } from '@/components/chrome/ListPage';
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
import {
  changesParts,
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
import { clockText, partsText, scoringSummary, worthText } from '@/lib/competition-scoring';
import { coreProblemMessage } from '@/lib/core-problems';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** What an Entrant did on a question, in a sentence. */
function resultText(result: QuestionResult): string {
  const { key, solved, attempts, points, subtasks, minute, penaltyTime } = result;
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
 * after row and go on to another line where they do not fit.
 */
export function QuestionCells({ items = [] }: Pick<QuestionScore, 'items'>) {
  return items.length ? (
    <ul aria-label="Soru sonuçları" className="flex flex-wrap gap-1 py-0.5">
      {items.map((result) => {
        const text = resultText(result);
        return (
          <li
            key={result.itemId}
            title={text}
            className={cn('w-[4.5rem] rounded-md border px-1.5 py-1', toneOf(result))}
          >
            <span className="sr-only">{text}</span>
            <span aria-hidden className="flex items-center justify-between gap-1 text-xs/4">
              <span className="truncate font-semibold">{result.key}</span>
              <ResultIcon result={result} />
            </span>
            <span
              aria-hidden
              className="text-secondary-foreground block text-xs/4 whitespace-nowrap tabular-nums"
            >
              {result.attempts ? `${result.attempts} deneme` : ' '}
            </span>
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
  className,
}: Pick<QuestionScore, 'items'> & { className?: string }) {
  const tried = items.filter(({ attempts }) => attempts);
  return tried.length ? (
    <ul aria-label="Soru sonuçları" className={cn('flex flex-wrap gap-1 pt-1', className)}>
      {tried.map((result) => (
        <li
          key={result.itemId}
          className={cn(
            'flex max-w-full items-center gap-0.5 rounded border px-1 text-xs/4 tabular-nums',
            toneOf(result),
          )}
        >
          <span className="sr-only">{resultText(result)}</span>
          <span aria-hidden className="min-w-0 truncate font-semibold">
            {result.key}
          </span>
          <ResultIcon result={result} />
          {/* Where parts are worth points, those say more than the attempts */}
          <span aria-hidden>{result.subtasks ? formatPoints(result.points) : result.attempts}</span>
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

type Draft = { key: string; name: string; worth: string; reason: string };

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

const draftOf = (target: QuestionTarget | null, questions: Question[]): Draft => ({
  key: target?.question?.key ?? nextKey(questions),
  name: target?.question?.name ?? '',
  worth: target?.question ? typedWorth(target.question.config) : '',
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
  const [draft, setDraft] = useState<Draft>({ key: '', name: '', worth: '', reason: '' });
  if (target && target !== shown) {
    setShown(target);
    setDraft(draftOf(target, questions));
  }
  const { saving, error, setError, save } = useDrawerSave(target);
  const name = useRef<HTMLDivElement>(null);
  const question = shown?.question ?? null;
  const [confirm, dialog] = useConfirm();
  const worth = readWorth(draft.worth, kind);
  const noteId = useId();
  // The settings the panel does not show stay as they are
  const { points: _points, subtasks: _subtasks, ...hidden } = question?.config ?? {};
  const config = { ...hidden, ...('config' in worth ? worth.config : {}) };
  const rescored =
    question !== null &&
    Boolean(kind) &&
    'config' in worth &&
    typedWorth(worth.config) !== typedWorth(question.config);
  // Submissions keep what they got from each part by its place in the list
  const placed =
    kind === 'subtasks' &&
    question !== null &&
    (ledger === null ||
      ledger.some(
        (entry) => entry.itemId === question.id && !entry.revokedAt && entry.subtasks?.length,
      ));
  const misread = placed && rescored && changesParts(subtasksOf(question), subtasksOf({ config }));
  const start = draftOf(shown, questions);
  const dirty =
    (question !== null && draft.key !== start.key) ||
    draft.name !== start.name ||
    draft.worth !== start.worth;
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
        notify.success(question ? 'Soru kaydedildi' : `${key} sorusu eklendi`);
      },
      {
        failed: `${key} sorusu kaydedilemedi`,
        why: (err) => scoringProblem(err, 'Soru kaydedilemedi'),
      },
    );
    if (!done) return;
    if (question) {
      onClose();
      return;
    }
    // The next one: its key by those there are now, this one with them
    setDraft({
      key: nextKey([...questions, { key } as Question]),
      name: '',
      worth: draft.worth,
      reason: '',
    });
    name.current?.querySelector('input')?.focus();
  }

  return (
    <Drawer
      open={target !== null}
      onClose={onClose}
      title={question ? `${question.key} sorusu` : 'Soru ekle'}
      dirty={!saving && (question ? dirty : Boolean(draft.name.trim()))}
    >
      <form className="space-y-3" noValidate onSubmit={submit}>
        <label className="flex flex-col items-start gap-1">
          <FieldLabel>Kod</FieldLabel>
          <Field
            className="w-24"
            maxLength={32}
            autoCapitalize="characters"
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
 * of the scoring and brought back. Who only reads the competition reads the list.
 */
export function CompetitionQuestions({
  competition,
  stage,
  strategies,
  questions,
  ledger,
  editable,
  onScoring,
  onChanged,
}: {
  competition: Competition;
  stage: Stage;
  strategies: Strategy[];
  questions: Read<Question[]>;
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
  const [error, setError] = useState<string | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const moving = useRef(false);
  const reason = useRef('');
  const all = questions.found ?? [];
  const live = all.filter((one) => !one.archivedAt);
  const archived = all.filter((one) => one.archivedAt);
  const asks = asksReason(competition, ledger);
  const kind = worthOf(methodOf(methodsOf(strategies), stage));
  const changed = () => Promise.all([questions.read(), onChanged()]);

  async function move(question: Question, to: Question) {
    if (moving.current) return;
    moving.current = true;
    setError(null);
    try {
      await questionsApi.update(competition.id, stage.id, question.id, { position: to.position });
    } catch (err) {
      setError(`${question.key} sorusu: ${scoringProblem(err, 'sırası değiştirilemedi')}`);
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
      title: `${question.key} sorusu ${out ? 'kaldırılsın mı' : 'geri getirilsin mi'}?`,
      description: out
        ? 'Gönderimleri silinmez ama sayılmaz. "Kaldırılan sorular"dan geri getirebilirsin.'
        : `Gönderimleri yeniden sayılır.${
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
      failure: (err) => scoringProblem(err, out ? 'Soru kaldırılamadı' : 'Soru geri getirilemedi'),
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
        notify.success(`${question.key} sorusu ${out ? 'kaldırıldı' : 'geri getirildi'}`);
      },
    });
  }

  return (
    <div ref={questions.place} tabIndex={-1} className="outline-hidden">
      <ObjectCard
        title="Sorular"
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
                  label="Soru ekle"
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
        {questions.error ? (
          <ReadFailure
            message={coreProblemMessage(questions.error, 'Sorular yüklenemedi')}
            onRetry={questions.retry}
          />
        ) : questions.found === null ? (
          <PageSkeleton variant="list" />
        ) : live.length ? (
          <ol aria-label="Sorular" className="divide-border-subtle divide-y">
            {live.map((question, at) => (
              <li key={question.id} className="flex min-h-10 items-center gap-3 py-1 text-sm">
                <span className="text-foreground min-w-0 flex-1 break-words">
                  <span className="font-semibold">{question.key}</span>
                  {question.name ? ` · ${question.name}` : null}
                </span>
                {kind ? (
                  <span className="text-secondary-foreground max-w-1/2 shrink-0 text-right tabular-nums">
                    {formatPoints(
                      kind === 'points'
                        ? (question.config.points ?? 1)
                        : sumOf(subtasksOf(question)),
                    )}{' '}
                    puan
                    {kind === 'subtasks' && subtasksOf(question).length > 1 ? (
                      <span className="text-subtle-foreground block text-xs/4">
                        {partsText(subtasksOf(question))}
                      </span>
                    ) : null}
                  </span>
                ) : null}
                {editable ? (
                  <RowMenu rowName={`${question.key} sorusu`}>
                    <MenuItem icon={Pencil} onClick={() => setTarget({ question })}>
                      Düzenle
                    </MenuItem>
                    {at > 0 ? (
                      <MenuItem icon={ArrowUp} onClick={() => void move(question, live[at - 1])}>
                        Yukarı taşı
                      </MenuItem>
                    ) : null}
                    {at < live.length - 1 ? (
                      <MenuItem icon={ArrowDown} onClick={() => void move(question, live[at + 1])}>
                        Aşağı taşı
                      </MenuItem>
                    ) : null}
                    <MenuItem icon={Trash2} destructive onClick={() => askArchived(question, true)}>
                      Kaldır…
                    </MenuItem>
                  </RowMenu>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Henüz soru yok</p>
        )}
        {archived.length ? (
          <div className="space-y-1">
            <button
              type="button"
              className="text-skylab-300 text-[13px]/5 hover:underline"
              aria-expanded={archivedOpen}
              onClick={() => setArchivedOpen((open) => !open)}
            >
              Kaldırılan sorular ({archived.length})
            </button>
            {archivedOpen ? (
              <ul aria-label="Kaldırılan sorular" className="divide-border-subtle divide-y">
                {archived.map((question) => (
                  <li key={question.id} className="flex min-h-10 items-center gap-3 py-1 text-sm">
                    <span className="text-subtle-foreground min-w-0 flex-1 break-words">
                      {questionTitle(question)}
                    </span>
                    {editable ? (
                      <Button
                        className={cn('shrink-0', BUTTON_TEXT)}
                        size="sm"
                        variant="outline"
                        aria-label={`${question.key} sorusu: geri getir`}
                        onClick={() => askArchived(question, false)}
                      >
                        <Undo2 aria-hidden />
                        Geri getir
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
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
      {dialog}
    </div>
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
