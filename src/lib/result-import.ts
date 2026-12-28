import type {
  ImportFormat,
  ImportWarning,
  RefusedResult,
  ResultImport,
} from '@/lib/api/competition-imports';
import type { CompetitionEntry } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { coreProblemMessage } from '@/lib/core-problems';

/** The words of an import of external results (core docs/competitions.md "Importing results"). */

const number = new Intl.NumberFormat('tr-TR');
export const count = (value: number) => number.format(value);

export const FORMAT_LABELS: Record<ImportFormat, string> = {
  csv: 'CSV',
  ctfd: 'CTFd',
  codeforces_gym: 'Codeforces',
};

/** Totals go into a Stage scored by hand, submissions into one scored by questions. */
export const formatsOf = (byQuestions: boolean): ImportFormat[] =>
  byQuestions ? ['csv', 'codeforces_gym'] : ['csv', 'ctfd'];

/** Where the file comes from, and what a short one looks like. */
export function formatSample(
  format: ImportFormat,
  byQuestions: boolean,
): { note: string; sample: string } {
  if (format === 'ctfd')
    return {
      note: 'CTFd yönetiminden CSV olarak alınan puan tablosu (scoreboard).',
      sample: 'place,user name,user email,score\n1,ada,ada@example.com,1500',
    };
  if (format === 'codeforces_gym')
    return {
      note: 'Codeforces API’sinin contest.status yanıtı (JSON). Sorular, problemin harfiyle eşleşir.',
      sample:
        '{"status":"OK","result":[{"creationTimeSeconds":1796121005,"problem":{"index":"A"},"author":{"participantType":"CONTESTANT","members":[{"handle":"tourist"}]},"verdict":"OK"}]}',
    };
  return byQuestions
    ? {
        note: 'Her satır bir gönderim. Katılımcı e-posta, takım, ad ya da ticketId ile yazılır. Sonuç: kabul, ret ya da derleme hatası.',
        sample: 'eposta;soru;sonuc;zaman\nada@example.com;A;kabul;2026-12-01 13:30:05',
      }
    : {
        note: 'Her satır bir toplam puan. Katılımcı e-posta, takım, ad ya da ticketId ile yazılır; derece ve zaman isteğe bağlı.',
        sample: 'eposta;puan;derece\nada@example.com;1500;1',
      };
}

export const MAPPING_SAMPLE = 'handle;eposta\ntourist;ada@example.com';

const FILE_MAX_BYTES = 5 * 1024 * 1024;
const MAPPING_MAX_BYTES = 256 * 1024;

const unreadable = (format: ImportFormat) =>
  format === 'codeforces_gym'
    ? 'Dosya okunamadı. contest.status yanıtını JSON olarak kaydedip yeniden yükle.'
    : 'Dosya okunamadı. CSV dosyasını UTF-8 olarak kaydedip yeniden yükle.';
const TOO_LARGE = 'Dosya çok büyük (en çok 5 MB; eşleme listesi en çok 256 KB).';

/** Why a chosen file is not sent at all. */
export type FileProblem = 'unreadable' | 'too_large';
export const fileProblemText = (problem: FileProblem, format: ImportFormat) =>
  problem === 'too_large' ? TOO_LARGE : unreadable(format);

/**
 * The chosen file with its bytes in memory: the import sends what was previewed, whatever becomes
 * of the file on the disk. core reads UTF-8 alone, and any other letters would only name nobody.
 */
export const heldFile = (file: File, kind: 'results' | 'mapping') =>
  heldText(file, kind === 'results' ? FILE_MAX_BYTES : MAPPING_MAX_BYTES);

/** The same for any file of UTF-8 text up to that size. */
export async function heldText(file: File, maxBytes: number): Promise<File | FileProblem> {
  if (file.size > maxBytes) return 'too_large';
  try {
    const bytes = await file.arrayBuffer();
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return new File([bytes], file.name, { type: file.type });
  } catch {
    return 'unreadable';
  }
}

/** Why a result of the file cannot be written. */
const REFUSED: Record<string, string> = {
  entrant_not_found: 'Yarışmada böyle biri yok.',
  not_entrant: 'Etkinliğe bileti var ama yarışmacı değil. Önce yarışmacı olarak ekle.',
  entrant_ambiguous: 'Bu ad birden çok yarışmacıda var. E-posta ya da bilet numarasıyla yaz.',
  email_ambiguous: 'Bu e-posta birden çok yarışmacıda var. Bilet numarasıyla yaz.',
  entrant_inactive: 'Yarışmadan çekilmiş ya da diskalifiye edilmiş.',
  entrant_not_in_stage: 'Bu aşamaya geçmemiş.',
  own_entrant: 'Kendi sonucunu aktaramazsın. Bunu başka bir yetkili yapmalı.',
  duplicate_entrant: 'Dosyada bu yarışmacının birden çok toplam puanı var.',
  score_exists:
    'Yarışmacının zaten başka bir puanı var. Aktarma onu değiştirmez; gerekiyorsa puanı elle düzelt.',
  verdict_changed:
    'Bu gönderimin sonucu kaynakta sonradan değişmiş ya da kaldırılmış. Önceki aktarmayı geri alıp dosyayı yeniden aktar.',
  points_invalid: 'Puan okunamadı. Binlik ayırıcı kullanma: 1.234 yerine 1234 yaz.',
  rank_invalid: 'Derece 1 ya da daha büyük bir tam sayı olmalı.',
  time_invalid: 'Zaman okunamadı.',
  verdict_unknown: 'Sonuç tanınmıyor ya da henüz değerlendirilmemiş.',
  verdict_outside_stage: 'Gönderim aşamanın süresi dışında.',
  verdict_in_future: 'Gönderim zamanı gelecekte.',
  verdict_time_required: 'Gönderimin zamanı yazılmamış.',
};

