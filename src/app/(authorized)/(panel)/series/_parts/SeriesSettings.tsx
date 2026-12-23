'use client';

import { Radio, RadioGroup } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useRef, useState } from 'react';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { DangerSection, SettingsPage, SettingsSection } from '@/components/chrome/SettingsPage';
import { Switch } from '@/components/chrome/Switch';
import {
  seriesApi,
  type Series,
  type SeriesAggregation,
  type SeriesSettings as Settings,
  type SeriesTieRule,
} from '@/lib/api/series';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  AGGREGATION_LABELS,
  TIE_LABELS,
  parsePointList,
  pointListProblem,
  pointListText,
} from '@/lib/series-view';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { UNDO_HINT } from '@/lib/ui/use-confirm';

/** The settings as typed: the numbers as their boxes hold them. */
type Form = {
  name: string;
  public: boolean;
  aggregation: SeriesAggregation;
  bestN: string;
  rankPoints: string;
  tieRule: SeriesTieRule;
  scorePresets: string;
};

const formOf = (series: Series): Form => ({
  name: series.name,
  public: series.public,
  aggregation: series.aggregation,
  bestN: series.bestN === null ? '' : String(series.bestN),
  rankPoints: pointListText(series.rankPoints),
  tieRule: series.tieRule,
  scorePresets: pointListText(series.scorePresets),
});

const FIELDS = [
  'name',
  'public',
  'aggregation',
  'bestN',
  'rankPoints',
  'tieRule',
  'scorePresets',
] as const satisfies readonly (keyof Form)[];

/** `typed` over `saved`, for every field that differs from `before`. */
function carry(typed: Form, before: Form, saved: Form): Form {
  const changed = FIELDS.filter((field) => typed[field] !== before[field]);
  return { ...saved, ...Object.fromEntries(changed.map((field) => [field, typed[field]])) };
}

type Refusal = { field: keyof Form; message: string };

const POINTS_HINT = 'Puanları boşlukla ayır: 30 50 60';

/** What changed, as core takes it; a value it would refuse is said here, at its field. */
function changesOf(form: Form, saved: Form): Partial<Settings> | Refusal {
  const body: Partial<Settings> = {};
  if (form.name.trim() !== saved.name) {
    if (!form.name.trim()) return { field: 'name', message: 'Ad gerekli.' };
    body.name = form.name.trim();
  }
  if (form.public !== saved.public) body.public = form.public;
  if (form.aggregation !== saved.aggregation) body.aggregation = form.aggregation;
  if (form.tieRule !== saved.tieRule) body.tieRule = form.tieRule;
  if (form.aggregation === 'best_n' && (form.bestN !== saved.bestN || !form.bestN.trim())) {
    const bestN = /^\d{1,3}$/.test(form.bestN.trim()) ? Number(form.bestN) : 0;
    if (bestN < 1 || bestN > 100) {
      return { field: 'bestN', message: 'Kaç sonucun sayılacağını 1 ile 100 arasında yaz.' };
    }
    body.bestN = bestN;
  }
  if (
    form.aggregation === 'rank_points' &&
    (form.rankPoints !== saved.rankPoints || !form.rankPoints.trim())
  ) {
    const problem = pointListProblem(form.rankPoints);
    if (problem) return { field: 'rankPoints', message: problem };
    const points = parsePointList(form.rankPoints);
    if (!points?.length || points.length > 100 || points.some((value) => value < 0)) {
      return {
        field: 'rankPoints',
        message:
          'Sıra puanlarını birinciden başlayarak, boşlukla ayırarak yaz: 25 18 15. En çok 100 puan, eksi olamaz.',
      };
    }
    body.rankPoints = points;
  }
  if (form.scorePresets !== saved.scorePresets) {
    const problem = pointListProblem(form.scorePresets);
    if (problem) return { field: 'scorePresets', message: problem };
    const presets = parsePointList(form.scorePresets) ?? [];
    if (presets.length > 20) {
      return { field: 'scorePresets', message: 'En çok 20 hazır puan olabilir.' };
    }
    body.scorePresets = presets;
  }
  return body;
}

