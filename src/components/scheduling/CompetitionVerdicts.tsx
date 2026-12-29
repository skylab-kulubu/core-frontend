'use client';

import { Button, FilterPills, cn } from '@skylab-kulubu/skylcn-ui';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { SaveButton } from '@/components/chrome/SaveButton';
import { Select } from '@/components/chrome/Select';
import { DatePicker } from '@/components/forms/DatePicker';
import { ReadFailure, type Read } from '@/components/scheduling/CompetitionAdjustments';
import { ReasonBox } from '@/components/scheduling/CompetitionQuestions';
import {
  REASON_REQUIRED,
  scoringProblem,
  unanswered,
  useDrawerSave,
} from '@/components/scheduling/CompetitionScoring';
import {
  VERDICT_LABELS,
  isFlagged,
  isVerdict,
  itemWords,
  questionTitle,
  questionsApi,
  restorable,
  subtasksOf,
  sumOf,
  countsSeconds,
  type Method,
  type Question,
  type Stage,
  type Verdict,
  type VerdictEntry,
  worthOf,
} from '@/lib/api/competition-questions';
import {
  competitionsApi,
  formatPoints,
  isTeam,
  parsePoints,
  type Competition,
  type CompetitionEntry,
  type EntrantWords,
  type LeaderboardRow,
} from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { partsText, when } from '@/lib/competition-scoring';
import { coreProblemMessage } from '@/lib/core-problems';
import { toRfc3339 } from '@/lib/datetime-local';
import { importedNote } from '@/lib/result-import';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** Whose submissions the drawer is opened on; `entrantId` empty for anybody's. */
export type VerdictTarget = { entrantId: string };

/** How many of the latest rows show before somebody is picked. */
const LATEST = 5;

/** "A · Kabul · 23 Ara 14:05", for the lists of what was written. */
export function verdictText(entry: VerdictEntry, questions: Question[], seconds: boolean): string {
  const key = questions.find((one) => one.id === entry.itemId)?.key;
  const parts = entry.subtasks ?? [];
  const verdict = parts.length
    ? `${formatPoints(sumOf(parts))} puan${parts.length > 1 ? ` (${partsText(parts)})` : ''}`
    : (VERDICT_LABELS[entry.verdict] ?? entry.verdict);
  return [key ?? 'Bir soru', verdict, when(entry.occurredAt, seconds)].join(' · ');
}

/** Why a verdict was not written, revoked or brought back. */
function verdictProblem(err: unknown, fallback: string, team: boolean): string {
  if (err instanceof ProblemError) {
    switch (err.code) {
      case 'own_entrant':
        return `${team ? 'Kendi takımının' : 'Kendi'} gönderimini değiştiremezsin; başka bir yönetici yapar.`;
      case 'unknown_entrant':
        return `Bu ${team ? 'takım' : 'kişi'} artık yarışmada değil; liste yenilendi.`;
      case 'idempotency_conflict':
        return 'Bu istek daha önce başka içerikle gönderilmiş; aşağıdaki listeyi denetleyip yeniden dene.';
      case 'competition_conflict':
        return 'Bu gönderim bu arada değişti; liste yenilendi.';
      case 'competition_status':
        return 'Yarışma iptal edilmiş; gönderim yazılmaz.';
    }
  }
  return scoringProblem(err, fallback);
}

/** Whether a submission made now counts, by this computer's clock; core has the last word. */
function takesNow({ status }: Competition, { startsAt, endsAt }: Stage): boolean {
  const now = Date.now();
  return (
    status !== 'closed' &&
    (!startsAt || now >= Date.parse(startsAt)) &&
    (!endsAt || now <= Date.parse(endsAt))
  );
}

/** The hours a submission may be from; null when the Stage has none. */
function windowText({ startsAt, endsAt }: Stage): string | null {
  if (startsAt && endsAt) return `${when(startsAt)} ile ${when(endsAt)} arasında olmalı.`;
  if (startsAt) return `${when(startsAt)} ve sonrası olmalı.`;
  return endsAt ? `${when(endsAt)} ve öncesi olmalı.` : null;
}

