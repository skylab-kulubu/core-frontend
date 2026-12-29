'use client';

import { Badge, Button, Radio, RadioGroup, buttonVariants, cn } from '@skylab-kulubu/skylcn-ui';
import { ArrowLeft, TriangleAlert, Upload } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { ReasonNote } from '@/components/scheduling/CompetitionAdjustments';
import {
  REASON_MAX,
  REASON_REQUIRED,
  scoringProblem,
  unanswered,
} from '@/components/scheduling/CompetitionScoring';
import {
  importsApi,
  type ImportFormat,
  type ImportInput,
  type ImportPreview,
} from '@/lib/api/competition-imports';
import { asksQuestions, questionsApi, type Stage } from '@/lib/api/competition-questions';
import { formatPoints, isTeam, type Competition } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import {
  FORMAT_LABELS,
  MAPPING_SAMPLE,
  count,
  fileProblemText,
  formatSample,
  formatsOf,
  heldFile,
  importProblem,
  refusedText,
  skippedText,
  warningText,
  type FileProblem,
} from '@/lib/result-import';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** How many rows a long list draws at first, and with each "Daha fazla". */
const SHOWN = 50;

const NOTE_BOX = 'rounded-md border px-3 py-2 text-[13px]/5';

/** What was tried, and the key that writes it once however often it is sent. */
type Tried = {
  preview: ImportPreview;
  key: string;
  /** An answer to writing it was lost: some of it may be written. */
  lost?: boolean;
};

/** A field's file: held, still being read, or why it is not sent. */
export type Picked = File | 'reading' | FileProblem | null;

/**
 * Writes the results of a contest held elsewhere: core tries the file first and writes nothing,
 * then the same file goes again with that preview's digest. The file stays in this page's memory
 * alone.
 */
