'use client';

import {
  Button,
  FileUpload,
  IconButton,
  Notice,
  cn,
  type FileUploadItem,
} from '@skylab-kulubu/skylcn-ui';
import { ExternalLink, FileText, Link2, Plus, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { StatusChip } from '@/components/chrome/StatusChip';
import { TextArea } from '@/components/chrome/TextArea';
import { DatePicker } from '@/components/forms/DatePicker';
import { mediaApi } from '@/lib/api/media';
import { ProblemError } from '@/lib/api/core';
import {
  WORKSPACE_PROBLEMS as P,
  workspacesApi,
  type AssignmentDetail,
  type ReviewDecision,
  type Submission,
  type SubmissionFile,
  type SubmissionInput,
  type Task,
  type TaskComment,
} from '@/lib/api/workspaces';
import {
  COMMENT_MAX,
  FILE_SCAN_LABELS,
  LINK_MAX,
  SUBMISSION_ACCEPT,
  SUBMISSION_FILES_MAX,
  SUBMISSION_LINKS_MAX,
  SUBMISSION_TEXT_MAX,
  closePassed,
  extensionDue,
  extensionOf,
  fileRefusal,
  hasRejectedFile,
  hasScanningFile,
  refusalMessage,
  scoreValue,
  taskProblemMessage,
  taskStateChip,
  taskStateLabel,
  uploadFailure,
  validLink,
} from '@/lib/team-tasks';
import { lineName, shortWhen } from '@/lib/team-workspace';
import { formatBytes } from '@/lib/uploads/messages';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** While a version's file is being scanned, the assignment is read again this often. */
const SCAN_POLL_MS = 10_000;

type TaskFacts = Pick<
  Task,
  'id' | 'teamId' | 'title' | 'dueAt' | 'closeAt' | 'submissionType' | 'maxScore'
>;

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
      {text}
    </p>
  ) : null;
}

function Muted({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('text-muted-foreground', TEXT_SECONDARY, className)}>{children}</p>;
}

/** "2. sürüm · 27 Kasım 21:40 · zamanında". */
function versionLine(submission: Submission, now: Date): string {
  return `${submission.version}. sürüm · ${shortWhen(submission.submittedAt, now)} · ${
    submission.late ? 'geç' : 'zamanında'
  }`;
}

/** One file of a version: its name, size and scan; a clean one opens through a read link. */
function FileLine({
  file,
  open,
}: {
  file: SubmissionFile;
  open: (file: SubmissionFile) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <li className="border-border-subtle flex flex-col gap-1 rounded-md border px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <span className="text-foreground min-w-0 flex-1 truncate">{file.name}</span>
        <span
          className={cn(
            'shrink-0 tabular-nums',
            file.scan === 'rejected' ? 'text-destructive' : 'text-subtle-foreground',
            TEXT_SECONDARY,
          )}
        >
          {formatBytes(file.size)} · {FILE_SCAN_LABELS[file.scan] ?? file.scan}
        </span>
        {file.scan === 'clean' ? (
          <Button
            size="sm"
            variant="ghost"
            className={BUTTON_TEXT}
            disabled={busy}
            aria-label={`${file.name}: aç`}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await open(file);
              } catch (cause) {
                setError(taskProblemMessage(cause, 'Dosya açılamadı'));
              } finally {
                setBusy(false);
              }
            }}
          >
            <ExternalLink aria-hidden />
            Aç
          </Button>
        ) : null}
      </div>
      <Problem text={error} />
    </li>
  );
}

