'use client';

import { cn } from '@skylab-kulubu/skylcn-ui';
import { Plus, SlidersHorizontal } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { ReadFailure, type Read } from '@/components/scheduling/CompetitionAdjustments';
import { ReasonBox } from '@/components/scheduling/CompetitionQuestions';
import {
  REASON_REQUIRED,
  RESCALED,
  ReasonField,
  asksReason,
  scoringProblem,
  useDrawerSave,
} from '@/components/scheduling/CompetitionScoring';
import { StageItems } from '@/components/scheduling/CompetitionStageItems';
import {
  methodOf,
  methodTitle,
  methodsOf,
  misfits,
  picksOf,
  questionsApi,
  worthOf,
  type Question,
  type QuestionInput,
  type Stage,
  type Strategy,
} from '@/lib/api/competition-questions';
import {
  formatPoints,
  type Competition,
  type CompetitionEntry,
  type QuestionScore,
} from '@/lib/api/competitions';
import {
  criterionDraft,
  criterionKey,
  criterionProblem,
  criterionScores,
  formatAverage,
  readCriterion,
  type CriterionDraft,
} from '@/lib/competition-criteria';
import { ProblemError } from '@/lib/api/core';
import { itemTitle, scaleText, worthText } from '@/lib/competition-scoring';
import { coreProblemMessage } from '@/lib/core-problems';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** core wants a reason: judges have scored somebody, which the ranking may not show. */
const wantsReason = (err: unknown) => err instanceof ProblemError && err.code === 'reason_required';

const problemOf = (err: unknown, fallback: string) =>
  criterionProblem(err) ?? scoringProblem(err, fallback);

/** Under a name in the ranking: what its judges' points come to on each criterion. */
export function CriterionScores({
  items,
  questions,
}: Pick<QuestionScore, 'items'> & { questions: Question[] }) {
  const scores = criterionScores(items, questions);
  return scores.length ? (
    <ul aria-label="Kriter ortalamaları" className="text-secondary-foreground pt-0.5 text-xs/4">
      {scores.map(({ itemId, name, points, judges }) => (
        <li
          key={itemId}
          title={`${name}: ${judges} jüri`}
          className="inline not-last:after:content-['_·_']"
        >
          {name}{' '}
          <span className="text-foreground font-semibold whitespace-nowrap tabular-nums">
            {points === null ? '—' : formatAverage(points)}
          </span>
          <span className="sr-only">, {judges} jüri</span>
        </li>
      ))}
    </ul>
  ) : null;
}

/** A new criterion, or `criterion` as it is. */
type Target = { criterion: Question | null };

