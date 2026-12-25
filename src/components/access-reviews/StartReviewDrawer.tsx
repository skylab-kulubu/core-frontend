'use client';

import { useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { DatePicker } from '@/components/forms/DatePicker';
import {
  addDays,
  REVIEW_DAYS,
  REVIEW_SCOPES,
  reviewDaysProblem,
  reviewProblem,
  SCOPE_LABELS,
} from '@/lib/access-reviews';
import { accessReviewsApi, type AccessReview, type ReviewScope } from '@/lib/api/access-reviews';
import { todayInTurkey } from '@/lib/subject-requests';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useDirtySince } from '@/lib/ui/use-unsaved-changes';

/** "Gözden geçirme başlat": a manual review's days and what it covers. */
export function StartReviewDrawer({
  open,
  trial,
  onClose,
  onStarted,
}: {
  open: boolean;
  /** core would start it as a trial. */
  trial: boolean;
  onClose: () => void;
  onStarted: (review: AccessReview) => void;
}) {
  const today = todayInTurkey();
  const [opensAt, setOpensAt] = useState(today);
  const [closesAt, setClosesAt] = useState('');
  const [scopes, setScopes] = useState<readonly ReviewScope[]>(REVIEW_SCOPES);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = useDirtySince(open, { opensAt, closesAt, scopes });

  function reset() {
    setOpensAt(todayInTurkey());
    setClosesAt('');
    setScopes(REVIEW_SCOPES);
    setError(null);
  }

  async function start() {
    if (saving) return;
    const problem =
      reviewDaysProblem(opensAt, closesAt, today) ??
      (scopes.length ? null : 'En az bir kapsam seç.');
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      const review = await accessReviewsApi.start({ opensAt, closesAt, scopes: [...scopes] });
      reset();
      onStarted(review);
    } catch (cause) {
      setError(reviewProblem(cause, 'Başlatılamadı'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={() => {
        if (saving) return;
        reset();
        onClose();
      }}
      title="Gözden geçirme başlat"
      dirty={dirty}
    >
      <form
        className="space-y-3"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void start();
        }}
      >
        <DatePicker
          label="Başlangıç"
          mode="date"
          value={opensAt}
          min={today}
          max={addDays(today, REVIEW_DAYS.ahead)}
          onChange={setOpensAt}
        />
        <DatePicker
          label="Son gün"
          mode="date"
          value={closesAt}
          min={addDays(opensAt || today, REVIEW_DAYS.min - 1)}
          max={addDays(opensAt || today, REVIEW_DAYS.max - 1)}
          onChange={setClosesAt}
        />
        <fieldset className="space-y-2">
          <legend>
            <FieldLabel>Kapsam</FieldLabel>
          </legend>
          {REVIEW_SCOPES.map((scope) => (
            <label key={scope} className="flex min-h-6 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="accent-skylab-400"
                checked={scopes.includes(scope)}
                disabled={saving}
                onChange={(event) =>
                  setScopes(
                    REVIEW_SCOPES.filter((row) =>
                      row === scope ? event.target.checked : scopes.includes(row),
                    ),
                  )
                }
              />
              {SCOPE_LABELS[scope]}
            </label>
          ))}
        </fieldset>
        {trial ? (
          <p className={`${TEXT_SECONDARY} text-warning`}>
            Bu dönem deneme olur; kimse çıkarılmaz.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <SaveButton disabled={saving}>{saving ? 'Başlatılıyor…' : 'Başlat'}</SaveButton>
      </form>
    </Drawer>
  );
}
