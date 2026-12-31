'use client';

import { Button, MenuItem, cn, useToast, type DataListColumn } from '@skylab-kulubu/skylcn-ui';
import { Award as AwardIcon, EyeOff } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { StatusChip } from '@/components/chrome/StatusChip';
import { Switch } from '@/components/chrome/Switch';
import { TextArea } from '@/components/chrome/TextArea';
import {
  ReadFailure,
  ReasonNote,
  ScoreAdjustment,
  useRead,
  type Read,
} from '@/components/scheduling/CompetitionAdjustments';
import { compositeText } from '@/components/scheduling/CompetitionComposite';
import { PenaltyTime, QuestionChips } from '@/components/scheduling/CompetitionQuestions';
import { awardsApi, type Award, type AwardCertificates } from '@/lib/api/competition-awards';
import { isFlagged } from '@/lib/api/competition-questions';
import { stageName } from '@/lib/api/competition-stages';
import { ProblemError } from '@/lib/api/core';
import {
  competitionsApi,
  entrantWords,
  formatPoints,
  isTeam,
  publishable,
  type Competition,
  type CompetitionMember,
  type EntrantWords,
  type Result,
  type ResultComposite,
  type ResultPreview,
  type ResultRow,
  type ResultVersion,
} from '@/lib/api/competitions';
import { when } from '@/lib/competition-scoring';
import { PRIVATE_SCORES_CLOSED, closesPrivateScores } from '@/lib/competition-predictions';
import { coreProblemMessage } from '@/lib/core-problems';
import type { ConfirmRequest } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

type Who = {
  id: string;
  displayName: string;
  kind?: string;
  members?: CompetitionMember[];
  nameHidden?: boolean;
};

const PUBLISH_REASON_REQUIRED = 'Gerekçe gerekli.';
const LAST_STAGE_EMPTY =
  'Son aşamaya henüz kimse geçmedi; ilan edilecek sonuç yok. Önce geçiş yap ya da son aşamayı arşivle.';
const REASON_REQUIRED = 'Neden gerekli.';
const REASON_MAX = 1000;
/** How many names a warning writes out before it only counts. */
const NAMED = 5;

/** No answer, or none of core's own refusals: the write may have landed. */
export const unanswered = (err: unknown) => !(err instanceof ProblemError) || err.status >= 500;

/** Under a team's name: who is in it, each name whole. */
export function MemberNames({
  members = [],
}: {
  members?: Array<{ ticketId: string; displayName: string; nameHidden?: boolean }>;
}) {
  return members.length ? (
    <span className="text-secondary-foreground block text-xs/4 break-words">
      <span className="sr-only">Üyeler: </span>
      {members
        .map((one) => `${one.displayName}${one.nameHidden ? ' (ilanda gizli)' : ''}`)
        .join(', ')}
    </span>
  ) : null;
}

/** The names a line has room for, and how many are left. */
export function namedList(names: string[], one: string): string {
  const rest = names.length - NAMED;
  const said = names.slice(0, NAMED).join(', ');
  return rest > 0 ? `${said} ve ${rest} ${one} daha` : said;
}

/** Under a name of the result: every award it gets with this version. */
function RowAwards({ awards = [] }: Pick<ResultRow, 'awards'>) {
  return awards.length ? (
    <span className="text-foreground mt-0.5 flex items-start gap-1 text-xs/4">
      <AwardIcon className="text-warning mt-px size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 break-words">
        <span className="sr-only">Ödül: </span>
        {awards.map((award) => award.title).join(', ')}
      </span>
    </span>
  ) : null;
}

/** Under a name of a composite result: what each Stage gave to its score. */
function StageParts({
  stages = [],
  composite,
}: Pick<ResultRow, 'stages'> & { composite?: ResultComposite }) {
  if (!composite || !stages.length) return null;
  return (
    <span className="text-secondary-foreground mt-0.5 block text-xs/4 tabular-nums">
      {composite.stages.map(({ stageId, name }, at) => {
        const part = stages.find((one) => one.stageId === stageId);
        const got =
          part?.rank == null ? 'puanı yok' : `${part.rank}. sıra, ${formatPoints(part.score)} puan`;
        return (
          <span key={stageId} className="block break-words">
            {name || `${at + 1}. aşama`}: {got} → {formatPoints(part?.points ?? 0)}
          </span>
        );
      })}
    </span>
  );
}

