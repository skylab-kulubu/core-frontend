'use client';

import { DataListTitle, MenuItem, cn } from '@skylab-kulubu/skylcn-ui';
import { Archive, ArchiveRestore, CalendarClock, Pencil, RefreshCw, Send } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { RowMenu, SummaryStrip } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { SidePanel, panelNeighbours } from '@/components/chrome/SidePanel';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import { TaskBar } from '@/components/workspace/TaskBar';
import { ExtensionDrawer, TaskDrawer } from '@/components/workspace/TaskForms';
import { TaskText } from '@/components/workspace/TaskText';
import { AssignmentView } from '@/components/workspace/TaskWork';
import {
  LeaveForTeamPage,
  WorkspaceSummaryNotice,
  useTeamWorkspace,
} from '@/components/workspace/TeamWorkspace';
import { subTeamNames, useTeamRoster } from '@/components/workspace/team-roster';
import {
  workspacesApi,
  type AssignmentLine,
  type AssignmentState,
  type Task,
} from '@/lib/api/workspaces';
import {
  SUBMISSION_TYPE_LABELS,
  TASK_STATE_LABELS,
  countsOf,
  extensionOf,
  handedIn,
  taskHref,
  taskPhase,
  taskProblemMessage,
  taskStateChip,
  taskStateLabel,
} from '@/lib/team-tasks';
import { minutesHref } from '@/lib/team-minutes';
import { dateLabel, lineName, scopeLabel, shortWhen, timeOf } from '@/lib/team-workspace';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** A line with a key of its own: an erased person's lines have no id. */
type Line = AssignmentLine & { key: string };

type View = 'all' | 'review' | AssignmentState | 'outOfScope';

const VIEW_ORDER: Array<{ value: View; label: string }> = [
  { value: 'review', label: 'Bekliyor' },
  { value: 'missing', label: 'Eksik' },
  { value: 'assigned', label: 'Atandı' },
  { value: 'returned', label: 'Düzeltme istendi' },
  { value: 'accepted', label: 'Kabul edildi' },
  { value: 'excused', label: 'Muaf' },
  { value: 'outOfScope', label: 'Kapsam dışı' },
];

function inView(line: AssignmentLine, view: View): boolean {
  if (view === 'all') return true;
  if (view === 'outOfScope') return line.outOfScope;
  if (view === 'review') return line.state === 'submitted' || line.state === 'late';
  return line.state === view;
}

/** "Salı 8 Aralık 2026 23:59". */
function longWhen(iso: string): string {
  return `${dateLabel(iso)} ${timeOf(iso)}`;
}

/**
 * One task. Its managers publish a draft, change it, archive it and give everyone who has not
 * submitted more time; whoever reviews people (a Leader, a Sub-team's Leader for theirs) sees
 * their table and opens a person's submission beside it: files through a read link, links,
 * text, versions, Kabul et / Düzeltme iste and the conversation; a person's own extension and
 * excuse from the row's menu. DK reads everything and writes nothing. A person with an
 * assignment sends their version, sees the review and talks under it.
 */