export function ResultImportDrawer({
  competition,
  stage,
  open,
  onClose,
  onStage,
  onChanged,
  onLateFailure,
}: {
  competition: Competition;
  stage: Stage;
  open: boolean;
  onClose: () => void;
  /** The competition with its new tie rule. */
  onStage: (next: Competition) => void;
  /** Reads the ranking, the entrants and the imports again. */
  onChanged: () => Promise<unknown>;
  /** An import that failed after its drawer was closed: said on the page. */
  onLateFailure: (message: string) => void;
}) {
  const notify = useNotify();
  const topId = useId();
  const tryId = useId();
  const [confirm, confirmDialog] = useConfirm();
  const formats = formatsOf(asksQuestions(stage));
  const [chosen, setChosen] = useState<ImportFormat>('csv');
  const format = formats.includes(chosen) ? chosen : 'csv';
  const [picked, setPicked] = useState<Picked>(null);
  const [pickedMapping, setPickedMapping] = useState<Picked>(null);
  const file = picked instanceof File ? picked : null;
  const mapping = pickedMapping instanceof File ? pickedMapping : null;
  const [tried, setTried] = useState<Tried | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<'preview' | 'write' | 'ties' | null>(null);
  // A second press in the same moment, before the button shows as disabled
  const sending = useRef(false);
  // One opening of the drawer: an answer that comes after it changes nothing in the next one
  const opening = useRef(0);
  const reason = useRef('');
  // The scoring as it is now, for a question asked before it was read again
  const latest = useRef(stage);
  useEffect(() => {
    latest.current = stage;
  }, [stage]);
  useEffect(() => {
    setChosen('csv');
    setPicked(null);
    setPickedMapping(null);
    setTried(null);
    setError(null);
    setPending(null);
    return () => {
      opening.current += 1;
      sending.current = false;
    };
  }, [open]);

  // Back from the preview, whose buttons are gone: the keyboard goes on in the form, at the file or,
  // when the file is only to be tried again, at the button under why
  const entry = useRef<HTMLDivElement>(null);
  const returning = useRef<'file' | 'try' | null>(null);
  useEffect(() => {
    const to = returning.current;
    if (tried || !to) return;
    returning.current = null;
    if (to === 'try') document.getElementById(tryId)?.focus();
    else entry.current?.querySelector<HTMLElement>('input[type="file"]')?.focus();
  }, [tried, tryId]);

  /** One request at a time; whether its drawer is still there is told by `here`. */
  async function run(
    what: NonNullable<typeof pending>,
    work: (here: () => boolean) => Promise<void>,
  ) {
    if (sending.current) return;
    const turn = opening.current;
    const here = () => turn === opening.current;
    sending.current = true;
    setPending(what);
    setError(null);
    try {
      await work(here);
    } finally {
      if (here()) {
        sending.current = false;
        setPending(null);
      }
    }
  }

  const input: ImportInput | null = file && { stageId: stage.id, format, file, mapping };

  /** What the file would write now; a new preview is a new import, so it has a new key. */
  async function preview(of: ImportInput): Promise<Tried> {
    return { preview: await importsApi.preview(competition.id, of), key: crypto.randomUUID() };
  }

  function tryFile() {
    // A mapping that could not be read is not left out in silence
    if (!input || typeof pickedMapping === 'string') return;
    if (format === 'codeforces_gym' && !mapping) {
      setError('Codeforces için eşleme listesi gerekir.');
      return;
    }
    void run('preview', async (here) => {
      try {
        const answer = await preview(input);
        if (here()) setTried(answer);
      } catch (err) {
        if (here()) setError(importProblem(err, 'Dosya okunamadı', format));
      }
    });
  }

  function write() {
    if (!input || !tried) return;
    const { basedOn, refused } = tried.preview;
    void run('write', async (here) => {
      let why: string | null;
      let code: string | undefined;
      let lost = false;
      let reverted = false;
      try {
        const { written, revertedAt } = await importsApi.write(competition.id, input, {
          basedOn,
          // The button said how many are left when it was pressed
          skipRefused: refused.length > 0,
          key: tried.key,
        });
        if (!revertedAt) {
          notify.success(`${count(written)} sonuç aktarıldı`);
          if (here()) onClose();
          void onChanged();
          return;
        }
        // The lost answer's import, taken back since: only a new preview writes again
        reverted = true;
        why = 'Bu aktarma yazılmış, sonra geri alınmış.';
      } catch (err) {
        code = err instanceof ProblemError ? err.code : undefined;
        lost = unanswered(err);
        why = lost
          ? 'Yanıt gelmedi; sonuçlar yazılmış olabilir. Yeniden denemek iki kez yazmaz.'
          : code === 'nothing_to_import'
            ? null
            : code === 'idempotency_conflict'
              ? 'Yeni önizlemeye bakıp yeniden dene.'
              : importProblem(err, 'Sonuçlar aktarılamadı', format);
      }
      // The same preview and key stay for an answer that was lost: core writes them once
      const stale =
        reverted ||
        code === 'import_changed' ||
        code === 'import_refused' ||
        code === 'nothing_to_import' ||
        code === 'idempotency_conflict';
      const [now] = await Promise.all([
        stale && here() ? preview(input).catch(() => null) : null,
        onChanged(),
      ]);
      if (!here()) {
        if (why) onLateFailure(`Dış sonuç: ${why}`);
        return;
      }
      if (now) setTried(now);
      // Nothing is left to write: the preview says so, and is no failure
      else if (code === 'nothing_to_import')
        setTried({ key: tried.key, preview: { ...tried.preview, written: 0, entrants: [] } });
      else if (stale) {
        // No preview to look at: the one on screen writes nothing any more
        returning.current = 'try';
        setTried(null);
        setError(
          `${reverted ? why : 'Yarışma bu arada değişti; hiçbir sonuç yazılmadı.'} Dosyayı yeniden önizle.`,
        );
        return;
      } else setTried({ ...tried, lost: tried.lost || lost });
      setError(why);
    });
  }

  /** Puts the source's place first among equal scores, then tries the file again. */
  async function rankBySource(why?: string) {
    const { id, config, configVersion } = latest.current;
    const rules = Array.isArray(config?.tieChain) ? config.tieChain : [];
    onStage(
      await questionsApi.updateStage(competition.id, id, {
        config: {
          ...config,
          tieChain: [
            'external_rank',
            ...rules.filter((rule) => rule !== 'external_rank' && rule !== 'shared'),
            'shared',
          ],
        },
        ...(configVersion === undefined ? {} : { configVersion }),
        ...(why ? { reason: why } : {}),
      }),
    );
    notify.success('Eşitlerde kaynağın sırası geçerli');
  }

  /** The digest is of the scoring too: the preview from before the change imports nothing. */
  async function tryAgain(here: () => boolean) {
    if (!input) return;
    try {
      const answer = await preview(input);
      if (here()) setTried(answer);
    } catch (err) {
      if (!here()) return;
      returning.current = 'try';
      setTried(null);
      setError(importProblem(err, 'Dosya yeniden okunamadı', format));
    }
  }

  function askWhy() {
    reason.current = '';
    confirm({
      title: 'Eşitlerde kaynağın sırası kullanılsın mı?',
      description: 'Eşit puanlılar dosyadaki dereceye göre sıralanır; puanlar değişmez.',
      content: (
        <ImportReason
          onChange={(typed) => {
            reason.current = typed;
          }}
        />
      ),
      actionLabel: 'Kaynağın sırasını kullan',
      destructive: false,
      // Its button may be gone with the warning
      focusAfter: () => document.getElementById(topId) ?? document.getElementById(tryId),
      failure: (err) => scoringProblem(err, 'Eşitlik kuralı değiştirilemedi'),
      onConfirm: async () => {
        const why = reason.current.trim();
        if (!why) throw new Error(REASON_REQUIRED);
        try {
          await rankBySource(why);
        } catch (err) {
          await onChanged();
          throw err;
        }
        await run('ties', tryAgain);
      },
    });
  }

  function sourceOrder() {
    // Somebody may have seen the ranking, so core asks why
    if (competition.status === 'running' || competition.status === 'closed') {
      askWhy();
      return;
    }
    let asks = false;
    void run('ties', async (here) => {
      try {
        await rankBySource();
      } catch (err) {
        asks = err instanceof ProblemError && err.code === 'reason_required';
        if (asks) return;
        await onChanged();
        if (here()) setError(scoringProblem(err, 'Eşitlik kuralı değiştirilemedi'));
        return;
      }
      await tryAgain(here);
    }).then(() => {
      if (asks) askWhy();
    });
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Dış sonuç içe aktar"
      dirty={!pending && picked !== null}
    >
      {tried ? (
        <Preview
          topId={topId}
          byQuestions={asksQuestions(stage)}
          tried={tried}
          error={error}
          pending={pending}
          onBack={() => {
            returning.current = 'file';
            setError(null);
            setTried(null);
          }}
          onWrite={write}
          onSourceOrder={sourceOrder}
        />
      ) : (
        <div ref={entry} className="flex flex-col gap-4">
          <FormatChoice
            formats={formats}
            byQuestions={asksQuestions(stage)}
            value={format}
            disabled={pending !== null}
            onChange={(next) => {
              setChosen(next);
              setError(null);
            }}
          />
          <FilePick
            label="Sonuç dosyası"
            hold={(file) => heldFile(file, 'results')}
            accept={
              format === 'codeforces_gym'
                ? '.json,application/json'
                : '.csv,.tsv,.txt,text/csv,text/plain'
            }
            picked={picked}
            problemText={(problem) => fileProblemText(problem, format)}
            disabled={pending !== null}
            onPick={(next) => {
              setPicked(next);
              setError(null);
            }}
          >
            En çok 5 MB ve 10.000 sonuç.
          </FilePick>
          <div className="space-y-2">
            <FilePick
              label={
                format === 'codeforces_gym'
                  ? 'Eşleme listesi (CSV)'
                  : 'Eşleme listesi (CSV, isteğe bağlı)'
              }
              hold={(file) => heldFile(file, 'mapping')}
              accept=".csv,.tsv,.txt,text/csv,text/plain"
              picked={pickedMapping}
              problemText={(problem) => fileProblemText(problem, 'csv')}
              removable
              disabled={pending !== null}
              onPick={(next) => {
                setPickedMapping(next);
                setError(null);
              }}
            >
              Kaynaktaki hesabın hangi yarışmacı olduğunu söyler. handle sütunu ve eposta, takim, ad
              ya da ticketId. En çok 256 KB.
            </FilePick>
            <Sample>{MAPPING_SAMPLE}</Sample>
          </div>
          {error ? <DrawerProblem>{error}</DrawerProblem> : null}
          <SaveButton
            id={tryId}
            type="button"
            className="self-start"
            focusableWhenDisabled
            disabled={pending !== null || !file || typeof pickedMapping === 'string'}
            onClick={tryFile}
          >
            {pending ? 'Okunuyor…' : 'Önizle'}
          </SaveButton>
        </div>
      )}
      {confirmDialog}
    </Drawer>
  );
}

