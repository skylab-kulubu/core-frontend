'use client';

import { Button, cn } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useId, useRef, useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { unanswered } from '@/components/scheduling/CompetitionScoring';
import { ProblemError } from '@/lib/api/core';
import {
  SCORES_MAX,
  competitionsApi,
  formatPoints,
  isTeam,
  parsePoints,
  pointsProblem,
  pointsText,
  rawScoreOf,
  type Competition,
  type EntrantWords,
  type LeaderboardRow,
  type ScoreRefusal,
} from '@/lib/api/competitions';
import { coreProblemMessage } from '@/lib/core-problems';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** Who has no score yet, penalties and bonuses aside. */
export const unscoredOf = (rows: LeaderboardRow[]) =>
  rows.filter((row) => row.entryId === null && rawScoreOf(row) === null);

/** What to say of a 404: the Competition is archived, or an older core has no such route. */
export const NO_ROUTE = {
  404: 'Yarışma arşivlenmiş ya da bu işlem henüz sunucuda yok; sayfayı yenile.',
};

const LIMIT_NOTE = `Bir seferde en çok ${SCORES_MAX}`;

/** Why core took no score for one of them. */
function refusalText({ code, current }: ScoreRefusal, row: LeaderboardRow): string {
  switch (code) {
    case 'own_entrant':
      return `${isTeam(row) ? 'Kendi takımının' : 'Kendi'} puanını yazamazsın; başka bir yönetici yazar.`;
    case 'score_changed':
      return current
        ? `Bu arada ${formatPoints(current.points)} puan yazılmış.`
        : 'Puanı bu arada değişti.';
    case 'unknown_entrant':
      return 'Artık yarışmada değil.';
    case 'entrant_not_in_stage':
      return 'Artık bu aşamada değil.';
    default:
      return 'Puan yazılamadı.';
  }
}

/** The refused ones of the request, each with its row. */
function refusedOf(err: unknown, sent: LeaderboardRow[]) {
  const errors = err instanceof ProblemError ? err.fields.errors : undefined;
  if (!Array.isArray(errors)) return [];
  return (errors as ScoreRefusal[]).flatMap((one) => {
    const row = sent[one.index];
    return row ? [{ row, why: refusalText(one, row) }] : [];
  });
}

/**
 * Gives everyone picked among those without a score the same one, by one request: core writes all
 * of them or none. Who it refuses is said on their row and left out of the next try. Sent again
 * because its answer was lost it goes with the same key, so nothing is written twice.
 */
