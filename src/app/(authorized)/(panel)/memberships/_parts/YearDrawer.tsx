'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button, Notice } from '@skylab-kulubu/skylcn-ui';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { TextArea } from '@/components/chrome/TextArea';
import { DatePicker } from '@/components/forms/DatePicker';
import { membershipsApi, type MembershipYearSummary } from '@/lib/api/memberships';
import { seasonsApi, type Season } from '@/lib/api/seasons';
import {
  ANSWER_WAIT_MS,
  feeProblem,
  lira,
  liraText,
  onDay,
  outsideSeason,
  parseLira,
  suggestedYear,
  yearName,
  yearProblem,
  type YearField,
} from '@/lib/club-membership';
import { coreProblemMessage } from '@/lib/core-problems';
import { formatDay, todayInTurkey } from '@/lib/subject-requests';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';

const NOTE_MAX = 300;

type Form = { startsOn: string; endsOn: string; fee: string; note: string };

/** What the fields start as: the year's settings, or what a year not opened yet is offered as. */
function startOf(year: MembershipYearSummary | undefined, years: readonly MembershipYearSummary[]) {
  return year
    ? {
        startsOn: year.startsOn,
        endsOn: year.endsOn,
        fee: liraText(year.feeKurus),
        note: year.paymentNote ?? '',
      }
    : suggestedYear(years, todayInTurkey());
}

/** "Yıl ayarı" for whoever only reads it. */
export function YearSettingsDrawer({
  year,
  open,
  onClose,
}: {
  year: MembershipYearSummary;
  open: boolean;
  onClose: () => void;
}) {
  const rows = [
    { label: 'Yıl', value: yearName(year) },
    { label: 'Ücret', value: lira(year.feeKurus) },
    { label: 'İlk gün', value: formatDay(year.startsOn) },
    { label: 'Son gün', value: formatDay(year.endsOn) },
    { label: 'Nasıl ödenir', value: year.paymentNote || 'Yazılmamış' },
  ];
  return (
    <Drawer open={open} onClose={onClose} title="Yıl ayarı">
      <dl className="grid grid-cols-[minmax(5rem,7rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="text-secondary-foreground break-words whitespace-pre-line">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </Drawer>
  );
}

/**
 * "Yıl aç" and "Yıl ayarı": the days, the fee and how to pay of one year. The next year can be
 * set before it begins; a year that is over is not here, since core does not change it.
 */
