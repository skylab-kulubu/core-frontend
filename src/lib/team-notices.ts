import { ProblemError } from '@/lib/api/core';
import type { NoticeInput, TeamNotice } from '@/lib/api/workspace-notices';
import {
  WORKSPACE_PROBLEMS as P,
  type WorkspaceRole,
  type WorkspaceSummary,
} from '@/lib/api/workspaces';
import { mailOrigin } from '@/lib/event-mail';
import { taskProblemMessage } from '@/lib/team-tasks';

export const NOTICE_MAX = 1000;

/** Its length as core counts it: what is sent, by characters (an emoji is one). */
export const noticeLength = (text: string) => [...text.trim()].length;

/** How many are shown before "Hepsini göster"; the pinned ones always are. */
export const NOTICES_SHOWN = 3;

/** How long a pin stays, in days. */
export const PIN_DAYS = [
  { days: 3, label: '3 gün' },
  { days: 7, label: '1 hafta' },
  { days: 14, label: '2 hafta' },
  { days: 30, label: '30 gün' },
] as const;

/** `pin`: '' none, KEEP_PIN the one it has, else the days from now. */
export type NoticeForm = { body: string; pin: string; scope: string[] };
export const KEEP_PIN = 'keep';

export function noticeForm(notice: TeamNotice | null, scope: string[]): NoticeForm {
  return { body: notice?.body ?? '', pin: notice?.pinned ? KEEP_PIN : '', scope };
}

function pinnedUntil(pin: string, now: Date): string {
  return new Date(now.getTime() + Number(pin) * 86_400_000).toISOString();
}

/** What core is sent: a new one whole, an old one's changes alone. */
export function noticeBody(
  form: NoticeForm,
  start: NoticeForm | null,
  now: Date,
): { body: NoticeInput } | { error: string } {
  const text = form.body.trim();
  if (!text) return { error: 'Notu yaz.' };
  if (!start) {
    return {
      body: {
        body: text,
        scope: form.scope,
        ...(form.pin ? { pinnedUntil: pinnedUntil(form.pin, now) } : {}),
      },
    };
  }
  const body: NoticeInput = {};
  if (text !== start.body.trim()) body.body = text;
  if (form.pin !== start.pin) body.pinnedUntil = form.pin ? pinnedUntil(form.pin, now) : null;
  if (!sameScope(form.scope, start.scope)) body.scope = form.scope;
  return { body };
}

function sameScope(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** Whether a listed notice is the one sent, when core's answer to it was lost. */
export function sameNotice(sent: NoticeForm, kept: TeamNotice, teamId: string): boolean {
  const scope = kept.scope.filter((id) => id !== teamId);
  return sent.body.trim() === kept.body.trim() && sameScope(sent.scope, scope);
}

export function noticesShown<T extends Pick<TeamNotice, 'pinned'>>(rows: readonly T[]): T[] {
  const pinned = rows.filter((row) => row.pinned).length;
  return rows.slice(0, Math.max(pinned, NOTICES_SHOWN));
}

export function noticeAuthor({ author }: Pick<TeamNotice, 'author'>): string {
  if (!author) return 'Silinmiş kullanıcı';
  return `${author.firstName} ${author.lastName}`.trim() || 'Adsız';
}

/** Its first words without the Markdown marks: what its menu is named after. */
export function noticeName(body: string): string {
  const line = body
    .trim()
    .split('\n')[0]
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,6}|[-*]|\d+[.)])\s+/, '')
    .replace(/[*`]/g, '');
  return line.length > 40 ? `${line.slice(0, 40).trimEnd()}…` : line || 'Not';
}

/** Whether core lists the archived ones to them: the managers and the Privileged readers. */
export function readsNoticeArchive(
  summary: Pick<WorkspaceSummary, 'can'> | null,
  role: WorkspaceRole,
): boolean {
  return Boolean(summary?.can.manageSome) || role === 'privileged' || role === 'reader';
}

/** Notify's mail to a Team is its Leaders' alone (they pick the Team there). */
export function mailsTeam(role: WorkspaceRole): boolean {
  return role === 'leader' || role === 'subteam_leader';
}

/** Notify's send form, which opens on the Teams the person leads. */
export function teamMailHref(origin = mailOrigin()): string {
  return `${origin.replace(/\/+$/, '')}/mail-tasks/create`;
}

/** What core refused, in Turkish. */
export function noticeProblemMessage(error: unknown, fallback: string): string {
  if (error instanceof ProblemError) {
    if (error.code === P.noticeArchived) return 'Not arşivde.';
    if (error.code === P.tooManyNotices) {
      return `Ekipte en çok ${Number(error.fields.max) || 500} not olur. Eskileri arşivle.`;
    }
  }
  return taskProblemMessage(error, fallback);
}