/** The same three where a rejected submission may have got a part of the points. */
const PART_LABELS: Record<Verdict, string> = {
  accepted: 'Tam puan',
  rejected: 'Kısmi ya da 0',
  compile_error: VERDICT_LABELS.compile_error,
};

/** What a submission got from each part, as core takes it, or what is wrong with it. */
function readParts(typed: string[], full: number[]): { points: number[] } | { problem: string } {
  const points = full.map((_, at) => (typed[at]?.trim() ? parsePoints(typed[at]) : 0));
  const wrong = points.findIndex((one, at) => one === null || one < 0 || one > full[at]);
  if (wrong >= 0)
    return {
      problem: `${full.length > 1 ? `${wrong + 1}. alt görev` : 'Puan'}: 0 ile ${formatPoints(full[wrong])} arasında bir sayı yaz.`,
    };
  if (points.every((one, at) => one === full[at]))
    return { problem: `Hepsi tamsa sonuç "${PART_LABELS.accepted}" olmalı.` };
  return { points: points as number[] };
}

type Draft = {
  entrantId: string;
  itemId: string;
  verdict: Verdict | '';
  /** What was typed for each part of the question. */
  parts: string[];
  /** `now`, or the time typed. */
  moment: 'now' | 'typed';
  at: string;
  /** The seconds of it, where they count. */
  second: string;
};

/** A typed time as core takes it, its seconds where they count. */
const timeOf = (at: string, second: string) =>
  new Date(Date.parse(toRfc3339(at)!) + Number(second) * 1000).toISOString();

const contentOf = (draft: Draft) => JSON.stringify(draft);

/** A request whose answer was lost: whole, to go again as the same one. */
type Pending = {
  /** The form it was sent from. */
  content: string;
  key: string;
  body: Parameters<typeof questionsApi.addVerdict>[2];
};

/**
 * What became of the submissions: one written after another without leaving the drawer, and those
 * already written, revoked or brought back with a reason. Every one carries its time.
 */
