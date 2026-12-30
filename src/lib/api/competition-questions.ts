import type {
  Competition,
  CompetitionEntry,
  LeaderboardRow,
  TableVisibility,
} from './competitions';
import { ProblemError, coreFetch } from './core';

/**
 * core-backend docs/competitions.md "Questions and verdicts": a Stage scored from what became of
 * the submissions to its questions (core's Items). How it may be scored, and by which settings, is
 * core's to say (`strategies`).
 */
export type Setting = {
  title?: string;
  description?: string;
  type?: string;
  minimum?: number;
  maximum?: number;
  /** Bounds it may not be itself. */
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  default?: unknown;
  oneOf?: Choice[];
  items?: { oneOf?: Choice[]; enum?: unknown[] };
};
type Choice = { const: unknown; title?: string };
type Settings = Record<string, Setting | boolean>;
type Rule = {
  if?: { properties?: Record<string, { const?: unknown }> };
  then?: { properties?: Settings };
};
/** The part of a JSON Schema core uses for a setting. */
export type SettingsSchema = Rule & { properties?: Settings; allOf?: Rule[] };

export type StageConfig = Record<string, unknown>;

/** One of core's Scoring strategies, as its form is drawn. */
export type Strategy = {
  key: string;
  title: string;
  /** Ready settings, each with every setting it takes at its default. */
  presets: Array<{
    key: string;
    title: string;
    config: StageConfig;
    /** What a question takes by this one; without properties when nothing. */
    itemSchema?: SettingsSchema;
    /** Whether the Stage must have its start by it. */
    needsStart?: boolean;
  }>;
  configSchema: SettingsSchema;
  /** A question's settings by any preset; absent where there are no questions. */
  itemSchema?: SettingsSchema;
};

export type Stage = Competition['stages'][number];

/** What a task solved by its flag is worth: always the same, or less with every solve. */
export type TaskValue =
  | { type: 'static'; points: number }
  | {
      type: 'dynamic';
      initial: number;
      minimum: number;
      decay: number;
      function: 'linear' | 'logarithmic';
    };

export type Question = {
  id: string;
  /** Its place in the Stage's list from 1 on, the archived ones counted. */
  position: number;
  /** What the table calls it: "A". */
  key: string;
  name: string;
  /**
   * Its points, or by the IOI rules those of its parts; of a criterion its weight and the lowest
   * and highest a judge may give; of a task solved by its flag its value and how many wrong ones an
   * Entrant may try. Empty where it has none of its own.
   */
  config: {
    points?: number;
    subtasks?: number[];
    weight?: number;
    scale?: number[];
    value?: TaskValue;
    maxAttempts?: number;
  } & StageConfig;
  /** Taken out of the scoring; its verdicts are kept. */
  archivedAt?: string;
};

export type Verdict = 'accepted' | 'rejected' | 'compile_error';

export type VerdictEntry = CompetitionEntry & {
  itemId: string;
  verdict: Verdict;
  occurredAt: string;
};

/** What an Entrant did on one question. */
export type QuestionResult = NonNullable<LeaderboardRow['items']>[number];

export type QuestionInput = {
  key?: string;
  name?: string;
  config?: StageConfig;
  position?: number;
  archived?: boolean;
  /** Asked for once it changes a result somebody may have seen (400 `reason_required`). */
  reason?: string;
};

const stage = (id: string, stageId: string) =>
  `/v1/competitions/${encodeURIComponent(id)}/stages/${encodeURIComponent(stageId)}`;

