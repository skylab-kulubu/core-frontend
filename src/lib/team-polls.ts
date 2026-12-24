import { ProblemError } from '@/lib/api/core';
import {
  WORKSPACE_PROBLEMS as P,
  type Poll,
  type PollInput,
  type PollKind,
  type PollOption,
  type PollOptionInput,
  type PollWeights,
  type VoteValue,
  type WorkPoll,
} from '@/lib/api/workspaces';
import { coreProblemMessage } from '@/lib/core-problems';
import type { StatusChipKind } from '@/lib/status-chip';
import { LINK_MAX, taskProblemMessage, validLink } from '@/lib/team-tasks';
import { isoToIstanbulLocal, istanbulLocalToIso } from '@/lib/team-workspace';

// core's limits (docs/team-workspace.md, "Polls")
export const POLL_TITLE_MAX = 120;
export const POLL_DESCRIPTION_MAX = 10_000;
export const POLL_OPTIONS_MAX = 100;
export const POLL_OWN_OPTIONS_MAX = 10;
export const POLL_OPTION_DESCRIPTION_MAX = 2000;
export const POLL_OUTCOME_MAX = 5000;
export const POLL_WEIGHT_MAX = 100;
export const POLL_DAYS_MAX = 366;
const DEFAULT_WEIGHTS: PollWeights = { support: 10, neutral: 2, against: -5 };

/** Said on a poll's page and while one is opened: nobody is named, but few votes may tell. */
export const POLL_PRIVACY = 'Az kişilik oylamada sayılar kimin ne dediğini belli edebilir.';

export const POLL_KIND_LABELS: Record<PollKind, string> = {
  ideas: 'Fikir panosu',
  single: 'Tek seçim',
  multi: 'Çoklu seçim',
};

export const VOTES: ReadonlyArray<{
  value: Exclude<VoteValue, null>;
  key: 'support' | 'neutral' | 'against';
  label: string;
}> = [
  { value: 1, key: 'support', label: 'Destek' },
  { value: 0, key: 'neutral', label: 'Nötr' },
  { value: -1, key: 'against', label: 'Karşı' },
];

export function pollsHref(teamId: string): string {
  return `/my-teams/${encodeURIComponent(teamId)}/polls`;
}

export function pollHref(teamId: string, pollId: string): string {
  return `${pollsHref(teamId)}/${encodeURIComponent(pollId)}`;
}

/** A core without polls, or a Team without a workspace: the list's 404. */
export function pollsAreOff(error: unknown): boolean {
  return error instanceof ProblemError && error.status === 404;
}

export function hasVoted(poll: Pick<Poll, 'options'>): boolean {
  return poll.options.some((option) => option.mine !== null);
}

export function votedChip(voted: boolean): { kind: StatusChipKind; label: string } {
  return voted ? { kind: 'active', label: 'Oy verdin' } : { kind: 'pending', label: 'Oy bekliyor' };
}

export function pollChip(poll: Pick<Poll, 'status' | 'archivedAt'>): {
  kind: StatusChipKind;
  label: string;
} {
  if (poll.archivedAt) return { kind: 'neutral', label: 'Arşivde' };
  return poll.status === 'open'
    ? { kind: 'active', label: 'Açık' }
    : { kind: 'ended', label: 'Kapandı' };
}

export function votersText(voters: number): string {
  return voters ? `${voters} kişi oy verdi` : 'Henüz oy yok';
}

/** The poll in İşlerim's rows, the ones still to vote in first (core: first to close first). */
export function workPollOrder(polls: readonly WorkPoll[]): WorkPoll[] {
  return [...polls].sort((a, b) => Number(a.voted) - Number(b.voted));
}

function withVote(option: PollOption, value: VoteValue, weights: PollWeights | null): PollOption {
  if (option.mine === value) return option;
  if (!option.result) return { ...option, mine: value };
  const result = { ...option.result };
  for (const vote of VOTES) {
    if (option.mine === vote.value) result[vote.key] -= 1;
    if (value === vote.value) result[vote.key] += 1;
  }
  result.score = weights
    ? result.support * weights.support +
      result.neutral * weights.neutral +
      result.against * weights.against
    : result.support;
  return { ...option, mine: value, result };
}

/**
 * The poll as it is once core has written the vote: the reader's own choice, the counts and
 * the score while they show, and how many voted. The options keep their places, so nothing
 * moves under the finger.
 */
