'use client';

import { FilterPills, cn } from '@skylab-kulubu/skylcn-ui';
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { SaveButton } from '@/components/chrome/SaveButton';
import { MoreRows } from '@/components/scheduling/CompetitionImportDrawer';
import { MemberNames } from '@/components/scheduling/CompetitionResults';
import {
  REASON_REQUIRED,
  ReasonField,
  unanswered,
  useDrawerSave,
} from '@/components/scheduling/CompetitionScoring';
import type { Stage } from '@/lib/api/competition-questions';
import {
  advancedFrom,
  meets,
  stageIn,
  stageName,
  stagesApi,
  type AdvanceInput,
  type AdvanceRule,
  type Advancement,
} from '@/lib/api/competition-stages';
import {
  formatPoints,
  parsePoints,
  pointsProblem,
  pointsText,
  type Competition,
  type EntrantWords,
  type LeaderboardRow,
  type TableView,
} from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { coreProblemMessage } from '@/lib/core-problems';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const RULES: { value: AdvanceRule; label: string }[] = [
  { value: 'top_n', label: 'İlk sıralar' },
  { value: 'threshold', label: 'Eşik puan' },
  { value: 'manual', label: 'Elle seç' },
];
/** How many of a long list are drawn at first, and by each "Daha fazla". */
const SHOWN = 100;
const N_MAX = 10_000;
const N_INVALID = '1 ile 10000 arasında bir sayı yaz.';

/** core's reason for a refused advancement. */
function advanceProblem(err: unknown): string {
  if (unanswered(err))
    return 'Yanıt gelmedi; geçiş yazılmış olabilir. Ekrandaki duruma bak, yoksa yeniden dene.';
  if (err instanceof ProblemError) {
    switch (err.code) {
      case 'advance_changed':
        return 'Sıralama bu arada değişti; geçiş yapılmadı. Yeni listeye bakıp yeniden onayla.';
      case 'stage_advanced':
        return 'Bu aşamadan geçiş yapılmış. Değiştirmek için önce onu geri al.';
      case 'no_next_stage':
        return 'Sonraki aşama arşivlenmiş; geçiş yapılmadı.';
      case 'nobody_advances':
        return 'Bu kurala uyan kimse yok.';
      case 'own_entrant':
        return 'Kendini ya da takımını elle seçemezsin; başka bir yönetici seçer.';
      case 'unknown_entrant':
        return 'Seçilenlerden biri artık yarışmada değil; liste yenilendi.';
      case 'competition_status':
        return 'Yarışma iptal edilmiş; geçiş yapılmaz.';
    }
  }
  return coreProblemMessage(err, 'Geçiş yapılamadı');
}

/** Whether nothing of the Stage's table is seen outside any more, whoever goes on to it. */
const standsStill = ({ status }: Competition, { visibility, freezeAt }: Stage) =>
  status === 'closed' ||
  (visibility === 'frozen' && freezeAt !== undefined && Date.parse(freezeAt) <= Date.now());

/** What the advancement does to the table outside, where it shows one now. */
function tableNote(competition: Competition, next: Stage, view: TableView | undefined) {
  if (!view || view.audience === 'nobody' || view.state === 'published') return null;
  const of = stageIn(competition.stages, next, 'of');
  if (standsStill(competition, next)) return 'Dışarıdaki tablo ilana kadar bu aşamanınki kalır.';
  return next.visibility === 'hidden'
    ? `Geçişten sonra dışarıda tablo görünmez: ${of} tablosu gizli.`
    : `Geçişten sonra dışarıda ${of} tablosu görünür.`;
}

/** Whether the Stage's own choice opens its table outside. */
const opens = ({ publicResults }: Competition, { visibility }: Stage) =>
  visibility === 'participants' ||
  (visibility !== undefined && visibility !== 'hidden' && publicResults !== false);

/** What taking the advancement `from` → `to` back does to the table outside, where one shows then. */
export function revokedTableNote(
  competition: Competition,
  from: Stage,
  to: Stage,
  view: TableView | undefined,
) {
  if (competition.status !== 'running' || view?.stageId !== to.id || view.state === 'published')
    return null;
  // core goes on showing a table that stands still
  if (standsStill(competition, to) || !opens(competition, from)) return null;
  // Open by its own choice and still seen by nobody: the Event keeps both closed
  if (view.audience === 'nobody' && opens(competition, to)) return null;
  return `Geri alınca dışarıda ${stageIn(competition.stages, from, 'of')} tablosu görünür.`;
}

function EntrantRow({ row, note }: { row: LeaderboardRow; note?: string | null }) {
  return (
    <>
      <span className="text-secondary-foreground w-7 shrink-0 tabular-nums">{row.rank ?? '—'}</span>
      <span className="min-w-0 flex-1 break-words">
        <span className="text-foreground block">{row.displayName}</span>
        <MemberNames members={row.members} />
        {note ? <span className={cn('text-warning block', TEXT_SECONDARY)}>{note}</span> : null}
      </span>
      <span className="text-secondary-foreground shrink-0 tabular-nums">
        {row.score === null ? 'puanı yok' : formatPoints(row.score)}
      </span>
    </>
  );
}

