import type { Competition, CompetitionEntry, LeaderboardRow } from './competitions';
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
  presets: Array<{ key: string; title: string; config: StageConfig }>;
  configSchema: SettingsSchema;
  /** A question's settings; absent where there are none to ask. */
  itemSchema?: SettingsSchema;
};

export type Stage = Competition['stages'][number];

export type Question = {
  id: string;
  /** Its place in the Stage's list from 1 on, the archived ones counted. */
  position: number;
  /** What the table calls it: "A". */
  key: string;
  name: string;
  /** Its points, or by the IOI rules those of its parts; empty where it has none of its own. */
  config: { points?: number; subtasks?: number[] } & StageConfig;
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
  /** `config` is the whole setting; a date of null is taken off. */
  updateStage: (
    id: string,
    stageId: string,
    body: {
      strategy?: string;
      config?: StageConfig;
      startsAt?: string | null;
      endsAt?: string | null;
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
  /** A revoked verdict comes back as a new row; 409 `competition_conflict`: it already has. */
  restoreVerdict: (id: string, entryId: string, reason: string) =>
    coreFetch<CompetitionEntry>(
      `/v1/competitions/${encodeURIComponent(id)}/entries/${encodeURIComponent(entryId)}/restore`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),
};

const MANUAL = 'manual';
const PROBLEMS = 'problems';

/** The Stage on screen: a Competition has one for now. */
export const stageOf = (competition: Competition | null): Stage | null =>
  competition?.stages[0] ?? null;

/** Whether the Stage is scored from its questions. */
export const asksQuestions = (stage: Pick<Stage, 'strategy'> | null) =>
  stage?.strategy === PROBLEMS;

/** The strategies this panel can draw: scores typed in, and questions. */
export const drawable = (strategies: Strategy[]) =>
  strategies.filter(({ key }) => key === MANUAL || key === PROBLEMS);

/** Whether core scores questions. */
export const knowsQuestions = (strategies: Strategy[]) =>
  strategies.some(({ key }) => key === PROBLEMS);

/** One way to score a Stage: a strategy, by one of its presets where it has some. */
export type Method = { id: string; title: string; strategy: Strategy; config: StageConfig };

export const methodsOf = (strategies: Strategy[]): Method[] =>
  drawable(strategies).flatMap((strategy) =>
    strategy.presets.length
      ? strategy.presets.map((preset) => ({
          id: `${strategy.key}/${preset.key}`,
          title: `${strategy.title}: ${preset.title}`,
          strategy,
          config: preset.config,
        }))
      : [{ id: strategy.key, title: strategy.title, strategy, config: {} }],
  );

const presetOf = (config: StageConfig | undefined) => config?.preset;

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
 * What a question is worth by a rule: points of its own, those of its parts, or nothing to say
 * (by the ICPC rules each is worth 1). core does not say it by preset.
 */
export const worthOf = (config: StageConfig | undefined): 'points' | 'subtasks' | null =>
  presetOf(config) === 'icpc' ? null : presetOf(config) === 'ioi' ? 'subtasks' : 'points';

/** A question's parts by the IOI rules: one of 100 points where none are written. */
export const subtasksOf = ({ config }: Pick<Question, 'config'>): number[] =>
  config.subtasks?.length ? config.subtasks : [100];

/**
 * Whether what was written for a question's parts, read by their place in the list, would be read
 * for another part of a new list: one put in between, taken out or moved. More at the end moves
 * none, and neither do the points of a single part.
 */
export function movesParts(from: number[], to: number[]): boolean {
  const changed = from.filter((points, at) => at < to.length && points !== to[at]).length;
  return from.length === to.length ? changed > 1 : changed > 0;
}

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

/**
 * The revoked verdicts that may come back: a submission counts once, so not one that is back
 * already, and of several rows of the same submission the last one alone.
 */
export function restorable(entries: CompetitionEntry[]): ReadonlySet<string> {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const submissionOf = (entry: CompetitionEntry) => {
    let first = entry;
    while (first.restoresId && byId.has(first.restoresId)) first = byId.get(first.restoresId)!;
    return first.id;
  };
  const last = new Map<string, CompetitionEntry>();
  // The ledger is oldest first
  for (const entry of entries) if (isVerdict(entry)) last.set(submissionOf(entry), entry);
  return new Set([...last.values()].filter((entry) => entry.revokedAt).map((entry) => entry.id));
}

/** The minutes a solved question cost by a rule that adds them up; null under any other. */
export function questionPenalty(
  { solved, attempts, minute }: QuestionResult,
  penaltyMinutes: number | null,
): number | null {
  return solved && minute !== undefined && penaltyMinutes !== null
    ? minute + (attempts - 1) * penaltyMinutes
    : null;
}
