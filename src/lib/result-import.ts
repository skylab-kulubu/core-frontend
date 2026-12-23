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

const UNREADABLE = 'Dosya okunamadı. CSV dosyasını UTF-8 olarak kaydedip yeniden yükleyin.';
const TOO_LARGE = 'Dosya çok büyük (en çok 5 MB; eşleme listesi en çok 256 KB).';

/**
 * The chosen file with its bytes in memory: the import sends what was previewed, whatever becomes
 * of the file on the disk. core reads UTF-8 alone, and any other letters would only name nobody.
 */
export async function heldFile(
  file: File,
  kind: 'results' | 'mapping',
): Promise<{ file: File } | { problem: string }> {
  if (file.size > (kind === 'results' ? FILE_MAX_BYTES : MAPPING_MAX_BYTES))
    return { problem: TOO_LARGE };
  try {
    const bytes = await file.arrayBuffer();
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { file: new File([bytes], file.name, { type: file.type }) };
  } catch {
    return { problem: UNREADABLE };
  }
}

/** Why a result of the file cannot be written. */
const REFUSED: Record<string, string> = {
  entrant_not_found: 'Yarışmada böyle biri yok.',
  not_entrant: 'Etkinliğe bileti var ama yarışmacı değil. Önce yarışmacı olarak ekleyin.',
  entrant_ambiguous: 'Bu ad birden çok yarışmacıda var. E-posta ya da bilet numarasıyla yazın.',
  email_ambiguous: 'Bu e-posta birden çok yarışmacıda var. Bilet numarasıyla yazın.',
  entrant_inactive: 'Yarışmadan çekilmiş ya da diskalifiye edilmiş.',
  own_entrant: 'Kendi sonucunuzu aktaramazsınız. Bunu başka bir yetkili yapmalı.',
  duplicate_entrant: 'Dosyada bu yarışmacının birden çok toplam puanı var.',
  score_exists:
    'Yarışmacının zaten başka bir puanı var. Aktarma onu değiştirmez; gerekiyorsa puanı elle düzeltin.',
  verdict_changed:
    'Bu gönderimin sonucu kaynakta sonradan değişmiş ya da kaldırılmış. Önceki aktarmayı geri alıp dosyayı yeniden aktarın.',
  revoked_before:
    'Bu sonuç daha önce geri çekilmiş, aktarma onu geri getirmez. Geçerliyse satırı defterden geri getirin.',
  points_invalid: 'Puan okunamadı. Binlik ayırıcı kullanmayın: 1.234 yerine 1234 yazın.',
  rank_invalid: 'Derece 1 ya da daha büyük bir tam sayı olmalı.',
  time_invalid: 'Zaman okunamadı.',
  verdict_unknown: 'Sonuç tanınmıyor ya da henüz değerlendirilmemiş.',
  verdict_outside_stage: 'Gönderim aşamanın süresi dışında.',
  verdict_in_future: 'Gönderim zamanı gelecekte.',
  verdict_time_required: 'Gönderimin zamanı yazılmamış.',
};

export const refusedText = ({ code, item }: RefusedResult) =>
  code === 'unknown_item'
    ? `Aşamada bu soru yok${item ? ` (${item})` : ''}.`
    : (REFUSED[code] ?? 'Bu sonuç yazılamıyor.');

const SKIPPED: Record<string, string> = {
  already_recorded: 'Zaten kayıtlı',
  not_contestant: 'Yarışma dışı gönderim (alıştırma, sanal katılım)',
};
export const skippedText = (code: string) => SKIPPED[code] ?? 'Atlandı';

/** What the preview warns of; null for a code this panel does not know. */
export function warningText({ code, count: many = 0 }: ImportWarning): string | null {
  switch (code) {
    case 'file_imported':
      return 'Bu dosya daha önce aktarılmış.';
    case 'submissions_same_minute':
      return `${count(many)} gönderim, aynı dakikada daha önce aktarılmış bir gönderimin yanına yazılacak. Önceki aktarma başka biçimdeyse önce onu geri alın, yoksa aynı gönderim iki kez sayılır.`;
    case 'external_rank_unused':
      return `Kaynak, eşit puanlı ${count(many)} yarışmacıyı ayırmış; burada aynı dereceyi paylaşıyorlar.`;
    case 'external_rank_contradicts':
      return `Kaynaktaki sıra ${count(many)} yerde puanlarla uyuşmuyor. Burada yüksek puan önde.`;
    case 'entrants_missing':
      return `${count(many)} yarışmacının dosyada sonucu yok.`;
    default:
      return null;
  }
}

/** The codes of a whole file that say something else of a list of people (core-problems). */
const FILE_PROBLEMS: Record<string, string> = {
  import_unreadable: UNREADABLE,
  import_empty: 'Dosyada sonuç yok.',
  import_too_large: TOO_LARGE,
  body_too_large: TOO_LARGE,
  import_too_many_rows: 'Dosyada çok fazla sonuç var (en çok 10.000). Dosyayı bölün.',
  competition_status: 'Yarışma iptal edilmiş; sonuç aktarılmaz.',
  unknown_stage: 'Yarışma bu arada değişti; sayfayı yenileyin.',
};

export function importProblem(err: unknown, fallback: string): string {
  if (err instanceof ProblemError) {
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
      return 'Bu aktarmada kendi sonucunuz var. Onu başka bir yetkili geri almalı.';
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
