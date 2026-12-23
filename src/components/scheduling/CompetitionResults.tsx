'use client';

import { Button, MenuItem, cn, useToast, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { EyeOff } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { StatusChip } from '@/components/chrome/StatusChip';
import { Switch } from '@/components/chrome/Switch';
import { TextArea } from '@/components/chrome/TextArea';
import {
  ReadFailure,
  ReasonNote,
  ScoreAdjustment,
  useRead,
  when,
} from '@/components/scheduling/CompetitionAdjustments';
import { ProblemError } from '@/lib/api/core';
import {
  competitionsApi,
  formatPoints,
  publishable,
  type Competition,
  type Result,
  type ResultPreview,
  type ResultRow,
  type ResultVersion,
} from '@/lib/api/competitions';
import { coreProblemMessage } from '@/lib/core-problems';
import type { ConfirmRequest } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

type Who = { id: string; displayName: string };

const PUBLISH_REASON_REQUIRED = 'Gerekçe gerekli.';
const REASON_REQUIRED = 'Neden gerekli.';
const REASON_MAX = 1000;
/** How many names a warning writes out before it only counts. */
const NAMED = 5;

/** No answer, or none of core's own refusals: the write may have landed. */
const unanswered = (err: unknown) => !(err instanceof ProblemError) || err.status >= 500;

const COLUMNS: DataListColumn<ResultRow>[] = [
  {
    id: 'rank',
    width: '2rem',
    header: 'Sıra',
    cell: (row) => (
      <span className="text-secondary-foreground text-sm font-semibold tabular-nums">
        {row.rank}
      </span>
    ),
  },
  {
    id: 'name',
    width: 'minmax(0,1fr)',
    header: 'Katılımcı',
    cell: (row) => (
      <span
        className={cn(
          'min-w-0 text-sm break-words',
          row.nameState === 'shown' ? 'text-foreground' : 'text-subtle-foreground',
        )}
      >
        {row.displayName}
      </span>
    ),
  },
  {
    id: 'score',
    width: '7rem',
    align: 'end',
    header: 'Puan',
    cell: (row) => (
      <span className="flex flex-col items-end">
        <span className="text-foreground text-sm font-semibold tabular-nums">
          {formatPoints(row.score)}
        </span>
        <ScoreAdjustment row={row} />
      </span>
    ),
  },
];

function ResultTable({ rows, label }: { rows: ResultRow[]; label: string }) {
  return (
    <DataList
      aria-label={label}
      columns={COLUMNS}
      rows={rows}
      getRowId={(row: ResultRow) => row.entrantId}
    />
  );
}

/** core's reason for a refused publication, with the codes the panel can say better. */
function publishProblem(err: unknown): string {
  if (err instanceof ProblemError) {
    switch (err.code) {
      case 'result_changed':
        return 'Sonuç bu arada değişti; önizlemeyi denetleyip yeniden dene.';
      case 'nothing_to_publish':
        return 'İlan edilecek değişiklik yok.';
      case 'competition_status':
        return 'Yarışmanın durumu ilana izin vermiyor.';
      case 'reason_required':
        return PUBLISH_REASON_REQUIRED;
    }
  }
  if (unanswered(err)) return 'Yanıt gelmedi; sonuç ilan edilmiş olabilir. Sürümleri denetle.';
  return coreProblemMessage(err, 'Sonuç ilan edilemedi');
}

/** What the organizer should know of the result before it is published. */
function previewNotes(preview: ResultPreview, competition: Competition, nameOf: NameOf): string[] {
  const people = (code: string) => {
    const ids = preview.warnings.find((warning) => warning.code === code)?.entrantIds ?? [];
    const names = ids.slice(0, NAMED).map(nameOf).join(', ');
    const rest = ids.length - NAMED;
    return ids.length
      ? { count: ids.length, names: rest > 0 ? `${names} ve ${rest} kişi daha` : names }
      : null;
  };
  if (preview.nothingToPublish)
    return [
      preview.version > 1
        ? 'Son ilandan beri sıra, puan ve adlar değişmedi.'
        : 'Puanı olan kimse yok; ilan edilecek sonuç oluşmadı.',
    ];
  const unscored = people('unscored_entrants');
  const shared = people('shared_ranks');
  return [
    competition.status === 'running' ? 'İlan edilince yarışma kapanır.' : '',
    preview.rows.length ? '' : 'Sıralamada kimse yok; boş sonuç ilan edilir.',
    unscored ? `Puanı olmayan ${unscored.count} kişi sonuca girmez: ${unscored.names}.` : '',
    shared ? `${shared.count} kişi derecesini paylaşıyor: ${shared.names}.` : '',
  ].filter(Boolean);
}

type NameOf = (entrantId: string) => string;

/**
 * Shows what publishing now would write, then writes that or nothing: a result that changed
 * meanwhile is shown again before it is published. A second version says why.
 */
export function PublishDrawer({
  competition,
  open,
  nameOf,
  onClose,
  onChanged,
}: {
  competition: Competition;
  open: boolean;
  nameOf: NameOf;
  onClose: () => void;
  /** Reads the competition and its ranking again. */
  onChanged: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const { add } = useToast();
  const id = competition.id;
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // A second press in the same moment, before the button shows as disabled
  const sending = useRef(false);
  // One opening of the drawer: an answer that comes after it changes nothing in the next one
  const opening = useRef(0);
  const noteId = useId();
  useEffect(() => {
    if (open) {
      setReason('');
      setError(null);
    }
    return () => {
      opening.current += 1;
    };
  }, [open]);
  const load = useCallback(() => competitionsApi.previewResult(id), [id]);
  const { found, error: unread, fresh, read, retry, place } = useRead(load, open, open);
  // One kept from before is not what would be published now; it stays only while an answer comes
  const preview = fresh || saving ? found : null;
  const again = (preview?.version ?? (competition.latestResult ? 2 : 1)) > 1;
  const ready = preview !== null && !preview.nothingToPublish && publishable(competition);

  async function send() {
    if (sending.current || !ready || !preview) return;
    const why = again ? reason.trim() : '';
    if (again && !why) {
      setError(PUBLISH_REASON_REQUIRED);
      return;
    }
    const turn = opening.current;
    const here = () => turn === opening.current;
    sending.current = true;
    setSaving(true);
    setError(null);
    try {
      const { version } = await competitionsApi.publishResult(id, {
        basedOn: preview.basedOn,
        ...(why ? { reason: why } : {}),
      });
      notify.success(
        version > 1 ? `Sonuç yeniden ilan edildi (sürüm ${version})` : 'Sonuç ilan edildi',
      );
      if (here()) onClose();
      void onChanged();
    } catch (err) {
      // What core has now first, then why: a lost answer may have been a publication
      await Promise.all([onChanged(), here() ? read() : null]);
      const why = publishProblem(err);
      if (here()) setError(why);
      else {
        // The drawer was left before the answer: a toast is the only place for it
        add({
          title: `${competition.name}: sonuç ilan edilemedi`,
          description: why,
          type: 'error',
          priority: 'high',
        });
      }
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  const notes = preview ? previewNotes(preview, competition, nameOf) : [];
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Sonuç ilanı"
      dirty={!saving && !preview?.nothingToPublish && Boolean(reason.trim())}
      actions={
        <SaveButton
          type="button"
          // The keyboard stays on it while it waits
          focusableWhenDisabled
          disabled={saving || !ready}
          onClick={() => void send()}
        >
          {saving ? 'İlan ediliyor…' : again ? 'Yeniden ilan et' : 'İlan et'}
        </SaveButton>
      }
    >
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {preview && notes.length ? (
        <ul aria-label="İlandan önce" className="text-secondary-foreground space-y-1 text-sm">
          {notes.map((note) => (
            <li key={note} className="break-words">
              {note}
            </li>
          ))}
        </ul>
      ) : null}
      {preview && again && !preview.nothingToPublish ? (
        <div className="space-y-1">
          <label className="block space-y-1">
            <FieldLabel>Gerekçe</FieldLabel>
            <TextArea
              rows={2}
              maxLength={REASON_MAX}
              aria-describedby={noteId}
              aria-invalid={error === PUBLISH_REASON_REQUIRED}
              value={reason}
              onChange={(typed) => setReason(typed.target.value)}
            />
          </label>
          <p id={noteId} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            Kişi adı yazma. Gerekçe sürümle kalır, değişmez.
          </p>
        </div>
      ) : null}
      <section ref={place} tabIndex={-1} aria-label="Önizleme" className="space-y-2 outline-hidden">
        <h3 className="text-foreground text-sm font-semibold">
          {again && preview ? `Önizleme · sürüm ${preview.version}` : 'Önizleme'}
        </h3>
        {unread ? (
          <ReadFailure
            message={coreProblemMessage(unread, 'Önizleme yüklenemedi')}
            onRetry={retry}
          />
        ) : null}
        {preview === null ? (
          unread ? null : (
            <PageSkeleton variant="list" />
          )
        ) : preview.rows.length ? (
          <ResultTable rows={preview.rows} label="Önizleme" />
        ) : null}
      </section>
    </Drawer>
  );
}

/** One published version as it was, read-only. */
function VersionDrawer({
  competitionId,
  version,
  onClose,
}: {
  competitionId: string;
  /** Null: closed. */
  version: ResultVersion | null;
  onClose: () => void;
}) {
  // What the drawer was opened for stays in it while it closes
  const [shown, setShown] = useState(version);
  if (version && version !== shown) setShown(version);
  const number = shown?.version ?? 0;
  const load = useCallback(
    () => competitionsApi.result(competitionId, number),
    [competitionId, number],
  );
  const { found, error, retry, place } = useRead<Result>(load, version !== null, version);
  const result = found?.version === number ? found : null;
  return (
    <Drawer open={version !== null} onClose={onClose} title={`Sürüm ${number}`}>
      {shown ? <VersionLine version={shown} /> : null}
      <div ref={place} tabIndex={-1} className="space-y-2 outline-hidden">
        {error ? (
          <ReadFailure message={coreProblemMessage(error, 'Sonuç yüklenemedi')} onRetry={retry} />
        ) : result === null ? (
          <PageSkeleton variant="list" />
        ) : result.rows.length ? (
          <ResultTable rows={result.rows} label={`Sürüm ${number}`} />
        ) : (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Bu sürümde kimse yok</p>
        )}
      </div>
    </Drawer>
  );
}

/** Who published a version, when and why. */
function VersionLine({ version }: { version: ResultVersion }) {
  return (
    <div className={cn('text-subtle-foreground break-words', TEXT_SECONDARY)}>
      <p>
        {version.publishedByName} · {when(version.publishedAt)} · {version.entrants} kişi
      </p>
      {version.reason ? (
        <p className="text-secondary-foreground">Gerekçe: {version.reason}</p>
      ) : null}
    </div>
  );
}

/** The competition's published versions, latest first, and whether the public may see the last. */
export function CompetitionResults({
  competition,
  canManage,
  onSaved,
  onStale,
}: {
  competition: Competition;
  canManage: boolean;
  onSaved: (competition: Competition) => void;
  /** Reads the competition again: a write may have changed it. */
  onStale: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const id = competition.id;
  const latest = competition.latestResult?.version ?? 0;
  const load = useCallback(() => competitionsApi.results(id), [id]);
  const versions = useRead<ResultVersion[]>(load, latest > 0, latest);
  const [open, setOpen] = useState<ResultVersion | null>(null);
  // The switch as it was just pressed, until core has answered; it takes no second press
  const [asked, setAsked] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isPublic = asked ?? Boolean(competition.publicResults);

  async function setPublic(next: boolean) {
    if (asked !== null) return;
    setAsked(next);
    setError(null);
    try {
      onSaved(await competitionsApi.update(id, { publicResults: next }));
      notify.success('Ayar kaydedildi');
    } catch (err) {
      await onStale();
      setError(
        unanswered(err)
          ? 'Yanıt gelmedi; ayar değişmiş olabilir.'
          : coreProblemMessage(err, 'Ayar kaydedilemedi'),
      );
    } finally {
      setAsked(null);
    }
  }

  return (
    <div ref={versions.place} tabIndex={-1} className="outline-hidden">
      <ObjectCard title="İlan edilen sonuç">
        {latest === 0 ? (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Henüz ilan edilmedi</p>
        ) : versions.error ? (
          <ReadFailure
            message={coreProblemMessage(versions.error, 'Sürümler yüklenemedi')}
            onRetry={versions.retry}
          />
        ) : versions.found === null ? (
          <PageSkeleton variant="list" />
        ) : (
          <ul aria-label="Sürümler" className="divide-border-subtle divide-y">
            {versions.found.map((version, index) => (
              <li key={version.version} className="flex items-center gap-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="text-foreground flex flex-wrap items-center gap-x-2 gap-y-1">
                    Sürüm {version.version}
                    {index === 0 ? <StatusChip kind="active" label="Güncel" /> : null}
                  </p>
                  <VersionLine version={version} />
                </div>
                <Button
                  className={cn('shrink-0', BUTTON_TEXT)}
                  size="sm"
                  variant="outline"
                  aria-label={`Sürüm ${version.version}: aç`}
                  onClick={() => setOpen(version)}
                >
                  Aç
                </Button>
              </li>
            ))}
          </ul>
        )}
        {canManage && competition.status !== 'cancelled' ? (
          <Switch
            checked={isPublic}
            onChange={(next) => void setPublic(next)}
            label="Herkese açık"
            hint="Herkese açık sayfa açılınca son ilan edilen sonuç orada görünür. Yarışmacı kendi sonucunu her durumda görür."
          />
        ) : (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            Herkese açık: {isPublic ? 'Evet' : 'Hayır'}
          </p>
        )}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
      </ObjectCard>
      <VersionDrawer competitionId={id} version={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function hideProblem(err: unknown): string {
  if (err instanceof Error && err.message === REASON_REQUIRED) return REASON_REQUIRED;
  if (unanswered(err)) return 'Yanıt gelmedi; ad gizlenmiş olabilir. Yeniden deneyebilirsin.';
  return coreProblemMessage(err, 'Ad gizlenemedi');
}

/** Asks why, then takes a person's name out of every published version, those to come too. */
export function useHideName({
  competitionId,
  confirm,
  onDone,
  place,
}: {
  competitionId: string | null;
  confirm: (request: ConfirmRequest) => void;
  /** Reads the ranking and the entrants again. */
  onDone: () => Promise<unknown>;
  /** The person's row, or what holds it when its menu had nothing else. */
  place: (entrantId: string) => HTMLElement | null;
}) {
  const notify = useNotify();
  const reason = useRef('');
  const noteId = useId();
  return (who: Who) => {
    if (!competitionId) return;
    reason.current = '';
    confirm({
      title: `${who.displayName}: adı ilan edilen sonuçta gizlensin mi?`,
      description:
        'Ad, ilan edilmiş ve edilecek bütün sonuçlardan kaldırılır; geri alınmaz. Sıralama tablosunda siz görmeye devam edersiniz.',
      content: (
        <div className="space-y-1">
          <label className="block space-y-1">
            <FieldLabel>Neden</FieldLabel>
            <Field
              autoFocus
              maxLength={REASON_MAX}
              aria-describedby={noteId}
              onChange={(change) => {
                reason.current = change.target.value;
              }}
            />
          </label>
          <ReasonNote id={noteId} nameless />
        </div>
      ),
      actionLabel: 'Adı gizle',
      failure: hideProblem,
      focusAfter: () => place(who.id),
      onConfirm: async () => {
        const why = reason.current.trim();
        if (!why) throw new Error(REASON_REQUIRED);
        try {
          await competitionsApi.hideName(competitionId, who.id, why);
        } finally {
          await onDone();
        }
        notify.success(`${who.displayName}: adı gizlendi`);
      },
    });
  };
}

/** The way to hide a person's name, for their row's menu. */
export function hideItem(who: Who, onHide: (who: Who) => void) {
  return (
    <MenuItem key="hide" icon={EyeOff} destructive onClick={() => onHide(who)}>
      Adını gizle…
    </MenuItem>
  );
}

/** Beside a person whose name the published results do not show. */
export function HiddenNameNote() {
  return (
    <span className="text-subtle-foreground block text-xs/4">İlan edilen sonuçta adı gizli</span>
  );
}