export function YearDrawer({
  open,
  initial,
  years,
  onClose,
  onSaved,
  focusAfter,
}: {
  open: boolean;
  /** The year it opens on; empty: one that is not opened yet. */
  initial: string;
  years: readonly MembershipYearSummary[];
  onClose: () => void;
  onSaved: () => void;
  /** Where focus goes once a year is saved: the button that opened a new one is gone. */
  focusAfter: () => HTMLElement | null;
}) {
  const id = useId();
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const [seasons, setSeasons] = useState<Season[] | null>(null);
  const [seasonsFailed, setSeasonsFailed] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  /** Null: as they start. */
  const [draft, setDraft] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<{ message: string; field?: YearField } | null>(null);
  const [focus, setFocus] = useState<{ on: string } | null>(null);
  const sending = useRef(false);
  const saved = useRef(false);
  const body = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (focus) body.current?.querySelector<HTMLElement>(focus.on)?.focus();
  }, [focus]);

  const readSeasons = useCallback(() => {
    setSeasonsFailed(null);
    seasonsApi
      .list()
      .then(setSeasons)
      .catch((error: unknown) =>
        setSeasonsFailed(coreProblemMessage(error, 'Yıl kayıtları yüklenemedi.')),
      );
  }, []);
  useEffect(() => {
    if (!open) return;
    saved.current = false;
    readSeasons();
  }, [open, readSeasons]);

  const yearOf = (seasonId: string) => years.find((year) => year.seasonId === seasonId);
  const choices = (seasons ?? []).filter((season) => yearOf(season.id)?.state !== 'past');
  const unopened = choices.filter((season) => !yearOf(season.id));
  // None is chosen for the person: a year opened on the wrong record cannot be taken back
  const seasonId = chosen ?? initial;
  const season = choices.find((one) => one.id === seasonId);
  const year = yearOf(seasonId);
  const start = startOf(year, years);
  const form = draft ?? start;
  const today = todayInTurkey();
  const ready = Boolean(seasonId && form.startsOn && form.endsOn && form.fee.trim());

  // What "Yılı aç" does, before it is pressed
  const opens =
    season && !year && form.startsOn && form.endsOn
      ? `${season.name} yıl kaydı ${formatDay(form.startsOn)} – ${formatDay(form.endsOn)} günleriyle açılır; geri alınmaz.`
      : null;

  function set(change: Partial<Form>) {
    setDraft({ ...form, ...change });
    setProblem(null);
  }

  function close() {
    setChosen(null);
    setDraft(null);
    setProblem(null);
    onClose();
  }

  const fieldId = (field: YearField) => `${id}-${field}`;
  function refuse(why: { message: string; field?: YearField }) {
    setProblem(why);
    if (why.field) setFocus({ on: `[id="${fieldId(why.field)}"]` });
  }

  async function write(feeKurus: number) {
    if (sending.current) return;
    sending.current = true;
    setSaving(true);
    setProblem(null);
    try {
      const note = form.note.trim();
      await membershipsApi.setYear(
        seasonId,
        {
          startsOn: form.startsOn,
          endsOn: form.endsOn,
          feeKurus,
          ...(note ? { paymentNote: note } : {}),
        },
        AbortSignal.timeout(ANSWER_WAIT_MS),
      );
      notify.success(year ? 'Yıl ayarı kaydedildi' : 'Üyelik yılı açıldı');
      saved.current = true;
      onSaved();
      close();
    } catch (error) {
      refuse(yearProblem(error));
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  function save() {
    if (!ready) return;
    const feeKurus = parseLira(form.fee);
    if (feeKurus === null) {
      refuse(feeProblem);
      return;
    }
    if (year?.members && form.endsOn < year.endsOn && form.endsOn >= today) {
      confirm({
        title: `${year.members} kişinin üyeliği ${onDay(form.endsOn)} biter. Kaydedilsin mi?`,
        description: `Şimdiki son gün ${formatDay(year.endsOn)}.`,
        actionLabel: 'Kaydet',
        onConfirm: () => void write(feeKurus),
      });
      return;
    }
    void write(feeKurus);
  }

  /** What core said of a field, under it. */
  const under = (field: YearField): ReactNode =>
    problem?.field === field ? (
      <DrawerProblem id={`${fieldId(field)}-problem`}>{problem.message}</DrawerProblem>
    ) : null;
  const about = (field: YearField, hint?: string) =>
    [problem?.field === field && `${fieldId(field)}-problem`, hint].filter(Boolean).join(' ') ||
    undefined;

  const day = (field: 'startsOn' | 'endsOn', label: string, hint?: string) => (
    <DatePicker
      // Another year's day: the box keeps what was typed in it
      key={`${field} ${seasonId}`}
      id={fieldId(field)}
      mode="date"
      label={label}
      value={form[field]}
      min={field === 'endsOn' ? today : undefined}
      aria-describedby={about(field, hint)}
      onChange={(value) => set({ [field]: value })}
    />
  );

  return (
    <Drawer
      open={open}
      onClose={() => {
        if (!sending.current) close();
      }}
      title={year ? 'Yıl ayarı' : 'Yıl aç'}
      finalFocus={() => (saved.current ? focusAfter() : null)}
      dirty={!saving && draft !== null && JSON.stringify(draft) !== JSON.stringify(start)}
    >
      <form
        ref={body}
        className="space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div className="space-y-1">
          <label className="block space-y-1">
            <FieldLabel>Yıl kaydı</FieldLabel>
            <Select
              value={seasonId}
              disabled={saving || !seasons}
              onChange={(event) => {
                setChosen(event.target.value);
                setDraft(null);
                setProblem(null);
              }}
            >
              {seasonId ? null : <option value="">{seasons ? 'Seç' : 'Yükleniyor…'}</option>}
              {choices.map((season) => (
                <option key={season.id} value={season.id}>
                  {season.name}
                  {yearOf(season.id) ? ' (açık)' : ''}
                </option>
              ))}
            </Select>
          </label>
          {seasons ? (
            <p className={`text-muted-foreground ${TEXT_SECONDARY}`}>
              {unopened.length ? 'Aradığın yıl yoksa' : 'Yeni yıl için önce'}{' '}
              <Link href="/seasons" className="text-foreground underline underline-offset-2">
                yıl kaydı oluştur
              </Link>
              .
            </p>
          ) : null}
        </div>
        {seasonsFailed ? (
          <div className="flex flex-wrap items-center gap-3">
            <DrawerProblem>{seasonsFailed}</DrawerProblem>
            <Button className={BUTTON_TEXT} size="sm" onClick={readSeasons}>
              Yeniden dene
            </Button>
          </div>
        ) : null}
        {seasonId ? (
          <fieldset
            className="min-w-0 space-y-4"
            disabled={saving}
            onKeyDown={(event) => {
              // A half-typed day reads as the one before it until the field is left
              const days: (string | undefined)[] = [fieldId('startsOn'), fieldId('endsOn')];
              if (event.key === 'Enter' && days.includes((event.target as HTMLElement).id)) {
                event.preventDefault();
              }
            }}
          >
            <div className="space-y-1">
              <label className="block space-y-1">
                <FieldLabel>Ücret (TL)</FieldLabel>
                <Field
                  id={fieldId('feeKurus')}
                  inputMode="decimal"
                  autoComplete="off"
                  value={form.fee}
                  aria-invalid={problem?.field === 'feeKurus'}
                  aria-describedby={about('feeKurus', year?.members ? `${id}-fee` : undefined)}
                  onChange={(event) => set({ fee: event.target.value })}
                />
              </label>
              {year?.members ? (
                <p id={`${id}-fee`} className={`text-muted-foreground ${TEXT_SECONDARY}`}>
                  Yeni ücret sonraki kayıtlar içindir.
                </p>
              ) : null}
              {under('feeKurus')}
            </div>
            <div className="space-y-1">
              {day('startsOn', 'İlk gün', form.startsOn > today ? `${id}-starts` : undefined)}
              {form.startsOn > today ? (
                <p id={`${id}-starts`} className={`text-muted-foreground ${TEXT_SECONDARY}`}>
                  {onDay(form.startsOn)} başlar. O güne kadar kayıt alınmaz.
                </p>
              ) : null}
              {under('startsOn')}
            </div>
            <div className="space-y-1">
              {day('endsOn', 'Son gün', `${id}-ends`)}
              <p id={`${id}-ends`} className={`text-muted-foreground ${TEXT_SECONDARY}`}>
                Yönetim görevlerinin bitişi ayrı bir tarihtir.
              </p>
              {under('endsOn')}
            </div>
            <div className="space-y-1">
              <label className="block space-y-1">
                <FieldLabel>Nasıl ödenir</FieldLabel>
                <TextArea
                  id={fieldId('paymentNote')}
                  rows={3}
                  maxLength={NOTE_MAX}
                  value={form.note}
                  aria-invalid={problem?.field === 'paymentNote'}
                  aria-describedby={about('paymentNote', `${id}-note`)}
                  onChange={(event) => set({ note: event.target.value })}
                />
              </label>
              <p id={`${id}-note`} className={`text-muted-foreground ${TEXT_SECONDARY}`}>
                Üyelere gösterilir.
              </p>
              {under('paymentNote')}
            </div>
          </fieldset>
        ) : null}
        {season && outsideSeason(season, form) ? (
          <Notice tone="warning" title={`Günler ${season.name} yıl kaydına uymuyor`}>
            Yanlış yıl kaydını seçmiş olabilirsin.
          </Notice>
        ) : null}
        {opens ? (
          <p id={`${id}-opens`} className="text-foreground text-sm">{opens}</p>
        ) : null}
        {problem && !problem.field ? <DrawerProblem>{problem.message}</DrawerProblem> : null}
        <SaveButton
          className="w-full sm:w-auto"
          focusableWhenDisabled
          pending={saving}
          disabled={saving || !ready}
          aria-describedby={opens ? `${id}-opens` : undefined}
        >
          {year ? 'Kaydet' : 'Yılı aç'}
        </SaveButton>
      </form>
      {confirmDialog}
    </Drawer>
  );
}
