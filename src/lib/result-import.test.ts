/** @jest-environment node */
import type { ImportWarning, RefusedResult, ResultImport } from '@/lib/api/competition-imports';
import type { CompetitionEntry } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import codes from './__fixtures__/result-import-codes.json';
import {
  REFUSED_CODES,
  SKIPPED_CODES,
  fileProblemText,
  formatsOf,
  heldFile,
  importProblem,
  importedNote,
  importedRows,
  refusedText,
  revertProblem,
  skippedText,
  warningText,
} from '@/lib/result-import';

const problem = (status: number, code?: string, fields = {}) =>
  new ProblemError(status, 'Core title', { code, detail: 'Core detail', fields });
const refused = (code: string, item?: string): RefusedResult => ({
  code,
  item,
  source: 'a***@example.com',
  line: 2,
  rows: 1,
});

it('knows the codes core sends, no more and no less', () => {
  expect([...REFUSED_CODES].sort()).toEqual([...codes.refused].sort());
  expect([...SKIPPED_CODES].sort()).toEqual([...codes.skipped].sort());
  const warned = (code: string) => warningText({ code, count: 2 } as ImportWarning);
  for (const code of codes.warnings) expect(warned(code)).not.toBe(warned('a_new_code'));
});

it.each(codes.refused)('says why a result is refused with %s', (code) => {
  for (const byQuestions of [false, true])
    expect(refusedText(refused(code), byQuestions)).not.toBe(
      refusedText(refused('a_new_code'), byQuestions),
    );
});

it('names the question a Stage does not have', () => {
  expect(refusedText(refused('unknown_item', 'F'), true)).toBe('Aşamada bu soru yok (F).');
  expect(refusedText(refused('unknown_item'), true)).toBe('Aşamada bu soru yok.');
});

