import { ProblemError } from '@/lib/api/core';
import {
  KEEP_PIN,
  noticeAuthor,
  noticeBody,
  noticeForm,
  noticeName,
  noticeProblemMessage,
  noticesShown,
  readsNoticeArchive,
  sameNotice,
  teamMailHref,
} from '@/lib/team-notices';
import { notice } from '@/test/team-notices';
import { summaryFor } from '@/test/team-tasks';

const NOW = new Date('2026-12-02T09:00:00Z');

it('sends a new one whole, its pin as an instant', () => {
  const form = { body: '  Toplantı Zoom’da. ', pin: '7', scope: ['cv'] };
  expect(noticeBody(form, null, NOW)).toEqual({
    body: { body: 'Toplantı Zoom’da.', scope: ['cv'], pinnedUntil: '2026-12-09T09:00:00.000Z' },
  });
  expect(noticeBody({ ...form, pin: '' }, null, NOW)).toEqual({
    body: { body: 'Toplantı Zoom’da.', scope: ['cv'] },
  });
  expect(noticeBody({ ...form, body: ' \n' }, null, NOW)).toEqual({ error: 'Notu yaz.' });
});

it('sends an old one’s changes alone', () => {
  const start = noticeForm(notice({ pinned: true, pinnedUntil: '2026-12-08T21:00:00Z' }), []);
  expect(start.pin).toBe(KEEP_PIN);
  expect(noticeBody(start, start, NOW)).toEqual({ body: {} });
  expect(noticeBody({ ...start, pin: '' }, start, NOW)).toEqual({ body: { pinnedUntil: null } });
  expect(noticeBody({ ...start, pin: '3' }, start, NOW)).toEqual({
    body: { pinnedUntil: '2026-12-05T09:00:00.000Z' },
  });
  expect(noticeBody({ ...start, body: 'Yeni', scope: ['rl'] }, start, NOW)).toEqual({
    body: { body: 'Yeni', scope: ['rl'] },
  });
});

it('starts one whose pin has passed without a pin', () => {
  expect(noticeForm(notice({ pinnedUntil: '2026-11-01T00:00:00Z' }), []).pin).toBe('');
});

it('knows the one it sent by its text and scope', () => {
  const sent = { body: 'Metin ', pin: '', scope: [] };
  expect(sameNotice(sent, notice({ body: 'Metin', scope: ['airlab'] }), 'airlab')).toBe(true);
  expect(sameNotice(sent, notice({ body: 'Metin', scope: ['cv'] }), 'airlab')).toBe(false);
});

it('shows three, and every pinned one', () => {
  const rows = (pinned: number, all: number) =>
    Array.from({ length: all }, (_, i) => notice({ id: `n${i}`, pinned: i < pinned }));
  expect(noticesShown(rows(0, 5))).toHaveLength(3);
  expect(noticesShown(rows(4, 6))).toHaveLength(4);
  expect(noticesShown(rows(1, 2))).toHaveLength(2);
});

it('names a notice without its Markdown', () => {
  expect(noticeName('## **Zoom** [bağlantısı](https://ornek.test)\nikinci')).toBe(
    'Zoom bağlantısı',
  );
  expect(noticeName('a'.repeat(60))).toBe(`${'a'.repeat(40)}…`);
  expect(noticeName('**')).toBe('Not');
});

it('names an erased writer', () => {
  expect(noticeAuthor(notice())).toBe('Ayşe Kaya');
  expect(noticeAuthor(notice({ author: null }))).toBe('Silinmiş kullanıcı');
});

it('offers the archive to whom core lists it', () => {
  const reads = (role: Parameters<typeof summaryFor>[0]) =>
    readsNoticeArchive(summaryFor(role), role);
  expect(
    ['leader', 'subteam_leader', 'privileged', 'reader', 'member'].map((r) => reads(r as 'member')),
  ).toEqual([true, true, true, true, false]);
});

it('opens Notify’s send form', () => {
  expect(teamMailHref('https://notify.example.com/')).toBe(
    'https://notify.example.com/mail-tasks/create',
  );
});

it('says core’s refusals', () => {
  const says = (code: string, fields = {}) =>
    noticeProblemMessage(new ProblemError(409, 'x', { code, fields }), 'Olmadı');
  expect(says('notice_archived')).toBe('Not arşivde.');
  expect(says('too_many_notices', { max: 500 })).toContain('en çok 500 not');
  expect(says('directory_unavailable')).toContain('Ekip bilgisi şu an okunamıyor');
});
