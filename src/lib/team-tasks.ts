import { ProblemError } from '@/lib/api/core';
import type {
  Assignment,
  AssignmentState,
  FileScan,
  Submission,
  SubmissionType,
  Task,
  TaskCounts,
  TaskInput,
} from '@/lib/api/workspaces';
import { WORKSPACE_PROBLEMS as P } from '@/lib/api/workspaces';
import { coreProblemMessage } from '@/lib/core-problems';
import type { StatusChipKind } from '@/lib/status-chip';
import { istanbulLocalToIso, shortWhen } from '@/lib/team-workspace';

/** core's limits on a task and a submission (docs/team-workspace.md, "Tasks"). */
export const TASK_TITLE_MAX = 120;
export const TASK_DESCRIPTION_MAX = 10_000;
export const TASK_SCORE_MAX = 1000;
export const TASK_PEOPLE_MAX = 200;
export const SUBMISSION_FILES_MAX = 10;
export const SUBMISSION_LINKS_MAX = 5;
export const SUBMISSION_TEXT_MAX = 10_000;
export const LINK_MAX = 500;
export const COMMENT_MAX = 2000;
/** A `team_submission` Media: 50 MiB at most (core's single-step ceiling is as large). */
export const TEAM_SUBMISSION_MAX_BYTES = 50 * 1024 * 1024;

/** The files the picker offers: what `team_submission` takes (a notebook goes inside a ZIP). */
export const SUBMISSION_ACCEPT =
  '.pdf,.jpg,.jpeg,.png,.docx,.zip,application/pdf,image/jpeg,image/png,application/zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ALLOWED_EXTENSIONS = /\.(pdf|jpe?g|png|docx|zip)$/i;

export const TASK_STATE_LABELS: Record<AssignmentState, string> = {
  assigned: 'Atandı',
  missing: 'Eksik',
  submitted: 'Teslim edildi',
  late: 'Geç teslim',
  returned: 'Düzeltme istendi',
  accepted: 'Kabul edildi',
  excused: 'Muaf',
};

export const SUBMISSION_TYPE_LABELS: Record<SubmissionType, string> = {
  file: 'Dosya',
  link: 'Bağlantı',
  text: 'Metin',
  none: 'Tamamladım',
};

export const FILE_SCAN_LABELS: Record<FileScan, string> = {
  pending: 'taranıyor',
  clean: 'tarandı',
  rejected: 'taramada reddedildi',
};

export function taskStateChip(state: AssignmentState): StatusChipKind {
  switch (state) {
    case 'accepted':
      return 'active';
    case 'submitted':
      return 'upcoming';
    case 'late':
    case 'returned':
      return 'pending';
    case 'missing':
      return 'passive';
    default:
      return 'neutral';
  }
}

/** The state's chip text; an accepted one with its score ("Kabul · 9"). */
export function taskStateLabel(
  assignment: Pick<Assignment, 'state' | 'score'>,
  maxScore: number | null,
): string {
  if (assignment.state === 'accepted' && maxScore !== null && assignment.score !== null) {
    return `Kabul · ${assignment.score}`;
  }
  return TASK_STATE_LABELS[assignment.state] ?? assignment.state;
}

/** Where a task stands for its list: a draft, open until its due, past it, or archived. */
export type TaskPhase = 'draft' | 'open' | 'past' | 'archived';

export function taskPhase(
  task: Pick<Task, 'status' | 'dueAt' | 'archivedAt'>,
  now: Date,
): TaskPhase {
  if (task.archivedAt) return 'archived';
  if (task.status === 'draft') return 'draft';
  return new Date(task.dueAt).getTime() > now.getTime() ? 'open' : 'past';
}

export const TASK_PHASE_LABELS: Record<TaskPhase, string> = {
  draft: 'Taslak',
  open: 'Açık',
  past: 'Süresi geçti',
  archived: 'Arşivde',
};

export function taskPhaseChip(phase: TaskPhase): StatusChipKind {
  switch (phase) {
    case 'draft':
      return 'draft';
    case 'open':
      return 'upcoming';
    case 'past':
      return 'ended';
    default:
      return 'neutral';
  }
}

