import type {
  StageSubmission,
  SubmissionFile,
  SubmissionSettings,
  SubmissionStatus,
} from '@/lib/api/competition-submissions';
import type { Competition, CompetitionEvent } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { when } from '@/lib/competition-scoring';
import { coreProblemMessage } from '@/lib/core-problems';
import type { StatusChipKind } from '@/lib/status-chip';

/** What an organizer decided on a version: "3. sürüm reddedildi". */
const DECIDED: Record<string, string> = {
  accepted: 'sürüm kabul edildi',
  rejected: 'sürüm reddedildi',
  hidden: 'sürüm gizlendi',
  disqualified: 'sürüm yarışma dışı bırakıldı',
  pending: 'sürümün kararı geri alındı',
};

export const decidedText = (version: unknown, status: unknown) =>
  `${String(version)}. ${DECIDED[String(status)] ?? 'sürümün durumu değişti'}`;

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

/** core's limits on one submission. */
export const LINKS_MAX = 5;
export const LINK_MAX = 500;
export const FILES_MAX = 10;
export const FILE_MIB_MAX = 50;

/** The files a Stage may take, with what the picker offers for each. */
export const FILE_TYPES: Array<{ type: string; label: string; extensions: string[] }> = [
  { type: 'application/pdf', label: 'PDF', extensions: ['.pdf'] },
  { type: 'application/zip', label: 'ZIP', extensions: ['.zip'] },
  { type: 'image/jpeg', label: 'JPEG', extensions: ['.jpg', '.jpeg'] },
  { type: 'image/png', label: 'PNG', extensions: ['.png'] },
  {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    label: 'Word',
    extensions: ['.docx'],
  },
  {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    label: 'PowerPoint',
    extensions: ['.pptx'],
  },
];

const typesOf = ({ fileTypes }: Pick<SubmissionSettings, 'fileTypes'>) =>
  FILE_TYPES.filter(({ type }) => fileTypes.includes(type));

/** "PDF, ZIP". */
export const typeNames = (settings: Pick<SubmissionSettings, 'fileTypes'>) =>
  typesOf(settings)
    .map(({ label }) => label)
    .join(', ');

/** What the file picker offers: a browser knows some of these by the extension alone. */
export const acceptOf = (settings: SubmissionSettings) =>
  typesOf(settings)
    .flatMap(({ type, extensions }) => [...extensions, type])
    .join(',');

/** Why the Stage does not take `file`; null when it does. */
export function fileRefusal(
  file: Pick<File, 'name' | 'size'>,
  settings: SubmissionSettings,
): string | null {
  const name = file.name.toLowerCase();
  const known = typesOf(settings).some(({ extensions }) =>
    extensions.some((extension) => name.endsWith(extension)),
  );
  if (!known) return `Bu tür alınmıyor. Alınanlar: ${typeNames(settings)}.`;
  return file.size > settings.maxFileMib * 1024 * 1024
    ? `Dosya en çok ${settings.maxFileMib} MB olabilir.`
    : null;
}