/** The Series' settings: its name, whether it is public, how it adds up, the scores it offers. */
export function SeriesSettings({
  series,
  onSaved,
  onArchive,
}: {
  series: Series;
  onSaved: (series: Series) => void;
  /** A throw keeps the question open. */
  onArchive: () => Promise<void>;
}) {
  const saved = formOf(series);
  const [form, setForm] = useState<Form>(saved);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState<Refusal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dirty = FIELDS.some((field) => form[field] !== saved[field]);

  // Read again (Yenile, or another manager's change): what is typed stays over it
  const read = useRef(saved);
  useEffect(() => {
    const next = formOf(series);
    const before = read.current;
    read.current = next;
    setForm((typed) => carry(typed, before, next));
  }, [series]);

  const set = (change: Partial<Form>) => {
    setForm((typed) => ({ ...typed, ...change }));
    setRefused(null);
    setError(null);
  };
  const invalid = (field: keyof Form) => refused?.field === field || undefined;

  async function save() {
    const body = changesOf(form, saved);
    if ('field' in body) {
      setRefused(body);
      return;
    }
    setSaving(true);
    try {
      const next = Object.keys(body).length ? await seriesApi.update(series.id, body) : series;
      read.current = formOf(next);
      // Typed while it was on its way: still to be saved
      setForm((typed) => carry(typed, form, formOf(next)));
      onSaved(next);
    } catch (cause) {
      setError(coreProblemMessage(cause, 'Kaydedilemedi'));
    } finally {
      setSaving(false);
    }
  }

  const aggregations: SeriesAggregation[] = [
    'sum',
    'best_n',
    'rank_points',
    // Nobody has an award yet, so the total is 0: offered only where it is already set
    ...(series.aggregation === 'count_awards' ? (['count_awards'] as const) : []),
  ];

  return (
    <SettingsPage
      dirty={dirty}
      saving={saving}
      error={refused?.message ?? error}
      onSave={save}
      onDiscard={() => {
        setForm(saved);
        setRefused(null);
        setError(null);
      }}
    >
      <SettingsSection title="Ad ve görünürlük">
        <label className="block space-y-1">
          <FieldLabel>Ad</FieldLabel>
          <Field
            value={form.name}
            maxLength={200}
            aria-invalid={invalid('name')}
            onChange={(change) => set({ name: change.target.value })}
          />
        </label>
        <Switch
          checked={form.public}
          onChange={(next) => set({ public: next })}
          label="Herkese açık"
          hint="Herkese açık sayfa açılınca tablo orada görünür."
        />
      </SettingsSection>
      <SettingsSection title="Puanlama">
        <p className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
          Değişiklik bütün dönemlerin tablosuna hemen yansır.
        </p>
        <div className="space-y-2">
          <span id="series-aggregation" className={`${TEXT_SECONDARY} font-medium`}>
            Toplam nasıl bulunur
          </span>
          <RadioGroup
            aria-labelledby="series-aggregation"
            value={form.aggregation}
            disabled={saving}
            onValueChange={(value: unknown) => set({ aggregation: value as SeriesAggregation })}
          >
            {aggregations.map((value) => (
              <Radio key={value} value={value} label={AGGREGATION_LABELS[value]} />
            ))}
          </RadioGroup>
          {form.aggregation === 'best_n' ? (
            <label className="block max-w-xs space-y-1">
              <FieldLabel>Kaç sonuç sayılır</FieldLabel>
              <Field
                inputMode="numeric"
                value={form.bestN}
                placeholder="5"
                aria-invalid={invalid('bestN')}
                onChange={(change) => set({ bestN: change.target.value })}
              />
            </label>
          ) : null}
          {form.aggregation === 'rank_points' ? (
            <label className="block space-y-1">
              <FieldLabel>Sıra puanları (birinciden başlayarak)</FieldLabel>
              <Field
                value={form.rankPoints}
                placeholder="25 18 15"
                aria-invalid={invalid('rankPoints')}
                onChange={(change) => set({ rankPoints: change.target.value })}
              />
            </label>
          ) : null}
        </div>
        <div className="space-y-2">
          <span id="series-ties" className={`${TEXT_SECONDARY} font-medium`}>
            Toplamlar eşitse
          </span>
          <RadioGroup
            aria-labelledby="series-ties"
            value={form.tieRule}
            disabled={saving}
            onValueChange={(value: unknown) => set({ tieRule: value as SeriesTieRule })}
          >
            {(Object.keys(TIE_LABELS) as SeriesTieRule[]).map((value) => (
              <Radio key={value} value={value} label={TIE_LABELS[value]} />
            ))}
          </RadioGroup>
        </div>
      </SettingsSection>
      <SettingsSection title="Hazır puanlar">
        <label className="block space-y-1">
          <FieldLabel>Puan yazarken önerilenler</FieldLabel>
          <Field
            value={form.scorePresets}
            placeholder="30 50 60"
            aria-invalid={invalid('scorePresets')}
            aria-describedby="series-presets-hint"
            onChange={(change) => set({ scorePresets: change.target.value })}
          />
        </label>
        <p id="series-presets-hint" className={`text-subtle-foreground ${TEXT_SECONDARY}`}>
          {POINTS_HINT}
        </p>
      </SettingsSection>
      <DangerSection
        title="Seriyi arşivle"
        actionLabel="Seriyi arşivle"
        confirm={{
          title: `"${series.name}" arşivlensin mi?`,
          description: `Tablosu geri getirilene kadar görünmez. Yarışmaları bağlı kalır; puanları ve ilan edilen sonuçları değişmez. ${UNDO_HINT}`,
          actionLabel: 'Seriyi arşivle',
          onConfirm: onArchive,
          failure: 'Seri arşivlenemedi',
        }}
      />
    </SettingsPage>
  );
}
