'use client';

import { Button, IconButton, cn } from '@skylab-kulubu/skylcn-ui';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SettingsPage, SettingsSection } from '@/components/chrome/SettingsPage';
import { DatePicker } from '@/components/forms/DatePicker';
import { ProblemError } from '@/lib/api/core';
import { seriesApi, type Series } from '@/lib/api/series';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  overlapping,
  periodRows,
  rebasePeriods,
  samePeriods,
  type PeriodRow,
} from '@/lib/series-view';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useNotify } from '@/lib/ui/use-notify';

const PERIODS_MAX = 100;
/** Saves tried again over a Series whose settings alone changed, before the reader is told. */
const TRIES = 3;

/** The period core refused (its `index` in the list sent), in the row's own words. */
function refusalOf(cause: unknown, rows: readonly PeriodRow[]) {
  if (!(cause instanceof ProblemError) || cause.code !== 'competition_invalid') return null;
  const at = cause.fields.index;
  if (typeof at !== 'number' || !rows[at]) return null;
  const reason = String(cause.fields.reason);
  const other = reason === 'period_overlap' ? overlapping(rows, at) : undefined;
  return {
    key: rows[at].key,
    dates: reason === 'period_dates_invalid' || reason === 'period_overlap',
    message: other
      ? `Günleri "${other.name.trim()}" dönemiyle çakışıyor.`
      : coreProblemMessage(cause, 'Bu dönem kaydedilemedi.'),
  };
}

/**
 * The Series' periods: named ranges of days that do not overlap, saved as one list. The save
 * names the Series it was made from, so another manager's change is never written over unseen:
 * core refuses it, theirs come into the list and the reader saves again.
 */