function VersionBody({
  submission,
  open,
}: {
  submission: Submission;
  open: (file: SubmissionFile) => Promise<void>;
}) {
  if (submission.contentRemoved) {
    return <Muted>Bu sürümün içeriği saklama süresi dolduğu için silindi.</Muted>;
  }
  return (
    <div className="flex flex-col gap-2">
      {submission.files.length ? (
        <ul className="flex flex-col gap-2">
          {submission.files.map((file) => (
            <FileLine key={file.mediaId} file={file} open={open} />
          ))}
        </ul>
      ) : null}
      {submission.links.length ? (
        <ul className="flex flex-col gap-2">
          {submission.links.map((link, index) => (
            <li
              key={`${index}-${link}`}
              className="border-border-subtle flex min-w-0 items-center gap-2 rounded-md border px-3 py-2"
            >
              <Link2 className="text-muted-foreground size-4 shrink-0" aria-hidden />
              <a
                href={link}
                target="_blank"
                rel="noreferrer noopener"
                className="text-skylab-300 min-w-0 truncate hover:underline"
              >
                {link.replace(/^https?:\/\//, '')}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {submission.text ? (
        <p
          className={cn(
            'bg-muted/40 text-secondary-foreground rounded-md px-3 py-2 break-words whitespace-pre-line',
            TEXT_SECONDARY,
          )}
        >
          {submission.text}
        </p>
      ) : null}
      {submission.kind === 'none' && !submission.text ? <Muted>Tamamladı.</Muted> : null}
    </div>
  );
}

/**
 * The versions a person sent, the last one open and the earlier ones folded; a clean file opens
 * through core's five-minute read link (every open is in the access log).
 */
export function VersionList({
  task,
  userId,
  submissions,
  now,
}: {
  task: TaskFacts;
  userId: string;
  submissions: readonly Submission[];
  now: Date;
}) {
  const open = useCallback(
    async (file: SubmissionFile) => {
      // A window opened before the request keeps the browser from taking it for a pop-up
      const view = window.open('', '_blank');
      try {
        const link = await workspacesApi.fileLink(task.teamId, task.id, userId, file.mediaId);
        if (view) {
          view.opener = null;
          view.location.href = link.url;
        } else window.open(link.url, '_blank', 'noopener');
      } catch (cause) {
        view?.close();
        throw cause;
      }
    },
    [task.teamId, task.id, userId],
  );
  if (!submissions.length) return null;
  const [last, ...earlier] = submissions;
  return (
    <section className="flex flex-col gap-2" aria-label="Teslimler">
      <Muted>{versionLine(last, now)}</Muted>
      <VersionBody submission={last} open={open} />
      {earlier.length ? (
        <details className="group">
          <summary className={cn('text-muted-foreground cursor-pointer', TEXT_SECONDARY)}>
            Önceki sürümler ({earlier.length})
          </summary>
          <div className="mt-2 flex flex-col gap-3">
            {earlier.map((submission) => (
              <div key={submission.id} className="flex flex-col gap-2">
                <Muted>{versionLine(submission, now)}</Muted>
                <VersionBody submission={submission} open={open} />
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}

function commentWho(comment: TaskComment): string {
  return lineName(comment);
}

function decisionWords(comment: TaskComment, maxScore: number | null): string | null {
  if (!comment.decision) return null;
  const score =
    maxScore !== null && comment.score !== null ? ` · ${comment.score}/${maxScore}` : '';
  return comment.decision === 'accept' ? `Kabul etti${score}` : `Düzeltme istedi${score}`;
}

/**
 * The conversation under an assignment: the person and their reviewers write; Privileged readers
 * read. Reviews are entries too, with their decision. `refresh` reads it again (after a review).
 */
export function Conversation({
  task,
  userId,
  canWrite,
  refresh,
  now,
  onDirty,
}: {
  task: TaskFacts;
  userId: string;
  canWrite: boolean;
  refresh: number;
  now: Date;
  /** Whether a message is typed and not sent. */
  onDirty?: (dirty: boolean) => void;
}) {
  const [comments, setComments] = useState<TaskComment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const fieldId = useId();
  const typed = body.trim() !== '';
  useEffect(() => onDirty?.(typed), [typed, onDirty]);

  const load = useCallback(async () => {
    try {
      setComments(await workspacesApi.comments(task.teamId, task.id, userId));
      setError(null);
    } catch (cause) {
      setError(taskProblemMessage(cause, 'Yazışma yüklenemedi'));
    }
  }, [task.teamId, task.id, userId]);

  useEffect(() => {
    void load();
  }, [load, refresh]);

  async function send() {
    const text = body.trim();
    if (!text) return;
    setSending(true);
    setSendError(null);
    try {
      await workspacesApi.addComment(task.teamId, task.id, userId, text);
      setBody('');
      await load();
    } catch (cause) {
      setSendError(taskProblemMessage(cause, 'Gönderilemedi'));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="flex flex-col gap-2" aria-label="Yazışma">
      <h3 className="text-foreground text-sm font-semibold">Yazışma</h3>
      {error ? <Problem text={error} /> : null}
      {comments === null && !error ? <Muted>Yükleniyor…</Muted> : null}
      {comments && !comments.length ? <Muted>Henüz yazışma yok.</Muted> : null}
      {comments?.length ? (
        <ul className="flex flex-col gap-2">
          {comments.map((comment) => {
            const decision = decisionWords(comment, task.maxScore);
            return (
              <li key={comment.id} className="bg-muted/40 rounded-md px-3 py-2">
                <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
                  {commentWho(comment)} · {shortWhen(comment.createdAt, now)}
                  {decision ? (
                    <span
                      className={comment.decision === 'accept' ? 'text-success' : 'text-warning'}
                    >
                      {' '}
                      · {decision}
                    </span>
                  ) : null}
                </p>
                {comment.body ? (
                  <p className="text-foreground break-words whitespace-pre-line">{comment.body}</p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {canWrite ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <label htmlFor={fieldId} className="sr-only">
            Yazışmaya yaz
          </label>
          <TextArea
            id={fieldId}
            rows={2}
            maxLength={COMMENT_MAX}
            placeholder="Yaz…"
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
          <Problem text={sendError} />
          <div>
            <Button
              type="submit"
              size="sm"
              variant="outline"
              className={BUTTON_TEXT}
              disabled={sending || !body.trim()}
            >
              Gönder
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

/**
 * Kabul et / Düzeltme iste on the version the reviewer opened, with a comment and (for a task
 * with a maximum) a score. Returning a person whose close has passed asks for their new due in
 * the same step, else they could not send again. A newer version that comes meanwhile (the scan's
 * reading, or core's 409 submission_changed) is not reviewed unseen: the form says so and waits
 * until the reviewer turns to it; the typing stays.
 */
export function ReviewForm({
  task,
  detail,
  now,
  onReviewed,
  onStale,
  onDirty,
}: {
  task: TaskFacts;
  detail: AssignmentDetail;
  now: Date;
  onReviewed: (detail: AssignmentDetail) => void;
  onStale: () => Promise<void> | void;
  /** Whether a comment, a score or a due is typed and not sent. */
  onDirty?: (dirty: boolean) => void;
}) {
  const notify = useNotify();
  const startScore = detail.score === null ? '' : String(detail.score);
  const [comment, setComment] = useState('');
  const [score, setScore] = useState(startScore);
  const [dueLocal, setDueLocal] = useState('');
  const [busy, setBusy] = useState<ReviewDecision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const commentId = useId();
  const last = detail.submissions[0];
  // The version the reviewer is looking at; a newer one does not take its place unseen
  const [opened, setOpened] = useState(() => last?.version ?? 0);
  const stale = Boolean(last && last.version !== opened);
  const needsDue = closePassed(detail, now);
  const typed = comment.trim() !== '' || score !== startScore || dueLocal !== '';
  useEffect(() => onDirty?.(typed), [typed, onDirty]);

  async function review(decision: ReviewDecision) {
    if (!last || !detail.userId || stale) return;
    let value: number | null | undefined;
    if (task.maxScore !== null) {
      const typed = scoreValue(score, task.maxScore);
      if ('error' in typed) {
        setError(typed.error);
        return;
      }
      value = typed.score;
    }
    let dueAt: string | undefined;
    if (decision === 'return' && needsDue) {
      if (!dueLocal) {
        setError('Kapanış geçti: yeniden teslim için yeni son tarih ver.');
        return;
      }
      const due = extensionDue(dueLocal, task, now, false);
      if ('error' in due) {
        setError(due.error);
        return;
      }
      dueAt = due.dueAt;
    }
    setBusy(decision);
    setError(null);
    try {
      const answer = await workspacesApi.review(task.teamId, task.id, detail.userId, {
        version: opened,
        decision,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
        ...(value !== undefined ? { score: value } : {}),
        ...(dueAt ? { dueAt } : {}),
      });
      notify.success(decision === 'accept' ? 'Kabul edildi' : 'Düzeltme istendi');
      setComment('');
      setDueLocal('');
      onReviewed(answer);
    } catch (cause) {
      setError(taskProblemMessage(cause, 'Değerlendirilemedi'));
      if (cause instanceof ProblemError && cause.code === P.submissionChanged) await onStale();
    } finally {
      setBusy(null);
    }
  }

  if (!last) return null;
  return (
    <section className="flex flex-col gap-2" aria-label="Değerlendirme">
      <label htmlFor={commentId} className="sr-only">
        Yorum
      </label>
      <TextArea
        id={commentId}
        rows={3}
        maxLength={COMMENT_MAX}
        placeholder="Yorum (isteğe bağlı)"
        value={comment}
        onChange={(event) => setComment(event.target.value)}
      />
      {task.maxScore !== null ? (
        <label className={cn('flex items-center gap-2', TEXT_SECONDARY)}>
          <span className="text-muted-foreground">Puan</span>
          <Field
            type="number"
            min={0}
            max={task.maxScore}
            value={score}
            onChange={(event) => setScore(event.target.value)}
            className="w-20"
          />
          <span className="text-muted-foreground">/ {task.maxScore}</span>
        </label>
      ) : null}
      {needsDue ? (
        <div className="flex flex-col gap-2">
          <Muted>
            Kapanış geçti ({shortWhen(detail.closeAt ?? task.dueAt, now)}). Düzeltme isterken yeni
            son tarih ver.
          </Muted>
          <DatePicker label="Yeni son tarih" value={dueLocal} onChange={setDueLocal} />
        </div>
      ) : null}
      <Problem text={error} />
      {stale && last ? (
        <Notice
          tone="warning"
          title={`${last.version}. sürüm geldi`}
          action={
            <Button
              size="sm"
              variant="outline"
              className={BUTTON_TEXT}
              onClick={() => {
                setOpened(last.version);
                setError(null);
              }}
            >
              Son sürümü değerlendir
            </Button>
          }
        >
          {`Sen ${opened}. sürümü açmıştın. Yeni sürüme bakıp öyle değerlendir; yazdıkların kalır.`}
        </Notice>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="primary"
          className={BUTTON_TEXT}
          disabled={busy !== null || stale}
          onClick={() => void review('accept')}
        >
          Kabul et
        </Button>
        <Button
          size="sm"
          variant="outline"
          className={BUTTON_TEXT}
          disabled={busy !== null || stale}
          onClick={() => void review('return')}
        >
          Düzeltme iste
        </Button>
      </div>
    </section>
  );
}

/** Submission refusals that mean the form is no use now: the assignment is read again. */
const SUBMIT_REFUSALS = new Set<string>([
  P.submissionClosed,
  P.assignmentAccepted,
  P.assignmentExcused,
  P.notInScope,
  P.taskNotOpen,
  P.notAssigned,
]);

type UploadItem = FileUploadItem & { mediaId?: string; file?: File };

let uploadSeq = 0;
const nextUploadId = () => `yukleme-${++uploadSeq}`;

function keptFiles(last: Submission | undefined): UploadItem[] {
  return (last?.files ?? [])
    .filter((file) => file.scan !== 'rejected')
    .map((file) => ({
      id: `onceki-${file.mediaId}`,
      name: file.name,
      size: file.size,
      status: 'ready' as const,
      mediaId: file.mediaId,
    }));
}

/**
 * The person's next version, of the task's kind: files (uploaded first as `team_submission`
 * Media, one at a time; a wrong one is left out before sending), 1–5 links, a text, or
 * "Tamamladım"; a note beside files, links and "Tamamladım". A new version after a return starts
 * from the last one's files and links.
 */
export function SubmissionForm({
  task,
  last,
  onSubmitted,
  onRefused,
  onCancel,
}: {
  task: TaskFacts;
  /** The last version sent, if any. */
  last?: Submission;
  onSubmitted: (detail: AssignmentDetail) => void;
  /** core says the person may no longer send (closed, accepted, excused, out of scope). */
  onRefused?: () => void;
  /** Leaves the form without sending; left out, the form has no Vazgeç. */
  onCancel?: () => void;
}) {
  const notify = useNotify();
  const kind = task.submissionType;
  const [items, setItems] = useState<UploadItem[]>(() => (kind === 'file' ? keptFiles(last) : []));
  const [links, setLinks] = useState<string[]>(() =>
    kind === 'link' && last?.links.length ? [...last.links] : [''],
  );
  const [text, setText] = useState(() => (kind === 'text' ? (last?.text ?? '') : ''));
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const textId = useId();
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const patch = (id: string, change: Partial<UploadItem>) =>
    setItems((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item)));

  async function upload(id: string, file: File) {
    patch(id, { status: 'uploading', error: undefined });
    try {
      const media = await mediaApi.upload(file, 'team_submission');
      patch(id, { status: 'ready', mediaId: media.id });
    } catch (cause) {
      patch(id, { status: 'error', error: uploadFailure(cause, file) });
    }
  }

  async function onFiles(files: File[]) {
    setError(null);
    const room = SUBMISSION_FILES_MAX - itemsRef.current.length;
    const picked = files.slice(0, Math.max(0, room));
    if (files.length > picked.length)
      setError(`En çok ${SUBMISSION_FILES_MAX} dosya gönderilebilir.`);
    const added = picked.map((file) => {
      const refusal = fileRefusal(file);
      return {
        id: nextUploadId(),
        name: file.name,
        size: file.size,
        status: refusal ? ('error' as const) : ('uploading' as const),
        error: refusal ?? undefined,
        file: refusal ? undefined : file,
      };
    });
    setItems((list) => [...list, ...added]);
    for (const item of added) {
      if (item.file) await upload(item.id, item.file);
    }
  }

  async function send() {
    const body: SubmissionInput = {};
    const note = text.trim();
    if (kind === 'file') {
      const ready = items.filter((item) => item.status === 'ready' && item.mediaId);
      if (items.some((item) => item.status === 'uploading')) {
        setError('Dosyaların yüklenmesi bitsin.');
        return;
      }
      if (!ready.length) {
        setError('En az bir dosya yükle.');
        return;
      }
      body.files = ready.map((item) => item.mediaId as string);
      if (note) body.text = note;
    } else if (kind === 'link') {
      const typed = links.map((link) => link.trim()).filter(Boolean);
      if (!typed.length) {
        setError('En az bir bağlantı ver.');
        return;
      }
      if (typed.some((link) => !validLink(link))) {
        setError('Bağlantı http:// ya da https:// ile başlamalı (en çok 500 karakter).');
        return;
      }
      body.links = typed;
      if (note) body.text = note;
    } else if (kind === 'text') {
      if (!note) {
        setError('Metni yaz.');
        return;
      }
      body.text = text;
    } else if (note) {
      body.text = note;
    }
    setSending(true);
    setError(null);
    try {
      const detail = await workspacesApi.submit(task.teamId, task.id, body);
      notify.success(kind === 'none' ? 'Tamamlandı olarak işaretlendi' : 'Teslim edildi');
      onSubmitted(detail);
    } catch (cause) {
      setError(taskProblemMessage(cause, 'Teslim edilemedi'));
      if (cause instanceof ProblemError && SUBMIT_REFUSALS.has(cause.code ?? '')) onRefused?.();
    } finally {
      setSending(false);
    }
  }

  const again = Boolean(last);
  const label = kind === 'none' ? 'Tamamladım' : again ? 'Yeniden teslim et' : 'Teslim et';

  return (
    <form
      className="flex flex-col gap-3"
      aria-label="Teslim"
      // The page checks the links and says what is wrong in its own words
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      {kind === 'file' ? (
        <FileUpload
          files={items}
          multiple
          maxFiles={SUBMISSION_FILES_MAX}
          accept={SUBMISSION_ACCEPT}
          aria-label="Dosya yükle"
          rules="PDF, JPEG, PNG, DOCX ya da ZIP; en çok 50 MB, 10 dosya. Notebook'u ZIP içinde gönder."
          onFiles={(files) => void onFiles(files)}
          onRemove={(id) => setItems((list) => list.filter((item) => item.id !== id))}
          onRetry={(id) => {
            const item = itemsRef.current.find((row) => row.id === id);
            if (item?.file) void upload(id, item.file);
          }}
        />
      ) : null}
      {kind === 'link' ? (
        <div className="flex flex-col gap-2">
          <FieldLabel>Bağlantılar</FieldLabel>
          {links.map((link, index) => (
            <div key={index} className="flex items-center gap-2">
              <Field
                type="url"
                inputMode="url"
                maxLength={LINK_MAX}
                placeholder="https://github.com/…"
                aria-label={`Bağlantı ${index + 1}`}
                value={link}
                onChange={(event) =>
                  setLinks(links.map((row, i) => (i === index ? event.target.value : row)))
                }
              />
              {links.length > 1 ? (
                <IconButton
                  icon={X}
                  size="icon-sm"
                  variant="ghost"
                  label={`Bağlantı ${index + 1}: kaldır`}
                  onClick={() => setLinks(links.filter((_, i) => i !== index))}
                />
              ) : null}
            </div>
          ))}
          {links.length < SUBMISSION_LINKS_MAX ? (
            <div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className={BUTTON_TEXT}
                onClick={() => setLinks([...links, ''])}
              >
                <Plus aria-hidden />
                Bağlantı ekle
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      <label htmlFor={textId} className={kind === 'text' ? 'block space-y-1' : 'sr-only'}>
        {kind === 'text' ? <FieldLabel>Metin</FieldLabel> : 'Not'}
      </label>
      <TextArea
        id={textId}
        rows={kind === 'text' ? 6 : 2}
        maxLength={SUBMISSION_TEXT_MAX}
        placeholder={kind === 'text' ? undefined : 'Not (isteğe bağlı)'}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <Problem text={error} />
      <div className="flex flex-wrap gap-2">
        <SaveButton
          pending={sending}
          disabled={sending || items.some((item) => item.status === 'uploading')}
        >
          {label}
        </SaveButton>
        {onCancel ? (
          <Button
            type="button"
            variant="ghost"
            className={BUTTON_TEXT}
            disabled={sending}
            onClick={onCancel}
          >
            Vazgeç
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** "Son tarih 8 Aralık 23:59 · ek süre 12 Aralık 23:59 · kapanış …" for one person. */
export function dueWords(detail: AssignmentDetail | null, task: TaskFacts, now: Date): string {
  const words = [`Son tarih ${shortWhen(task.dueAt, now)}`];
  const extended = detail ? extensionOf(detail, task) : null;
  if (extended) words.push(`ek süre ${shortWhen(extended, now)}`);
  const close = detail?.closeAt ?? task.closeAt;
  if (close) words.push(`kapanış ${shortWhen(close, now)}`);
  return words.join(' · ');
}

/**
 * One person's assignment as their reviewer, a Privileged reader or the person reads it: where it
 * stands, a warning for a file the scan threw out, the person's own submission form (or why it
 * is closed), the versions, the review (reviewers) and the conversation.
 */
export function AssignmentView({
  task,
  userId,
  self,
  onChanged,
  onDirty,
}: {
  task: TaskFacts;
  userId: string;
  /** The reader is the person: their form instead of the review. */
  self: boolean;
  /** Something changed that the page's list or counts show. */
  onChanged?: () => void;
  /** Whether a review or a message is typed and not sent (the side panel asks before leaving). */
  onDirty?: (dirty: boolean) => void;
}) {
  const [detail, setDetail] = useState<AssignmentDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [now, setNow] = useState(() => new Date());
  // A new version is written only when asked for: after a sending the form closes
  const [composing, setComposing] = useState(false);
  const [reviewTyped, setReviewTyped] = useState(false);
  const [messageTyped, setMessageTyped] = useState(false);
  const typed = reviewTyped || messageTyped;
  useEffect(() => onDirty?.(typed), [typed, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);

  const load = useCallback(async () => {
    try {
      setDetail(await workspacesApi.assignment(task.teamId, task.id, userId));
      setNow(new Date());
      setError(null);
    } catch (cause) {
      setError(taskProblemMessage(cause, 'Teslim yüklenemedi'));
    }
  }, [task.teamId, task.id, userId]);

  useEffect(() => {
    setDetail(null);
    void load();
  }, [load]);

  const scanning = hasScanningFile(detail?.submissions[0]);
  useEffect(() => {
    if (!scanning) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, SCAN_POLL_MS);
    return () => clearInterval(timer);
  }, [scanning, load]);

  if (error && !detail) return <Problem text={error} />;
  if (!detail) return <Muted>Yükleniyor…</Muted>;

  const last = detail.submissions[0];
  const canSubmit = Boolean(detail.can.submit);
  // The form is open at once while nothing is sent yet or a correction is asked for
  const formOpen = canSubmit && (!last || detail.state === 'returned' || composing);
  const changed = (next: AssignmentDetail) => {
    setDetail(next);
    setNow(new Date());
    setRefresh((n) => n + 1);
    setComposing(false);
    onChanged?.();
  };
  const refused = () => {
    setComposing(false);
    void load().then(() => onChanged?.());
  };
  const refusal =
    self && !canSubmit && detail.submitRefusal
      ? refusalMessage(detail.submitRefusal, detail, now)
      : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip
          kind={taskStateChip(detail.state)}
          label={taskStateLabel(detail, task.maxScore)}
        />
        {task.maxScore !== null && detail.score !== null && detail.state !== 'accepted' ? (
          <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            {detail.score} / {task.maxScore} puan
          </span>
        ) : null}
        {detail.outOfScope ? (
          <span className={cn('text-muted-foreground', TEXT_SECONDARY)}>Kapsam dışı</span>
        ) : null}
      </div>
      <Muted>{dueWords(detail, task, now)}</Muted>
      {hasRejectedFile(last) ? (
        <Notice tone="warning" title="Dosya taramada reddedildi">
          {self
            ? 'Son teslimindeki bir dosya açılamaz. Dosyayı düzeltip yeniden teslim et.'
            : 'Son sürümdeki bir dosya taramadan geçmedi ve açılamaz; teslim yine de "Teslim edildi" görünür. Düzeltme isteyebilirsin.'}
        </Notice>
      ) : null}
      {self && formOpen ? (
        <SubmissionForm
          key={last?.id ?? 'ilk'}
          task={task}
          last={last}
          onSubmitted={changed}
          onRefused={refused}
          onCancel={composing ? () => setComposing(false) : undefined}
        />
      ) : null}
      {self && canSubmit && !formOpen ? (
        <div>
          <Button
            size="sm"
            variant="outline"
            className={BUTTON_TEXT}
            onClick={() => setComposing(true)}
          >
            Yeni sürüm gönder
          </Button>
        </div>
      ) : null}
      {refusal ? <Muted className="text-foreground">{refusal}</Muted> : null}
      {last ? (
        <VersionList task={task} userId={userId} submissions={detail.submissions} now={now} />
      ) : self ? null : (
        <Muted>Henüz teslim yok.</Muted>
      )}
      {detail.can.review && last ? (
        <ReviewForm
          task={task}
          detail={detail}
          now={now}
          onReviewed={changed}
          onStale={load}
          onDirty={setReviewTyped}
        />
      ) : null}
      <Conversation
        task={task}
        userId={userId}
        canWrite={Boolean(detail.can.comment)}
        refresh={refresh}
        now={now}
        onDirty={setMessageTyped}
      />
    </div>
  );
}