const columnsOf = (
  words: EntrantWords,
  flagged: boolean,
  composite?: ResultComposite,
): DataListColumn<ResultRow>[] => [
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
    header: words.title,
    cell: (row) => (
      <span className="min-w-0 text-sm break-words">
        <span className={row.nameState === 'shown' ? 'text-foreground' : 'text-subtle-foreground'}>
          {row.displayName}
        </span>
        <MemberNames members={row.members} />
        {row.nameHiddenInSeries ? <HiddenNameNote inSeries /> : null}
        <RowAwards awards={row.awards} />
        <StageParts stages={row.stages} composite={composite} />
        <QuestionChips items={row.items} flagged={flagged} />
      </span>
    ),
  },
  {
    id: 'score',
    // A composite score is a number alone; the room goes to what it is made of
    width: composite ? '5rem' : '7rem',
    align: 'end',
    header: 'Puan',
    cell: (row) => (
      <span className="flex flex-col items-end">
        <span className="text-foreground text-sm font-semibold tabular-nums">
          {formatPoints(row.score)}
        </span>
        <PenaltyTime penaltyTime={row.penaltyTime} penaltySeconds={row.penaltySeconds} />
        <ScoreAdjustment row={row} />
      </span>
    ),
  },
];

function ResultTable({
  rows,
  composite,
  label,
  words,
  flagged,
}: {
  rows: ResultRow[];
  composite?: ResultComposite;
  label: string;
  words: EntrantWords;
  /** Whether the last Stage's questions are tasks solved by their flag. */
  flagged: boolean;
}) {
  const rule = composite && compositeText(composite, composite.stages);
  return (
    <>
      {rule ? (
        <p className={cn('text-secondary-foreground break-words', TEXT_SECONDARY)}>{rule}</p>
      ) : null}
      <DataList
        aria-label={label}
        columns={columnsOf(words, flagged, composite)}
        rows={rows}
        getRowId={(row: ResultRow) => row.entrantId}
      />
    </>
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
      case 'last_stage_empty':
        return LAST_STAGE_EMPTY;
      case 'competition_status':
        return 'Yarışmanın durumu ilana izin vermiyor.';
      case 'reason_required':
        return PUBLISH_REASON_REQUIRED;
    }
  }
  if (unanswered(err)) return 'Yanıt gelmedi; sonuç ilan edilmiş olabilir. Sürümleri denetle.';
  return coreProblemMessage(err, 'Sonuç ilan edilemedi');
}

const lastStageEmpty = ({ warnings }: ResultPreview) =>
  warnings.some((warning) => warning.code === 'last_stage_empty');