/** Versions waiting for a review: sent on time or late, not reviewed yet. */
export function awaitingReview(counts: Partial<TaskCounts> | undefined): number {
  return (counts?.submitted ?? 0) + (counts?.late ?? 0);
}

/** People who sent something (reviewed or not). */
export function handedIn(counts: Partial<TaskCounts> | undefined): number {
  return (
    (counts?.submitted ?? 0) +
    (counts?.late ?? 0) +
    (counts?.returned ?? 0) +
    (counts?.accepted ?? 0)
  );
}

/**
 * The counts of the assignments the reader sees, as core counts a task's (out-of-scope ones only
 * in `outOfScope`): a Sub-team's Leader reads their own people's lines, not the whole task's.
 */
export function countsOf(
  lines: ReadonlyArray<Pick<Assignment, 'state' | 'outOfScope'>>,
): TaskCounts {
  const counts: TaskCounts = {
    assigned: 0,
    missing: 0,
    submitted: 0,
    late: 0,
    returned: 0,
    accepted: 0,
    excused: 0,
    outOfScope: 0,
    total: 0,
  };
  for (const line of lines) {
    if (line.outOfScope) {
      counts.outOfScope += 1;
      continue;
    }
    counts[line.state] += 1;
    counts.total += 1;
  }
  return counts;
}

/** The parts of a task's bar, in the order drawn, each with its colour. */
export const TASK_BAR: ReadonlyArray<{ state: AssignmentState; label: string; tone: string }> = [
  { state: 'accepted', label: 'Kabul edildi', tone: 'bg-emerald-400' },
  { state: 'submitted', label: 'Değerlendirme bekliyor', tone: 'bg-skylab-400' },
  { state: 'late', label: 'Geç teslim', tone: 'bg-amber-400' },
  { state: 'returned', label: 'Düzeltme istendi', tone: 'bg-orange-400' },
  { state: 'missing', label: 'Eksik', tone: 'bg-red-400' },
  { state: 'assigned', label: 'Atandı', tone: 'bg-neutral-500' },
  { state: 'excused', label: 'Muaf', tone: 'bg-neutral-700' },
];

/**
 * The person's own extension, only while it is later than the task's due: once the task's due
 * moved past it, core still answers the old one, which no longer counts.
 */
export function extensionOf(
  assignment: Pick<Assignment, 'extendedDueAt'>,
  task: Pick<Task, 'dueAt'>,
): string | null {
  const extended = assignment.extendedDueAt;
  if (!extended) return null;
  return new Date(extended).getTime() > new Date(task.dueAt).getTime() ? extended : null;
}

/** Whether the person's close (their own, an extension moves it) has passed. */
export function closePassed(assignment: Pick<Assignment, 'closeAt'>, now: Date): boolean {
  return Boolean(assignment.closeAt && new Date(assignment.closeAt).getTime() < now.getTime());
}

/** Why the person may not send a version now, in their words. */
export function refusalMessage(
  code: string | undefined,
  assignment?: Pick<Assignment, 'closeAt'>,
  now: Date = new Date(),
): string {
  switch (code) {
    case P.taskNotOpen:
      return 'Görev şu an teslim almıyor.';
    case P.assignmentExcused:
      return 'Bu görevden muafsın.';
    case P.assignmentAccepted:
      return 'Teslimin kabul edildi.';
    case P.submissionClosed:
      return assignment?.closeAt
        ? `Teslim ${shortWhen(assignment.closeAt, now)} kapandı.`
        : 'Teslim kapandı.';
    case P.notInScope:
      return 'Artık bu görevin kapsamında değilsin; teslim edemezsin.';
    case P.notAssigned:
      return 'Bu görev sana atanmamış.';
    default:
      return 'Şu an teslim edemezsin.';
  }
}