export default function TaskPage() {
  const params = useParams<{ taskId: string }>();
  const taskId = decodeURIComponent(params.taskId);
  const workspace = useTeamWorkspace();
  const teamId = workspace?.teamId ?? '';
  const summary = workspace?.summary ?? null;
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();

  const [task, setTask] = useState<Task | null>(null);
  const [lines, setLines] = useState<AssignmentLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [extending, setExtending] = useState<AssignmentLine | null>(null);
  const [panel, setPanel] = useState<string | null>(null);
  // A review or a message typed in the side panel: stepping away or closing asks first
  const [panelDirty, setPanelDirty] = useState(false);
  const [view, setView] = useState<View>('all');
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    if (!teamId) return;
    try {
      const read = await workspacesApi.getTask(teamId, taskId);
      setTask(read);
      setLines(
        read.can.readAssignments && read.status === 'published'
          ? await workspacesApi.assignments(teamId, taskId)
          : null,
      );
      setNow(new Date());
      setError(null);
    } catch (cause) {
      setError(taskProblemMessage(cause, 'Görev yüklenemedi'));
    }
  }, [teamId, taskId]);

  useEffect(() => {
    void load();
  }, [load]);

  useChromeCrumbName(taskHref(teamId, taskId), task?.title);
  const readsTable = Boolean(task?.can.readAssignments);
  const roster = useTeamRoster(summary, readsTable || Boolean(task?.can.manage));

  const rows = useMemo<Line[]>(
    () =>
      (lines ?? []).map((line, index) => ({ ...line, key: line.userId ?? `silinmis-${index}` })),
    [lines],
  );
  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    return rows.filter(
      (line) => inView(line, view) && (!q || lineName(line).toLocaleLowerCase('tr-TR').includes(q)),
    );
  }, [rows, view, query]);

  if (!workspace) return <LeaveForTeamPage />;
  if (error && !task) {
    return <EmptyState kind="failed" title={error} onRetry={() => void load()} />;
  }
  if (!task) {
    return <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>;
  }

  const phase = taskPhase(task, now);
  const open = phase === 'open' || phase === 'past';
  const manages = Boolean(task.can.manage);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setActionError(null);
    try {
      await action();
      notify.success(done);
      await load();
    } catch (cause) {
      setActionError(taskProblemMessage(cause, 'Kaydedilemedi'));
    } finally {
      setBusy(false);
    }
  }

  function publish() {
    confirm({
      title: 'Görev yayımlansın mı?',
      description:
        'Kapsamdaki herkese atanır. Teslim türü, puan ve kapsam yayından sonra değişmez.',
      actionLabel: 'Yayımla',
      failure: (cause) => taskProblemMessage(cause, 'Yayımlanamadı'),
      onConfirm: async () => {
        await workspacesApi.publishTask(teamId, taskId);
        notify.success('Görev yayımlandı');
        await load();
      },
    });
  }

  function archive() {
    confirm({
      title: 'Görev arşivlensin mi?',
      description:
        'Teslim, değerlendirme ve yorum kapanır. Görev ve teslimler silinmez, raporda kalır.',
      actionLabel: 'Arşivle',
      failure: (cause) => taskProblemMessage(cause, 'Arşivlenemedi'),
      onConfirm: async () => {
        await workspacesApi.archiveTask(teamId, taskId);
        notify.undoable(
          'Görev arşivlendi',
          async () => {
            await workspacesApi.restoreTask(teamId, taskId);
            await load();
          },
          'Görev arşivden çıktı',
        );
        await load();
      },
    });
  }

  function excuse(line: AssignmentLine) {
    if (!line.userId) return;
    const userId = line.userId;
    confirm({
      title: `${lineName(line)} bu görevden muaf tutulsun mu?`,
      description: 'Oranına sayılmaz. Varsa puanı ve değerlendirmesi silinir.',
      actionLabel: 'Muaf tut',
      failure: (cause) => taskProblemMessage(cause, 'Muaf tutulamadı'),
      onConfirm: async () => {
        await workspacesApi.updateAssignment(teamId, taskId, userId, { excused: true });
        notify.success('Muaf tutuldu');
        await load();
      },
    });
  }

  const name = (line: AssignmentLine) => lineName(line);
  // A reviewer who does not manage the task (a Sub-team's Leader) counts the lines they read
  const counts = lines && task.can.review && !manages ? countsOf(lines) : task.counts;
  const total = task.counts?.total ?? 0;
  const teamWide = scopeLabel(task.scope, summary);
  const facts = [
    `Son tarih ${longWhen(task.dueAt)}`,
    task.closeAt ? `kapanış ${longWhen(task.closeAt)}` : 'kapanış yok',
    `teslim: ${SUBMISSION_TYPE_LABELS[task.submissionType].toLocaleLowerCase('tr-TR')}`,
    task.maxScore !== null ? `${task.maxScore} puan` : null,
    readsTable || manages
      ? task.people.length
        ? `${task.people.length} kişi`
        : `${teamWide}${task.status === 'published' ? ` (${total} kişi)` : ''}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const stateWords =
    phase === 'draft'
      ? 'Taslak · yayımlayınca kapsamdaki herkese atanır.'
      : phase === 'archived'
        ? 'Arşivde · teslim, değerlendirme ve yorum kapalı.'
        : null;

  const reviewOpen = open;
  const columns = [
    {
      id: 'name',
      width: 'minmax(0,1fr)',
      header: 'Atanan',
      cell: (line: Line) => {
        const person = roster.find((row) => row.id === line.userId);
        const extended = extensionOf(line, task);
        const sub = [
          subTeamNames(person, summary),
          line.outOfScope ? 'kapsam dışı' : '',
          extended ? `ek süre ${shortWhen(extended, now)}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <DataListTitle
            title={name(line)}
            subtitle={
              sub ? (
                <span className={cn('text-muted-foreground block truncate', TEXT_SECONDARY)}>
                  {sub}
                </span>
              ) : undefined
            }
          />
        );
      },
    },
    {
      id: 'state',
      width: '10rem',
      header: 'Durum',
      cell: (line: Line) => (
        <StatusChip kind={taskStateChip(line.state)} label={taskStateLabel(line, task.maxScore)} />
      ),
    },
    {
      id: 'submitted',
      width: '9rem',
      from: 'md' as const,
      header: 'Teslim',
      cell: (line: Line) => (
        <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {line.submittedAt ? shortWhen(line.submittedAt, now) : '—'}
        </span>
      ),
    },
    ...(reviewOpen && rows.some((line) => line.canReview)
      ? [
          {
            id: 'menu',
            width: '2.5rem',
            interactive: true,
            cell: (line: Line) =>
              line.canReview && line.userId ? (
                <RowMenu rowName={name(line)}>
                  {line.versions > 0 ? (
                    <MenuItem onClick={() => setPanel(line.userId)}>Teslimi aç</MenuItem>
                  ) : null}
                  {line.state !== 'excused' ? (
                    <MenuItem onClick={() => setExtending(line)}>Ek süre ver</MenuItem>
                  ) : null}
                  {extensionOf(line, task) ? (
                    <MenuItem
                      onClick={() =>
                        void run(
                          () =>
                            workspacesApi.updateAssignment(teamId, taskId, line.userId as string, {
                              dueAt: null,
                            }),
                          'Ek süre geri alındı',
                        )
                      }
                    >
                      Ek süreyi geri al
                    </MenuItem>
                  ) : null}
                  {line.state === 'excused' ? (
                    <MenuItem
                      onClick={() =>
                        void run(
                          () =>
                            workspacesApi.updateAssignment(teamId, taskId, line.userId as string, {
                              excused: false,
                            }),
                          'Muafiyet kaldırıldı',
                        )
                      }
                    >
                      Muafiyeti kaldır
                    </MenuItem>
                  ) : (
                    <MenuItem destructive onClick={() => excuse(line)}>
                      Muaf tut
                    </MenuItem>
                  )}
                </RowMenu>
              ) : null,
          },
        ]
      : []),
  ];

  const viewCount = (value: View) => rows.filter((line) => inView(line, value)).length;
  const views = [
    { value: 'all' as View, label: 'Tümü', count: rows.length },
    ...VIEW_ORDER.map((v) => ({ ...v, count: viewCount(v.value) })).filter((v) => v.count > 0),
  ];

  const openable = shown.filter((line) => line.userId);
  const around = panelNeighbours(openable, panel, (line) => line.userId as string);
  const panelLine = around.row ?? rows.find((line) => line.userId === panel) ?? null;
  const mineId = task.mine?.userId ?? null;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <WorkspaceSummaryNotice workspace={workspace} />
      {manages || readsTable ? (
        <CommandBar label="Görev komutları">
          {manages && phase === 'draft' ? (
            <Command primary icon={Send} label="Yayımla" disabled={busy} onClick={publish} />
          ) : null}
          {manages && open ? (
            <Command
              primary
              icon={CalendarClock}
              label="Teslim etmeyenlere ek süre"
              disabled={busy}
              onClick={() => setBulk(true)}
            />
          ) : null}
          {manages && phase !== 'archived' && summary ? (
            <Command icon={Pencil} label="Düzenle" onClick={() => setEditing(true)} />
          ) : null}
          {manages && phase !== 'archived' ? (
            <Command icon={Archive} label="Arşivle" disabled={busy} onClick={archive} />
          ) : null}
          {manages && phase === 'archived' ? (
            <Command
              icon={ArchiveRestore}
              label="Arşivden çıkar"
              disabled={busy}
              onClick={() =>
                void run(() => workspacesApi.restoreTask(teamId, taskId), 'Görev arşivden çıktı')
              }
            />
          ) : null}
          <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
        </CommandBar>
      ) : null}

      {actionError ? (
        <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
          {actionError}
        </p>
      ) : null}

      <ObjectCard title={task.title}>
        <div className="flex flex-col gap-3">
          <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>{facts}</p>
          {stateWords ? (
            <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>{stateWords}</p>
          ) : null}
          <TaskText text={task.description} />
          {task.sourceMeeting ? (
            <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
              Toplantı:{' '}
              <Link
                href={minutesHref(teamId, task.sourceMeeting.id)}
                className="text-skylab-300 hover:underline"
              >
                {task.sourceMeeting.title} · {dateLabel(task.sourceMeeting.startsAt)}
              </Link>
            </p>
          ) : null}
          {readsTable && task.status === 'published' && counts?.total ? (
            <TaskBar counts={counts} legend />
          ) : null}
        </div>
      </ObjectCard>

      {task.can.self && mineId ? (
        <ObjectCard title="Teslimim">
          <AssignmentView task={task} userId={mineId} self onChanged={() => void load()} />
        </ObjectCard>
      ) : null}

      {!task.can.self && !readsTable && !manages ? (
        <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Bu görev sana atanmamış.</p>
      ) : null}

      {error ? <EmptyState kind="failed" title={error} onRetry={() => void load()} /> : null}

      {lines ? (
        <section className="flex flex-col gap-3" aria-label="Atananlar">
          <SummaryStrip
            label="Teslim sayıları"
            items={[
              {
                key: 'in',
                label: 'Teslim eden',
                value: `${handedIn(counts)}/${counts?.total ?? 0}`,
              },
            ]}
          />
          <ListToolbar<View>
            query={query}
            onQuery={setQuery}
            placeholder="Atanan ara"
            searchLabel="Atanan ara"
            views={views}
            view={view}
            onView={setView}
            viewsLabel="Atananlar"
          />
          {shown.length ? (
            <DataList
              columns={columns}
              rows={shown}
              getRowId={(line) => line.key}
              rowLabel={(line) => `${name(line)}: ${TASK_STATE_LABELS[line.state]}`}
              onRowSelect={(line) => line.userId && setPanel(line.userId)}
            />
          ) : (
            <EmptyState
              kind={rows.length ? 'no-results' : 'first-use'}
              title={rows.length ? undefined : 'Atanan kimse yok'}
              onClear={() => {
                setView('all');
                setQuery('');
              }}
            />
          )}
        </section>
      ) : null}

      <SidePanel
        dirty={panelDirty}
        open={Boolean(panel && panelLine)}
        onClose={() => setPanel(null)}
        title={panelLine ? `Teslim · ${name(panelLine)}` : 'Teslim'}
        onPrev={around.prev ? () => setPanel(around.prev) : undefined}
        onNext={around.next ? () => setPanel(around.next) : undefined}
      >
        {panel && panelLine ? (
          <AssignmentView
            key={panel}
            task={task}
            userId={panel}
            self={panel === mineId}
            onChanged={() => void load()}
            onDirty={setPanelDirty}
          />
        ) : null}
      </SidePanel>

      {summary && manages ? (
        <TaskDrawer
          open={editing}
          onClose={() => setEditing(false)}
          summary={summary}
          roster={roster}
          task={task}
          onSaved={() => {
            setEditing(false);
            void load();
          }}
          onWritten={() => void load()}
        />
      ) : null}
      {manages ? (
        <ExtensionDrawer
          open={bulk}
          onClose={() => setBulk(false)}
          task={task}
          bulk
          title="Teslim etmeyenlere ek süre"
          intro="Henüz teslim etmemiş ve muaf olmayan herkesin son tarihi bu tarihe uzar. Kendi son tarihi daha geç olan değişmez."
          onSave={async (dueAt) => {
            const result = await workspacesApi.extendTask(teamId, taskId, dueAt);
            notify.success(
              result.updated
                ? `${result.updated} kişiye ek süre verildi`
                : 'Ek süre alacak kimse yok; herkes teslim etmiş ya da süresi daha geç.',
            );
            setBulk(false);
            await load();
          }}
        />
      ) : null}
      <ExtensionDrawer
        open={extending !== null}
        onClose={() => setExtending(null)}
        task={task}
        bulk={false}
        title={extending ? `Ek süre · ${name(extending)}` : 'Ek süre'}
        intro="Bu kişinin son tarihi ve kapanışı bu tarihe kadar uzar."
        current={extending?.dueAt}
        onSave={async (dueAt) => {
          if (!extending?.userId) return;
          await workspacesApi.updateAssignment(teamId, taskId, extending.userId, { dueAt });
          notify.success(`${name(extending)} için ek süre verildi`);
          setExtending(null);
          await load();
        }}
      />
      {confirmDialog}
    </div>
  );
}
