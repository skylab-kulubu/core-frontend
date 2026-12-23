'use client';

import { Button, cn, useToast } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { Switch } from '@/components/chrome/Switch';
import { TextArea } from '@/components/chrome/TextArea';
import { DatePicker } from '@/components/forms/DatePicker';
import { ReasonNote } from '@/components/scheduling/CompetitionAdjustments';
import {
  choicesOf,
  methodOf,
  methodsOf,
  questionsApi,
  settingsOf,
  worthOf,
  type Method,
  type Question,
  type Setting,
  type Stage,
  type StageConfig,
  type Strategy,
} from '@/lib/api/competition-questions';
import {
  formatPoints,
  parsePoints,
  pointsText,
  type Competition,
  type CompetitionEntry,
  type CompetitionEvent,
} from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { when, worthText } from '@/lib/competition-scoring';
import { coreProblemMessage } from '@/lib/core-problems';
import { toDatetimeLocal, toRfc3339 } from '@/lib/datetime-local';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

export const REASON_REQUIRED = 'Neden gerekli.';
export const REASON_MAX = 1000;

/**
 * Whether a change of the scoring changes a result somebody may have seen, so core asks why: the
 * competition runs or is over, or something is written to its ledger. Yes too while that is unread.
 */
export const asksReason = ({ status }: Competition, ledger: CompetitionEntry[] | null) =>
  status === 'running' ||
  status === 'closed' ||
  ledger === null ||
  ledger.some((entry) => !entry.revokedAt);

/** Whether a write may have gone through: its answer was lost, or is a server's failure. */
export const unanswered = (err: unknown) => !(err instanceof ProblemError) || err.status >= 500;

/** Why a drawer or a question of the scoring was refused. */
export function scoringProblem(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message === REASON_REQUIRED) return REASON_REQUIRED;
  if (err instanceof ProblemError) {
    if (err.code === 'competition_status') return 'Yarışma iptal edilmiş; puanlaması değişmez.';
    if (err.code === 'stage_changed')
      return 'Puanlama ya da sorular bu arada değişti. Güncel hâline bakıp yeniden kaydet.';
    if (err.code === 'item_not_found') return 'Soru bu arada kaldırılmış; liste yenilendi.';
    if (err.code === 'stage_not_found') return 'Yarışma bu arada değişti; sayfayı yenile.';
  }
  return coreProblemMessage(err, fallback);
}

/**
 * A drawer's save: its error stays in the drawer, and goes to a toast once the drawer was left
 * before the answer. `save` resolves to whether the write was done and its drawer is still there.
 */
export function useDrawerSave(opening: unknown) {
  const { add } = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);
  const running = useRef(false);
  useEffect(() => {
    setError(null);
    return () => {
      turn.current += 1;
    };
  }, [opening]);
  async function save(
    write: () => Promise<unknown>,
    { failed, why }: { failed: string; why: (err: unknown) => string },
  ): Promise<boolean> {
    if (running.current) return false;
    const mine = turn.current;
    running.current = true;
    setSaving(true);
    setError(null);
    try {
      await write();
      return mine === turn.current;
    } catch (err) {
      if (mine === turn.current) setError(why(err));
      else add({ title: failed, description: why(err), type: 'error', priority: 'high' });
      return false;
    } finally {
      running.current = false;
      setSaving(false);
    }
  }
  return { saving, error, setError, save };
}

/** Why a result somebody may have seen changes. */
export function ReasonField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const noteId = useId();
  return (
    <div className="space-y-1">
      <label className="block space-y-1">
        <FieldLabel>Neden</FieldLabel>
        <TextArea
          rows={2}
          maxLength={REASON_MAX}
          aria-describedby={noteId}
          value={value}
          onChange={(typed) => onChange(typed.target.value)}
        />
      </label>
      <ReasonNote id={noteId} />
    </div>
  );
}

const SHARED = 'shared';

