import { ProblemError } from '@/lib/api/core';
import type { Resource, ResourceInput, ResourceKind } from '@/lib/api/workspace-learning';
import { WORKSPACE_PROBLEMS as P, type WorkspaceSummary } from '@/lib/api/workspaces';
import { coreProblemMessage } from '@/lib/core-problems';
import { learningProblemMessage } from '@/lib/team-learning';
import {
  FILE_SCAN_LABELS,
  LINK_MAX,
  TEAM_SUBMISSION_MAX_BYTES,
  taskProblemMessage,
  validLink,
} from '@/lib/team-tasks';
import { formatBytes } from '@/lib/uploads/messages';

// core's limits (docs/team-workspace.md, "Resources")
export const RESOURCE_TITLE_MAX = 120;
export const RESOURCE_NOTE_MAX = 10_000;
export const RESOURCE_TAGS_MAX = 10;
export const RESOURCE_TAG_MAX = 30;
export const RESOURCE_QUERY_MAX = 100;

/** The files the picker offers: what `team_resource` takes. */
export const RESOURCE_ACCEPT =
  '.pdf,.jpg,.jpeg,.png,.docx,.pptx,.zip,application/pdf,image/jpeg,image/png,application/zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation';
const RESOURCE_TYPES = 'PDF, JPEG, PNG, DOCX, PPTX ya da ZIP';
export const RESOURCE_FILE_RULES = `${RESOURCE_TYPES}; en çok 50 MB.`;

export const RESOURCES_CLOSED = 'Bu ekipte kaynakları yalnız yönetenler ekler.';

export const RESOURCE_KIND_LABELS: Record<ResourceKind, string> = {
  link: 'Bağlantı',
  file: 'Dosya',
  note: 'Not',
};

export function resourcesHref(teamId: string): string {
  return `/my-teams/${encodeURIComponent(teamId)}/resources`;
}

export function resourceHref(teamId: string, resourceId: string): string {
  return `${resourcesHref(teamId)}/${encodeURIComponent(resourceId)}`;
}

/** The case aside, as core keeps a resource's tags once each. */
export function sameTag(a: string, b: string): boolean {
  return a.localeCompare(b, 'en', { sensitivity: 'accent' }) === 0;
}

function once(tags: readonly string[]): string[] {
  return tags.filter((tag, index) => tags.findIndex((other) => sameTag(other, tag)) === index);
}

/** Every tag of the resources once, in order. */
export function tagsOf(resources: readonly Pick<Resource, 'tags'>[]): string[] {
  return once(resources.flatMap((row) => row.tags)).sort((a, b) => a.localeCompare(b, 'tr'));
}

