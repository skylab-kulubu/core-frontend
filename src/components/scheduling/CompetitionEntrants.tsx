'use client';

import { MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import { Ban, LogOut, RotateCcw } from 'lucide-react';
import { useCallback, useId, useRef, type ReactNode } from 'react';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { RowMenu } from '@/components/chrome/ListPage';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { StatusChip } from '@/components/chrome/StatusChip';
import { ReadFailure, ReasonNote, useRead } from '@/components/scheduling/CompetitionAdjustments';
import { ProblemError } from '@/lib/api/core';
import {
  competitionsApi,
  isTeam,
  type Entrant,
  type EntrantMove,
  type Leaderboard,
} from '@/lib/api/competitions';
import { when } from '@/lib/competition-scoring';
import { coreProblemMessage } from '@/lib/core-problems';
import { MemberNames } from '@/components/scheduling/CompetitionResults';
import type { ConfirmRequest } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

type Who = Pick<Entrant, 'id' | 'displayName' | 'kind'>;

const REASON_REQUIRED = 'Neden gerekli.';

const isOut = ({ status }: Entrant) => status === 'withdrawn' || status === 'disqualified';

/** Everyone added to the competition on screen, read again whenever its ranking is. */
export function useEntrants(competitionId: string | null, board: Leaderboard | null) {
  const load = useCallback(
    async () => (competitionId ? competitionsApi.entrants(competitionId) : []),
    [competitionId],
  );
  const entrants = useRead<Entrant[]>(load, board !== null, board);
  // Those of the competition shown before are not this one's
  const all = (entrants.found ?? []).filter((one) => one.competitionId === competitionId);
  return { ...entrants, all, out: all.filter(isOut) };
}

const MOVES: Record<
  EntrantMove,
  { ask: string; description: string; action: string; done: string; failure: string }
> = {
  withdraw: {
    ask: 'yarışmadan çekilsin mi?',
    description: 'Sıralamadan çıkar; puanları silinmez.',
    action: 'Yarışmadan çek',
    done: 'yarışmadan çekildi',
    failure: 'Yarışmacı çekilemedi',
  },
  disqualify: {
    ask: 'diskalifiye edilsin mi?',
    description: 'Sıralamaya girmez; puanları silinmez.',
    action: 'Diskalifiye et',
    done: 'diskalifiye edildi',
    failure: 'Yarışmacı diskalifiye edilemedi',
  },
  reinstate: {
    ask: 'yarışmaya yeniden alınsın mı?',
    description: 'Puanlarıyla sıralamaya döner.',
    action: 'Yeniden al',
    done: 'yarışmaya yeniden alındı',
    failure: 'Yarışmacı yeniden alınamadı',
  },
};

function moveProblem(err: unknown, fallback: string, team: boolean): string {
  if (err instanceof Error && err.message === REASON_REQUIRED) return REASON_REQUIRED;
  if (err instanceof ProblemError) {
    switch (err.code) {
      case 'entrant_status':
        return `Bu ${team ? 'takımın' : 'kişinin'} durumu bu arada değişmiş; liste yenilendi.`;
      case 'entrant_ticket_inactive':
        return team
          ? 'Takımda bileti iptal edilmiş biri var; önce onu takımdan çıkar.'
          : 'Bu kişinin bileti iptal edilmiş; yarışmaya yeniden alınamaz.';
      case 'competition_invalid':
        // Its last member left while it was withdrawn
        if (err.fields.reason === 'team_empty') return 'Takımda kimse yok; önce üye ekle.';
        break;
      case 'own_entrant':
        return `Kendi ${team ? 'takımının durumunu' : 'durumunu'} değiştiremezsin; başka bir yönetici değiştirir.`;
    }
  }
  return coreProblemMessage(err, fallback);
}

/** Asks why, then takes an entrant out of the competition or back into it. */
export function useEntrantMove({
  competitionId,
  confirm,
  onDone,
  place,
}: {
  competitionId: string | null;
  confirm: (request: ConfirmRequest) => void;
  /** Reads the ranking and the entrants again. */
  onDone: () => Promise<unknown>;
  /** The person's row goes away with their status: the keyboard goes on from where they are now. */
  place: (entrantId: string) => HTMLElement | null;
}) {
  const notify = useNotify();
  const reason = useRef('');
  const noteId = useId();
  return (who: Who, move: EntrantMove) => {
    if (!competitionId) return;
    const text = MOVES[move];
    reason.current = '';
    confirm({
      title: `${who.displayName} ${text.ask}`,
      description: text.description,
      content: (
        <div className="space-y-1">
          <label className="block space-y-1">
            <FieldLabel>Neden</FieldLabel>
            <Field
              autoFocus
              maxLength={1000}
              aria-describedby={noteId}
              onChange={(change) => {
                reason.current = change.target.value;
              }}
            />
          </label>
          <ReasonNote id={noteId} />
        </div>
      ),
      actionLabel: text.action,
      destructive: move !== 'reinstate',
      failure: (err) => moveProblem(err, text.failure, isTeam(who)),
      focusAfter: () => place(who.id),
      onConfirm: async () => {
        const why = reason.current.trim();
        if (!why) throw new Error(REASON_REQUIRED);
        try {
          await competitionsApi.moveEntrant(competitionId, who.id, move, why);
        } finally {
          await onDone();
        }
        notify.success(`${who.displayName} ${text.done}`);
      },
    });
  };
}

/**
 * Who is out of the ranking, with their status and its reason. Nothing without any, so nothing
 * over a core that does not take entrants out.
 */
export function EntrantsOut({
  entrants,
  known,
  editable,
  onMove,
  hiddenNote,
  teamItem = () => null,
  hideItem,
}: {
  entrants: ReturnType<typeof useEntrants>;
  /** Whether there may be some: a failed read is said only then. */
  known: boolean;
  editable: boolean;
  onMove: (who: Who, move: EntrantMove) => void;
  /** Said under a person whose name the published results do not show. */
  hiddenNote: ReactNode;
  /** The menu's way to edit a team, which it may be while it is out; null for a person. */
  teamItem?: (one: Entrant) => ReactNode;
  /** The menu's way to hide a name; null for who may not, or a name already hidden. */
  hideItem: (one: Entrant) => ReactNode;
}) {
  const { out, retry, place } = entrants;
  const error = known ? entrants.error : null;
  if (!out.length && !error) return null;
  return (
    <div ref={place} tabIndex={-1} className="outline-hidden">
      <ObjectCard title="Yarışmadan çıkanlar">
        {error ? (
          <ReadFailure
            message={coreProblemMessage(error, 'Yarışmadan çıkanlar yüklenemedi')}
            onRetry={retry}
          />
        ) : null}
        {out.length ? (
          <ul aria-label="Yarışmadan çıkanlar" className="divide-border-subtle divide-y">
            {out.map((one) => (
              <li
                key={one.id}
                data-entrant={one.id}
                className="flex items-center gap-3 py-2 text-sm"
              >
                <div className="min-w-0 flex-1 break-words">
                  <p className="text-foreground flex flex-wrap items-center gap-x-2 gap-y-1">
                    {one.displayName}
                    <StatusChip
                      kind={one.status === 'disqualified' ? 'cancelled' : 'neutral'}
                      label={one.status === 'disqualified' ? 'Diskalifiye' : 'Çekildi'}
                    />
                  </p>
                  <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                    {[one.statusReason, one.statusChangedAt && when(one.statusChangedAt)]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {isTeam(one) ? <MemberNames members={one.members} /> : null}
                  {one.nameHidden ? hiddenNote : null}
                </div>
                {editable || hideItem(one) ? (
                  <RowMenu rowName={one.displayName}>
                    {editable ? (
                      <MenuItem icon={RotateCcw} onClick={() => onMove(one, 'reinstate')}>
                        Yeniden al…
                      </MenuItem>
                    ) : null}
                    {editable ? teamItem(one) : null}
                    {editable && one.status === 'withdrawn' ? (
                      <MenuItem icon={Ban} destructive onClick={() => onMove(one, 'disqualify')}>
                        Diskalifiye et…
                      </MenuItem>
                    ) : null}
                    {hideItem(one)}
                  </RowMenu>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </ObjectCard>
    </div>
  );
}

/** A ranked person's, or team's, ways out of the competition, for their row's menu. */
export function outItems(who: Who, onMove: (who: Who, move: EntrantMove) => void) {
  return [
    <MenuItem key="withdraw" icon={LogOut} onClick={() => onMove(who, 'withdraw')}>
      Yarışmadan çek…
    </MenuItem>,
    <MenuItem key="disqualify" icon={Ban} destructive onClick={() => onMove(who, 'disqualify')}>
      Diskalifiye et…
    </MenuItem>,
  ];
}
