import type { CompetitionEntry, Leaderboard } from '@/lib/api/competitions';
import { refuse } from './competition-core';

type Person = { entrantId: string; displayName: string; kind?: string };

/** The refusal of a score write that did not know of the live one, which comes with it. */
export type ScoreChanged = { status: 409; code: 'score_changed'; current: CompetitionEntry | null };

/**
 * A stand-in core of the ledger of a Stage scored by hand, for Jest and the browser specs of
 * bringing a score back. As in core (service.go RestoreEntry, store.go checkLive): the refusals in
 * their order; the revoked row stays, a new one names it; and a live score is never replaced
 * without its id.
 *
 * Not in it: who may do it but for `own`, the Entrant the writer is in; penalties; verdicts.
 */
export function scoreCore(
  people: Person[],
  start: CompetitionEntry[],
  { own }: { own?: string } = {},
) {
  let ledger = start.map((entry) => ({ ...entry }));
  let cancelled = false;
  const out = new Set<string>();
  const liveOf = (entrantId: string) =>
    ledger.find((entry) => entry.entrantId === entrantId && !entry.revokedAt) ?? null;
  const write = (values: Pick<CompetitionEntry, 'entrantId' | 'points' | 'restoresId'>) => {
    const entry = { id: `w${ledger.length + 1}`, recordedAt: '2026-10-02T17:40:00Z', ...values };
    ledger = [...ledger, entry];
    return { ...entry };
  };
  return {
    entries: () => ledger.map((entry) => ({ ...entry })),
    leaderboard: (): Leaderboard => {
      const scores = people
        .filter(({ entrantId }) => !out.has(entrantId))
        .map((person) => ({ ...person, live: liveOf(person.entrantId) }))
        .sort((a, b) => (b.live?.points ?? -Infinity) - (a.live?.points ?? -Infinity));
      return {
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'manual',
        rows: scores.map(({ live, ...person }) => {
          const score = live?.points ?? null;
          const above = scores.filter((other) => (other.live?.points ?? -Infinity) > (score ?? 0));
          return {
            ...person,
            rank: score === null ? null : above.length + 1,
            score,
            rawScore: score,
            entryId: live?.id ?? null,
          };
        }),
      };
    },
    /** `POST …/entries/{entryId}/restore`. */
    restore: (entryId: string, { reason }: { reason?: string }) => {
      if (cancelled) refuse(409, 'competition_status');
      if (!reason?.trim()) refuse(400, 'reason_required');
      const row = ledger.find((entry) => entry.id === entryId) ?? refuse(404, 'not_found');
      if (!row.revokedAt) refuse(409, 'competition_conflict');
      if (out.has(row.entrantId)) refuse(400, 'unknown_entrant');
      if (row.entrantId === own) refuse(403, 'own_entrant');
      const current = liveOf(row.entrantId);
      if (current) throw { status: 409, code: 'score_changed', current } satisfies ScoreChanged;
      return write({ entrantId: row.entrantId, points: row.points, restoresId: row.id });
    },
    /** Another organizer's writes meanwhile. */
    score: (entrantId: string, points: number) => write({ entrantId, points }),
    withdraw: (entrantId: string) => void out.add(entrantId),
    cancel: () => {
      cancelled = true;
    },
  };
}
