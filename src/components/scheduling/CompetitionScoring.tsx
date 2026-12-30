'use client';

import { Button, cn, useToast } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { Switch } from '@/components/chrome/Switch';
import { TextArea } from '@/components/chrome/TextArea';
import { DatePicker } from '@/components/forms/DatePicker';
import { ReasonNote } from '@/components/scheduling/CompetitionAdjustments';
import {
  asksQuestions,
  choicesOf,
  isFlagged,
  isJudged,
  isPredicted,
  isZScored,
  itemWords,
  methodOf,
  methodTitle,
  methodsOf,
  picksOf,
  presetOf,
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
import { KEPT_NOTE, KEPT_SETTINGS, isError } from '@/lib/competition-predictions';
import { itemTitle, ruleTitle, valueText, when, worthText } from '@/lib/competition-scoring';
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

export const isStageChanged = (err: unknown) =>
  err instanceof ProblemError && err.code === 'stage_changed';

/** Why a drawer or a question of the scoring was refused. */
export function scoringProblem(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message === REASON_REQUIRED) return REASON_REQUIRED;
  if (err instanceof ProblemError) {
    if (err.code === 'competition_status') return 'Yarışma iptal edilmiş; puanlaması değişmez.';
    if (err.code === 'stage_changed')
      return 'Puanlama ya da sorular bu arada değişti. Güncel hâline bakıp yeniden kaydet.';
    if (err.code === 'item_not_found') return 'Bu arada kaldırılmış; liste yenilendi.';
    if (err.code === 'predictions_exist') return KEPT_NOTE;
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

/** Of a `stage_changed` after which the competition could not be read either. */
export const CHANGED_UNREAD =
  'Bu arada değişti ama güncel hâli okunamadı. Biraz sonra yeniden kaydet.';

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

/** What somebody else has saved in a field changed here too: saving again writes over it. */
export function SavedNow({ id, text }: { id: string; text: string }) {
  return (
    <p id={id} className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
      Şimdi kayıtlı: {text}
    </p>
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
  savedNow,
  onChange,
}: {
  setting: Setting;
  value: unknown;
  savedNow?: string;
  onChange: (value: unknown[]) => void;
}) {
  const nowId = useId();
  const rules = choicesOf(setting).filter((rule) => rule.const !== SHARED);
  const shared = choicesOf(setting).find((rule) => rule.const === SHARED);
  const chain = chainOf(value);
  if (!rules.length) return null;
  return (
    <fieldset className="space-y-1" aria-describedby={savedNow ? nowId : undefined}>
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
                {ruleTitle(one)}
              </option>
            ))}
          <option value={SHARED}>{shared?.title ?? 'Eşitler aynı dereceyi paylaşır'}</option>
        </Select>
      ))}
      {savedNow ? <SavedNow id={nowId} text={savedNow} /> : null}
    </fieldset>
  );
}

const isNumber = ({ type }: Setting) => type === 'integer' || type === 'number';

/** What is wrong with a number typed for a setting; null when core takes it. */
function numberProblem(setting: Setting, text: string): string | null {
  const value = parsePoints(text);
  const { title = 'Ayar', exclusiveMinimum, exclusiveMaximum } = setting;
  const [minimum, maximum] = [
    setting.minimum ?? exclusiveMinimum,
    setting.maximum ?? exclusiveMaximum,
  ];
  if (value === null || (setting.type === 'integer' && !Number.isInteger(value)))
    return `${title}: ${setting.type === 'integer' ? 'tam sayı' : 'sayı'} yaz.`;
  if (
    (minimum !== undefined && value < minimum) ||
    (maximum !== undefined && value > maximum) ||
    value === exclusiveMinimum ||
    value === exclusiveMaximum
  )
    return minimum !== undefined && maximum !== undefined
      ? `${title}: ${formatPoints(minimum)} ile ${formatPoints(maximum)} arasında olmalı.`
      : `${title} bu aralığın dışında olamaz.`;
  return null;
}