/** A task command refused by core, in the panel's words. */
export function taskProblemMessage(error: unknown, fallback: string): string {
  if (error instanceof ProblemError) {
    switch (error.code) {
      case P.moduleInvalid:
        return 'Seçilen modül artık yok ya da arşivde.';
      case P.scopeInvalid:
        return 'Kapsam yalnız bu ekip ya da alt ekipleri olabilir.';
      case P.peopleInvalid:
        return 'Seçilen kişilerden biri artık kapsamda değil.';
      case P.taskNotDraft:
        return 'Görev zaten yayımlanmış; sayfayı yenile.';
      case P.taskDuePassed:
        return 'Son tarih geçmiş. Önce son tarihi ileri al, sonra yayımla.';
      case P.taskNotEditable:
        return 'Yayımlanmış görevde yalnız başlık, açıklama, son tarih ve kapanış değişir; arşivdeki görev değişmez.';
      case P.taskArchived:
        return 'Görev zaten arşivde.';
      case P.taskNotArchived:
        return 'Görev arşivde değil.';
      case P.taskNotOpen:
        return 'Görev açık değil (taslak ya da arşivde).';
      case P.submissionClosed:
      case P.assignmentExcused:
      case P.assignmentAccepted:
      case P.notInScope:
      case P.notAssigned:
        return refusalMessage(error.code);
      case P.notSubmitted:
        return 'Değerlendirilecek teslim yok.';
      case P.submissionChanged:
        return 'Bu arada yeni bir sürüm geldi. Son sürüm açıldı; ona göre değerlendir.';
      case P.fileInvalid:
        return 'Dosyalardan biri bu teslim için kullanılamaz. Dosyayı yeniden yükle.';
      case P.mediaScanning: {
        const seconds = Number(error.fields.retryAfterSeconds);
        return seconds > 0
          ? `Dosya taranıyor. ${Math.ceil(seconds)} saniye sonra yeniden dene.`
          : 'Dosya taranıyor. Biraz sonra yeniden dene.';
      }
      case P.mediaRejected:
        return 'Dosya taramada reddedildi; açılamaz.';
      case P.directoryUnavailable:
        return 'Ekip bilgisi şu an okunamıyor. Biraz sonra yeniden dene.';
    }
  }
  return coreProblemMessage(error, fallback);
}

/** Why a picked file is not sent at all; null when it may go. */
export function fileRefusal(file: Pick<File, 'name' | 'size'>): string | null {
  if (/\.ipynb$/i.test(file.name)) return "Notebook'u (.ipynb) ZIP içinde gönder.";
  if (!ALLOWED_EXTENSIONS.test(file.name)) {
    return 'Yalnız PDF, JPEG, PNG, DOCX ya da ZIP yüklenebilir.';
  }
  if (file.size > TEAM_SUBMISSION_MAX_BYTES) {
    return 'Dosya çok büyük (en çok 50 MB). Büyük dosya için bağlantı ver.';
  }
  return null;
}

/** Why core refused an upload, in the member's words. */
export function uploadFailure(error: unknown, file: Pick<File, 'name'>): string {
  if (error instanceof ProblemError) {
    if (error.status === 415 || error.code === 'media_type_not_allowed') {
      return /\.zip$/i.test(file.name)
        ? 'ZIP açılamadı. Dosyayı yeniden sıkıştırıp yükle.'
        : "Bu dosya türü kabul edilmiyor. PDF, JPEG, PNG, DOCX ya da ZIP yükle; notebook'u ZIP içinde gönder.";
    }
    if (error.status === 413 || error.code === 'media_too_large') {
      return 'Dosya çok büyük (en çok 50 MB).';
    }
    if (error.code === 'purpose_forbidden') return 'Şu an dosya yüklenemiyor.';
  }
  return coreProblemMessage(error, 'Yüklenemedi');
}

/** An http(s) address with a host, at most 500 characters (core's rule for a link). */
export function validLink(text: string): boolean {
  const value = text.trim();
  if (!value || value.length > LINK_MAX) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.host);
  } catch {
    return false;
  }
}

/** Whether a version has a file the scan threw out (the assignment still reads as sent). */
export function hasRejectedFile(submission: Pick<Submission, 'files'> | undefined): boolean {
  return Boolean(submission?.files.some((file) => file.scan === 'rejected'));
}

/** Whether a version has a file still being scanned. */
export function hasScanningFile(submission: Pick<Submission, 'files'> | undefined): boolean {
  return Boolean(submission?.files.some((file) => file.scan === 'pending'));
}

