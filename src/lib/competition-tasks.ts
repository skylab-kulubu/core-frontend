import {
  presetOf,
  type Question,
  type StageConfig,
  type TaskValue,
} from '@/lib/api/competition-questions';
import type { HintInput, Task, TaskHint } from '@/lib/api/competition-flags';
import { formatPoints } from '@/lib/api/competitions';

/** What a task is worth that has no value of its own, by the Stage's preset (core's ctf.go). */
const defaultValue = (config: StageConfig | undefined): TaskValue =>
  presetOf(config) === 'ctfd-dynamic'
    ? { type: 'dynamic', initial: 500, minimum: 100, decay: 20, function: 'linear' }
    : { type: 'static', points: 100 };

export const taskValueOf = (
  { value }: Question['config'],
  stageConfig: StageConfig | undefined,
): TaskValue => value ?? defaultValue(stageConfig);

/** "100", or "500 → en az 100". */
export const taskPoints = (value: TaskValue) =>
  value.type === 'static'
    ? formatPoints(value.points)
    : `${formatPoints(value.initial)} → en az ${formatPoints(value.minimum)}`;

/** How a dynamic value drops; null of a static one. */
export const dropText = (value: TaskValue): string | null =>
  value.type === 'static'
    ? null
    : value.function === 'linear'
      ? `ilk çözümden sonra her çözümde ${formatPoints(value.decay)} düşer`
      : `ilk çözümden sonraki ${formatPoints(value.decay)} çözümde en aza iner, önce yavaş`;

/** A task's value in one line, for the history and for what a change takes out. */
export const taskValueText = (value: TaskValue) =>
  [taskPoints(value), dropText(value)].filter(Boolean).join(', ');

/** What a task's form holds, as it is typed. */
export type TaskDraft = {
  type: TaskValue['type'];
  points: string;
  initial: string;
  minimum: string;
  decay: string;
  function: 'linear' | 'logarithmic';
  /** How many wrong flags an Entrant may try; empty for any number. */
  maxAttempts: string;
};

export function taskDraft(
  config: Question['config'],
  stageConfig: StageConfig | undefined,
): TaskDraft {
  const value = taskValueOf(config, stageConfig);
  const dynamic = value.type === 'dynamic' ? value : null;
  return {
    type: value.type,
    points: String(value.type === 'static' ? value.points : value.initial),
    initial: String(dynamic?.initial ?? (value.type === 'static' ? value.points : 500)),
    minimum: String(dynamic?.minimum ?? 100),
    decay: String(dynamic?.decay ?? 20),
    function: dynamic?.function ?? 'linear',
    maxAttempts: config.maxAttempts ? String(config.maxAttempts) : '',
  };
}

/** A whole number as it is typed: "1000", or "1.000" as the panel writes it; null for any other. */
function whole(text: string, from: number, to: number): number | null {
  const typed = text.trim();
  const plain = /^\d{1,3}(\.\d{3})+$/.test(typed) ? typed.replaceAll('.', '') : typed;
  return /^\d{1,9}$/.test(plain) && Number(plain) >= from && Number(plain) <= to
    ? Number(plain)
    : null;
}

const MAX_POINTS = 1_000_000;
const MAX_DECAY = 10_000;
const MAX_ATTEMPTS = 1000;

