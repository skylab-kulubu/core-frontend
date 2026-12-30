'use client';

import { FilterPills, cn } from '@skylab-kulubu/skylcn-ui';
import { useId, useState, type FormEvent } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import {
  REASON_REQUIRED,
  ReasonField,
  SavedNow,
  unanswered,
  useDrawerSave,
} from '@/components/scheduling/CompetitionScoring';
import { isJudged, isZScored } from '@/lib/api/competition-questions';
import { stageName, stagesApi, type CompositeInput } from '@/lib/api/competition-stages';
import {
  competitionsApi,
  formatPoints,
  parsePoints,
  pointsProblem,
  pointsText,
  type Competition,
  type Composite,
  type LeaderboardRow,
  type ResultPreview,
} from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { isError } from '@/lib/competition-predictions';
import { coreProblemMessage } from '@/lib/core-problems';
import { parsePointList, pointListProblem, pointListText } from '@/lib/series-view';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const KINDS: { value: Composite['kind']; label: string }[] = [
  { value: 'last_stage', label: 'Son aşama' },
  { value: 'weighted_sum', label: 'Ağırlıklı' },
  { value: 'rank_points', label: 'Sıra puanı' },
];
const HINTS: Record<Composite['kind'], string> = {
  last_stage: 'Sonuç, son aşamanın sıralamasıdır.',
  weighted_sum: 'Her aşamanın puanı ağırlığı kadar sayılır ve toplanır.',
  rank_points: 'Her aşamadaki sıraya puan verilir, puanlar toplanır.',
};
const COUNTS: Record<NonNullable<Composite['normalization']>, string> = {
  max: 'En yüksek puan 100 sayılır',
  minmax: 'En düşük 0, en yüksek 100',
  none: 'Olduğu gibi sayılır',
};
/** Percents have up to three decimals: added up as whole thousandths. */
const THOUSAND = 1000;
const FULL = 100;
const RANK_POINTS_MAX = 100;

/** Whether the result is made of more than the last Stage. */
export const isComposite = ({ composite }: Competition) =>
  composite !== undefined && composite.kind !== 'last_stage';

/** "Eleme %40 + Final %60". */
const weightsText = (stages: readonly { name?: string; weight?: number }[]) =>
  stages
    .map(({ name, weight = 0 }, at) => `${name || `${at + 1}. aşama`} %${formatPoints(weight)}`)
    .join(' + ');

/** What the result is made of: "Sonuç: Eleme %40 + Final %60"; null where the last Stage decides. */
export function compositeText(
  composite: Composite | undefined,
  stages: readonly { name?: string; weight?: number }[],
): string | null {
  if (composite?.kind === 'rank_points') return 'Sonuç: her aşamadaki sıranın puanı toplanır.';
  return composite?.kind === 'weighted_sum' ? `Sonuç: ${weightsText(stages)}` : null;
}

/**
 * The last Stage's ranking with the places and scores of the composite result, which its Awards go
 * by; whoever is not in the result has neither.
 */
export function compositeRows(last: LeaderboardRow[], { rows }: ResultPreview): LeaderboardRow[] {
  const result = new Map(rows.map((row) => [row.entrantId, row]));
  const rankOf = ({ rank }: LeaderboardRow) => rank ?? Infinity;
  return last
    .map((row) => {
      const { rank = null, score = null } = result.get(row.entrantId) ?? {};
      return { ...row, rank, score };
    })
    .sort((a, b) => rankOf(a) - rankOf(b));
}

/**
 * Points of one kind, which add up as they are: by one strategy and one preset of it, and with the
 * judges' points levelled the same way.
 */
const sameScale = (stages: Competition['stages']) =>
  new Set(
    stages.map(({ strategy, config = {} }) =>
      [strategy, config.preset, isJudged({ strategy }) && config.normalization].join(' '),
    ),
  ).size === 1;

/** Scores that core adds up only from the lowest to the highest. */
const needsMinMax = (stage: Competition['stages'][number]) => isError(stage) || isZScored(stage);

/** As much for each as whole percents give, the last one the rest. */
const evenly = (count: number, at: number) => {
  const each = Math.floor(FULL / count);
  return at === count - 1 ? FULL - each * at : each;
};

type Form = {
  kind: Composite['kind'];
  normalization: NonNullable<Composite['normalization']>;
  rankPoints: string;
  weights: Record<string, string>;
};

/** The form as the Competition has it. */
function formOf({ composite, stages }: Competition): Form {
  const weighed = composite?.kind === 'weighted_sum';
  return {
    kind: composite?.kind ?? 'last_stage',
    // Against the highest one everybody would get nothing by errors, whose best is 0, and whoever
    // is below the mean by z-scores
    normalization: composite?.normalization ?? (stages.some(needsMinMax) ? 'minmax' : 'max'),
    rankPoints: pointListText(composite?.rankPoints ?? []),
    weights: Object.fromEntries(
      stages.map(({ id, weight }, at) => [
        id,
        pointsText(weighed ? (weight ?? 0) : evenly(stages.length, at)),
      ]),
    ),
  };
}

