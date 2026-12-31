'use client';

import {
  BarList,
  Button,
  FilterPills,
  MenuItem,
  cn,
  type DataListColumn,
} from '@skylab-kulubu/skylcn-ui';
import { DataList } from '@/components/chrome/DataList';
import {
  Archive,
  ArchiveRestore,
  Ban,
  Copy,
  FileText,
  Flag,
  History,
  Layers,
  ListChecks,
  ListOrdered,
  ListPlus,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  SlidersHorizontal,
  Trophy,
  Undo2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { PillsRow } from '@/components/chrome/ListToolbar';
import { RowMenu, SummaryStrip } from '@/components/chrome/ListPage';
import { Command, CommandBar, CommandMenu } from '@/components/chrome/object-page/CommandBar';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { StatusChip } from '@/components/chrome/StatusChip';
import { TextArea } from '@/components/chrome/TextArea';
import { useRetryFocus } from '@/components/chrome/use-retry-focus';
import { ProblemError } from '@/lib/api/core';
import {
  COMPETITION_STATUS_KIND,
  COMPETITION_STATUS_LABELS,
  MOVE_LABELS,
  competitionMoves,
  competitionsApi,
  entrantWords,
  forgetReads,
  formatPoints,
  isTeam,
  keepsResults,
  knowsStaff,
  knowsTeams,
  parsePoints,
  pointsProblem,
  pointsText,
  publishable,
  rawScoreOf,
  takesEntrants,
  tiedWith,
  type ArrivalScope,
  type Competition,
  type CompetitionEntry,
  type EntrantSettings,
  type Leaderboard,
  type LeaderboardRow,
} from '@/lib/api/competitions';
import {
  asksQuestions,
  countsSeconds,
  isFlagged,
  isJudged,
  isPredicted,
  isVerdict,
  itemWords,
  knowsQuestions,
  methodOf,
  methodsOf,
  questionsApi,
  restorableScores,
  type Question,
  type Strategy,
} from '@/lib/api/competition-questions';
import { predictionsApi, type StageKey } from '@/lib/api/competition-predictions';
import { flagsApi, type Task } from '@/lib/api/competition-flags';
import { stageName } from '@/lib/api/competition-stages';
import { useCompetitionCopy } from '@/components/scheduling/CompetitionCopy';
import { eventTabHref } from '@/lib/event-workspace';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  AdjustmentDrawer,
  CompetitionRecord,
  ReadFailure,
  ScoreAdjustment,
  namesOf,
  useRead,
  useReadOf,
  type AdjustTarget,
} from '@/components/scheduling/CompetitionAdjustments';
import type { AwardCertificateRights } from '@/components/scheduling/CompetitionAwardCertificates';
import { CompetitionAwards } from '@/components/scheduling/CompetitionAwards';
import {
  BulkScoresDrawer,
  NO_ROUTE,
  unscoredOf,
} from '@/components/scheduling/CompetitionBulkScores';
import { CandidateList, useCandidates } from '@/components/scheduling/CompetitionCandidates';
import {
  EntrantsOut,
  outItems,
  useEntrantMove,
  useEntrants,
} from '@/components/scheduling/CompetitionEntrants';
import { CompetitionCriteria, CriterionScores } from '@/components/scheduling/CompetitionCriteria';
import { CompetitionJudges } from '@/components/scheduling/CompetitionJudges';
import {
  CompetitionResults,
  HiddenNameNote,
  MemberNames,
  PublishDrawer,
  hasShownName,
  hideItem,
  useHideName,
} from '@/components/scheduling/CompetitionResults';
import {
  CompetitionQuestions,
  PenaltyTime,
  QuestionCells,
  QuestionChips,
  ReasonBox,
} from '@/components/scheduling/CompetitionQuestions';
import { ScoringDrawer, unanswered } from '@/components/scheduling/CompetitionScoring';
import {
  VerdictDrawer,
  verdictText,
  type VerdictTarget,
} from '@/components/scheduling/CompetitionVerdicts';
import { useCompetitionSeries, type SeriesEvent } from '@/components/scheduling/CompetitionSeries';
import { MoreRows } from '@/components/scheduling/CompetitionImportDrawer';
import { useCompetitionImports } from '@/components/scheduling/CompetitionImports';
import { compositeRows, isComposite } from '@/components/scheduling/CompetitionComposite';
import {
  STAGE_PARAM,
  useStageCommands,
  useStages,
} from '@/components/scheduling/CompetitionStages';
import { AnswerKeyCard, PredictionsDrawer } from '@/components/scheduling/CompetitionPredictions';
import { AttemptsDrawer } from '@/components/scheduling/CompetitionTasks';
import { CompetitionStaff } from '@/components/scheduling/CompetitionStaff';
import { useSubmissions } from '@/components/scheduling/CompetitionSubmissions';
import {
  TableVisibilityBar,
  useTableRereads,
  useTableRule,
} from '@/components/scheduling/CompetitionVisibility';
import { TeamImportDrawer } from '@/components/scheduling/CompetitionTeamImport';
import {
  EntrantSettingsFields,
  TeamDrawer,
  entrantSettingsChange,
  entrantSettingsOf,
  entrantsLine,
  teamMenuItem,
  type TeamTarget,
} from '@/components/scheduling/CompetitionTeams';
import { PRIVATE_SCORES_CLOSED, isError } from '@/lib/competition-predictions';
import { importedNote } from '@/lib/result-import';
import { UNDO_HINT, useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** How many rows of the score history are drawn at first, and with each "Daha fazla". */
const HISTORY_ROWS = 100;

/** The address keeps the competition open: a link or a reload returns to it. */
const PARAM = 'yarisma';

function readOpen(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(PARAM);
}

function writeOpen(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set(PARAM, id);
  else url.searchParams.delete(PARAM);
  url.searchParams.delete(STAGE_PARAM);
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
}

/** What a ranking on screen is of; `stageId` only where the competition has several Stages. */
const placeOf = (id: string | null, stageId?: string) => (stageId ? `${id}/${stageId}` : id);

/** "Kendi puanını", or the reader's team's. */
const ownScore = (row: LeaderboardRow) => (isTeam(row) ? 'Kendi takımının' : 'Kendi') + ' puanını';

/** core's reason for a refused write, with the codes the panel can say better. */
function scoreProblem(err: unknown, row: LeaderboardRow): string {
  if (err instanceof ProblemError) {
    if (err.code === 'own_entrant') return `${ownScore(row)} yazamazsın; başka bir yönetici yazar.`;
    if (err.code === 'invalid_points') return 'Puan en çok üç ondalıklı bir sayı olmalı.';
    if (err.code === 'competition_status') return 'Yarışmanın durumu buna izin vermiyor.';
    if (err.code === 'score_changed' || err.code === 'competition_conflict')
      return 'Bu arada başka biri puanı değiştirdi; tablo yenilendi.';
  }
  return coreProblemMessage(err, 'Puan yazılamadı');
}

/** Thrown by a question asked without its reason: said as it is. */
const REASON_REQUIRED = 'Neden gerekli';

/** Why a revocation was refused, with the codes the panel can say better. */
function revokeProblem(err: unknown, row: LeaderboardRow): string {
  if (err instanceof Error && err.message === REASON_REQUIRED) return `${REASON_REQUIRED}.`;
  if (err instanceof ProblemError) {
    if (err.code === 'own_entrant')
      return `${ownScore(row)} geri alamazsın; başka bir yönetici alır.`;
    if (err.code === 'competition_status') return 'Yarışmanın durumu buna izin vermiyor.';
    if (err.code === 'competition_conflict')
      return 'Bu puan bu arada değişti ya da geri alındı; tablo yenilendi.';
    // A core before that code answers a bare 409
    if (err.status === 409 && !err.code) return 'Bu puan zaten geri alınmış; tablo yenilendi.';
  }
  return coreProblemMessage(err, 'Puan geri alınamadı');
}

/** Why a revoked score was not brought back. */
function restoreProblem(err: unknown, entry: CompetitionEntry, row: LeaderboardRow): string {
  if (err instanceof Error && err.message === REASON_REQUIRED) return `${REASON_REQUIRED}.`;
  if (unanswered(err))
    return 'Yanıt gelmedi; puan geri getirilmiş olabilir. Puan geçmişinden denetle.';
  if (err instanceof ProblemError) {
    switch (err.code) {
      case 'score_changed': {
        const live = err.fields.current as CompetitionEntry | null | undefined;
        // The one asked for, by a request whose answer was lost or by somebody else
        if (live?.restoresId === entry.id) return 'Bu puan zaten geri getirilmiş; tablo yenilendi.';
        const now = live ? `${formatPoints(live.points)} puan` : 'başka bir puan';
        return `Bu arada ${now} yazılmış; geri getirilmedi. Geçerli olan ${formatPoints(entry.points)} ise puanı sıralamada düzelt.`;
      }
      case 'competition_conflict':
        return 'Bu arada başka biri puanı değiştirdi; tablo yenilendi.';
      case 'own_entrant':
        return `${ownScore(row)} geri getiremezsin; başka bir yönetici getirir.`;
      case 'unknown_entrant':
        return `Bu ${isTeam(row) ? 'takım' : 'kişi'} artık yarışmada değil; puan geri getirilmedi.`;
      case 'competition_status':
        return 'Yarışma iptal edilmiş; puan geri getirilmez.';
    }
  }
  return coreProblemMessage(err, 'Puan geri getirilemedi');
}

/** A question asked without its reason says so; anything else is core's reason. */
const askedProblem = (fallback: string) => (err: unknown) =>
  err instanceof Error && err.message === REASON_REQUIRED
    ? `${REASON_REQUIRED}.`
    : coreProblemMessage(err, fallback);

/**
 * One row's score cell: typed in place; changing a written score asks why. It shows and corrects
 * the raw score: penalties and bonuses stay on top of it.
 */
function ScoreCell({
  row,
  editable,
  presets,
  onSave,
}: {
  row: LeaderboardRow;
  editable: boolean;
  /** The id of the list of scores its Series offers, when it has any. */
  presets?: string;
  /** Resolves once the write is done or given up; `revert` puts the saved score back. */
  onSave: (row: LeaderboardRow, points: number, revert: () => void) => Promise<void>;
}) {
  const raw = rawScoreOf(row);
  const saved = pointsText(raw);
  const noteId = useId();
  const problemId = useId();
  const [draft, setDraft] = useState(saved);
  const [problem, setProblem] = useState<string | null>(null);
  // Enter and then leaving the cell is one write, not two: the second waits for none
  const saving = useRef(false);
  useEffect(() => {
    setDraft(pointsText(raw));
    setProblem(null);
  }, [raw]);
  if (!editable) {
    return (
      <span className="flex flex-col items-end">
        <span className="text-foreground text-sm font-semibold tabular-nums">
          {formatPoints(row.score)}
        </span>
        <ScoreAdjustment row={row} />
      </span>
    );
  }
  const commit = () => {
    if (saving.current) return;
    if (!draft.trim()) {
      setProblem(null);
      return;
    }
    const points = parsePoints(draft);
    if (points === null) {
      setProblem(pointsProblem(draft));
      return;
    }
    setProblem(null);
    // The same score typed another way ("40.5", "40,50") is no correction
    if (points === raw) {
      setDraft(saved);
      return;
    }
    saving.current = true;
    void onSave(row, points, () => setDraft(saved)).finally(() => {
      saving.current = false;
    });
  };
  return (
    <span className="flex flex-col items-end">
      <Field
        inputMode="decimal"
        aria-label={`${row.displayName}: puan`}
        aria-invalid={problem !== null}
        aria-describedby={
          [problem === null ? null : problemId, row.adjustments === undefined ? null : noteId]
            .filter(Boolean)
            .join(' ') || undefined
        }
        list={presets}
        value={draft}
        placeholder="Puan"
        onChange={(change) => setDraft(change.target.value)}
        onBlur={commit}
        onKeyDown={(key) => {
          if (key.key === 'Enter') {
            key.preventDefault();
            commit();
          }
        }}
        className="h-9 w-24 text-right tabular-nums"
      />
      {problem === null ? null : (
        <span
          id={problemId}
          role="alert"
          className="text-destructive text-right text-xs/4 whitespace-normal"
        >
          {problem}
        </span>
      )}
      <ScoreAdjustment row={row} id={noteId} editable />
    </span>
  );
}

/** Of a ranking core keeps from the reader until the result: they compete, or are its judge. */
const CLOSED: Record<string, string> = {
  competes_here:
    'Bu yarışmaya katıldığın için jüri puanlarını ilk ilandan önce göremezsin. Sonucu başka bir yönetici ilan eder.',
  judges_here:
    'Jüri olarak puanlamadığın teslimler var. Hepsini puanlayınca sıralama burada açılır.',
};

/** Where both people and teams enter. */
const ALONE_NOTE = 'Tek başına eklenen kişi bu yarışmada sonradan takıma alınamaz.';

function RetryButton({ onClick }: { onClick: () => void }) {
  return (
    <Button className={BUTTON_TEXT} size="sm" variant="outline" onClick={onClick}>
      Tekrar dene
    </Button>
  );
}

/** Adds the event's registrations as Entrants: search, those who came in first, pick many. */
function AddEntrants({
  competition,
  open,
  canReadTickets,
  onClose,
  onAdded,
  onLateFailure,
}: {
  competition: Competition;
  open: boolean;
  /** Whether the reader has the event's Katılımcılar. */
  canReadTickets: boolean;
  onClose: () => void;
  onAdded: () => void;
  /** A save that failed after its drawer was closed: said on the page. */
  onLateFailure: (message: string) => void;
}) {
  const candidates = useCandidates(competition.id, open);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  // Someone picked was an entrant already: said until the reader picks again, whatever they
  // search meanwhile
  const [taken, setTaken] = useState(false);
  const [saving, setSaving] = useState(false);
  // One opening of the drawer: a save that outlives it changes nothing in the next one
  const opening = useRef(0);

  useEffect(() => {
    // Anew at each opening and closing
    setPicked(new Set());
    setError(null);
    setTaken(false);
    setSaving(false);
    return () => {
      opening.current += 1;
    };
  }, [open]);

  // About the list, not the save: gone once the list is read again
  const listError = candidates.error;
  const listNote = listError
    ? taken
      ? 'Seçilenlerden biri zaten katılımcı; liste yenilenemedi.'
      : listError
    : taken
      ? 'Seçilenlerden biri zaten katılımcı; liste yenilendi, yeniden seç.'
      : null;

  function pick(ids: ReadonlySet<string>) {
    setPicked(ids);
    setTaken(false);
  }

  async function add() {
    const turn = opening.current;
    const here = () => turn === opening.current;
    setSaving(true);
    setError(null);
    try {
      await competitionsApi.addEntrants(competition.id, [...picked]);
      onAdded();
      if (here()) onClose();
    } catch (err) {
      if (here() && err instanceof ProblemError && err.code === 'ticket_taken') {
        // Someone picked was added meanwhile: the list anew, nothing picked
        setPicked(new Set());
        await candidates.readAgain();
        if (here()) {
          setTaken(true);
          return;
        }
      }
      if (here()) setError(coreProblemMessage(err, 'Katılımcılar eklenemedi'));
      else onLateFailure(`Katılımcılar eklenmedi: ${coreProblemMessage(err, 'Yeniden dene.')}`);
    } finally {
      if (here()) setSaving(false);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Katılımcı ekle"
      dirty={picked.size > 0}
      actions={
        <SaveButton type="button" disabled={!picked.size || saving} onClick={() => void add()}>
          {saving ? 'Ekleniyor…' : picked.size ? `${picked.size} kişiyi ekle` : 'Kişi seç'}
        </SaveButton>
      }
    >
      <div ref={candidates.place} tabIndex={-1} className="space-y-3 outline-hidden">
        {competition.entrantMode === 'both' ? (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>{ALONE_NOTE}</p>
        ) : null}
        <CandidateList
          candidates={candidates}
          picked={picked}
          onPick={(row, on) => {
            const next = new Set(picked);
            if (on) next.add(row.ticketId);
            else next.delete(row.ticketId);
            pick(next);
          }}
          onPickAll={(shown) => pick(new Set(shown.map((row) => row.ticketId)))}
          participantsHref={
            canReadTickets && !picked.size
              ? eventTabHref(competition.eventId, 'participants')
              : undefined
          }
        >
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
          {listNote ? (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-destructive text-sm">
                {listNote}
              </p>
              {listError ? (
                <RetryButton
                  onClick={() => {
                    setTaken(false);
                    candidates.retry();
                  }}
                />
              ) : null}
            </div>
          ) : null}
        </CandidateList>
      </div>
    </Drawer>
  );
}

/** Name and description of a new or existing competition, and who enters it. */
function CompetitionForm({
  open,
  initial,
  entrants,
  onClose,
  onSave,
}: {
  open: boolean;
  initial?: Competition | null;
  /** Who may enter: asked, shown because there are entrants, or left out. */
  entrants: 'asked' | 'fixed' | null;
  onClose: () => void;
  onSave: (body: { name: string; description: string } & EntrantSettings) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [settings, setSettings] = useState(entrantSettingsOf());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // What was typed stays when the competition is read again after a refusal
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      setName(initial?.name ?? '');
      setDescription(initial?.description ?? '');
      setSettings(entrantSettingsOf(initial));
      setError(null);
    }
  }
  const saved = entrantSettingsOf(initial);
  const draft = entrants === 'fixed' ? { ...settings, mode: saved.mode } : settings;
  const dirty =
    name !== (initial?.name ?? '') ||
    description !== (initial?.description ?? '') ||
    (entrants !== null && JSON.stringify(draft) !== JSON.stringify(saved));
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={initial ? 'Yarışmayı düzenle' : 'Yarışma ekle'}
      dirty={dirty}
    >
      <form
        className="space-y-3"
        noValidate
        onSubmit={async (submit) => {
          submit.preventDefault();
          if (!name.trim()) {
            setError('Ad gerekli');
            return;
          }
          const change = entrants === null ? {} : entrantSettingsChange(draft, saved);
          if (!change) {
            setError('Üye sayılarını 1 ile 100 arasında yaz; en azı en çoğundan büyük olamaz.');
            return;
          }
          setSaving(true);
          setError(null);
          try {
            await onSave({ name: name.trim(), description: description.trim(), ...change });
            onClose();
          } catch (err) {
            setError(coreProblemMessage(err, 'Yarışma kaydedilemedi'));
          } finally {
            setSaving(false);
          }
        }}
      >
        <label className="block space-y-1">
          <FieldLabel>Ad</FieldLabel>
          <Field value={name} maxLength={200} onChange={(change) => setName(change.target.value)} />
        </label>
        <label className="block space-y-1">
          <FieldLabel>Açıklama</FieldLabel>
          <TextArea
            rows={3}
            maxLength={5000}
            value={description}
            onChange={(change) => setDescription(change.target.value)}
          />
        </label>
        {entrants === null ? null : (
          <EntrantSettingsFields
            draft={draft}
            onChange={setSettings}
            fixed={entrants === 'fixed'}
          />
        )}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
        <SaveButton disabled={saving}>{saving ? 'Kaydediliyor…' : 'Kaydet'}</SaveButton>
      </form>
    </Drawer>
  );
}

