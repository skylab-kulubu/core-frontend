import { ProblemError } from '@/lib/api/core';
import { displayCreateBlock, displayCreateFailure } from '@/lib/attendance-displays';

const NOW = new Date('2026-12-23T12:00:00Z');

it.each([
  ['draft', '2026-12-24T09:00:00Z', 'yayımlanınca'],
  ['cancelled', '2026-12-24T09:00:00Z', 'iptal edilmiş'],
  ['published', '2026-12-01T09:00:00Z', 'bitmiş'],
  ['published', undefined, 'tarihini gir'],
])('makes no link for a %s event that starts at %s', (status, startDate, words) => {
  expect(displayCreateBlock({ status, startDate }, NOW)).toContain(words);
});

it('makes links for an open event', () => {
  const startDate = '2026-12-24T09:00:00Z';
  expect(displayCreateBlock({ status: 'published', startDate }, NOW)).toBeNull();
});

it.each([
  ['attendance_display_invalid', { fields: ['label'] }, 'Ad 1–80 karakter olmalı.'],
  ['attendance_display_invalid', { fields: ['ttlSeconds'] }, 'QR süresi geçersiz; yeniden seç.'],
  [
    'attendance_display_invalid',
    { fields: ['sessionId'] },
    'Oturum artık yok ya da iptal edilmiş; sayfayı yenileyip yeniden seç.',
  ],
  ['session_times_required', {}, 'Oturumun başlangıç ve bitiş saati olmalı.'],
  ['event_dates_required', {}, 'Önce etkinliğin tarihini gir.'],
])('says why core refused: %s %j', (code, fields, message) => {
  expect(displayCreateFailure(new ProblemError(400, 'Bad Request', { code, fields }))).toBe(
    message,
  );
});
