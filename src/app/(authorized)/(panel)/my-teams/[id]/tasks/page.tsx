'use client';

import { DataListTitle, cn } from '@skylab-kulubu/skylcn-ui';
import { ClipboardPlus, Plus, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataList } from '@/components/chrome/DataList';
import { ListBody, useListFitsScreen } from '@/components/chrome/ListPage';
import { ListToolbar } from '@/components/chrome/ListToolbar';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { TaskBar } from '@/components/workspace/TaskBar';
import { TaskDrawer } from '@/components/workspace/TaskForms';
import {
  LeaveForTeamPage,
  WorkspaceSummaryNotice,
  useTeamWorkspace,
} from '@/components/workspace/TeamWorkspace';
import { useTeamRoster } from '@/components/workspace/team-roster';
import { workspacesApi, type Task } from '@/lib/api/workspaces';
import {
  SUBMISSION_TYPE_LABELS,
  TASK_PHASE_LABELS,
  awaitingReview,
  countsOf,
  handedIn,
  taskHref,
  taskPhase,
  taskPhaseChip,
  taskProblemMessage,
  taskStateChip,
  taskStateLabel,
} from '@/lib/team-tasks';
import { managesSomething, scopeLabel, shortWhen } from '@/lib/team-workspace';
import { TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** A manager's views (and DK's): open, waiting for a review, past, drafts. */
type ManagerView = 'open' | 'review' | 'past' | 'draft';
/** A member's views: their own tasks still open, and the rest. */
type MemberView = 'mine' | 'done';
type View = ManagerView | MemberView;

const OPEN_STATES = new Set(['assigned', 'missing', 'returned', 'submitted', 'late']);

/** The person's own due on a task: theirs when they have an assignment. */
function dueOf(task: Task): string {
  return task.mine?.dueAt ?? task.dueAt;
}

function managerView(task: Task, now: Date): ManagerView[] {
  const phase = taskPhase(task, now);
  const views: ManagerView[] = [];
  if (phase === 'draft') views.push('draft');
  if (phase === 'open') views.push('open');
  if (phase === 'past' || phase === 'archived') views.push('past');
  if (phase !== 'draft' && phase !== 'archived' && awaitingReview(task.counts) > 0) {
    views.push('review');
  }
  return views;
}

function memberView(task: Task): MemberView {
  return !task.archivedAt && task.mine && OPEN_STATES.has(task.mine.state) ? 'mine' : 'done';
}

/**
 * Görevler: the Team's tasks. Whoever writes or reviews tasks here (a Leader, a Sub-team's
 * Leader, ADMIN, YK) and DK see them by Açık · Değerlendirme bekleyen · Geçmiş · Taslak, each
 * with its submissions in a bar; a member sees their own by their due with where they stand.
 */
