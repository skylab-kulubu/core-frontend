import type { MetricKey, Prediction } from '@/lib/api/competition-predictions';
import {
  isPredicted,
  methodOf,
  methodsOf,
  type Stage,
  type StageConfig,
  type Strategy,
} from '@/lib/api/competition-questions';
import { formatPoints } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { valueText } from '@/lib/competition-scoring';
import { coreProblemMessage } from '@/lib/core-problems';

/** Whether the metric compares numbers: its score is the error with a minus, 0 the best. */
export const isError = ({ strategy, config }: Pick<Stage, 'strategy' | 'config'>) =>
  isPredicted({ strategy }) && ['rmse', 'mae'].includes(String(config?.metric));

/** What stays, with the method and the answer key, while a prediction is queued or scored. */
export const KEPT_SETTINGS: readonly string[] = ['metric', 'publicFraction'];
export const KEPT_NOTE =
  'Sırada ya da puanlanmış tahmin var; yöntem, ölçüt, genel puanın payı ve cevap anahtarı değişmez.';

/** "Doğruluk · genel puan satırların %30'undan · günde 5 dosya · sonuç için 2 seçim". */
export function predictionRules(stage: Stage, strategies: Strategy[]): string {
  const method = methodOf(methodsOf(strategies), stage);
  if (!method) return '';
  const config: StageConfig = { ...method.config, ...stage.config };
  const metric = method.strategy.configSchema.properties?.metric;
  return [
    typeof metric === 'object' ? valueText(metric, config.metric) : null,
    `genel puan: satırların %${formatPoints(Math.round(Number(config.publicFraction) * 1000) / 10)} kadarı`,
    `günde ${formatPoints(Number(config.dailyLimit))} dosya`,
    `sonuç için ${formatPoints(Number(config.finalSelections))} seçim`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** "1.000 satır, 300 satırı genel puanda · sütunlar: id, label". */
export const keyText = ({ rows, publicRows, columns }: MetricKey) =>
  `${formatPoints(rows)} satır, ${formatPoints(publicRows)} satırı genel puanda · sütunlar: ${columns.join(', ')}`;

/** Why core cannot score with an answer key; `error` is of a metric that compares numbers. */
function keyFileProblem(reason: unknown, line: number, error: boolean): string {
  const at = line > 0 ? `${line}. satır: ` : '';
  switch (reason) {
    case 'unreadable':
      return line > 0
        ? `${at}okunamadı. Virgülle ayrılmış iki değer olmalı; her biri en çok 200 karakter, tırnaklar kapalı.`
        : 'Dosya okunamadı ya da boş. UTF-8 CSV olarak kaydedip yeniden yükle.';
    case 'columns':
      return `${at}ilk satıra iki ayrı sütun adı yaz (ör. id,label).`;
    case 'row_count':
      return 'Dosyada başlık dışında en az 2, en çok 200.000 satır olmalı.';
    case 'row_twice':
      return `${at}bu kimlik daha önce geçiyor.`;
    case 'value':
      return error
        ? `${at}değer sayı olmalı, ondalığı nokta (ör. 12.5).`
        : `${at}kimlik ya da değer boş.`;
  }
  return `${at}dosya okunamadı. Biçimini denetleyip yeniden yükle.`;
}

/** Why an organizer who competes does not set the key. */
export const KEY_CLOSED =
  'Bu yarışmaya katıldığın için cevap anahtarını başka bir yönetici yükler.';

/** Why an answer key was not set. */
export function keyProblem(err: unknown, error: boolean): string {
  if (err instanceof ProblemError) {
    switch (err.code) {
      case 'metric_key_invalid':
        return keyFileProblem(err.fields.reason, Number(err.fields.line ?? 0), error);
      case 'predictions_exist':
        return KEPT_NOTE;
      case 'predictions_not_taken':
      case 'stage_changed':
        return 'Puanlama bu arada değişti. Güncel hâline bakıp yeniden kaydet.';
      case 'competition_status':
        return 'Yarışma iptal edilmiş; cevap anahtarı değişmez.';
      case 'file_invalid':
        return 'Yüklenen dosya kullanılamadı; yeniden seç.';
      case 'competes_here':
        return KEY_CLOSED;
    }
  }
  return coreProblemMessage(err, 'Cevap anahtarı kaydedilemedi');
}

const FAILURES: Record<string, string> = {
  unreadable: 'Dosya okunamadı',
  columns: 'Sütun adları cevap anahtarınınkilerle aynı değil',
  row_count: 'Satır sayısı cevap anahtarınınkinden farklı',
  row_twice: 'Aynı satır iki kez geçiyor',
  row_unknown: 'Cevap anahtarında olmayan bir satır var',
  value: 'Bir değer boş ya da okunamıyor',
  not_scored: 'Sunucu puanlayamadı; hakkından düşmedi, yeniden göndermeli',
  removed: 'Gönderenin hesabı silindiği için puanlanmadı',
};

/** Why a prediction was not scored: "Aynı satır iki kez geçiyor (42. satır)". */
export const failureText = ({ failure, failureLine }: Prediction) =>
  `${FAILURES[failure ?? ''] ?? 'Puanlanamadı'}${failureLine ? ` (${failureLine}. satır)` : ''}`;

/** What core keeps from an organizer who competes, until the first result is published. */
export const PRIVATE_SCORES_CLOSED =
  'Bu yarışmaya katıldığın için gizli puanları ilk ilandan önce göremezsin. Sonucu başka bir yönetici ilan eder.';

/** Whether that is why: of a competition judges score too, the general words are of them. */
export const closesPrivateScores = (err: unknown, stages: Pick<Stage, 'strategy'>[]) =>
  err instanceof ProblemError &&
  err.code === 'competes_here' &&
  stages.some(isPredicted) &&
  !stages.some(({ strategy }) => strategy === 'rubric');
