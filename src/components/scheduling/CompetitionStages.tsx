'use client';

import { Button, FilterPills, MenuItem, Notice, cn } from '@skylab-kulubu/skylcn-ui';
import { Archive, ListPlus, Pencil, Sigma } from 'lucide-react';
import { useCallback, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Drawer } from '@/components/chrome/Drawer';
import { DrawerProblem } from '@/components/chrome/DrawerProblem';
import { Field } from '@/components/chrome/Field';
import { FieldLabel } from '@/components/chrome/FieldLabel';
import { PillsRow } from '@/components/chrome/ListToolbar';
import { SaveButton } from '@/components/chrome/SaveButton';
import { DatePicker } from '@/components/forms/DatePicker';
import { ReadFailure, useReadOf } from '@/components/scheduling/CompetitionAdjustments';
import { AdvanceDrawer, revokedTableNote } from '@/components/scheduling/CompetitionAdvance';
import {
  CompositeDrawer,
  compositeText,
  isComposite,
} from '@/components/scheduling/CompetitionComposite';
import { ReasonBox } from '@/components/scheduling/CompetitionQuestions';
import {
  CHANGED_UNREAD,
  REASON_REQUIRED,
  ReasonField,
  SavedNow,
  isStageChanged,
  unanswered,
  useDrawerSave,
} from '@/components/scheduling/CompetitionScoring';
import { questionsApi, type Stage } from '@/lib/api/competition-questions';
import {
  STAGES_MAX,
  advancedFrom,
  stageIn,
  stageName,
  stagesApi,
  type Advancement,
} from '@/lib/api/competition-stages';
import {
  competitionsApi,
  takesEntrants,
  type Competition,
  type EntrantWords,
  type Leaderboard,
} from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { stageTime, when } from '@/lib/competition-scoring';
import { coreProblemMessage } from '@/lib/core-problems';
import { toDatetimeLocal, toRfc3339 } from '@/lib/datetime-local';
import type { ConfirmRequest } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** The address keeps the Stage picked: a link or a reload returns to it. */
export const STAGE_PARAM = 'asama';

function readPicked(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get(STAGE_PARAM);
}