/** The rules of a tie, first to last; none, or `shared` alone, lets the tied share their rank. */
const chainOf = (value: unknown): unknown[] =>
  Array.isArray(value) ? value.filter((rule) => rule !== SHARED) : [];

/** What breaks a tie: a rule after another until the tied share their rank. */
function TieRules({
  setting,
  value,
  onChange,
}: {
  setting: Setting;
  value: unknown;
  onChange: (value: unknown[]) => void;
}) {
  const rules = choicesOf(setting).filter((rule) => rule.const !== SHARED);
  const shared = choicesOf(setting).find((rule) => rule.const === SHARED);
  const chain = chainOf(value);
  if (!rules.length) return null;
  return (
    <fieldset className="space-y-1">
      <legend>
        <FieldLabel>Puanlar eşitse</FieldLabel>
      </legend>
      {[...chain, null].slice(0, rules.length).map((rule, at) => (
        <Select
          key={at}
          aria-label={`${at + 1}. eşitlik kuralı`}
          value={String(rule ?? SHARED)}
          onChange={(change) => {
            const picked = rules.find((one) => String(one.const) === change.target.value)?.const;
            const rest = chain.slice(at + 1).filter((one) => one !== picked);
            const next = picked === undefined ? [] : [picked, ...rest];
            const all = [...chain.slice(0, at), ...next];
            onChange(all.length ? all : [SHARED]);
          }}
        >
          {rules
            .filter((one) => !chain.slice(0, at).includes(one.const))
            .map((one) => (
              <option key={String(one.const)} value={String(one.const)}>
                {one.title}
              </option>
            ))}
          <option value={SHARED}>{shared?.title ?? 'Eşitler aynı dereceyi paylaşır'}</option>
        </Select>
      ))}
    </fieldset>
  );
}

const isNumber = ({ type }: Setting) => type === 'integer' || type === 'number';

/** What is wrong with a number typed for a setting; null when core takes it. */
function numberProblem(setting: Setting, text: string): string | null {
  const value = parsePoints(text);
  const { title = 'Ayar', minimum, maximum } = setting;
  if (value === null || (setting.type === 'integer' && !Number.isInteger(value)))
    return `${title}: ${setting.type === 'integer' ? 'tam sayı' : 'sayı'} yaz.`;
  if ((minimum !== undefined && value < minimum) || (maximum !== undefined && value > maximum))
    return minimum !== undefined && maximum !== undefined
      ? `${title}: ${formatPoints(minimum)} ile ${formatPoints(maximum)} arasında olmalı.`
      : `${title} bu aralığın dışında olamaz.`;
  return null;
}

/** The settings of a method, drawn from core's schema. */
function SettingFields({
  settings,
  values,
  onChange,
}: {
  settings: Record<string, Setting>;
  values: StageConfig;
  onChange: (name: string, value: unknown) => void;
}) {
  const noteId = useId();
  return Object.entries(settings).map(([name, setting]) => {
    // The preset is the method picked above
    if (name === 'preset') return null;
    const label = setting.title ?? name;
    if (name === 'tieChain')
      return (
        <TieRules
          key={name}
          setting={setting}
          value={values[name]}
          onChange={(next) => onChange(name, next)}
        />
      );
    if (setting.type === 'boolean')
      return (
        <Switch
          key={name}
          checked={values[name] === true}
          onChange={(next) => onChange(name, next)}
          label={label}
          hint={setting.description}
        />
      );
    if (!isNumber(setting)) return null;
    const value = values[name];
    return (
      <div key={name} className="space-y-1">
        <label className="flex flex-col items-start gap-1">
          <FieldLabel>{label}</FieldLabel>
          <Field
            inputMode={setting.type === 'integer' ? 'numeric' : 'decimal'}
            aria-describedby={setting.description ? `${noteId}-${name}` : undefined}
            className="w-32 tabular-nums"
            value={typeof value === 'number' ? pointsText(value) : String(value ?? '')}
            onChange={(typed) => onChange(name, typed.target.value)}
          />
        </label>
        {setting.description ? (
          <p id={`${noteId}-${name}`} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            {setting.description}
          </p>
        ) : null}
      </div>
    );
  });
}

