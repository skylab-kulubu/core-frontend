'use client';

import { Button, Notice, buttonVariants, cn } from '@skylab-kulubu/skylcn-ui';
import { Copy, ExternalLink } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { SaveButton } from '@/components/chrome/SaveButton';
import { StatusChip } from '@/components/chrome/StatusChip';
import { DatePicker } from '@/components/forms/DatePicker';
import {
  CHANGED_UNREAD,
  REASON_REQUIRED,
  ReasonField,
  SavedNow,
  isStageChanged,
  scoringProblem,
  unanswered,
  useDrawerSave,
} from '@/components/scheduling/CompetitionScoring';
import { isJudged, isPredicted, questionsApi, type Stage } from '@/lib/api/competition-questions';
import { stageIn } from '@/lib/api/competition-stages';
import {
  VISIBILITY_LABELS,
  forgetReads,
  type Competition,
  type Leaderboard,
  type TableView,
  type TableVisibility,
} from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { when } from '@/lib/competition-scoring';
import { outsideStage, publicTableHref, tableRuleOf, tableStanding } from '@/lib/competition-table';
import { toDatetimeLocal, toRfc3339 } from '@/lib/datetime-local';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

const HINTS: Record<TableVisibility, string> = {
  hidden: 'Yalnız yöneticiler görür.',
  live: 'Yazılan puan hemen görünür.',
  frozen: 'O andan sonra yazılanlar ilana kadar görünmez.',
  participants: 'Hesabıyla giriş yapan yarışmacı canlı görür.',
};
const VISIBILITIES = Object.keys(VISIBILITY_LABELS) as TableVisibility[];

type Choice = { visibility: TableVisibility; freezeAt: string };

/** What the Stage has now, its moment as the date field writes it. */
const choiceOf = ({ visibility = 'hidden', freezeAt }: Stage): Choice => ({
  visibility,
  freezeAt: toDatetimeLocal(freezeAt),
});

const sameChoice = (a: Choice, b: Choice) =>
  a.visibility === b.visibility && (a.visibility !== 'frozen' || a.freezeAt === b.freezeAt);

/** "Herkes, bir ana kadar (23 Ara 17:30)". */
const choiceText = ({ visibility, freezeAt }: Choice) =>
  `${VISIBILITY_LABELS[visibility]}${visibility === 'frozen' && freezeAt ? ` (${when(toRfc3339(freezeAt)!)})` : ''}`;

/** A moment of the date field. */
const momentOf = (freezeAt: string) => Date.parse(toRfc3339(freezeAt) ?? '');

/** When the table may freeze: within the contest's time, where it has one. */
function freezeWindow({ startsAt, endsAt }: Stage): string | null {
  if (startsAt && endsAt) return `${when(startsAt)} ile ${when(endsAt)} arasında olmalı.`;
  if (startsAt) return `${when(startsAt)} ya da sonrası olmalı.`;
  return endsAt ? `${when(endsAt)} ya da öncesi olmalı.` : null;
}

const outsideWindow = ({ startsAt, endsAt }: Stage, freezeAt: string) => {
  const at = momentOf(freezeAt);
  return (
    (startsAt !== undefined && at < Date.parse(startsAt)) ||
    (endsAt !== undefined && at > Date.parse(endsAt))
  );
};

/** Whether the change shows what a freeze that has passed keeps back. */
function reveals({ status, latestResult }: Competition, from: Choice, to: Choice): boolean {
  if (from.visibility !== 'frozen' || momentOf(from.freezeAt) > Date.now()) return false;
  if ((status !== 'running' && status !== 'closed') || latestResult) return false;
  return to.visibility === 'frozen'
    ? momentOf(to.freezeAt) > momentOf(from.freezeAt)
    : to.visibility !== 'hidden';
}

function why(err: unknown): string {
  if (unanswered(err)) return 'Yanıt gelmedi; ayar değişmiş olabilir. Yeniden kaydedebilirsin.';
  if (err instanceof ProblemError) {
    if (err.code === 'competition_status') return 'Yarışma iptal edilmiş; bu ayar değişmez.';
    if (err.code === 'stage_changed')
      return 'Yarışmanın ayarları bu arada değişti. Güncel hâline bakıp yeniden kaydet.';
  }
  return scoringProblem(err, 'Ayar kaydedilemedi');
}