/** What the organizer should know of the result before it is published. */
function previewNotes(
  preview: ResultPreview,
  competition: Competition,
  nameOf: NameOf,
  awards: Award[],
): string[] {
  const { one, of } = entrantWords(competition.entrantMode);
  const people = (code: string) => {
    const ids = preview.warnings.find((warning) => warning.code === code)?.entrantIds ?? [];
    return ids.length ? { count: ids.length, names: namedList(ids.map(nameOf), one) } : null;
  };
  if (lastStageEmpty(preview)) return [LAST_STAGE_EMPTY];
  if (preview.nothingToPublish)
    return [
      preview.version > 1
        ? competition.entrantMode === 'individual'
          ? 'Son ilandan beri sıra, puan, ödüller ve adlar değişmedi.'
          : 'Son ilandan beri sıra, puan, ödüller, adlar ve takım üyeleri değişmedi.'
        : 'Puanı olan kimse yok; ilan edilecek sonuç oluşmadı.',
    ];
  const unscored = people('unscored_entrants');
  const missing = people('missing_stage_scores');
  const waiting = people('predictions_waiting');
  const shared = people('shared_ranks');
  const partly = people('partially_judged');
  const small = people('team_too_small');
  const large = people('team_too_large');
  const bare = people('ranks_without_award');
  const outside = people('recipients_not_in_result');
  const organizers = people('organizer_awards');
  const unwon = unwonAwards(preview);
  const unwonTitles = awards.filter((award) => unwon.includes(award.id)).map(({ title }) => title);
  return [
    competition.status === 'running' ? 'İlan edilince yarışma kapanır.' : '',
    preview.rows.length ? '' : 'Sıralamada kimse yok; boş sonuç ilan edilir.',
    unscored ? `Puanı olmayan ${unscored.count} ${one} sonuca girmez: ${unscored.names}.` : '',
    missing
      ? `Bir aşamada puanı olmayan ${missing.count} ${one} o aşamadan 0 alır: ${missing.names}.`
      : '',
    waiting
      ? `Tahmini puanlanmayı bekleyen ${waiting.count} ${one} var; şimdi ilan edilirse o tahmin sayılmaz: ${waiting.names}.`
      : '',
    partly
      ? `Eksik puanlanan ${partly.count} ${one} var, şimdiki puanıyla sıralanır: ${partly.names}.`
      : '',
    shared ? `${shared.count} ${one} derecesini paylaşıyor: ${shared.names}.` : '',
    small
      ? `Üyesi ${competition.teamMin} kişiden az olan ${small.count} takım var: ${small.names}.`
      : '',
    large
      ? `Üyesi ${competition.teamMax} kişiden çok olan ${large.count} takım var: ${large.names}.`
      : '',
    bare ? `${bare.count} ${of} derecesine ödül tanımlı değil: ${bare.names}.` : '',
    unwon.length
      ? `${unwon.length} ödülü alan yok${unwonTitles.length ? `: ${namedList(unwonTitles, 'ödül')}` : ''}.`
      : '',
    outside
      ? `Elle ödül verilen ${outside.count} ${one} sonuçta yok, ödülü ilan edilmez: ${outside.names}.`
      : '',
    organizers
      ? `Ödül alan ${organizers.count} ${one} yarışmanın düzenlenmesinde görev aldı: ${organizers.names}.`
      : '',
  ].filter(Boolean);
}

/**
 * What a further version does by itself to certificates that were given: mails go out with it.
 * Where that is not known (not read yet, not told, failed) it says what happens if there are any.
 */
function certificatesNote({
  found,
  error,
  fresh,
}: Pick<Read<AwardCertificates>, 'found' | 'error' | 'fresh'>) {
  // An older core has none
  if (error instanceof ProblemError && error.status === 404) return '';
  const given = found?.issuedVersion !== undefined;
  if (fresh && !given) return '';
  return [
    !given
      ? 'Derece sertifikası verildiyse kendiliğinden bu sürüme geçer:'
      : 'Verilmiş derece sertifikaları kendiliğinden bu sürüme geçer:',
    'yeni ödül alana ve bilgisi değişene sertifikası e-postayla gider, ödülü kalmayanınki iptal edilir.',
    given && !found.mailOn ? 'Posta kapalı: e-postalar posta açılınca gider.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The Awards nobody in the result gets; core names them by id. */
const unwonAwards = (preview: ResultPreview) =>
  preview.warnings.find((warning) => warning.code === 'awards_without_entrant')?.awardIds ?? [];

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
  const loadAwards = useCallback(() => awardsApi.list(id), [id]);
  const unwon = preview !== null && unwonAwards(preview).length > 0;
  const awards = useRead<Award[]>(loadAwards, open && unwon, preview);

  const loadCertificates = useCallback(() => awardsApi.certificates(id), [id]);
  const certificates = useRead<AwardCertificates>(
    loadCertificates,
    open && Boolean(competition.latestResult),
    open,
  );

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

  const notes = preview
    ? [
        ...previewNotes(preview, competition, nameOf, awards.found ?? []),
        ready && again ? certificatesNote(certificates) : '',
      ].filter(Boolean)
    : [];
  const words = entrantWords(competition.entrantMode);
  // Of several Stages the result is the last one's, whichever is on screen; a composite one says
  // its rule over the table
  const { stages } = competition;
  const last =
    stages.length > 1 && preview && !preview.composite && !lastStageEmpty(preview)
      ? stages.at(-1)
      : undefined;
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
      {error ? <DrawerProblem>{error}</DrawerProblem> : null}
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
            message={
              closesPrivateScores(unread, stages)
                ? PRIVATE_SCORES_CLOSED
                : coreProblemMessage(unread, 'Önizleme yüklenemedi')
            }
            onRetry={retry}
          />
        ) : null}
        {last ? (
          <p className={cn('text-secondary-foreground break-words', TEXT_SECONDARY)}>
            Sonuç: {stageName(stages, last)}
          </p>
        ) : null}
        {preview === null ? (
          unread ? null : (
            <PageSkeleton variant="list" />
          )
        ) : preview.rows.length ? (
          <ResultTable
            rows={preview.rows}
            composite={preview.composite}
            label="Önizleme"
            words={words}
            flagged={isFlagged(competition.stages.at(-1))}
          />
        ) : null}
      </section>
    </Drawer>
  );
}

