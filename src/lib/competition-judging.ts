import type { StatusChipKind } from '@/lib/status-chip';
import type {
  Judge,
  JudgeGiven,
  JudgeState,
  JudgedSubmission,
  Judging,
} from '@/lib/api/competition-judging';
import { formatPoints } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { itemTitle } from '@/lib/competition-scoring';
import { coreProblemMessage } from '@/lib/core-problems';

/** A judge whose scores an organizer left out: red, for orange waits for somebody and grey is no fault. */
export const LEFT_OUT = { kind: 'cancelled', label: 'Puanları sayılmıyor' } as const;

const JUDGE_CHIPS: Record<JudgeState, { kind: StatusChipKind; label: string }> = {
  scored: { kind: 'active', label: 'Puanladı' },
  incomplete: { kind: 'pending', label: 'Yarım kaldı' },
  pending: { kind: 'pending', label: 'Bekliyor' },
  recused: { kind: 'neutral', label: 'Çekildi' },
  own_entrant: { kind: 'neutral', label: 'Kendisi yarışıyor' },
};

/** Whether they score the Stage now: neither taken off nor judging others alone. */
export const judgesStage = ({ revokedAt, stageIds }: Judge, stageId: string) =>
  !revokedAt && (!stageIds.length || stageIds.includes(stageId));

/**
 * What a judge's chip says. Nobody waits for a score that is left out, nor, where the judges put
 * the best in order, for an old one that does not fit, of one who judges the Stage no more.
 */
export function judgeChip(state: JudgeState, judge: Judge | undefined, stage: Judging['stage']) {
  if (judge?.scoresExcludedAt && waits(state)) return LEFT_OUT;
  if (state === 'incomplete' && stage.picks && judge && !judgesStage(judge, stage.id))
    return { kind: 'neutral', label: 'Bu yöntemde sayılmıyor' } as const;
  return JUDGE_CHIPS[state];
}

/** What is not all scored yet; waited for from one who still judges the Stage. */
const waits = (state: JudgeState) => state === 'pending' || state === 'incomplete';

/** How far a judge is in the Stage: "12 / 18 puanladı · 1 çekildi". */
export function judgeLine({ submissions }: Judging, judge: Judge): string {
  const states = submissions.flatMap(({ judges }) =>
    judges.filter(({ judgeId }) => judgeId === judge.id).map(({ state }) => state),
  );
  const count = (state: JudgeState) => states.filter((one) => one === state).length;
  const done = count('scored');
  const left = states.filter(waits).length;
  const half = judge.revokedAt ? 0 : count('incomplete');
  return [
    judge.revokedAt
      ? `${done} teslim puanladı`
      : done + left
        ? `${done} / ${done + left} puanladı`
        : 'Puanlayacağı teslim yok',
    half && `${half} yarım kaldı`,
    count('recused') && `${count('recused')} çekildi`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export type SubmissionProgress = {
  submission: JudgedSubmission;
  /** How many judges scored it, and of how many. */
  done: number;
  of: number;
  /** The names of those still to score it. */
  waiting: string[];
  /**
   * Those whose score of it is no longer whole (a criterion was added or rescaled since) and who
   * judge the Stage no more: core has it as partial.
   */
  left: Judge[];
  /** Nobody is waited for, no score is half, and it has as many judges as the Stage asks for. */
  complete: boolean;
};

/** How far each submission is, the unfinished ones first. Scores that are left out are not in it. */
export function progressOf(
  { stage, judges, submissions }: Judging,
  minJudges: number,
): SubmissionProgress[] {
  const of = new Map(judges.map((one) => [one.id, one]));
  return submissions
    .map((submission): SubmissionProgress => {
      const counted = submission.judges.flatMap(({ judgeId, state }) => {
        const judge = of.get(judgeId);
        return judge && !judge.scoresExcludedAt ? [{ judge, state }] : [];
      });
      const done = counted.filter(({ state }) => state === 'scored').length;
      const waiting = counted
        .filter(({ judge, state }) => judgesStage(judge, stage.id) && waits(state))
        .map(({ judge }) => judge.name);
      // Where the judges put the best in order an old score that does not fit is left out, not half
      const left = counted
        .filter(({ judge, state }) => !judgesStage(judge, stage.id) && state === 'incomplete')
        .flatMap(({ judge }) => (stage.picks ? [] : [judge]));
      return {
        submission,
        done,
        of: done + waiting.length,
        waiting,
        left,
        complete: !waiting.length && !left.length && done >= Math.max(1, minJudges),
      };
    })
    .sort((a, b) => Number(a.complete) - Number(b.complete));
}

/**
 * What a judge gave, once core tells it: "Tasarım 8 · Kod 4,5", or the place. Nothing of one who
 * scored by criteria where the best are put in order now: they put nothing in order.
 */
export const givenText = (
  { scores, pick }: JudgeGiven,
  { picks, criteria }: Judging['stage'],
  state: JudgeState,
) =>
  picks
    ? pick
      ? `${pick}. sıra`
      : state === 'incomplete'
        ? ''
        : 'İlk sıralara koymadı'
    : scores
        .map(({ itemId, points }) => {
          const criterion = criteria.find((one) => one.itemId === itemId);
          return `${criterion ? itemTitle(criterion) : 'Kaldırılan kriter'} ${formatPoints(points)}`;
        })
        .join(' · ');

/** core's words that would speak of staff, or of Teams. */
export function judgingProblem(err: unknown, fallback: string): string {
  if (err instanceof ProblemError) {
    if (err.code === 'directory_unavailable')
      return 'Kişiler şu an okunamıyor; biraz sonra tekrar dene.';
    if (err.code === 'competition_status') return 'Yarışma iptal edilmiş; jürisi değişmez.';
    if (err.code === 'result_published')
      return 'Sonuç bu arada ilan edildi; jüri puanlarının sayılıp sayılmayacağı artık değişmez.';
  }
  return coreProblemMessage(err, fallback);
}