export function applyVote(poll: Poll, optionId: string, value: VoteValue): Poll {
  if (!poll.options.some((option) => option.id === optionId)) return poll;
  const options = poll.options.map((option) => {
    if (option.id === optionId) return withVote(option, value, poll.weights);
    // A single choice: the new one takes the place of the one before
    return poll.kind === 'single' && value !== null ? withVote(option, null, null) : option;
  });
  const voters =
    poll.voters + Number(hasVoted({ options })) - Number(hasVoted({ options: poll.options }));
  return { ...poll, options, voters };
}

/** core's answer to a vote in the order the reader is looking at; ones they had not seen last. */
export function keepOrder(shown: readonly PollOption[], answer: Poll): Poll {
  const place = new Map(shown.map((option, index) => [option.id, index]));
  const at = (option: PollOption) => place.get(option.id) ?? shown.length;
  return { ...answer, options: [...answer.options].sort((a, b) => at(a) - at(b)) };
}

export type PollForm = {
  kind: PollKind;
  title: string;
  description: string;
  closesLocal: string;
  scope: string[];
  /** One option to a line. */
  options: string;
  membersMayAdd: boolean;
  afterClose: boolean;
  weights: Record<keyof PollWeights, string>;
};

export function pollForm(poll: Poll | null, scope: string[]): PollForm {
  const weights = poll?.weights ?? DEFAULT_WEIGHTS;
  return {
    kind: poll?.kind ?? 'ideas',
    title: poll?.title ?? '',
    description: poll?.description ?? '',
    closesLocal: poll ? isoToIstanbulLocal(poll.closesAt) : '',
    scope: poll?.scope ?? scope,
    options: '',
    membersMayAdd: poll?.membersMayAdd ?? true,
    afterClose: poll?.resultVisibility === 'after_close',
    weights: {
      support: String(weights.support),
      neutral: String(weights.neutral),
      against: String(weights.against),
    },
  };
}

type Checked<T> = { body: T } | { error: string };

function closeDate(local: string, now: Date): { closesAt: string } | { error: string } {
  const closesAt = istanbulLocalToIso(local);
  if (!closesAt) return { error: 'Kapanış tarihini yaz.' };
  const ahead = new Date(closesAt).getTime() - now.getTime();
  if (ahead <= 0) return { error: 'Kapanış gelecekte olmalı.' };
  if (ahead > POLL_DAYS_MAX * 86_400_000) {
    return { error: `Kapanış en çok ${POLL_DAYS_MAX} gün sonra olabilir.` };
  }
  return { closesAt };
}

function weightsOf(form: PollForm): PollWeights | null {
  const read = (text: string) => (/^-?\d{1,3}$/.test(text.trim()) ? Number(text) : NaN);
  const weights = {
    support: read(form.weights.support),
    neutral: read(form.weights.neutral),
    against: read(form.weights.against),
  };
  return Object.values(weights).every((n) => Math.abs(n) <= POLL_WEIGHT_MAX) ? weights : null;
}

const WEIGHTS_ERROR = `Puanlar -${POLL_WEIGHT_MAX} ile ${POLL_WEIGHT_MAX} arasında tam sayı olmalı.`;

/** What opens a poll (core POST …/polls), or what to correct first. */
export function newPollBody(form: PollForm, now: Date): Checked<PollInput> {
  const title = form.title.trim();
  if (!title) return { error: 'Başlık yaz.' };
  const date = closeDate(form.closesLocal, now);
  if ('error' in date) return date;
  const options = form.options
    .split(/\r?\n/)
    .map((line) => ({ title: line.trim() }))
    .filter((option) => option.title);
  if (options.length > POLL_OPTIONS_MAX) {
    return { error: `En çok ${POLL_OPTIONS_MAX} seçenek yazılabilir.` };
  }
  const long = options.findIndex((option) => [...option.title].length > POLL_TITLE_MAX);
  if (long >= 0) return { error: `${long + 1}. satır en çok ${POLL_TITLE_MAX} karakter olabilir.` };
  if (form.kind !== 'ideas' && !form.membersMayAdd && options.length < 2) {
    return { error: 'En az iki seçenek yaz.' };
  }
  const weights = weightsOf(form);
  if (form.kind === 'ideas' && !weights) return { error: WEIGHTS_ERROR };
  return {
    body: {
      title,
      description: form.description,
      kind: form.kind,
      closesAt: date.closesAt,
      scope: form.scope,
      membersMayAdd: form.membersMayAdd,
      resultVisibility: form.afterClose ? 'after_close' : 'live',
      ...(form.kind === 'ideas' && weights ? { weights } : {}),
      options,
    },
  };
}

/**
 * What changed in an open poll's settings since the form opened with `start`; what is left out
 * stays as it is, somebody else's change included.
 */
