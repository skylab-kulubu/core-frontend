'use client';

import { Button, FilterPills, cn, useToast } from '@skylab-kulubu/skylcn-ui';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { TextArea } from '@/components/chrome/TextArea';
import { useRetryFocus } from '@/components/chrome/use-retry-focus';
import { stageName } from '@/lib/api/competition-stages';
import { ProblemError } from '@/lib/api/core';
import {
  COMPETITION_STATUS_LABELS,
  competitionsApi,
  entrantWords,
  formatChange,
  formatPoints,
  isTeam,
  parsePoints,
  pointsProblem,
  rawScoreOf,
  tiedWith,
  type Adjustment,
  type AdjustmentInput,
  type Competition,
  type CompetitionEvent,
  type CompetitionStatus,
  type Entrant,
  type EntrantCandidate,
  type EntrantWords,
  type Leaderboard,
  type LeaderboardRow,
  type ScoreParts,
} from '@/lib/api/competitions';
import { isScoringField, scoringLines, when, type ScoringWords } from '@/lib/competition-scoring';
import { SUBMISSION_FIELD_LABELS, closeChange, decidedText } from '@/lib/competition-submissions';
import { coreProblemMessage } from '@/lib/core-problems';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

type NameOf = (entrantId: string) => string;

const REASON_REQUIRED = 'Neden gerekli.';
const REASON_MAX = 1000;

/**
 * Under a reason: it stays with the record, so it holds nothing about a person's health, nor the
 * name it was given to hide.
 */
export function ReasonNote({ id, nameless = false }: { id: string; nameless?: boolean }) {
  return (
    <p id={id} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
      {nameless ? 'Kişi adı ya da sağlık bilgisi yazma.' : 'Sağlık bilgisi yazma.'} Neden geçmişte
      kalır, silinmez.
    </p>
  );
}

/** core's reason for a refused correction, with the codes the panel can say better. */
function adjustmentProblem(err: unknown, fallback: string, team = false): string {
  if (err instanceof ProblemError) {
    switch (err.code) {
      case 'idempotency_conflict':
        return 'Bu istek daha önce başka içerikle gönderilmiş; listeyi denetleyip yeniden dene.';
      case 'entrant_status':
        return `Bu ${team ? 'takım' : 'kişi'} yarışmadan çekilmiş ya da diskalifiye; düzeltme yazılamaz.`;
      case 'tie_changed':
        return 'Eşit olanlar bu arada değişti; yeni listeyi denetleyip yeniden dene.';
      case 'not_tied':
        return 'Artık kimseyle eşit değil; karar yazılmadı.';
      case 'own_entrant':
        return `Kendi ${team ? 'takımının sonucunu' : 'sonucunu'} düzeltemezsin; başka bir yönetici düzeltir.`;
      case 'competition_conflict':
        return 'Bu düzeltme bu arada geri alınmış; liste yenilendi.';
      case 'invalid_points':
        return POINTS_REQUIRED;
    }
  }
  return coreProblemMessage(err, fallback);
}

const POINTS_REQUIRED = 'Puan sıfırdan büyük, en çok üç ondalıklı bir sayı olmalı.';

/** The names of a competition's entrants, those who left its ranking too. */
export const namesOf =
  (entrants: Entrant[], rows: LeaderboardRow[]): NameOf =>
  (id) =>
    rows.find((row) => row.entrantId === id)?.displayName ??
    entrants.find((entrant) => entrant.id === id)?.displayName ??
    'Katılımcı';

export type Read<T> = {
  found: T | null;
  error: unknown;
  /** `found` is core's latest answer: not one kept while it is read again, or could not be. */
  fresh: boolean;
  read: () => Promise<void>;
  /** "Tekrar dene": the button goes away, so the keyboard goes on from `place`. */
  retry: () => void;
  place: RefObject<HTMLDivElement | null>;
};

/**
 * A read shown on the page: anew whenever `turn` or `also` changes, an older answer that comes
 * late left out.
 */
export function useRead<T>(
  load: () => Promise<T>,
  active: boolean,
  turn: unknown,
  also?: unknown,
): Read<T> {
  const [found, setFound] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [fresh, setFresh] = useState(false);
  const latest = useRef(0);
  // What is on the page now: a write that ends after it changed reads nothing for it
  const wanted = useRef(load);
  useEffect(() => {
    wanted.current = load;
  }, [load]);
  const read = useCallback(async () => {
    if (wanted.current !== load) return;
    const mine = ++latest.current;
    setFresh(false);
    try {
      const answer = await load();
      if (mine !== latest.current) return;
      setFound(answer);
      setFresh(true);
      setError(null);
    } catch (err) {
      if (mine === latest.current) setError(err);
    }
  }, [load]);
  useEffect(() => {
    if (!active) return;
    void read();
    return () => {
      latest.current += 1;
    };
  }, [active, read, turn, also]);
  const { place, retry } = useRetryFocus();
  return { found, error, fresh, read, retry: () => retry(read), place };
}