export function BulkScoresDrawer({
  competition,
  stageId,
  rows,
  words,
  open,
  onClose,
  onChanged,
  onWritten,
  onLateFailure,
  focusAfter,
}: {
  competition: Competition;
  /** The Stage they are written in, where there are several. */
  stageId?: string;
  rows: LeaderboardRow[];
  /** What its entrants are called. */
  words: EntrantWords;
  open: boolean;
  onClose: () => void;
  /** Reads the ranking again. */
  onChanged: () => Promise<unknown>;
  /** A write that went through: what was said of an earlier one is over. */
  onWritten: () => void;
  /** A write that failed after its drawer was closed: said on the page. */
  onLateFailure: (message: string) => void;
  /** Where the keyboard goes when the button that opened it is gone. */
  focusAfter: () => HTMLElement | null;
}) {
  const notify = useNotify();
  const [points, setPoints] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [refused, setRefused] = useState<ReturnType<typeof refusedOf>>([]);
  // `typed`: it is about the points in the box, not the write
  const [error, setError] = useState<{ text: string; typed?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  // A second press in the same moment, before the button shows as disabled
  const sending = useRef(false);
  const written = useRef(false);
  // One opening of the drawer: an answer that comes after it changes nothing in the next one
  const opening = useRef(0);
  // Each content's key while the drawer is open
  const keys = useRef(new Map<string, string>());
  const errorId = useId();
  const unscored = unscoredOf(rows);

  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      setPoints('');
      setPicked(new Set(unscored.slice(0, SCORES_MAX).map((row) => row.entrantId)));
      setRefused([]);
      setError(null);
      setSaving(false);
    }
  }
  useEffect(() => {
    if (open) written.current = false;
    sending.current = false;
    keys.current.clear();
    return () => {
      opening.current += 1;
    };
  }, [open]);

  const why = new Map(refused.map((one) => [one.row.entrantId, one.why]));
  const free = new Set(unscored.map((row) => row.entrantId));
  // Who got a score or left meanwhile stays for the reason said on their row
  const gone = refused.map((one) => one.row).filter((row) => !free.has(row.entrantId));
  const chosen = unscored.filter((row) => picked.has(row.entrantId));
  const presets = competition.scorePresets ?? [];

  function type(next: string) {
    setPoints(next);
    if (error?.typed) setError(null);
  }

  async function send() {
    if (sending.current || !chosen.length) return;
    const amount = parsePoints(points);
    if (amount === null) {
      setError({ text: points.trim() ? pointsProblem(points) : 'Puan gerekli.', typed: true });
      return;
    }
    if (chosen.length > SCORES_MAX) {
      setError({ text: `${LIMIT_NOTE} ${words.to} yazılır; seçimi azalt.` });
      return;
    }
    const items = chosen.map(({ entrantId }) => ({ entrantId, points: amount }));
    const content = JSON.stringify(items);
    const key = keys.current.get(content) ?? crypto.randomUUID();
    keys.current.set(content, key);
    const turn = opening.current;
    const here = () => turn === opening.current;
    sending.current = true;
    setSaving(true);
    setError(null);
    try {
      await competitionsApi.scoreMany(competition.id, items, key, ...(stageId ? [stageId] : []));
      notify.success(`${chosen.length} ${words.to} ${formatPoints(amount)} puan yazıldı`);
      onWritten();
      if (here()) {
        written.current = true;
        onClose();
      }
      void onChanged();
    } catch (err) {
      // The ranking first: the answer may have been lost after core wrote them
      await onChanged();
      const found = refusedOf(err, chosen);
      const message = found.length
        ? `Hiç puan yazılmadı. Yazılamayan ${found.length} ${words.of} seçimi kalktı; kalanlar için yeniden dene.`
        : unanswered(err)
          ? 'Yanıt gelmedi; puanlar yazılmış olabilir. Listede kalan varsa yeniden dene.'
          : coreProblemMessage(err, 'Puanlar yazılamadı', NO_ROUTE);
      if (!here()) {
        const [first] = found;
        onLateFailure(
          first
            ? `Toplu puan yazılmadı. ${first.row.displayName}: ${first.why}`
            : `Toplu puan: ${message}`,
        );
        return;
      }
      setRefused(found);
      setPicked(
        (now) => new Set([...now].filter((id) => !found.some((one) => one.row.entrantId === id))),
      );
      setError({ text: message });
    } finally {
      if (here()) {
        sending.current = false;
        setSaving(false);
      }
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Puansızlara puan ver"
      dirty={!saving && Boolean(points.trim())}
      finalFocus={() =>
        written.current || !unscored.length || competition.status === 'cancelled'
          ? focusAfter()
          : null
      }
    >
      <form
        className="space-y-3"
        noValidate
        onSubmit={(submit) => {
          submit.preventDefault();
          void send();
        }}
      >
        <div className="flex flex-wrap items-end gap-2">
          {/* The box is not full width: in a block it would stand beside its label */}
          <label className="flex flex-col items-start gap-1">
            <FieldLabel>Puan</FieldLabel>
            <Field
              inputMode="decimal"
              aria-invalid={error?.typed ?? false}
              aria-describedby={error?.typed ? errorId : undefined}
              value={points}
              onChange={(change) => type(change.target.value)}
              className="w-32 tabular-nums"
            />
          </label>
          {presets.length ? (
            <div role="group" aria-label="Hazır puanlar" className="flex flex-wrap gap-1">
              {presets.map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  variant="outline"
                  className={cn(BUTTON_TEXT, 'tabular-nums')}
                  aria-pressed={parsePoints(points) === preset}
                  onClick={() => type(pointsText(preset))}
                >
                  {formatPoints(preset)}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
        {error ? <DrawerProblem id={errorId}>{error.text}</DrawerProblem> : null}
        <SaveButton focusableWhenDisabled disabled={saving || !chosen.length}>
          {saving
            ? 'Yazılıyor…'
            : chosen.length
              ? `${chosen.length} ${words.to} yaz`
              : `${words.one.charAt(0).toLocaleUpperCase('tr-TR')}${words.one.slice(1)} seç`}
        </SaveButton>
        <div className="flex min-h-8 items-center justify-between gap-2">
          <p className={cn('text-secondary-foreground tabular-nums', TEXT_SECONDARY)}>
            {unscored.length} puansız {words.one}, {chosen.length} seçili
            {unscored.length > SCORES_MAX ? `. ${LIMIT_NOTE} ${words.to} yazılır.` : null}
          </p>
          {unscored.length ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={BUTTON_TEXT}
              onClick={() =>
                setPicked(
                  chosen.length
                    ? new Set()
                    : new Set(unscored.slice(0, SCORES_MAX).map((row) => row.entrantId)),
                )
              }
            >
              {chosen.length ? 'Seçimi kaldır' : 'Hepsini seç'}
            </Button>
          ) : null}
        </div>
        {unscored.length || gone.length ? (
          <ul
            aria-label={`Puansız ${words.many}`}
            className="border-border-subtle divide-border-subtle divide-y rounded-lg border"
          >
            {[...gone, ...unscored].map((row) => {
              const reason = why.get(row.entrantId);
              const reasonId = `${errorId}-${row.entrantId}`;
              return (
                <li key={row.entrantId}>
                  <label className="hover:bg-accent flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2">
                    <input
                      type="checkbox"
                      className="accent-skylab-400 size-4 shrink-0"
                      disabled={!free.has(row.entrantId)}
                      checked={free.has(row.entrantId) && picked.has(row.entrantId)}
                      aria-label={row.displayName}
                      aria-describedby={reason ? reasonId : undefined}
                      onChange={(change) => {
                        const next = new Set(picked);
                        if (change.target.checked) next.add(row.entrantId);
                        else next.delete(row.entrantId);
                        setPicked(next);
                      }}
                    />
                    <span className="min-w-0 flex-1 text-sm break-words">
                      <span className="text-foreground block">{row.displayName}</span>
                      {reason ? (
                        <span
                          id={reasonId}
                          className={cn('text-destructive block', TEXT_SECONDARY)}
                        >
                          {reason}
                        </span>
                      ) : null}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        ) : null}
      </form>
    </Drawer>
  );
}