export const questionsApi = {
  /** None from a core that scores by hand alone (404). */
  strategies: () =>
    coreFetch<Strategy[]>('/v1/competition-strategies').catch((err: unknown) => {
      if (err instanceof ProblemError && err.status === 404) return [];
      throw err;
    }),
  /**
   * `config` is the whole setting; a date of null is taken off. 409 `stage_changed`: nothing is
   * written, the Stage or a question changed after `configVersion`.
   */
  updateStage: (
    id: string,
    stageId: string,
    body: {
      /** Asks for no reason by itself. */
      name?: string;
      strategy?: string;
      config?: StageConfig;
      /** Takes the settings off every question in the same write; the archived ones keep theirs. */
      clearItemConfigs?: true;
      /** The Stage's the change was made on; a core that does not know it checks nothing. */
      configVersion?: number;
      startsAt?: string | null;
      endsAt?: string | null;
      visibility?: TableVisibility;
      /** With `frozen` alone, within the Stage's dates. */
      freezeAt?: string;
      /**
       * The Stage's `updatedAt` the change was made on, the text as it was read: another one now,
       * a change of `visibility` too, is 409 `stage_changed`.
       */
      basedOn?: string;
      reason?: string;
    },
  ) => coreFetch<Competition>(stage(id, stageId), { method: 'PATCH', body: JSON.stringify(body) }),
  /** In their order, the archived ones too. */
  list: (id: string, stageId: string) =>
    coreFetch<Question[]>(`${stage(id, stageId)}/items`, { cache: 'no-store' }),
  create: (id: string, stageId: string, body: QuestionInput) =>
    coreFetch<Question>(`${stage(id, stageId)}/items`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  update: (id: string, stageId: string, questionId: string, body: QuestionInput) =>
    coreFetch<Question>(`${stage(id, stageId)}/items/${encodeURIComponent(questionId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  /**
   * What became of one submission. `occurredAt` always goes along: core takes now for it only
   * while the Stage has an end. The same `key` with the same body writes one row.
   */
  addVerdict: (
    id: string,
    stageId: string,
    body: {
      entrantId: string;
      itemId: string;
      verdict: Verdict;
      /** What a rejected one got from each part, by the IOI rules; without it nothing. */
      subtasks?: number[];
      occurredAt: string;
    },
    key: string,
  ) =>
    coreFetch<CompetitionEntry>(`${stage(id, stageId)}/verdicts`, {
      method: 'POST',
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(body),
    }),
  /** Every ledger row, revoked ones too; past the read cache, which would hide another manager's. */
  entries: (id: string) =>
    coreFetch<CompetitionEntry[]>(`/v1/competitions/${encodeURIComponent(id)}/entries`, {
      cache: 'no-store',
    }),
};

const MANUAL = 'manual';
const PROBLEMS = 'problems';
/** core-backend docs/competition-judging.md "Scoring": what judges gave on the Stage's criteria. */
const RUBRIC = 'rubric';
/** core-backend docs/competition-flags.md: tasks solved by their flag. */
const CTF = 'ctf';
/** core-backend docs/competition-predictions.md: files of predictions against an answer key. */
const METRIC = 'metric';

export const presetOf = (config: StageConfig | undefined) => config?.preset;

/** The first Stage, which a Competition has at least. */
export const stageOf = (competition: Competition | null): Stage | null =>
  competition?.stages[0] ?? null;

/** Whether the Stage is scored from its questions, or from its tasks. */
export const asksQuestions = (stage: Pick<Stage, 'strategy'> | null) =>
  stage?.strategy === PROBLEMS || isFlagged(stage);

/** Whether the Stage's Items are tasks solved by their flag. */
export const isFlagged = (stage: Pick<Stage, 'strategy'> | null | undefined) =>
  stage?.strategy === CTF;

/** Whether the Stage is scored from the files of predictions its Entrants send. */
export const isPredicted = (stage: Pick<Stage, 'strategy'> | null | undefined) =>
  stage?.strategy === METRIC;

/** What the Items of a Stage scored by them are called. */
export const itemWords = (flagged: boolean) =>
  flagged
    ? { one: 'Görev', many: 'Görevler', of: 'görevi' }
    : { one: 'Soru', many: 'Sorular', of: 'sorusu' };

/** Whether judges score the Stage: its Items are criteria then. */
export const isJudged = (stage: Pick<Stage, 'strategy'> | null) => stage?.strategy === RUBRIC;

/** Whether a judge's points count by their distance from the judge's mean: below it is below 0. */
export const isZScored = (stage: Pick<Stage, 'strategy' | 'config'>) =>
  isJudged(stage) && stage.config?.normalization === 'zscore';

/** How many each judge puts in order, by the rule that has no criteria; null by any other. */
export const picksOf = ({ strategy, config }: Pick<Stage, 'strategy' | 'config'>): number | null =>
  strategy === RUBRIC && presetOf(config) === 'mlh-stack' ? Number(config?.picks ?? 3) : null;

/**
 * Whether the time of a submission counts to the second, so one typed in needs them. core does not
 * say it by rule: AtCoder's does.
 */
export const countsSeconds = (stage: Pick<Stage, 'config'> | null) =>
  presetOf(stage?.config) === 'atcoder';

/** The strategies this panel can draw: scores typed in, questions, judges, flags, predictions. */
export const drawable = (strategies: Strategy[]) =>
  strategies.filter(({ key }) => [MANUAL, PROBLEMS, RUBRIC, CTF, METRIC].includes(key));

/** Whether core scores questions. */
export const knowsQuestions = (strategies: Strategy[]) =>
  strategies.some(({ key }) => key === PROBLEMS);

/** One way to score a Stage: a strategy, by one of its presets where it has some. */
export type Method = {
  id: string;
  title: string;
  strategy: Strategy;
  config: StageConfig;
  itemSchema?: SettingsSchema;
  needsStart?: boolean;
};

/** The accusative of 1 to 10, after the apostrophe: "3'ü". */
const ACCUSATIVE = ['i', 'yi', 'ü', 'ü', 'i', 'yı', 'yi', 'i', 'u', 'u'];

/** What the judges do by a rule, where core's title is the name of whose rule it is. */
export function methodTitle(strategy: Pick<Strategy, 'key'>, config: StageConfig = {}) {
  if (strategy.key !== RUBRIC) return undefined;
  switch (presetOf(config)) {
    case 'devpost':
      return 'Jüri: eşit ağırlıklı kriterler (1–5)';
    case 'weighted':
      return 'Jüri: ağırlıklı kriterler';
    case 'mlh-stack': {
      const ending = ACCUSATIVE[Number(config.picks) - 1];
      return ending
        ? `Jüri: en iyi ${Number(config.picks)}'${ending} sıralama`
        : 'Jüri: en iyileri sıralama';
    }
    default:
      return undefined;
  }
}

