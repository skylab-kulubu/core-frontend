import { ProblemError } from '@/lib/api/core';
import { problemReportsApi, type ProblemReportSummary } from '@/lib/api/problem-reports';
import { readProblemReports, reportProblem, reportVersions } from '@/lib/problem-reports';

const row = (id: string, appVersion = '2.4.1'): ProblemReportSummary => ({
  id,
  app: 'skyapp',
  kind: 'bug',
  preview: 'Takvim açılmıyor',
  appVersion,
  platform: 'ios',
  status: 'open',
  createdAt: '2026-12-20T10:00:00Z',
});

const problem = (status: number, code: string, fields: Record<string, unknown> = {}) =>
  new ProblemError(status, 'Core title', { code, detail: 'Core detail.', fields });

afterEach(() => jest.restoreAllMocks());

it('reads every page once, a report that moved between two pages too', async () => {
  const list = jest
    .spyOn(problemReportsApi, 'list')
    .mockResolvedValueOnce({ items: [row('a'), row('b')], nextCursor: 'c1' })
    .mockResolvedValueOnce({ items: [row('b'), row('c')], nextCursor: '' });
  const { rows, more } = await readProblemReports('open');
  expect(more).toBe(false);
  expect(rows.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
  expect(list).toHaveBeenLastCalledWith({ status: 'open', cursor: 'c1', limit: 100 });
});

it('stops after 2000 and says there are more', async () => {
  const list = jest
    .spyOn(problemReportsApi, 'list')
    .mockResolvedValue({ items: [row('a')], nextCursor: 'next' });
  expect((await readProblemReports()).more).toBe(true);
  expect(list).toHaveBeenCalledTimes(20);
});

it('lists the versions newest first', () => {
  expect(reportVersions([row('a', '2.9.1'), row('b', '2.10.0'), row('c', '2.9.1')])).toEqual([
    '2.10.0',
    '2.9.1',
  ]);
});

describe('problemReportsApi.image', () => {
  it('opens a link of any core address through the panel, its token kept', async () => {
    const fetched = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      blob: async () => new Blob(['x']),
    });
    const before = global.fetch;
    global.fetch = fetched as unknown as typeof fetch;
    try {
      await problemReportsApi.image({
        url: 'https://api.example.com/api/v1/problem-reports/r1/images/m1/content?token=abc',
        expiresAt: '',
      });
    } finally {
      global.fetch = before;
    }
    expect(fetched.mock.calls[0][0]).toBe(
      '/api/bff/core/v1/problem-reports/r1/images/m1/content?token=abc',
    );
  });
});

describe('reportProblem', () => {
  it.each([
    [400, 'problem_report_app_unknown', {}, /almıyor/],
    [400, 'problem_report_invalid', {}, /geçersiz/],
    [400, 'problem_report_invalid', { fields: ['answer'] }, /Yanıt geçersiz/],
    [403, 'problem_report_forbidden', {}, /yetkin yok/],
    [404, 'problem_report_not_found', {}, /bulunamadı/],
    [409, 'problem_report_changed', {}, /bu arada değişti/],
    [422, 'private_media_disabled', {}, /şu an kapalı/],
    [429, 'problem_report_rate_limited', { retryAfterSeconds: 60 }, /1 (dk|dakika) sonra/],
    [429, 'problem_report_image_status_rate_limited', {}, /biraz sonra/],
    [503, 'problem_report_unavailable', {}, /okunamıyor/],
    [503, 'private_media_unavailable', {}, /ulaşılamıyor/],
    [403, 'media_link_expired', {}, /süresi doldu/],
    [403, 'media_link_invalid', {}, /geçersiz/],
  ])('explains %i %s', (status, code, fields, text) => {
    expect(reportProblem(problem(status, code, fields), 'Olmadı')).toMatch(text);
  });
});