/** Who sees the table until the result is published, and when it stops moving for them. */
function VisibilityDrawer({
  competition,
  stage,
  open,
  onClose,
  onSaved,
  onRefused,
}: {
  competition: Competition;
  stage: Stage;
  open: boolean;
  onClose: () => void;
  onSaved: (competition: Competition) => void;
  /** Reads the competition again, which changed under the drawer or may have; whether it could. */
  onRefused: () => Promise<boolean>;
}) {
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const group = useId();
  const saved = choiceOf(stage);
  const [draft, setDraft] = useState(saved);
  // What the draft was made on
  const [base, setBase] = useState(saved);
  // Somebody else has saved another choice since: said beside the one made here
  const [clash, setClash] = useState(false);
  const [reason, setReason] = useState('');
  // core wants a reason this page did not know of yet
  const [asked, setAsked] = useState(false);
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      setDraft(saved);
      setBase(saved);
      setClash(false);
      setReason('');
      setAsked(false);
    }
  } else if (open && !sameChoice(base, saved)) {
    if (sameChoice(draft, base)) setDraft(saved);
    else setClash(true);
    setBase(saved);
  }
  const { saving, error, setError, save } = useDrawerSave(open);
  const dirty = !sameChoice(draft, saved);
  const asks = asked || competition.status === 'running' || competition.status === 'closed';
  const freezes = draft.visibility === 'frozen';
  const limits = freezeWindow(stage);

  async function write() {
    let reread = true;
    const done = await save(
      async () => {
        try {
          onSaved(
            await questionsApi.updateStage(competition.id, stage.id, {
              visibility: draft.visibility,
              ...(freezes
                ? {
                    // The field has no seconds: a moment left as it was goes back whole
                    freezeAt:
                      draft.freezeAt === saved.freezeAt
                        ? stage.freezeAt
                        : toRfc3339(draft.freezeAt),
                  }
                : {}),
              basedOn: stage.updatedAt,
              ...(reason.trim() ? { reason: reason.trim() } : {}),
            }),
          );
        } catch (err) {
          if (err instanceof ProblemError && err.code === 'reason_required') setAsked(true);
          reread = await onRefused();
          throw err;
        }
        notify.success('Tablo ayarı kaydedildi');
      },
      {
        failed: `${competition.name}: tablo ayarı kaydedilemedi`,
        why: (err) => (!reread && isStageChanged(err) ? CHANGED_UNREAD : why(err)),
      },
    );
    if (done) onClose();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!dirty) {
      onClose();
      return;
    }
    if (freezes && !draft.freezeAt) {
      setError('Donma anını yaz.');
      return;
    }
    if (freezes && draft.freezeAt !== saved.freezeAt && outsideWindow(stage, draft.freezeAt)) {
      setError(`Donma anı ${limits}`);
      return;
    }
    if (asks && !reason.trim()) {
      setError(REASON_REQUIRED);
      return;
    }
    if (!reveals(competition, saved, draft)) {
      void write();
      return;
    }
    confirm({
      title: 'Saklanan puanlar gösterilsin mi?',
      description: `${when(toRfc3339(saved.freezeAt)!)} anından sonra yazılanlar da görünür. Gören gördüğüyle kalır; geri alınamaz.`,
      actionLabel: 'Göster',
      // The answer is the drawer's to say: a refusal shows there what has changed
      onConfirm: () => void write(),
    });
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Tabloyu kim görür"
      dirty={!saving && (dirty || Boolean(reason.trim()))}
    >
      <form className="space-y-4" noValidate onSubmit={submit}>
        <fieldset disabled={saving} aria-describedby={clash && dirty ? `${group}-now` : undefined}>
          <legend className="text-secondary-foreground mb-2 text-[13px]/5 font-medium">
            Sonuç ilan edilene kadar
          </legend>
          <div className="border-border-subtle divide-border-subtle divide-y rounded-lg border">
            {VISIBILITIES.map((value) => (
              <label
                key={value}
                className="hover:bg-accent flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2"
              >
                <input
                  type="radio"
                  name={group}
                  className="accent-skylab-400 size-4 shrink-0"
                  checked={draft.visibility === value}
                  onChange={() => {
                    setDraft((typed) => ({ ...typed, visibility: value }));
                    setError(null);
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="text-foreground block text-sm">{VISIBILITY_LABELS[value]}</span>
                  <span className={cn('text-subtle-foreground block', TEXT_SECONDARY)}>
                    {HINTS[value]}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {clash && dirty ? (
            <div className="mt-2">
              <SavedNow id={`${group}-now`} text={choiceText(saved)} />
            </div>
          ) : null}
        </fieldset>
        {freezes ? (
          <div className="space-y-1">
            <DatePicker
              label="Donma anı"
              value={draft.freezeAt}
              min={toDatetimeLocal(stage.startsAt).slice(0, 10) || undefined}
              max={toDatetimeLocal(stage.endsAt).slice(0, 10) || undefined}
              aria-describedby={limits ? `${group}-limits` : undefined}
              onChange={(freezeAt) => setDraft((typed) => ({ ...typed, freezeAt }))}
            />
            {limits ? (
              <p id={`${group}-limits`} className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
                {limits}
              </p>
            ) : null}
          </div>
        ) : null}
        {competition.publicResults === false &&
        (draft.visibility === 'live' || draft.visibility === 'frozen') ? (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            &quot;Herkese açık&quot; kapalı; açılana kadar tabloyu kimse görmez.
          </p>
        ) : null}
        {asks && dirty ? <ReasonField value={reason} onChange={setReason} /> : null}
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        {/* The keyboard comes back to it from the question, and stays while it waits */}
        <SaveButton focusableWhenDisabled disabled={saving}>
          {saving ? 'Kaydediliyor…' : 'Kaydet'}
        </SaveButton>
      </form>
      {confirmDialog}
    </Drawer>
  );
}

/**
 * Where the table anyone may see is, a Competition's or a Series': to send, and to put on a screen
 * in place of this one.
 */
export function PublicPage({ href }: { href: string }) {
  const notify = useNotify();
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(href);
      setFailed(false);
      notify.success('Bağlantı kopyalandı');
    } catch {
      setFailed(true);
    }
  };
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button className={BUTTON_TEXT} size="sm" variant="outline" onClick={() => void copy()}>
          <Copy aria-hidden />
          Bağlantıyı kopyala
        </Button>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), BUTTON_TEXT)}
        >
          <ExternalLink aria-hidden />
          Herkese açık sayfa
        </a>
      </div>
      {failed ? (
        <p role="alert" className="text-destructive text-sm break-all">
          Bağlantı kopyalanamadı; seçip kopyala: {href}
        </p>
      ) : null}
    </>
  );
}

