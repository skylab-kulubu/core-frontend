'use client';

import { Checkbox, FilterPills, MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import { Calculator, Layers, Plus, Undo2, UserMinus } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { ActionButton } from '@/components/chrome/ActionButton';
import { DataList } from '@/components/chrome/DataList';
import { Drawer } from '@/components/chrome/Drawer';
import { RowMenu } from '@/components/chrome/ListPage';
import { PillsRow } from '@/components/chrome/ListToolbar';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { PickerDrawer } from '@/components/chrome/PickerDrawer';
import { StatusChip } from '@/components/chrome/StatusChip';
import {
  MEMBER_CANDIDATE_HINT,
  MEMBER_CANDIDATE_MIN,
  usePickerSearch,
} from '@/components/identity/use-person-search';
import { ReadFailure, useRead, useReadOf } from '@/components/scheduling/CompetitionAdjustments';
import { MoreRows } from '@/components/scheduling/CompetitionImportDrawer';
import { ReasonBox } from '@/components/scheduling/CompetitionQuestions';
import { REASON_REQUIRED, unanswered } from '@/components/scheduling/CompetitionScoring';
import { LIST_ROWS } from '@/components/scheduling/CompetitionSubmissionList';
import { judgingApi, type Judge, type Judging } from '@/lib/api/competition-judging';
import { isJudged, type Stage } from '@/lib/api/competition-questions';
import { stageName } from '@/lib/api/competition-stages';
import type { Competition, EntrantWords } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import { nameList } from '@/lib/ask-each';
import {
  LEFT_OUT,
  givenText,
  judgeChip,
  judgeLine,
  judgesStage,
  judgingProblem,
  progressOf,
  type SubmissionProgress,
} from '@/lib/competition-judging';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

const WHEN = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Istanbul',
});

const STAGE_REQUIRED = 'En az bir aşama seç.';

const isCode = (err: unknown, code: string) => err instanceof ProblemError && err.code === code;

const sameStages = (a: string[], b: string[]) =>
  a.length === b.length && a.every((one) => b.includes(one));

const problemOf = (err: unknown, fallback: string) =>
  err instanceof Error && [REASON_REQUIRED, STAGE_REQUIRED].includes(err.message)
    ? err.message
    : judgingProblem(err, fallback);

/** Which of the Stages somebody judges: all of them, or the ones ticked. */
function StageChoice({
  stages,
  start,
  onChange,
}: {
  stages: Array<{ id: string; name: string }>;
  /** Empty: all of them. */
  start: string[];
  /** Null: none is ticked. */
  onChange: (stageIds: string[] | null) => void;
}) {
  const [all, setAll] = useState(!start.length);
  const [picked, setPicked] = useState(start);
  const pick = (every: boolean, ids: string[]) => {
    setAll(every);
    setPicked(ids);
    onChange(every ? [] : ids.length ? ids : null);
  };
  const row = (label: string, checked: boolean, change: (on: boolean) => void, key?: string) => (
    <label key={key} className="text-foreground flex min-h-6 items-center gap-2 text-sm">
      <Checkbox checked={checked} onCheckedChange={(next) => change(next === true)} />
      <span className="min-w-0 break-words">{label}</span>
    </label>
  );
  return (
    <fieldset className="space-y-2">
      <legend className="sr-only">Puanlayacağı aşamalar</legend>
      {row('Bütün jürili aşamalar, sonra eklenenler de', all, (on) => pick(on, on ? [] : picked))}
      {all
        ? null
        : stages.map(({ id, name }) =>
            row(
              name,
              picked.includes(id),
              (on) => pick(false, on ? [...picked, id] : picked.filter((one) => one !== id)),
              id,
            ),
          )}
    </fieldset>
  );
}

/**
 * Who judges the Competition, and how far they are in the Stage on screen. Who assigns its staff
 * (`can.assignJudges`) adds and takes off judges; whoever else manages it reads how far they are.
 * Nothing where core has no judging.
 */