/** One published version as it was, read-only. */
function VersionDrawer({
  competition,
  words,
  version,
  onClose,
}: {
  competition: Competition;
  words: EntrantWords;
  /** Null: closed. */
  version: ResultVersion | null;
  onClose: () => void;
}) {
  // What the drawer was opened for stays in it while it closes
  const [shown, setShown] = useState(version);
  if (version && version !== shown) setShown(version);
  const number = shown?.version ?? 0;
  const load = useCallback(
    () => competitionsApi.result(competition.id, number),
    [competition.id, number],
  );
  const { found, error, retry, place } = useRead<Result>(load, version !== null, version);
  const result = found?.version === number ? found : null;
  return (
    <Drawer open={version !== null} onClose={onClose} title={`Sürüm ${number}`}>
      {shown ? <VersionLine version={shown} words={words} /> : null}
      <div ref={place} tabIndex={-1} className="space-y-2 outline-hidden">
        {error ? (
          <ReadFailure message={coreProblemMessage(error, 'Sonuç yüklenemedi')} onRetry={retry} />
        ) : result === null ? (
          <PageSkeleton variant="list" />
        ) : result.rows.length ? (
          <ResultTable
            rows={result.rows}
            composite={result.composite}
            label={`Sürüm ${number}`}
            words={words}
            flagged={isFlagged(competition.stages.at(-1))}
          />
        ) : (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Bu sürümde kimse yok</p>
        )}
      </div>
    </Drawer>
  );
}

/** Who published a version, when and why. */
function VersionLine({ version, words }: { version: ResultVersion; words: EntrantWords }) {
  return (
    <div className={cn('text-subtle-foreground break-words', TEXT_SECONDARY)}>
      <p>
        {version.publishedByName} · {when(version.publishedAt)} · {version.entrants} {words.one}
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
  const words = entrantWords(competition.entrantMode);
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
                  <VersionLine version={version} words={words} />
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
      <VersionDrawer
        competition={competition}
        words={words}
        version={open}
        onClose={() => setOpen(null)}
      />
    </div>
  );
}

function hideProblem(err: unknown): string {
  if (err instanceof Error && err.message === REASON_REQUIRED) return REASON_REQUIRED;
  if (unanswered(err)) return 'Yanıt gelmedi; ad gizlenmiş olabilir. Yeniden deneyebilirsin.';
  return coreProblemMessage(err, 'Ad gizlenemedi');
}

type HideableName = { ticketId?: string; displayName: string; label: string };

/** The names of a team its published results may still show: its own, and its members'. */
function shownNames({ displayName, nameHidden, members = [] }: Who): HideableName[] {
  return [
    ...(nameHidden ? [] : [{ displayName, label: `${displayName} (takım adı)` }]),
    ...members
      .filter((one) => !one.nameHidden)
      .map((one) => ({
        ticketId: one.ticketId,
        displayName: one.displayName,
        label: one.displayName,
      })),
  ];
}

