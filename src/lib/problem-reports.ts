import { ProblemError } from '@/lib/api/core';
import {
  problemReportsApi,
  type ProblemReportKind,
  type ProblemReportStatus,
  type ProblemReportSummary,
} from '@/lib/api/problem-reports';
import { coreProblemMessage } from '@/lib/core-problems';
import type { StatusChipKind } from '@/lib/status-chip';

export const PROBLEM_REPORTS_TITLE = 'Sorun bildirimleri';

/**
 * Sent on the window when a report was answered, closed or reopened: the menu counts again. A
 * CustomEvent whose `detail` is a number says how many are open, so nothing is read for it.
 */
export const PROBLEM_REPORTS_CHANGED = 'skylab:problem-reports-changed';

export const REPORT_KIND: Record<ProblemReportKind, string> = {
  bug: 'Hata',
  suggestion: 'Öneri',
  other: 'Diğer',
};

export const REPORT_STATUS: Record<ProblemReportStatus, { label: string; kind: StatusChipKind }> = {
  open: { label: 'Açık', kind: 'pending' },
  closed: { label: 'Kapalı', kind: 'ended' },
};

const APPS: Record<string, string> = { skyapp: 'SkyApp' };
const PLATFORMS: Record<string, string> = { ios: 'iOS', android: 'Android' };

export const reportAppName = (app: string) => APPS[app] ?? app;
export const reportPlatform = (platform: string) => PLATFORMS[platform.toLowerCase()] ?? platform;

const WHEN = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

export function reportWhen(raw: string): string {
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? '—' : WHEN.format(at);
}

/** At most this many pages of 100 a list reads (core's page is 100 at most). */
const MAX_PAGES = 20;

/** The most reports a list shows. */
export const REPORTS_MAX = MAX_PAGES * 100;

/**
 * Every report core gives this person: the open ones first, then the closed, newest first. `more`:
 * core has more than the list reads.
 */
export async function readProblemReports(
  status?: ProblemReportStatus,
): Promise<{ rows: ProblemReportSummary[]; more: boolean }> {
  // By id: a report closed between two pages comes on both
  const byId = new Map<string, ProblemReportSummary>();
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const answer = await problemReportsApi.list({ status, cursor, limit: 100 });
    for (const row of answer.items ?? []) byId.set(row.id, row);
    if (!answer.nextCursor) return { rows: [...byId.values()], more: false };
    cursor = answer.nextCursor;
  }
  return { rows: [...byId.values()], more: true };
}

/** The versions among the reports, the newest first ("2.10.0" before "2.9.1"). */
export function reportVersions(rows: readonly ProblemReportSummary[]): string[] {
  const versions = new Set(rows.map((row) => row.appVersion).filter(Boolean));
  return [...versions].sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
}

/** Whether core no longer shows the report to this person, or it is deleted. */
export const reportGone = (error: unknown) =>
  error instanceof ProblemError && (error.status === 403 || error.status === 404);

const FIELD_REASONS: Record<string, string> = {
  answer: 'Yanıt geçersiz; metni denetle.',
  status: 'Durum değiştirilemedi; sayfayı yenileyip tekrar dene.',
  updatedAt: 'Bildirimin güncel hâli okunamadı; sayfayı yenileyip tekrar dene.',
};

/** core's refusal on a problem report, in Turkish. */
export function reportProblem(error: unknown, fallback: string): string {
  if (error instanceof ProblemError && error.code === 'private_media_disabled') {
    return 'Ekran görüntüleri şu an kapalı.';
  }
  if (error instanceof ProblemError && error.code === 'problem_report_invalid') {
    const fields = Array.isArray(error.fields.fields) ? error.fields.fields : [];
    const reasons = fields.map((field) => FIELD_REASONS[String(field)]).filter(Boolean);
    if (reasons.length) return reasons.join(' ');
  }
  return coreProblemMessage(error, fallback, {
    403: 'Bu bildirimi görme yetkin yok.',
    404: 'Bildirim bulunamadı; silinmiş olabilir.',
  });
}