const NO_CERTIFICATE_RIGHTS: AwardCertificateRights = { bindTemplate: false, revoke: false };

/**
 * The event's competitions (core's competition module, ADR-0068): one picked at a time with its
 * status steps, its table (ranks, scores typed in place, a correction asking why), a bar of the
 * leaders and the score history.
 */
export function CompetitionBoard({
  eventId = '',
  canManage = false,
  canArchive = false,
  canReadTickets = false,
  certificateRights = NO_CERTIFICATE_RIGHTS,
  seriesEvent = null,
  eventDated,
  judgesUntil,
  only = null,
}: {
  /** Whose Competitions; left out with `only`. */
  eventId?: string;
  /** Opens new ones in the Event; each Competition's own `can` says who manages it. */
  canManage?: boolean;
  /**
   * Archives and restores, and hides a name in the published results: core's
   * competition.archive (not the members' team setting).
   */
  canArchive?: boolean;
  /** Reads the Event's tickets, so may download the ranking with the e-mails. */
  canReadTickets?: boolean;
  /** The reader's rights in the Event's certificates; none with `only`. */
  certificateRights?: AwardCertificateRights;
  /** The Event as its Series see it; null over a core without Series. */
  seriesEvent?: SeriesEvent | null;
  /** Whether the Event has a date, for when its staff's right ends; left out with `only`. */
  eventDated?: boolean;
  /** Since when core takes no judge; null for an Event with no date. */
  judgesUntil?: Date | null;
  /**
   * One Competition for its staff: nothing of the Event is asked for. `onClosed` is told when core
   * does not give it to the reader (`onClosed` stays the same function).
   */
  only?: { id: string; onClosed: (status: 403 | 404) => void } | null;
}) {
  const onlyId = only?.id;
  const onClosed = only?.onClosed;
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const [competitions, setCompetitions] = useState<Competition[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [entries, setEntries] = useState<CompetitionEntry[] | null>(null);
  const [entriesError, setEntriesError] = useState<string | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  // What the judges gave, or the predictions are worth, is kept from this reader for now, and why
  const [boardClosed, setBoardClosed] = useState<string | null>(null);
  // A write that failed, with its competition and Stage: another may be on screen by the time it
  // is known
  const [writeError, setWriteError] = useState<{
    of: Competition;
    stageId?: string;
    message: string;
    bulk?: boolean;
  } | null>(null);
  const [adding, setAdding] = useState(false);
  const [team, setTeam] = useState<TeamTarget | null>(null);
  const [importing, setImporting] = useState(false);
  const [form, setForm] = useState<'new' | 'edit' | null>(null);
  const [history, setHistory] = useState(false);
  const [historyRows, setHistoryRows] = useState(HISTORY_ROWS);
  // The competition a "Yenile" is running for
  const [refreshing, setRefreshing] = useState<string | null>(null);
  // The archived competitions, for who may restore them
  const [archived, setArchived] = useState<Competition[]>([]);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [adjusting, setAdjusting] = useState<AdjustTarget | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [bulkScoring, setBulkScoring] = useState(false);
  const [judging, setJudging] = useState<VerdictTarget | null>(null);
  // Whose tries of the flags are open
  const [trying, setTrying] = useState<LeaderboardRow | null>(null);
  // Whose predictions are open
  const [predicting, setPredicting] = useState<LeaderboardRow | null>(null);
  const [archivedError, setArchivedError] = useState<string | null>(null);
  const [archivedFailed, setArchivedFailed] = useState(false);
  const boardFocus = useRetryFocus();
  const historyFocus = useRetryFocus();
  const archiveFocus = useRetryFocus();
  const reason = useRef('');

  const loadArchived = useCallback(async () => {
    if (!canArchive) return;
    try {
      setArchived(await competitionsApi.listByEvent(eventId, 'inactive'));
      setArchivedFailed(false);
    } catch {
      // What was read before stays, under the failure
      setArchivedFailed(true);
    }
  }, [eventId, canArchive]);

  useEffect(() => {
    void loadArchived();
  }, [loadArchived]);

  const readList = useCallback(async () => {
    const rows = onlyId
      ? [await competitionsApi.get(onlyId)]
      : await competitionsApi.listByEvent(eventId);
    setCompetitions(rows);
    setFailed(null);
    const wanted = readOpen();
    setOpenId((current) => {
      const keep = current ?? wanted;
      if (rows.some((row) => row.id === keep)) return keep;
      // The one being played first, then one taking entrants, then the oldest
      const by = (status: Competition['status']) => rows.find((row) => row.status === status);
      return (by('running') ?? by('open') ?? rows[0])?.id ?? null;
    });
  }, [eventId, onlyId]);
  const load = useCallback(async () => {
    try {
      await readList();
    } catch (err) {
      if (onClosed && err instanceof ProblemError && (err.status === 403 || err.status === 404)) {
        onClosed(err.status);
        return;
      }
      setFailed(coreProblemMessage(err, onlyId ? 'Yarışma yüklenemedi' : 'Yarışmalar yüklenemedi'));
      setCompetitions([]);
    }
  }, [readList, onlyId, onClosed]);

  useEffect(() => {
    void load();
  }, [load]);

  const current = competitions?.find((row) => row.id === openId) ?? null;
  // core's word on this one: its staff manage it without a right on the Event
  const manages = canManage || current?.can?.publish === true;
  const stages = useStages(current, manages);
  const { named: stageNamed, ready: stageReady } = stages;
  const here = placeOf(openId, stageNamed);

  // The read whose answer the ranking shows, of the Stage on screen; an older one that comes
  // late, or a save that ends after another was picked, is left out
  const boardRead = useRef(0);
  const boardOf = useRef<string | null>(null);
  const rule = useTableRule(current);
  const { asked: ruleAsked, answered: ruleAnswered } = rule;
  const loadBoard = useCallback(async () => {
    if (!openId || !stageReady || boardOf.current !== here) return;
    const turn = ++boardRead.current;
    const by = ruleAsked();
    try {
      const found = await (stageNamed
        ? competitionsApi.leaderboard(openId, stageNamed)
        : competitionsApi.leaderboard(openId));
      if (turn !== boardRead.current) return;
      setBoard(found);
      setBoardError(null);
      setBoardClosed(null);
      ruleAnswered(by);
    } catch (err) {
      if (turn !== boardRead.current) return;
      const closed = err instanceof ProblemError ? CLOSED[err.code ?? ''] : undefined;
      if (closed) {
        setBoard(null);
        setBoardError(null);
        setBoardClosed(closed);
        return;
      }
      setBoardError(coreProblemMessage(err, 'Sıralama yüklenemedi'));
    }
  }, [openId, stageNamed, stageReady, here, ruleAsked, ruleAnswered]);

  useEffect(() => {
    setBoard(null);
    setBoardError(null);
    setBoardClosed(null);
    setEntries(null);
    setEntriesError(null);
    setHistory(false);
    setHistoryRows(HISTORY_ROWS);
    setAdjusting(null);
    setPublishing(false);
    setScoring(false);
    setBulkScoring(false);
    setJudging(null);
    setTrying(null);
    setPredicting(null);
    setTeam(null);
    setImporting(false);
    // Leaving a cell for another competition or Stage writes its score: that failure goes along,
    // once
    const left = boardOf.current;
    setWriteError((shown) =>
      shown && placeOf(shown.of.id, shown.stageId) === left ? shown : null,
    );
    boardOf.current = here;
    void loadBoard();
    return () => {
      boardRead.current += 1;
    };
  }, [here, loadBoard]);
  useTableRereads(current, board, rule, loadBoard);

  /** The rows of the Stage on screen; an older core has no other. */
  const inStage = useCallback(
    <T extends { stageId?: string }>(rows: T[]) =>
      stageNamed ? rows.filter((row) => row.stageId === stageNamed) : rows,
    [stageNamed],
  );
  // The read whose answer the history shows; an older one that comes late is left out
  const entriesRead = useRef(0);
  const loadEntries = useCallback(async () => {
    if (!openId) return;
    const turn = ++entriesRead.current;
    try {
      const found = await competitionsApi.entries(openId);
      if (turn !== entriesRead.current) return;
      setEntries(inStage(found));
      setEntriesError(null);
    } catch (err) {
      if (turn !== entriesRead.current) return;
      setEntriesError(coreProblemMessage(err, 'Puan geçmişi yüklenemedi'));
    }
  }, [openId, inStage]);

  useEffect(() => {
    if (!history) return;
    void loadEntries();
    return () => {
      entriesRead.current += 1;
    };
  }, [history, board, loadEntries]);

  // It opens under the ranking, out of sight of the button or the menu that asked for it
  const historyPlace = historyFocus.place;
  useEffect(() => {
    if (history) historyPlace.current?.scrollIntoView?.({ block: 'start' });
  }, [history, historyPlace]);

  // The read whose answer the competition shows; one a later write or read overtook is left out
  const currentRead = useRef(0);
  const replaceCompetition = useCallback((next: Competition) => {
    currentRead.current += 1;
    setCompetitions((rows) => (rows ?? []).map((row) => (row.id === next.id ? next : row)));
  }, []);

  // A score may leave the published result behind, and another organizer may have published
  const withResults = current !== null && keepsResults(current);
  const readPast = stages.several ? stages.past.read : null;
  /** Whether the competition was read: what is on screen is what core has now. */
  const refresh = useCallback(async () => {
    const readCurrent = async () => {
      if (!openId || !withResults) return false;
      const turn = ++currentRead.current;
      try {
        const found = await competitionsApi.get(openId);
        if (turn === currentRead.current) replaceCompetition(found);
        return true;
      } catch {
        // What was read before stays; the ranking read beside it says what is wrong
        return false;
      }
    };
    // A score may change whom the rule of an advancement would take
    const [, read] = await Promise.all([loadBoard(), readCurrent(), readPast?.()]);
    return read;
  }, [openId, withResults, loadBoard, replaceCompetition, readPast]);

  function pick(id: string) {
    setOpenId(id);
    writeOpen(id);
  }

  const presetsId = useId();
  const series = useCompetitionSeries({
    event: seriesEvent,
    competition: current,
    canManage,
    confirm,
    onChanged: replaceCompetition,
    onOpened: (created) => {
      setCompetitions((rows) => [...(rows ?? []), created]);
      pick(created.id);
    },
  });
  const copying = useCompetitionCopy({
    eventId,
    canManage,
    onCopied: (copy, here) => {
      setCompetitions((rows) => [...(rows ?? []).filter((row) => row.id !== copy.id), copy]);
      // Left meanwhile: what the reader went on with stays on screen
      if (here) pick(copy.id);
      else setOpenId((shown) => shown ?? copy.id);
    },
    // What was read before stays when the list cannot be read either
    onRefused: () => readList().catch(() => undefined),
  });

  const archives = !onlyId && (current?.can?.archive ?? canArchive);
  const editable = manages && current !== null && current.status !== 'cancelled';
  const words = entrantWords(current?.entrantMode ?? 'individual');
  const stageCommands = useStageCommands({
    competition: current,
    stages,
    manages,
    board,
    stale: boardError !== null,
    words,
    confirm,
    onSaved: replaceCompetition,
    onChanged: refresh,
  });
  const imports = useCompetitionImports({
    competition: current,
    stage: stages.stage,
    stageId: stageNamed,
    turn: board,
    editable,
    canReadTickets,
    confirm,
    onStage: (next) => {
      replaceCompetition(next);
      void refresh();
    },
    onChanged: refresh,
    onFailure: (of, message) => setWriteError({ of, stageId: stageNamed, message }),
  });
  // Nothing else to do here: a menu would hide the two commands there are
  const readsOnly = !manages && !archives && !series.items.length;
  const historyLabel = history ? 'Geçmişi gizle' : 'Geçmiş';
  const toggleHistory = () => setHistory((shown) => !shown);

  // How it is scored: a core without `can`, or that scores by hand alone, has nothing to ask
  const stage = current?.can ? stages.stage : null;
  const strategies = useRead<Strategy[]>(questionsApi.strategies, stage !== null, stage?.id);
  const methods = Array.isArray(strategies.found) ? strategies.found : [];
  const byQuestions = asksQuestions(stage);
  const flagged = isFlagged(stage);
  const itemsNamed = itemWords(flagged);
  const byJudges = isJudged(stages.stage);
  const byPredictions = isPredicted(stages.stage);
  const byItems = byQuestions || byJudges;
  // Their scores are below 0, the best one nearest to it: no bars to compare
  const errors = stages.stage !== null && isError(stages.stage);
  const byHand = !byItems && !byPredictions;
  // By hand it is told only to who misses "Geri getir" by it; an older core has none to read
  const olderCore = strategies.error instanceof ProblemError && strategies.error.status === 404;
  const rulesUnread =
    Boolean(strategies.error) &&
    !methods.length &&
    (!byHand || (editable && stage !== null && !olderCore));
  const stageId = stage?.id;
  // The questions, and the version of the scoring known when they were asked for: they are no older
  const configVersion = stage?.configVersion;
  const knownVersion = useRef(configVersion);
  useEffect(() => {
    knownVersion.current = configVersion;
  }, [configVersion]);
  const loadQuestions = useCallback(async () => {
    const version = knownVersion.current;
    return { version, list: await questionsApi.list(openId ?? '', stageId ?? '') };
  }, [openId, stageId]);
  const questionsRead = useReadOf<{ version?: number; list: Question[] }>(
    stageId,
    loadQuestions,
    // Scored by hand it may still have some from before: a rule may not take them as they are
    byItems || scoring,
    // Read again once the scoring or a question has changed
    `${stage?.strategy} ${configVersion}`,
  );
  const questions = { ...questionsRead, found: questionsRead.found?.list ?? null };
  // Not told to who only reads the competition. What an Entrant opened since is there once the
  // ranking is read again
  const loadTasks = useCallback(
    () => flagsApi.tasks(openId ?? '', stageId ?? ''),
    [openId, stageId],
  );
  const tasksRead = useReadOf<Task[] | null>(
    flagged ? stageId : undefined,
    loadTasks,
    flagged && manages,
    board,
  );
  // Whoever was made to compete meanwhile keeps nothing on screen of what was read before
  const tasks =
    tasksRead.error instanceof ProblemError && tasksRead.error.code === 'competes_here'
      ? { ...tasksRead, found: null }
      : tasksRead;
  // What core no longer tells is closed for good: it does not open by itself once core does again
  if (trying && !tasks.found) setTrying(null);
  if (predicting && boardClosed) setPredicting(null);
  // From a first prediction on it stays: known once the ranking is read again
  const loadKey = useCallback(
    () => predictionsApi.key(openId ?? '', stageId ?? ''),
    [openId, stageId],
  );
  const answerKey = useReadOf<StageKey | null>(
    byPredictions ? stageId : undefined,
    loadKey,
    byPredictions && manages && stageId !== undefined,
    board,
  );
  const loadLedger = useCallback(
    async () => inStage(await questionsApi.entries(openId ?? '')),
    [openId, inStage],
  );
  const ledger = useReadOf<CompetitionEntry[]>(
    here,
    loadLedger,
    editable && (byItems || scoring),
    board,
  );
  const judges =
    editable &&
    byQuestions &&
    knowsQuestions(methods) &&
    Boolean(questions.found?.some((one) => !one.archivedAt));

  /** Whether typing what became of the submissions is the work of the moment. */
  const writes = judges && !flagged && current?.status === 'running';

  const busy = refreshing !== null && refreshing === openId;
  /**
   * "Yenile": what is on the page read again from core, shown on its button or the closed menu
   * while it runs; pressed again meanwhile, it asks for nothing more.
   */
  async function readAgain() {
    if (!current || busy) return;
    setRefreshing(openId);
    forgetReads(current);
    await Promise.all([
      refresh(),
      stage ? strategies.read() : null,
      byItems ? questions.read() : null,
      flagged && manages ? tasks.read() : null,
      byPredictions && manages && stage ? answerKey.read() : null,
      submissions.read(),
    ]);
    setRefreshing((running) => (running === openId ? null : running));
  }

  async function save(row: LeaderboardRow, points: number, revert: () => void) {
    if (!current) return;
    setWriteError(null);
    const write = async (why?: string) => {
      try {
        await competitionsApi.score(current.id, {
          entrantId: row.entrantId,
          stageId: stageNamed,
          points,
          ...(row.entryId ? { replacesId: row.entryId, reason: why } : {}),
        });
        notify.success(`${row.displayName}: ${formatPoints(points)} puan`);
      } catch (err) {
        setWriteError({
          of: current,
          stageId: stageNamed,
          message: `${row.displayName}: ${scoreProblem(err, row)}`,
        });
      } finally {
        await refresh();
      }
    };
    if (!row.entryId) {
      await write();
      return;
    }
    reason.current = '';
    // Settles when the question closes, either way, so the cell takes no second write meanwhile
    let settle: () => void = () => undefined;
    const asked = new Promise<void>((resolve) => {
      settle = resolve;
    });
    confirm({
      title: `${row.displayName}: puan ${formatPoints(rawScoreOf(row))} → ${formatPoints(points)}`,
      description:
        row.adjustments === undefined
          ? 'Eski puan geçmişte kalır.'
          : 'Eski puan geçmişte kalır. Ceza ve ek puan yeni puanın üstüne işler.',
      content: (
        <label className="block space-y-1">
          <FieldLabel>Neden</FieldLabel>
          <Field
            autoFocus
            maxLength={500}
            onChange={(change) => {
              reason.current = change.target.value;
            }}
          />
        </label>
      ),
      actionLabel: 'Puanı düzelt',
      destructive: false,
      failure: askedProblem('Puan düzeltilemedi'),
      onConfirm: async () => {
        if (!reason.current.trim()) throw new Error(REASON_REQUIRED);
        await write(reason.current.trim());
        settle();
      },
      // Vazgeç: the cell shows the saved score again, as the ranking does
      onCancel: () => {
        revert();
        settle();
      },
    });
    await asked;
  }

  async function move(to: 'open' | 'start' | 'close' | 'reopen') {
    if (!current) return;
    setWriteError(null);
    try {
      replaceCompetition(await competitionsApi.move(current.id, to));
    } catch (err) {
      setWriteError({ of: current, message: coreProblemMessage(err, 'Durum değiştirilemedi') });
    }
  }

  function askCancel() {
    if (!current) return;
    reason.current = '';
    confirm({
      title: `"${current.name}" iptal edilsin mi?`,
      description: 'İptal geri alınmaz; puanlar geçmişte kalır.',
      content: (
        <label className="block space-y-1">
          <FieldLabel>Neden</FieldLabel>
          <Field
            maxLength={500}
            onChange={(change) => {
              reason.current = change.target.value;
            }}
          />
        </label>
      ),
      actionLabel: 'Yarışmayı iptal et',
      failure: askedProblem('Yarışma iptal edilemedi'),
      onConfirm: async () => {
        if (!reason.current.trim()) throw new Error(REASON_REQUIRED);
        replaceCompetition(await competitionsApi.cancel(current.id, reason.current.trim()));
      },
    });
  }

  /** Everyone of the scope who is not in the competition yet, by one request. */
  function askArrivals(scope: ArrivalScope) {
    if (!current) return;
    const target = current;
    const all = scope === 'all';
    const who = all
      ? 'Etkinliğe kayıtlı, henüz katılımcı olmayan herkes eklenir. Toplu geri alınmaz; yanlış eklenen tek tek yarışmadan çekilir.'
      : 'Girişi alınmış, henüz katılımcı olmayan herkes eklenir.';
    confirm({
      title: all
        ? 'Kayıtlıların hepsi yarışmaya eklensin mi?'
        : 'Gelenlerin hepsi yarışmaya eklensin mi?',
      description: target.entrantMode === 'both' ? `${who} ${ALONE_NOTE}` : who,
      actionLabel: all ? 'Kayıtlıları ekle' : 'Gelenleri ekle',
      destructive: false,
      failure: (err) =>
        unanswered(err)
          ? 'Yanıt gelmedi. Yeniden dene; kimse iki kez eklenmez.'
          : coreProblemMessage(err, 'Katılımcılar eklenemedi', NO_ROUTE),
      onConfirm: async () => {
        // Read again after a failure too: core may have added them before the answer was lost
        const { added, skipped } = await competitionsApi
          .addArrivals(target.id, scope)
          .finally(refresh);
        const left = skipped
          ? `${skipped} kayıt atlandı: zaten yarışmaya eklenmiş ya da hesabı silinmiş.`
          : undefined;
        notify.success(
          added.length ? `${added.length} kişi eklendi` : 'Eklenecek yeni kişi yok',
          left,
        );
      },
    });
  }

  async function restore(row: Competition) {
    const back = await competitionsApi.restore(row.id);
    setArchived((list) => list.filter((item) => item.id !== row.id));
    await load();
    pick(back.id);
  }

  function askArchive() {
    if (!current) return;
    const target = current;
    confirm({
      title: `"${target.name}" arşivlensin mi?`,
      description: `Yarışma listeden kalkar; durumu, katılımcıları ve puanları korunur. ${UNDO_HINT}`,
      actionLabel: 'Arşivle',
      failure: 'Yarışma arşivlenemedi',
      onConfirm: async () => {
        await competitionsApi.archive(target.id);
        setOpenId(null);
        writeOpen(null);
        notify.undoable('Yarışma arşivlendi', () => restore(target), 'Yarışma geri alındı');
        await Promise.all([load(), loadArchived()]);
      },
    });
  }

  function askRevoke(row: LeaderboardRow) {
    if (!current || !row.entryId) return;
    const entryId = row.entryId;
    reason.current = '';
    confirm({
      title: `${row.displayName}: ${formatPoints(rawScoreOf(row))} puan geri alınsın mı?`,
      description:
        row.adjustments === undefined
          ? 'Yerine puan yazılmaz; satır puan geçmişinde nedeniyle kalır.'
          : 'Yerine puan yazılmaz; satır puan geçmişinde nedeniyle kalır. Ceza ve ek puan da kalır, yeni puan yazılınca sayılır.',
      content: (
        <label className="block space-y-1">
          <FieldLabel>Neden</FieldLabel>
          <Field
            autoFocus
            maxLength={1000}
            onChange={(change) => {
              reason.current = change.target.value;
            }}
          />
        </label>
      ),
      actionLabel: 'Puanı geri al',
      failure: (err) => revokeProblem(err, row),
      onConfirm: async () => {
        if (!reason.current.trim()) throw new Error(REASON_REQUIRED);
        try {
          await competitionsApi.revoke(current.id, entryId, reason.current.trim());
        } finally {
          await refresh();
        }
        notify.success(`${row.displayName}: puan geri alındı`);
      },
    });
  }

  function askRestore(entry: CompetitionEntry, row: LeaderboardRow) {
    if (!current) return;
    reason.current = '';
    confirm({
      title: `${row.displayName}: ${formatPoints(entry.points)} puan geri getirilsin mi?`,
      description: 'Sıralamada yeniden sayılır.',
      content: (
        <ReasonBox
          onChange={(typed) => {
            reason.current = typed;
          }}
        />
      ),
      actionLabel: 'Geri getir',
      destructive: false,
      failure: (err) => restoreProblem(err, entry, row),
      // The row's button goes away with it
      focusAfter: () => historyPlace.current,
      onConfirm: async () => {
        const why = reason.current.trim();
        if (!why) throw new Error(REASON_REQUIRED);
        try {
          await competitionsApi.restoreEntry(current.id, entry.id, why);
        } finally {
          await refresh();
          // The ranking may not have been read, and the history says whether it was written
          if (boardOf.current === here) await loadEntries();
        }
        notify.success(`${row.displayName}: ${formatPoints(entry.points)} puan geri getirildi`);
      },
    });
  }

  // Newest first; an import writes thousands at once
  const newestEntries = (entries ?? []).slice(-historyRows).reverse();
  const rows = board?.rows ?? [];
  const scored = rows.filter((row) => row.score !== null);
  // Every core that scores questions brings a score back; none does in a Stage scored by them
  const restores = editable && stage !== null && byHand && knowsQuestions(methods);
  const back = restorableScores(restores ? (entries ?? []) : []);
  // Penalties are written only over a core that tells the raw score: over an older one the cell
  // would correct the score with the penalty in it
  const adjustable = rows.some((row) => row.rawScore !== undefined);
  const entrants = useEntrants(openId, board ?? boardClosed);
  const nameOf = namesOf(entrants.all, rows);
  // Without the ranking they are told by who is in the competition, or went on to the Stage
  const wentOn = stages.list.find((one) => one.toStageId === stageNamed && !one.revokedAt);
  const present =
    board?.rows ??
    (boardClosed && entrants.all.length
      ? entrants.all
          .filter(
            ({ id, status }) =>
              status === 'active' && (stages.first || wentOn?.entrantIds.includes(id)),
          )
          .map(({ id, displayName }) => ({ entrantId: id, displayName }))
      : null);
  const rowOf = (id: string) =>
    boardFocus.place.current?.querySelector<HTMLElement>(`[data-entrant="${id}"]`);
  const submissions = useSubmissions({
    competition: current,
    stage: stages.stage,
    manages,
    editable,
    present,
    entrants: entrants.all,
    nameOf,
    words,
    // It shows what was done; and what judges gave counts by the decision
    onHistory: () => {
      if (history || byJudges) void refresh();
    },
  });
  const askMove = useEntrantMove({
    competitionId: openId,
    confirm,
    onDone: () => Promise.all([refresh(), entrants.read()]),
    // Their row, in the ranking or among those out, else the list it would be in
    place: (id) => rowOf(id) ?? entrants.place.current ?? boardFocus.place.current,
  });
  const askHide = useHideName({
    competitionId: openId,
    version: current?.latestResult?.version,
    confirm,
    onDone: () => Promise.all([refresh(), entrants.read()]),
    place: (id) => rowOf(id) ?? boardFocus.place.current,
  });
  // The organizers' alone, in every status: an objection does not wait for the competition
  const canHide = (current?.can?.archive ?? canArchive) && withResults;
  const entrantOf = (id: string) => entrants.all.find((one) => one.id === id);
  /** Said under a person whose name the published results do not show; nothing under another. */
  const hiddenNote = (one: ReturnType<typeof entrantOf>) =>
    one?.nameHidden || one?.nameHiddenInSeries ? (
      <HiddenNameNote inSeries={!one.nameHidden} />
    ) : null;
  const hideItemOf = (who: Parameters<typeof askHide>[0]) =>
    canHide && hasShownName(who) ? hideItem(who, askHide) : null;
  const takesPeople = current?.entrantMode !== 'team';
  const takesTeams = current !== null && current.entrantMode !== 'individual';
  // Beside "Takım ekle", or a "Gönderim yaz" that is the first thing to do, it is in the menu
  const arrivalsInLine = !takesTeams && (byHand || flagged || byPredictions);
  // A core without teams answers no limits; asked before there is a competition to tell it by,
  // where the Series it came after are there
  const known = competitions?.[0] ?? archived[0];
  const teamsOffered = known ? knowsTeams(known) : seriesEvent !== null;
  const leaders = scored.slice(0, 8).map((row) => ({
    key: row.entrantId,
    // BarList cuts its labels at one line; these are read whole, as in the table
    label: <span className="block break-words whitespace-normal">{row.displayName}</span>,
    value: row.score ?? 0,
  }));

  // Everybody comes in by the first Stage; into a later one they advance
  const takesNew = manages && current !== null && takesEntrants(current.status) && stages.first;
  // The result ranks who is in the last Stage, by all of them where it is composite: another
  // ranking says nothing of its Awards
  const composite = stages.several && current !== null && isComposite(current);
  const lastId = stages.last && !composite ? undefined : stages.all.at(-1)?.id;
  const loadLast = useCallback(async () => {
    const id = openId ?? '';
    const [last, preview] = await Promise.all([
      competitionsApi.leaderboard(id, lastId),
      composite ? competitionsApi.previewResult(id) : null,
    ]);
    return preview ? { ...last, rows: compositeRows(last.rows, preview) } : last;
  }, [openId, lastId, composite]);
  const lastBoard = useReadOf<Leaderboard>(
    lastId && placeOf(openId, lastId),
    loadLast,
    withResults && lastId !== undefined && board !== null,
    board,
  );

  // Its ranking could not be read: no figures and no empty cards beside the failure
  const boardUnread = (Boolean(boardError) || boardClosed !== null) && !board;
  // Whether judges have scored somebody
  const scoredByJudges = board ? rows.some((row) => rawScoreOf(row) !== null) : null;

  if (competitions === null) return <PageSkeleton variant="list" />;

  // Whose the failed write was, when another is on screen by now
  const wroteTo = stages.all.find((one) => one.id === writeError?.stageId);
  const wroteElsewhere =
    writeError && writeError.of.id !== current?.id
      ? writeError.of.name
      : wroteTo && wroteTo !== stages.stage
        ? stageName(stages.all, wroteTo)
        : null;

  const add = canManage ? (
    <Command primary icon={Plus} label="Yarışma ekle" onClick={() => setForm('new')} />
  ) : null;

  const columns: DataListColumn<LeaderboardRow>[] = [
    {
      id: 'rank',
      width: { base: '1.75rem', sm: '2.25rem' },
      header: 'Sıra',
      cell: (row) => (
        <span
          className={cn(
            'text-sm font-semibold tabular-nums',
            row.rank === 1 ? 'text-warning' : 'text-secondary-foreground',
          )}
        >
          {row.rank ?? '—'}
        </span>
      ),
    },
    {
      id: 'name',
      width: 'minmax(0,1fr)',
      header: words.title,
      cell: (row) => (
        <span className="text-foreground flex min-w-0 items-center gap-2 text-sm">
          <span className="min-w-0">
            {/* Read whole, on as many lines as it takes */}
            <span className="block leading-[18px] break-words">{row.displayName}</span>
            {isTeam(row) ? <MemberNames members={row.members} /> : null}
            {hiddenNote(entrantOf(row.entrantId))}
            {row.tieReopened ? (
              <span className={cn('text-warning block', TEXT_SECONDARY)}>
                Eşitlik kararı düştü
                {editable && adjustable ? (
                  <Button
                    className={cn('mt-1 flex', BUTTON_TEXT)}
                    size="sm"
                    variant="outline"
                    aria-label={`${row.displayName}: öne geçir`}
                    onClick={() => setAdjusting({ of: 'tie', entrantId: row.entrantId })}
                  >
                    Öne geçir…
                  </Button>
                ) : null}
              </span>
            ) : null}
            {byQuestions ? (
              <QuestionChips items={row.items} flagged={flagged} className="md:hidden" />
            ) : null}
            {byJudges ? (
              <CriterionScores items={row.items} questions={questions.found ?? []} />
            ) : null}
            {row.partiallyJudged && row.score !== null ? (
              <span className={cn('text-warning block', TEXT_SECONDARY)}>Eksik puanlandı</span>
            ) : null}
          </span>
          {row.rank === 1 ? (
            <Trophy className="text-warning size-4 shrink-0 max-sm:hidden" aria-hidden />
          ) : null}
        </span>
      ),
    },
    ...(byQuestions
      ? [
          {
            id: 'questions',
            from: 'md',
            width: 'minmax(0,2fr)',
            header: itemsNamed.many,
            cell: (row: LeaderboardRow) => <QuestionCells items={row.items} flagged={flagged} />,
          } satisfies DataListColumn<LeaderboardRow>,
        ]
      : []),
    ...(byPredictions
      ? [
          {
            id: 'public',
            from: 'sm',
            width: '7rem',
            align: 'end',
            header: 'Genel puan',
            cell: (row: LeaderboardRow) => (
              <span className="text-secondary-foreground text-sm tabular-nums">
                {formatPoints(row.publicScore ?? null)}
              </span>
            ),
          } satisfies DataListColumn<LeaderboardRow>,
        ]
      : []),
    {
      id: 'score',
      width: byJudges ? '4.5rem' : { base: '6rem', sm: '7rem' },
      align: 'end',
      header: byPredictions ? 'Gizli puan' : 'Puan',
      interactive: editable && byHand,
      cell: (row) =>
        !byHand ? (
          <span className="flex flex-col items-end">
            <ScoreCell row={row} editable={false} onSave={save} />
            <PenaltyTime penaltyTime={row.penaltyTime} penaltySeconds={row.penaltySeconds} />
            {row.publicScore !== undefined ? (
              <span className="text-secondary-foreground text-xs/4 tabular-nums sm:hidden">
                genel {formatPoints(row.publicScore)}
              </span>
            ) : null}
          </span>
        ) : (
          <ScoreCell
            row={row}
            editable={editable}
            presets={current?.scorePresets?.length ? presetsId : undefined}
            onSave={save}
          />
        ),
    },
    ...(editable || canHide
      ? [
          {
            id: 'menu',
            width: { base: '2.25rem', sm: '2.5rem' },
            interactive: true,
            cell: (row: LeaderboardRow) => {
              const who = entrantOf(row.entrantId) ?? {
                id: row.entrantId,
                displayName: row.displayName,
                kind: row.kind,
                members: row.members,
              };
              const edits = editable && isTeam(row);
              const corrects = editable && adjustable;
              const hide = hideItemOf(who);
              if (
                !corrects &&
                !(editable && row.entryId) &&
                !edits &&
                !hide &&
                !judges &&
                !tasks.found &&
                !answerKey.found
              )
                return null;
              return (
                <span data-entrant={row.entrantId}>
                  <RowMenu rowName={row.displayName}>
                    {judges ? (
                      <MenuItem
                        icon={ListChecks}
                        onClick={() => setJudging({ entrantId: row.entrantId })}
                      >
                        Gönderimler…
                      </MenuItem>
                    ) : null}
                    {tasks.found ? (
                      <MenuItem icon={Flag} onClick={() => setTrying(row)}>
                        Denemeler…
                      </MenuItem>
                    ) : null}
                    {answerKey.found ? (
                      <MenuItem icon={FileText} onClick={() => setPredicting(row)}>
                        Tahminler…
                      </MenuItem>
                    ) : null}
                    {edits ? teamMenuItem(row.entrantId, setTeam) : null}
                    {corrects ? (
                      <MenuItem
                        icon={Scale}
                        onClick={() => setAdjusting({ of: 'points', entrantId: row.entrantId })}
                      >
                        Ceza ya da ek puan…
                      </MenuItem>
                    ) : null}
                    {corrects && tiedWith(rows, row).length ? (
                      <MenuItem
                        icon={ListOrdered}
                        onClick={() => setAdjusting({ of: 'tie', entrantId: row.entrantId })}
                      >
                        Eşitlik kararı…
                      </MenuItem>
                    ) : null}
                    {editable && row.entryId ? (
                      <MenuItem icon={Undo2} destructive onClick={() => askRevoke(row)}>
                        Puanı geri al…
                      </MenuItem>
                    ) : null}
                    {corrects ? outItems(who, askMove) : null}
                    {hide}
                  </RowMenu>
                </span>
              );
            },
          } satisfies DataListColumn<LeaderboardRow>,
        ]
      : []),
  ];

  return (
    <div ref={boardFocus.place} tabIndex={-1} className="space-y-4 outline-hidden">
      {failed ? (
        <EmptyState kind="failed" title={failed} onRetry={() => boardFocus.retry(load)} />
      ) : null}
      {!failed && competitions.length === 0 ? (
        <EmptyState
          kind="first-use"
          title={archived.length || archivedFailed ? 'Güncel yarışma yok' : 'Henüz yarışma yok'}
          action={
            canManage ? (
              <span className="flex flex-wrap justify-center gap-2">
                {series.open ? (
                  <Button variant="primary" size="sm" onClick={series.open}>
                    <Layers aria-hidden />
                    Seriye bağlı yarışma aç
                  </Button>
                ) : null}
                <Button
                  variant={series.open ? 'outline' : 'primary'}
                  size="sm"
                  onClick={() => setForm('new')}
                >
                  <Plus aria-hidden />
                  Yarışma ekle
                </Button>
                {copying.offered ? (
                  <Button variant="outline" size="sm" onClick={copying.ask}>
                    <Copy aria-hidden />
                    Yarışma kopyala…
                  </Button>
                ) : null}
              </span>
            ) : undefined
          }
        />
      ) : null}
      {competitions.length > 1 ? (
        <PillsRow>
          <FilterPills
            aria-label="Yarışma"
            value={openId ?? ''}
            onValueChange={pick}
            options={competitions.map((row) => ({ value: row.id, label: row.name }))}
          />
        </PillsRow>
      ) : null}
      {current ? (
        <>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-foreground-strong text-lg font-semibold">{current.name}</h2>
              <StatusChip
                kind={COMPETITION_STATUS_KIND[current.status]}
                label={COMPETITION_STATUS_LABELS[current.status]}
              />
              {current.unpublishedChanges ? (
                <StatusChip kind="pending" label="İlan edilmemiş değişiklik" />
              ) : null}
            </div>
            {current.unpublishedChanges ? (
              // Also when a person changed the name on their own profile
              <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
                {takesTeams
                  ? 'Sıra, puan, ödüller, adlar ya da takım üyeleri değişti.'
                  : byQuestions
                    ? `Sıra, puan, ${flagged ? 'görev' : 'soru'} sonuçları, ödüller ya da adlar değişti.`
                    : 'Sıra, puan, ödüller ya da adlar değişti.'}
              </p>
            ) : null}
            {current.description ? (
              <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
                {current.description}
              </p>
            ) : null}
            {takesTeams ? (
              <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
                {entrantsLine(current)}
              </p>
            ) : null}
            {series.line}
            {current.status === 'cancelled' && current.cancelReason ? (
              <p className={cn('text-destructive', TEXT_SECONDARY)}>{current.cancelReason}</p>
            ) : null}
            <CommandBar label="Yarışma komutları">
              {judges ? (
                <Command
                  // The flags write a task's
                  primary={writes}
                  icon={ListChecks}
                  label="Gönderim yaz"
                  onClick={() => setJudging({ entrantId: '' })}
                />
              ) : null}
              {takesNew ? (
                <>
                  {takesPeople ? (
                    <Command
                      primary={!writes}
                      icon={UserPlus}
                      label="Katılımcı ekle"
                      onClick={() => setAdding(true)}
                    />
                  ) : null}
                  {takesTeams ? (
                    <Command
                      primary={!takesPeople && !writes}
                      icon={Users}
                      label="Takım ekle"
                      onClick={() => setTeam({ entrantId: null })}
                    />
                  ) : null}
                  {arrivalsInLine ? (
                    <Command
                      icon={UserCheck}
                      label="Gelenleri ekle…"
                      onClick={() => askArrivals('checked_in')}
                    />
                  ) : null}
                </>
              ) : null}
              {publishable(current) ? (
                <Command
                  // The one to do now, once it is over and something is left to publish
                  primary={
                    current.status === 'closed' &&
                    (!current.latestResult || current.unpublishedChanges)
                  }
                  icon={Megaphone}
                  label={current.latestResult ? 'Yeniden ilan et…' : 'İlan et…'}
                  onClick={() => setPublishing(true)}
                />
              ) : null}
              {manages
                ? competitionMoves(current.status).map((to) => (
                    <Command
                      key={to}
                      icon={Trophy}
                      label={MOVE_LABELS[to]}
                      onClick={() => void move(to)}
                    />
                  ))
                : null}
              {readsOnly ? (
                <>
                  <Command
                    icon={RefreshCw}
                    label="Yenile"
                    busy={busy}
                    onClick={() => void readAgain()}
                  />
                  <Command icon={History} label={historyLabel} onClick={toggleHistory} />
                  {imports.commands}
                </>
              ) : (
                <CommandMenu
                  busy={busy ? 'Yenileniyor…' : undefined}
                  items={[
                    ...(takesNew && takesPeople
                      ? [
                          arrivalsInLine ? null : (
                            <MenuItem
                              key="arrivals"
                              icon={UserCheck}
                              onClick={() => askArrivals('checked_in')}
                            >
                              Gelenleri ekle…
                            </MenuItem>
                          ),
                          <MenuItem
                            key="everyone"
                            icon={UserPlus}
                            onClick={() => askArrivals('all')}
                          >
                            Kayıtlıların hepsini ekle…
                          </MenuItem>,
                        ]
                      : []),
                    ...(takesNew && takesTeams
                      ? [
                          <MenuItem key="import" icon={ListPlus} onClick={() => setImporting(true)}>
                            Listeden takım ekle…
                          </MenuItem>,
                        ]
                      : []),
                    ...imports.items,
                    <MenuItem key="refresh" icon={RefreshCw} onClick={() => void readAgain()}>
                      Yenile
                    </MenuItem>,
                    <MenuItem key="history" icon={History} onClick={toggleHistory}>
                      {historyLabel}
                    </MenuItem>,
                    ...(manages
                      ? [
                          <MenuItem key="edit" icon={Pencil} onClick={() => setForm('edit')}>
                            Düzenle
                          </MenuItem>,
                        ]
                      : []),
                    ...(editable && stage && knowsQuestions(methods)
                      ? [
                          <MenuItem
                            key="scoring"
                            icon={SlidersHorizontal}
                            onClick={() => setScoring(true)}
                          >
                            Puanlama…
                          </MenuItem>,
                        ]
                      : []),
                    submissions.item,
                    ...stageCommands.items,
                    ...(canManage
                      ? [
                          <MenuItem key="new" icon={Plus} onClick={() => setForm('new')}>
                            Yarışma ekle
                          </MenuItem>,
                          series.open ? (
                            <MenuItem key="new-in-series" icon={Layers} onClick={series.open}>
                              Seriye bağlı yarışma aç…
                            </MenuItem>
                          ) : null,
                        ]
                      : []),
                    ...(copying.offered
                      ? [
                          <MenuItem key="copy" icon={Copy} onClick={copying.ask}>
                            Yarışma kopyala…
                          </MenuItem>,
                        ]
                      : []),
                    ...series.items,
                    ...(manages && current.status !== 'cancelled'
                      ? [
                          <MenuItem key="cancel" icon={Ban} onClick={askCancel}>
                            İptal et…
                          </MenuItem>,
                        ]
                      : []),
                    ...(archives
                      ? [
                          <MenuItem key="archive" icon={Archive} onClick={askArchive}>
                            Arşivle…
                          </MenuItem>,
                        ]
                      : []),
                  ]}
                />
              )}
            </CommandBar>
            <p role="status" className="sr-only">
              {busy ? 'Yenileniyor…' : ''}
            </p>
          </div>

          {stageCommands.bar}
          {boardUnread ? null : (
            <SummaryStrip
              items={[
                { key: 'entrants', label: words.title, value: rows.length },
                { key: 'scored', label: 'Puanlanan', value: scored.length },
                {
                  key: 'top',
                  label: 'En yüksek',
                  value: scored.length ? formatPoints(scored[0].score) : '—',
                  hint: scored.length ? scored[0].displayName : undefined,
                },
              ]}
            />
          )}

          {boardError ? (
            <EmptyState
              kind="failed"
              title={boardError}
              onRetry={() => boardFocus.retry(loadBoard)}
            />
          ) : null}
          {writeError ? (
            <p role="alert" className="text-destructive text-sm">
              {wroteElsewhere ? `${wroteElsewhere} · ${writeError.message}` : writeError.message}
            </p>
          ) : null}

          {submissions.card}
          {rulesUnread ? (
            <ReadFailure
              message={
                !byHand
                  ? coreProblemMessage(strategies.error, 'Puanlama kuralları yüklenemedi')
                  : 'Puanlama kuralları yüklenemedi; geri alınmış puanlar şimdilik geri getirilemez.'
              }
              onRetry={strategies.retry}
            />
          ) : null}
          {stage && byQuestions ? (
            <CompetitionQuestions
              key={`sorular-${here}`}
              competition={current}
              stage={stage}
              strategies={methods}
              questions={questions}
              tasks={tasks}
              ledger={ledger.found}
              editable={editable}
              onScoring={knowsQuestions(methods) ? () => setScoring(true) : undefined}
              onChanged={refresh}
            />
          ) : null}
          {stage && byJudges ? (
            <CompetitionCriteria
              key={`kriterler-${here}`}
              competition={current}
              stage={stage}
              strategies={methods}
              questions={questions}
              ledger={ledger.found}
              judged={scoredByJudges}
              takesNothing={submissions.item !== null}
              editable={editable}
              onScoring={knowsQuestions(methods) ? () => setScoring(true) : undefined}
              onChanged={refresh}
            />
          ) : null}
          {stage && byJudges && manages ? (
            <CompetitionJudges
              key={`juri-${here}`}
              competition={current}
              stage={stage}
              words={words}
              until={judgesUntil}
              onChanged={refresh}
            />
          ) : null}
          {stage && byPredictions && manages ? (
            <AnswerKeyCard
              key={`anahtar-${here}`}
              competition={current}
              stage={stage}
              strategies={methods}
              answerKey={answerKey}
              competes={boardClosed === CLOSED.competes_here}
              editable={editable}
              onScoring={knowsQuestions(methods) ? () => setScoring(true) : undefined}
              onChanged={refresh}
            />
          ) : null}
          {boardClosed ? (
            <ObjectCard title="Sıralama">
              <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
                {byPredictions ? PRIVATE_SCORES_CLOSED : boardClosed}
              </p>
            </ObjectCard>
          ) : null}
          {boardUnread ? null : (
            // Side by side only where a name still has room: the event's own menu is beside them
            <div className="@container">
              <div
                className={cn(
                  'grid gap-4',
                  // The questions take the width of both
                  !byQuestions && !errors && '@2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]',
                )}
              >
                <ObjectCard
                  title="Sıralama"
                  action={
                    editable && byHand && unscoredOf(rows).length ? (
                      <Button
                        className={BUTTON_TEXT}
                        size="sm"
                        variant="outline"
                        onClick={() => setBulkScoring(true)}
                      >
                        Puansızlara puan ver
                      </Button>
                    ) : undefined
                  }
                >
                  <TableVisibilityBar
                    key={`tablo-${current.id}`}
                    competition={current}
                    stage={stages.stage}
                    board={board}
                    reading={rule.stale ? (boardError ? 'failed' : 'again') : null}
                    onSaved={(next) => {
                      replaceCompetition(next);
                      void refresh();
                    }}
                    onRefused={refresh}
                  />
                  {rows.length ? (
                    <DataList
                      // The name takes the room on a phone
                      className="max-sm:[&_[role=row]]:gap-2 max-sm:[&_[role=row]]:px-0"
                      columns={columns}
                      rows={rows}
                      getRowId={(row) => row.entrantId}
                      loading={!board}
                    />
                  ) : board ? (
                    <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                      {entrants.out.length || !stages.first
                        ? 'Sıralamada kimse yok'
                        : `Henüz ${words.title.toLocaleLowerCase('tr-TR')} yok`}
                    </p>
                  ) : (
                    <PageSkeleton variant="list" />
                  )}
                </ObjectCard>
                {errors ? null : (
                  <ObjectCard title="İlk sıradakiler">
                    {leaders.length ? (
                      <BarList
                        highlightTop
                        // Against the first; a score is no share of anything
                        showPercent={false}
                        max={Math.max(...leaders.map((row) => row.value), 1)}
                        items={leaders.map((row) => ({ ...row, value: row.value }))}
                      />
                    ) : (
                      <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                        {flagged
                          ? 'Bayrak bulununca burada görünür'
                          : byQuestions
                            ? 'Gönderim yazılınca burada görünür'
                            : byJudges
                              ? 'Jüri puan verince burada görünür'
                              : byPredictions
                                ? 'Tahmin puanlanınca burada görünür'
                                : 'Puan yazılınca burada görünür'}
                      </p>
                    )}
                  </ObjectCard>
                )}
              </div>
            </div>
          )}

          {board ? (
            <EntrantsOut
              entrants={entrants}
              known={adjustable || !rows.length}
              editable={editable}
              onMove={askMove}
              hiddenNote={hiddenNote}
              teamItem={(one) => (isTeam(one) ? teamMenuItem(one.id, setTeam) : null)}
              hideItem={hideItemOf}
            />
          ) : null}
          {imports.card}
          {withResults ? (
            <CompetitionResults
              key={`sonuc-${current.id}`}
              competition={current}
              canManage={manages}
              onSaved={replaceCompetition}
              onStale={refresh}
            />
          ) : null}
          {withResults ? (
            <CompetitionAwards
              key={`odul-${current.id}`}
              competition={current}
              board={lastId ? lastBoard.found : board}
              canManage={manages}
              certificateRights={certificateRights}
              nameOf={nameOf}
              onChanged={refresh}
            />
          ) : null}
          {knowsStaff(current) ? (
            <CompetitionStaff
              key={`gorevli-${current.id}`}
              competition={current}
              eventDated={eventDated}
              onChanged={refresh}
            />
          ) : null}
          {history ? (
            <div
              ref={historyFocus.place}
              tabIndex={-1}
              className="scroll-mt-28 outline-hidden md:scroll-mt-16"
            >
              <ObjectCard title="Puan geçmişi">
                {entriesError ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
                      {entriesError}
                    </p>
                    <RetryButton onClick={() => historyFocus.retry(loadEntries)} />
                  </div>
                ) : entries === null ? (
                  <PageSkeleton variant="list" />
                ) : entries.length ? (
                  <ul className="divide-border-subtle divide-y">
                    {newestEntries.map((entry) => {
                      const who = nameOf(entry.entrantId);
                      const verdict = isVerdict(entry);
                      const imported = importedNote(entry);
                      // Who left the ranking takes no score
                      const row = back.has(entry.id)
                        ? rows.find((one) => one.entrantId === entry.entrantId)
                        : undefined;
                      return (
                        <li key={entry.id} className="flex items-center gap-3 py-2 text-sm">
                          <span className="min-w-0 flex-1 break-words">
                            <span
                              className={cn(
                                'block',
                                entry.revokedAt
                                  ? 'text-subtle-foreground line-through'
                                  : 'text-foreground',
                              )}
                            >
                              {who}:{' '}
                              {verdict
                                ? verdictText(entry, questions.found ?? [], countsSeconds(stage))
                                : formatPoints(entry.points)}
                            </span>
                            {entry.revokedAt ? (
                              <span className={cn('text-subtle-foreground block', TEXT_SECONDARY)}>
                                Geri alındı{entry.revokeReason ? `: ${entry.revokeReason}` : ''}
                              </span>
                            ) : null}
                            {imported ? (
                              <span className={cn('text-subtle-foreground block', TEXT_SECONDARY)}>
                                {imported}
                              </span>
                            ) : null}
                          </span>
                          {row ? (
                            <Button
                              className={cn('shrink-0', BUTTON_TEXT)}
                              size="sm"
                              variant="outline"
                              aria-label={`${who}, ${formatPoints(entry.points)} puan: geri getir`}
                              onClick={() => askRestore(entry, row)}
                            >
                              Geri getir
                            </Button>
                          ) : null}
                          {entry.revokedAt ? null : (
                            <span className={cn('text-subtle-foreground shrink-0', TEXT_SECONDARY)}>
                              {new Date(entry.recordedAt).toLocaleString('tr-TR', {
                                day: 'numeric',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit',
                                timeZone: 'Europe/Istanbul',
                              })}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Puan yazılmadı</p>
                )}
                <MoreRows
                  left={(entries?.length ?? 0) - historyRows}
                  name="Puan geçmişi"
                  onMore={() => setHistoryRows((shown) => shown + HISTORY_ROWS)}
                />
              </ObjectCard>
            </div>
          ) : null}
          {history ? (
            <CompetitionRecord
              key={`gecmis-${here}`}
              competition={current}
              stageId={stageNamed}
              board={board}
              stale={boardError !== null}
              adjustable={board && !rows.length ? null : adjustable}
              canRevoke={editable}
              nameOf={nameOf}
              seriesNameOf={series.nameOf}
              scoring={{
                strategies: methods,
                questions: questions.found ?? [],
                judged: (id) => isJudged(stages.all.find((one) => one.id === id) ?? stages.stage),
                flagged: (id) => isFlagged(stages.all.find((one) => one.id === id) ?? stages.stage),
              }}
              entrants={entrants.all}
              canReadTickets={manages}
              onArchivedStage={submissions.openArchived}
              onChanged={refresh}
            />
          ) : null}
          {submissions.drawers}

          <AddEntrants
            key={current.id}
            competition={current}
            open={adding}
            canReadTickets={canReadTickets}
            onClose={() => setAdding(false)}
            onLateFailure={(message) => setWriteError({ of: current, message })}
            onAdded={() => {
              notify.success('Katılımcılar eklendi');
              void refresh();
            }}
          />
          {/* Cancelled while it is open, it stays to say why nothing was written */}
          {manages && byHand ? (
            <BulkScoresDrawer
              key={`toplu-puan-${here}`}
              competition={current}
              stageId={stageNamed}
              rows={rows}
              words={words}
              open={bulkScoring}
              onClose={() => setBulkScoring(false)}
              onChanged={refresh}
              onWritten={() =>
                setWriteError((shown) =>
                  shown?.bulk && placeOf(shown.of.id, shown.stageId) === here ? null : shown,
                )
              }
              onLateFailure={(message) =>
                setWriteError({ of: current, stageId: stageNamed, message, bulk: true })
              }
              focusAfter={() => boardFocus.place.current}
            />
          ) : null}
          {editable && stage && knowsQuestions(methods) ? (
            <ScoringDrawer
              key={`puanlama-${here}`}
              competition={current}
              stage={stage}
              strategies={methods}
              questions={questions.found}
              questionsVersion={questionsRead.found?.version}
              ledger={ledger.found}
              judged={scoredByJudges}
              kept={answerKey.found?.key?.locked}
              open={scoring}
              onClose={() => setScoring(false)}
              onSaved={(next) => {
                replaceCompetition(next);
                void refresh();
                void questions.read();
              }}
              onRefused={async () => (await Promise.all([refresh(), questions.read()]))[0]}
            />
          ) : null}
          {editable && stage && byQuestions ? (
            <VerdictDrawer
              key={`gonderim-${here}`}
              competition={current}
              stage={stage}
              method={methodOf(methodsOf(methods), stage)}
              questions={questions.found ?? []}
              ledger={ledger}
              rows={rows}
              words={words}
              nameOf={nameOf}
              target={judging}
              onClose={() => setJudging(null)}
              onChanged={refresh}
              onQuestions={questions.read}
            />
          ) : null}
          {stage && flagged && manages ? (
            <AttemptsDrawer
              key={`denemeler-${here}`}
              competitionId={current.id}
              stageId={stage.id}
              row={trying}
              questions={questions.found ?? []}
              onClose={() => setTrying(null)}
            />
          ) : null}
          {stage && byPredictions && manages ? (
            <PredictionsDrawer
              key={`tahminler-${here}`}
              competition={current}
              stage={stage}
              row={predicting}
              onClose={() => setPredicting(null)}
            />
          ) : null}
          {editable && takesTeams ? (
            <>
              <TeamDrawer
                key={`takim-${current.id}`}
                competition={current}
                target={team}
                entrants={entrants.all}
                canReadTickets={canReadTickets}
                onClose={() => setTeam(null)}
                onChanged={() => Promise.all([refresh(), entrants.read()])}
                onLateFailure={(message) => setWriteError({ of: current, message })}
              />
              <TeamImportDrawer
                key={`liste-${current.id}`}
                competition={current}
                open={importing}
                onClose={() => setImporting(false)}
                onChanged={() => Promise.all([refresh(), entrants.read()])}
                onLateFailure={(message) => setWriteError({ of: current, message })}
              />
            </>
          ) : null}
        </>
      ) : competitions.length === 0 ? null : (
        <CommandBar label="Yarışma komutları">{add}</CommandBar>
      )}
      {canArchive && (archived.length || archivedFailed) ? (
        <section
          ref={archiveFocus.place}
          tabIndex={-1}
          aria-label="Arşivdeki yarışmalar"
          className="space-y-2 outline-hidden"
        >
          {archivedFailed ? (
            <EmptyState
              kind="failed"
              title="Arşivdeki yarışmalar yüklenemedi"
              onRetry={() => archiveFocus.retry(loadArchived)}
            />
          ) : null}
          {archived.length ? (
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-foreground text-sm font-semibold">
                Arşivdeki yarışmalar
                <span className="text-subtle-foreground ml-1 font-normal tabular-nums">
                  {archived.length}
                </span>
              </h3>
              <button
                type="button"
                className="text-skylab-300 text-[13px]/5 hover:underline"
                aria-expanded={archivedOpen}
                onClick={() => setArchivedOpen((open) => !open)}
              >
                {archivedOpen ? 'Gizle' : 'Göster'}
              </button>
            </div>
          ) : null}
          {archivedError ? (
            <p role="alert" className="text-destructive text-sm">
              {archivedError}
            </p>
          ) : null}
          {archivedOpen && archived.length ? (
            <ul className="border-border-subtle divide-border-subtle divide-y rounded-lg border">
              {archived.map((row) => (
                <li key={row.id} className="flex min-h-11 items-center gap-3 px-3 py-2">
                  <span className="text-foreground min-w-0 flex-1 truncate text-sm">
                    {row.name}
                  </span>
                  <StatusChip
                    kind={COMPETITION_STATUS_KIND[row.status]}
                    label={COMPETITION_STATUS_LABELS[row.status]}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setArchivedError(null);
                      void restore(row)
                        .then(() => notify.success(`"${row.name}" geri alındı`))
                        .catch((err) =>
                          setArchivedError(
                            `${row.name}: ${coreProblemMessage(err, 'Yarışma geri alınamadı')}`,
                          ),
                        );
                    }}
                  >
                    <ArchiveRestore aria-hidden />
                    Geri al
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
      {copying.dialog}
      <CompetitionForm
        open={form !== null}
        initial={form === 'edit' ? current : null}
        entrants={
          !teamsOffered
            ? null
            : form !== 'edit' || !current
              ? 'asked'
              : current.status !== 'draft' && current.status !== 'open'
                ? null
                : entrants.all.length
                  ? 'fixed'
                  : 'asked'
        }
        onClose={() => setForm(null)}
        onSave={async (body) => {
          if (form === 'edit' && current) {
            try {
              replaceCompetition(await competitionsApi.update(current.id, body));
            } catch (err) {
              // Started, or given its first entrant, meanwhile
              if (err instanceof ProblemError && err.status === 409) void refresh();
              throw err;
            }
            return;
          }
          const created = await competitionsApi.create(eventId, body);
          setCompetitions((rows) => [...(rows ?? []), created]);
          pick(created.id);
        }}
      />
      {current && editable && (adjustable || adjusting) ? (
        <AdjustmentDrawer
          key={`duzeltme-${here}`}
          competitionId={current.id}
          stageId={stageNamed}
          target={adjusting}
          rows={rows}
          stale={boardError !== null}
          words={words}
          nameOf={nameOf}
          onClose={() => setAdjusting(null)}
          onChanged={refresh}
          focusAfter={(id) => rowOf(id)?.querySelector('button') ?? null}
        />
      ) : null}
      {current && withResults ? (
        <PublishDrawer
          key={`ilan-${current.id}`}
          competition={current}
          open={publishing}
          nameOf={nameOf}
          onClose={() => setPublishing(false)}
          onChanged={refresh}
        />
      ) : null}
      {editable && current?.scorePresets?.length ? (
        <datalist id={presetsId}>
          {current.scorePresets.map((points) => (
            <option key={points} value={pointsText(points)} />
          ))}
        </datalist>
      ) : null}
      {stageCommands.drawers}
      {imports.drawer}
      {series.drawers}
      {confirmDialog}
    </div>
  );
}