/** Whether any of the names may still be hidden. */
export const hasShownName = (who: Who) =>
  isTeam(who) ? shownNames(who).length > 0 : !who.nameHidden;

/**
 * Whose name of a team is hidden. Who left the team is offered too while the last published
 * version shows them: they are nowhere else on the page.
 */
function TeamNamePick({
  competitionId,
  version,
  team,
  onPick,
}: {
  competitionId: string;
  /** The last published one; 0 before one. */
  version: number;
  team: Who;
  onPick: (name: HideableName) => void;
}) {
  const load = useCallback(
    () => competitionsApi.result(competitionId, version),
    [competitionId, version],
  );
  const { found, error, retry, place } = useRead<Result>(load, version > 0, version);
  const [picked, setPicked] = useState(() => shownNames(team)[0]?.ticketId ?? '');
  const left = (found?.rows.find((row) => row.entrantId === team.id)?.members ?? []).filter(
    (one) =>
      one.nameState === 'shown' && !team.members?.some((now) => now.ticketId === one.ticketId),
  );
  const names = [
    ...shownNames(team),
    ...left.map((one) => ({ ...one, label: `${one.displayName} (takımdan çıktı)` })),
  ];
  return (
    <div ref={place} tabIndex={-1} className="space-y-1 outline-hidden">
      <label className="block space-y-1">
        <FieldLabel>Gizlenecek ad</FieldLabel>
        <Select
          value={picked}
          onChange={(change) => {
            setPicked(change.target.value);
            onPick(names.find((one) => (one.ticketId ?? '') === change.target.value) ?? names[0]);
          }}
        >
          {names.map((one) => (
            <option key={one.ticketId ?? ''} value={one.ticketId ?? ''}>
              {one.label}
            </option>
          ))}
        </Select>
      </label>
      {error ? (
        <ReadFailure
          message={coreProblemMessage(error, 'Takımdan çıkanlar yüklenemedi')}
          onRetry={retry}
        />
      ) : null}
    </div>
  );
}

/** Asks why, then takes a name out of every published version, those to come too. */
export function useHideName({
  competitionId,
  version = 0,
  confirm,
  onDone,
  place,
}: {
  competitionId: string | null;
  /** The last published version; 0 before one. */
  version?: number;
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
    const team = isTeam(who);
    let name: HideableName = team
      ? shownNames(who)[0]
      : { displayName: who.displayName, label: who.displayName };
    confirm({
      title: team
        ? `${who.displayName}: hangi ad ilan edilen sonuçta gizlensin?`
        : `${who.displayName}: adı ilan edilen sonuçta gizlensin mi?`,
      description:
        'Ad, ilan edilmiş ve edilecek bütün sonuçlardan kaldırılır; geri alınmaz. Sıralama tablosunda görünmeye devam eder.',
      content: (
        <div className="space-y-1">
          {team ? (
            <TeamNamePick
              competitionId={competitionId}
              version={version}
              team={who}
              onPick={(picked) => {
                name = picked;
              }}
            />
          ) : null}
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
          await competitionsApi.hideName(competitionId, who.id, why, name.ticketId);
        } finally {
          await onDone();
        }
        notify.success(`${name.displayName}: adı gizlendi`);
      },
    });
  };
}

/** The way to hide a name, for the person's or the team's row menu. */
export function hideItem(who: Who, onHide: (who: Who) => void) {
  return (
    <MenuItem key="hide" icon={EyeOff} destructive onClick={() => onHide(who)}>
      {isTeam(who) ? 'Ad gizle…' : 'Adını gizle…'}
    </MenuItem>
  );
}

/** Beside a person whose name the published results do not show; `inSeries`: those of its Series. */
export function HiddenNameNote({ inSeries = false }: { inSeries?: boolean }) {
  return (
    <span className="text-subtle-foreground block text-xs/4">
      {inSeries ? 'Seride adı gizli' : 'İlan edilen sonuçta adı gizli'}
    </span>
  );
}
