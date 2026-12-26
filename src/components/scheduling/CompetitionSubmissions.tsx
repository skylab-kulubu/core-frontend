'use client';

import { Button, FilterPills, MenuItem, SearchInput, cn } from '@skylab-kulubu/skylcn-ui';
import { Inbox } from 'lucide-react';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { PillsRow } from '@/components/chrome/ListToolbar';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { PageSkeleton } from '@/components/chrome/PageSkeleton';
import { ReadFailure, useReadOf } from '@/components/scheduling/CompetitionAdjustments';
import { SubmissionSettingsDrawer } from '@/components/scheduling/CompetitionSubmissionForms';
import { SubmissionList } from '@/components/scheduling/CompetitionSubmissionList';
import {
  ArchivedSubmissionsDrawer,
  SubmissionDrawer,
  type ReviewTarget,
} from '@/components/scheduling/CompetitionSubmissionReview';
import { isJudged, type Stage } from '@/lib/api/competition-questions';
import {
  submissionsApi,
  type StageSubmission,
  type SubmissionSettings,
} from '@/lib/api/competition-submissions';
import type { Competition, Entrant, EntrantWords } from '@/lib/api/competitions';
import { ProblemError } from '@/lib/api/core';
import {
  filtersOf,
  groupOf,
  passed,
  sorted,
  submissionProblem,
  takesText,
  windowText,
  type SubmissionFilter,
  type SubmissionRow,
} from '@/lib/competition-submissions';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** A list this long is searched by name. */
const SEARCHED = 10;

/** Of the filters that are there without anybody under them. */
const EMPTY: Partial<Record<SubmissionFilter, string>> = {
  all: 'Teslim yok',
  pending: 'Bekleyen teslim yok',
  accepted: 'Kabul edilen yok',
  rejected: 'Reddedilen yok',
};

const outText = (entrant: Entrant | undefined) =>
  entrant?.status === 'withdrawn'
    ? 'yarışmadan çekildi'
    : entrant?.status === 'disqualified'
      ? 'diskalifiye'
      : 'bu aşamada değil';

/**
 * What the Entrants of the Stage on screen hand in: its settings, everyone with what they sent, and
 * the decisions. Nothing where core takes no submissions.
 */
