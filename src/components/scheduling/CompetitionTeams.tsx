'use client';

import { Button, FilterPills, MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import { Users } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { ReadFailure, ReasonNote } from '@/components/scheduling/CompetitionAdjustments';
import { CandidateList, useCandidates } from '@/components/scheduling/CompetitionCandidates';
import { unanswered } from '@/components/scheduling/CompetitionResults';
import { ProblemError } from '@/lib/api/core';
import {
  competitionsApi,
  takesEntrants,
  type Competition,
  type Entrant,
  type EntrantSettings,
} from '@/lib/api/competitions';
import { coreProblemMessage } from '@/lib/core-problems';
import { eventTabHref } from '@/lib/event-workspace';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const NAME_MAX = 100;
const NAME_REQUIRED = 'Takımın adını yaz.';
const MEMBER_REQUIRED = 'Takıma en az bir kişi ekle.';
const REASON_MAX = 1000;

type Limits = Pick<Competition, 'teamMin' | 'teamMax'>;

/** What a number of members outside the limits means; null within them. */
export function sizeNote(count: number, { teamMin, teamMax }: Limits): string | null {
  if (teamMin && count < teamMin) return `en az ${teamMin} olmalı`;
  if (teamMax && count > teamMax) return `en çok ${teamMax} olmalı`;
  return null;
}

/** Under the competition's name: "Takımlar yarışır · 2–4 kişilik"; null for one of people alone. */
export function entrantsLine({ entrantMode, teamMin, teamMax }: Competition): string | null {
  if (entrantMode === 'individual') return null;
  const range = teamMin && teamMax && teamMin !== teamMax ? `${teamMin}–${teamMax}` : null;
  const size =
    range ??
    (teamMin && teamMax
      ? String(teamMin)
      : teamMin
        ? `en az ${teamMin}`
        : teamMax
          ? `en çok ${teamMax}`
          : null);
  return [
    entrantMode === 'both' ? 'Kişiler ve takımlar yarışır' : 'Takımlar yarışır',
    size ? `${entrantMode === 'both' ? 'takımlar ' : ''}${size} kişilik` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

const MODES = [
  { value: 'individual', label: 'Bireysel' },
  { value: 'team', label: 'Takım' },
  { value: 'both', label: 'İkisi de' },
];

export type EntrantSettingsDraft = { mode: string; least: string; most: string };

/** The settings as the form starts with them. */
export const entrantSettingsOf = (competition?: Competition | null): EntrantSettingsDraft => ({
  mode: competition?.entrantMode ?? 'individual',
  least: String(competition?.teamMin ?? ''),
  most: String(competition?.teamMax ?? ''),
});

/** What of `draft` is new, for core; null when a limit is not a number it takes. */
export function entrantSettingsChange(
  draft: EntrantSettingsDraft,
  saved: EntrantSettingsDraft,
): EntrantSettings | null {
  const change: EntrantSettings = {};
  if (draft.mode !== saved.mode) change.entrantMode = draft.mode;
  // A competition of people has no use for the limits: what was typed goes nowhere
  if (draft.mode === 'individual') return change;
  const limit = (text: string) => {
    if (!text.trim()) return 0;
    const value = /^\d{1,3}$/.test(text.trim()) ? Number(text) : 0;
    return value >= 1 && value <= 100 ? value : null;
  };
  const [least, most] = [limit(draft.least), limit(draft.most)];
  if (least === null || most === null || (most > 0 && least > most)) return null;
  if (least !== limit(saved.least)) change.teamMin = least;
  if (most !== limit(saved.most)) change.teamMax = most;
  return change;
}

/** Who enters the competition, and how many a team should have. */
export function EntrantSettingsFields({
  draft,
  onChange,
  fixed,
}: {
  draft: EntrantSettingsDraft;
  onChange: (draft: EntrantSettingsDraft) => void;
  /** The mode is shown, not asked: core keeps it once there are entrants. */
  fixed: boolean;
}) {
  const noteId = useId();
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <FieldLabel>Kim yarışır</FieldLabel>
        {fixed ? (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            {MODES.find((mode) => mode.value === draft.mode)?.label} · katılımcı eklendiği için
            değişmez
          </p>
        ) : (
          <FilterPills
            aria-label="Kim yarışır"
            value={draft.mode}
            onValueChange={(mode) => onChange({ ...draft, mode })}
            options={MODES}
          />
        )}
      </div>
      {draft.mode === 'individual' ? null : (
        <div className="space-y-1">
          <div className="flex gap-3">
            {(
              [
                ['least', 'En az üye'],
                ['most', 'En çok üye'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex flex-col items-start gap-1">
                <FieldLabel>{label}</FieldLabel>
                <Field
                  inputMode="numeric"
                  maxLength={3}
                  aria-describedby={noteId}
                  className="w-24 tabular-nums"
                  value={draft[key]}
                  onChange={(typed) => onChange({ ...draft, [key]: typed.target.value })}
                />
              </label>
            ))}
          </div>
          <p id={noteId} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
            Boş bırakabilirsin. Dışında kalan takım eklenir, ilandan önce uyarı çıkar.
          </p>
        </div>
      )}
    </div>
  );
}

/** core's reason for a refused team, with the codes the panel can say better. */
function teamProblem(err: unknown): string {
  if (err instanceof ProblemError) {
    if (err.code === 'own_entrant')
      return 'Kendi takımını düzenleyemezsin, kendini de takıma ekleyemezsin; başka bir yönetici yapar.';
    if (err.code === 'entrant_mode')
      return 'Yarışmanın katılım biçimi değişmiş; artık takım eklenmiyor.';
    if (err.code === 'competition_status') return 'Yarışmanın durumu buna izin vermiyor.';
    if (err.code === 'ticket_taken') return 'Seçilenlerden biri zaten yarışmada; yeniden dene.';
    if (err.code === 'competition_invalid' && err.fields.reason === 'ticket_not_member')
      return 'Çıkaracağın kişi bu arada takımdan çıkmış; takım yenilendi.';
    if (err.code === 'competition_invalid' && err.fields.reason === 'ticket_invalid')
      return 'Seçilenlerden birinin geçerli bileti yok; yeniden dene.';
  }
  return coreProblemMessage(err, 'Takım kaydedilemedi');
}

/** Which team the drawer is for; `entrantId` null for a new one. */
export type TeamTarget = { entrantId: string | null };

/**
 * Makes a team of the event's registrations, or renames one and moves its members. A refusal
 * loses nothing that was typed; who can no longer be added is named and left out.
 */
export function TeamDrawer({
  competition,
  target,
  entrants,
  canReadTickets,
  onClose,
  onChanged,
  onLateFailure,
}: {
  competition: Competition;
  /** Null: closed. */
  target: TeamTarget | null;
  entrants: Entrant[];
  /** Whether the reader has the event's Katılımcılar. */
  canReadTickets: boolean;
  onClose: () => void;
  /** Reads the ranking and the entrants again. */
  onChanged: () => Promise<unknown>;
  /** A save that failed after its drawer was closed: said on the page. */
  onLateFailure: (message: string) => void;
}) {
  const notify = useNotify();
  // What the drawer was opened for stays in it while it closes
  const [shown, setShown] = useState<TeamTarget | null>(target);
  const [name, setName] = useState('');
  // Names, since a search may leave those picked out of the list
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // A second press in the same moment, before the button shows as disabled
  const sending = useRef(false);
  // One opening of the drawer: an answer that comes after it changes nothing in the next one
  const opening = useRef(0);
  const noteId = useId();
  const list = useRef<HTMLElement>(null);
  useEffect(
    () => () => {
      opening.current += 1;
      sending.current = false;
    },
    [target],
  );
  const team = entrants.find((one) => one.id === shown?.entrantId);
  if (target && target !== shown) {
    setShown(target);
    setName(entrants.find((one) => one.id === target.entrantId)?.displayName ?? '');
    setPicked(new Map());
    setLeaving(new Set());
    setReason('');
    setError(null);
    setSaving(false);
  }
  const fresh = shown?.entrantId === null;
  // Members come and go while entrants join; a name is corrected after that too
  const moves = takesEntrants(competition.status);
  const candidates = useCandidates(competition.id, target !== null && moves, false);

  const members = team?.members ?? [];
  // Whom another organizer took out meanwhile are not to be taken out again
  const out = members.filter((one) => leaving.has(one.ticketId));
  // And whom a lost answer did add are members now
  const added = [...picked].filter(([id]) => !members.some((one) => one.ticketId === id));
  const count = members.length - out.length + added.length;
  const size = sizeNote(count, competition);
  const newName = name.trim().replace(/\s+/g, ' ');
  const renamed = newName !== (team?.displayName ?? '');
  const changed = renamed || added.length > 0 || out.length > 0;
  // Closing asks first, and no link leaves the drawer meanwhile
  const unsaved = changed || Boolean(reason.trim());

  /** Leaves out whom core no longer takes, and says who and why; null when it could not be read. */
  async function leaveOutTaken(): Promise<string | null> {
    const all = await competitionsApi.candidates(competition.id).catch(() => null);
    if (!all) return null;
    const known = new Map(all.map((row) => [row.ticketId, row]));
    const names = (gone: (ticketId: string) => boolean) =>
      added.flatMap(([id, who]) => (gone(id) ? [who] : []));
    const taken = names((id) => known.get(id)?.entrant === true);
    const without = names((id) => !known.has(id));
    if (!taken.length && !without.length) return null;
    setPicked(new Map([...picked].filter(([id]) => known.get(id)?.entrant === false)));
    return [
      taken.length ? `Zaten yarışmada: ${taken.join(', ')}.` : '',
      without.length ? `Geçerli bileti yok: ${without.join(', ')}.` : '',
      'Seçimden çıkarıldı; kalanları kaydedebilirsin.',
    ]
      .filter(Boolean)
      .join(' ');
  }

  async function send() {
    if (sending.current || !shown) return;
    if (!newName) {
      setError(NAME_REQUIRED);
      return;
    }
    // The last member of a team that is withdrawn may leave it, for another one
    if (count === 0 && team?.status !== 'withdrawn') {
      setError(
        fresh
          ? MEMBER_REQUIRED
          : 'Takımda en az bir kişi kalmalı. Son üyeyi çıkarmak için önce takımı yarışmadan çek.',
      );
      return;
    }
    const turn = opening.current;
    const here = () => turn === opening.current;
    const tickets = added.map(([id]) => id);
    sending.current = true;
    setSaving(true);
    setError(null);
    try {
      if (shown.entrantId === null) {
        await competitionsApi.addTeam(competition.id, newName, tickets);
      } else {
        await competitionsApi.changeTeam(competition.id, shown.entrantId, {
          ...(renamed ? { teamName: newName } : {}),
          ...(tickets.length ? { addTicketIds: tickets } : {}),
          ...(out.length ? { removeTicketIds: out.map((one) => one.ticketId) } : {}),
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        });
      }
      notify.success(fresh ? `${newName}: takım eklendi` : `${newName}: takım kaydedildi`);
      if (here()) onClose();
      void onChanged();
    } catch (err) {
      const lost = unanswered(err);
      const why = lost
        ? 'Yanıt gelmedi; takım kaydedilmiş olabilir. Listeyi denetle.'
        : teamProblem(err);
      // What core has now first, then why
      const [left] = await Promise.all([
        here() && !lost && tickets.length ? leaveOutTaken() : null,
        onChanged(),
        here() ? candidates.readAgain() : null,
      ]);
      if (here()) setError(left ?? why);
      else onLateFailure(`${newName}: ${why}`);
    } finally {
      if (here()) {
        sending.current = false;
        setSaving(false);
      }
    }
  }

  return (
    <Drawer
      open={target !== null}
      onClose={onClose}
      title={fresh ? 'Takım ekle' : `${team?.displayName ?? 'Takım'}: düzenle`}
      dirty={!saving && unsaved}
      actions={
        <SaveButton
          type="button"
          // The keyboard stays on it while it waits
          focusableWhenDisabled
          disabled={saving || !changed}
          onClick={() => void send()}
        >
          {saving ? 'Kaydediliyor…' : 'Kaydet'}
        </SaveButton>
      }
    >
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      <label className="block space-y-1">
        <FieldLabel>Takım adı</FieldLabel>
        <Field
          value={name}
          maxLength={NAME_MAX}
          aria-invalid={error === NAME_REQUIRED}
          onChange={(typed) => setName(typed.target.value)}
        />
      </label>
      <section ref={list} tabIndex={-1} aria-label="Üyeler" className="space-y-1 outline-hidden">
        <h3 className="text-foreground text-sm font-semibold">Üyeler</h3>
        <p
          aria-live="polite"
          className={cn(size ? 'text-warning' : 'text-secondary-foreground', TEXT_SECONDARY)}
        >
          {[`${count} kişi`, size].filter(Boolean).join(', ')}
        </p>
        {members.length || added.length ? (
          <ul className="divide-border-subtle divide-y">
            {members.map((one) => (
              <MemberRow
                key={one.ticketId}
                name={one.displayName}
                note={leaving.has(one.ticketId) ? 'takımdan çıkacak' : null}
                action={!moves ? null : leaving.has(one.ticketId) ? 'Kalsın' : 'Çıkar'}
                onAction={() => {
                  const next = new Set(leaving);
                  if (!next.delete(one.ticketId)) next.add(one.ticketId);
                  setLeaving(next);
                }}
              />
            ))}
            {added.map(([id, who]) => (
              <MemberRow
                key={id}
                name={who}
                note={fresh ? null : 'eklenecek'}
                action="Çıkar"
                onAction={() => {
                  const next = new Map(picked);
                  next.delete(id);
                  setPicked(next);
                  // Their row goes away with its button
                  list.current?.focus();
                }}
              />
            ))}
          </ul>
        ) : null}
      </section>
      {fresh ? null : (
        <div className="space-y-1">
          <label className="block space-y-1">
            <FieldLabel>Neden (isteğe bağlı)</FieldLabel>
            <Field
              value={reason}
              maxLength={REASON_MAX}
              aria-describedby={noteId}
              onChange={(typed) => setReason(typed.target.value)}
            />
          </label>
          <ReasonNote id={noteId} />
        </div>
      )}
      {moves ? (
        <section
          ref={candidates.place}
          tabIndex={-1}
          aria-label="Kişi ekle"
          className="space-y-3 outline-hidden"
        >
          <h3 className="text-foreground text-sm font-semibold">Kişi ekle</h3>
          <CandidateList
            candidates={candidates}
            picked={picked}
            onPick={(row, on) => {
              const next = new Map(picked);
              if (on) next.set(row.ticketId, row.displayName);
              else next.delete(row.ticketId);
              setPicked(next);
            }}
            participantsHref={
              canReadTickets && !unsaved
                ? eventTabHref(competition.eventId, 'participants')
                : undefined
            }
          >
            {candidates.error ? (
              <ReadFailure message={candidates.error} onRetry={candidates.retry} />
            ) : null}
          </CandidateList>
        </section>
      ) : (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          Yarışma kapandığı için yalnız ad değişir.
        </p>
      )}
    </Drawer>
  );
}

function MemberRow({
  name,
  note,
  action,
  onAction,
}: {
  name: string;
  note: string | null;
  /** Null for who may not change it. */
  action: string | null;
  onAction: () => void;
}) {
  return (
    <li className="flex min-h-11 items-center gap-3 py-1 text-sm">
      <span className="text-foreground min-w-0 flex-1 break-words">
        {name}
        {note ? <span className="text-secondary-foreground"> · {note}</span> : null}
      </span>
      {action ? (
        <Button
          className={cn('shrink-0', BUTTON_TEXT)}
          size="sm"
          variant="outline"
          aria-label={`${name}: ${action.toLocaleLowerCase('tr-TR')}`}
          onClick={onAction}
        >
          {action}
        </Button>
      ) : null}
    </li>
  );
}

/** The way to edit a team, for its row's menu. */
export function teamMenuItem(entrantId: string, onEdit: (target: TeamTarget) => void) {
  return (
    <MenuItem key="team" icon={Users} onClick={() => onEdit({ entrantId })}>
      Takımı düzenle…
    </MenuItem>
  );
}
