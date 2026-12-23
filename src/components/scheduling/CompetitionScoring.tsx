'use client';

import { cn, useToast } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { Switch } from '@/components/chrome/Switch';
import { TextArea } from '@/components/chrome/TextArea';
import { DatePicker } from '@/components/forms/DatePicker';
import { ReasonNote, when } from '@/components/scheduling/CompetitionAdjustments';
import {
  choicesOf,
  methodOf,
  methodsOf,
  questionsApi,
  settingsOf,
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
import { coreProblemMessage } from '@/lib/core-problems';
import { toDatetimeLocal, toRfc3339 } from '@/lib/datetime-local';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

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

/** Why a drawer or a question of the scoring was refused. */
export function scoringProblem(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message === REASON_REQUIRED) return REASON_REQUIRED;
  if (err instanceof ProblemError) {
    if (err.code === 'competition_status') return 'Yarışma iptal edilmiş; puanlaması değişmez.';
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

/** How the competition is scored: the method, its settings and the contest's time. */
export function ScoringDrawer({
  competition,
  stage,
  strategies,
  questions,
  ledger,
  open,
  onClose,
  onSaved,
}: {
  competition: Competition;
  stage: Stage;
  strategies: Strategy[];
  /** The Stage's, the archived ones too; null while they are not read. */
  questions: Question[] | null;
  /** What is written to it so far; null while it is not read. */
  ledger: CompetitionEntry[] | null;
  open: boolean;
  onClose: () => void;
  onSaved: (competition: Competition) => void;
}) {
  const notify = useNotify();
  const methods = methodsOf(strategies);
  const now = methodOf(methods, stage);
  const [draft, setDraft] = useState(() => draftOf(stage, now));
  // What the drawer was opened on: what was typed stays when the competition is read again
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) setDraft(draftOf(stage, now));
  }
  const { saving, error, setError, save } = useDrawerSave(open);
  const saved = draftOf(stage, now);
  const method = methods.find(({ id }) => id === draft.methodId);
  const settings = method ? settingsOf(method.strategy.configSchema, method.config) : {};
  const questionsAsked = method?.strategy.itemSchema !== undefined;
  const asks = asksReason(competition, ledger);
  const switched = method !== undefined && method.strategy.key !== stage.strategy;
  const written = ledger?.some((entry) => !entry.revokedAt) ?? false;
  const dirty =
    draft.methodId !== saved.methodId ||
    !sameConfig(draft.values, saved.values) ||
    draft.startsAt !== saved.startsAt ||
    draft.endsAt !== saved.endsAt;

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
    const fields = err instanceof ProblemError ? err.fields.fields : undefined;
    const reason = err instanceof ProblemError ? err.fields.reason : undefined;
    if (reason === 'item_config_invalid') {
      const pointed = questions?.filter((one) => !one.archivedAt && one.config.points);
      // "items.A.config.points"
      const named = Array.isArray(fields)
        ? fields.map((path) => String(path).split('.')[1]).filter(Boolean)
        : [];
      const keys = pointed?.length ? pointed.map((one) => one.key) : named;
      return `Bu kuralda soruya puan verilmez. Önce puanını sil: ${keys.join(', ')}.`;
    }
    if (reason === 'stage_config_invalid' && Array.isArray(fields)) {
      const names = fields
        .map((path) => settings[String(path).replace(/^config\./, '')]?.title)
        .filter(Boolean);
      if (names.length) return `Geçersiz ayar: ${names.join(', ')}.`;
    }
    return scoringProblem(err, 'Puanlama kaydedilemedi');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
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
    if (asks && !draft.reason.trim()) {
      setError(REASON_REQUIRED);
      return;
    }
    const date = (typed: string) => toRfc3339(typed) ?? null;
    const done = await save(
      async () => {
        onSaved(
          await questionsApi.updateStage(competition.id, stage.id, {
            ...(switched ? { strategy: method.strategy.key } : {}),
            ...(switched || !sameConfig(answer.config, saved.values)
              ? { config: answer.config }
              : {}),
            ...(draft.startsAt !== saved.startsAt ? { startsAt: date(draft.startsAt) } : {}),
            ...(draft.endsAt !== saved.endsAt ? { endsAt: date(draft.endsAt) } : {}),
            ...(draft.reason.trim() ? { reason: draft.reason.trim() } : {}),
          }),
        );
        notify.success('Puanlama kaydedildi');
      },
      { failed: `${competition.name}: puanlama kaydedilemedi`, why },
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
      <form className="space-y-4" noValidate onSubmit={(event) => void submit(event)}>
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
              value={draft.startsAt}
              onChange={(startsAt) => setDraft((typed) => ({ ...typed, startsAt }))}
            />
            <DatePicker
              label="Bitiş"
              value={draft.endsAt}
              onChange={(endsAt) => setDraft((typed) => ({ ...typed, endsAt }))}
            />
            <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
              Yalnız bu saatler arasındaki gönderimler yazılır.
              {'penaltyMinutes' in settings ? ' Ceza süresi başlangıçtan sayılır.' : ''}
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
        <SaveButton disabled={saving || !method}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</SaveButton>
      </form>
    </Drawer>
  );
}

/** What the history needs to say a change of the scoring in words. */
export type ScoringWords = { strategies: Strategy[]; questions: Question[] };

type Change = { field: string; from: unknown; to: unknown };

const ITEM_CHANGES: Record<string, string> = {
  'items.key': 'kodu değişti',
  'items.name': 'adı değişti',
  'items.position': 'sırası değişti',
};

const asConfig = (value: unknown): StageConfig =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as StageConfig)
    : {};

