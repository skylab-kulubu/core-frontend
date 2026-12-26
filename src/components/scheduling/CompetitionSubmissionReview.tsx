'use client';

import { Button, IconButton, Notice, cn } from '@skylab-kulubu/skylcn-ui';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Link2,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { StatusChip } from '@/components/chrome/StatusChip';
import { TextArea } from '@/components/chrome/TextArea';
import { ReadFailure, useReadOf } from '@/components/scheduling/CompetitionAdjustments';
import { MemberNames } from '@/components/scheduling/CompetitionResults';
import {
  REASON_MAX,
  REASON_REQUIRED,
  unanswered,
  useDrawerSave,
} from '@/components/scheduling/CompetitionScoring';
import { SendForm } from '@/components/scheduling/CompetitionSubmissionForms';
import { SubmissionList } from '@/components/scheduling/CompetitionSubmissionList';
import {
  submissionsApi,
  type StageSubmission,
  type SubmissionFile,
  type SubmissionSettings,
  type SubmissionStatus,
} from '@/lib/api/competition-submissions';
import {
  SCAN_LABELS,
  SUBMISSION_CHIPS,
  decidedText,
  groupOf,
  keptElsewhere,
  linkText,
  submissionProblem,
  versionText,
  type SubmissionRow,
} from '@/lib/competition-submissions';
import { openInTab } from '@/lib/open-tab';
import { formatBytes } from '@/lib/uploads/messages';
import { startAt } from '@/lib/ui/start-at';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { DISCARD_ACTION, DISCARD_TITLE } from '@/lib/ui/use-unsaved-changes';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** While a file is being scanned, its versions are read again this often. */
export const SCAN_POLL_MS = 10_000;

type Place = { competitionId: string; stageId: string };

const BOX = 'border-border-subtle rounded-md border px-3 py-2 text-sm';