const ROW = 'flex min-h-11 items-center gap-3 px-3 py-2 text-sm';

function EntrantList({
  title,
  rows,
  children,
}: {
  title: string;
  rows: LeaderboardRow[];
  children: (row: LeaderboardRow) => ReactNode;
}) {
  const id = useId();
  const [shown, setShown] = useState(SHOWN);
  if (!rows.length) return null;
  return (
    <section className="space-y-1">
      <h3 id={id} className="text-foreground text-sm font-semibold">
        {title}
      </h3>
      <ul
        aria-labelledby={id}
        className="border-border-subtle divide-border-subtle divide-y rounded-lg border"
      >
        {rows.slice(0, shown).map((row) => (
          <li key={row.entrantId}>{children(row)}</li>
        ))}
      </ul>
      <MoreRows
        left={rows.length - shown}
        name={title}
        onMore={() => setShown((now) => now + SHOWN)}
      />
    </section>
  );
}

/**
 * Takes Entrants to the next Stage: who goes on and who does not are listed as the rule is typed,
 * and what is sent is that list. When others meet the rule by then nothing is written; the new list
 * waits for another press.
 */
export function AdvanceDrawer({
  competition,
  stage,
  next,
  rows,
  view,
  stale,
  past,
  words,
  open,
  onClose,
  onChanged,
  focusAfter,
}: {
  competition: Competition;
  stage: Stage;
  next: Stage;
  /** The Stage's ranking, on the page behind. */
  rows: LeaderboardRow[];
  /** The table outside now. */
  view?: TableView;
  /** The ranking could not be read again: the list may be an old one. */
  stale: boolean;
  /** The competition's advancements, latest first, those taken back too. */
  past: Advancement[];
  words: EntrantWords;
  open: boolean;
  onClose: () => void;
  /** Reads the ranking and the advancements again. */
  onChanged: () => Promise<unknown>;
  /** The button that opened it goes away with a written advancement. */
  focusAfter: () => HTMLElement | null;
}) {
  const notify = useNotify();
  const noteId = useId();
  const [rule, setRule] = useState<AdvanceRule>('top_n');
  const [n, setN] = useState('');
  const [threshold, setThreshold] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [reason, setReason] = useState('');
  // Whom a refused try would have taken: what differs since is said on their rows
  const [tried, setTried] = useState<ReadonlySet<string> | null>(null);
  const written = useRef(false);
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      // Taken back to be made again: by the same rule
      const last = past.find((one) => one.stageId === stage.id);
      setRule(last?.rule ?? 'top_n');
      setN(last?.n === undefined ? '' : String(last.n));
      setThreshold(pointsText(last?.threshold ?? null));
      setPicked(new Set(last?.rule === 'manual' ? last.entrantIds : []));
      setReason('');
      setTried(null);
    }
  }
  const { saving, error, setError, save } = useDrawerSave(open);

  const places = /^\d{1,5}$/.test(n.trim()) ? Number(n) : 0;
  const least = parsePoints(threshold);
  const told =
    rule === 'manual' || (rule === 'top_n' ? places >= 1 && places <= N_MAX : least !== null);
  const asked = {
    rule,
    ...(rule === 'top_n' ? { n: places } : {}),
    ...(rule === 'threshold' ? { threshold: least ?? undefined } : {}),
    entrantIds: [...picked],
  };
  const going = told ? meets(rows, asked) : [];
  const goes = new Set(going.map((row) => row.entrantId));
  const staying = rows.filter((row) => !goes.has(row.entrantId));
  const last = going.at(-1)?.rank ?? null;
  const tied = going.filter((row) => row.rank === last);
  // More than were asked for: the last place is shared
  const crosses = rule === 'top_n' && going.length > places;
  const advanced = advancedFrom(past, stage.id) !== undefined;
  const outside = tableNote(competition, next, view);
  // The rule has nothing to say of them; by hand they may go on
  const unscored = going.length ? staying.filter((row) => row.score === null).length : 0;

  /** A changed rule is another question: what an earlier try was refused for is over. */
  function change(set: () => void) {
    set();
    setTried(null);
    setError(null);
  }

  /** Whether the advancement of a request that got no answer was written. */
  async function landed(body: AdvanceInput) {
    const list = await stagesApi.advancements(competition.id).catch(() => null);
    const made = advancedFrom(list ?? [], stage.id);
    return (
      made !== undefined &&
      made.rule === body.rule &&
      made.reason === body.reason &&
      made.entrantIds.length === body.entrantIds.length
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || stale || advanced) return;
    if (!told) {
      setError(
        rule === 'top_n'
          ? N_INVALID
          : threshold.trim()
            ? pointsProblem(threshold)
            : 'Eşik puanı yaz.',
      );
      return;
    }
    if (!going.length) {
      setError(rule === 'manual' ? 'Geçecekleri seç.' : 'Bu kurala uyan kimse yok.');
      return;
    }
    if (!reason.trim()) {
      setError(REASON_REQUIRED);
      return;
    }
    const body: AdvanceInput = { ...asked, entrantIds: [...goes], reason: reason.trim() };
    const done = await save(
      async () => {
        try {
          await stagesApi.advance(competition.id, stage.id, body);
        } catch (err) {
          const lost = unanswered(err) && (await landed(body));
          if (err instanceof ProblemError && err.code === 'advance_changed') setTried(goes);
          if (!lost) {
            await onChanged();
            throw err;
          }
        }
        void onChanged();
        notify.success(
          `${going.length} ${words.one} ${stageIn(competition.stages, next, 'to')} geçti`,
        );
      },
      { failed: `${stageName(competition.stages, stage)}: geçiş yapılamadı`, why: advanceProblem },
    );
    if (!done) return;
    written.current = true;
    onClose();
  }

  const noteOf = (row: LeaderboardRow) => {
    if (tried && goes.has(row.entrantId) !== tried.has(row.entrantId))
      return goes.has(row.entrantId) ? 'Bu arada girdi' : 'Bu arada çıktı';
    return crosses && row.rank === last ? `${last}. sırayı paylaşıyor` : null;
  };
  const of = (list: LeaderboardRow[]) => `${list.length} ${words.one}`;
  const to = stageIn(competition.stages, next, 'to');
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={`${to} geçiş`}
      dirty={!saving && Boolean(reason.trim() || (rule === 'manual' && picked.size))}
      finalFocus={() => {
        if (!written.current) return null;
        written.current = false;
        return focusAfter();
      }}
    >
      <form className="space-y-3" noValidate onSubmit={(event) => void submit(event)}>
        <FilterPills
          aria-label="Kural"
          value={rule}
          onValueChange={(value) => change(() => setRule(value as AdvanceRule))}
          options={RULES}
        />
        {rule === 'manual' ? null : (
          <label className="flex flex-col items-start gap-1">
            <FieldLabel>{rule === 'top_n' ? `İlk kaç ${words.one}` : 'En az kaç puan'}</FieldLabel>
            <Field
              key={rule}
              inputMode={rule === 'top_n' ? 'numeric' : 'decimal'}
              aria-describedby={crosses ? noteId : undefined}
              className="w-32 tabular-nums"
              value={rule === 'top_n' ? n : threshold}
              onChange={(typed) =>
                change(() => (rule === 'top_n' ? setN : setThreshold)(typed.target.value))
              }
            />
          </label>
        )}
        {crosses ? (
          <p id={noteId} className={cn('text-warning', TEXT_SECONDARY)}>
            {last}. sırayı {tied.length} {words.one} paylaşıyor: ilk {places} yerine {going.length}{' '}
            {words.one} geçer. Azaltmak için önce eşitlik kararı ver.
          </p>
        ) : null}
        {unscored ? (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            Puanı olmayan {unscored} {words.one} elenir.
          </p>
        ) : null}
        {outside ? (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>{outside}</p>
        ) : null}
        <ReasonField value={reason} onChange={setReason} />
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        {stale ? (
          <DrawerProblem>Sıralama okunamadı; liste eski olabilir. Sayfayı yenile.</DrawerProblem>
        ) : null}
        <SaveButton focusableWhenDisabled disabled={saving || stale || advanced}>
          {saving
            ? 'Geçiş yapılıyor…'
            : going.length
              ? `Geçiş yap: ${going.length} ${words.one}`
              : 'Geçiş yap'}
        </SaveButton>
        {rule === 'manual' ? (
          <EntrantList title={`Geçecekler · ${of(going)}`} rows={rows}>
            {(row) => (
              <label className={cn('hover:bg-accent cursor-pointer', ROW)}>
                <input
                  type="checkbox"
                  className="accent-skylab-400 size-4 shrink-0"
                  aria-label={row.displayName}
                  checked={picked.has(row.entrantId)}
                  onChange={(tick) => {
                    const now = new Set(picked);
                    if (tick.target.checked) now.add(row.entrantId);
                    else now.delete(row.entrantId);
                    change(() => setPicked(now));
                  }}
                />
                <EntrantRow row={row} />
              </label>
            )}
          </EntrantList>
        ) : told ? (
          <>
            <EntrantList title={`Geçer · ${of(going)}`} rows={going}>
              {(row) => (
                <div className={ROW}>
                  <EntrantRow row={row} note={noteOf(row)} />
                </div>
              )}
            </EntrantList>
            <EntrantList title={`Elenir · ${of(staying)}`} rows={staying}>
              {(row) => (
                <div className={ROW}>
                  <EntrantRow row={row} note={noteOf(row)} />
                </div>
              )}
            </EntrantList>
          </>
        ) : null}
      </form>
    </Drawer>
  );
}