/** Every code with words of its own here: the test holds them against core's list. */
export const REFUSED_CODES = [...Object.keys(REFUSED), 'unknown_item', 'revoked_before'];

export function refusedText({ code, item }: RefusedResult, byQuestions: boolean): string {
  if (code === 'unknown_item') return `Aşamada bu soru yok${item ? ` (${item})` : ''}.`;
  // Each is brought back where it is listed
  if (code === 'revoked_before')
    return `Bu sonuç daha önce geri alınmış, aktarma onu geri getirmez. Geçerliyse ${byQuestions ? "Gönderimler'den" : `Geçmiş'teki "Puan geçmişi"nden`} geri getir.`;
  return REFUSED[code] ?? 'Bu sonuç yazılamıyor.';
}

const SKIPPED: Record<string, string> = {
  already_recorded: 'Zaten kayıtlı',
  not_contestant: 'Yarışma dışı gönderim (alıştırma, sanal katılım)',
};
export const SKIPPED_CODES = Object.keys(SKIPPED);
export const skippedText = (code: string) => SKIPPED[code] ?? 'Atlandı';

/** What the preview warns of; a code this panel does not know is still said to be there. */
export function warningText({ code, count: many = 0 }: ImportWarning): string {
  switch (code) {
    case 'file_imported':
      return 'Bu dosya daha önce aktarılmış.';
    case 'submissions_same_minute':
      return `${count(many)} gönderim, aynı dakikada daha önce aktarılmış bir gönderimin yanına yazılacak. Önceki aktarma başka biçimdeyse önce onu geri al, yoksa aynı gönderim iki kez sayılır.`;
    case 'rejected_without_subtasks':
      return `${count(many)} reddedilen gönderim 0 puan alacak: dosyada alt görev puanı yok. Puan alanları elle gir.`;
    case 'external_rank_unused':
      return `Kaynak, eşit puanlı ${count(many)} yarışmacıyı ayırmış; burada aynı dereceyi paylaşıyorlar.`;
    case 'external_rank_contradicts':
      return `Kaynaktaki sıra ${count(many)} yerde puanlarla uyuşmuyor. Burada yüksek puan önde.`;
    case 'entrants_missing':
      return `${count(many)} yarışmacının dosyada sonucu yok.`;
    default:
      return 'Panelin tanımadığı bir uyarı daha var; aktarmadan önce dosyayı kontrol et.';
  }
}

/** The codes of a whole file that say something else of a list of people (core-problems). */
const FILE_PROBLEMS: Record<string, string> = {
  import_empty: 'Dosyada sonuç yok.',
  import_too_large: TOO_LARGE,
  body_too_large: TOO_LARGE,
  import_too_many_rows: 'Dosyada çok fazla sonuç var (en çok 10.000). Dosyayı böl.',
  competition_status: 'Yarışma iptal edilmiş; sonuç aktarılmaz.',
  unknown_stage: 'Yarışma bu arada değişti; sayfayı yenile.',
};

export function importProblem(err: unknown, fallback: string, format: ImportFormat): string {
  if (err instanceof ProblemError) {
    if (err.code === 'import_unreadable' || err.code === 'file_unreadable')
      return unreadable(format);
    const known = FILE_PROBLEMS[err.code ?? ''];
    if (known) return known;
    // A proxy's own limit answers without a code
    if (err.status === 413 && !err.code) return TOO_LARGE;
  }
  return coreProblemMessage(err, fallback);
}

export function revertProblem(err: unknown): string {
  if (err instanceof ProblemError) {
    if (err.code === 'own_entrant')
      return 'Bu aktarmada kendi sonucun var. Onu başka bir yetkili geri almalı.';
    if (err.code === 'competition_status') return 'Yarışma iptal edilmiş; aktarma geri alınmaz.';
  }
  return coreProblemMessage(err, 'Aktarma geri alınamadı');
}

/** How many rows it wrote, and how many of them count today. */
export function importedRows({ written, live, revertedAt }: ResultImport): string {
  const wrote = `${count(written)} satır yazıldı`;
  return revertedAt ? wrote : `${wrote}, bugün geçerli ${count(live)}`;
}

/** Said beside a ledger row that came from a file; null on one typed in. */
export function importedNote(entry: CompetitionEntry): string | null {
  if (!entry.importId) return null;
  return entry.externalRank === undefined
    ? 'İçe aktarıldı'
    : `İçe aktarıldı, kaynakta ${entry.externalRank}. sırada`;
}