export const methodsOf = (strategies: Strategy[]): Method[] =>
  drawable(strategies).flatMap((strategy) =>
    strategy.presets.length
      ? strategy.presets.map((preset) => ({
          id: `${strategy.key}/${preset.key}`,
          title: methodTitle(strategy, preset.config) ?? `${strategy.title}: ${preset.title}`,
          strategy,
          config: preset.config,
          itemSchema: preset.itemSchema ?? strategy.itemSchema,
          needsStart: preset.needsStart,
        }))
      : [{ id: strategy.key, title: strategy.title, strategy, config: {} }],
  );

export const methodOf = (methods: Method[], { strategy, config }: Stage) =>
  methods.find(
    (method) => method.strategy.key === strategy && presetOf(method.config) === presetOf(config),
  );

/**
 * The settings a config of that preset may have, by name: the schema's own, with what its rules
 * (`if` a preset, `then`) take out (`false`) or narrow.
 */
export function settingsOf(schema: SettingsSchema, config: StageConfig): Record<string, Setting> {
  const out: Record<string, Setting> = {};
  const take = (settings: Settings = {}) => {
    for (const [name, setting] of Object.entries(settings)) {
      if (setting === false) delete out[name];
      else if (typeof setting === 'object') {
        const items = { ...out[name]?.items, ...setting.items };
        out[name] = { ...out[name], ...setting, ...(Object.keys(items).length ? { items } : {}) };
      }
    }
  };
  take(schema.properties);
  for (const rule of [schema, ...(schema.allOf ?? [])]) {
    const asked = Object.entries(rule.if?.properties ?? {});
    if (asked.length && asked.every(([name, one]) => config[name] === one.const))
      take(rule.then?.properties);
  }
  return out;
}

