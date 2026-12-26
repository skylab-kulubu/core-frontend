import type { Question } from '@/lib/api/competition-questions';
import type { QuestionScore } from '@/lib/api/competitions';
import { formatPoints, parsePoints, pointsText } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { itemTitle } from '@/lib/competition-scoring';

/** core's own of a criterion that says nothing else. */
const WEIGHT = 1;
const SCALE = [1, 10];
/** The most a weight or a point of the scale may be. */
const MOST = 1000;
const KEY_MAX = 32;

/** What a criterion is, as it is typed. */
export type CriterionDraft = { name: string; weight: string; low: string; high: string };

export const criterionDraft = (item?: Pick<Question, 'name' | 'config'> | null): CriterionDraft => {
  const { weight = WEIGHT, scale = SCALE } = item?.config ?? {};
  return {
    name: item?.name ?? '',
    weight: pointsText(weight),
    low: pointsText(scale[0]),
    high: pointsText(scale[1]),
  };
};

/** The typed weight and scale as core takes them, without what it has by itself; or what is wrong. */
export function readCriterion({
  weight: typedWeight,
  low: typedLow,
  high: typedHigh,
}: CriterionDraft): { config: Question['config'] } | { problem: string } {
  const [weight, low, high] = [typedWeight, typedLow, typedHigh].map(parsePoints);
  if (weight === null || weight <= 0 || weight > MOST)
    return { problem: `Ağırlık sıfırdan büyük, en çok ${formatPoints(MOST)} olmalı.` };
  if (low === null || high === null || low < 0 || high > MOST || low >= high)
    return {
      problem: `Puan aralığını 0 ile ${formatPoints(MOST)} arasında, küçükten büyüğe yaz.`,
    };
  return {
    config: {
      ...(weight === WEIGHT ? {} : { weight }),
      ...(low === SCALE[0] && high === SCALE[1] ? {} : { scale: [low, high] }),
    },
  };
}

const PLAIN: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };

/** The key of a new criterion, which only files and the history of core show: "oyun-tasarimi". */
export function criterionKey(name: string, items: Array<Pick<Question, 'key'>>): string {
  const plain =
    name
      .toLocaleLowerCase('tr-TR')
      .replace(/[çğıöşü]/g, (letter) => PLAIN[letter])
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, KEY_MAX - 4)
      .replace(/^-+|-+$/g, '') || 'kriter';
  const taken = new Set(items.map(({ key }) => key.toLowerCase()));
  if (!taken.has(plain)) return plain;
  let at = 2;
  while (taken.has(`${plain}-${at}`)) at += 1;
  return `${plain}-${at}`;
}

/** core's refusals that would speak of a question. */
export function criterionProblem(err: unknown): string | null {
  if (!(err instanceof ProblemError)) return null;
  if (err.code === 'stage_changed')
    return 'Puanlama ya da kriterler bu arada değişti. Güncel hâline bakıp yeniden kaydet.';
  if (err.code === 'item_not_found') return 'Kriter bu arada kaldırılmış; liste yenilendi.';
  switch (err.fields.reason) {
    case 'item_key_taken':
      return 'Bu adla bir kriter bu arada eklenmiş; listeye bak.';
    case 'item_name_invalid':
      return 'Kriter adı en çok 200 karakter olabilir.';
    case 'item_config_invalid':
      return 'Ağırlık ya da puan aralığı bu yönteme uymuyor.';
    case 'item_position_invalid':
      return 'Kriter listesi bu arada değişti; sayfayı yenile.';
    case 'too_many_items':
      return 'Bir aşamada kaldırılanlarla birlikte en çok 100 kriter olabilir.';
    case 'stage_takes_no_items':
      return 'Bu aşamada artık kriter yok; sayfayı yenile.';
  }
  return null;
}

/** The average of a criterion, shorter than the score it goes into: "8,33". */
export const formatAverage = (points: number) =>
  new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(points);

/** What the judges gave an Entrant on each criterion: "Tasarım 4,25". */
export const criterionScores = (items: QuestionScore['items'], questions: Question[]) =>
  (items ?? []).map(({ itemId, key, points, judges }) => ({
    itemId,
    name: itemTitle(questions.find((one) => one.id === itemId) ?? { key, name: '' }),
    points: judges === 0 ? null : points,
    judges: judges ?? 0,
  }));
