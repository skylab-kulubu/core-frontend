'use client';

import { Button, Progress, cn } from '@skylab-kulubu/skylcn-ui';
import { useId, type ReactNode } from 'react';
import { TaskText } from '@/components/workspace/TaskText';
import type { Poll, PollOption, VoteValue } from '@/lib/api/workspaces';
import { VOTES } from '@/lib/team-polls';
import { lineName } from '@/lib/team-workspace';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const CARD = 'border-border-subtle flex min-w-0 flex-col gap-2 rounded-lg border p-3';

/** Who proposed it, what it says and where it leads. */
function About({ option }: { option: PollOption }) {
  return (
    <>
      <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
        Ekleyen: {lineName(option.proposedBy)}
      </p>
      <TaskText text={option.description} />
      {option.link ? (
        <a
          href={option.link}
          target="_blank"
          rel="noreferrer noopener"
          className={cn('text-skylab-300 break-all hover:underline', TEXT_SECONDARY)}
        >
          {option.link}
        </a>
      ) : null}
    </>
  );
}

/** An idea: its score and counts, and the reader's own Destek, Nötr or Karşı. */
function Idea({
  poll,
  option,
  onVote,
  action,
}: {
  poll: Poll;
  option: PollOption;
  onVote: (optionId: string, value: VoteValue) => void;
  action: ReactNode;
}) {
  const own = VOTES.find((vote) => vote.value === option.mine);
  return (
    <li className={CARD}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-foreground-strong text-base font-medium break-words">
            {option.title}
          </h3>
          {option.result ? (
            <p className={cn('text-secondary-foreground tabular-nums', TEXT_SECONDARY)}>
              <strong className="text-foreground">{option.result.score} puan</strong>
              {VOTES.map((vote) => ` · ${vote.label} ${option.result?.[vote.key] ?? 0}`)}
            </p>
          ) : null}
        </div>
        {action}
      </div>
      <About option={option} />
      {poll.can.vote ? (
        <div
          role="group"
          aria-label={`${option.title}: oyun`}
          className="grid grid-cols-3 gap-2 sm:flex"
        >
          {VOTES.map((vote) => {
            const chosen = option.mine === vote.value;
            return (
              <Button
                key={vote.key}
                size="sm"
                variant={chosen ? 'primary' : 'outline'}
                className={BUTTON_TEXT}
                aria-pressed={chosen}
                onClick={() => onVote(option.id, chosen ? null : vote.value)}
              >
                {vote.label}
              </Button>
            );
          })}
        </div>
      ) : own ? (
        <p className={cn('text-foreground', TEXT_SECONDARY)}>Oyun: {own.label}</p>
      ) : null}
    </li>
  );
}

/** A choice: its share of the voters, and the reader's own box, or button where only one goes. */
function Choice({
  poll,
  option,
  onVote,
  action,
}: {
  poll: Poll;
  option: PollOption;
  onVote: (optionId: string, value: VoteValue) => void;
  action: ReactNode;
}) {
  const id = useId();
  const chosen = option.mine === 1;
  const ticks = poll.can.vote && poll.kind === 'multi';
  const count = option.result?.support ?? 0;
  const share = poll.voters ? Math.round((count / poll.voters) * 100) : 0;
  return (
    <li className={cn(CARD, chosen && 'border-skylab-400')}>
      <div className="flex min-w-0 items-start justify-between gap-2">
        {ticks ? (
          <label
            htmlFor={id}
            className="text-foreground-strong flex min-w-0 flex-1 items-start gap-2 font-medium break-words"
          >
            <input
              id={id}
              type="checkbox"
              className="accent-skylab-400 mt-1 size-4 shrink-0"
              checked={chosen}
              onChange={(event) => onVote(option.id, event.target.checked ? 1 : null)}
            />
            <span className="min-w-0 break-words">{option.title}</span>
          </label>
        ) : (
          <h3 className="text-foreground-strong min-w-0 text-base font-medium break-words">
            {option.title}
          </h3>
        )}
        {action}
      </div>
      {option.result ? (
        <Progress value={share} label={`${count} oy`} showValue aria-valuetext={`%${share}`} />
      ) : null}
      <About option={option} />
      {chosen && !ticks ? (
        <p className={cn('text-foreground', TEXT_SECONDARY)}>Bunu seçtin</p>
      ) : null}
      {/* Not radios: an arrow key would vote for each one it passes */}
      {poll.can.vote && !ticks ? (
        <Button
          size="sm"
          variant="outline"
          className={cn(BUTTON_TEXT, 'self-start')}
          aria-label={`${option.title}: ${chosen ? 'oyumu geri al' : 'oy ver'}`}
          onClick={() => onVote(option.id, chosen ? null : 1)}
        >
          {chosen ? 'Oyumu geri al' : 'Oy ver'}
        </Button>
      ) : null}
    </li>
  );
}

/**
 * A poll's options in core's order (the highest score first). Who may vote does it here, and
 * takes the vote back with the same button or box; everybody else only reads.
 */
export function PollOptions({
  poll,
  onVote,
  action,
}: {
  poll: Poll;
  onVote: (optionId: string, value: VoteValue) => void;
  /** What the reader may do with an option, beside its title. */
  action: (option: PollOption) => ReactNode;
}) {
  const Row = poll.kind === 'ideas' ? Idea : Choice;
  return (
    <ul aria-label={poll.kind === 'ideas' ? 'Fikirler' : 'Seçenekler'} className="space-y-3">
      {poll.options.map((option) => (
        <Row key={option.id} poll={poll} option={option} onVote={onVote} action={action(option)} />
      ))}
    </ul>
  );
}
