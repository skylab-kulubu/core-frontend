import {
  itemWords,
  methodTitle,
  type Question,
  type Setting,
  type Stage,
  type StageConfig,
  type Strategy,
} from '@/lib/api/competition-questions';
import {
  VISIBILITY_LABELS,
  formatPoints,
  type CompetitionEvent,
  type TableVisibility,
} from '@/lib/api/competitions';
import { taskPoints, taskValueText } from '@/lib/competition-tasks';

/** A moment of a competition: "23 Ara 14:05". */
export const when = (iso: string, seconds = false) =>
  new Date(iso).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Istanbul',
    ...(seconds ? { second: '2-digit' } : {}),
  });

/** The points of a question's parts: "10 + 30 + 60". */
export const partsText = (points: number[]) => points.map(formatPoints).join(' + ');

/** The lowest and highest a judge may give: "1–10". */
export const scaleText = (scale: number[] = [1, 10]) => scale.map(formatPoints).join('–');

/**
 * A question's own points: "100", or those of its parts; of a criterion "ağırlık 3, 1–5", of a task
 * "500 → en az 100, en çok 5 yanlış".
 */
export const worthText = ({
  points,
  subtasks,
  weight,
  scale,
  value,
  maxAttempts,
}: Question['config']) =>
  value || maxAttempts
    ? [value && taskPoints(value), maxAttempts && `en çok ${formatPoints(maxAttempts)} yanlış`]
        .filter(Boolean)
        .join(', ')
    : weight !== undefined || scale
      ? [weight !== undefined && `ağırlık ${formatPoints(weight)}`, scale && scaleText(scale)]
          .filter(Boolean)
          .join(', ')
      : subtasks
        ? partsText(subtasks)
        : formatPoints(points ?? null);

/** What a criterion is called; a question that became one may have its key alone. */
export const itemTitle = ({ key, name }: Pick<Question, 'key' | 'name'>) => name || key;