/** The settings of a method, drawn from core's schema. */
function SettingFields({
  settings,
  values,
  kept = [],
  keptId,
  savedNow,
  onChange,
}: {
  settings: Record<string, Setting>;
  values: StageConfig;
  /** Those that do not change any more, and the id of why. */
  kept?: readonly string[];
  keptId?: string;
  /** What somebody else has saved in a setting changed here too, in words. */
  savedNow: (name: string) => string | undefined;
  onChange: (name: string, value: unknown) => void;
}) {
  const noteId = useId();
  return Object.entries(settings).map(([name, setting]) => {
    // The preset is the method picked above
    if (name === 'preset') return null;
    const label = setting.title ?? name;
    const theirs = savedNow(name);
    if (name === 'tieChain')
      return (
        <TieRules
          key={name}
          setting={setting}
          value={values[name]}
          savedNow={theirs}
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
          hint={theirs ? `Şimdi kayıtlı: ${theirs}` : setting.description}
        />
      );
    if (!isNumber(setting) && !setting.oneOf) return null;
    const value = values[name];
    const [hintId, nowId] = [`${noteId}-${name}`, `${noteId}-${name}-now`];
    const stays = kept.includes(name);
    const described = [setting.description && hintId, theirs && nowId, stays && keptId]
      .filter(Boolean)
      .join(' ');
    return (
      <div key={name} className="space-y-1">
        {setting.oneOf ? (
          <label className="block space-y-1">
            <FieldLabel>{label}</FieldLabel>
            <Select
              aria-describedby={described || undefined}
              disabled={stays}
              value={String(value ?? '')}
              onChange={(change) => onChange(name, change.target.value)}
            >
              {setting.oneOf.map((one) => (
                <option key={String(one.const)} value={String(one.const)}>
                  {one.title}
                </option>
              ))}
            </Select>
          </label>
        ) : (
          <label className="flex flex-col items-start gap-1">
            <FieldLabel>{label}</FieldLabel>
            <Field
              inputMode={setting.type === 'integer' ? 'numeric' : 'decimal'}
              aria-describedby={described || undefined}
              disabled={stays}
              className="w-32 tabular-nums"
              value={typeof value === 'number' ? pointsText(value) : String(value ?? '')}
              onChange={(typed) => onChange(name, typed.target.value)}
            />
          </label>
        )}
        {theirs ? <SavedNow id={nowId} text={theirs} /> : null}
        {setting.description ? (
          <p id={hintId} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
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
  task: 'Sonra her görev yöntemin kendi değerini alır; yenilerini Görevler bölümünden yaz.',
  criterion:
    'Sonra her kriterin ağırlığı 1, puan aralığı 1–10 olur; yenilerini Kriterler bölümünden yaz.',
  none: 'Sonra her soru 1 sayılır.',
};
const AFTER_CLEARING_JUDGED = 'Sonra her kriter 1–5 arası puanlanır, ağırlıkları aynı olur.';

/** Of the rows written by a method that is left. */
const KEPT: Record<string, string> = {
  manual: 'Elle yazılan puanlar silinmez ama artık sayılmaz. Bu yönteme dönersen yeniden sayılır.',
  problems: 'Yazılan gönderimler silinmez ama artık sayılmaz. Sorulara dönersen yeniden sayılır.',
  ctf: 'Çözümler silinmez ama artık sayılmaz. Görevlere dönersen yeniden sayılır.',
  rubric: 'Jürinin verdiği puanlar silinmez ama artık sayılmaz. Jüriye dönersen yeniden sayılır.',
};

/** Of the points judges gave, once a criterion's scale is another. */
export const RESCALED =
  'Yeni aralığın dışındaki puanlar sayılmaz, içindekiler olduğu gibi sayılır. Eski ayara dönersen yeniden sayılır.';

/** What of the judges' work another way of judging leaves out; null when it is all counted. */
function leftOut(stage: Stage, method: Method, picksNow: number | null): string | null {
  const picked = picksOf(stage);
  if (picked === null && picksNow === null)
    return presetOf(stage.config) === presetOf(method.config) ? null : RESCALED;
  if (picked === null)
    return 'Kriterlere verilen puanlar bu yöntemde sayılmaz. Eski yönteme dönersen yeniden sayılır.';
  if (picksNow === null)
    return 'Jürinin verdiği sıralar bu yöntemde sayılmaz. Eski yönteme dönersen yeniden sayılır.';
  return picksNow < picked
    ? `Jürinin ${formatPoints(picksNow)}. sıradan sonraki seçimleri sayılmaz. Eski ayara dönersen yeniden sayılır.`
    : null;
}

/** Where the Items are taken out, which the judges' ranking has none of. */
const TAKE_OUT: Record<string, string> = {
  manual:
    'Aşamanın eski soruları var; önce kriterli bir yöntem seçip kaydet, sonra kriterleri kaldır.',
  problems: 'Önce Sorular bölümünden soruları kaldır.',
  ctf: 'Önce Görevler bölümünden görevleri kaldır.',
  rubric: 'Önce Kriterler bölümünden kriterleri kaldır.',
};

/** The same setting; a number typed again is a text, and a choice stays one. */
const sameValue = (name: string, a: unknown, b: unknown) => {
  const plain = (value: unknown) =>
    typeof value === 'string' ? (parsePoints(value) ?? value) : value;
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

/**
 * The fields both have changed since `from`, each its own way: a setting by its name, once both
 * have the same method.
 */
function clashesOf(typed: Draft, from: Draft, to: Draft, methods: Method[]): string[] {
  const clashes = (['methodId', 'startsAt', 'endsAt'] as const).filter(
    (name) => typed[name] !== from[name] && to[name] !== from[name] && typed[name] !== to[name],
  );
  const now = rebased(typed, from, to, methods);
  if (now.methodId !== to.methodId) return clashes;
  const began =
    typed.methodId === from.methodId
      ? from.values
      : (methods.find(({ id }) => id === typed.methodId)?.config ?? {});
  const settings = Object.keys(to.values).filter(
    (name) =>
      !sameValue(name, now.values[name], to.values[name]) &&
      !sameValue(name, to.values[name], began[name]),
  );
  return [...clashes, ...settings];
}

/** How the competition is scored: the method, its settings and the contest's time. */
export function ScoringDrawer({
  competition,
  stage,
  strategies,
  questions,
  questionsVersion,
  ledger,
  judged = false,
  kept = false,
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
  /** Whether judges have scored somebody, which is not in the ledger; null while that is unread. */
  judged?: boolean | null;
  /** Predictions came: the method, the metric and the public share stay. */
  kept?: boolean;
  open: boolean;
  onClose: () => void;
  onSaved: (competition: Competition) => void;
  /**
   * Reads the competition and its questions again: they changed under the drawer, or may have.
   * Resolves to whether the competition was read.
   */
  onRefused: () => Promise<boolean>;
}) {
  const notify = useNotify();
  const methods = methodsOf(strategies);
  const now = methodOf(methods, stage);
  const saved = draftOf(stage, now);
  const [draft, setDraft] = useState(saved);
  // The scoring the draft was typed on
  const [base, setBase] = useState(saved);
  // The fields somebody else has saved another way since
  const [clashes, setClashes] = useState<string[]>([]);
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
      setClashes([]);
      setRefused(null);
      setAsked(false);
    }
  } else if (open && JSON.stringify(base) !== JSON.stringify(saved)) {
    setDraft(rebased(draft, base, saved, methods));
    setClashes([...clashes, ...clashesOf(draft, base, saved, methods)]);
    setBase(saved);
  }
  // Somebody's prediction came while another one was picked here
  const changed = KEPT_SETTINGS.filter(
    (name) => !sameValue(name, draft.values[name], saved.values[name]),
  );
  if (kept && (draft.methodId !== saved.methodId || changed.length))
    setDraft({
      ...draft,
      methodId: saved.methodId,
      values:
        draft.methodId === saved.methodId
          ? {
              ...draft.values,
              ...Object.fromEntries(changed.map((name) => [name, saved.values[name]])),
            }
          : saved.values,
    });
  const { saving, error, setError, save } = useDrawerSave(open);
  const method = methods.find(({ id }) => id === draft.methodId);
  const settings = method ? settingsOf(method.strategy.configSchema, method.config) : {};
  const byJudges = method !== undefined && isJudged({ strategy: method.strategy.key });
  const questionsAsked = !byJudges && method?.strategy.itemSchema !== undefined;
  const predicted = method !== undefined && isPredicted({ strategy: method.strategy.key });
  const timed = questionsAsked || predicted;
  // Typed for the questions, then hidden with them: not sent
  const { startsAt, endsAt } = timed ? draft : saved;
  // By one method all questions have the same settings, and every method takes one without any
  const live = questions?.filter((one) => !one.archivedAt) ?? [];
  const pointed = live.filter((one) => Object.keys(one.config).length);
  const wereCriteria = isJudged(stage);
  // A prediction there is asks for it too, before the competition runs as well
  const asks =
    asked || kept || asksReason(competition, ledger) || (wereCriteria && judged !== false);
  const switched = method !== undefined && method.strategy.key !== stage.strategy;
  // Questions and tasks are scored from the same submissions
  const keepsVerdicts =
    method !== undefined &&
    asksQuestions(stage) &&
    asksQuestions({ strategy: method.strategy.key });
  const flagged = method !== undefined && isFlagged({ strategy: method.strategy.key });
  const written = wereCriteria
    ? asked || judged !== false
    : (ledger?.some((entry) => !entry.revokedAt) ?? false);
  const picks = method && picksOf({ strategy: method.strategy.key, config: method.config });
  // Typed, so not yet a number maybe
  const picksNow = picks === null ? null : parsePoints(String(draft.values.picks ?? picks));
  const lost =
    method && byJudges && wereCriteria && written
      ? leftOut(stage, method, picks ? (picksNow ?? picks) : null)
      : null;
  const titleOf = (one: Method, config: StageConfig) =>
    methodTitle(one.strategy, config) ?? one.title;
  const dirty =
    draft.methodId !== saved.methodId ||
    !sameConfig(draft.values, saved.values) ||
    startsAt !== saved.startsAt ||
    endsAt !== saved.endsAt;
  const clears = dirty && refused !== null && refused === draft.methodId;

  const notes = useId();
  /** What is saved now in a field both have changed, until it says the same. */
  const theirs = (name: 'methodId' | 'startsAt' | 'endsAt') => {
    if (!clashes.includes(name) || draft[name] === saved[name]) return undefined;
    if (name === 'methodId') return now && titleOf(now, saved.values);
    return saved[name] ? when(toRfc3339(saved[name])!) : 'yok';
  };
  const theirSetting = (name: string) => {
    if (!clashes.includes(name) || draft.methodId !== saved.methodId) return undefined;
    if (sameValue(name, draft.values[name], saved.values[name])) return undefined;
    const value = saved.values[name];
    // No rule at all says what `shared` says
    return valueText(
      settings[name],
      name === 'tieChain' && !chainOf(value).length ? [SHARED] : value,
    );
  };
  const [methodNow, startNow, endNow] = [theirs('methodId'), theirs('startsAt'), theirs('endsAt')];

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
    if (reason === 'stage_freeze_invalid') {
      const at = stage.freezeAt ? ` (${when(stage.freezeAt)})` : '';
      return `Tablonun donma anı${at} yeni tarihlerin dışında kalıyor. Önce Sıralama'daki "Değiştir" ile başka bir seçim yap, sonra tarihi kaydet.`;
    }
    const scored = { strategy: method?.strategy.key ?? '', config: draft.values };
    if (reason === 'normalization_required' && (isError(scored) || isZScored(scored)))
      return `${isError(scored) ? 'Hata ölçütünün puanı' : 'Z-puanı'} birleşik sonuçta yalnız "En düşük 0, en yüksek 100" ile sayılır. Önce Birleşik sonuç'ta puanların sayımını değiştir.`;
    if (reason === 'item_config_invalid')
      return wereCriteria
        ? 'Bu kural, kriterlerin şimdiki ağırlık ve puan aralıklarını almıyor.'
        : 'Bu kural, soruların şimdiki puanlarını almıyor.';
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
    if (picks && live.length) {
      setError(`Bu yöntemde kriter olmaz. ${TAKE_OUT[stage.strategy] ?? ''}`.trim());
      return;
    }
    const reason = draft.reason.trim();
    if (asks && !reason) {
      setError(REASON_REQUIRED);
      return;
    }
    const date = (typed: string) => toRfc3339(typed) ?? null;
    const configures = switched || !sameConfig(answer.config, saved.values);
    // Had the scoring changed since, a date too, core refuses by the version: nobody's change is
    // written over unseen. The points go by the questions listed as losing theirs.
    const version = clear ? (questionsVersion ?? stage.configVersion) : stage.configVersion;
    let reread = true;
    const done = await save(
      async () => {
        try {
          onSaved(
            await questionsApi.updateStage(competition.id, stage.id, {
              ...(switched ? { strategy: method.strategy.key } : {}),
              ...(configures ? { config: answer.config } : {}),
              // core takes no other for them
              ...(byJudges && stage.visibility && stage.visibility !== 'hidden'
                ? { visibility: 'hidden' as const }
                : {}),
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
          reread = await onRefused();
          throw err;
        }
        notify.success('Puanlama kaydedildi');
      },
      {
        failed: `${competition.name}: puanlama kaydedilemedi`,
        why: (err) =>
          clear && unanswered(err)
            ? 'Yanıt gelmedi; puanlar silinmiş ve kural değişmiş olabilir. Yeniden kaydedebilirsin.'
            : !reread && isStageChanged(err)
              ? CHANGED_UNREAD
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
        <div className="space-y-1">
          <label className="block space-y-1">
            <FieldLabel>Yöntem</FieldLabel>
            <Select
              aria-describedby={
                [methodNow && `${notes}-method`, kept && `${notes}-kept`]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              disabled={kept}
              value={draft.methodId}
              onChange={(change) => pick(change.target.value)}
            >
              {method ? null : <option value="">Seç</option>}
              {methods.map((one) => (
                <option key={one.id} value={one.id}>
                  {titleOf(one, one === method ? draft.values : one.config)}
                </option>
              ))}
            </Select>
          </label>
          {methodNow ? <SavedNow id={`${notes}-method`} text={methodNow} /> : null}
          {kept ? (
            <p id={`${notes}-kept`} className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
              {KEPT_NOTE}
            </p>
          ) : null}
        </div>
        {switched && written && !keepsVerdicts && KEPT[stage.strategy] ? (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>{KEPT[stage.strategy]}</p>
        ) : null}
        {lost ? <p className={cn('text-warning', TEXT_SECONDARY)}>{lost}</p> : null}
        {byJudges ? (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            Puanları jüri verir. Tablo, sonuç ilan edilene kadar yalnız yöneticilere açık.
          </p>
        ) : null}
        {switched && !picks && live.length && (byJudges || wereCriteria) ? (
          <p className={cn('text-secondary-foreground break-words', TEXT_SECONDARY)}>
            {byJudges
              ? `${itemWords(isFlagged(stage)).many} kriter`
              : `Kriterler ${flagged ? 'görev' : 'soru'}`}{' '}
            olur: {live.map(itemTitle).join(', ')}. Gerekmeyeni sonra kaldır.
          </p>
        ) : null}
        {method ? (
          <SettingFields
            settings={settings}
            values={draft.values}
            kept={kept ? KEPT_SETTINGS : undefined}
            keptId={`${notes}-kept`}
            savedNow={theirSetting}
            onChange={(name, value) =>
              setDraft((typed) => ({ ...typed, values: { ...typed.values, [name]: value } }))
            }
          />
        ) : null}
        {timed ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <DatePicker
                label="Başlangıç"
                value={startsAt}
                onChange={(next) => setDraft((typed) => ({ ...typed, startsAt: next }))}
                aria-describedby={startNow ? `${notes}-start` : undefined}
              />
              {startNow ? <SavedNow id={`${notes}-start`} text={startNow} /> : null}
            </div>
            <div className="space-y-1">
              <DatePicker
                label="Bitiş"
                value={endsAt}
                onChange={(next) => setDraft((typed) => ({ ...typed, endsAt: next }))}
                aria-describedby={endNow ? `${notes}-end` : undefined}
              />
              {endNow ? <SavedNow id={`${notes}-end`} text={endNow} /> : null}
            </div>
            <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
              {flagged
                ? 'Bayraklar yalnız yarışma sürerken, bu saatler arasında denenir.'
                : predicted
                  ? 'Tahminler yarışma açıkken ya da sürerken, yalnız bu saatler arasında gönderilir.'
                  : 'Yalnız bu saatler arasındaki gönderimler yazılır.'}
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
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        {clears && method ? (
          <div className="border-destructive/40 space-y-2 rounded-md border p-3">
            <p className="text-foreground text-sm break-words">
              {pointed.length
                ? `Kuralı değiştirmek için şu ${wereCriteria ? 'ayarlar' : 'puanlar'} silinir: ${pointed
                    .map(
                      (one) =>
                        `${wereCriteria ? itemTitle(one) : one.key} ${worthText(one.config)}`,
                    )
                    .join(', ')}.`
                : `Kuralı değiştirmek için ${wereCriteria ? 'kriterlerin ayarları' : 'soruların puanları'} silinir.`}{' '}
              {byJudges && !worthOf(method)
                ? AFTER_CLEARING_JUDGED
                : AFTER_CLEARING[worthOf(method) ?? 'none']}{' '}
              Silinenler Geçmiş’te kalır.
            </p>
            <Button
              type="button"
              className={BUTTON_TEXT}
              size="sm"
              variant="destructive"
              disabled={saving}
              onClick={() => void submit(true)}
            >
              {wereCriteria ? 'Ayarları' : 'Puanları'} sil ve kaydet
            </Button>
          </div>
        ) : null}
        {/* The keyboard stays on it while it waits */}
        <SaveButton focusableWhenDisabled disabled={saving || !method}>
          {saving ? 'Kaydediliyor…' : 'Kaydet'}
        </SaveButton>
      </form>
    </Drawer>
  );
}