/**
 * `useRead` for a page that goes from one thing to another: what was read of the one before, or
 * could not be, is not shown for this one.
 */
export function useReadOf<T>(
  of: string | null | undefined,
  load: () => Promise<T>,
  active: boolean,
  turn: unknown,
): Read<T> {
  const tagged = useCallback(async () => {
    try {
      return { of, answer: await load() };
    } catch (why) {
      throw { of, why };
    }
  }, [of, load]);
  const { found, error, ...rest } = useRead(tagged, active, turn);
  const failed = error as { of: typeof of; why: unknown } | null;
  return {
    ...rest,
    found: found?.of === of ? (found?.answer ?? null) : null,
    error: failed?.of === of ? (failed?.why ?? null) : null,
  };
}

/** Those of the one Stage with `stageId`. */
function useAdjustments(
  competitionId: string,
  stageId: string | undefined,
  active: boolean,
  turn: unknown,
) {
  const load = useCallback(async () => {
    const all = await competitionsApi.adjustments(competitionId);
    return stageId ? all.filter((one) => one.stageId === stageId) : all;
  }, [competitionId, stageId]);
  return useRead<Adjustment[]>(load, active, turn);
}

/** A list that could not be read. */
export function ReadFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
        {message}
      </p>
      <Button className={BUTTON_TEXT} size="sm" variant="outline" onClick={onRetry}>
        Tekrar dene
      </Button>
    </div>
  );
}

/** Under a score: what penalties and bonuses do to it. Nothing without any. */
export function ScoreAdjustment({
  row,
  id,
  editable = false,
}: {
  row: ScoreParts;
  id?: string;
  /** The cell shows the raw score, so this says the total; else the other way round. */
  editable?: boolean;
}) {
  if (row.adjustments === undefined) return null;
  const change = formatChange(row.adjustments);
  return (
    <span
      id={id}
      className="text-secondary-foreground text-right text-xs/4 whitespace-normal tabular-nums"
    >
      {row.score === null ? (
        <>
          <span className="sr-only">Düzeltme </span>
          {change} · puan yazılınca
        </>
      ) : editable ? (
        <>
          <span className="sr-only">Düzeltme </span>
          {change} · toplam {formatPoints(row.score)}
        </>
      ) : (
        <>
          ham {formatPoints(rawScoreOf(row))} · <span className="sr-only">düzeltme </span>
          {change}
        </>
      )}
    </span>
  );
}

function adjustmentLabel(row: Adjustment, nameOf: NameOf): string {
  if (row.kind === 'penalty') return `Ceza ${formatChange(-(row.points ?? 0))}`;
  if (row.kind === 'bonus') return `Ek puan ${formatChange(row.points ?? 0)}`;
  if (row.kind === 'hint') return `İpucu ${formatChange(-(row.points ?? 0))}`;
  const over = (row.aheadOf ?? []).map(nameOf).join(', ');
  return over ? `Eşitlik kararı, önüne geçtiği: ${over}` : 'Eşitlik kararı';
}

const betweenOf = (one: Adjustment) => [one.entrantId, ...(one.aheadOf ?? [])];

/** Why a tie decision that nobody took back no longer counts; null of any other correction. */
function lapsedText(
  one: Adjustment,
  all: Adjustment[],
  rows: LeaderboardRow[] | null,
): string | null {
  if (!one.lapsed || one.revokedAt) return null;
  const between = betweenOf(one);
  if (rows?.some((row) => row.tieReopened && between.includes(row.entrantId))) {
    return 'Karar düştü: aynı puana yeni yarışmacı geldi';
  }
  // Oldest first. The ranking may be older than this list: only a later decision that counts
  // between the same ones says that this one was replaced
  const replaced = all
    .slice(all.indexOf(one) + 1)
    .some(
      (later) =>
        later.kind === 'tiebreak' &&
        !later.revokedAt &&
        !later.lapsed &&
        betweenOf(later).filter((id) => between.includes(id)).length > 1,
    );
  return replaced ? 'Karar düştü: yerine yeni karar yazıldı' : 'Karar düştü';
}