/** A criterion's name, weight and scale. A new one saved leaves the drawer open for the next. */
function CriterionDrawer({
  competitionId,
  stageId,
  weighs,
  target,
  items,
  judged,
  asks,
  onClose,
  onAsked,
  onChanged,
}: {
  competitionId: string;
  stageId: string;
  /** Whether it has a weight and a scale of its own by the Stage's rule. */
  weighs: boolean;
  /** Null: closed. */
  target: Target | null;
  items: Question[];
  /** Whether judges have scored somebody, or may have. */
  judged: boolean;
  /** Whether a change of the weight or the scale needs its reason. */
  asks: boolean;
  onClose: () => void;
  /** core wants a reason this page did not ask for. */
  onAsked: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const [shown, setShown] = useState<Target | null>(null);
  const [draft, setDraft] = useState<CriterionDraft & { reason: string }>({
    ...criterionDraft(),
    reason: '',
  });
  if (target && target !== shown) {
    setShown(target);
    setDraft({ ...criterionDraft(target.criterion), reason: '' });
  }
  const { saving, error, setError, save } = useDrawerSave(target);
  const name = useRef<HTMLDivElement>(null);
  const criterion = shown?.criterion ?? null;
  const start = criterionDraft(criterion);
  const type = (change: Partial<typeof draft>) => setDraft((typed) => ({ ...typed, ...change }));
  const read = weighs ? readCriterion(draft) : { config: {} };
  const rescored =
    weighs &&
    criterion !== null &&
    (['weight', 'low', 'high'] as const).some((field) => draft[field] !== start[field]);
  const rescaled = rescored && (draft.low !== start.low || draft.high !== start.high);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const title = draft.name.trim();
    if (!title) {
      setError('Ad yaz.');
      return;
    }
    if ('problem' in read) {
      setError(read.problem);
      return;
    }
    const reason = draft.reason.trim();
    if (rescored && asks && !reason) {
      setError(REASON_REQUIRED);
      return;
    }
    const body: QuestionInput = criterion
      ? {
          ...(title !== criterion.name ? { name: title } : {}),
          ...(rescored ? { config: read.config, ...(reason ? { reason } : {}) } : {}),
        }
      : {
          key: criterionKey(title, items),
          name: title,
          ...(Object.keys(read.config).length ? { config: read.config } : {}),
        };
    if (criterion && !Object.keys(body).length) {
      onClose();
      return;
    }
    const done = await save(
      async () => {
        try {
          if (criterion) await questionsApi.update(competitionId, stageId, criterion.id, body);
          else await questionsApi.create(competitionId, stageId, body);
        } catch (err) {
          if (wantsReason(err)) onAsked();
          throw err;
        } finally {
          await onChanged();
        }
        notify.success(criterion ? 'Kriter kaydedildi' : `${title} kriteri eklendi`);
      },
      {
        failed: `${title} kriteri kaydedilemedi`,
        why: (err) => problemOf(err, 'Kriter kaydedilemedi'),
      },
    );
    if (!done) return;
    if (criterion) {
      onClose();
      return;
    }
    // The next one, scored as this one is
    type({ name: '', reason: '' });
    name.current?.querySelector('input')?.focus();
  }

  const number = (field: 'weight' | 'low' | 'high', label: string) => (
    <label className="flex flex-col items-start gap-1">
      <FieldLabel>{label}</FieldLabel>
      <Field
        className="w-24 tabular-nums"
        inputMode="decimal"
        value={draft[field]}
        onChange={(typed) => type({ [field]: typed.target.value })}
      />
    </label>
  );
  return (
    <Drawer
      open={target !== null}
      onClose={onClose}
      title={criterion ? `${itemTitle(criterion)} kriteri` : 'Kriter ekle'}
      dirty={
        !saving && (criterion ? draft.name !== start.name || rescored : Boolean(draft.name.trim()))
      }
    >
      <form className="space-y-3" noValidate onSubmit={(event) => void submit(event)}>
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
        {weighs ? (
          <>
            <div className="flex flex-wrap gap-2">
              {number('weight', 'Ağırlık')}
              {number('low', 'En düşük puan')}
              {number('high', 'En yüksek puan')}
            </div>
            <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
              Jürinin puanı ağırlıkla çarpılıp toplama eklenir.
            </p>
          </>
        ) : null}
        {judged && (rescaled || !criterion) ? (
          <p className={cn('text-warning', TEXT_SECONDARY)}>
            {criterion
              ? RESCALED
              : 'Puanlanmış teslimler, jüri yeni kriteri de puanlayana kadar eksik puanlanmış görünür.'}
          </p>
        ) : null}
        {rescored && asks ? (
          <ReasonField value={draft.reason} onChange={(reason) => type({ reason })} />
        ) : null}
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        <SaveButton focusableWhenDisabled disabled={saving}>
          {saving ? 'Kaydediliyor…' : criterion ? 'Kaydet' : 'Ekle'}
        </SaveButton>
      </form>
    </Drawer>
  );
}

/**
 * How the judges score a Stage: its criteria in their order, added, edited, moved, taken out and
 * brought back; or how many each puts in order. Who only reads the competition reads the list.
 */
