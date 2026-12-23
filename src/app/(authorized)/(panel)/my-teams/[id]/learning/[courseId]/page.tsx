'use client';

import { Button, Progress, cn } from '@skylab-kulubu/skylcn-ui';
import { Archive, ArchiveRestore, ListPlus, Pencil, RefreshCw } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Command, CommandBar } from '@/components/chrome/object-page/CommandBar';
import { ObjectCard } from '@/components/chrome/object-page/ObjectPage';
import { EmptyState } from '@/components/chrome/PageState';
import { StatusChip } from '@/components/chrome/StatusChip';
import { useChromeCrumbName } from '@/components/layout/chrome-crumb-names';
import { CourseDrawer, ModuleDrawer } from '@/components/workspace/CourseForms';
import { LearningMatrix } from '@/components/workspace/LearningMatrix';
import { ModuleList, ModuleOrder } from '@/components/workspace/ModuleList';
import { TaskText } from '@/components/workspace/TaskText';
import {
  LeaveForTeamPage,
  WorkspaceSummaryNotice,
  useTeamWorkspace,
} from '@/components/workspace/TeamWorkspace';
import { useCourse, useModuleLinks } from '@/components/workspace/use-learning';
import { learningApi, type CourseModule } from '@/lib/api/workspace-learning';
import { useCapabilities } from '@/lib/capabilities-context';
import {
  activeModules,
  courseHref,
  learningProblemMessage,
  matrixScopes,
} from '@/lib/team-learning';
import { scopeLabel } from '@/lib/team-workspace';
import { useConfirm } from '@/lib/ui/use-confirm';
import { useNotify } from '@/lib/ui/use-notify';
import { useRefreshOnReturn } from '@/lib/use-refresh-on-return';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/**
 * One course: its modules in order with the reader's own progress. Its managers write it, put
 * the modules in order and see who completed which.
 */