export function VerdictDrawer({
  competition,
  stage,
  method,
  questions,
  ledger,
  rows,
  words,
  nameOf,
  target,
  onClose,
  onChanged,
  onQuestions,
}: {
  competition: Competition;
  stage: Stage;
  /** How the Stage is scored. */
  method: Method | undefined;
  /** The archived ones too: their submissions are kept. */
  questions: Question[];
  ledger: Read<CompetitionEntry[]>;
  /** Who is in the ranking: a verdict is on one of them. */
  rows: LeaderboardRow[];
  words: EntrantWords;
  nameOf: (entrantId: string) => string;
  /** Null: closed. */
  target: VerdictTarget | null;
  onClose: () => void;
  /** Reads the ranking and the competition again, and with them the ledger. */
  onChanged: () => Promise<unknown>;
  /** Reads the questions again, after a refusal that may be about one. */
  onQuestions: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const [shown, setShown] = useState<VerdictTarget | null>(null);
  const [draft, setDraft] = useState<Draft>({
    entrantId: '',
    itemId: '',
    verdict: '',
    parts: [],
    moment: 'typed',
    at: '',
    second: '',
  });
  const nowTaken = takesNow(competition, stage);
  const seconds = countsSeconds(stage);
  if (target && target !== shown) {
    setShown(target);
    setDraft({
      entrantId: target.entrantId,
      itemId: '',
      verdict: '',
      parts: [],
      moment: nowTaken ? 'now' : 'typed',
      at: '',
      second: '',
    });
  }
  const { saving, error, setError, save } = useDrawerSave(target);
  const question = useRef<HTMLDivElement>(null);
  const reason = useRef('');
  // Kept while the form is left as it was sent, however long; any change makes the next one new,
  // the same content typed again too
  const [pending, setPending] = useState<Pending | null>(null);
  const edits = useRef(0);
  useEffect(
    () => () => {
      edits.current += 1;
    },
    [target],
  );
  const again = pending !== null && pending.content === contentOf(draft) ? pending : null;

  const live = questions.filter((one) => !one.archivedAt);
  const type = (change: Partial<Draft>) => {
    if (contentOf({ ...draft, ...change }) === contentOf(draft)) return;
    edits.current += 1;
    setPending(null);
    setError(null);
    setDraft((typed) => ({ ...typed, ...change }));
  };
  // One that was taken out in the meantime is not picked any more
  const picked = live.find((one) => one.id === draft.itemId);
  const inParts = worthOf(method) === 'subtasks';
  const flagged = isFlagged(stage);
  const { one: called } = itemWords(flagged);
  // A flag is not compiled
  const labels: Partial<Record<Verdict, string>> = inParts
    ? PART_LABELS
    : flagged
      ? { accepted: VERDICT_LABELS.accepted, rejected: VERDICT_LABELS.rejected }
      : VERDICT_LABELS;
  // The parts to give points to
  const full = inParts && picked && draft.verdict === 'rejected' ? subtasksOf(picked) : null;
  // The moment passed while the drawer was open
  const moment = nowTaken || again ? draft.moment : 'typed';
  const teamOf = (entrantId: string) => {
    const row = rows.find((one) => one.entrantId === entrantId);
    return row !== undefined && isTeam(row);
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const { entrantId, itemId, verdict, at } = draft;
    const missing = !entrantId
      ? `${words.title} seç.`
      : !picked
        ? `${called} seç.`
        : !verdict
          ? 'Sonucu seç.'
          : moment === 'typed' && !toRfc3339(at)
            ? 'Gönderimin yapıldığı zamanı yaz.'
            : moment === 'typed' && seconds && !/^[0-5]?\d?$/.test(draft.second.trim())
              ? 'Saniye 0 ile 59 arasında olmalı.'
              : null;
    if (missing || !verdict) {
      setError(missing);
      return;
    }
    const parts = full ? readParts(draft.parts, full) : null;
    if (parts && 'problem' in parts) {
      setError(parts.problem);
      return;
    }
    const subtasks = parts?.points;
    const request: Pending = again ?? {
      content: contentOf(draft),
      key: crypto.randomUUID(),
      body: {
        entrantId,
        itemId,
        verdict,
        ...(subtasks ? { subtasks } : {}),
        occurredAt: moment === 'now' ? new Date().toISOString() : timeOf(at, draft.second),
      },
    };
    const sentAt = edits.current;
    const who = nameOf(entrantId);
    const done = await save(
      async () => {
        try {
          await questionsApi.addVerdict(competition.id, stage.id, request.body, request.key);
          setPending(null);
        } catch (err) {
          // Refused, so not written: the next one is another request
          setPending(unanswered(err) && sentAt === edits.current ? request : null);
          if (!unanswered(err)) await onQuestions();
          throw err;
        } finally {
          await onChanged();
        }
        const got = subtasks
          ? `${formatPoints(sumOf(subtasks))} puan`
          : (labels[verdict] ?? verdict).toLocaleLowerCase('tr-TR');
        notify.success(`${who}: ${picked?.key ?? ''}, ${got}`);
      },
      {
        failed: `${who}: gönderim yazılamadı`,
        why: (err) =>
          unanswered(err)
            ? `Yanıt gelmedi; gönderim yazılmış olabilir. ${
                sentAt === edits.current
                  ? `"Tekrar dene" aynı gönderimi (${when(request.body.occurredAt, seconds)}) yollar, ikinci satır yazmaz.`
                  : 'Yazılmış gönderimlerden denetle.'
              }`
            : verdictProblem(err, 'Gönderim yazılamadı', teamOf(entrantId)),
      },
    );
    if (!done) return;
    setDraft((typed) => ({ ...typed, itemId: '', verdict: '', parts: [] }));
    question.current?.querySelector('select')?.focus();
  }

  const back = restorable(ledger.found ?? []);
  const verdicts = (ledger.found ?? []).filter(isVerdict);
  const listed = draft.entrantId
    ? verdicts
        .filter((entry) => entry.entrantId === draft.entrantId)
        .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
    : verdicts.slice(-LATEST).reverse();

  /** Takes a verdict back, or brings back one that was. */
  function ask(entry: VerdictEntry) {
    const revoked = Boolean(entry.revokedAt);
    const team = teamOf(entry.entrantId);
    reason.current = '';
    confirm({
      title: `${nameOf(entry.entrantId)}: gönderim ${revoked ? 'geri getirilsin mi' : 'geri alınsın mı'}?`,
      description: `${verdictText(entry, questions, seconds)}. ${
        revoked ? 'Kendi zamanıyla yeniden sayılır.' : 'Artık sayılmaz; nedeniyle geçmişte kalır.'
      }`,
      content: (
        <ReasonBox
          onChange={(typed) => {
            reason.current = typed;
          }}
        />
      ),
      actionLabel: revoked ? 'Geri getir' : 'Geri al',
      destructive: !revoked,
      failure: (err) =>
        verdictProblem(
          err,
          revoked ? 'Gönderim geri getirilemedi' : 'Gönderim geri alınamadı',
          team,
        ),
      focusAfter: () => ledger.place.current,
      onConfirm: async () => {
        const why = reason.current.trim();
        if (!why) throw new Error(REASON_REQUIRED);
        try {
          if (revoked) await competitionsApi.restoreEntry(competition.id, entry.id, why);
          else await competitionsApi.revoke(competition.id, entry.id, why);
        } catch (err) {
          if (!unanswered(err)) await onQuestions();
          throw err;
        } finally {
          await onChanged();
        }
        notify.success(revoked ? 'Gönderim geri getirildi' : 'Gönderim geri alındı');
      },
    });
  }

  const hours = windowText(stage);
  return (
    <Drawer
      open={target !== null}
      onClose={onClose}
      title="Gönderimler"
      dirty={!saving && Boolean(draft.itemId || draft.verdict)}
    >
      <form className="space-y-3" noValidate onSubmit={(event) => void submit(event)}>
        <label className="block space-y-1">
          <FieldLabel>{words.title}</FieldLabel>
          <Select
            value={draft.entrantId}
            onChange={(change) => type({ entrantId: change.target.value })}
          >
            <option value="">Seç</option>
            {[...rows]
              .sort((a, b) => a.displayName.localeCompare(b.displayName, 'tr'))
              .map((row) => (
                <option key={row.entrantId} value={row.entrantId}>
                  {row.displayName}
                </option>
              ))}
          </Select>
        </label>
        <div ref={question}>
          <label className="block space-y-1">
            <FieldLabel>{called}</FieldLabel>
            <Select
              value={picked?.id ?? ''}
              onChange={(change) => type({ itemId: change.target.value, parts: [] })}
            >
              <option value="">
                {live.length ? 'Seç' : `Henüz ${called.toLocaleLowerCase('tr-TR')} yok`}
              </option>
              {live.map((one) => (
                <option key={one.id} value={one.id}>
                  {questionTitle(one)}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <div className="flex flex-col items-start gap-1">
          <FieldLabel>Sonuç</FieldLabel>
          <FilterPills
            aria-label="Sonuç"
            value={draft.verdict}
            onValueChange={(verdict) => type({ verdict: verdict as Verdict })}
            options={Object.entries(labels).map(([value, label]) => ({ value, label }))}
          />
        </div>
        {full ? (
          <fieldset className="space-y-1">
            <legend>
              <FieldLabel>Aldığı puan</FieldLabel>
            </legend>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2">
              {full.map((most, at) => (
                <label key={at} className="flex flex-col items-start gap-1">
                  <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
                    {full.length > 1 ? `${at + 1}. alt görev` : 'Puan'} / {formatPoints(most)}
                  </span>
                  <Field
                    className="w-full tabular-nums"
                    inputMode="decimal"
                    placeholder="0"
                    value={draft.parts[at] ?? ''}
                    onChange={(typed) =>
                      type({
                        parts: full.map((_, one) =>
                          one === at ? typed.target.value : (draft.parts[one] ?? ''),
                        ),
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <div className="space-y-2">
          {nowTaken || again ? (
            <div className="flex flex-col items-start gap-1">
              <FieldLabel>Zaman</FieldLabel>
              <FilterPills
                aria-label="Zaman"
                value={moment}
                onValueChange={(next) => type({ moment: next as Draft['moment'] })}
                options={[
                  { value: 'now', label: 'Şimdi' },
                  { value: 'typed', label: 'Saati yaz' },
                ]}
              />
            </div>
          ) : null}
          {moment === 'typed' ? (
            <>
              <DatePicker
                label="Gönderim zamanı"
                value={draft.at}
                onChange={(at) => type({ at })}
              />
              {seconds ? (
                <label className="flex flex-col items-start gap-1">
                  <FieldLabel>Saniye</FieldLabel>
                  <Field
                    className="w-20 tabular-nums"
                    inputMode="numeric"
                    maxLength={2}
                    placeholder="0"
                    value={draft.second}
                    onChange={(typed) => type({ second: typed.target.value })}
                  />
                </label>
              ) : null}
              {hours ? (
                <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>{hours}</p>
              ) : null}
            </>
          ) : null}
        </div>
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        <SaveButton focusableWhenDisabled disabled={saving}>
          {saving ? 'Yazılıyor…' : again ? 'Tekrar dene' : 'Gönderimi yaz'}
        </SaveButton>
      </form>
      <section
        ref={ledger.place}
        tabIndex={-1}
        aria-label="Yazılmış gönderimler"
        className="space-y-1 outline-hidden"
      >
        <h3 className="text-foreground text-sm font-semibold">
          {draft.entrantId ? 'Yazılmış gönderimler' : 'Son yazılanlar'}
        </h3>
        {ledger.error ? (
          <ReadFailure
            message={coreProblemMessage(ledger.error, 'Gönderimler yüklenemedi')}
            onRetry={ledger.retry}
          />
        ) : null}
        {ledger.found === null ? (
          ledger.error ? null : (
            <PageSkeleton variant="list" />
          )
        ) : listed.length ? (
          <ul className="divide-border-subtle divide-y">
            {listed.map((entry) => {
              const text = verdictText(entry, questions, seconds);
              const who = nameOf(entry.entrantId);
              const can = entry.revokedAt ? back.has(entry.id) : true;
              return (
                <li key={entry.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 break-words">
                    {draft.entrantId ? null : <span className="text-foreground block">{who}</span>}
                    <span
                      className={cn(
                        'block',
                        entry.revokedAt ? 'text-subtle-foreground line-through' : 'text-foreground',
                      )}
                    >
                      {text}
                    </span>
                    {entry.revokedAt ? (
                      <span className={cn('text-subtle-foreground block', TEXT_SECONDARY)}>
                        Geri alındı{entry.revokeReason ? `: ${entry.revokeReason}` : ''}
                      </span>
                    ) : null}
                    {entry.importId ? (
                      <span className={cn('text-subtle-foreground block', TEXT_SECONDARY)}>
                        {importedNote(entry)}
                      </span>
                    ) : null}
                  </span>
                  {can ? (
                    <Button
                      className={cn('shrink-0', BUTTON_TEXT)}
                      size="sm"
                      variant="outline"
                      aria-label={`${who}, ${text}: ${entry.revokedAt ? 'geri getir' : 'geri al'}`}
                      onClick={() => ask(entry)}
                    >
                      {entry.revokedAt ? 'Geri getir' : 'Geri al'}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Yok</p>
        )}
      </section>
      {dialog}
    </Drawer>
  );
}
