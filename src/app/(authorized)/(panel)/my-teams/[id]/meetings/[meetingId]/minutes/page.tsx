'use client';

import { Button, Notice, cn } from '@skylab-kulubu/skylcn-ui';
import { ListPlus, Pencil, Printer, RefreshCw, Send } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import { ActionItemDrawer, ActionItems } from '@/components/workspace/ActionItems';
import { MeetingTabs } from '@/components/workspace/MeetingTabs';
import { MinutesEditor, type PersonOption } from '@/components/workspace/MinutesEditor';
import { MinutesSheet } from '@/components/workspace/MinutesSheet';
import { MinutesText } from '@/components/workspace/MinutesText';
import {
  LeaveForTeamPage,
  WorkspaceSummaryNotice,
  useTeamWorkspace,
} from '@/components/workspace/TeamWorkspace';
import { useScopePeople, useTeamRoster } from '@/components/workspace/team-roster';
import { useAuth } from '@/context/AuthContext';
import { ProblemError } from '@/lib/api/core';
import {
  WORKSPACE_PROBLEMS as P,
  workspacesApi,
  type Meeting,
  type Minutes,
} from '@/lib/api/workspaces';
import { coreProblemMessage } from '@/lib/core-problems';
import {
  emptyMinutes,
  minutesAbsence,
  minutesBody,
  minutesForm,
  minutesProblemMessage,
  minutesRefusal,
  rebaseMinutes,
  sameMinutes,
  sameWritten,
  type MinutesForm,
} from '@/lib/team-minutes';
import {
  ATTENDANCE_LABELS,
  asKnown,
  dateLabel,
  lineName,
  meetingHref,
  shortWhen,
  timeRange,
  workspaceTeamName,
} from '@/lib/team-workspace';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { DISCARD_ACTION, DISCARD_TITLE, useUnsavedChanges } from '@/lib/ui/use-unsaved-changes';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** While the meeting has not begun, the clock is looked at this often. */
const CLOCK_MS = 30_000;

type Absence = 'unpublished' | 'off';

/** Each person once, by name. */
function everyone(...lists: ReadonlyArray<readonly PersonOption[]>): PersonOption[] {
  const all = new Map<string, PersonOption>();
  for (const { id, name } of lists.flat()) if (!all.has(id)) all.set(id, { id, name });
  return [...all.values()].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}

/** The form holds text that is not in the minutes it was opened over. */
function holdsTyping({ minutes, form }: { minutes: Minutes | null; form: MinutesForm }): boolean {
  return minutes !== null && !sameMinutes(minutesForm(minutes), form);
}

/** Somebody else wrote, or published, since the version the reader has. */
function writtenSince(error: unknown): boolean {
  return (
    error instanceof ProblemError &&
    (error.code === P.minutesChanged || error.code === P.minutesPublished)
  );
}

/**
 * A meeting's minutes. Its managers write them once it has begun (who chaired, notes, decisions),
 * give the work out as tasks and publish; published ones can still be corrected. Two people may
 * write at once: a save over somebody else's keeps what was typed and shows the newer text. Who
 * reads the meeting reads the published minutes. Everybody can print them (A4).
 */