it('sends who counts a result that was taken back to where that is done', () => {
  expect(refusedText(refused('revoked_before'), false)).toMatch(
    /Geçerliyse Geçmiş'teki "Puan geçmişi"nden geri getir\.$/,
  );
  expect(refusedText(refused('revoked_before'), true)).toMatch(/Gönderimler'den geri getir\.$/);
});

it('says what is skipped and warned of', () => {
  expect(skippedText('already_recorded')).toBe('Zaten kayıtlı');
  expect(skippedText('not_contestant')).toBe('Yarışma dışı gönderim (alıştırma, sanal katılım)');
  const warned = (code: string, count?: number) => warningText({ code, count } as ImportWarning);
  expect(warned('file_imported')).toBe('Bu dosya daha önce aktarılmış.');
  expect(warned('submissions_same_minute', 1200)).toMatch(/^1\.200 gönderim, aynı dakikada/);
  expect(warned('external_rank_unused', 3)).toMatch(/eşit puanlı 3 yarışmacıyı/);
  expect(warned('external_rank_contradicts', 2)).toMatch(/2 yerde puanlarla uyuşmuyor/);
  expect(warned('entrants_missing', 4)).toBe('4 yarışmacının dosyada sonucu yok.');
  expect(warned('rejected_without_subtasks', 1200)).toBe(
    '1.200 reddedilen gönderim 0 puan alacak: dosyada alt görev puanı yok. Puan alanları elle girin.',
  );
  // Never left out in silence
  expect(warned('a_new_code')).toMatch(/^Panelin tanımadığı bir uyarı/);
});

it('offers the formats a Stage takes', () => {
  expect(formatsOf(false)).toEqual(['csv', 'ctfd']);
  expect(formatsOf(true)).toEqual(['csv', 'codeforces_gym']);
});

it.each([
  [400, 'import_unreadable', {}, /UTF-8/],
  [400, 'file_unreadable', {}, /UTF-8/],
  // Not the texts of the lists of people, which are shorter
  [400, 'import_empty', {}, /^Dosyada sonuç yok\.$/],
  [413, 'import_too_large', {}, /en çok 5 MB/],
  [413, 'body_too_large', { max: 6 * 1024 * 1024 }, /en çok 5 MB/],
  [413, undefined, {}, /en çok 5 MB/],
  [413, 'import_too_many_rows', {}, /en çok 10\.000/],
  [413, 'import_too_many_columns', {}, /en çok 100/],
  [400, 'competition_invalid', { reason: 'import_format_stage' }, /puanlama yöntemine uymuyor/],
  [400, 'competition_invalid', { reason: 'import_result_columns_missing' }, /gereken sütunlar/],
  [400, 'competition_invalid', { reason: 'import_columns_ambiguous' }, /birden çok sütun/],
  [400, 'competition_invalid', { reason: 'import_mapping_required' }, /eşleme listesi gerekir/],
  [400, 'competition_invalid', { reason: 'import_mapping_invalid' }, /aynı hesap iki kez/],
  [400, 'competition_invalid', { reason: 'stage_start_required' }, /başlangıç zamanını yaz/],
])('says why a file is refused: %i %s %j', (status, code, fields, text) => {
  expect(importProblem(problem(status, code, fields), 'x', 'csv')).toMatch(text);
});

it.each(['import_unreadable', 'file_unreadable'])(
  'does not say to save a Codeforces answer as CSV: %s',
  (code) => {
    const text = importProblem(problem(400, code), 'x', 'codeforces_gym');
    expect(text).toMatch(/JSON/);
    expect(text).not.toMatch(/CSV/);
    expect(fileProblemText('unreadable', 'codeforces_gym')).toBe(text);
  },
);

it('says why an import is not taken back', () => {
  expect(revertProblem(problem(403, 'own_entrant'))).toMatch(/başka bir yetkili/);
  expect(revertProblem(problem(409, 'import_reverted'))).toMatch(/zaten geri alınmış/);
});

it('says how many rows were written and how many count', () => {
  const row = { written: 1200, live: 1150 } as ResultImport;
  expect(importedRows(row)).toBe('1.200 satır yazıldı, bugün geçerli 1.150');
  expect(importedRows({ ...row, revertedAt: '2026-12-01T10:00:00Z' })).toBe('1.200 satır yazıldı');
});

it('marks a ledger row that came from a file, with its place there', () => {
  const entry = { id: 'x1', points: 5 } as CompetitionEntry;
  expect(importedNote(entry)).toBeNull();
  expect(importedNote({ ...entry, importId: 'i1' })).toBe('İçe aktarıldı');
  expect(importedNote({ ...entry, importId: 'i1', externalRank: 3 })).toBe(
    'İçe aktarıldı, kaynakta 3. sırada',
  );
});

describe('heldFile', () => {
  it('keeps the bytes as they are', async () => {
    const bytes = new TextEncoder().encode('\ufeffeposta;puan\nada@example.com;5');
    const read = await heldFile(new File([bytes], 'sonuc.csv', { type: 'text/csv' }), 'results');
    if (typeof read === 'string') throw new Error(read);
    expect(read.name).toBe('sonuc.csv');
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(bytes);
  });

  it('refuses letters that are not UTF-8, which would name nobody', async () => {
    const windows1254 = new Uint8Array([0x61, 0x64, 0x0a, 0xde, 0x61, 0x68, 0x69, 0x6e]);
    expect(await heldFile(new File([windows1254], 'a.csv'), 'results')).toBe('unreadable');
    expect(fileProblemText('unreadable', 'csv')).toBe(
      'Dosya okunamadı. CSV dosyasını UTF-8 olarak kaydedip yeniden yükle.',
    );
  });

  it('refuses one core takes at no size, before it is sent', async () => {
    const of = (bytes: number) => new File([new Uint8Array(bytes).fill(0x61)], 'a.csv');
    expect(await heldFile(of(5 * 1024 * 1024), 'results')).toBeInstanceOf(File);
    expect(await heldFile(of(5 * 1024 * 1024 + 1), 'results')).toBe('too_large');
    expect(await heldFile(of(256 * 1024), 'mapping')).toBeInstanceOf(File);
    expect(await heldFile(of(256 * 1024 + 1), 'mapping')).toBe('too_large');
  });
});