export default function TasksPage() {
  const workspace = useTeamWorkspace();
  const fits = useListFitsScreen();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [adding, setAdding] = useState(false);
  const teamId = workspace?.teamId ?? '';
  const summary = workspace?.summary ?? null;
  const manages = managesSomething(summary);
  // DK and global:read read every task as the managers do, writing nothing
  const overseer = manages || summary?.role === 'reader';
  const roster = useTeamRoster(summary, manages);

  const load = useCallback(async () => {
    if (!teamId) return;
    try {
      const list = await workspacesApi.listTasks(teamId, { archived: true });
      // A reviewer who does not manage a task (a Sub-team's Leader) counts their own people's
      // lines, in its bar and in Değerlendirme bekleyen, not the whole task's
      const own = await Promise.all(
        list.map(async (task) => {
          if (!task.can.review || task.can.manage || task.status !== 'published') return task;
          const lines = await workspacesApi.assignments(teamId, task.id).catch(() => null);
          return lines ? { ...task, counts: countsOf(lines) } : task;
        }),
      );
      setTasks(own);
      setNow(new Date());
      setError(null);
    } catch (cause) {
      setError(taskProblemMessage(cause, 'Görevler yüklenemedi'));
    }
  }, [teamId]);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => {
    const all = tasks ?? [];
    const byDue = (a: Task, b: Task) => dueOf(a).localeCompare(dueOf(b));
    const late = (a: Task, b: Task) => dueOf(b).localeCompare(dueOf(a));
    const of = (name: ManagerView) => all.filter((task) => managerView(task, now).includes(name));
    return {
      open: of('open').sort(byDue),
      review: of('review').sort(byDue),
      past: of('past').sort(late),
      draft: of('draft').sort(byDue),
      mine: all.filter((task) => memberView(task) === 'mine').sort(byDue),
      done: all.filter((task) => memberView(task) === 'done').sort(late),
    };
  }, [tasks, now]);

  if (!workspace) return <LeaveForTeamPage />;

  const shownView: View = view ?? (overseer ? 'open' : 'mine');
  const q = query.trim().toLocaleLowerCase('tr-TR');
  const shown = groups[shownView].filter(
    (task) => !q || task.title.toLocaleLowerCase('tr-TR').includes(q),
  );
  const views = overseer
    ? [
        { value: 'open' as const, label: 'Açık', count: groups.open.length },
        { value: 'review' as const, label: 'Değerlendirme bekleyen', count: groups.review.length },
        { value: 'past' as const, label: 'Geçmiş', count: groups.past.length },
        { value: 'draft' as const, label: 'Taslak', count: groups.draft.length },
      ]
    : [
        { value: 'mine' as const, label: 'Açık', count: groups.mine.length },
        { value: 'done' as const, label: 'Geçmiş', count: groups.done.length },
      ];

  const columns = [
    {
      id: 'title',
      width: 'minmax(0,1fr)',
      header: 'Görev',
      cell: (task: Task) => (
        <DataListTitle
          title={
            <Link href={taskHref(teamId, task.id)} className="hover:underline">
              {task.title}
            </Link>
          }
          subtitle={
            <span className={cn('text-muted-foreground block truncate', TEXT_SECONDARY)}>
              <span className="md:hidden">{shortWhen(dueOf(task), now)} · </span>
              {[
                task.archivedAt ? 'Arşivde' : null,
                overseer ? scopeLabel(task.scope, summary) : null,
                task.people.length ? `${task.people.length} kişi` : null,
                SUBMISSION_TYPE_LABELS[task.submissionType],
                task.maxScore !== null ? `${task.maxScore} puan` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          }
        />
      ),
    },
    {
      id: 'due',
      width: '10rem',
      from: 'md' as const,
      header: 'Son tarih',
      cell: (task: Task) => (
        <span className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {shortWhen(dueOf(task), now)}
        </span>
      ),
    },
    {
      id: 'state',
      // A phone's row keeps its room for the title
      width: overseer ? { base: '6rem', sm: '9.5rem' } : '9.5rem',
      header: overseer ? 'Teslim' : 'Durum',
      cell: (task: Task) => {
        const phase = taskPhase(task, now);
        if (overseer && task.can.readAssignments && phase !== 'draft') {
          const total = task.counts?.total ?? 0;
          return (
            <div className="flex min-w-0 items-center gap-2">
              <TaskBar counts={task.counts} className="w-10 shrink-0 sm:w-20" />
              <span className={cn('text-secondary-foreground tabular-nums', TEXT_SECONDARY)}>
                {handedIn(task.counts)}/{total}
              </span>
            </div>
          );
        }
        if (task.mine && phase !== 'archived') {
          return (
            <StatusChip
              kind={taskStateChip(task.mine.state)}
              label={taskStateLabel(task.mine, task.maxScore)}
            />
          );
        }
        return <StatusChip kind={taskPhaseChip(phase)} label={TASK_PHASE_LABELS[phase]} />;
      },
    },
  ];

  const emptyTitle: Record<View, string> = {
    open: 'Açık görev yok',
    review: 'Değerlendirme bekleyen teslim yok',
    past: 'Geçmiş görev yok',
    draft: 'Taslak yok',
    mine: 'Açık görevin yok',
    done: 'Geçmiş görevin yok',
  };

  return (
    <div className={cn('flex min-w-0 flex-col gap-4', fits && 'md:min-h-0 md:flex-1')}>
      <WorkspaceSummaryNotice workspace={workspace} />
      <CommandBar label="Görev komutları">
        {manages && summary ? (
          <Command primary icon={Plus} label="Görev ekle" onClick={() => setAdding(true)} />
        ) : null}
        <Command icon={RefreshCw} label="Yenile" onClick={() => void load()} />
      </CommandBar>

      <ListToolbar<View>
        query={query}
        onQuery={setQuery}
        placeholder="Görev ara"
        searchLabel="Görev ara"
        views={views}
        view={shownView}
        onView={setView}
        viewsLabel="Görevler"
      />

      <ListBody label="Görevler">
        {error ? (
          <EmptyState kind="failed" title={error} onRetry={() => void load()} />
        ) : !tasks ? (
          <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>
        ) : shown.length ? (
          <DataList
            columns={columns}
            rows={shown}
            getRowId={(task) => task.id}
            rowLabel={(task) => task.title}
          />
        ) : (
          <EmptyState
            kind={q ? 'no-results' : 'first-use'}
            title={q ? undefined : emptyTitle[shownView]}
            action={
              manages && summary && !q && (shownView === 'open' || shownView === 'draft') ? (
                <Command icon={ClipboardPlus} label="Görev ekle" onClick={() => setAdding(true)} />
              ) : undefined
            }
            onClear={() => setQuery('')}
          />
        )}
      </ListBody>

      {summary && manages ? (
        <TaskDrawer
          open={adding}
          onClose={() => setAdding(false)}
          summary={summary}
          roster={roster}
          onSaved={() => {
            setAdding(false);
            void load();
          }}
          onWritten={() => void load()}
        />
      ) : null}
    </div>
  );
}