const READING = {
  again: 'Dışarıdaki durum okunuyor…',
  failed: 'Dışarıdaki durum okunamadı; bu tabloyu başkalarına gösterme.',
};

const PROJECT_PAGE = 'Ekrana yansıtmak için herkese açık sayfayı aç.';

/**
 * What of the organizers' own table others do not see. While the table outside is live it is only
 * who has no score yet and the hidden names; else it may be the result itself.
 */
function AheadNote({
  view,
  page,
  another,
  privately,
}: {
  view: TableView;
  page: boolean;
  /** The table outside is another Stage's. */
  another: boolean;
  /** There are private scores of predictions in the rows, which nobody else sees yet. */
  privately: boolean;
}) {
  if (view.state === 'live' && !another && !privately)
    return (
      <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
        {page
          ? `Puansız kişiler ve gizli adlar yalnız burada görünür. ${PROJECT_PAGE}`
          : 'Bu tabloyu yarışmayanlara gösterme.'}
      </p>
    );
  return (
    <Notice tone="warning" title="Bu tabloyu başkalarına gösterme">
      {view.state === 'hidden'
        ? 'Dışarıda tablo görünmüyor.'
        : another
          ? 'Dışarıda başka bir aşamanın tablosu görünüyor.'
          : privately
            ? 'Buradaki sıra gizli puanlara göre; dışarıda genel puanlar görünür.'
            : 'Dışarıda görünmeyen puan ve adlar burada görünür.'}
      {page ? ` ${PROJECT_PAGE}` : ''}
    </Notice>
  );
}

/**
 * Whether the table outside, which comes with the ranking, is of the competition as it is now:
 * a start, a close, "Herkese açık" or another choice changes it, and the ranking read before says
 * the old one.
 */
export function useTableRule(competition: Competition | null) {
  const id = competition?.id ?? null;
  const rule = competition && tableRuleOf(competition);
  const latest = useRef({ id, rule });
  // The rule the ranking on screen was read by
  const [readBy, setReadBy] = useState({ id, rule });
  useEffect(() => {
    const another = latest.current.id !== id;
    latest.current = { id, rule };
    // Its ranking is read as it opens
    if (another) setReadBy({ id, rule });
  }, [id, rule]);
  /** The rule a ranking is asked for by: off and on again before it comes, it is of neither. */
  const asked = useCallback(() => latest.current, []);
  const answered = useCallback((by: typeof latest.current) => {
    // One asked for before the competition came is of the first rule seen
    setReadBy((before) => (before.id === by.id ? by : before));
  }, []);
  const stale = rule !== null && readBy.id === id && readBy.rule !== rule;
  return { rule, stale, asked, answered };
}

/** core's clock and this one's may differ by a little. */
const FREEZE_MARGIN_MS = 5_000;
/** After the first read, for one that failed or was still told the table is live. */
const FREEZE_RETRIES_MS = [15_000, 60_000];
const LONGEST_TIMEOUT_MS = 2 ** 31 - 1;