/** The form a task is written in: days and times as the date field types them (Istanbul). */
export type TaskForm = {
  title: string;
  description: string;
  dueLocal: string;
  closeLocal: string;
  submissionType: SubmissionType;
  maxScore: string;
  leadersIncluded: boolean;
  scope: string[];
  /** The task is for the people named alone. */
  named: boolean;
  people: string[];
  /** The course module it belongs to; '' for none. */
  moduleId: string;
};

/**
 * The body core takes for the form, or what is wrong with it. A published task changes only its
 * title, description, due and close (core: 409 task_not_editable for the rest).
 */
export function taskBody(
  form: TaskForm,
  { published, now }: { published: boolean; now: Date },
): { body: TaskInput } | { error: string } {
  const title = form.title.trim();
  if (!title) return { error: 'Başlık yaz.' };
  if (title.length > TASK_TITLE_MAX) return { error: 'Başlık en çok 120 karakter olabilir.' };
  if (form.description.length > TASK_DESCRIPTION_MAX) {
    return { error: 'Açıklama en çok 10.000 karakter olabilir.' };
  }
  const dueAt = istanbulLocalToIso(form.dueLocal);
  if (!dueAt) return { error: 'Son tarihi yaz.' };
  if (!published && new Date(dueAt).getTime() <= now.getTime()) {
    return { error: 'Son tarih gelecekte olmalı.' };
  }
  let closeAt: string | null = null;
  if (form.closeLocal) {
    const close = istanbulLocalToIso(form.closeLocal);
    if (!close) return { error: 'Kapanış tarihini tam yaz ya da boş bırak.' };
    if (new Date(close).getTime() < new Date(dueAt).getTime()) {
      return { error: 'Kapanış son tarihten önce olamaz.' };
    }
    closeAt = close;
  }
  const base: TaskInput = { title, description: form.description, dueAt, closeAt };
  if (published) return { body: base };
  let maxScore: number | null = null;
  if (form.maxScore.trim()) {
    const score = Number(form.maxScore);
    if (!Number.isInteger(score) || score < 1 || score > TASK_SCORE_MAX) {
      return { error: 'Puan 1 ile 1000 arasında tam sayı olmalı.' };
    }
    maxScore = score;
  }
  if (form.named && !form.people.length) return { error: 'En az bir kişi seç.' };
  if (form.named && form.people.length > TASK_PEOPLE_MAX) {
    return { error: 'En çok 200 kişi seçilebilir.' };
  }
  return {
    body: {
      ...base,
      submissionType: form.submissionType,
      maxScore,
      leadersIncluded: form.leadersIncluded,
      scope: form.scope,
      people: form.named ? form.people : [],
    },
  };
}

/**
 * A new due for one person (`bulk` false: not before the task's due) or for everyone without a
 * submission (`bulk`: after the task's due); ahead of now either way.
 */
export function extensionDue(
  local: string,
  task: Pick<Task, 'dueAt'>,
  now: Date,
  bulk: boolean,
): { dueAt: string } | { error: string } {
  const dueAt = istanbulLocalToIso(local);
  if (!dueAt) return { error: 'Yeni son tarihi yaz.' };
  const at = new Date(dueAt).getTime();
  if (at <= now.getTime()) return { error: 'Yeni son tarih gelecekte olmalı.' };
  const taskDue = new Date(task.dueAt).getTime();
  if (bulk ? at <= taskDue : at < taskDue) {
    return { error: 'Yeni son tarih görevin son tarihinden sonra olmalı.' };
  }
  return { dueAt };
}

/** A score typed for a task with a maximum: a whole number from 0 to it; '' is no score. */
export function scoreValue(
  text: string,
  maxScore: number,
): { score: number | null } | { error: string } {
  if (!text.trim()) return { score: null };
  const score = Number(text);
  if (!Number.isInteger(score) || score < 0 || score > maxScore) {
    return { error: `Puan 0 ile ${maxScore} arasında tam sayı olmalı.` };
  }
  return { score };
}

/** The workspace's task pages under a Team's page. */
export function tasksHref(teamId: string): string {
  return `/my-teams/${encodeURIComponent(teamId)}/tasks`;
}

export function taskHref(teamId: string, taskId: string): string {
  return `${tasksHref(teamId)}/${encodeURIComponent(taskId)}`;
}