export function SeriesPeriods({
  series,
  onSaved,
}: {
  series: Series;
  onSaved: (series: Series) => void;
}) {
  const id = useId();
  const notify = useNotify();
  const [base, setBase] = useState(series);
  const [rows, setRows] = useState<PeriodRow[]>(() => periodRows(series.periods));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<ReturnType<typeof refusalOf>>(null);
  const added = useRef(0);
  const box = useRef<HTMLFieldSetElement>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const dirty = !samePeriods(rows, base.periods);

  // Read again (Yenile): theirs come into the list, what is typed stays
  const known = useRef(base);
  known.current = base;
  useEffect(() => {
    if (series.updatedAt === known.current.updatedAt) return;
    const before = known.current.periods;
    setRows((typed) => rebasePeriods(before, typed, series.periods));
    setBase(series);
  }, [series]);

  useEffect(() => {
    if (!focus) return;
    box.current?.querySelector<HTMLElement>(`[id="${focus}"]`)?.focus();
    setFocus(null);
  }, [focus]);

  const fieldId = (row: PeriodRow, part: 'ad' | 'ilk' | 'son' | 'neden') =>
    `${id}-${row.key}-${part}`;

  function change(next: PeriodRow[]) {
    setRows(next);
    setError(null);
    setRefused(null);
  }
  const edit = (key: string, values: Partial<PeriodRow>) =>
    change(rows.map((row) => (row.key === key ? { ...row, ...values } : row)));

  function add() {
    added.current += 1;
    const row = { key: `yeni-${added.current}`, name: '', startsOn: '', endsOn: '' };
    change([...rows, row]);
    setFocus(fieldId(row, 'ad'));
  }

  function remove(at: number) {
    const next = rows.filter((_, i) => i !== at);
    change(next);
    const beside = next[at] ?? next[at - 1];
    setFocus(beside ? fieldId(beside, 'ad') : `${id}-ekle`);
  }

  async function save() {
    setSaving(true);
    setError(null);
    setRefused(null);
    const periods = rows.map(({ slug, name, startsOn, endsOn }) => ({
      ...(slug ? { slug } : {}),
      name: name.trim(),
      startsOn,
      endsOn,
    }));
    let from = base;
    try {
      for (let tries = 1; ; tries += 1) {
        try {
          const saved = await seriesApi.setPeriods(series.id, {
            periods,
            basedOn: from.updatedAt,
          });
          known.current = saved;
          setBase(saved);
          setRows(periodRows(saved.periods));
          onSaved(saved);
          notify.success('Dönemler kaydedildi');
          return;
        } catch (cause) {
          if (!(cause instanceof ProblemError) || cause.code !== 'series_changed') throw cause;
          const latest = await seriesApi.get(series.id);
          if (samePeriods(latest.periods, from.periods) && tries < TRIES) {
            // Only another setting changed (its name, say): the list still stands on this one
            from = latest;
            continue;
          }
          const merged = rebasePeriods(from.periods, rows, latest.periods);
          known.current = latest;
          setBase(latest);
          setRows(merged);
          onSaved(latest);
          setError(
            samePeriods(merged, latest.periods)
              ? 'Dönemler bu arada değişti; liste yenilendi.'
              : 'Dönemler bu arada değişti ve listeye alındı; senin yazdıkların duruyor. Denetleyip yeniden kaydet.',
          );
          return;
        }
      }
    } catch (cause) {
      const row = refusalOf(cause, rows);
      setRefused(row);
      if (row) {
        const at = rows.find((one) => one.key === row.key)!;
        setFocus(fieldId(at, row.dates ? 'ilk' : 'ad'));
      }
      setError(
        row
          ? 'Kaydedilmedi; bir dönemin düzeltilmesi gerekiyor.'
          : coreProblemMessage(cause, 'Dönemler kaydedilemedi'),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsPage
      dirty={dirty}
      saving={saving}
      error={error}
      onSave={save}
      onDiscard={() => change(periodRows(base.periods))}
    >
      <SettingsSection title="Dönemler">
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          Yarışma, etkinliğinin başladığı güne göre döneme girer. İki gün de dahildir.
        </p>
        <fieldset ref={box} disabled={saving} className="min-w-0 space-y-4">
          {rows.length ? (
            <ul aria-label="Dönemler" className="divide-border-subtle divide-y">
              {rows.map((row, at) => {
                const wrong = refused?.key === row.key ? refused : null;
                const label = row.name.trim() || `${at + 1}. dönem`;
                const said = wrong || row.note ? fieldId(row, 'neden') : undefined;
                return (
                  <li key={row.key} className="py-3 first:pt-0 last:pb-0">
                    <div
                      role="group"
                      aria-label={label}
                      aria-describedby={said}
                      className="space-y-2"
                    >
                      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_10rem_auto]">
                        <label className="block space-y-1">
                          <FieldLabel>Ad</FieldLabel>
                          <Field
                            id={fieldId(row, 'ad')}
                            value={row.name}
                            maxLength={200}
                            placeholder="2026 Güz"
                            aria-invalid={(wrong && !wrong.dates) || undefined}
                            aria-describedby={wrong && !wrong.dates ? said : undefined}
                            onChange={(typed) => edit(row.key, { name: typed.target.value })}
                          />
                        </label>
                        <div className="max-sm:col-span-2 max-sm:row-start-2">
                          <DatePicker
                            mode="date"
                            id={fieldId(row, 'ilk')}
                            label="İlk gün"
                            value={row.startsOn}
                            onChange={(startsOn) => edit(row.key, { startsOn })}
                          />
                        </div>
                        <div className="max-sm:col-span-2 max-sm:row-start-3">
                          <DatePicker
                            mode="date"
                            id={fieldId(row, 'son')}
                            label="Son gün"
                            value={row.endsOn}
                            min={row.startsOn || undefined}
                            onChange={(endsOn) => edit(row.key, { endsOn })}
                          />
                        </div>
                        <IconButton
                          type="button"
                          variant="ghost"
                          icon={Trash2}
                          label={`${label}: listeden çıkar`}
                          onClick={() => remove(at)}
                        />
                      </div>
                      {wrong ? (
                        <p
                          id={said}
                          role="alert"
                          className={cn('text-destructive', TEXT_SECONDARY)}
                        >
                          {wrong.message}
                        </p>
                      ) : row.note ? (
                        <p id={said} className={cn('text-warning', TEXT_SECONDARY)}>
                          {row.note}
                        </p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
              Henüz dönem yok; tablo bütün yarışmaları toplar.
            </p>
          )}
          <Button
            id={`${id}-ekle`}
            type="button"
            variant="outline"
            size="sm"
            className={BUTTON_TEXT}
            disabled={rows.length >= PERIODS_MAX}
            onClick={add}
          >
            <Plus aria-hidden />
            Dönem ekle
          </Button>
        </fieldset>
      </SettingsSection>
    </SettingsPage>
  );
}