export function pollChanges(form: PollForm, start: PollForm, now: Date): Checked<PollInput> {
  const body: PollInput = {};
  const title = form.title.trim();
  if (!title) return { error: 'Başlık yaz.' };
  if (title !== start.title) body.title = title;
  if (form.description !== start.description) body.description = form.description;
  if (form.closesLocal !== start.closesLocal) {
    const date = closeDate(form.closesLocal, now);
    if ('error' in date) return date;
    body.closesAt = date.closesAt;
  }
  if (form.membersMayAdd !== start.membersMayAdd) body.membersMayAdd = form.membersMayAdd;
  if (form.afterClose !== start.afterClose) {
    body.resultVisibility = form.afterClose ? 'after_close' : 'live';
  }
  if (form.kind === 'ideas') {
    const weights = weightsOf(form);
    if (!weights) return { error: WEIGHTS_ERROR };
    const changed: Partial<PollWeights> = {};
    for (const { key } of VOTES) {
      if (weights[key] !== Number(start.weights[key])) changed[key] = weights[key];
    }
    if (Object.keys(changed).length) body.weights = changed;
  }
  return { body };
}

export function optionBody(form: Required<PollOptionInput>): Checked<PollOptionInput> {
  const title = form.title.trim();
  const link = form.link.trim();
  if (!title) return { error: 'Başlık yaz.' };
  if (link && !validLink(link)) {
    return { error: `Bağlantı http(s) adresi olmalı, en çok ${LINK_MAX} karakter.` };
  }
  return { body: { title, description: form.description, link } };
}

/** Whether core keeps `sent` as `kept`: outer blanks and line ends aside. */
function sameText(sent = '', kept = ''): boolean {
  const clean = (text: string) => text.replace(/\r\n?/g, '\n').trim();
  return clean(sent) === clean(kept);
}

/** The option core keeps for `sent`. */
export function sameOption(sent: PollOptionInput, kept: PollOptionInput): boolean {
  return (
    sameText(sent.title, kept.title) &&
    sameText(sent.description, kept.description) &&
    sameText(sent.link, kept.link)
  );
}

/** The poll core opened for `sent`: its close is kept to the minute, and members may have added. */
export function samePoll(sent: PollInput, kept: Poll): boolean {
  const minute = (iso = '') => Math.floor(new Date(iso).getTime() / 60_000);
  const { weights } = sent;
  return (
    sameText(sent.title, kept.title) &&
    sameText(sent.description, kept.description) &&
    sent.kind === kept.kind &&
    minute(sent.closesAt) === minute(kept.closesAt) &&
    [...(sent.scope ?? [])].sort().join() === [...kept.scope].sort().join() &&
    sent.membersMayAdd === kept.membersMayAdd &&
    sent.resultVisibility === kept.resultVisibility &&
    (!weights || VOTES.every(({ key }) => weights[key] === kept.weights?.[key])) &&
    (sent.options ?? []).every((option) => kept.options.some((row) => sameOption(option, row)))
  );
}

/** No answer came, or a gateway's instead of core's: what was sent may have been written. */
export function answerLost(error: unknown): boolean {
  return !(error instanceof ProblemError) || error.status >= 500;
}

/** What core refused, in Turkish. */
export function pollProblemMessage(error: unknown, fallback: string): string {
  if (error instanceof ProblemError) {
    switch (error.code) {
      case P.pollClosed:
        return 'Oylama kapandı.';
      case P.pollNotClosed:
        return 'Oylama henüz kapanmadı.';
      case P.pollArchived:
        return 'Oylama arşivde.';
      case P.pollNotArchived:
        return 'Oylama arşivde değil.';
      case P.pollHasVotes:
        return 'Oy verildikten sonra sayıların görünürlüğü değişmez.';
      case P.notInScope:
        return 'Bu oylamanın kapsamında değilsin.';
      case P.optionsClosed:
        return 'Bu oylamaya yalnız yönetenler ekleyebilir.';
      case P.optionUnknown:
        return 'Bu seçenek kaldırılmış.';
      case P.optionHasTask:
        return 'Bu seçeneğin zaten görevi var.';
      case P.tooFewOptions:
        return 'En az iki seçenek yaz.';
      case P.tooManyOptions:
        return `Oylamada en çok ${POLL_OPTIONS_MAX} seçenek olur.`;
      case P.tooManyOwnOptions:
        return `Bir oylamaya en çok ${POLL_OWN_OPTIONS_MAX} seçenek ekleyebilirsin.`;
      case P.taskDuePassed:
        return 'Son tarih geçmiş. İleri bir tarih seç.';
      case P.scopeInvalid:
      case P.directoryUnavailable:
        return taskProblemMessage(error, fallback);
    }
  }
  return coreProblemMessage(error, fallback);
}