function writePicked(id: string) {
  const url = new URL(window.location.href);
  url.searchParams.set(STAGE_PARAM, id);
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}`);
}

/**
 * Which Stage of the competition is on screen: the one picked, else the last one somebody advanced
 * to. With a single Stage nothing is asked and `named` stays undefined, so every request is as it
 * was before there could be more.
 */
export function useStages(competition: Competition | null, manages: boolean) {
  const id = competition?.id;
  const all = competition?.stages ?? [];
  const several = all.length > 1;
  // Whether core has Stages at all is told by its list of advancements
  const mayAdd =
    manages && all.length > 0 && Boolean(competition?.can && takesEntrants(competition.status));
  const load = useCallback(async () => ({ list: await stagesApi.advancements(id ?? '') }), [id]);
  const past = useReadOf<{ list: Advancement[] | null }>(id, load, several || mayAdd, several);
  const list = past.found?.list ?? [];
  const [picked, setPicked] = useState(readPicked);

  const reached = list
    .filter((one) => !one.revokedAt)
    .reduce(
      (at, one) =>
        Math.max(
          at,
          all.findIndex((stage) => stage.id === one.toStageId),
        ),
      0,
    );
  const chosen = all.find((stage) => stage.id === picked);
  const read = Boolean(past.found || past.error);
  // It stays the one on screen when somebody advances
  if (several && !chosen && read) setPicked(all[reached].id);
  // Which one is not known until the advancements are read
  const ready = !several || Boolean(chosen) || read;
  const stage = (ready && (chosen ?? all[reached])) || null;
  return {
    all,
    several,
    ready,
    /** Null until it is known. */
    stage,
    /** The Stage as the requests name it; undefined where there is one. */
    named: several ? stage?.id : undefined,
    first: !several || stage === all[0],
    last: !several || stage === all.at(-1),
    mayAdd: mayAdd && Boolean(past.found?.list),
    past,
    list,
    pick: (next: string) => {
      setPicked(next);
      writePicked(next);
    },
  };
}

type Fields = { name: string; startsAt: string; endsAt: string };

const fieldsOf = (stage: Stage | null): Fields => ({
  name: stage?.name ?? '',
  startsAt: toDatetimeLocal(stage?.startsAt),
  endsAt: toDatetimeLocal(stage?.endsAt),
});

function stageProblem(err: unknown, fallback: string): string {
  if (err instanceof ProblemError) {
    if (err.code === 'competition_status') return 'Yarışmanın durumu buna izin vermiyor.';
    if (err.code === 'stage_changed')
      return 'Aşama bu arada değişti. Güncel hâline bakıp yeniden kaydet.';
    if (err.code === 'stage_not_found') return 'Aşama bu arada arşivlenmiş; ekran yenilendi.';
  }
  return coreProblemMessage(err, fallback);
}

/** A new Stage after the others, or the name and the dates of the one on screen. */
function StageDrawer({
  competition,
  stage,
  written,
  open,
  onClose,
  onSaved,
  onAdded,
  onRefused,
}: {
  competition: Competition;
  /** Null for a new one. */
  stage: Stage | null;
  /** Something is scored in the Stage. */
  written: boolean;
  open: boolean;
  onClose: () => void;
  onSaved: (competition: Competition) => void;
  /** The new one is there, and its drawer still was on screen. */
  onAdded: (id: string) => void;
  /** Reads the competition again, which changed under the drawer or may have; whether it could. */
  onRefused: () => Promise<boolean>;
}) {
  const notify = useNotify();
  const notes = useId();
  const saved = fieldsOf(stage);
  // Only what was typed: a field left alone takes what somebody else has saved since
  const [typed, setTyped] = useState<Partial<Fields>>({});
  const [base, setBase] = useState(saved);
  // Made here, one for each opening: the same Stage sent again is added once
  const [newId, setNewId] = useState('');
  const [reason, setReason] = useState('');
  // core wants a reason this page did not know of yet
  const [asked, setAsked] = useState(false);
  const [was, setWas] = useState(false);
  if (open !== was) {
    setWas(open);
    if (open) {
      setTyped({});
      setBase(saved);
      setNewId(crypto.randomUUID());
      setReason('');
      setAsked(false);
    }
  }
  const { saving, error, setError, save } = useDrawerSave(open);
  const now = { ...saved, ...typed };
  const changed = (field: keyof Fields) => now[field] !== saved[field];
  const moved = changed('startsAt') || changed('endsAt');
  const dirty = changed('name') || moved;
  const asks =
    stage !== null &&
    moved &&
    (asked || written || competition.status === 'running' || competition.status === 'closed');

  function set(field: keyof Fields, value: string) {
    setTyped((before) => ({ ...before, [field]: value }));
    setError(null);
  }
  /** What somebody else has saved in a field typed here too. */
  const theirs = (field: keyof Fields) =>
    typed[field] !== undefined && saved[field] !== base[field] && changed(field)
      ? field === 'name'
        ? saved.name
        : saved[field]
          ? when(toRfc3339(saved[field])!)
          : 'yok'
      : null;

  function why(err: unknown): string {
    if (unanswered(err))
      return stage
        ? 'Yanıt gelmedi; aşama değişmiş olabilir. Yeniden kaydedebilirsin.'
        : 'Yanıt gelmedi. Yeniden dene; aşama iki kez eklenmez.';
    return stageProblem(err, stage ? 'Aşama kaydedilemedi' : 'Aşama eklenemedi');
  }

  /** Sends it; an answer that was lost is looked for in the competition. */
  async function add(name: string): Promise<Competition> {
    const body = {
      id: newId,
      name,
      startsAt: toRfc3339(now.startsAt),
      endsAt: toRfc3339(now.endsAt),
    };
    try {
      return await stagesApi.add(competition.id, body);
    } catch (err) {
      const after = unanswered(err)
        ? await competitionsApi.get(competition.id).catch(() => null)
        : null;
      if (after?.stages.some(({ id }) => id === newId)) return after;
      throw err;
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (stage && !dirty) {
      onClose();
      return;
    }
    const name = now.name.trim();
    if (!name && (!stage || changed('name'))) {
      setError('Ad gerekli.');
      return;
    }
    if (asks && !reason.trim()) {
      setError(REASON_REQUIRED);
      return;
    }
    let reread = true;
    const done = await save(
      async () => {
        try {
          onSaved(
            stage
              ? await questionsApi.updateStage(competition.id, stage.id, {
                  ...(changed('name') ? { name } : {}),
                  ...(changed('startsAt') ? { startsAt: toRfc3339(now.startsAt) ?? null } : {}),
                  ...(changed('endsAt') ? { endsAt: toRfc3339(now.endsAt) ?? null } : {}),
                  basedOn: stage.updatedAt,
                  ...(asks ? { reason: reason.trim() } : {}),
                })
              : await add(name),
          );
        } catch (err) {
          if (err instanceof ProblemError && err.code === 'reason_required') setAsked(true);
          reread = await onRefused();
          throw err;
        }
        notify.success(stage ? 'Aşama kaydedildi' : `${name} aşaması eklendi`);
      },
      {
        failed: `${competition.name}: ${stage ? 'aşama kaydedilemedi' : 'aşama eklenemedi'}`,
        why: (err) => (!reread && isStageChanged(err) ? CHANGED_UNREAD : why(err)),
      },
    );
    if (!done) return;
    onClose();
    if (!stage) onAdded(newId);
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={stage ? 'Aşamayı düzenle' : 'Aşama ekle'}
      dirty={!saving && (dirty || Boolean(reason.trim()))}
    >
      <form className="space-y-3" noValidate onSubmit={(event) => void submit(event)}>
        <div className="space-y-1">
          <label className="block space-y-1">
            <FieldLabel>Ad</FieldLabel>
            <Field
              maxLength={200}
              aria-describedby={theirs('name') ? `${notes}-name` : undefined}
              value={now.name}
              onChange={(change) => set('name', change.target.value)}
            />
          </label>
          {theirs('name') ? <SavedNow id={`${notes}-name`} text={theirs('name')!} /> : null}
        </div>
        {(['startsAt', 'endsAt'] as const).map((field) => (
          <div key={field} className="space-y-1">
            <DatePicker
              label={field === 'startsAt' ? 'Başlangıç (isteğe bağlı)' : 'Bitiş (isteğe bağlı)'}
              aria-describedby={theirs(field) ? `${notes}-${field}` : undefined}
              value={now[field]}
              onChange={(value) => set(field, value)}
            />
            {theirs(field) ? <SavedNow id={`${notes}-${field}`} text={theirs(field)!} /> : null}
          </div>
        ))}
        {stage ? null : (
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
            {isComposite(competition)
              ? 'Sonuca artık yalnız bu aşamaya geçenler girer.'
              : 'Sonuç artık bu aşamadan çıkar.'}{' '}
            Geçiş yapılana kadar boş kalır. Tablosu gizli başlar.
          </p>
        )}
        {asks ? <ReasonField value={reason} onChange={setReason} /> : null}
        {error ? <DrawerProblem>{error}</DrawerProblem> : null}
        <SaveButton focusableWhenDisabled disabled={saving}>
          {saving ? 'Kaydediliyor…' : stage ? 'Kaydet' : 'Aşama ekle'}
        </SaveButton>
      </form>
    </Drawer>
  );
}

/** A question answered without its reason says so; anything else is why it was refused. */
const askedProblem = (why: (err: unknown) => string) => (err: unknown) =>
  err instanceof Error && err.message === REASON_REQUIRED ? REASON_REQUIRED : why(err);

function revokeProblem(err: unknown): string {
  if (unanswered(err)) return 'Yanıt gelmedi; geçiş geri alınmış olabilir. Ekrandaki duruma bak.';
  if (err instanceof ProblemError) {
    if (err.code === 'competition_conflict')
      return 'Bu geçiş bu arada geri alınmış; ekran yenilendi.';
    if (err.code === 'stage_advanced') return 'Önce sonraki aşamadan yapılan geçişi geri al.';
    if (err.code === 'competition_status') return 'Yarışma iptal edilmiş; geçiş geri alınmaz.';
  }
  return coreProblemMessage(err, 'Geçiş geri alınamadı');
}

function archiveProblem(err: unknown): string {
  if (unanswered(err)) return 'Yanıt gelmedi; aşama arşivlenmiş olabilir. Ekrandaki duruma bak.';
  if (err instanceof ProblemError) {
    if (err.code === 'stage_advanced') return 'Bu aşamada geçiş var; önce geçişi geri al.';
    if (err.code === 'stage_not_found') return 'Aşama zaten arşivlenmiş; ekran yenilendi.';
  }
  return stageProblem(err, 'Aşama arşivlenemedi');
}

/**
 * The Stages of the competition on screen: the pills that pick one with who went on from it
 * (`bar`), the commands of the page's menu (`items`) and the drawers. With one Stage nothing but
 * "Aşama ekle…", and not even that over a core with one Stage alone.
 */
export function useStageCommands({
  competition,
  stages,
  manages,
  board,
  stale,
  words,
  confirm,
  onSaved,
  onChanged,
}: {
  competition: Competition | null;
  stages: ReturnType<typeof useStages>;
  manages: boolean;
  /** The ranking of the Stage on screen; null until it is read. */
  board: Leaderboard | null;
  /** Its last read failed. */
  stale: boolean;
  words: EntrantWords;
  confirm: (request: ConfirmRequest) => void;
  onSaved: (competition: Competition) => void;
  /** Reads the competition, its ranking and its advancements again. */
  onChanged: () => Promise<boolean>;
}): { items: ReactNode[]; bar: ReactNode; drawers: ReactNode } {
  const notify = useNotify();
  // Of a new Stage without `stageId`; that stays while the drawer closes
  const [form, setForm] = useState<{ stageId?: string; open: boolean }>({ open: false });
  const [advancing, setAdvancing] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const reason = useRef('');
  const place = useRef<HTMLElement>(null);
  // Of the button that goes away with what it did: the Stage on screen
  const focusAfter = () =>
    place.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? null;
  const { all, stage, several, past, list } = stages;
  if (!competition || !stage) return { items: [], bar: null, drawers: null };

  const at = all.indexOf(stage);
  const next = several ? all[at + 1] : undefined;
  const editable = manages && competition.status !== 'cancelled';
  const made = advancedFrom(list, stage.id);
  const into = list.find((one) => one.toStageId === stage.id && !one.revokedAt);
  const known = Boolean(past.found?.list);
  const rows = board?.rows ?? [];

  /** Asks why, then does it; the page is read again either way. */
  function ask(
    question: Pick<ConfirmRequest, 'title' | 'description' | 'actionLabel'>,
    work: (why: string) => Promise<unknown>,
    failure: (err: unknown) => string,
    done: string,
  ) {
    reason.current = '';
    confirm({
      ...question,
      content: (
        <ReasonBox
          onChange={(typed) => {
            reason.current = typed;
          }}
        />
      ),
      failure: askedProblem(failure),
      focusAfter,
      onConfirm: async () => {
        const why = reason.current.trim();
        if (!why) throw new Error(REASON_REQUIRED);
        try {
          await work(why);
        } finally {
          await onChanged();
        }
        notify.success(done);
      },
    });
  }

  function askRevoke(of: Competition, one: Advancement, from: Stage, to: Stage) {
    const outside = revokedTableNote(of, from, to, board?.public);
    ask(
      {
        title: `${stageIn(all, to, 'to')} geçiş geri alınsın mı?`,
        description: `${stageIn(all, to, 'in')} kimse kalmaz. Orada yazılmış puanlar silinmez ama sayılmaz; yeniden geçenin puanı yeniden sayılır.${outside ? ` ${outside}` : ''}`,
        actionLabel: 'Geçişi geri al',
      },
      (why) => stagesApi.revoke(of.id, one.id, why),
      revokeProblem,
      'Geçiş geri alındı',
    );
  }

  function askArchive(of: Competition, one: Stage) {
    ask(
      {
        title: `"${stageName(all, one)}" aşaması arşivlensin mi?`,
        description: 'Yarışmadan çıkar, geri getirilemez. Puanları silinmez ama sayılmaz.',
        actionLabel: 'Aşamayı arşivle',
      },
      async (why) => onSaved(await stagesApi.archive(of.id, one.id, why)),
      archiveProblem,
      'Aşama arşivlendi',
    );
  }

  const items = [
    ...(stages.mayAdd && all.length < STAGES_MAX
      ? [
          <MenuItem key="stage-new" icon={ListPlus} onClick={() => setForm({ open: true })}>
            Aşama ekle…
          </MenuItem>,
        ]
      : []),
    ...(several && editable
      ? [
          <MenuItem
            key="stage-edit"
            icon={Pencil}
            onClick={() => setForm({ stageId: stage.id, open: true })}
          >
            Aşamayı düzenle…
          </MenuItem>,
          <MenuItem key="stage-composite" icon={Sigma} onClick={() => setComposing(true)}>
            Birleşik sonuç…
          </MenuItem>,
        ]
      : []),
    // core refuses the first one, and one with an advancement to it or from it
    ...(several && editable && known && at > 0 && !into && !made
      ? [
          <MenuItem
            key="stage-archive"
            icon={Archive}
            onClick={() => askArchive(competition, stage)}
          >
            Aşamayı arşivle…
          </MenuItem>,
        ]
      : []),
  ];

  const composite = compositeText(competition.composite, all);
  const bar = several ? (
    <section ref={place} aria-label="Aşamalar" className="space-y-2">
      <PillsRow>
        <FilterPills
          aria-label="Aşama"
          value={stage.id}
          onValueChange={stages.pick}
          options={all.map((one) => ({ value: one.id, label: stageName(all, one) }))}
        />
      </PillsRow>
      {past.error ? (
        <ReadFailure
          message={coreProblemMessage(past.error, 'Aşama geçişleri yüklenemedi')}
          onRetry={past.retry}
        />
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className={cn('text-secondary-foreground min-w-0 flex-1 basis-52', TEXT_SECONDARY)}>
          {stageTime(stage) ? <p>{stageTime(stage)}</p> : null}
          {stage.outsideEvent ? (
            <p className="text-warning">Tarihleri etkinliğin tarihleri dışında.</p>
          ) : null}
          {!known ? null : at > 0 && !into ? (
            <p>Henüz kimse geçmedi. Geçiş {stageIn(all, all[at - 1], 'in')} yapılır.</p>
          ) : !next ? (
            composite ? null : (
              <p>Son aşama: sonuç bu sıralamadan çıkar.</p>
            )
          ) : made ? (
            <p>
              {made.entrantIds.length} {words.one} {stageIn(all, next, 'to')} geçti ·{' '}
              {when(made.recordedAt)}
            </p>
          ) : (
            <p>{stageIn(all, next, 'to')} geçiş yapılmadı.</p>
          )}
          {composite ? <p className="break-words">{composite}</p> : null}
        </div>
        {!editable || !known || !next ? null : made ? (
          advancedFrom(list, next.id) ? null : (
            <Button
              className={BUTTON_TEXT}
              size="sm"
              variant="outline"
              onClick={() => askRevoke(competition, made, stage, next)}
            >
              Geçişi geri al…
            </Button>
          )
        ) : rows.length ? (
          <Button
            className={BUTTON_TEXT}
            size="sm"
            variant="outline"
            onClick={() => setAdvancing(stage.id)}
          >
            Geçiş yap…
          </Button>
        ) : null}
      </div>
      {made?.outdated && next ? (
        <Notice tone="warning" title="Sıralama geçişten sonra değişti">
          Bu kuralla şimdi başkaları geçerdi.{' '}
          {advancedFrom(list, next.id)
            ? `Düzeltmek için önce ${stageIn(all, next, 'in')} yapılan geçişi, sonra bunu geri al ve yeniden yap.`
            : 'Düzeltmek için geçişi geri al, sonra yeniden yap.'}
        </Notice>
      ) : null}
    </section>
  ) : null;

  const edited = all.find((one) => one.id === form.stageId) ?? null;
  const drawers = manages ? (
    <>
      {form.stageId && !edited ? null : (
        <StageDrawer
          key={`asama-${competition.id}`}
          competition={competition}
          stage={edited}
          written={rows.some((row) => row.score !== null)}
          open={form.open}
          onClose={() => setForm((shown) => ({ ...shown, open: false }))}
          onSaved={(next) => {
            onSaved(next);
            // Other times may rank its submissions otherwise
            if (edited) void onChanged();
          }}
          onAdded={stages.pick}
          onRefused={onChanged}
        />
      )}
      {several ? (
        <CompositeDrawer
          key={`birlesik-${competition.id}`}
          competition={competition}
          open={composing}
          onClose={() => setComposing(false)}
          onSaved={(saved) => {
            onSaved(saved);
            // The Awards go by the result
            void onChanged();
          }}
          onRefused={onChanged}
        />
      ) : null}
      {next ? (
        <AdvanceDrawer
          key={`gecis-${stage.id}`}
          competition={competition}
          stage={stage}
          next={next}
          rows={rows}
          view={board?.public}
          stale={stale}
          past={list}
          words={words}
          open={advancing === stage.id}
          onClose={() => setAdvancing(null)}
          onChanged={onChanged}
          focusAfter={focusAfter}
        />
      ) : null}
    </>
  ) : null;
  return { items, bar, drawers };
}