export function Sample({ children }: { children: string }) {
  return (
    <pre className="border-border-subtle bg-muted/40 text-secondary-foreground rounded-md border px-3 py-2 font-mono text-xs/5 break-all whitespace-pre-wrap">
      {children}
    </pre>
  );
}

function FormatChoice({
  formats,
  byQuestions,
  value,
  disabled,
  onChange,
}: {
  formats: ImportFormat[];
  byQuestions: boolean;
  value: ImportFormat;
  disabled: boolean;
  onChange: (next: ImportFormat) => void;
}) {
  const { note, sample } = formatSample(value, byQuestions);
  return (
    <div className="space-y-2">
      <RadioGroup
        aria-label="Dosya biçimi"
        value={value}
        disabled={disabled}
        onValueChange={(next: unknown) => onChange(next as ImportFormat)}
      >
        {formats.map((format) => (
          <Radio key={format} value={format} label={FORMAT_LABELS[format]} />
        ))}
      </RadioGroup>
      <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
        Bir yarışmayı hep aynı biçimden aktar.
      </p>
      <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>{note}</p>
      <Sample>{sample}</Sample>
    </div>
  );
}

/** Picks a file and keeps its bytes; the one held stays named when the form comes back. */
export function FilePick({
  label,
  hold,
  accept,
  picked,
  problemText,
  removable = false,
  disabled,
  onPick,
  children,
}: {
  label: string;
  /** Reads the chosen file into memory. */
  hold: (file: File) => Promise<File | FileProblem>;
  accept: string;
  picked: Picked;
  problemText: (problem: FileProblem) => string;
  /** May be left out again: cancelling its window keeps the one held. */
  removable?: boolean;
  disabled: boolean;
  onPick: (next: Picked) => void;
  children: ReactNode;
}) {
  const hintId = useId();
  const problemId = useId();
  const field = useRef<HTMLInputElement>(null);
  const problem = picked === 'unreadable' || picked === 'too_large' ? picked : null;
  // The last one picked, when an earlier one is read after it; none once the field is gone
  const turn = useRef(0);
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );
  async function pick(file: File | undefined) {
    const mine = ++turn.current;
    onPick(file ? 'reading' : null);
    if (!file) return;
    const read = await hold(file);
    if (mine === turn.current) onPick(read);
  }
  return (
    <div className="space-y-1">
      {/* The browser's own button speaks its language, not the panel's: the field is there, unseen */}
      <label className="relative flex w-fit max-w-full flex-col items-start gap-1">
        <FieldLabel>{label}</FieldLabel>
        <input
          ref={field}
          type="file"
          // Without the words of what looks like its button
          aria-label={label}
          accept={accept}
          disabled={disabled}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${problemId} ${hintId}` : hintId}
          // The same file, corrected under its name, is no change to a field that still has it
          onClick={({ currentTarget }) => {
            currentTarget.value = '';
          }}
          onChange={(change) => void pick(change.target.files?.[0])}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className={cn(
            buttonVariants({ variant: 'outline', size: 'sm' }),
            BUTTON_TEXT,
            'peer-focus-visible:ring-ring peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 peer-disabled:pointer-events-none peer-disabled:opacity-50',
          )}
        >
          <Upload aria-hidden />
          Dosya seç
        </span>
      </label>
      <p id={hintId} className={cn('text-subtle-foreground break-words', TEXT_SECONDARY)}>
        {picked instanceof File ? `Seçilen: ${picked.name}` : children}
      </p>
      {problem ? <DrawerProblem id={problemId}>{problemText(problem)}</DrawerProblem> : null}
      {removable && picked ? (
        <Button
          className={BUTTON_TEXT}
          size="sm"
          variant="outline"
          aria-label={`${label}: kaldır`}
          disabled={disabled}
          onClick={() => {
            if (!field.current) return;
            field.current.value = '';
            field.current.focus();
            void pick(undefined);
          }}
        >
          Kaldır
        </Button>
      ) : null}
    </div>
  );
}

/** Why, for a question: it stays in the history. */
export function ImportReason({ onChange }: { onChange: (typed: string) => void }) {
  const noteId = useId();
  return (
    <div className="space-y-1">
      <label className="block space-y-1">
        <FieldLabel>Neden</FieldLabel>
        <Field
          autoFocus
          maxLength={REASON_MAX}
          aria-describedby={noteId}
          onChange={(change) => onChange(change.target.value)}
        />
      </label>
      <ReasonNote id={noteId} />
    </div>
  );
}

/** What the file would write, what it cannot, and the button that writes it. */
function Preview({
  topId,
  byQuestions,
  tried,
  error,
  pending,
  onBack,
  onWrite,
  onSourceOrder,
}: {
  topId: string;
  byQuestions: boolean;
  tried: Tried;
  error: string | null;
  pending: 'preview' | 'write' | 'ties' | null;
  onBack: () => void;
  onWrite: () => void;
  onSourceOrder: () => void;
}) {
  // A screen reader says the preview and the keyboard goes on from it
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    top.current?.focus();
  }, [tried.preview]);
  const doubledId = useId();
  const { rows, written, entrants, refused, skipped, warnings } = tried.preview;
  const bad = refused.reduce((sum, one) => sum + one.rows, 0);
  const left = skipped.reduce((sum, one) => sum + one.rows, 0);
  const doubled = warnings.find((one) => one.code === 'submissions_same_minute');
  return (
    <>
      <div ref={top} id={topId} tabIndex={-1} className="space-y-2 outline-hidden">
        <h3 className="text-foreground text-sm font-semibold">Önizleme</h3>
        <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          Dosyada {count(rows)} sonuç var.{tried.lost ? null : ' Henüz hiçbiri yazılmadı.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {written ? <Badge tone="success">Yazılacak {count(written)}</Badge> : null}
          {bad ? <Badge tone="danger">Yazılamayan {count(bad)}</Badge> : null}
          {left ? <Badge tone="neutral">Atlanan {count(left)}</Badge> : null}
        </div>
      </div>
      {warnings.map((warning) => {
        // Said beside the button
        if (warning === doubled) return null;
        return (
          <div
            key={`${warning.code}-${warning.importId ?? ''}`}
            className={cn(
              'space-y-2',
              NOTE_BOX,
              warning.code === 'entrants_missing'
                ? 'border-border-subtle text-secondary-foreground'
                : 'border-warning/30 bg-warning/5 text-warning',
            )}
          >
            <p>{warningText(warning)}</p>
            {warning.code === 'external_rank_unused' ? (
              <Button
                className={BUTTON_TEXT}
                size="sm"
                variant="outline"
                focusableWhenDisabled
                disabled={pending !== null}
                onClick={onSourceOrder}
              >
                {pending === 'ties' ? 'Değiştiriliyor…' : 'Eşitlerde kaynağın sırasını kullan'}
              </Button>
            ) : null}
          </div>
        );
      })}
      <LongList title="Yazılamayanlar" total={bad} items={refused}>
        {(one, at) => (
          <li key={at} className="px-3 py-2 text-sm break-words">
            <p className="text-foreground">
              Satır {count(one.line)}
              {one.source ? `: ${one.source}` : ''}
              {one.item && one.code !== 'unknown_item' ? ` · ${one.item}` : ''}
              {one.rows > 1 ? ` · ${count(one.rows)} sonuç` : ''}
            </p>
            <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
              {refusedText(one, byQuestions)}
            </p>
          </li>
        )}
      </LongList>
      <LongList title="Atlananlar" total={left} items={skipped}>
        {(one) => (
          <li key={one.code} className="text-foreground px-3 py-2 text-sm break-words">
            {skippedText(one.code)}: {count(one.rows)}
          </li>
        )}
      </LongList>
      <LongList title="Yazılacaklar" total={entrants.length} items={entrants} unit="yarışmacı">
        {(one) => (
          <li key={one.entrantId} className="flex items-start gap-3 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 break-words">
              <span className="text-foreground block">
                {one.displayName}
                {isTeam(one) ? ' (takım)' : ''}
              </span>
              {one.source && one.source !== one.displayName ? (
                <span className={cn('text-subtle-foreground block', TEXT_SECONDARY)}>
                  Dosyada: {one.source}
                </span>
              ) : null}
            </span>
            <span className="text-right">
              <span className="text-foreground block tabular-nums">
                {one.points === undefined
                  ? `${count(one.rows)} gönderim`
                  : `${formatPoints(one.points)} puan`}
              </span>
              {one.externalRank !== undefined || one.accepted !== undefined ? (
                <span className={cn('text-subtle-foreground block', TEXT_SECONDARY)}>
                  {one.externalRank === undefined
                    ? `${count(one.accepted ?? 0)} kabul`
                    : `kaynakta ${count(one.externalRank)}.`}
                </span>
              ) : null}
            </span>
          </li>
        )}
      </LongList>
      {/* In sight however long the lists are */}
      <div className="border-border-subtle bg-sheet sticky -bottom-4 z-10 -mx-4 mt-auto -mb-4 space-y-2 border-t px-4 py-3">
        {doubled && written ? (
          <p
            id={doubledId}
            className={cn(
              'border-warning/50 bg-warning/15 text-foreground flex gap-2 font-medium',
              NOTE_BOX,
            )}
          >
            <TriangleAlert aria-hidden className="text-warning mt-0.5 size-4 shrink-0" />
            <span>{warningText(doubled)}</span>
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        {written ? (
          bad ? (
            <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
              {count(bad)} sonuç yazılmayacak.
            </p>
          ) : null
        ) : (
          <p role="status" className="text-secondary-foreground text-sm">
            {bad ? 'Bu dosyadan yazılabilecek sonuç yok.' : 'Yazılacak yeni sonuç yok.'}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            className={BUTTON_TEXT}
            size="sm"
            variant="outline"
            disabled={pending !== null}
            onClick={onBack}
          >
            <ArrowLeft aria-hidden />
            Dosyaya dön
          </Button>
          {written ? (
            <SaveButton
              type="button"
              focusableWhenDisabled
              aria-describedby={doubled ? doubledId : undefined}
              disabled={pending !== null}
              onClick={onWrite}
            >
              {pending === 'write'
                ? 'Aktarılıyor…'
                : bad
                  ? `Kalan ${count(written)} sonucu aktar`
                  : `${count(written)} sonucu aktar`}
            </SaveButton>
          ) : null}
        </div>
      </div>
    </>
  );
}

/** A titled list that draws its first rows alone: a file has up to 10 000. */
function LongList<T>({
  title,
  total,
  unit = 'sonuç',
  items,
  children,
}: {
  title: string;
  total: number;
  unit?: string;
  items: T[];
  children: (item: T, at: number) => ReactNode;
}) {
  const titleId = useId();
  const [shown, setShown] = useState(SHOWN);
  // Another preview starts from its first rows again
  const [of, setOf] = useState(items);
  if (of !== items) {
    setOf(items);
    setShown(SHOWN);
  }
  if (!items.length) return null;
  return (
    <section aria-labelledby={titleId} className="space-y-1.5">
      <h4 id={titleId} className="text-foreground text-sm font-semibold">
        {title}{' '}
        <span className="text-subtle-foreground font-normal tabular-nums">
          {count(total)} {unit}
        </span>
      </h4>
      <ul className="divide-border-subtle border-border-subtle divide-y rounded-lg border">
        {items.slice(0, shown).map(children)}
      </ul>
      <MoreRows
        left={items.length - shown}
        name={title}
        onMore={() => setShown((now) => now + SHOWN)}
      />
    </section>
  );
}

/** "Daha fazla" right after a long list; nothing once all of it is drawn. */
export function MoreRows({
  left,
  name,
  onMore,
}: {
  left: number;
  name: string;
  onMore: () => void;
}) {
  // The last press takes the button away: the keyboard goes on from the first row it brought
  const pressed = useRef<{ list: Element; at: number } | null>(null);
  useEffect(() => {
    const from = pressed.current;
    pressed.current = null;
    const row = left <= 0 ? from?.list.children[from.at] : null;
    if (!(row instanceof HTMLElement)) return;
    row.tabIndex = -1;
    row.focus();
  }, [left]);
  if (left <= 0) return null;
  return (
    <Button
      className={cn('scroll-mb-48', BUTTON_TEXT)}
      size="sm"
      variant="outline"
      aria-label={`${name}: daha fazla, ${count(left)} kaldı`}
      onClick={({ currentTarget }) => {
        const list = currentTarget.previousElementSibling;
        pressed.current = list && { list, at: list.children.length };
        onMore();
      }}
    >
      Daha fazla ({count(left)} kaldı)
    </Button>
  );
}