/** The same settings, however they are written. */
const sameConfig = (a: StageConfig, b: StageConfig) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].every((name) =>
    name === 'tieChain'
      ? JSON.stringify(chainOf(a[name])) === JSON.stringify(chainOf(b[name]))
      : JSON.stringify(a[name]) === JSON.stringify(b[name]),
  );

type Draft = {
  methodId: string;
  values: StageConfig;
  startsAt: string;
  endsAt: string;
  reason: string;
};

function draftOf(stage: Stage, method: Method | undefined): Draft {
  return {
    methodId: method?.id ?? '',
    values: { ...method?.config, ...stage.config },
    startsAt: toDatetimeLocal(stage.startsAt),
    endsAt: toDatetimeLocal(stage.endsAt),
    reason: '',
  };
}

const reasonOf = (err: unknown) => (err instanceof ProblemError ? err.fields.reason : undefined);

/** What questions without points are worth by a method, and where to write them. */
const AFTER_CLEARING = {
  points: 'Sonra her soru 1 puan olur; yeni puanları Sorular bölümünden yaz.',
  subtasks: 'Sonra her soru 100 puan olur; alt görevleri Sorular bölümünden yaz.',
  none: 'Sonra her soru 1 sayılır.',
};

/** The same setting; a number typed again is a text. */
const sameValue = (name: string, a: unknown, b: unknown) => {
  const plain = (value: unknown) => (typeof value === 'string' ? parsePoints(value) : value);
  return sameConfig({ [name]: plain(a) }, { [name]: plain(b) });
};

/**
 * What was typed, on the scoring as somebody else has saved it since: a field left as it was
 * takes the new value, so that saving does not put the old one back.
 */
function rebased(typed: Draft, from: Draft, to: Draft, methods: Method[]): Draft {
  const picked = typed.methodId !== from.methodId;
  const methodId = picked ? typed.methodId : to.methodId;
  // The settings of a method picked here began as its own
  const began = picked
    ? (methods.find(({ id }) => id === typed.methodId)?.config ?? {})
    : from.values;
  const values = { ...to.values };
  // Of another method now: only the settings both have
  const names = Object.keys(typed.methodId === to.methodId ? typed.values : to.values);
  for (const name of names)
    if (name in typed.values && !sameValue(name, typed.values[name], began[name]))
      values[name] = typed.values[name];
  return {
    methodId,
    values: methodId === to.methodId ? values : typed.values,
    startsAt: typed.startsAt === from.startsAt ? to.startsAt : typed.startsAt,
    endsAt: typed.endsAt === from.endsAt ? to.endsAt : typed.endsAt,
    reason: typed.reason,
  };
}