/** As core checks it: https, a host, no user name, no space. */
export function validLink(text: string): boolean {
  if (!text || text.length > LINK_MAX || /\s/.test(text)) return false;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** "bağlantı ve en çok 3 dosya (PDF, ZIP; 50 MB)". */
export function takesText(settings: SubmissionSettings): string {
  const files = `en çok ${settings.maxFiles} dosya (${typeNames(settings)}; ${settings.maxFileMib} MB)`;
  return [settings.acceptsLinks && 'bağlantı', settings.acceptsFiles && files]
    .filter(Boolean)
    .join(' ve ');
}

export const passed = (iso: string, now: Date) => Date.parse(iso) <= now.getTime();

/** Where the Entrants stand with it now: whether they may send, and until when. */
export function windowText(
  settings: SubmissionSettings,
  status: Competition['status'],
  now: Date,
): string {
  const close = when(settings.closesAt);
  if (status === 'cancelled') return 'Yarışma iptal edildi; teslim alınmıyor.';
  if (passed(settings.closesAt, now)) return `Teslim ${close} kapandı.`;
  if (status === 'closed') return 'Yarışma bitti; yarışmacılar teslim gönderemez.';
  if (settings.opensAt && !passed(settings.opensAt, now))
    return `Teslim ${when(settings.opensAt)} başlar, ${close} biter.`;
  return status === 'draft'
    ? `Yarışma katılıma açılınca teslim alınır. Son teslim ${close}.`
    : `Teslim açık, ${close} biter.`;
}

export const SUBMISSION_CHIPS: Record<
  SubmissionStatus | 'none',
  { kind: StatusChipKind; label: string }
> = {
  pending: { kind: 'pending', label: 'Bekliyor' },
  accepted: { kind: 'active', label: 'Kabul edildi' },
  rejected: { kind: 'passive', label: 'Reddedildi' },
  hidden: { kind: 'neutral', label: 'Gizlendi' },
  disqualified: { kind: 'cancelled', label: 'Yarışma dışı' },
  none: { kind: 'neutral', label: 'Teslim yok' },
};

/** An Entrant in the list: their last version, null for none. */
export type SubmissionRow = {
  entrantId: string;
  name: string;
  /** A team's people. */
  members: Array<{ ticketId: string; displayName: string }>;
  /** Not in the Stage any more, and why. */
  out: string | null;
  last: StageSubmission | null;
};

export type SubmissionFilter = 'all' | 'removed' | keyof typeof SUBMISSION_CHIPS;

/** The filter a row is under. An emptied one waits for no decision: none can be made on it. */
export function groupOf({ last }: SubmissionRow): Exclude<SubmissionFilter, 'all'> {
  if (!last) return 'none';
  return last.status === 'pending' && last.contentRemoved ? 'removed' : last.status;
}

const FILTERS: Array<{ value: SubmissionFilter; label: string; always?: boolean }> = [
  { value: 'all', label: 'Tümü', always: true },
  { value: 'pending', label: 'Bekleyen', always: true },
  { value: 'accepted', label: 'Kabul', always: true },
  { value: 'rejected', label: 'Ret', always: true },
  { value: 'none', label: 'Teslim yok' },
  { value: 'hidden', label: 'Gizlenen' },
  { value: 'disqualified', label: 'Yarışma dışı' },
  { value: 'removed', label: 'İçeriği kaldırılan' },
];

/** The filters with how many each has; the rare ones only where there is one. */
export const filtersOf = (rows: SubmissionRow[]) =>
  FILTERS.map(({ value, label, always }) => ({
    value,
    label,
    always,
    count: value === 'all' ? rows.length : rows.filter((row) => groupOf(row) === value).length,
  })).filter(({ always, count }) => always || count > 0);

const ORDER = ['pending', 'removed', 'accepted', 'rejected', 'hidden', 'disqualified', 'none'];

/** What waits for a decision first, who sent nothing last; as they were within each. */
export const sorted = (rows: SubmissionRow[]) =>
  [...rows].sort((a, b) => ORDER.indexOf(groupOf(a)) - ORDER.indexOf(groupOf(b)));

/** "2. sürüm · 23 Ara 21:40 · geç · düzenleyici gönderdi". */
export const versionText = (one: StageSubmission) =>
  [
    `${one.version}. sürüm`,
    when(one.submittedAt),
    one.late && 'geç',
    one.submittedAs === 'organizer' && 'düzenleyici gönderdi',
  ]
    .filter(Boolean)
    .join(' · ');

/** "2 dosya, 1 bağlantı". */
export const contentText = ({ files, links, contentRemoved }: StageSubmission) =>
  contentRemoved
    ? 'içeriği kaldırıldı'
    : [files.length && `${files.length} dosya`, links.length && `${links.length} bağlantı`]
        .filter(Boolean)
        .join(', ');

export const SCAN_LABELS: Record<SubmissionFile['scan'], string> = {
  pending: 'taranıyor',
  clean: '',
  rejected: 'taramada reddedildi, açılmaz',
};

export const linkText = (link: string) => link.replace(/^https:\/\//, '').replace(/\/$/, '');

/** "1.", "1. ve 3.", "1., 2. ve 4.". */
function numbers(versions: number[]): string {
  const said = [...versions].sort((a, b) => a - b).map((version) => `${version}.`);
  return said.length < 2 ? said.join('') : `${said.slice(0, -1).join(', ')} ve ${said.at(-1)}`;
}

/** What of `one` is in the Entrant's other versions too, and stays there when it is emptied. */
export function keptElsewhere(one: StageSubmission, versions: StageSubmission[]): string[] {
  const others = versions.filter(({ id }) => id !== one.id);
  const line = (name: string, holds: (other: StageSubmission) => boolean) => {
    const found = others.filter(holds).map(({ version }) => version);
    return found.length ? [`${name}: ${numbers(found)} sürümde de var.`] : [];
  };
  return [
    ...one.files.flatMap(({ mediaId, name }) =>
      line(name, ({ files }) => files.some((file) => file.mediaId === mediaId)),
    ),
    ...one.links.flatMap((link) => line(linkText(link), ({ links }) => links.includes(link))),
  ];
}

/** The version that was sent after the one `err` refused another on; null of any other refusal. */
export function newerVersion(err: unknown): number | null {
  if (!(err instanceof ProblemError) || err.code !== 'submission_changed') return null;
  const last = err.fields.lastVersion;
  return typeof last === 'number' ? last : null;
}

/** core's reason for a refused read or write of submissions, in the panel's words. */
export function submissionProblem(err: unknown, fallback: string): string {
  if (err instanceof ProblemError) {
    switch (err.code) {
      case 'competes_here':
        return 'Bu yarışmada yarışıyorsun; teslimlere başka bir düzenleyici bakar.';
      case 'submission_changed':
        return 'Bu teslim bu arada değişti. Son hâline bakıp yeniden karar ver.';
      case 'submission_disqualified':
        return 'Son teslimi yarışma dışı; önce o kararı geri al.';
      case 'submissions_not_taken':
        return 'Bu aşamada teslim alınmıyor; sayfayı yenile.';
      case 'stage_changed':
        return 'Teslim ayarı bu arada değişti. Güncel hâline bakıp yeniden kaydet.';
      case 'unknown_entrant':
        return 'Bu yarışmacı artık bu aşamada değil ya da hesabı silinmiş; adına teslim edilemez.';
      case 'file_invalid':
        return 'Dosyalardan biri kullanılamıyor. Kaldırıp yeniden yükle.';
      case 'media_scanning':
        return 'Dosya taranıyor. Biraz sonra yeniden dene.';
      case 'media_rejected':
        return 'Dosya taramada reddedildi; açılmaz.';
      case 'competition_status':
        return 'Yarışmanın durumu buna izin vermiyor; sayfayı yenile.';
    }
  }
  return coreProblemMessage(err, fallback, { 410: 'Dosya artık yok.' });
}
