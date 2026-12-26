import type { CompetitionEvent } from '@/lib/api/competitions';
import { when } from '@/lib/competition-scoring';

/** What an organizer decided on a submission, as the end of "teslim 3 …". */
const DECIDED: Record<string, string> = {
  accepted: 'kabul edildi',
  rejected: 'reddedildi',
  hidden: 'gizlendi',
  disqualified: 'yarışma dışı bırakıldı',
  pending: 'kararı geri alındı',
};

export const decidedText = (status: unknown) => DECIDED[String(status)] ?? 'durumu değişti';

/** The settings of what a Stage takes, as the history names them. */
export const SUBMISSION_FIELD_LABELS: Record<string, string> = {
  'submissions.opensAt': 'teslim başlangıcı',
  'submissions.closesAt': 'son teslim',
  'submissions.acceptsLinks': 'bağlantı kabulü',
  'submissions.acceptsFiles': 'dosya kabulü',
  'submissions.maxFiles': 'dosya sayısı',
  'submissions.maxFileMib': 'dosya boyutu',
  'submissions.fileTypes': 'dosya türleri',
};

/**
 * The close of the submissions as a change moved it, from when to when: "Son teslim: 23 Ara 23:59 →
 * 25 Ara 23:59". `first`: the Stage took none before. Null of a change that left it alone.
 */
export function closeChange(
  data: CompetitionEvent['data'],
): { text: string; first: boolean } | null {
  const changes = Array.isArray(data.changes)
    ? (data.changes as Array<{ field: string; from?: unknown; to?: unknown }>)
    : [];
  const close = changes.find((one) => one.field === 'submissions.closesAt');
  if (typeof close?.to !== 'string') return null;
  if (typeof close.from !== 'string')
    return { text: `Teslim ayarı yapıldı, son teslim ${when(close.to)}`, first: true };
  return { text: `Son teslim: ${when(close.from)} → ${when(close.to)}`, first: false };
}