/** A setting's value in words: a choice's title, a list of them, a number, evet or hayır. */
function valueText(setting: Setting, value: unknown): string {
  if (Array.isArray(value)) {
    const titles = value.map(
      (one) => setting.items?.oneOf?.find((choice) => choice.const === one)?.title ?? String(one),
    );
    return titles.join(', sonra ') || 'yok';
  }
  const choice = setting.oneOf?.find((one) => one.const === value);
  if (choice?.title) return choice.title;
  if (typeof value === 'boolean') return value ? 'evet' : 'hayır';
  return typeof value === 'number' ? formatPoints(value) : 'yok';
}

/** What changed between two settings of a strategy, one line each. */
function configLines(strategy: Strategy | undefined, from: StageConfig, to: StageConfig): string[] {
  const general = ['Puanlama ayarları değişti'];
  if (!strategy) return general;
  const whole = (config: StageConfig) => ({
    ...strategy.presets.find((preset) => preset.config.preset === config.preset)?.config,
    ...config,
  });
  const [before, after] = [whole(from), whole(to)] as [StageConfig, StageConfig];
  // Another preset brings its own settings: it says it all
  const names = before.preset === after.preset ? Object.keys(after) : ['preset'];
  const lines = names.flatMap((name) => {
    const setting = strategy.configSchema.properties?.[name];
    if (typeof setting !== 'object' || JSON.stringify(before[name]) === JSON.stringify(after[name]))
      return [];
    return [
      `${setting.title ?? name}: ${valueText(setting, before[name])} → ${valueText(setting, after[name])}`,
    ];
  });
  return lines.length ? lines : general;
}

/** The field names of a change of the scoring, which `scoringLines` says. */
export const isScoringField = (field: string) =>
  ['strategy', 'config', 'startsAt', 'endsAt', 'items'].includes(field) ||
  field.startsWith('items.');

/**
 * A change of how a competition is scored, one line each, from the lifecycle record's `fields`
 * and `changes`: "D sorusu: puan 100 → 1000". What has no value there is named alone.
 */
export function scoringLines(
  data: CompetitionEvent['data'],
  { strategies, questions }: ScoringWords,
): string[] {
  const fields = Array.isArray(data.fields) ? data.fields.map(String) : [];
  const changes = new Map(
    (Array.isArray(data.changes) ? (data.changes as Change[]) : []).map((one) => [one.field, one]),
  );
  const question = questions.find((one) => one.id === data.itemId);
  const who = question ? `${question.key} sorusu` : 'Bir soru';
  const strategyOf = (key: unknown) => strategies.find((one) => one.key === key);
  const moment = (value: unknown) => (typeof value === 'string' ? when(value) : 'yok');
  const strategy = changes.get('strategy');
  return fields.filter(isScoringField).flatMap((field) => {
    const { from, to } = changes.get(field) ?? { from: undefined, to: undefined };
    switch (field) {
      case 'items':
        return [`${who} eklendi`];
      case 'items.archived':
        return [to === true ? `${who} kaldırıldı` : `${who} geri getirildi`];
      case 'items.config': {
        // A question without points of its own is worth 1
        const points = (value: unknown) => {
          const own = asConfig(value).points;
          return formatPoints(typeof own === 'number' ? own : 1);
        };
        return points(from) === points(to)
          ? [`${who}: puan ayarı değişti`]
          : [`${who}: puan ${points(from)} → ${points(to)}`];
      }
      case 'strategy': {
        const chosen = strategyOf(to);
        const preset = chosen?.presets.find(
          (one) => one.config.preset === asConfig(changes.get('config')?.to).preset,
        );
        const name = (one: Strategy | undefined, key: unknown) => one?.title ?? String(key ?? '');
        return [
          `Puanlama yöntemi: ${name(strategyOf(from), from)} → ${name(chosen, to)}${preset ? `: ${preset.title}` : ''}`,
        ];
      }
      case 'config': {
        // Said with the method it came with
        if (strategy) return [];
        const problems = strategies.find((one) => one.itemSchema);
        const of = asConfig(to).preset === undefined ? undefined : problems;
        return configLines(of, asConfig(from), asConfig(to));
      }
      case 'startsAt':
        return [`Başlangıç: ${moment(from)} → ${moment(to)}`];
      case 'endsAt':
        return [`Bitiş: ${moment(from)} → ${moment(to)}`];
      default:
        return ITEM_CHANGES[field] ? [`${who}: ${ITEM_CHANGES[field]}`] : [];
    }
  });
}

/** The line under the "Sorular" card's title: the rule and the contest's time. */
export function scoringSummary(stage: Stage, strategies: Strategy[]): string {
  const strategy = strategies.find((one) => one.key === stage.strategy);
  const preset = strategy?.presets.find((one) => one.config.preset === stage.config?.preset);
  const { startsAt, endsAt } = stage;
  const time =
    startsAt && endsAt
      ? `${when(startsAt)} – ${when(endsAt)}`
      : startsAt
        ? `${when(startsAt)} başlar, bitişi yok`
        : endsAt
          ? `${when(endsAt)} biter`
          : 'Yarışma saati yok';
  return [preset?.title, time].filter(Boolean).join(' · ');
}

/** What a rejected submission costs by the Stage's rule, in minutes; null without a penalty. */
export function penaltyMinutesOf(stage: Stage | null, strategies: Strategy[]): number | null {
  const strategy = strategies.find((one) => one.key === stage?.strategy);
  const preset = strategy?.presets.find((one) => one.config.preset === stage?.config?.preset);
  const value = stage?.config?.penaltyMinutes ?? preset?.config.penaltyMinutes;
  return typeof value === 'number' ? value : null;
}