export function CompetitionJudges({
  competition,
  stage,
  words,
  until = null,
  onChanged,
}: {
  competition: Competition;
  /** One that judges score. */
  stage: Stage;
  words: EntrantWords;
  /** Since when core takes no judge, long after the Event; null while it has no date. */
  until?: Date | null;
  /** Reads the ranking, the competition and its history again. */
  onChanged: () => Promise<unknown>;
}) {
  const { id } = competition;
  const assigns = competition.can?.assignJudges === true;
  const takes = assigns && competition.status !== 'cancelled';
  const loadJudges = useCallback(() => judgingApi.judges(id), [id]);
  const judges = useRead<Judge[] | null>(loadJudges, true, competition);
  const on = judges.found !== null;
  const loadProgress = useCallback(() => judgingApi.progress(id, stage.id), [id, stage.id]);
  const progress = useReadOf<Judging>(stage.id, loadProgress, on, competition);
  const [confirm, dialog] = useConfirm();
  const notify = useNotify();
  const [adding, setAdding] = useState(false);
  const [view, setView] = useState<'judges' | 'submissions'>('judges');
  const [opened, setOpened] = useState<string | null>(null);
  const [openedAt] = useState(Date.now);
  // core said so, by its own clock and the Event's date as it is now
  const [ended, setEnded] = useState(false);
  const reason = useRef('');
  const chosen = useRef<string[] | null>([]);

  if (!judges.error && !judges.found) return null;
  const all = judges.found ?? [];
  if (!assigns && !judges.error && !all.length) return null;

  const judged = competition.stages.filter(isJudged);
  const several = judged.length > 1;
  const stageLabel = (stageId: string) => {
    const found = competition.stages.find((one) => one.id === stageId);
    return found ? stageName(competition.stages, found) : 'Arşivli aşama';
  };
  const choices = judged.map((one) => ({ id: one.id, name: stageName(competition.stages, one) }));
  const minJudges = Number(stage.config?.minJudges ?? 1);
  const competes =
    progress.error instanceof ProblemError && progress.error.code === 'competes_here';
  // Not by who competes, nor once there is a result: what counts in it is settled
  const settles = takes && !competes && !competition.latestResult;
  const found = competes ? null : progress.found;
  // Whether a judge's scores are left out is not told to who competes
  const counts = (judge: Judge) => found !== null && !judge.scoresExcludedAt;
  const rows = found ? progressOf(found, minJudges) : [];
  const complete = rows.filter((row) => row.complete).length;
  const here = (judge: Judge) => judgesStage({ ...judge, revokedAt: undefined }, stage.id);
  const assignable = takes && !ended && (until === null || openedAt < until.getTime());

  const changed = () => Promise.all([judges.read(), progress.read(), onChanged()]);
  /** Writes, and reads again whatever came of it. */
  const write = async (send: () => Promise<unknown>) => {
    try {
      await send();
    } finally {
      await changed();
    }
  };

  /** The judge as core has them now: null once not listed, undefined when that cannot be read. */
  const judgeNow = async (judge: Judge) => {
    try {
      const now = await judgingApi.judges(id);
      return now ? (now.find((one) => one.id === judge.id) ?? null) : undefined;
    } catch {
      return undefined;
    }
  };

  /** Takes a judge off, also when the answer of that is lost. */
  async function takeOff(judge: Judge) {
    try {
      await judgingApi.revoke(id, judge.id);
    } catch (err) {
      const now = unanswered(err) ? await judgeNow(judge) : undefined;
      if (now === undefined || (now && !now.revokedAt)) throw err;
    }
  }

  function noteEnded(err: unknown) {
    if (isCode(err, 'judging_ended')) setEnded(true);
  }

  /** What becomes of the points of somebody left out, who is assigned again. */
  const leftOutText = ({ scoresExcludedAt }: Judge) =>
    scoresExcludedAt
      ? `Puanları sayılmıyor; yeni vereceği puanlar da sayılmaz.${
          settles ? ' Saydırmak için listeden "Puanlarını yeniden say…"ı seç.' : ''
        }`
      : null;

  function askOff(judge: Judge) {
    confirm({
      title: `${judge.name} jüriden alınsın mı?`,
      description: counts(judge)
        ? 'Artık puan veremez. Verdiği puanlar sayılmaya devam eder.'
        : 'Artık puan veremez.',
      actionLabel: 'Jüriden al',
      failure: (err) => judgingProblem(err, 'Jüriden alınamadı'),
      focusAfter: () => judges.place.current,
      onConfirm: async () => {
        await write(async () => {
          try {
            await takeOff(judge);
          } catch (err) {
            // Taken off by another organizer meanwhile: what was asked for is so
            if (!isCode(err, 'judge_not_found')) throw err;
          }
        });
        notify.success(`${judge.name} jüriden alındı`);
      },
    });
  }

  function askLeftOut(judge: Judge, out: boolean) {
    reason.current = '';
    confirm({
      title: `${judge.name}: puanları ${out ? 'sayılmasın' : 'yeniden sayılsın'} mı?`,
      description: out
        ? 'Bu yarışmada verdiği puanlar silinmez ama sıralamaya girmez. İlk ilana kadar geri alabilirsin.'
        : 'Bu yarışmada verdiği puanlar sıralamaya yeniden girer.',
      content: out ? (
        <ReasonBox
          onChange={(typed) => {
            reason.current = typed;
          }}
        />
      ) : undefined,
      actionLabel: out ? 'Sayılmasın' : 'Yeniden say',
      destructive: out,
      failure: (err) =>
        isCode(err, 'judge_assigned')
          ? 'Bu kişi bu arada yeniden jüriye eklenmiş. Önce jüriden al.'
          : problemOf(err, 'Puanların sayılması değiştirilemedi'),
      focusAfter: () => judges.place.current,
      onConfirm: async () => {
        const why = reason.current.trim();
        if (out && !why) throw new Error(REASON_REQUIRED);
        await write(() =>
          judgingApi.leaveOut(id, judge.id, {
            scoresExcluded: out,
            ...(out ? { reason: why } : {}),
          }),
        );
        notify.success(`${judge.name}: puanları ${out ? 'artık sayılmıyor' : 'yeniden sayılıyor'}`);
      },
    });
  }

  function askStages(judge: Judge, userId: string) {
    const start = judge.stageIds.filter((one) => choices.some((choice) => choice.id === one));
    chosen.current = judge.stageIds.length && !start.length ? null : start;
    // Not taken off again once that is done
    let off = false;
    // Asked for before, and maybe done: that they are off by then is by this page
    let sent = false;
    confirm({
      title: `${judge.name} hangi aşamaları puanlasın?`,
      description:
        leftOutText(judge) ??
        `Çıkardığın aşamada artık puan veremez${
          counts(judge) ? '; verdiği puanlar sayılmaya devam eder' : ''
        }.`,
      content: (
        <StageChoice
          stages={choices}
          start={judge.stageIds.length ? start : []}
          onChange={(ids) => {
            chosen.current = ids;
          }}
        />
      ),
      actionLabel: 'Kaydet',
      destructive: false,
      failure: (err) => {
        if (isCode(err, 'judge_not_found'))
          return 'Bu kişi bu arada jüriden alınmış. Yeniden kaydedersen yeniden eklenir.';
        if (isCode(err, 'judge_assigned') && !off)
          return 'Bu kişi bu arada başka aşamalarla yeniden eklenmiş. Yeniden kaydedersen seçtiklerin geçerli olur.';
        if (!off || (err instanceof Error && err.message === STAGE_REQUIRED))
          return problemOf(err, 'Aşamaları değiştirilemedi');
        const again = 'Yeniden kaydet ya da "Jüri ekle"den ekle.';
        if (unanswered(err)) return `Jüriden alındı ama yeniden eklenemedi. ${again}`;
        const why = `Jüriden alındı ama yeniden eklenemedi: ${judgingProblem(err, 'Kaydedilemedi.')}`;
        return isCode(err, 'judging_ended') ? why : `${why} ${again}`;
      },
      onConfirm: async (answered) => {
        const stageIds = chosen.current;
        if (!stageIds) throw new Error(STAGE_REQUIRED);
        // core has no change of the Stages: taken off and assigned again is the same judge
        await write(async () => {
          if (!off)
            try {
              await takeOff(judge);
            } catch (err) {
              const gone = isCode(err, 'judge_not_found');
              // By another organizer: added back only once that is known
              off = gone;
              if (!gone || !sent) {
                sent ||= unanswered(err);
                throw err;
              }
            }
          off = true;
          // Settled: another organizer may add them, and take them off, from here on
          sent = false;
          answered();
          try {
            await judgingApi.assign(id, { userId, stageIds });
          } catch (err) {
            noteEnded(err);
            const lost = unanswered(err) || isCode(err, 'judge_assigned');
            const now = lost ? await judgeNow(judge) : null;
            const again = now && !now.revokedAt ? now : null;
            // Its answer was lost, now or the time before
            if (again && sameStages(again.stageIds, stageIds)) return;
            // Assigned by another organizer to other Stages: to be taken off first
            if (again) off = false;
            throw err;
          }
        });
        notify.success(`${judge.name}: aşamaları kaydedildi`);
      },
    });
  }

  const menuOf = (judge: Judge) => {
    const { userId } = judge;
    const items = [
      assignable && several && !judge.revokedAt && userId ? (
        <MenuItem key="stages" icon={Layers} onClick={() => askStages(judge, userId)}>
          Aşamalarını değiştir…
        </MenuItem>
      ) : null,
      settles && judge.scoresExcludedAt ? (
        <MenuItem key="count" icon={Undo2} onClick={() => askLeftOut(judge, false)}>
          Puanlarını yeniden say…
        </MenuItem>
      ) : null,
      settles && judge.revokedAt && !judge.scoresExcludedAt ? (
        <MenuItem
          key="leave-out"
          icon={Calculator}
          destructive
          onClick={() => askLeftOut(judge, true)}
        >
          Puanları sayılmasın…
        </MenuItem>
      ) : null,
      assigns && !judge.revokedAt ? (
        <MenuItem key="off" icon={UserMinus} destructive onClick={() => askOff(judge)}>
          Jüriden al…
        </MenuItem>
      ) : null,
    ].filter(Boolean);
    return items.length ? <RowMenu rowName={judge.name}>{items}</RowMenu> : null;
  };

  const list = (
    <ul aria-label="Jüri üyeleri" className="divide-border-subtle divide-y">
      {all.map((judge) => (
        <li key={judge.id} className="flex min-h-10 items-center gap-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="min-w-0 break-words">{judge.name}</span>
              {judge.revokedAt ? <StatusChip kind="neutral" label="Jüriden alındı" /> : null}
              {judge.scoresExcludedAt ? <StatusChip {...LEFT_OUT} /> : null}
            </p>
            <p className={cn('text-secondary-foreground break-words tabular-nums', TEXT_SECONDARY)}>
              {[
                here(judge)
                  ? found?.judges.some((one) => one.id === judge.id) && judgeLine(found, judge)
                  : 'Bu aşamada değil',
                several &&
                  (judge.stageIds.length
                    ? judge.stageIds.map(stageLabel).join(', ')
                    : 'Bütün jürili aşamalar'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          {menuOf(judge)}
        </li>
      ))}
    </ul>
  );
  const open = rows.find((row) => row.submission.id === opened) ?? null;

  return (
    <div ref={judges.place} tabIndex={-1} className="outline-hidden">
      <ObjectCard
        title="Jüri"
        action={
          assignable && on ? (
            <ActionButton icon={Plus} label="Jüri ekle" showLabel onClick={() => setAdding(true)} />
          ) : undefined
        }
      >
        {judges.error ? (
          <ReadFailure
            message={judgingProblem(judges.error, 'Jüri yüklenemedi')}
            onRetry={judges.retry}
          />
        ) : null}
        {!on ? null : !all.length ? (
          <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Henüz jüri yok</p>
        ) : (
          <div ref={progress.place} tabIndex={-1} className="space-y-3 outline-hidden">
            {competes ? (
              <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
                Bu yarışmaya katıldığın için jürinin ne kadar puanladığını göremezsin.
              </p>
            ) : progress.error ? (
              <ReadFailure
                message={judgingProblem(progress.error, 'Puanlamanın durumu yüklenemedi')}
                onRetry={progress.retry}
              />
            ) : !found ? (
              <PageSkeleton variant="list" />
            ) : (
              <p className={cn('text-secondary-foreground tabular-nums', TEXT_SECONDARY)}>
                {rows.length
                  ? `${complete} / ${rows.length} teslimin puanlaması tamam.`
                  : 'Puanlanacak teslim yok.'}
              </p>
            )}
            {rows.length ? (
              <PillsRow>
                <FilterPills
                  aria-label="Jüriyi göster"
                  value={view}
                  onValueChange={setView}
                  options={[
                    { value: 'judges', label: 'Jüri üyeleri', count: all.length },
                    { value: 'submissions', label: 'Teslimler', count: rows.length },
                  ]}
                />
              </PillsRow>
            ) : null}
            {rows.length && view === 'submissions' ? (
              <SubmissionProgressList
                rows={rows}
                minJudges={minJudges}
                title={words.title}
                onOpen={setOpened}
              />
            ) : (
              list
            )}
          </div>
        )}
      </ObjectCard>
      {found ? (
        <GivenDrawer
          row={open}
          judging={found}
          completable={assignable && !competition.latestResult}
          onClose={() => setOpened(null)}
        />
      ) : null}
      {takes ? (
        <AddJudge
          competitionId={id}
          stages={choices}
          noteOf={(userId) => {
            const had = all.find((one) => one.userId === userId);
            return had ? leftOutText(had) : null;
          }}
          onRefused={noteEnded}
          open={adding}
          onClose={() => setAdding(false)}
          onAdded={changed}
        />
      ) : null}
      {dialog}
    </div>
  );
}

/** Every submission there is to score, with who has not yet; a row opens it. */
function SubmissionProgressList({
  rows,
  minJudges,
  title,
  onOpen,
}: {
  rows: SubmissionProgress[];
  minJudges: number;
  title: string;
  onOpen: (submissionId: string) => void;
}) {
  const [shown, setShown] = useState(LIST_ROWS);
  const least = Math.max(1, minJudges);
  const lineOf = ({ waiting, left, done }: SubmissionProgress) =>
    [
      waiting.length
        ? `Bekleyen: ${nameList(waiting)}`
        : done < least && `En az ${least} jüri puanlamalı`,
      left.length && `Puanı yarım kalan: ${nameList(left.map(({ name }) => name))}`,
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <div className="space-y-2">
      <DataList
        className="max-sm:[&_[role=row]]:gap-2 max-sm:[&_[role=row]]:px-0"
        columns={[
          {
            id: 'name',
            width: 'minmax(0,1fr)',
            header: title,
            cell: (row) => {
              const line = lineOf(row);
              return (
                <span className="block min-w-0 py-0.5">
                  <span className="text-foreground block text-sm break-words">
                    {row.submission.entrantName}
                  </span>
                  {line ? (
                    <span className="text-secondary-foreground block text-xs/4 break-words">
                      {line}
                    </span>
                  ) : null}
                </span>
              );
            },
          },
          {
            id: 'done',
            width: '5rem',
            align: 'end',
            header: 'Puanlayan',
            cell: ({ done, of }) => (
              <span className="text-foreground text-sm tabular-nums">
                {done} / {of}
              </span>
            ),
          },
        ]}
        rows={rows.slice(0, shown)}
        getRowId={({ submission }) => submission.id}
        onRowSelect={({ submission }) => onOpen(submission.id)}
        rowLabel={({ submission, done, of }) =>
          `${submission.entrantName}: ${of} jüriden ${done} puanladı`
        }
      />
      <MoreRows
        left={rows.length - shown}
        name="Teslimler"
        onMore={() => setShown((now) => now + LIST_ROWS * 2)}
      />
    </div>
  );
}

/** What each judge has done with a submission, and what they gave once core tells it. */
function GivenDrawer({
  row,
  judging: { stage, judges },
  completable,
  onClose,
}: {
  /** Null: closed. */
  row: SubmissionProgress | null;
  judging: Judging;
  /** Whether the reader may still have a half score completed. */
  completable: boolean;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(row);
  if (row && row !== shown) setShown(row);
  const one = shown?.submission;
  return (
    <Drawer open={row !== null} onClose={onClose} title={one?.entrantName ?? ''}>
      {one ? (
        <>
          <p className={cn('text-secondary-foreground tabular-nums', TEXT_SECONDARY)}>
            {one.version}. sürüm · {WHEN.format(new Date(one.submittedAt))}
          </p>
          {one.judges.length ? (
            <ul aria-label="Jüri" className="divide-border-subtle divide-y">
              {one.judges.map(({ judgeId, state, given }) => {
                const judge = judges.find((found) => found.id === judgeId);
                // An erased account is not assigned again
                const chip = judgeChip(state, judge, stage);
                const text = given && givenText(given, stage, state);
                const half = judge?.userId && shown?.left.some(({ id }) => id === judgeId);
                return (
                  <li key={judgeId} className="space-y-1 py-2">
                    <p className="text-foreground flex items-start justify-between gap-3 text-sm">
                      <span className="min-w-0 break-words">{judge?.name ?? 'Bir jüri'}</span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <StatusChip {...chip} />
                        {judge?.scoresExcludedAt && chip !== LEFT_OUT ? (
                          <StatusChip {...LEFT_OUT} />
                        ) : null}
                      </span>
                    </p>
                    {half && completable ? (
                      <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
                        Bitirmesi için onu yeniden bu aşamanın jürisine al ya da şimdiki puanıyla
                        ilan et.
                      </p>
                    ) : null}
                    {text ? (
                      <p
                        className={cn(
                          'text-secondary-foreground break-words tabular-nums',
                          TEXT_SECONDARY,
                        )}
                      >
                        {text}
                      </p>
                    ) : null}
                    {given?.comment ? (
                      <p className="text-foreground text-sm break-words whitespace-pre-wrap">
                        {given.comment}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>Bu aşamada jüri yok</p>
          )}
        </>
      ) : null}
    </Drawer>
  );
}

/** A Member by name, or a guest by the whole address, then asked about: assigned at once. */
function AddJudge({
  competitionId,
  stages,
  noteOf,
  onRefused,
  open,
  onClose,
  onAdded,
}: {
  competitionId: string;
  /** Those that judges score. */
  stages: Array<{ id: string; name: string }>;
  /** What there is to know of somebody who was a judge before. */
  noteOf: (userId: string) => string | null;
  onRefused: (err: unknown) => void;
  open: boolean;
  onClose: () => void;
  onAdded: () => Promise<unknown>;
}) {
  const notify = useNotify();
  const [confirm, dialog] = useConfirm();
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [already, setAlready] = useState<string | null>(null);
  const chosen = useRef<string[] | null>([]);
  const search = usePickerSearch(
    open,
    query,
    async (typed) => {
      try {
        return await judgingApi.candidates(competitionId, typed);
      } catch (err) {
        setProblem(judgingProblem(err, 'Kişiler aranamadı'));
        throw err;
      }
    },
    MEMBER_CANDIDATE_MIN,
  );

  function type(next: string) {
    setQuery(next);
    setAlready(null);
  }

  function close() {
    type('');
    onClose();
  }

  function pick(userId: string) {
    const person = search.people.find((one) => one.userId === userId);
    if (!person) return;
    if (person.judge) {
      setAlready(`${person.name} zaten jüride.`);
      return;
    }
    setAlready(null);
    chosen.current = [];
    confirm({
      title: `${person.name} jüri olsun mu?`,
      description: [
        noteOf(userId),
        'Teslimleri görür ve puanlar; yarışmanın geri kalanını göremez. Ona bildirim gitmez, sen haber ver.',
      ]
        .filter(Boolean)
        .join(' '),
      content:
        stages.length > 1 ? (
          <StageChoice
            stages={stages}
            start={[]}
            onChange={(ids) => {
              chosen.current = ids;
            }}
          />
        ) : undefined,
      actionLabel: 'Jüri yap',
      destructive: false,
      closesDrawer: true,
      failure: (err) => problemOf(err, 'Jüri eklenemedi'),
      onConfirm: async () => {
        const stageIds = chosen.current;
        if (!stageIds) throw new Error(STAGE_REQUIRED);
        try {
          await judgingApi.assign(competitionId, { userId, stageIds });
        } catch (err) {
          onRefused(err);
          throw err;
        }
        close();
        notify.success(`${person.name} jüriye eklendi`);
        await onAdded();
      },
    });
  }

  return (
    <PickerDrawer
      open={open}
      onClose={close}
      title="Jüri ekle"
      query={query}
      onQuery={type}
      placeholder="Ad ya da soyad; misafir için tam e-posta"
      loading={search.loading}
      failed={search.failed}
      error={search.failed ? problem : already}
      options={search.people.map((person) => ({
        id: person.userId,
        title: person.name,
        subtitle: person.email,
        marker: person.judge ? 'Jüride' : undefined,
      }))}
      emptyMessage={
        !search.ready
          ? MEMBER_CANDIDATE_HINT
          : query.includes('@')
            ? 'Bu adresle açılmış hesap yok'
            : 'Kişi bulunamadı'
      }
      onPick={pick}
    >
      {dialog}
    </PickerDrawer>
  );
}