/** The rule in words, with all that tells it from another one of its kind. */
function savedText(competition: Competition): string {
  const { kind, normalization, rankPoints } = formOf(competition);
  if (kind === 'last_stage') return 'Son aşama';
  return kind === 'rank_points'
    ? `Sıra puanı ${rankPoints}`
    : `${weightsText(competition.stages)}. ${COUNTS[normalization]}`;
}

/** What of the form its rule sends: the boxes of another one change nothing. */
const sentOf = ({ kind, normalization, rankPoints, weights }: Form) =>
  JSON.stringify([
    kind,
    kind === 'rank_points' && rankPoints,
    kind === 'weighted_sum' && [normalization, weights],
  ]);

const RULE_CHANGED = 'Kural sen açtıktan sonra değişti. Son hâline bakıp yeniden kaydet.';

/** core's reason for a refused rule; what was typed was right when it was sent. */
function compositeProblem(err: unknown, { stages }: Competition): string {
  if (unanswered(err)) return 'Yanıt gelmedi; kural değişmiş olabilir. Yeniden kaydedebilirsin.';
  if (err instanceof ProblemError) {
    if (err.code === 'competition_status') return 'Yarışma iptal edilmiş; kural değişmez.';
    if (err.code === 'unknown_stage' || err.fields.reason === 'stage_weights_invalid')
      return 'Aşamalar bu arada değişti; ağırlıkları denetleyip yeniden kaydet.';
    if (err.fields.reason === 'normalization_required' && stages.some(needsMinMax))
      return `${stages.some(isError) ? 'Hata ölçütlü' : 'Z-puanlı'} aşamada "${COUNTS.minmax}" seçilir.`;
  }
  return coreProblemMessage(err, 'Kural kaydedilemedi');
}

