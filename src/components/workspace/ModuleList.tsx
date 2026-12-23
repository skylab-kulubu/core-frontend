'use client';

import { Button, IconButton, MenuItem, SortableList, cn } from '@skylab-kulubu/skylcn-ui';
import { ArrowDown, ArrowUp, ClipboardCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { RowMenu } from '@/components/chrome/ListPage';
import { StatusChip } from '@/components/chrome/StatusChip';
import { ResourceTitle } from '@/components/workspace/ResourceTitle';
import { TaskText } from '@/components/workspace/TaskText';
import type { Course, CourseModule, Resource } from '@/lib/api/workspace-learning';
import type { Task } from '@/lib/api/workspaces';
import { activeModules, dayText, moduleChip } from '@/lib/team-learning';
import {
  TASK_PHASE_LABELS,
  taskHref,
  taskPhase,
  taskPhaseChip,
  taskStateChip,
  taskStateLabel,
  tasksHref,
} from '@/lib/team-tasks';
import { BUTTON_TEXT, TEXT_SECONDARY } from '@/lib/ui/type-scale';

/** The tasks and the resources of a module, each opening from here. */
function Linked({
  teamId,
  name,
  tasks,
  resources,
  now,
}: {
  teamId: string;
  name: string;
  tasks: readonly Task[];
  resources: readonly Resource[];
  now: Date;
}) {
  const [error, setError] = useState<string | null>(null);
  if (!tasks.length && !resources.length) return null;
  return (
    <>
      <ul aria-label={`${name}: görevler ve kaynaklar`} className="flex flex-col gap-1.5">
        {tasks.map((task) => {
          const phase = taskPhase(task, now);
          return (
            <li key={task.id} className={cn('flex min-w-0 items-center gap-2', TEXT_SECONDARY)}>
              <ClipboardCheck aria-hidden className="text-muted-foreground size-4 shrink-0" />
              <Link href={taskHref(teamId, task.id)} className="min-w-0 truncate hover:underline">
                {task.title}
              </Link>
              {task.mine ? (
                <StatusChip
                  kind={taskStateChip(task.mine.state)}
                  label={taskStateLabel(task.mine, task.maxScore)}
                />
              ) : (
                <StatusChip kind={taskPhaseChip(phase)} label={TASK_PHASE_LABELS[phase]} />
              )}
            </li>
          );
        })}
        {resources.map((resource) => (
          <li key={resource.id} className={cn('min-w-0', TEXT_SECONDARY)}>
            <ResourceTitle teamId={teamId} resource={resource} onError={setError} />
          </li>
        ))}
      </ul>
      {error ? (
        <p role="alert" className={cn('text-destructive', TEXT_SECONDARY)}>
          {error}
        </p>
      ) : null}
    </>
  );
}

/**
 * A course's modules in order: the day, where the reader stands, "Tamamladım", and the tasks and
 * the resources that belong to each. A module that completes by its task has no button.
 */
export function ModuleList({
  course,
  tasks,
  resources,
  marking,
  onMark,
  onEdit,
  onArchive,
  now,
}: {
  course: Course;
  /** null while they are not read. */
  tasks: readonly Task[] | null;
  resources: readonly Resource[];
  marking: readonly string[];
  onMark: (moduleId: string, done: boolean) => void;
  onEdit: (module: CourseModule) => void;
  onArchive: (module: CourseModule) => void;
  now: Date;
}) {
  const teamId = course.teamId;
  const manages = Boolean(course.can.manage) && !course.archivedAt;
  const inScope = Boolean(course.can.complete);
  return (
    <ol aria-label="Modüller" className="divide-border-subtle flex flex-col divide-y">
      {activeModules(course).map((row) => {
        const chip = moduleChip(row, inScope, now);
        const own = tasks?.filter((task) => task.moduleId === row.id) ?? [];
        const byTask = row.completion === 'task';
        const done = row.mine !== null;
        const marks = inScope && !byTask && row.mine?.source !== 'task';
        return (
          <li key={row.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-0 flex-1 basis-48">
                <h3 className="text-foreground-strong font-medium break-words">
                  {row.position}. {row.title}
                </h3>
                {row.startsOn ? (
                  <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
                    {dayText(row.startsOn)}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {chip ? <StatusChip {...chip} /> : null}
                {marks ? (
                  <Button
                    size="sm"
                    variant={done ? 'ghost' : 'outline'}
                    className={BUTTON_TEXT}
                    aria-label={`${row.title}: ${done ? 'geri al' : 'tamamladım'}`}
                    aria-busy={marking.includes(row.id)}
                    // Not disabled meanwhile: the focus would leave it
                    onClick={() => {
                      if (!marking.includes(row.id)) onMark(row.id, !done);
                    }}
                  >
                    {done ? 'Geri al' : 'Tamamladım'}
                  </Button>
                ) : null}
                {manages ? (
                  <RowMenu rowName={row.title}>
                    <MenuItem onClick={() => onEdit(row)}>Düzenle</MenuItem>
                    <MenuItem onClick={() => onArchive(row)}>Arşivle</MenuItem>
                  </RowMenu>
                ) : null}
              </div>
            </div>
            <TaskText text={row.summary} />
            {byTask && !done ? (
              <p className={cn('text-muted-foreground', TEXT_SECONDARY)}>
                Görevi kabul edilince tamamlanır.
                {manages && tasks && !own.length ? (
                  <>
                    {' '}
                    Bağlı görev yok:{' '}
                    <Link href={tasksHref(teamId)} className="text-skylab-300 hover:underline">
                      Görevler
                    </Link>
                  </>
                ) : null}
              </p>
            ) : null}
            <Linked
              teamId={teamId}
              name={row.title}
              tasks={own}
              resources={resources.filter((resource) => resource.moduleId === row.id)}
              now={now}
            />
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The modules' order: rows dragged by the handle or moved with the arrow keys on it, and on a
 * phone with an up and a down button.
 */
export function ModuleOrder({
  modules,
  onReorder,
}: {
  modules: readonly CourseModule[];
  onReorder: (ids: string[]) => void;
}) {
  const [said, setSaid] = useState('');
  const box = useRef<HTMLDivElement>(null);
  // The button pressed: its row moves in the page, which can drop its focus
  const pressed = useRef<{ id: string; way: 'up' | 'down' } | null>(null);
  useEffect(() => {
    if (!pressed.current) return;
    const { id, way } = pressed.current;
    pressed.current = null;
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('[data-module]') ?? [])];
    const row = rows.find((node) => node.dataset.module === id);
    const buttons = [...(row?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
    const same = buttons[way === 'up' ? 0 : 1];
    (same?.disabled ? buttons.find((button) => !button.disabled) : same)?.focus();
  }, [modules]);

  function step(row: CourseModule, way: 'up' | 'down') {
    const ids = modules.map((other) => other.id);
    const from = ids.indexOf(row.id);
    const to = way === 'up' ? from - 1 : from + 1;
    if (to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    pressed.current = { id: row.id, way };
    setSaid(`${row.title}: ${to + 1}. sıra`);
    onReorder(ids);
  }

  return (
    <div ref={box}>
      <SortableList
        aria-label="Modül sırası"
        items={[...modules]}
        getId={(row) => row.id}
        getLabel={(row) => row.title}
        onReorder={(rows) => onReorder(rows.map((row) => row.id))}
        renderItem={(row) => (
          <div data-module={row.id} className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate">
              {row.position}. {row.title}
            </span>
            <span className="flex shrink-0 md:hidden">
              <IconButton
                icon={ArrowUp}
                size="icon-sm"
                variant="ghost"
                label={`${row.title}: yukarı taşı`}
                disabled={row.id === modules[0]?.id}
                onClick={() => step(row, 'up')}
              />
              <IconButton
                icon={ArrowDown}
                size="icon-sm"
                variant="ghost"
                label={`${row.title}: aşağı taşı`}
                disabled={row.id === modules.at(-1)?.id}
                onClick={() => step(row, 'down')}
              />
            </span>
          </div>
        )}
      />
      <span aria-live="polite" className="sr-only">
        {said}
      </span>
    </div>
  );
}