/** Reads the ranking again once the table outside is not what it says, and when that freezes. */
export function useTableRereads(
  competition: Competition | null,
  board: Leaderboard | null,
  { rule, stale }: ReturnType<typeof useTableRule>,
  read: () => Promise<unknown>,
) {
  useEffect(() => {
    if (stale) void read();
  }, [rule, stale, read]);
  const [id, eventId] = [competition?.id, competition?.eventId];
  const freezeAt = competition && outsideStage(competition, board?.public)?.freezeAt;
  const freezes = board?.public?.state === 'live' ? freezeAt : null;
  useEffect(() => {
    if (!freezes || !id || !eventId) return;
    const wait = Math.max(Date.parse(freezes) - Date.now(), 0) + FREEZE_MARGIN_MS;
    if (wait > LONGEST_TIMEOUT_MS) return;
    const look = () => {
      // An answer kept from just before would say it is still live
      forgetReads({ id, eventId });
      void read();
    };
    // Once it is told frozen the rest are dropped
    const timers = [0, ...FREEZE_RETRIES_MS].map((later) => setTimeout(look, wait + later));
    // A tab in the background or a sleeping computer may have missed them
    const seen = () => {
      if (!document.hidden && Date.now() >= Date.parse(freezes)) look();
    };
    document.addEventListener('visibilitychange', seen);
    return () => {
      timers.forEach(clearTimeout);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [freezes, id, eventId, read]);
}

/**
 * Above the ranking: what of it is seen outside the panel, and by whom; the public page's address;
 * and, for whoever may publish, the choice. Nothing over a core that shows no table before the
 * result is published.
 */
export function TableVisibilityBar({
  competition,
  stage,
  board,
  reading,
  onSaved,
  onRefused,
}: {
  competition: Competition;
  /** The one on screen: the choice is its own table's. */
  stage: Stage | null;
  board: Leaderboard | null;
  /** The board is of the competition as it was: being read again, or that failed. */
  reading: 'again' | 'failed' | null;
  onSaved: (competition: Competition) => void;
  onRefused: () => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const view = board?.public;
  const standing = view ? tableStanding(competition, view) : null;
  if (!stage?.visibility || !view || !standing) return null;
  const href =
    !reading && view.audience === 'everyone' && competition.slug
      ? publicTableHref(competition.slug)
      : null;
  // Of several Stages one's table is outside, until the result is
  const { stages } = competition;
  const shown = view.stageId ? stages.find(({ id }) => id === view.stageId) : undefined;
  const another = shown && shown.id !== stage.id ? shown : null;
  // The choice for a Stage that is over changes nothing outside
  const over = another !== null && stages.indexOf(stage) < stages.indexOf(another);
  // Judges are scoring: that the table is hidden is said above, and there is no other to differ from
  const judging = isJudged(stage) && view.state === 'hidden' && !competition.latestResult;
  // core shows what the judges gave to nobody else before the result
  const chooses =
    competition.can?.publish === true &&
    competition.status !== 'cancelled' &&
    !over &&
    !isJudged(stage);
  return (
    <section aria-label="Tablo dışarıda" className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {reading ? null : <StatusChip kind={standing.kind} label={standing.label} />}
        <p className={cn('text-secondary-foreground min-w-0 flex-1 basis-36', TEXT_SECONDARY)}>
          {reading
            ? READING[reading]
            : another
              ? `Dışarıda ${stageIn(stages, another, 'of')} tablosu geçerli. ${standing.text}`
              : standing.text}
        </p>
        {chooses ? (
          <Button
            className={BUTTON_TEXT}
            size="sm"
            variant="outline"
            aria-label="Değiştir: tabloyu kim görür"
            onClick={() => setOpen(true)}
          >
            Değiştir
          </Button>
        ) : null}
      </div>
      {another && !over ? (
        <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          Geçişten sonra bu tabloyu görecekler: {choiceText(choiceOf(stage))}.
        </p>
      ) : null}
      {href ? <PublicPage href={href} /> : null}
      {!reading && board?.aheadOfPublic && board.rows.length && !judging ? (
        <AheadNote
          view={view}
          page={href !== null}
          another={another !== null}
          privately={
            isPredicted(stage) &&
            !competition.latestResult &&
            board.rows.some(({ score }) => score !== null)
          }
        />
      ) : null}
      {chooses ? (
        <VisibilityDrawer
          competition={competition}
          stage={stage}
          open={open}
          onClose={() => setOpen(false)}
          onSaved={onSaved}
          onRefused={onRefused}
        />
      ) : null}
    </section>
  );
}