function AdjustmentList({
  items,
  all,
  rows,
  nameOf,
  named,
  onRevoke,
}: {
  items: Adjustment[];
  /** Every correction of the competition, oldest first: another's may have replaced one of these. */
  all: Adjustment[];
  /** The ranking: whether the tie of a lapsed decision is open again. Null when it was not read. */
  rows: LeaderboardRow[] | null;
  nameOf: NameOf;
  /** Says whose each is: not in a list of one person's. */
  named: boolean;
  /** Left out for who may only read. */
  onRevoke?: (row: Adjustment) => void;
}) {
  return (
    <ul className="divide-border-subtle divide-y">
      {[...items].reverse().map((row) => {
        const label = adjustmentLabel(row, nameOf);
        const who = nameOf(row.entrantId);
        const lapsed = lapsedText(row, all, rows);
        return (
          <li key={row.id} className="flex items-center gap-3 py-2 text-sm">
            <div className="min-w-0 flex-1 break-words">
              <p className={row.revokedAt || lapsed ? 'text-subtle-foreground' : 'text-foreground'}>
                <span className={cn(row.revokedAt && 'line-through')}>
                  {named ? `${who}: ${label}` : label}
                </span>
              </p>
              <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                {row.reason} · {when(row.recordedAt)}
              </p>
              {lapsed ? <p className={cn('text-warning', TEXT_SECONDARY)}>{lapsed}</p> : null}
              {row.revokedAt ? (
                <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                  Geri alındı{row.revokeReason ? `: ${row.revokeReason}` : ''}
                </p>
              ) : null}
            </div>
            {onRevoke && !row.revokedAt ? (
              <Button
                className={cn('shrink-0', BUTTON_TEXT)}
                size="sm"
                variant="outline"
                aria-label={`${who}: ${label}, geri al`}
                onClick={() => onRevoke(row)}
              >
                Geri al
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Asks why, then takes a correction back; render the dialog where the list is. */
function useRevokeAdjustment({
  competitionId,
  nameOf,
  onDone,
  list,
}: {
  competitionId: string;
  nameOf: NameOf;
  onDone: () => Promise<unknown>;
  /** The row's button goes away with it: the keyboard goes on from its list. */
  list: RefObject<HTMLDivElement | null>;
}): [(row: Adjustment) => void, ReactNode] {
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const reason = useRef('');
  const ask = (row: Adjustment) => {
    reason.current = '';
    const who = nameOf(row.entrantId);
    const what = {
      penalty: 'ceza',
      bonus: 'ek puan',
      hint: 'ipucu bedeli',
      tiebreak: 'eşitlik kararı',
    }[row.kind];
    confirm({
      title: `${who}: ${adjustmentLabel(row, nameOf)} geri alınsın mı?`,
      description: 'Sıralama yeniden hesaplanır; satır geçmişte nedeniyle kalır.',
      content: (
        <label className="block space-y-1">
          <FieldLabel>Neden</FieldLabel>
          <Field
            autoFocus
            maxLength={REASON_MAX}
            onChange={(change) => {
              reason.current = change.target.value;
            }}
          />
        </label>
      ),
      actionLabel: 'Geri al',
      focusAfter: () => list.current,
      failure: (err) =>
        err instanceof Error && err.message === REASON_REQUIRED
          ? REASON_REQUIRED
          : adjustmentProblem(err, 'Düzeltme geri alınamadı'),
      onConfirm: async () => {
        const why = reason.current.trim();
        if (!why) throw new Error(REASON_REQUIRED);
        try {
          await competitionsApi.revokeAdjustment(competitionId, row.id, why);
        } finally {
          await onDone();
        }
        notify.success(`${who}: ${what} geri alındı`);
      },
    });
  };
  return [ask, dialog];
}

/** Whose result is being corrected, and how: with points, or by deciding a tie. */
export type AdjustTarget = { of: 'points' | 'tie'; entrantId: string };

/**
 * Writes a penalty, a bonus or a tiebreak of one entrant, above the corrections they already
 * have. A correction sent again because its answer was lost goes with the same key, so core
 * writes it once.
 */
export function AdjustmentDrawer({
  competitionId,
  stageId,
  target,
  rows,
  stale,
  words = entrantWords('individual'),
  nameOf,
  onClose,
  onChanged,
  focusAfter,
}: {
  competitionId: string;
  /** The Stage on screen, where there are several. */
  stageId?: string;
  /** Null: closed. */
  target: AdjustTarget | null;
  rows: LeaderboardRow[];
  /** The ranking's last read failed: `rows` are older than the corrections. */
  stale: boolean;
  /** What its entrants are called. */
  words?: EntrantWords;
  nameOf: NameOf;
  onClose: () => void;
  /** Reads the ranking again. */
  onChanged: () => Promise<unknown>;
  /** Where the keyboard goes from a written tie decision: the button that asked for it goes. */
  focusAfter?: (entrantId: string) => HTMLElement | null;
}) {
  const notify = useNotify();
  const { add } = useToast();
  // What the drawer was opened for stays in it while it closes
  const [shown, setShown] = useState<AdjustTarget | null>(target);
  const [kind, setKind] = useState<'penalty' | 'bonus'>('penalty');
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [aheadOf, setAheadOf] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // A second press in the same moment, before the button shows as disabled
  const sending = useRef(false);
  // One opening of the drawer: an answer that comes after it changes nothing in the next one
  const opening = useRef(0);
  // Each content's key while the drawer is open: a new opening shows what was written before
  const keys = useRef(new Map<string, string>());
  const decided = useRef<string | null>(null);
  const outcomeId = useId();
  const noteId = useId();
  useEffect(() => {
    keys.current.clear();
    if (target) decided.current = null;
    return () => {
      opening.current += 1;
    };
  }, [target]);
  if (target && target !== shown) {
    setShown(target);
    setKind('penalty');
    setPoints('');
    setReason('');
    setError(null);
    const row = rows.find((one) => one.entrantId === target.entrantId);
    setAheadOf(row ? tiedWith(rows, row).map((one) => one.entrantId) : []);
  }
  const {
    found,
    error: unread,
    fresh,
    read,
    retry,
    place,
  } = useAdjustments(competitionId, stageId, target !== null, rows);
  const onDone = async () => {
    await onChanged();
    await read();
  };
  const [askRevoke, revokeDialog] = useRevokeAdjustment({
    competitionId,
    nameOf,
    onDone,
    list: place,
  });

  const tie = shown?.of === 'tie';
  const entrantId = shown?.entrantId ?? '';
  const row = rows.find((one) => one.entrantId === entrantId);
  const own = found?.filter((one) => one.entrantId === entrantId) ?? null;
  const amount = parsePoints(points);
  const change = amount !== null && amount > 0 ? (kind === 'penalty' ? -amount : amount) : null;

  async function send() {
    if (sending.current || !fresh) return;
    if (!tie && change === null) {
      setError(points.trim() && amount === null ? pointsProblem(points) : POINTS_REQUIRED);
      return;
    }
    if (!reason.trim()) {
      setError(REASON_REQUIRED);
      return;
    }
    const body: AdjustmentInput = {
      entrantId,
      ...(stageId ? { stageId } : {}),
      ...(tie
        ? { kind: 'tiebreak' as const, aheadOf }
        : { kind, points: Math.abs(change as number) }),
      reason: reason.trim(),
    };
    // One key for one content: a changed amount or a changed tie is another correction
    const content = JSON.stringify(body);
    const key = keys.current.get(content) ?? crypto.randomUUID();
    keys.current.set(content, key);
    const turn = opening.current;
    const here = () => turn === opening.current;
    const who = nameOf(entrantId);
    sending.current = true;
    setSaving(true);
    setError(null);
    try {
      await competitionsApi.adjust(competitionId, body, key);
      keys.current.delete(content);
      const what = tie
        ? 'eşitlik kararı yazıldı'
        : `${kind === 'penalty' ? 'ceza' : 'ek puan'} ${formatChange(change as number)}`;
      notify.success(`${who}: ${what}`);
      if (here()) {
        if (tie) decided.current = entrantId;
        onClose();
      }
      void onChanged();
    } catch (err) {
      const code = err instanceof ProblemError ? err.code : undefined;
      if (code === 'idempotency_conflict') keys.current.delete(content);
      // The lists first, then why: the answer may have been lost after core wrote it
      await onDone();
      const why = adjustmentProblem(err, 'Düzeltme yazılamadı', row !== undefined && isTeam(row));
      if (!here()) {
        // The drawer was left before the answer: a toast is the only place for it
        add({
          title: `${who}: düzeltme yazılamadı`,
          description: why,
          type: 'error',
          priority: 'high',
        });
        return;
      }
      if (code === 'tie_changed') {
        const now = (err as ProblemError).fields.aheadOf;
        setAheadOf(Array.isArray(now) ? now.map(String) : []);
      }
      if (code === 'not_tied') setAheadOf([]);
      setError(why);
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  const name = nameOf(entrantId);
  return (
    <Drawer
      open={target !== null}
      onClose={onClose}
      title={tie ? `${name}: eşitlik kararı` : `${name}: ceza ya da ek puan`}
      dirty={!saving && Boolean(points.trim() || reason.trim())}
      finalFocus={() => (decided.current ? (focusAfter?.(decided.current) ?? null) : null)}
    >
      <section
        ref={place}
        tabIndex={-1}
        aria-label="Yazılmış düzeltmeler"
        className="space-y-1 outline-hidden"
      >
        <h3 className="text-foreground text-sm font-semibold">Yazılmış düzeltmeler</h3>
        {unread ? (
          <ReadFailure
            message={coreProblemMessage(unread, 'Düzeltmeler yüklenemedi')}
            onRetry={retry}
          />
        ) : null}
        {own === null ? (
          unread ? null : (
            <PageSkeleton variant="list" />
          )
        ) : own.length ? (
          <AdjustmentList
            items={own}
            all={found ?? []}
            rows={stale ? null : rows}
            nameOf={nameOf}
            named={false}
            onRevoke={askRevoke}
          />
        ) : (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Yok</p>
        )}
      </section>
      <form
        className="space-y-3"
        noValidate
        onSubmit={(submit: FormEvent) => {
          submit.preventDefault();
          void send();
        }}
      >
        {tie ? (
          <TieList ids={aheadOf} name={name} nameOf={nameOf} words={words} />
        ) : (
          <>
            <FilterPills
              aria-label="Tür"
              value={kind}
              onValueChange={(value) => setKind(value as 'penalty' | 'bonus')}
              options={[
                { value: 'penalty', label: 'Ceza' },
                { value: 'bonus', label: 'Ek puan' },
              ]}
            />
            {/* The box is not full width: in a block it would stand beside its label */}
            <label className="flex flex-col items-start gap-1">
              <FieldLabel>Puan</FieldLabel>
              <Field
                inputMode="decimal"
                aria-describedby={outcomeId}
                value={points}
                onChange={(typed) => setPoints(typed.target.value)}
                className="w-32 tabular-nums"
              />
            </label>
            <p
              id={outcomeId}
              className={cn('text-secondary-foreground tabular-nums', TEXT_SECONDARY)}
            >
              {row ? <Outcome row={row} change={change} /> : null}
            </p>
          </>
        )}
        <div className="space-y-1">
          <label className="block space-y-1">
            <FieldLabel>Neden</FieldLabel>
            <TextArea
              rows={3}
              maxLength={REASON_MAX}
              aria-describedby={noteId}
              value={reason}
              onChange={(typed) => setReason(typed.target.value)}
            />
          </label>
          <ReasonNote id={noteId} />
        </div>
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        <SaveButton focusableWhenDisabled disabled={saving || !fresh || (tie && !aheadOf.length)}>
          {saving
            ? 'Yazılıyor…'
            : tie
              ? 'Kararı yaz'
              : kind === 'penalty'
                ? 'Cezayı yaz'
                : 'Ek puanı yaz'}
        </SaveButton>
      </form>
      {revokeDialog}
    </Drawer>
  );
}

/** What the correction being typed does to the total. */
function Outcome({ row, change }: { row: LeaderboardRow; change: number | null }) {
  if (row.score === null) return <>Puanı yok; düzeltme, puanı yazılınca sayılır.</>;
  const raw = rawScoreOf(row);
  const now =
    row.adjustments === undefined
      ? `Toplam ${formatPoints(row.score)}`
      : `Ham puan ${formatPoints(raw)}, düzeltme ${formatChange(row.adjustments)}, toplam ${formatPoints(row.score)}`;
  return <>{change === null ? now : `${now} → ${formatPoints(row.score + change)}`}</>;
}

/** Whom the winner of a tie gets ahead of, seen before the decision is written. */
function TieList({
  ids,
  name,
  nameOf,
  words,
}: {
  ids: string[];
  name: string;
  nameOf: NameOf;
  words: EntrantWords;
}) {
  if (!ids.length) {
    return (
      <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
        {name} kimseyle eşit değil; karar yazılmaz.
      </p>
    );
  }
  return (
    <div className="space-y-1">
      <p className="text-foreground text-sm">
        {name} şu {ids.length} {words.of} önüne geçer; puanlar değişmez:
      </p>
      <ul aria-label={`Önüne geçeceği ${words.many}`} className="list-disc pl-5 text-sm">
        {ids.map((id) => (
          <li key={id}>{nameOf(id)}</li>
        ))}
      </ul>
    </div>
  );
}

const ENTRANT_CHANGE: Record<string, string> = {
  withdrawn: 'yarışmadan çekildi',
  disqualified: 'diskalifiye edildi',
  active: 'yeniden yarışmada',
};
const FIELD_LABELS: Record<string, string> = {
  name: 'ad',
  description: 'açıklama',
  publicResults: 'herkese açık ayarı',
  entrantMode: 'katılım biçimi',
  teamMin: 'en az üye',
  teamMax: 'en çok üye',
  composite: 'birleşik sonuç kuralı',
  ...SUBMISSION_FIELD_LABELS,
};

const AWARD_FIELD_LABELS: Record<string, string> = {
  title: 'ad',
  rankFrom: 'ilk derece',
  rankTo: 'son derece',
  position: 'sıra',
};
const AWARD_CHANGE: Record<string, string> = {
  award_created: 'Ödül eklendi',
  award_updated: 'Ödül düzenlendi',
  award_deleted: 'Ödül silindi',
  award_archived: 'Ödül arşivlendi',
  award_restored: 'Ödül arşivden geri alındı',
};

/** What a change of the competition was; a kind this panel does not know says no more than that. */
function eventText(
  { kind, data, personName }: CompetitionEvent,
  nameOf: NameOf,
  seriesNameOf: (id: unknown) => string | undefined,
  memberNameOf: (ticketId: unknown) => string | undefined,
  scoring: ScoringWords,
): string {
  switch (kind) {
    case 'created':
      return 'Yarışma oluşturuldu';
    case 'copied_from':
      return 'Yarışma, etkinlik kopyalanırken oluştu';
    case 'updated': {
      const all = Array.isArray(data.fields) ? data.fields.map(String) : [];
      const close = closeChange(data);
      // Every setting is new then
      if (close?.first) return close.text;
      const fields = all
        .filter((field) => !close || field !== 'submissions.closesAt')
        .map((field) => FIELD_LABELS[field])
        .filter(Boolean);
      const lines = [
        ...(fields.length ? [`Düzenlendi: ${fields.join(', ')}`] : []),
        ...(close ? [close.text] : []),
        ...(all.some(isScoringField) ? scoringLines(data, scoring) : []),
      ];
      return lines.join('\n') || 'Düzenlendi';
    }
    case 'status': {
      const label = (value: unknown) =>
        COMPETITION_STATUS_LABELS[value as CompetitionStatus] ?? String(value ?? '');
      const change = `Durum: ${label(data.from)} → ${label(data.to)}`;
      return data.withEvent === true ? `${change} (etkinlikle birlikte)` : change;
    }
    case 'archived':
      return 'Arşivlendi';
    case 'restored':
      return 'Arşivden geri alındı';
    case 'entrant_status':
      return `${nameOf(String(data.entrantId))}: ${ENTRANT_CHANGE[String(data.to)] ?? 'durumu değişti'}`;
    case 'published':
      return `Sonuç ilan edildi (sürüm ${String(data.version)})`;
    case 'member_joined':
    case 'member_left': {
      const who = memberNameOf(data.ticketId) ?? 'bir üye';
      return `${nameOf(String(data.entrantId))}: ${who} ${kind === 'member_joined' ? 'takıma girdi' : 'takımdan çıktı'}`;
    }
    case 'entrant_renamed':
      return `${nameOf(String(data.entrantId))}: takımın adı değişti`;
    case 'name_hidden': {
      const team = nameOf(String(data.entrantId));
      const who = data.ticketId ? memberNameOf(data.ticketId) : undefined;
      return data.ticketId && !who
        ? `${team}: bir üyenin adı ilan edilen sonuçta gizlendi`
        : `${[team, who].filter(Boolean).join(', ')}: adı ilan edilen sonuçta gizlendi`;
    }
    case 'series_attached':
    case 'series_detached': {
      const series = seriesNameOf(data.seriesId);
      const into = kind === 'series_attached';
      if (!series) return into ? 'Bir seriye bağlandı' : 'Seriden ayrıldı';
      return into ? `"${series}" serisine bağlandı` : `"${series}" serisinden ayrıldı`;
    }
    case 'staff_granted':
      return `${personName ?? 'Bir kişi'} görevli oldu`;
    case 'staff_revoked':
      return `${personName ?? 'Bir kişi'} görevden alındı`;
    case 'judge_assigned':
      return `${personName ?? 'Bir kişi'} jüriye eklendi`;
    case 'judge_revoked':
      return `${personName ?? 'Bir jüri'} jüriden alındı`;
    case 'judge_scores_excluded':
      return `${personName ?? 'Bir jüri'}: jüri puanları sayılmıyor`;
    case 'judge_scores_restored':
      return `${personName ?? 'Bir jüri'}: jüri puanları yeniden sayılıyor`;
    case 'judge_recused':
      return `${nameOf(String(data.entrantId))}: jüri puanlamaktan çekildi`;
    case 'judge_rescored':
      return `${nameOf(String(data.entrantId))}: jüri verdiği puanı değiştirdi`;
    case 'award_created':
    case 'award_updated':
    case 'award_deleted':
    case 'award_archived':
    case 'award_restored': {
      const fields = Array.isArray(data.fields)
        ? data.fields.map((field) => AWARD_FIELD_LABELS[String(field)]).filter(Boolean)
        : [];
      return `${AWARD_CHANGE[kind]}: ${String(data.award)}${fields.length ? ` (${fields.join(', ')})` : ''}`;
    }
    case 'award_given':
    case 'award_taken':
      return `${nameOf(String(data.entrantId))}: "${String(data.award)}" ödülü ${kind === 'award_given' ? 'verildi' : 'geri alındı'}`;
    case 'results_imported':
      return `Dış sonuç içe aktarıldı (${Number(data.rows ?? 0).toLocaleString('tr-TR')} satır)`;
    case 'import_reverted':
      return `İçe aktarma geri alındı (${Number(data.rows ?? 0).toLocaleString('tr-TR')} satır)`;
    case 'stage_added':
      return `"${String(data.stage)}" aşaması eklendi`;
    case 'stage_archived':
      return `"${String(data.stage)}" aşaması arşivlendi`;
    case 'stage_advanced':
      return `${Number(data.entrants ?? 0).toLocaleString('tr-TR')} yarışmacı sonraki aşamaya geçti`;
    case 'advancement_revoked':
      return `${Number(data.entrants ?? 0).toLocaleString('tr-TR')} yarışmacının sonraki aşamaya geçişi geri alındı`;
    case 'submission_sent':
      return `${nameOf(String(data.entrantId))}: ${String(data.version)}. sürümü yönetici gönderdi`;
    case 'submission_status':
      return `${nameOf(String(data.entrantId))}: ${decidedText(data.version, data.to)}`;
    case 'submission_removed':
      return `${nameOf(String(data.entrantId))}: ${String(data.version)}. sürümün içeriği kaldırıldı`;
    case 'emails_exported':
      return `Sıralama e-postalarla indirildi (${Number(data.rows ?? 0).toLocaleString('tr-TR')} adres)`;
    default:
      return 'Yarışmada değişiklik';
  }
}

/**
 * Which Stage a change was of, said before it; nothing where there was never more than one, nor of
 * a Stage's own coming and going, which name it.
 */
function stageNamesOf({ stages }: Competition, events: CompetitionEvent[]) {
  const names = new Map(stages.map((stage) => [stage.id, stageName(stages, stage)]));
  // Archived ones are in the history alone
  for (const { data } of events)
    if (typeof data.stage === 'string' && data.stage && !names.has(String(data.stageId)))
      names.set(String(data.stageId), data.stage);
  return ({ kind, data }: CompetitionEvent) =>
    names.size < 2 || kind === 'stage_added' || kind === 'stage_archived'
      ? undefined
      : names.get(String(data.stageId));
}

/**
 * The rest of a competition's record, below its score history: the corrections (penalties,
 * bonuses, tiebreaks) and who changed the competition itself. What an older core does not keep
 * is left out.
 */
export function CompetitionRecord({
  competition,
  stageId,
  board,
  stale,
  adjustable,
  canRevoke,
  nameOf,
  seriesNameOf = () => undefined,
  scoring = { strategies: [], questions: [] },
  entrants = [],
  canReadTickets = false,
  onArchivedStage,
  onChanged,
}: {
  competition: Competition;
  /** The Stage on screen, where there are several: the corrections are its own. */
  stageId?: string;
  board: Leaderboard | null;
  /** Its last read failed: `board` is older than the corrections. */
  stale: boolean;
  /** Whether core keeps corrections; null when the ranking is empty, so cannot tell. */
  adjustable: boolean | null;
  canRevoke: boolean;
  nameOf: NameOf;
  /** The name of a Series the reader may read. */
  seriesNameOf?: (id: unknown) => string | undefined;
  /** What a change of the scoring is said with. */
  scoring?: ScoringWords;
  /** Whose members are named where the history says who joined or left. */
  entrants?: Entrant[];
  /** Whether the reader adds entrants, so may read the names of the event's registrations. */
  canReadTickets?: boolean;
  /** Opens what was handed in for a Stage that was taken out. */
  onArchivedStage?: (stage: { id: string; name: string }) => void;
  onChanged: () => Promise<unknown>;
}) {
  const id = competition.id;
  const adjustments = useAdjustments(id, stageId, adjustable !== false, board);
  const loadHistory = useCallback(() => competitionsApi.history(id), [id]);
  const history = useRead<CompetitionEvent[]>(loadHistory, true, competition, board);
  const members = new Map(
    entrants.flatMap((one) => one.members.map((who) => [who.ticketId, who.displayName] as const)),
  );
  // Who left a team is in none now: their name is on their registration
  const strangers = history.found?.some(
    ({ data }) => typeof data.ticketId === 'string' && !members.has(data.ticketId),
  );
  const loadPeople = useCallback(() => competitionsApi.candidates(id), [id]);
  const people = useRead<EntrantCandidate[]>(loadPeople, canReadTickets && strangers === true, id);
  const memberNameOf = (ticketId: unknown) =>
    members.get(String(ticketId)) ??
    people.found?.find((one) => one.ticketId === ticketId)?.displayName;
  const [askRevoke, revokeDialog] = useRevokeAdjustment({
    competitionId: id,
    nameOf,
    onDone: async () => {
      await onChanged();
      await adjustments.read();
    },
    list: adjustments.place,
  });
  const stageOfEvent = stageNamesOf(competition, history.found ?? []);
  const missing = (err: unknown) => err instanceof ProblemError && err.status === 404;
  const without = missing(history.error);
  // Everyone may have left the ranking: theirs still show, and nothing over a core without them
  const corrected =
    adjustable ??
    (adjustments.error ? !missing(adjustments.error) : Boolean(adjustments.found?.length));

  return (
    <>
      {corrected ? (
        <div ref={adjustments.place} tabIndex={-1} className="outline-hidden">
          <ObjectCard title="Ceza, ek puan ve eşitlik kararları">
            {adjustments.error ? (
              <ReadFailure
                message={coreProblemMessage(adjustments.error, 'Düzeltmeler yüklenemedi')}
                onRetry={adjustments.retry}
              />
            ) : adjustments.found === null ? (
              <PageSkeleton variant="list" />
            ) : adjustments.found.length ? (
              <AdjustmentList
                items={adjustments.found}
                all={adjustments.found}
                rows={stale ? null : (board?.rows ?? null)}
                nameOf={nameOf}
                named
                onRevoke={canRevoke ? askRevoke : undefined}
              />
            ) : (
              <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Yazılmadı</p>
            )}
          </ObjectCard>
        </div>
      ) : null}
      {without ? null : (
        <div ref={history.place} tabIndex={-1} className="outline-hidden">
          <ObjectCard title="Yarışma geçmişi">
            {history.error ? (
              <ReadFailure
                message={coreProblemMessage(history.error, 'Yarışma geçmişi yüklenemedi')}
                onRetry={history.retry}
              />
            ) : history.found === null ? (
              <PageSkeleton variant="list" />
            ) : history.found.length ? (
              <ul className="divide-border-subtle divide-y">
                {history.found.map((event) => (
                  <li key={event.id} className="py-2 text-sm break-words">
                    <p className="text-foreground whitespace-pre-line">
                      {[
                        stageOfEvent(event),
                        eventText(event, nameOf, seriesNameOf, memberNameOf, scoring),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {typeof event.data.reason === 'string' && event.data.reason ? (
                      <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
                        Neden: {event.data.reason}
                      </p>
                    ) : null}
                    <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                      {event.actorName} · {when(event.at)}
                    </p>
                    {onArchivedStage && event.kind === 'stage_archived' ? (
                      <Button
                        className={cn('mt-1', BUTTON_TEXT)}
                        size="sm"
                        variant="outline"
                        aria-label={`${String(event.data.stage)}: teslimler`}
                        onClick={() =>
                          onArchivedStage({
                            id: String(event.data.stageId),
                            name: String(event.data.stage),
                          })
                        }
                      >
                        Teslimler
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Kayıt yok</p>
            )}
          </ObjectCard>
        </div>
      )}
      {revokeDialog}
    </>
  );
}