/** How the result is made of the Stages: by the last one, by weights, or by the places in each. */
export function CompositeDrawer({
  competition,
  open,
  onClose,
  onSaved,
  onRefused,
}: {
  competition: Competition;
  open: boolean;
  onClose: () => void;
  onSaved: (competition: Competition) => void;
  /** Reads the competition again, which changed under the drawer or may have. */
  onRefused: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const totalId = useId();
  const nowId = useId();
  const { stages, status } = competition;
  const errors = stages.filter(isError);
  const zScored = stages.filter(isZScored);
  const saved = sentOf(formOf(competition));
  const offered = (Object.keys(COUNTS) as Form['normalization'][]).filter(
    (one) =>
      one === 'minmax' ||
      one === competition.composite?.normalization ||
      (!stages.some(needsMinMax) && (one === 'max' || sameScale(stages))),
  );
  const [typed, setForm] = useState(() => formOf(competition));
  // A Stage scored otherwise since takes away what was chosen: what is seen is sent
  const form = offered.includes(typed.normalization)
    ? typed
    : { ...typed, normalization: 'minmax' as const };
  // The rule the drawer opened with, and the last one the person was told of
  const [base, setBase] = useState(saved);
  const [told, setTold] = useState(saved);
  const [reason, setReason] = useState('');
  // core wants a reason: something is scored in a Stage
  const [asked, setAsked] = useState(false);
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      setForm(formOf(competition));
      setBase(saved);
      setTold(saved);
      setReason('');
      setAsked(false);
    }
  }
  const { saving, error, setError, save } = useDrawerSave(open);
  const asks = asked || status === 'running' || status === 'closed';
  const dirty = sentOf(form) !== saved;

  // A Stage added meanwhile has none yet
  const weightOf = (id: string) => parsePoints(form.weights[id] ?? '');
  const total =
    stages.reduce((sum, { id }) => sum + Math.round((weightOf(id) ?? 0) * THOUSAND), 0) / THOUSAND;

  function set(next: Partial<Form>) {
    setForm((before) => ({ ...before, ...next }));
    setError(null);
  }

  /** What is sent, or what is wrong with it. */
  function rule(): CompositeInput | string {
    if (form.kind === 'last_stage') return { kind: form.kind };
    if (form.kind === 'rank_points') {
      const problem = pointListProblem(form.rankPoints);
      if (problem) return problem;
      const rankPoints = parsePointList(form.rankPoints) ?? [];
      if (!rankPoints.length) return 'Sıra puanlarını yaz.';
      if (rankPoints.length > RANK_POINTS_MAX)
        return `En çok ${RANK_POINTS_MAX} sıraya puan yazılır.`;
      if (rankPoints.some((points) => points < 0)) return 'Sıra puanı eksi olamaz.';
      return { kind: form.kind, rankPoints };
    }
    const weights = [];
    for (const stage of stages) {
      const weight = weightOf(stage.id);
      const text = form.weights[stage.id] ?? '';
      const name = stageName(stages, stage);
      if (weight === null)
        return `${name}: ${text.trim() ? pointsProblem(text) : 'ağırlığını yaz.'}`;
      if (weight < 0) return `${name}: ağırlık eksi olamaz.`;
      weights.push({ stageId: stage.id, weight });
    }
    if (total !== FULL) return `Ağırlıkların toplamı 100 olmalı; şu an ${formatPoints(total)}.`;
    return { kind: form.kind, normalization: form.normalization, weights };
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const body = rule();
    if (typeof body === 'string') {
      setError(body);
      return;
    }
    // Opened and saved as it was
    if (!dirty) {
      onClose();
      return;
    }
    if (asks && !reason.trim()) {
      setError(REASON_REQUIRED);
      return;
    }
    // Why nothing was sent
    let kept: string | null = null;
    const done = await save(
      async () => {
        // core takes a rule over any other: one of somebody else is not written over unseen
        const now = await competitionsApi.get(competition.id).catch((err: unknown) => {
          kept = coreProblemMessage(err, 'Kural kaydedilemedi');
          throw err;
        });
        const rule = sentOf(formOf(now));
        if (rule === sentOf(form)) {
          // Nothing is left to write
          onSaved(now);
        } else if (rule !== told) {
          onSaved(now);
          setTold(rule);
          kept = RULE_CHANGED;
          throw new Error(RULE_CHANGED);
        } else {
          try {
            onSaved(
              await stagesApi.setComposite(competition.id, {
                ...body,
                ...(asks ? { reason: reason.trim() } : {}),
              }),
            );
          } catch (err) {
            if (err instanceof ProblemError && err.code === 'reason_required') setAsked(true);
            await onRefused();
            throw err;
          }
        }
        notify.success('Birleşik sonuç kuralı kaydedildi');
      },
      {
        failed: `${competition.name}: birleşik sonuç kuralı kaydedilemedi`,
        why: (err) => kept ?? compositeProblem(err, competition),
      },
    );
    if (done) onClose();
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Birleşik sonuç"
      dirty={!saving && (dirty || Boolean(reason.trim()))}
    >
      <form className="space-y-3" noValidate onSubmit={(event) => void submit(event)}>
        <FilterPills
          aria-label="Kural"
          value={form.kind}
          onValueChange={(kind) => set({ kind: kind as Composite['kind'] })}
          options={KINDS}
        />
        <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {HINTS[form.kind]}
          {form.kind === 'last_stage' ? '' : ' Sonuca yalnız son aşamadakiler girer.'}
        </p>
        {form.kind === 'weighted_sum' ? (
          <>
            <fieldset className="space-y-2" aria-describedby={totalId}>
              <legend className="mb-1">
                <FieldLabel>Ağırlıklar (yüzde)</FieldLabel>
              </legend>
              {stages.map((stage) => (
                <label key={stage.id} className="flex items-center gap-3 text-sm">
                  <span className="text-foreground min-w-0 flex-1 break-words">
                    {stageName(stages, stage)}
                  </span>
                  <Field
                    inputMode="decimal"
                    className="w-24 shrink-0 text-right tabular-nums"
                    value={form.weights[stage.id] ?? ''}
                    onChange={(typed) =>
                      set({ weights: { ...form.weights, [stage.id]: typed.target.value } })
                    }
                  />
                </label>
              ))}
            </fieldset>
            <p
              id={totalId}
              role="status"
              className={cn(
                'tabular-nums',
                total === FULL ? 'text-secondary-foreground' : 'text-warning',
                TEXT_SECONDARY,
              )}
            >
              Toplam {formatPoints(total)}
              {total === FULL ? '' : ', 100 olmalı'}
            </p>
            <label className="block space-y-1">
              <FieldLabel>Puanlar</FieldLabel>
              <Select
                value={form.normalization}
                onChange={(change) =>
                  set({ normalization: change.target.value as Form['normalization'] })
                }
              >
                {offered.map((one) => (
                  <option key={one} value={one}>
                    {COUNTS[one]}
                  </option>
                ))}
              </Select>
            </label>
            {errors.length ? (
              <p className={cn('text-secondary-foreground break-words', TEXT_SECONDARY)}>
                {errors.map((stage) => stageName(stages, stage)).join(', ')} hata ölçütüyle
                puanlanıyor: orada en kötü tahmin de tahmini olmayan da 0 alır.
              </p>
            ) : null}
            {zScored.length ? (
              <p className={cn('text-secondary-foreground break-words', TEXT_SECONDARY)}>
                {zScored.map((stage) => stageName(stages, stage)).join(', ')} z-puanıyla
                puanlanıyor: orada en düşük puanlı da puanı olmayan da 0 alır.
              </p>
            ) : null}
          </>
        ) : null}
        {form.kind === 'rank_points' ? (
          <label className="block space-y-1">
            <FieldLabel>Sıra puanları (birinciden başlayarak)</FieldLabel>
            <Field
              value={form.rankPoints}
              placeholder="25 18 15"
              onChange={(typed) => set({ rankPoints: typed.target.value })}
            />
          </label>
        ) : null}
        {asks ? <ReasonField value={reason} onChange={setReason} /> : null}
        {dirty && saved !== base ? <SavedNow id={nowId} text={savedText(competition)} /> : null}
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        <SaveButton focusableWhenDisabled disabled={saving}>
          {saving ? 'Kaydediliyor…' : 'Kaydet'}
        </SaveButton>
      </form>
    </Drawer>
  );
}