export default function MinutesPage() {
  const params = useParams<{ meetingId: string }>();
  const meetingId = decodeURIComponent(params.meetingId);
  const workspace = useTeamWorkspace();
  const teamId = workspace?.teamId ?? '';
  const summary = workspace?.summary ?? null;
  const { user } = useAuth();
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [minutes, setMinutes] = useState<Minutes | null>(null);
  const [absence, setAbsence] = useState<Absence | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<MinutesForm>({ notes: '', decisions: '', chairId: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Published minutes open to read; "Düzenle" opens the form
  const [correcting, setCorrecting] = useState(false);
  // What somebody else saved while the reader was typing
  const [newer, setNewer] = useState<Minutes | null>(null);
  const [adding, setAdding] = useState(false);
  const [now, setNow] = useState(() => new Date());

  // A question's answer runs later than the render that asked it: it reads what is there then
  const latest = useRef({ minutes, form });
  latest.current = { minutes, form };
  // The text of a save whose answer never came: core may hold it
  const lost = useRef<MinutesForm | null>(null);
  // The last conflict's newer text was read, so the page shows it
  const conflictShown = useRef(false);

  const take = useCallback((read: Minutes) => {
    const next = minutesForm(read);
    latest.current = { minutes: read, form: next };
    lost.current = null;
    setMinutes(read);
    setForm(next);
    setNewer(null);
    setFormError(null);
  }, []);

  /** What a read answered: typed text stays, and shows beside a newer one. */
  const receive = useCallback(
    (read: Minutes) => {
      const at = latest.current;
      if (!holdsTyping(at) || sameWritten(minutesForm(read), at.form)) take(read);
      else if (read.version === at.minutes?.version) setMinutes(read);
      else setNewer(read);
    },
    [take],
  );

  const load = useCallback(async () => {
    if (!teamId) return;
    try {
      const [readMeeting, readMinutes] = await Promise.all([
        workspacesApi.getMeeting(teamId, meetingId),
        workspacesApi.getMinutes(teamId, meetingId).catch((cause) => {
          const missing = minutesAbsence(cause);
          if (!missing) throw cause;
          return missing;
        }),
      ]);
      setMeeting(asKnown(readMeeting));
      setNow(new Date());
      if (typeof readMinutes === 'string') {
        if (holdsTyping(latest.current)) {
          setError('Tutanak yüklenemedi');
          return;
        }
        setAbsence(readMinutes);
        setMinutes(null);
      } else {
        setAbsence(null);
        receive(readMinutes);
      }
      setError(null);
    } catch (cause) {
      setError(coreProblemMessage(cause, 'Tutanak yüklenemedi'));
    }
  }, [teamId, meetingId, receive]);

  useEffect(() => {
    void load();
  }, [load]);

  useChromeCrumbName(meetingHref(teamId, meetingId), meeting?.title);

  const manages = Boolean(minutes?.can.manage);
  const refusal = meeting ? minutesRefusal(meeting, now) : null;
  const waits = manages && refusal !== null && meeting?.status === 'scheduled';
  useEffect(() => {
    if (!waits) return;
    const timer = setInterval(() => setNow(new Date()), CLOCK_MS);
    return () => clearInterval(timer);
  }, [waits]);

  const writes = manages && refusal === null;
  const published = minutes?.state === 'published';
  const editing = writes && (!published || correcting);
  const saved = useMemo(() => (minutes ? minutesForm(minutes) : null), [minutes]);
  const dirty = Boolean(editing && saved && !sameMinutes(saved, form));
  const guard = useUnsavedChanges(dirty);

  const roster = useTeamRoster(summary, writes);
  const scope = useMemo(
    () => (meeting?.scope ?? []).filter((id) => id !== teamId),
    [meeting, teamId],
  );
  const scoped = useScopePeople(scope, writes);
  const participants = minutes?.participants.people;
  const came = useMemo<PersonOption[]>(
    () =>
      (participants ?? []).flatMap((person) =>
        person.userId ? [{ id: person.userId, name: lineName(person) }] : [],
      ),
    [participants],
  );
  // Who came can always be named, also without a roster
  const people = useMemo(() => everyone(roster, came), [roster, came]);
  const assignees = useMemo(
    () => everyone(scope.length ? scoped : roster, came),
    [scope, scoped, roster, came],
  );
  const chair = minutes?.chair;
  const chairs = useMemo(() => {
    const named: PersonOption[] = [];
    // The writer may have chaired from outside the Team; who is named already stays
    if (user) {
      const name = `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.username;
      named.push({ id: user.id, name });
    }
    if (chair?.userId) named.push({ id: chair.userId, name: lineName(chair) });
    return everyone(people, named);
  }, [people, user, chair]);

  if (!workspace) return <LeaveForTeamPage />;
  if (error && !meeting) {
    return <EmptyState kind="failed" title={error} onRetry={() => void load()} />;
  }
  if (!meeting || (!minutes && !absence)) {
    return <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>;
  }
  if (absence === 'off') {
    return <EmptyState kind="first-use" title="Tutanak henüz açık değil" />;
  }

  /** core's answer to `sent`: text typed meanwhile stays over it. Answers whether none was. */
  function settle(answer: Minutes, sent: MinutesForm): boolean {
    if (sameMinutes(latest.current.form, sent)) {
      take(answer);
      return true;
    }
    latest.current = { ...latest.current, minutes: answer };
    setMinutes(answer);
    setNewer(null);
    return false;
  }

  /**
   * Writes `typed` over `over`; the answer becomes what is saved. Throws what core refused; text
   * somebody else saved meanwhile is then beside the form. A save whose answer was lost may have
   * been written: the reader's own text is not somebody else's change, unless they published it meanwhile.
   */
  async function write(typed: MinutesForm, over: Minutes): Promise<Minutes> {
    const result = minutesBody(typed, over.version);
    if ('error' in result) throw new Error(result.error);
    conflictShown.current = false;
    let answer: Minutes;
    try {
      answer = await workspacesApi.putMinutes(teamId, meetingId, result.body);
    } catch (cause) {
      if (!(cause instanceof ProblemError) || cause.status >= 500) lost.current = typed;
      if (!writtenSince(cause)) throw cause;
      const read = await workspacesApi.getMinutes(teamId, meetingId).catch(() => null);
      const own = lost.current;
      // A save never publishes: somebody else did
      const publishedSince = read?.state === 'published' && over.state !== 'published';
      if (read && !publishedSince && sameWritten(minutesForm(read), typed)) answer = read;
      else if (read && !publishedSince && own && sameWritten(minutesForm(read), own)) {
        lost.current = null;
        return write(typed, read);
      } else {
        if (read) {
          // The same words published are news too
          if (publishedSince) setNewer(read);
          else receive(read);
          conflictShown.current = true;
        }
        throw cause;
      }
    }
    lost.current = null;
    settle(answer, typed);
    return answer;
  }

  async function save(typed: MinutesForm, over: Minutes) {
    const result = minutesBody(typed, over.version);
    if ('error' in result) {
      setFormError(result.error);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const answer = await write(typed, over);
      if (sameMinutes(latest.current.form, minutesForm(answer))) setCorrecting(false);
      notify.success('Tutanak kaydedildi');
    } catch (cause) {
      // The newer text beside the form says it better
      if (!writtenSince(cause) || !conflictShown.current) {
        setFormError(minutesProblemMessage(cause, 'Kaydedilemedi'));
      }
    } finally {
      setSaving(false);
    }
  }

  function keepMine() {
    if (!newer || !saved) return;
    const typed = rebaseMinutes(saved, form, minutesForm(newer));
    latest.current = { minutes: newer, form: typed };
    setMinutes(newer);
    setForm(typed);
    setNewer(null);
    setCorrecting(newer.state === 'published');
    void save(typed, newer);
  }

  function takeNewer() {
    if (!newer) return;
    const read = newer;
    confirm({
      title: DISCARD_TITLE,
      actionLabel: DISCARD_ACTION,
      destructive: true,
      onConfirm: () => take(read),
    });
  }

  function startCorrecting() {
    setError(null);
    setCorrecting(true);
  }

  function stopCorrecting() {
    const back = () => {
      if (latest.current.minutes) take(latest.current.minutes);
      setCorrecting(false);
    };
    if (!dirty) {
      back();
      return;
    }
    confirm({
      title: DISCARD_TITLE,
      actionLabel: DISCARD_ACTION,
      destructive: true,
      onConfirm: back,
    });
  }

  function publish() {
    if (!saved) return;
    const result = minutesBody(form, 0);
    if ('error' in result) {
      setFormError(result.error);
      return;
    }
    confirm({
      title: 'Tutanak yayımlansın mı?',
      description:
        'Toplantının kapsamındaki herkes okur. Yayımlanan tutanak düzeltilebilir ama taslağa dönmez.',
      actionLabel: dirty ? 'Kaydet ve yayımla' : 'Yayımla',
      destructive: false,
      failure: (cause) => minutesProblemMessage(cause, 'Yayımlanamadı'),
      onConfirm: async () => {
        const at = latest.current;
        if (!at.minutes) return;
        const text = holdsTyping(at) ? await write(at.form, at.minutes) : at.minutes;
        const sent = minutesForm(text);
        let answer: Minutes;
        try {
          answer = await workspacesApi.publishMinutes(teamId, meetingId, text.version);
        } catch (cause) {
          if (!writtenSince(cause)) throw cause;
          const read = await workspacesApi.getMinutes(teamId, meetingId).catch(() => null);
          // Published already with this very text: the first answer was lost on the way
          if (read?.state !== 'published' || !sameWritten(minutesForm(read), sent)) {
            if (read) receive(read);
            throw cause;
          }
          answer = read;
        }
        // The question may have been left before the answer came: what was typed since stays open
        setCorrecting(!settle(answer, sent));
        notify.success('Tutanak yayımlandı');
      },
    });
  }

  /** The items alone: the text being typed, and the version it is over, stay. */
  async function itemAdded() {
    setAdding(false);
    const read = await workspacesApi.getMinutes(teamId, meetingId).catch(() => null);
    if (!read) return;
    setMinutes((held) => (held ? { ...held, actionItems: read.actionItems } : held));
  }

  const counts = minutes?.participants.counts;
  const cameCount = (counts?.present ?? 0) + (counts?.late ?? 0);
  const readsPeople = Boolean(participants);
  const nothingWritten = !minutes || (emptyMinutes(form) && !minutes.version);
  // Before anything is written there is nothing to print
  const prints = Boolean(minutes && minutes.state !== 'none');

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <WorkspaceSummaryNotice workspace={workspace} />
      <MeetingTabs teamId={teamId} meetingId={meetingId} active="minutes" />
      {minutes ? (
        <CommandBar label="Tutanak komutları">
          {writes && !published ? (
            <Command
              primary
              icon={Send}
              label="Yayımla"
              disabled={saving || newer !== null || nothingWritten}
              onClick={publish}
            />
          ) : null}
          {writes && published && !correcting ? (
            <Command icon={Pencil} label="Düzenle" onClick={startCorrecting} />
          ) : null}
          {writes ? (
            <Command icon={ListPlus} label="Aksiyon maddesi ekle" onClick={() => setAdding(true)} />
          ) : null}
          {prints ? (
            <Command
              icon={Printer}
              label="Yazdır / PDF"
              disabled={dirty}
              title={dirty ? 'Önce kaydet.' : undefined}
              onClick={() => window.print()}
            />
          ) : null}
          {editing ? null : <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />}
        </CommandBar>
      ) : null}
      {error ? <EmptyState kind="failed" title={error} onRetry={() => void load()} /> : null}

      {newer ? (
        <>
          <Notice
            role="alert"
            tone="warning"
            title={
              newer.state === 'published' && !published
                ? 'Tutanak bu arada yayımlandı'
                : 'Tutanak bu arada değişti'
            }
            action={
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  className={BUTTON_TEXT}
                  disabled={saving}
                  onClick={keepMine}
                >
                  Benimkini kaydet
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className={BUTTON_TEXT}
                  disabled={saving}
                  onClick={takeNewer}
                >
                  Günceli al
                </Button>
              </div>
            }
          >
            Yazdıkların kaydedilmedi, formda duruyor.
          </Notice>
          <ObjectCard
            title={`Güncel tutanak${newer.updatedAt ? ` · ${shortWhen(newer.updatedAt, now)}` : ''}`}
          >
            <MinutesText minutes={newer} now={now} />
          </ObjectCard>
        </>
      ) : null}

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <ObjectCard
            title={`${meeting.title} · ${dateLabel(meeting.startsAt)} ${timeRange(meeting)}`}
            action={
              minutes && minutes.state !== 'none' ? (
                <StatusChip
                  kind={published ? 'active' : 'draft'}
                  label={published ? 'Yayımlandı' : 'Taslak'}
                />
              ) : undefined
            }
          >
            {!minutes ? (
              <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Tutanak yayımlanmadı.</p>
            ) : editing ? (
              <div className="flex min-w-0 flex-col gap-4">
                {meeting.agenda ? (
                  <p className={cn('text-muted-foreground whitespace-pre-line', TEXT_SECONDARY)}>
                    Gündem: {meeting.agenda}
                  </p>
                ) : null}
                <MinutesEditor
                  form={form}
                  onChange={setForm}
                  people={chairs}
                  error={formError}
                  saving={saving}
                  dirty={dirty && newer === null}
                  onSave={() => void save(form, minutes)}
                  onCancel={published ? stopCorrecting : undefined}
                />
              </div>
            ) : refusal && minutes.state === 'none' ? (
              <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>{refusal}</p>
            ) : (
              <MinutesText minutes={minutes} agenda={meeting.agenda} now={now} />
            )}
          </ObjectCard>
          {minutes && (writes || minutes.actionItems.length) ? (
            <ObjectCard title="Aksiyon maddeleri">
              <ActionItems
                teamId={teamId}
                items={minutes.actionItems}
                now={now}
                opens={(item) =>
                  manages || readsPeople || Boolean(user && item.assignee.userId === user.id)
                }
              />
            </ObjectCard>
          ) : null}
        </div>
        {minutes && counts ? (
          <ObjectCard title={`Katılımcılar · ${cameCount}`}>
            <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
              {(['present', 'late', 'excused', 'absent'] as const)
                .map((status) => `${ATTENDANCE_LABELS[status]} ${counts[status] ?? 0}`)
                .join(' · ')}
            </p>
            {participants?.length ? (
              <ul className={cn('text-secondary-foreground space-y-1', TEXT_SECONDARY)}>
                {participants.map((person, index) => (
                  <li key={person.userId ?? `adsiz-${index}`}>
                    {lineName(person)}
                    {person.status === 'late' ? ' (geç)' : ''}
                  </li>
                ))}
              </ul>
            ) : null}
          </ObjectCard>
        ) : null}
      </div>

      {writes ? (
        <ActionItemDrawer
          open={adding}
          onClose={() => setAdding(false)}
          teamId={teamId}
          meetingId={meetingId}
          people={assignees}
          onAdded={() => void itemAdded()}
        />
      ) : null}
      {minutes && prints ? (
        <MinutesSheet
          minutes={minutes}
          meeting={meeting}
          team={workspaceTeamName(summary?.team ?? workspace.team)}
        />
      ) : null}
      {confirmDialog}
      {guard.dialog}
    </div>
  );
}