export function CompetitionCriteria({
  competition,
  stage,
  strategies,
  questions,
  ledger,
  judged,
  takesNothing,
  editable,
  onScoring,
  onChanged,
}: {
  competition: Competition;
  stage: Stage;
  strategies: Strategy[];
  /** Its criteria are core's Items, as questions are. */
  questions: Read<Question[]>;
  /** What is written to the competition; null while it is not read. */
  ledger: CompetitionEntry[] | null;
  /** Whether judges have scored somebody; null while that is not known. */
  judged: boolean | null;
  /** Whether no submissions are taken yet, and the reader may start it: judges have none to score. */
  takesNothing: boolean;
  editable: boolean;
  /** Opens the settings of the scoring; absent while core's methods are not read. */
  onScoring?: () => void;
  /** Reads the ranking and the competition again. */
  onChanged: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const [target, setTarget] = useState<Target | null>(null);
  const [error, setError] = useState<string | null>(null);
  const moving = useRef(false);
  const reason = useRef('');
  const all = questions.found ?? [];
  const live = all.filter((one) => !one.archivedAt);
  // core wants a reason this page did not know of: points that no criterion counts are not shown
  const [asked, setAsked] = useState(false);
  const mayBeJudged = asked || judged !== false;
  const asks = mayBeJudged || asksReason(competition, ledger);
  const worth = worthOf(methodOf(methodsOf(strategies), stage));
  const weighs = worth === 'criterion';
  const picks = picksOf(stage);
  const { minJudges, tieChain = ['higher_item'] } = stage.config ?? {};
  const changed = () => Promise.all([questions.read(), onChanged()]);
  const nameOf = (one: Question) => `${itemTitle(one)} kriteri`;
  const reasonBox = (
    <ReasonBox
      onChange={(typed) => {
        reason.current = typed;
      }}
    />
  );
  const askWhy = {
    content: asks ? reasonBox : undefined,
    afterFailure: (err: unknown) => (wantsReason(err) ? { content: reasonBox } : undefined),
  };

  /** Writes a change that was asked about, with its reason where core wants one. */
  async function write(criterion: Question, body: QuestionInput) {
    const why = reason.current.trim();
    if (asks && !why) throw new Error(REASON_REQUIRED);
    try {
      await questionsApi.update(competition.id, stage.id, criterion.id, {
        ...body,
        ...(why ? { reason: why } : {}),
      });
    } catch (err) {
      if (wantsReason(err)) setAsked(true);
      throw err;
    } finally {
      await changed();
    }
  }

  function askMove(criterion: Question, to: Question) {
    confirm({
      title: `${nameOf(criterion)} ${to.position < criterion.position ? 'yukarı' : 'aşağı'} taşınsın mı?`,
      description: 'Eşitlikte önce üstteki kritere bakılır; eşit puanlıların sırası değişebilir.',
      content: reasonBox,
      actionLabel: 'Taşı',
      destructive: false,
      failure: (err) => problemOf(err, 'Kriterin sırası değiştirilemedi'),
      onConfirm: () => write(criterion, { position: to.position }),
    });
  }

  async function move(criterion: Question, to: Question) {
    reason.current = '';
    setError(null);
    if (asks) {
      askMove(criterion, to);
      return;
    }
    if (moving.current) return;
    moving.current = true;
    try {
      await write(criterion, { position: to.position });
    } catch (err) {
      if (wantsReason(err)) askMove(criterion, to);
      else setError(`${nameOf(criterion)}: ${problemOf(err, 'sırası değiştirilemedi')}`);
    } finally {
      moving.current = false;
    }
  }

  /** Takes a criterion out of the scoring, or back into it. */
  function askArchived(criterion: Question, out: boolean) {
    // Settings from before a rule that does not take them: core brings it back without them alone
    const clears = !out && misfits(criterion, worth);
    reason.current = '';
    setError(null);
    confirm({
      title: `${nameOf(criterion)} ${out ? 'kaldırılsın mı' : 'geri getirilsin mi'}?`,
      description: out
        ? 'Jürinin buna verdiği puanlar silinmez ama sayılmaz. "Kaldırılan kriterler"den geri getirebilirsin.'
        : `Şimdiki aralığa uyan puanları yeniden sayılır.${
            clears
              ? ` Eski ayarı (${worthText(criterion.config)}) bu yönteme uymuyor; silinir.`
              : ''
          }`,
      ...askWhy,
      actionLabel: out ? 'Kaldır' : 'Geri getir',
      destructive: out,
      failure: (err) => problemOf(err, out ? 'Kriter kaldırılamadı' : 'Kriter geri getirilemedi'),
      focusAfter: () => questions.place.current,
      onConfirm: async () => {
        await write(criterion, { archived: out, ...(clears ? { config: {} } : {}) });
        notify.success(`${nameOf(criterion)} ${out ? 'kaldırıldı' : 'geri getirildi'}`);
      },
    });
  }

  return (
    <div ref={questions.place} tabIndex={-1} className="outline-hidden">
      <ObjectCard
        title="Kriterler"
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
              {questions.found && !picks ? (
                <ActionButton
                  icon={Plus}
                  label="Kriter ekle"
                  showLabel
                  onClick={() => setTarget({ criterion: null })}
                />
              ) : null}
            </span>
          ) : undefined
        }
      >
        <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {[
            methodTitle({ key: stage.strategy }, stage.config),
            Number(minJudges) > 1 && `teslim başına en az ${Number(minJudges)} jüri`,
          ]
            .filter(Boolean)
            .join(' · ')}
          .
          {picks
            ? picks > 1
              ? ` İlk sıra ${picks}, son sıra 1 puan verir.`
              : ''
            : live.length > 1 && Array.isArray(tieChain) && tieChain.includes('higher_item')
              ? ' Eşitlikte önce ilk kriterin puanına bakılır.'
              : ''}
        </p>
        {takesNothing ? (
          <p className={cn('text-warning', TEXT_SECONDARY)}>
            Bu aşama teslim almıyor; jürinin puanlaması için yarışma menüsünden "Teslim al…"ı seç.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        {picks ? null : questions.error ? (
          <ReadFailure
            message={coreProblemMessage(questions.error, 'Kriterler yüklenemedi')}
            onRetry={questions.retry}
          />
        ) : questions.found === null ? (
          <PageSkeleton variant="list" />
        ) : (
          <StageItems
            items={all}
            label="Kriterler"
            none="Henüz kriter yok; jüri puan veremez"
            goneLabel="Kaldırılan kriterler"
            nameOf={nameOf}
            titleOf={itemTitle}
            goneTitleOf={itemTitle}
            worthOf={({ config }) =>
              weighs
                ? `Ağırlık ${formatPoints(config.weight ?? 1)} · ${scaleText(config.scale)}`
                : null
            }
            editable={editable}
            onEdit={(criterion) => setTarget({ criterion })}
            onMove={(criterion, to) => void move(criterion, to)}
            onArchived={askArchived}
          />
        )}
      </ObjectCard>
      {editable ? (
        <CriterionDrawer
          competitionId={competition.id}
          stageId={stage.id}
          weighs={weighs}
          target={target}
          items={all}
          judged={mayBeJudged}
          asks={asks}
          onClose={() => setTarget(null)}
          onAsked={() => setAsked(true)}
          onChanged={changed}
        />
      ) : null}
      {dialog}
    </div>
  );
}