export default function CoursePage() {
  const params = useParams<{ courseId: string }>();
  const courseId = decodeURIComponent(params.courseId);
  const workspace = useTeamWorkspace();
  const capabilities = useCapabilities();
  const teamId = workspace?.teamId ?? '';
  const summary = workspace?.summary ?? null;
  const notify = useNotify();
  const [confirm, confirmDialog] = useConfirm();
  const state = useCourse(teamId, courseId);
  const { course, error, load, replace } = state;
  const links = useModuleLinks(teamId, course);

  const [editing, setEditing] = useState(false);
  const [ordering, setOrdering] = useState(false);
  // The module in the form: a new one, or the one changed
  const [form, setForm] = useState<{ open: boolean; module: CourseModule | null }>({
    open: false,
    module: null,
  });
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const reload = () => {
    void load();
    void links.load();
  };
  useRefreshOnReturn(reload);
  useChromeCrumbName(courseHref(teamId, courseId), course?.title);

  if (!workspace) return <LeaveForTeamPage />;
  if (!course || state.missing) {
    return error ? (
      <EmptyState kind="failed" title={error} onRetry={reload} />
    ) : state.missing ? (
      <EmptyState kind="failed" title="Kurs bulunamadı" onRetry={reload} />
    ) : (
      <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>Yükleniyor…</p>
    );
  }

  const archived = Boolean(course.archivedAt);
  const manages = Boolean(course.can.manage);
  const writes = manages && !archived;
  const modules = activeModules(course);
  const stored = course.modules.filter((row) => row.archivedAt);
  // The matrix is there with a core before the club overview too: not `features.clubOverview`
  const readsClub =
    capabilities.status === 'ready' && Boolean(capabilities.data.workspace?.clubOverview);
  const scopes = summary ? matrixScopes(course, summary, readsClub) : { whole: false, subs: [] };

  /** A refused command, or one whose answer was lost, may mean another course: it is read again. */
  async function tried<T>(command: Promise<T>): Promise<T> {
    try {
      return await command;
    } catch (cause) {
      void load();
      throw cause;
    }
  }

  const setCourseArchived = async (value: boolean) => {
    await tried(learningApi.updateCourse(teamId, courseId, { archived: value }));
    await load();
  };
  const setModuleArchived = async (id: string, value: boolean) => {
    await tried(learningApi.updateModule(teamId, id, { archived: value }));
    await load();
  };

  function archiveCourse() {
    confirm({
      title: 'Kurs arşivlensin mi?',
      description: 'Üyeler göremez. Arşivden çıkarabilirsin.',
      actionLabel: 'Arşivle',
      failure: (cause) => learningProblemMessage(cause, 'Arşivlenemedi'),
      onConfirm: async () => {
        await setCourseArchived(true);
        setOrdering(false);
        notify.undoable('Kurs arşivlendi', () => setCourseArchived(false), 'Kurs arşivden çıktı');
      },
    });
  }

  function archiveModule(row: CourseModule) {
    confirm({
      title: `"${row.title}" arşivlensin mi?`,
      description: 'Üyeler göremez. Arşivden çıkarabilirsin.',
      actionLabel: 'Arşivle',
      failure: (cause) => learningProblemMessage(cause, 'Arşivlenemedi'),
      onConfirm: async () => {
        await setModuleArchived(row.id, true);
        notify.undoable(
          'Modül arşivlendi',
          () => setModuleArchived(row.id, false),
          'Modül arşivden çıktı',
        );
      },
    });
  }

  async function restore(command: () => Promise<void>, done: string) {
    setRestoreError(null);
    try {
      await command();
      notify.success(done);
    } catch (cause) {
      setRestoreError(learningProblemMessage(cause, 'Arşivden çıkarılamadı'));
    }
  }

  const problem = restoreError ?? state.actionError;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <WorkspaceSummaryNotice workspace={workspace} />
      <CommandBar label="Kurs komutları">
        {writes ? (
          <>
            <Command
              primary
              icon={ListPlus}
              label="Modül ekle"
              onClick={() => setForm({ open: true, module: null })}
            />
            {summary ? (
              <Command icon={Pencil} label="Kursu düzenle" onClick={() => setEditing(true)} />
            ) : null}
            <Command icon={Archive} label="Arşivle" onClick={archiveCourse} />
          </>
        ) : null}
        {manages && archived ? (
          <Command
            icon={ArchiveRestore}
            label="Arşivden çıkar"
            onClick={() => void restore(() => setCourseArchived(false), 'Kurs arşivden çıktı')}
          />
        ) : null}
        <Command icon={RefreshCw} label="Yenile" onClick={reload} />
      </CommandBar>
      {error ? <EmptyState kind="failed" title={error} onRetry={reload} /> : null}
      {problem ? (
        <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
          {problem}
        </p>
      ) : null}

      <ObjectCard
        title={course.title}
        action={archived ? <StatusChip kind="neutral" label="Arşivde" /> : null}
      >
        <p className={cn('text-secondary-foreground', TEXT_SECONDARY)}>
          {scopeLabel(course.scope, summary)} · {modules.length} modül
        </p>
        <TaskText text={course.summary} />
        {(course.can.complete || course.completed) && modules.length ? (
          <Progress
            value={Math.round((course.completed / modules.length) * 100)}
            label={`${course.completed} / ${modules.length} modül`}
            showValue
          />
        ) : null}
      </ObjectCard>

      <ObjectCard
        title="Modüller"
        action={
          writes && (ordering || modules.length > 1) ? (
            <Button
              size="sm"
              variant="ghost"
              className={BUTTON_TEXT}
              onClick={() => setOrdering((value) => !value)}
            >
              {ordering ? 'Bitti' : 'Sırala'}
            </Button>
          ) : null
        }
      >
        {!modules.length ? (
          <EmptyState
            kind="first-use"
            title="Modül yok"
            action={
              writes ? (
                <Command
                  icon={ListPlus}
                  label="Modül ekle"
                  onClick={() => setForm({ open: true, module: null })}
                />
              ) : undefined
            }
          />
        ) : ordering && writes ? (
          <ModuleOrder modules={modules} onReorder={state.reorder} />
        ) : (
          <ModuleList
            course={course}
            tasks={links.tasks}
            resources={links.resources}
            marking={state.marking}
            onMark={(id, done) => void state.mark(id, done)}
            onEdit={(row) => setForm({ open: true, module: row })}
            onArchive={archiveModule}
            now={new Date()}
          />
        )}
        {links.failed ? (
          <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
            Bağlı görev ve kaynakların hepsi yüklenemedi.
          </p>
        ) : null}
      </ObjectCard>

      {scopes.whole || scopes.subs.length ? (
        <LearningMatrix teamId={teamId} course={course} scopes={scopes} version={state.stored} />
      ) : null}

      {manages && stored.length ? (
        <ObjectCard title="Arşivdeki modüller">
          <ul className="divide-border-subtle flex flex-col divide-y">
            {stored.map((row) => (
              <li key={row.id} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1 truncate">{row.title}</span>
                {archived ? null : (
                  <Button
                    size="sm"
                    variant="outline"
                    className={cn(BUTTON_TEXT, 'shrink-0')}
                    aria-label={`${row.title}: arşivden çıkar`}
                    onClick={() =>
                      void restore(() => setModuleArchived(row.id, false), 'Modül arşivden çıktı')
                    }
                  >
                    Arşivden çıkar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </ObjectCard>
      ) : null}

      {writes && summary ? (
        <CourseDrawer
          open={editing}
          onClose={() => setEditing(false)}
          summary={summary}
          course={course}
          onSaved={(saved) => {
            replace(saved);
            setEditing(false);
          }}
          onFailed={() => void load()}
        />
      ) : null}
      {writes ? (
        <ModuleDrawer
          open={form.open}
          onClose={() => setForm((shown) => ({ ...shown, open: false }))}
          course={course}
          module={form.module}
          onSaved={(saved) => {
            replace(saved);
            setForm((shown) => ({ ...shown, open: false }));
          }}
          onFailed={() => void load()}
        />
      ) : null}
      {confirmDialog}
    </div>
  );
}