function FileLine({
  file,
  open,
}: {
  file: SubmissionFile;
  /** Null where core opens none: what is archived. */
  open: ((file: SubmissionFile) => Promise<void>) | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scan = SCAN_LABELS[file.scan];
  return (
    <li className={BOX}>
      <div className="flex min-w-0 items-center gap-2">
        <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-foreground break-words">{file.name}</p>
          <p
            className={cn(
              'tabular-nums',
              file.scan === 'rejected' ? 'text-destructive' : 'text-subtle-foreground',
              TEXT_SECONDARY,
            )}
          >
            {[formatBytes(file.size), scan].filter(Boolean).join(' · ')}
          </p>
        </div>
        {open && file.scan === 'clean' ? (
          <Button
            size="sm"
            variant="outline"
            className={BUTTON_TEXT}
            focusableWhenDisabled
            disabled={busy}
            aria-label={`${file.name}: aç`}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await open(file);
              } catch (err) {
                setError(submissionProblem(err, 'Dosya açılamadı'));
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
      {error ? (
        <p role="alert" className={cn('text-destructive mt-1', TEXT_SECONDARY)}>
          {error}
        </p>
      ) : null}
    </li>
  );
}

/** One version: when it came, what became of it and what is in it. */
function Version({
  one,
  superseded = false,
  open,
  onRemove,
}: {
  one: StageSubmission;
  /** A newer one was sent: nothing waits on this any more. */
  superseded?: boolean;
  open: ((file: SubmissionFile) => Promise<void>) | null;
  /** Null for who may not. */
  onRemove: (() => void) | null;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {superseded && one.status === 'pending' ? null : (
          <StatusChip {...SUBMISSION_CHIPS[one.status]} />
        )}
        <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>{versionText(one)}</span>
      </div>
      {one.statusReason ? (
        <p className={cn('text-secondary-foreground break-words', TEXT_SECONDARY)}>
          Neden: {one.statusReason}
        </p>
      ) : null}
      {one.contentRemoved ? (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>İçeriği kaldırıldı.</p>
      ) : (
        <ul className="space-y-2">
          {one.files.map((file) => (
            <FileLine key={file.mediaId} file={file} open={open} />
          ))}
          {one.links.map((link, at) => (
            <li key={`${at}-${link}`} className={cn('flex min-w-0 items-start gap-2', BOX)}>
              <Link2 className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
              <a
                href={link}
                target="_blank"
                rel="noreferrer noopener"
                className="text-skylab-300 min-w-0 break-all hover:underline"
              >
                {linkText(link)}
              </a>
            </li>
          ))}
        </ul>
      )}
      {onRemove && !one.contentRemoved ? (
        <Button
          size="sm"
          variant="ghost"
          className={cn('text-destructive -ml-2', BUTTON_TEXT)}
          aria-label={`İçeriği kaldır: ${one.version}. sürüm`}
          onClick={onRemove}
        >
          <Trash2 aria-hidden />
          İçeriği kaldır…
        </Button>
      ) : null}
    </div>
  );
}

/** `hidden` is not offered: nobody but the organizers and the Entrant sees one, so it is a refusal. */
const DECISIONS: Array<{ status: SubmissionStatus; label: string }> = [
  { status: 'accepted', label: 'Kabul et' },
  { status: 'rejected', label: 'Reddet' },
  { status: 'disqualified', label: 'Yarışma dışı bırak' },
];

/**
 * What an Entrant handed in, with the decision on the version the reader has open. A newer one that
 * comes meanwhile is not decided on unseen: it is said, and the decision waits until it is opened.
 */
function SubmissionPane({
  place: { competitionId, stageId },
  row,
  decides,
  judged = false,
  removes,
  opens,
  arrived,
  onSend,
  onTyped,
  onChanged,
  onDecided,
}: {
  place: Place;
  row: SubmissionRow;
  decides: boolean;
  /** Whether a decision changes what the judges' points come to. */
  judged?: boolean;
  /** Whether the reader may empty a version. */
  removes: boolean;
  /** Whether core still opens the files. */
  opens: boolean;
  /** Come to from another Entrant's: the keyboard starts here. */
  arrived: boolean;
  /** Null when nothing can be sent for them; `last` is their newest version, null for none. */
  onSend: ((last: StageSubmission | null) => void) | null;
  /** Whether a reason is typed and not sent. */
  onTyped: (typed: boolean) => void;
  /** Reads the list again. */
  onChanged: () => Promise<unknown>;
  /** A decision went through; `first` on one that waited for it. */
  onDecided: (first: boolean) => void;
}) {
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const { entrantId, name, last } = row;
  const load = useCallback(
    () => submissionsApi.versions(competitionId, stageId, entrantId),
    [competitionId, stageId, entrantId],
  );
  const versions = useReadOf<StageSubmission[]>(
    entrantId,
    load,
    // Who had sent nothing when the list was read may have since
    true,
    `${last?.id} ${last?.status} ${last?.contentRemoved}`,
  );
  const found = versions.found;
  const all = found ?? (last ? [last] : []);
  // The version on screen: the newest there is once they are read
  const [opened, setOpened] = useState<string | null>(null);
  if (opened === null && (found?.[0] ?? (versions.error ? last : null)))
    setOpened((found?.[0] ?? last)!.id);
  const newest = all[0];
  // The list is behind: its row, and what may be done with it, go by the newer one
  const behind = found?.[0] !== undefined && found[0].id !== last?.id;
  const changed = useRef(onChanged);
  changed.current = onChanged;
  useEffect(() => {
    if (behind) void changed.current();
  }, [behind]);
  const shown = all.find(({ id }) => id === opened) ?? newest;
  const newer = shown && newest !== shown ? newest : null;
  const earlier = shown ? all.filter(({ version }) => version < shown.version) : [];

  const [reason, setReason] = useState('');
  const typed = reason.trim() !== '';
  useEffect(() => {
    onTyped(typed);
    return () => onTyped(false);
  }, [typed, onTyped]);
  const { saving, error, setError, save } = useDrawerSave(entrantId);
  const noteId = useId();
  const errorId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const region = useRef<HTMLElement>(null);
  useEffect(() => {
    if (arrived) startAt(region.current);
  }, [arrived]);

  const { read } = versions;
  const scanning = all.some((one) => one.files.some(({ scan }) => scan === 'pending'));
  useEffect(() => {
    if (!scanning) return;
    const timer = window.setInterval(() => void read(), SCAN_POLL_MS);
    return () => window.clearInterval(timer);
  }, [scanning, read]);

  const open = async (one: StageSubmission, file: SubmissionFile) => {
    let expiresAt = '';
    const unopened = await openInTab(async () => {
      const link = await submissionsApi.fileLink(competitionId, stageId, one.id, file.mediaId);
      expiresAt = link.expiresAt;
      return link.url;
    });
    if (unopened) notify.unopenedTab('Dosyayı aç', unopened, expiresAt);
  };

  async function decide(status: SubmissionStatus) {
    if (!shown) return;
    const why = reason.trim();
    if (!why && status !== 'accepted' && status !== 'pending') {
      setError(REASON_REQUIRED);
      field.current?.focus();
      return;
    }
    const first = shown.status === 'pending';
    const done = await save(
      async () => {
        try {
          await submissionsApi.decide(competitionId, stageId, shown.id, {
            status,
            ...(why && status !== 'pending' ? { reason: why } : {}),
            basedOnStatus: shown.status,
          });
        } finally {
          await Promise.all([onChanged(), read()]);
        }
        notify.success(`${name}: ${decidedText(shown.version, status)}`);
      },
      {
        failed: `${name}: karar yazılamadı`,
        why: (err) =>
          unanswered(err)
            ? 'Yanıt gelmedi; karar yazılmış olabilir. Yukarıdaki duruma bak, gerekirse yeniden dene.'
            : submissionProblem(err, 'Karar yazılamadı'),
      },
    );
    if (!done) return;
    setReason('');
    startAt(region.current);
    onDecided(first);
  }

  function askRemove(one: StageSubmission) {
    const kept = keptElsewhere(one, all);
    confirm({
      title: `${name}: ${one.version}. sürümün içeriği kalıcı olarak kaldırılsın mı?`,
      description:
        'Dosyaları, bağlantıları ve kararının nedeni silinir; geri getirilemez. Sürümün zamanı ve kararı kalır.',
      content: kept.length ? (
        <div className={cn('text-foreground space-y-1 pt-3', TEXT_SECONDARY)}>
          <ul className="space-y-1">
            {kept.map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
          <p>Oradan ayrıca kaldır.</p>
        </div>
      ) : undefined,
      actionLabel: 'İçeriği kaldır',
      failure: (err) =>
        unanswered(err)
          ? 'Yanıt gelmedi; içerik kaldırılmış olabilir. Yeniden deneyebilirsin.'
          : submissionProblem(err, 'İçerik kaldırılamadı'),
      focusAfter: () => region.current,
      onConfirm: async () => {
        try {
          await submissionsApi.removeContent(competitionId, stageId, one.id);
        } finally {
          await Promise.all([onChanged(), read()]);
        }
        notify.success(`${name}: ${one.version}. sürümün içeriği kaldırıldı`);
      },
    });
  }
  // Which other versions hold the same file is known once they are read
  const removeOf = (one: StageSubmission) => (removes && found ? () => askRemove(one) : null);
  const openOf = (one: StageSubmission) =>
    opens ? (file: SubmissionFile) => open(one, file) : null;

  const emptied = shown?.contentRemoved === true;
  const decided = shown !== undefined && shown.status !== 'pending';
  // One whose content is gone takes no decision, but lets who was out of it send again
  const undoes = decided && (!emptied || shown.status === 'disqualified');
  const locked = saving || opened === null || newer !== null;

  return (
    <section
      ref={region}
      tabIndex={-1}
      aria-label={[name, shown ? `${shown.version}. sürüm` : found && 'teslim yok']
        .filter(Boolean)
        .join(', ')}
      className="space-y-4 outline-hidden"
    >
      {row.members.length > 1 || row.out ? (
        <div className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {row.members.length > 1 ? <MemberNames members={row.members} /> : null}
          {row.out ? <p>{row.out}</p> : null}
        </div>
      ) : null}
      {shown ? (
        <Version one={shown} open={openOf(shown)} onRemove={removeOf(shown)} />
      ) : found ? (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Teslim yok.</p>
      ) : versions.error ? null : (
        <PageSkeleton variant="list" />
      )}
      {newer ? (
        <Notice
          tone="warning"
          title={`${newer.version}. sürüm geldi`}
          action={
            <Button
              size="sm"
              variant="outline"
              className={BUTTON_TEXT}
              onClick={() => {
                setOpened(newer.id);
                setError(null);
                startAt(region.current);
              }}
            >
              Son sürüme bak
            </Button>
          }
        >
          Karar yalnız son sürüme verilir.
        </Notice>
      ) : null}
      {decides && shown && (!emptied || undoes) ? (
        <div className="border-border-subtle space-y-3 border-t pt-4">
          {emptied ? null : (
            <div className="space-y-1">
              <label className="block space-y-1">
                <FieldLabel>Neden</FieldLabel>
                <TextArea
                  ref={field}
                  rows={2}
                  maxLength={REASON_MAX}
                  aria-invalid={error === REASON_REQUIRED}
                  aria-describedby={error ? `${noteId} ${errorId}` : noteId}
                  // Not the first thing to do here: the drawer opens on what was sent
                  disabled={opened === null}
                  value={reason}
                  onChange={(change) => {
                    setReason(change.target.value);
                    setError(null);
                  }}
                />
              </label>
              <p id={noteId} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                Yarışmacı görür. Sağlık bilgisi yazma. Kabulde isteğe bağlı.
              </p>
            </div>
          )}
          {error ? <DrawerProblem id={errorId}>{error}</DrawerProblem> : null}
          <div className="flex flex-wrap gap-2">
            {emptied
              ? null
              : DECISIONS.filter(({ status }) => status !== shown.status).map(
                  ({ status, label }) =>
                    status === 'accepted' ? (
                      <SaveButton
                        key={status}
                        type="button"
                        size="sm"
                        focusableWhenDisabled
                        disabled={locked}
                        onClick={() => void decide(status)}
                      >
                        {label}
                      </SaveButton>
                    ) : (
                      <Button
                        key={status}
                        size="sm"
                        variant="outline"
                        className={BUTTON_TEXT}
                        focusableWhenDisabled
                        disabled={locked}
                        onClick={() => void decide(status)}
                      >
                        {label}
                      </Button>
                    ),
                )}
            {undoes ? (
              <Button
                size="sm"
                variant="ghost"
                className={BUTTON_TEXT}
                focusableWhenDisabled
                disabled={locked}
                onClick={() => void decide('pending')}
              >
                Kararı geri al
              </Button>
            ) : null}
          </div>
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            {shown.status === 'disqualified'
              ? 'Karar geri alınana kadar yeni sürüm gönderemez.'
              : `Yarışma dışı bırakılan yeni sürüm gönderemez. ${
                  judged
                    ? 'Reddedilen ve yarışma dışı bırakılan teslimin jüri puanı sayılmaz (ilk ilandan önce).'
                    : 'Karar sıralamayı değiştirmez.'
                }`}
          </p>
        </div>
      ) : null}
      {onSend ? (
        <Button
          size="sm"
          variant="outline"
          className={BUTTON_TEXT}
          // It starts from the newest version: not before they are read
          focusableWhenDisabled
          disabled={found === null}
          onClick={() => onSend(found?.[0] ?? null)}
        >
          Adına teslim et…
        </Button>
      ) : null}
      {versions.error ? (
        <ReadFailure
          message={submissionProblem(versions.error, 'Sürümler yüklenemedi')}
          onRetry={versions.retry}
        />
      ) : null}
      {earlier.length ? (
        <details>
          <summary className={cn('text-secondary-foreground cursor-pointer', TEXT_SECONDARY)}>
            Önceki sürümler ({earlier.length})
          </summary>
          <ul className="divide-border-subtle mt-2 divide-y">
            {earlier.map((one) => (
              <li key={one.id} className="py-3 first:pt-1">
                <Version one={one} superseded open={openOf(one)} onRemove={removeOf(one)} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {dialog}
    </section>
  );
}

/** Whose submission is open, and the Entrants of the list it was opened from, in its order. */
export type ReviewTarget = { entrantId: string; among: string[] };

/**
 * One Entrant's submission after another, as the list they were opened from had them. A decision on
 * one that waited goes on to the next that waits.
 */
export function SubmissionDrawer({
  place,
  settings,
  rows,
  target,
  list,
  decides,
  judged,
  removes,
  sendsFor,
  onClose,
  onChanged,
}: {
  place: Place;
  settings: SubmissionSettings;
  rows: SubmissionRow[];
  /** Null: closed. */
  target: ReviewTarget | null;
  /** Where the list is: a decision may take the row it was opened from out of the filter. */
  list: RefObject<HTMLElement | null>;
  decides: boolean;
  /** Whether judges score the Stage and no result is out: a decision changes the ranking then. */
  judged: boolean;
  removes: boolean;
  /** Whether an organizer may send for them now. */
  sendsFor: (row: SubmissionRow) => boolean;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const [confirm, dialog] = useConfirm();
  const [shown, setShown] = useState<ReviewTarget | null>(null);
  const [at, setAt] = useState('');
  const [arrived, setArrived] = useState(false);
  /** The version that the one being sent for them starts from. */
  const [sending, setSending] = useState<{ last: StageSubmission | null } | null>(null);
  const [typed, setTyped] = useState(false);
  const opener = useRef<Element | null>(null);
  // What is on screen stays while the drawer slides out
  if (target && target !== shown) {
    opener.current = document.activeElement;
    setShown(target);
    setAt(target.entrantId);
    setArrived(false);
    setSending(null);
    setTyped(false);
  }
  const among = (shown?.among ?? []).filter((id) => rows.some((row) => row.entrantId === id));
  const row = rows.find(({ entrantId }) => entrantId === at);
  const index = among.indexOf(at);

  const go = (next: string) => {
    setAt(next);
    setArrived(true);
    setTyped(false);
  };
  const part = useRef<HTMLDivElement>(null);
  /** What is typed is not thrown away unasked. */
  const leave = (then: () => void) => {
    if (!typed) {
      then();
      return;
    }
    confirm({
      title: DISCARD_TITLE,
      actionLabel: DISCARD_ACTION,
      closesDrawer: true,
      // It holds the keyboard until it is gone; then the first control of what came on screen has it
      focusAfter: () => part.current?.querySelector<HTMLElement>('form, section'),
      onConfirm: then,
    });
  };
  const step = (by: number) => {
    const next = among[index + by];
    if (next) leave(() => go(next));
  };
  const back = () => {
    setArrived(true);
    setSending(null);
  };
  /** After a decision: the next one that waits, from here on and then from the top. */
  const goOn = () => {
    const waiting = (id: string) =>
      id !== at && rows.some((one) => one.entrantId === id && groupOf(one) === 'pending');
    const next = [...among.slice(index + 1), ...among.slice(0, Math.max(index, 0))].find(waiting);
    if (next) go(next);
  };

  return (
    <Drawer
      open={target !== null}
      onClose={onClose}
      title={row?.name ?? ''}
      // The name is what tells one from the next: it is read whole
      className="[&_h2]:whitespace-normal"
      dirty={typed}
      finalFocus={() => (opener.current?.isConnected ? null : list.current)}
      actions={
        among.length > 1 && !sending ? (
          <>
            <span className={cn('text-subtle-foreground tabular-nums', TEXT_SECONDARY)}>
              {index + 1}/{among.length}
            </span>
            <IconButton
              icon={ChevronLeft}
              size="icon-sm"
              variant="ghost"
              label="Önceki"
              focusableWhenDisabled
              disabled={index <= 0}
              onClick={() => step(-1)}
            />
            <IconButton
              icon={ChevronRight}
              size="icon-sm"
              variant="ghost"
              label="Sonraki"
              focusableWhenDisabled
              disabled={index < 0 || index === among.length - 1}
              onClick={() => step(1)}
            />
          </>
        ) : undefined
      }
    >
      <div ref={part}>
        {!row ? null : sending ? (
          <SendForm
            key={`gonder-${at}`}
            place={place}
            row={row}
            last={sending.last}
            settings={settings}
            onTyped={setTyped}
            onCancel={() => leave(back)}
            onSent={back}
            onChanged={onChanged}
          />
        ) : (
          <SubmissionPane
            key={at}
            place={place}
            row={row}
            decides={decides}
            judged={judged}
            removes={removes}
            opens
            arrived={arrived}
            onSend={sendsFor(row) ? (last) => leave(() => setSending({ last })) : null}
            onTyped={setTyped}
            onChanged={onChanged}
            onDecided={(first) => {
              if (first) goOn();
            }}
          />
        )}
      </div>
      {dialog}
    </Drawer>
  );
}

/** A Stage taken out of the Competition: its submissions to read, and to empty. */
export function ArchivedSubmissionsDrawer({
  competitionId,
  stage,
  rowOf,
  removes,
  onClose,
  onChanged,
}: {
  competitionId: string;
  /** Null: closed. */
  stage: { id: string; name: string } | null;
  rowOf: (one: StageSubmission) => SubmissionRow;
  removes: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [shown, setShown] = useState(stage);
  const [at, setAt] = useState<string | null>(null);
  // Back in the list: the button that asked for it is gone with what it closed
  const [left, setLeft] = useState(false);
  if (stage && stage !== shown) {
    setShown(stage);
    setAt(null);
    setLeft(false);
  }
  const stageId = shown?.id ?? '';
  const load = useCallback(
    () => submissionsApi.list(competitionId, stageId),
    [competitionId, stageId],
  );
  const list = useReadOf<StageSubmission[]>(stageId, load, stage !== null, stage);
  const { place } = list;
  useEffect(() => {
    if (left && at === null) startAt(place.current);
  }, [left, at, place]);
  const rows = (list.found ?? []).map((one) => rowOf(one));
  const row = rows.find(({ entrantId }) => entrantId === at);
  return (
    <Drawer
      open={stage !== null}
      onClose={onClose}
      title={row ? row.name : `${shown?.name ?? ''}: teslimler`}
    >
      {row ? (
        <>
          <div>
            <Button
              size="sm"
              variant="outline"
              className={BUTTON_TEXT}
              onClick={() => {
                setAt(null);
                setLeft(true);
              }}
            >
              <ArrowLeft aria-hidden />
              Bütün teslimler
            </Button>
          </div>
          <SubmissionPane
            key={row.entrantId}
            place={{ competitionId, stageId }}
            row={row}
            decides={false}
            removes={removes}
            opens={false}
            arrived
            onSend={null}
            onTyped={() => undefined}
            onChanged={async () => {
              await list.read();
              onChanged();
            }}
            onDecided={() => undefined}
          />
        </>
      ) : (
        <div ref={list.place} tabIndex={-1} className="space-y-3 outline-hidden">
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            Aşama arşivlendi; dosyalar açılmaz, karar verilmez.
          </p>
          {list.error ? (
            <ReadFailure
              message={submissionProblem(list.error, 'Teslimler yüklenemedi')}
              onRetry={list.retry}
            />
          ) : list.found === null ? (
            <PageSkeleton variant="list" />
          ) : rows.length ? (
            <SubmissionList
              rows={rows}
              title="Katılımcı"
              onOpen={({ entrantId }) => setAt(entrantId)}
            />
          ) : (
            <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Bu aşamada teslim yok.</p>
          )}
        </div>
      )}
    </Drawer>
  );
}