/** A penalty time in seconds as a clock: "16:03", "1:02:07". */
export function clockText(seconds: number): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(seconds % 60)}`;
}

/** What the history needs to say a change of the scoring in words. */
export type ScoringWords = {
  strategies: Strategy[];
  questions: Question[];
  /** Whether judges score that Stage: its Items are criteria. */
  judged?: (stageId: unknown) => boolean;
  /** Whether that Stage's Items are tasks solved by their flag. */
  flagged?: (stageId: unknown) => boolean;
};

type Change = { field: string; from: unknown; to: unknown };

const ITEM_CHANGES: Record<string, string> = {
  'items.key': 'kodu değişti',
  'items.name': 'adı değişti',
  'items.position': 'sırası değişti',
  'items.flags': 'bayrakları değişti',
  'items.hints': 'ipuçları değişti',
};

const asConfig = (value: unknown): StageConfig =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as StageConfig)
    : {};

/** What a rule of a tie is called; core's sentence for `higher_item` is too long for a box. */
export const ruleTitle = ({ const: rule, title }: { const: unknown; title?: string }) =>
  rule === 'higher_item' ? 'Önce ilk kriter, sonra sıradakiler' : title;

/** A setting's value in words: a choice's title, a list of them, a number, evet or hayır. */
export function valueText(setting: Setting, value: unknown): string {
  if (Array.isArray(value)) {
    const titles = value.map((one) => {
      const choice = setting.items?.oneOf?.find((rule) => rule.const === one);
      return (choice && ruleTitle(choice)) ?? String(one);
    });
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
    const said = (config: StageConfig) =>
      (name === 'preset' && methodTitle(strategy, config)) || valueText(setting, config[name]);
    return [`${setting.title ?? name}: ${said(before)} → ${said(after)}`];
  });
  return lines.length ? lines : general;
}

/** The field names of a change of the Stage, which `scoringLines` says. */
export const isScoringField = (field: string) =>
  [
    'strategy',
    'config',
    'startsAt',
    'endsAt',
    'visibility',
    'freezeAt',
    'metricKey',
    'items',
  ].includes(field) || field.startsWith('items.');

/**
 * A change of how a competition is scored, or of who sees its table, one line each, from the
 * lifecycle record's `fields` and `changes`: "D sorusu: puan 100 → 1000". What has no value there
 * is named alone.
 */
export function scoringLines(
  data: CompetitionEvent['data'],
  { strategies, questions, judged, flagged }: ScoringWords,
): string[] {
  const fields = Array.isArray(data.fields) ? data.fields.map(String) : [];
  const changes = new Map(
    (Array.isArray(data.changes) ? (data.changes as Change[]) : []).map((one) => [one.field, one]),
  );
  const question = questions.find((one) => one.id === data.itemId);
  const criterion = judged?.(data.stageId) === true;
  const words = itemWords(flagged?.(data.stageId) === true);
  const who = criterion
    ? question
      ? `${itemTitle(question)} kriteri`
      : 'Bir kriter'
    : question
      ? `${question.key} ${words.of}`
      : `Bir ${words.one.toLocaleLowerCase('tr-TR')}`;
  const strategyOf = (key: unknown) => strategies.find((one) => one.key === key);
  const moment = (value: unknown) => (typeof value === 'string' ? when(value) : 'yok');
  const seenBy = (value: unknown) => VISIBILITY_LABELS[value as TableVisibility] ?? 'bilinmiyor';
  const strategy = changes.get('strategy');
  return fields.filter(isScoringField).flatMap((field) => {
    const { from, to } = changes.get(field) ?? { from: undefined, to: undefined };
    switch (field) {
      case 'items':
        return [`${who} eklendi`];
      case 'items.archived':
        return [to === true ? `${who} kaldırıldı` : `${who} geri getirildi`];
      case 'items.config': {
        const configs = [asConfig(from), asConfig(to)] as Question['config'][];
        if (criterion && configs.every(({ points }) => points === undefined)) {
          const [was, now] = configs.map(({ weight = 1, scale }) => ({
            weight: formatPoints(weight),
            scale: scaleText(scale),
          }));
          const lines = [
            was.weight === now.weight ? '' : `${who}: ağırlık ${was.weight} → ${now.weight}`,
            was.scale === now.scale ? '' : `${who}: puan aralığı ${was.scale} → ${now.scale}`,
          ].filter(Boolean);
          return lines.length ? lines : [`${who}: ayarı değişti`];
        }
        if (configs.some(({ value, maxAttempts }) => value ?? maxAttempts)) {
          const [was, now] = configs.map(({ value, maxAttempts }) => ({
            value: value ? taskValueText(value) : 'yöntemin değeri',
            limit: maxAttempts ? formatPoints(maxAttempts) : 'sınırsız',
          }));
          const lines = [
            was.value === now.value ? '' : `${who}: değer ${was.value} → ${now.value}`,
            was.limit === now.limit
              ? ''
              : `${who}: yanlış deneme hakkı ${was.limit} → ${now.limit}`,
          ].filter(Boolean);
          return lines.length ? lines : [`${who}: ayarı değişti`];
        }
        const [before, after] = [asConfig(from).subtasks, asConfig(to).subtasks];
        if (Array.isArray(before) || Array.isArray(after)) {
          const parts = (value: unknown) =>
            Array.isArray(value) ? partsText(value.map(Number)) : 'yok';
          return [`${who}: alt görevler ${parts(before)} → ${parts(after)}`];
        }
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
        const config = asConfig(changes.get('config')?.to);
        const preset = chosen?.presets.find((one) => one.config.preset === config.preset);
        const judges = methodTitle({ key: String(to) }, config);
        const name = (one: Strategy | undefined, key: unknown) => one?.title ?? String(key ?? '');
        return [
          `Puanlama yöntemi: ${name(strategyOf(from), from)} → ${judges ?? `${name(chosen, to)}${preset ? `: ${preset.title}` : ''}`}`,
        ];
      }
      case 'config': {
        // Said with the method it came with
        if (strategy) return [];
        const { preset } = asConfig(to);
        const withItems = strategies.filter((one) => one.itemSchema);
        const of =
          preset === undefined
            ? undefined
            : (strategies.find((one) =>
                one.presets.some(({ config }) => config.preset === preset),
              ) ?? withItems[0]);
        return configLines(of, asConfig(from), asConfig(to));
      }
      case 'startsAt':
        return [`Başlangıç: ${moment(from)} → ${moment(to)}`];
      case 'endsAt':
        return [`Bitiş: ${moment(from)} → ${moment(to)}`];
      case 'visibility':
        return [`Tabloyu gören: ${seenBy(from)} → ${seenBy(to)}`];
      case 'freezeAt':
        return [`Tablonun donma anı: ${moment(from)} → ${moment(to)}`];
      case 'metricKey':
        return ['Cevap anahtarı yüklendi'];
      default:
        return ITEM_CHANGES[field] ? [`${who}: ${ITEM_CHANGES[field]}`] : [];
    }
  });
}

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Istanbul',
  });

const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' });

/** When a Stage is: "2 Eki 18:00–21:00", "2 Eki 18:00 – 3 Eki 02:00"; null without dates. */
export function stageTime({ startsAt, endsAt }: Pick<Stage, 'startsAt' | 'endsAt'>): string | null {
  if (startsAt && endsAt)
    return dayOf(startsAt) === dayOf(endsAt)
      ? `${when(startsAt)}–${clock(endsAt)}`
      : `${when(startsAt)} – ${when(endsAt)}`;
  if (startsAt) return `${when(startsAt)} başlar, bitişi yok`;
  return endsAt ? `${when(endsAt)} biter` : null;
}

/** The line under the title of the questions' or tasks' card: the rule and the contest's time. */
export function scoringSummary(stage: Stage, strategies: Strategy[]): string {
  const strategy = strategies.find((one) => one.key === stage.strategy);
  const preset = strategy?.presets.find((one) => one.config.preset === stage.config?.preset);
  return [preset?.title, stageTime(stage) ?? 'Yarışma saati yok'].filter(Boolean).join(' · ');
}