/** How the competition is scored: the method, its settings and the contest's time. */
export function ScoringDrawer({
  competition,
  stage,
  strategies,
  questions,
  questionsVersion,
  ledger,
  open,
  onClose,
  onSaved,
  onRefused,
}: {
  competition: Competition;
  stage: Stage;
  strategies: Strategy[];
  /** The Stage's, the archived ones too; null while they are not read. */
  questions: Question[] | null;
  /** The Stage's `configVersion` those are of, or an older one; none from a core without it. */
  questionsVersion?: number;
  /** What is written to it so far; null while it is not read. */
  ledger: CompetitionEntry[] | null;
  open: boolean;
  onClose: () => void;
  onSaved: (competition: Competition) => void;
  /** Reads the competition and its questions again: they changed under the drawer, or may have. */
  onRefused: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const methods = methodsOf(strategies);
  const now = methodOf(methods, stage);
  const saved = draftOf(stage, now);
  const [draft, setDraft] = useState(saved);
  // The scoring the draft was typed on
  const [base, setBase] = useState(saved);
  // The method core refused because the questions have points it does not take
  const [refused, setRefused] = useState<string | null>(null);
  // core wants a reason this page did not know of yet
  const [asked, setAsked] = useState(false);
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      setDraft(saved);
      setBase(saved);
      setRefused(null);
      setAsked(false);
    }
  } else if (open && JSON.stringify(base) !== JSON.stringify(saved)) {
    setDraft(rebased(draft, base, saved, methods));
    setBase(saved);
  }
  const { saving, error, setError, save } = useDrawerSave(open);
  const method = methods.find(({ id }) => id === draft.methodId);
  const settings = method ? settingsOf(method.strategy.configSchema, method.config) : {};
  const questionsAsked = method?.strategy.itemSchema !== undefined;
  // Typed for the questions, then hidden with them: not sent
  const { startsAt, endsAt } = questionsAsked ? draft : saved;
  // By one method all questions have the same settings, and every method takes one without any
  const pointed =
    questions?.filter((one) => !one.archivedAt && Object.keys(one.config).length) ?? [];
  const asks = asked || asksReason(competition, ledger);
  const switched = method !== undefined && method.strategy.key !== stage.strategy;
  const written = ledger?.some((entry) => !entry.revokedAt) ?? false;
  const dirty =
    draft.methodId !== saved.methodId ||
    !sameConfig(draft.values, saved.values) ||
    startsAt !== saved.startsAt ||
    endsAt !== saved.endsAt;
  const clears = dirty && refused !== null && refused === draft.methodId;

  function pick(id: string) {
    const next = methods.find((one) => one.id === id);
    if (!next) return;
    setError(null);
    setDraft((typed) => ({
      ...typed,
      methodId: id,
      values: id === saved.methodId ? saved.values : { ...next.config },
    }));
  }

  /** The settings as core takes them, or what is wrong with one. */
  function read(): { config: StageConfig } | { problem: string } {
    const config: StageConfig = { ...draft.values };
    for (const [name, setting] of Object.entries(settings)) {
      if (!isNumber(setting) || typeof config[name] !== 'string') continue;
      const problem = numberProblem(setting, config[name]);
      if (problem) return { problem };
      config[name] = parsePoints(config[name]);
    }
    return { config };
  }

  function why(err: unknown): string {
    if (unanswered(err))
      return 'Yanıt gelmedi; puanlama değişmiş olabilir. Yeniden kaydedebilirsin.';
    const fields = err instanceof ProblemError ? err.fields.fields : undefined;
    const reason = reasonOf(err);
    if (reason === 'item_config_invalid') return 'Bu kural, soruların şimdiki puanlarını almıyor.';
    if (reason === 'stage_config_invalid' && Array.isArray(fields)) {
      const names = fields
        .map((path) => settings[String(path).replace(/^config\./, '')]?.title)
        .filter(Boolean);
      if (names.length) return `Geçersiz ayar: ${names.join(', ')}.`;
    }
    return scoringProblem(err, 'Puanlama kaydedilemedi');
  }

  /** Saves the scoring; `clear` takes the points off the questions in the same write. */
  async function submit(clear: boolean) {
    if (!method) return;
    if (!dirty) {
      onClose();
      return;
    }
    const answer = read();
    if ('problem' in answer) {
      setError(answer.problem);
      return;
    }
    if (method.needsStart && !startsAt) {
      setError('Bu kural süreyi başlangıçtan sayar; başlangıç zamanını yaz.');
      return;
    }
    const reason = draft.reason.trim();
    if (asks && !reason) {
      setError(REASON_REQUIRED);
      return;
    }
    const date = (typed: string) => toRfc3339(typed) ?? null;
    const configures = switched || !sameConfig(answer.config, saved.values);
    // Both write over what is not shown here, had it changed since: core refuses that by the
    // version. The points go by the questions listed as losing theirs.
    const version = clear
      ? (questionsVersion ?? stage.configVersion)
      : configures
        ? stage.configVersion
        : undefined;
    const done = await save(
      async () => {
        try {
          onSaved(
            await questionsApi.updateStage(competition.id, stage.id, {
              ...(switched ? { strategy: method.strategy.key } : {}),
              ...(configures ? { config: answer.config } : {}),
              ...(clear ? { clearItemConfigs: true } : {}),
              ...(version === undefined ? {} : { configVersion: version }),
              ...(startsAt !== saved.startsAt ? { startsAt: date(startsAt) } : {}),
              ...(endsAt !== saved.endsAt ? { endsAt: date(endsAt) } : {}),
              ...(reason ? { reason } : {}),
            }),
          );
        } catch (err) {
          if (reasonOf(err) === 'item_config_invalid') setRefused(method.id);
          if (err instanceof ProblemError && err.code === 'reason_required') setAsked(true);
          await onRefused();
          throw err;
        }
        notify.success('Puanlama kaydedildi');
      },
      {
        failed: `${competition.name}: puanlama kaydedilemedi`,
        why: (err) =>
          clear && unanswered(err)
            ? 'Yanıt gelmedi; puanlar silinmiş ve kural değişmiş olabilir. Yeniden kaydedebilirsin.'
            : why(err),
      },
    );
    if (done) onClose();
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Puanlama"
      dirty={!saving && (dirty || Boolean(draft.reason.trim()))}
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void submit(false);
        }}
      >
        <label className="block space-y-1">
          <FieldLabel>Yöntem</FieldLabel>
          <Select value={draft.methodId} onChange={(change) => pick(change.target.value)}>
            {method ? null : <option value="">Seç</option>}
            {methods.map((one) => (
              <option key={one.id} value={one.id}>
                {one.title}
              </option>
            ))}
          </Select>
        </label>
        {switched && written ? (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            {questionsAsked
              ? 'Elle yazılan puanlar silinmez ama artık sayılmaz. Bu yönteme dönersen yeniden sayılır.'
              : 'Yazılan gönderimler silinmez ama artık sayılmaz. Sorulara dönersen yeniden sayılır.'}
          </p>
        ) : null}
        {method ? (
          <SettingFields
            settings={settings}
            values={draft.values}
            onChange={(name, value) =>
              setDraft((typed) => ({ ...typed, values: { ...typed.values, [name]: value } }))
            }
          />
        ) : null}
        {questionsAsked ? (
          <div className="space-y-3">
            <DatePicker
              label="Başlangıç"
              value={startsAt}
              onChange={(next) => setDraft((typed) => ({ ...typed, startsAt: next }))}
            />
            <DatePicker
              label="Bitiş"
              value={endsAt}
              onChange={(next) => setDraft((typed) => ({ ...typed, endsAt: next }))}
            />
            <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
              Yalnız bu saatler arasındaki gönderimler yazılır.
              {'penaltyMinutes' in settings ? ' Ceza süresi başlangıçtan sayılır.' : ''}
              {'durationMinutes' in settings ? ' Sorunun puanı başlangıçtan sonra düşer.' : ''}
            </p>
          </div>
        ) : null}
        {asks && dirty ? (
          <ReasonField
            value={draft.reason}
            onChange={(reason) => setDraft((typed) => ({ ...typed, reason }))}
          />
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        {clears && method ? (
          <div className="border-destructive/40 space-y-2 rounded-md border p-3">
            <p className="text-foreground text-sm break-words">
              {pointed.length
                ? `Kuralı değiştirmek için şu puanlar silinir: ${pointed
                    .map(({ key, config }) => `${key} ${worthText(config)}`)
                    .join(', ')}.`
                : 'Kuralı değiştirmek için soruların puanları silinir.'}{' '}
              {AFTER_CLEARING[worthOf(method) ?? 'none']} Silinenler Geçmiş’te kalır.
            </p>
            <Button
              type="button"
              className={BUTTON_TEXT}
              size="sm"
              variant="destructive"
              disabled={saving}
              onClick={() => void submit(true)}
            >
              Puanları sil ve kaydet
            </Button>
          </div>
        ) : null}
        <SaveButton disabled={saving || !method}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</SaveButton>
      </form>
    </Drawer>
  );
}