export function useSubmissions({
  competition,
  stage,
  manages,
  editable,
  present,
  entrants,
  nameOf,
  words,
  onHistory,
}: {
  competition: Competition | null;
  /** The one on screen; null until it is known. */
  stage: Stage | null;
  manages: boolean;
  editable: boolean;
  /** Who is in the Stage; null until it is known. */
  present: Array<{ entrantId: string; displayName: string }> | null;
  /** Everyone of the Competition, those out of it too. */
  entrants: Entrant[];
  nameOf: (entrantId: string) => string;
  words: EntrantWords;
  /** Reads the history again, which says what was done here. */
  onHistory: () => void;
}) {
  const id = competition?.id ?? '';
  const stageId = stage?.id ?? '';
  const loadSettings = useCallback(() => submissionsApi.settings(id, stageId), [id, stageId]);
  const settings = useReadOf<{ settings: SubmissionSettings | null } | null>(
    stageId,
    loadSettings,
    manages && stageId !== '',
    id,
  );
  const now = settings.found?.settings ?? null;
  const loadList = useCallback(() => submissionsApi.list(id, stageId), [id, stageId]);
  const on = settings.found !== null;
  // Before anything is taken too: it tells who competes, and may set nothing up
  const list = useReadOf<StageSubmission[]>(stageId, loadList, on, id);
  const [setting, setSetting] = useState(false);
  const [target, setTarget] = useState<ReviewTarget | null>(null);
  const place = useRef<HTMLDivElement>(null);
  const [old, setOld] = useState<{ id: string; name: string } | null>(null);
  const [of, setOf] = useState(stageId);
  if (of !== stageId) {
    setOf(stageId);
    setSetting(false);
    setTarget(null);
    setOld(null);
  }

  const competes = list.error instanceof ProblemError && list.error.code === 'competes_here';
  const removes = competition?.can?.archive === true;
  const read = () => Promise.all([settings.read(), on ? list.read() : null]);
  const changed = async () => {
    await read();
    onHistory();
  };
  const listed = async () => {
    await list.read();
    onHistory();
  };

  const entrantOf = (entrantId: string) => entrants.find((one) => one.id === entrantId);
  const rowOf = (one: StageSubmission, out: string | null = null): SubmissionRow => ({
    entrantId: one.entrantId,
    name: nameOf(one.entrantId),
    members: entrantOf(one.entrantId)?.members ?? [],
    out,
    last: one,
  });
  const sent = list.found ?? [];
  const inStage = present ?? [];
  // Who left the Stage keeps what they sent, and it may still be decided on
  const rows = sorted([
    ...sent.map((one) =>
      rowOf(
        one,
        present === null || inStage.some(({ entrantId }) => entrantId === one.entrantId)
          ? null
          : outText(entrantOf(one.entrantId)),
      ),
    ),
    ...inStage
      .filter(({ entrantId }) => !sent.some((one) => one.entrantId === entrantId))
      .map(
        ({ entrantId, displayName }): SubmissionRow => ({
          entrantId,
          name: displayName,
          members: entrantOf(entrantId)?.members ?? [],
          out: null,
          last: null,
        }),
      ),
  ]);
  const takes = competition !== null && ['open', 'running', 'closed'].includes(competition.status);

  let item: ReactNode = null;
  if (editable && stage && on && !now && !competes && (list.found || list.error))
    item = (
      <MenuItem key="submissions" icon={Inbox} onClick={() => setSetting(true)}>
        Teslim al…
      </MenuItem>
    );

  const failed = settings.error ?? (competes ? null : list.error);
  const card =
    competition && stage && manages && (now || settings.error) ? (
      <div ref={place} tabIndex={-1} className="outline-hidden">
        <ObjectCard
          title="Teslimler"
          action={
            now && editable && !competes ? (
              <Button
                className={BUTTON_TEXT}
                size="sm"
                variant="outline"
                onClick={() => setSetting(true)}
              >
                Teslim ayarı
              </Button>
            ) : undefined
          }
        >
          {now ? (
            <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
              {windowText(now, competition.status, new Date())}
              {competition.status === 'cancelled' ? null : ` Alınan: ${takesText(now)}.`}
            </p>
          ) : null}
          {competes ? (
            <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
              {submissionProblem(list.error, '')}
            </p>
          ) : null}
          {failed ? (
            <ReadFailure
              message={submissionProblem(failed, 'Teslimler yüklenemedi')}
              onRetry={() => void (settings.error ? settings.retry() : list.retry())}
            />
          ) : null}
          {!now || competes || (list.error && !list.found) ? null : list.found === null ? (
            <PageSkeleton variant="list" />
          ) : sent.length || (takes && !(now.opensAt && !passed(now.opensAt, new Date()))) ? (
            <Desk
              rows={rows}
              title={words.title}
              onOpen={(entrantId, among) => setTarget({ entrantId, among })}
            />
          ) : null}
        </ObjectCard>
      </div>
    ) : null;

  const drawers =
    competition && stage && on ? (
      <>
        {editable ? (
          <SubmissionSettingsDrawer
            competitionId={id}
            stage={stage}
            settings={now}
            open={setting}
            onClose={() => setSetting(false)}
            onChanged={changed}
          />
        ) : null}
        {now ? (
          <SubmissionDrawer
            place={{ competitionId: id, stageId }}
            settings={now}
            judged={isJudged(stage) && !competition.latestResult}
            rows={rows}
            target={target}
            list={place}
            decides={editable}
            removes={removes}
            sendsFor={(row) =>
              editable && takes && row.out === null && row.last?.status !== 'disqualified'
            }
            onClose={() => setTarget(null)}
            onChanged={listed}
          />
        ) : null}
        <ArchivedSubmissionsDrawer
          competitionId={id}
          stage={old}
          rowOf={rowOf}
          removes={removes}
          onClose={() => setOld(null)}
          onChanged={onHistory}
        />
      </>
    ) : null;

  return {
    /** Turns it on, where nothing is taken yet; then the card has its settings. */
    item,
    card,
    drawers,
    read,
    /** Opens those of a Stage that was taken out; undefined where there are none to read. */
    openArchived: on && manages && !competes ? setOld : undefined,
  };
}

/** Everyone of the Stage by what became of what they sent. */
function Desk({
  rows,
  title,
  onOpen,
}: {
  rows: SubmissionRow[];
  title: string;
  onOpen: (entrantId: string, among: string[]) => void;
}) {
  const [picked, setPicked] = useState<SubmissionFilter | null>(null);
  const [name, setName] = useState('');
  const filters = filtersOf(rows);
  const has = (value: SubmissionFilter) => filters.some((one) => one.value === value);
  // What there is to do first; the reader's own choice stays, while it is there to make
  const start = rows.some((row) => groupOf(row) === 'pending') ? 'pending' : 'all';
  const filter = picked && has(picked) ? picked : start;
  const wanted = name.trim().toLocaleLowerCase('tr-TR');
  const found = rows.filter(
    (row) =>
      (filter === 'all' || groupOf(row) === filter) &&
      [row.name, ...row.members.map((one) => one.displayName)].some((text) =>
        text.toLocaleLowerCase('tr-TR').includes(wanted),
      ),
  );
  return (
    <div className="space-y-3">
      <PillsRow>
        <FilterPills
          aria-label="Teslimleri süz"
          value={filter}
          onValueChange={setPicked}
          options={filters.map(({ value, label, count }) => ({ value, label, count }))}
        />
      </PillsRow>
      {rows.length > SEARCHED ? (
        <SearchInput
          aria-label="Teslimlerde ara"
          placeholder="Ad ara"
          value={name}
          onValueChange={setName}
        />
      ) : null}
      {found.length ? (
        <SubmissionList
          key={`${filter} ${wanted}`}
          rows={found}
          title={title}
          onOpen={({ entrantId }) =>
            onOpen(
              entrantId,
              found.map((row) => row.entrantId),
            )
          }
        />
      ) : (
        <p className={cn('text-subtle-foreground', TEXT_SECONDARY)}>
          {wanted ? 'Bu adla kimse yok' : EMPTY[filter]}
        </p>
      )}
    </div>
  );
}