/** The tags typed in one line, with commas between them and a # or not. */
export function parseTags(text: string): string[] {
  const typed = text.split(',').map((tag) => tag.trim().replace(/^#+/, '').trim());
  return once(typed.filter(Boolean));
}

/** Why a file does not open; null when it does. */
export function fileState(row: Pick<Resource, 'file' | 'fileRemoved'>): string | null {
  if (row.fileRemoved) return 'silindi';
  if (!row.file) return 'dosya yok';
  return row.file.scan === 'clean' ? null : (FILE_SCAN_LABELS[row.file.scan] ?? row.file.scan);
}

/** What a resource says under its title: its address, its file, or its beginning. */
export function resourceLine(
  row: Pick<Resource, 'kind' | 'url' | 'file' | 'fileRemoved' | 'excerpt'>,
) {
  switch (row.kind) {
    case 'link':
      return row.url.replace(/^https?:\/\//i, '');
    case 'file':
      if (row.fileRemoved) return 'Saklama süresi doldu';
      return row.file ? `${row.file.name} · ${formatBytes(row.file.size)}` : '';
    default:
      // Its Markdown marks aside
      return row.excerpt
        .replace(/\*\*|`|^#{1,6}\s+/gm, '')
        .replace(/\s+/g, ' ')
        .trim();
  }
}

/** Whether a file among them is still being scanned. */
export function anyScanning(rows: readonly Pick<Resource, 'file'>[] | null): boolean {
  return Boolean(rows?.some((row) => row.file?.scan === 'pending'));
}

/**
 * The scopes the reader may add a resource to, as the summary the scope picker reads: a manager
 * those they manage, a member (while the Team leaves the library open) the whole Team and the
 * Sub-teams they are in. null: they may not add at all.
 */
export function resourceScopes(
  summary: WorkspaceSummary | null,
  groups: readonly string[],
): WorkspaceSummary | null {
  if (!summary) return null;
  const open = summary.settings.memberResources !== false;
  const within = (path: string) =>
    groups.some((group) => group === path || group.startsWith(`${path}/`));
  const belongs = (['member', 'subteam_leader', 'leader'] as const).some(
    (role) => role === summary.role,
  );
  const manage = Boolean(summary.can.manage) || (open && (belongs || within(summary.team.path)));
  const subTeams = summary.subTeams.map((sub) => ({
    ...sub,
    canManage: sub.canManage || (open && within(sub.path)),
  }));
  if (!manage && !subTeams.some((sub) => sub.canManage)) return null;
  return { ...summary, can: { ...summary.can, manage }, subTeams };
}

export type ResourceForm = {
  kind: ResourceKind;
  title: string;
  url: string;
  note: string;
  tags: string;
  moduleId: string;
  scope: string[];
};

export function resourceForm(row: Resource | null, scope: string[]): ResourceForm {
  return {
    kind: row?.kind ?? 'link',
    title: row?.title ?? '',
    url: row?.url ?? '',
    note: row?.note ?? '',
    tags: row?.tags.join(', ') ?? '',
    moduleId: row?.moduleId ?? '',
    scope: row?.scope ?? scope,
  };
}

type Checked<T> = { body: T } | { error: string };

/** What the form's own kind holds, or what is wrong with it; a file is the new one's upload. */
function contentOf(form: ResourceForm): Checked<Pick<ResourceInput, 'url' | 'note'>> {
  if (form.kind === 'link') {
    const url = form.url.trim();
    if (!validLink(url)) {
      return {
        error: `Bağlantı http:// ya da https:// ile başlamalı (en çok ${LINK_MAX} karakter).`,
      };
    }
    return { body: { url } };
  }
  if (form.kind === 'note') {
    return form.note.trim() ? { body: { note: form.note } } : { error: 'Notu yaz.' };
  }
  return { body: {} };
}

function checked(form: ResourceForm): Checked<ResourceInput & { title: string; tags: string[] }> {
  const title = form.title.trim();
  if (!title) return { error: 'Başlık yaz.' };
  const content = contentOf(form);
  if ('error' in content) return content;
  const tags = parseTags(form.tags);
  if (tags.length > RESOURCE_TAGS_MAX) {
    return { error: `En çok ${RESOURCE_TAGS_MAX} etiket yazılabilir.` };
  }
  if (tags.some((tag) => [...tag].length > RESOURCE_TAG_MAX)) {
    return { error: `Etiket en çok ${RESOURCE_TAG_MAX} karakter olabilir.` };
  }
  return {
    body: { title, ...content.body, tags, moduleId: form.moduleId || null, scope: form.scope },
  };
}

/** What adds a resource (core POST …/resources), or what to correct first. */
export function newResourceBody(form: ResourceForm, mediaId?: string): Checked<ResourceInput> {
  const result = checked(form);
  if ('error' in result) return result;
  if (form.kind === 'file' && !mediaId) return { error: 'Dosyayı yükle.' };
  return { body: { kind: form.kind, ...result.body, ...(mediaId ? { mediaId } : {}) } };
}

/** What changed since the form opened with `start`; what is left out stays as it is. */
export function resourceChanges(form: ResourceForm, start: ResourceForm): Checked<ResourceInput> {
  const now = checked(form);
  if ('error' in now) return now;
  const before: ResourceInput = {
    title: start.title,
    url: start.url,
    note: start.note,
    tags: parseTags(start.tags),
    moduleId: start.moduleId || null,
    scope: start.scope,
  };
  const body = Object.fromEntries(
    Object.entries(now.body).filter(
      ([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(before[key as keyof ResourceInput]),
    ),
  );
  return { body };
}

/** The resource core keeps for `sent`; a list has no whole note, so its title and tags tell. */
export function sameResource(sent: ResourceInput, kept: Resource): boolean {
  if (sent.mediaId) return kept.file?.mediaId === sent.mediaId;
  return (
    sent.kind === kept.kind &&
    sent.title === kept.title &&
    (sent.url ?? '') === kept.url &&
    (sent.moduleId ?? null) === kept.moduleId &&
    (sent.tags ?? []).length === kept.tags.length
  );
}

/** Why a picked file is not sent at all; null when it may go. */
export function resourceFileRefusal(file: Pick<File, 'name' | 'size'>): string | null {
  if (!/\.(pdf|jpe?g|png|docx|pptx|zip)$/i.test(file.name)) {
    return `Yalnız ${RESOURCE_TYPES} yüklenebilir.`;
  }
  if (file.size > TEAM_SUBMISSION_MAX_BYTES) {
    return 'Dosya çok büyük (en çok 50 MB). Büyük dosya için bağlantı ekle.';
  }
  return null;
}

/** The Team keeps its library to its managers. */
export function resourcesAreClosed(error: unknown): boolean {
  return error instanceof ProblemError && error.code === P.resourcesClosed;
}

/** Why core refused an upload. */
export function resourceUploadFailure(error: unknown): string {
  if (error instanceof ProblemError) {
    if (error.status === 415 || error.code === 'media_type_not_allowed') {
      return `Bu dosya türü kabul edilmiyor. ${RESOURCE_TYPES} yükle.`;
    }
    if (error.status === 413 || error.code === 'media_too_large') {
      return 'Dosya çok büyük (en çok 50 MB).';
    }
    if (error.code === 'purpose_forbidden') return 'Şu an dosya yüklenemiyor.';
  }
  return resourceProblemMessage(error, 'Yüklenemedi');
}

/** What core refused, in Turkish. */
export function resourceProblemMessage(error: unknown, fallback: string): string {
  if (error instanceof ProblemError) {
    const max = Number(error.fields.max);
    switch (error.code) {
      case P.resourcesClosed:
        return RESOURCES_CLOSED;
      case P.resourceArchived:
        return 'Kaynak arşivde.';
      case P.tooManyResources:
        return `Ekipte en çok ${max || 500} kaynak olur.`;
      case P.tooManyOwnResources:
        return `En çok ${max || 100} kaynak ekleyebilirsin.`;
      case P.fileInvalid:
        return 'Bu dosya kullanılamaz. Yeniden yükle.';
      case P.mediaScanning:
      case P.mediaRejected:
        return taskProblemMessage(error, fallback);
    }
  }
  return learningProblemMessage(error, fallback);
}