/** The typed value and limit as core takes them, or what is wrong with them. */
export function readTask(
  draft: TaskDraft,
  stageConfig: StageConfig | undefined,
): { config: Question['config'] } | { problem: string } {
  const range = (name: string, to: number) => ({
    problem: `${name}: 1 ile ${formatPoints(to)} arasında bir tam sayı yaz.`,
  });
  let value: TaskValue;
  if (draft.type === 'static') {
    const points = whole(draft.points, 1, MAX_POINTS);
    if (points === null) return range('Puan', MAX_POINTS);
    value = { type: 'static', points };
  } else {
    const initial = whole(draft.initial, 1, MAX_POINTS);
    if (initial === null) return range('Başlangıç puanı', MAX_POINTS);
    const minimum = whole(draft.minimum, 1, MAX_POINTS);
    if (minimum === null) return range('En az puan', MAX_POINTS);
    if (minimum > initial) return { problem: 'En az puan, başlangıç puanından büyük olamaz.' };
    const decay = whole(draft.decay, 1, MAX_DECAY);
    if (decay === null) return range('Düşüş', MAX_DECAY);
    value = { type: 'dynamic', initial, minimum, decay, function: draft.function };
  }
  const maxAttempts = draft.maxAttempts.trim() ? whole(draft.maxAttempts, 0, MAX_ATTEMPTS) : 0;
  if (maxAttempts === null)
    return {
      problem: `Yanlış deneme hakkı: en çok ${formatPoints(MAX_ATTEMPTS)}; boşsa sınırsız.`,
    };
  return {
    config: {
      // The method's own value is left to the method, as a question without points is
      ...(sameValue(value, defaultValue(stageConfig)) ? {} : { value }),
      ...(maxAttempts ? { maxAttempts } : {}),
    },
  };
}

const sameValue = (a: TaskValue, b: TaskValue) =>
  taskValueText(a) === taskValueText(b) && a.type === b.type;

/** Whether two settings of a task score it the same. */
export const sameTask = (
  a: Question['config'],
  b: Question['config'],
  stageConfig: StageConfig | undefined,
) =>
  sameValue(taskValueOf(a, stageConfig), taskValueOf(b, stageConfig)) &&
  (a.maxAttempts ?? 0) === (b.maxAttempts ?? 0);

/** Whether the task can be solved: `unreadable` flags were stored with a key core no longer has. */
export const flagState = ({ ready, flags }: Pick<Task, 'ready' | 'flags'>) =>
  ready ? 'set' : flags.length ? 'unreadable' : 'none';

/** What is known of the saved flags: "sabit metin; düzenli ifade, büyük/küçük harf fark etmez". */
export const flagsText = (flags: Task['flags']) =>
  flags
    .map(
      ({ type, caseInsensitive }) =>
        `${type === 'regex' ? 'düzenli ifade' : 'sabit metin'}${caseInsensitive ? ', büyük/küçük harf fark etmez' : ''}`,
    )
    .join('; ');

/** A hint in the form; `row` tells the rows apart while they are typed. */
export type HintDraft = { row: string; id?: string; cost: string; text: string };

export const hintDraft = ({ id, cost, text }: TaskHint): HintDraft => ({
  row: id,
  id,
  cost: String(cost),
  text,
});

/**
 * What was typed, on the hints as they are read again: one an Entrant has opened meanwhile is as
 * it was saved, one that is gone is gone, and one somebody else added comes along.
 */
export function rebasedHints(typed: HintDraft[], base: TaskHint[], now: TaskHint[]): HintDraft[] {
  const kept = typed.flatMap((draft) => {
    if (!draft.id) return [draft];
    const saved = now.find((one) => one.id === draft.id);
    if (!saved) return [];
    return [saved.openedBy ? hintDraft(saved) : draft];
  });
  const missing = now.filter(
    (one) =>
      !kept.some(({ id }) => id === one.id) &&
      (one.openedBy > 0 || !base.some(({ id }) => id === one.id)),
  );
  return [...kept, ...missing.map(hintDraft)];
}

/** The typed hints as core takes them, or what is wrong with one. */
export function readHints(
  typed: HintDraft[],
  maxCost: number,
): { hints: HintInput[] } | { problem: string } {
  const hints: HintInput[] = [];
  for (const [at, { id, cost, text }] of typed.entries()) {
    if (!text.trim()) return { problem: `${at + 1}. ipucunun metnini yaz.` };
    const points = cost.trim() ? whole(cost, 0, maxCost) : 0;
    if (points === null)
      return {
        problem: `${at + 1}. ipucunun bedeli: 0 ile ${formatPoints(maxCost)} arasında bir tam sayı yaz.`,
      };
    hints.push({ ...(id ? { id } : {}), cost: points, text: text.trim() });
  }
  return { hints };
}