/** What a setting of a list may hold, in the schema's order. */
export const choicesOf = ({ items }: Setting) =>
  (items?.oneOf ?? []).filter((choice) => !items?.enum || items.enum.includes(choice.const));

/**
 * What a question is worth by a method: points of its own, those of its parts, a task's value, or
 * nothing to say (each counts 1). Undefined for a method that is not known.
 */
export type Worth = 'points' | 'subtasks' | 'criterion' | 'task' | null | undefined;

export const worthOf = (method: Method | undefined): Worth => {
  if (!method) return undefined;
  const takes = method.itemSchema?.properties ?? {};
  if ('scale' in takes) return 'criterion';
  if ('value' in takes) return 'task';
  return 'points' in takes ? 'points' : 'subtasks' in takes ? 'subtasks' : null;
};

/** Whether a question has settings of another method. */
export const misfits = ({ config }: Pick<Question, 'config'>, worth: Worth) =>
  worth !== undefined &&
  ((worth !== 'points' && config.points !== undefined) ||
    (worth !== 'subtasks' && config.subtasks !== undefined) ||
    (worth !== 'criterion' && (config.weight ?? config.scale) !== undefined) ||
    (worth !== 'task' && (config.value ?? config.maxAttempts) !== undefined));

/** A question's parts by the IOI rules: one of 100 points where none are written. */
export const subtasksOf = ({ config }: Pick<Question, 'config'>): number[] =>
  config.subtasks?.length ? config.subtasks : [100];

/**
 * Whether a new list of parts gives other points where something may be written: that is read by
 * its place and stays as it was. More at the end changes none.
 */
export const changesParts = (from: number[], to: number[]) =>
  from.some((points, at) => points !== to[at]);

export const sumOf = (points: number[]) =>
  Math.round(points.reduce((sum, one) => sum + one, 0) * 1000) / 1000;

/** "A · Köprüler", or the key alone. */
export const questionTitle = ({ key, name }: Pick<Question, 'key' | 'name'>) =>
  name ? `${key} · ${name}` : key;

export const VERDICT_LABELS: Record<Verdict, string> = {
  accepted: 'Kabul',
  rejected: 'Ret',
  compile_error: 'Derleme hatası',
};

export const isVerdict = (entry: CompetitionEntry): entry is VerdictEntry =>
  Boolean(entry.verdict && entry.itemId && entry.occurredAt);

/** Of the rows one was brought back by, and the row itself, the last one alone. */
function lastRows(entries: CompetitionEntry[]): CompetitionEntry[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const firstOf = (entry: CompetitionEntry) => {
    let first = entry;
    while (first.restoresId && byId.has(first.restoresId)) first = byId.get(first.restoresId)!;
    return first.id;
  };
  const last = new Map<string, CompetitionEntry>();
  // The ledger is oldest first
  for (const entry of entries) last.set(firstOf(entry), entry);
  return [...last.values()];
}

const revokedIds = (entries: CompetitionEntry[]): ReadonlySet<string> =>
  new Set(entries.filter((entry) => entry.revokedAt).map((entry) => entry.id));

/**
 * The revoked verdicts that may come back: a submission counts once, so not one that is back
 * already, and of several rows of the same submission the last one alone.
 */
export const restorable = (entries: CompetitionEntry[]) =>
  revokedIds(lastRows(entries.filter(isVerdict)));

/**
 * The revoked scores that may come back: core never replaces a live score with one unasked, so
 * none of an Entrant who has one.
 */
export function restorableScores(entries: CompetitionEntry[]): ReadonlySet<string> {
  const scores = entries.filter((entry) => typeof entry.points === 'number' && !entry.verdict);
  const scored = new Set(scores.filter((one) => !one.revokedAt).map((one) => one.entrantId));
  return revokedIds(lastRows(scores).filter((entry) => !scored.has(entry.entrantId)));
}
