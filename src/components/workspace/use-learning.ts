'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useScanPoll } from '@/components/workspace/use-resources';
import { learningApi, type Course, type Resource } from '@/lib/api/workspace-learning';
import { workspacesApi, type Task } from '@/lib/api/workspaces';
import {
  activeModules,
  inOrder,
  keepArchived,
  learningIsOff,
  learningProblemMessage,
  movedModule,
  withDone,
} from '@/lib/team-learning';

/** Whether this core has courses and resources: false until it answers, and where it has none. */
export function useHasLearning(teamId: string, enabled: boolean): boolean {
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    learningApi
      .courses(teamId)
      .then(() => live && setHas(true))
      .catch((cause) => live && setHas(!learningIsOff(cause)));
    return () => {
      live = false;
    };
  }, [teamId, enabled]);
  return has;
}

/**
 * One course. Reads, completions and moves go to core one after another, so a late answer never
 * brings an older state back; a move shows at once, and a refused one goes back.
 */
export function useCourse(teamId: string, courseId: string) {
  const [course, setCourse] = useState<Course | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // The modules whose completion is on its way
  const [marking, setMarking] = useState<readonly string[]>([]);
  // The order chosen while core still writes it
  const [order, setOrder] = useState<readonly string[] | null>(null);
  const line = useRef<Promise<void>>(Promise.resolve());
  const moves = useRef(0);

  const enqueue = useCallback((job: () => Promise<void>) => {
    line.current = line.current.then(job, job);
    return line.current;
  }, []);

  const read = useCallback(async () => {
    try {
      const found = (await learningApi.courses(teamId, true)).find((row) => row.id === courseId);
      if (found) setCourse(found);
      setMissing(!found);
      setError(null);
    } catch (cause) {
      setError(learningProblemMessage(cause, 'Kurs yüklenemedi'));
    }
  }, [teamId, courseId]);

  const load = useCallback(async () => {
    if (teamId) await enqueue(read);
  }, [teamId, enqueue, read]);

  useEffect(() => {
    void load();
  }, [load]);

  /** core's answer to a write, in place of the course shown. */
  const replace = useCallback(
    (answer: Course) => setCourse((shown) => (shown ? keepArchived(shown, answer) : answer)),
    [],
  );

  const mark = useCallback(
    (moduleId: string, done: boolean) => {
      setActionError(null);
      setMarking((ids) => [...ids, moduleId]);
      return enqueue(async () => {
        try {
          const answer = done
            ? (await learningApi.complete(teamId, moduleId)).mine
            : await learningApi.uncomplete(teamId, moduleId).then(() => null);
          setCourse((shown) => shown && withDone(shown, moduleId, answer));
        } catch (cause) {
          setActionError(learningProblemMessage(cause, done ? 'İşaretlenemedi' : 'Geri alınamadı'));
          await read();
        }
        setMarking((ids) => ids.filter((id) => id !== moduleId));
      });
    },
    [teamId, enqueue, read],
  );

  const shown = course && order ? inOrder(course, order) : course;

  const reorder = (ids: readonly string[]) => {
    if (!shown) return;
    const moved = movedModule(
      activeModules(shown).map((row) => row.id),
      ids,
    );
    if (!moved) return;
    setActionError(null);
    setOrder(ids);
    const mine = ++moves.current;
    void enqueue(async () => {
      try {
        replace(await learningApi.updateModule(teamId, moved.id, { position: moved.position }));
      } catch (cause) {
        setActionError(learningProblemMessage(cause, 'Sıra kaydedilemedi'));
        await read();
      }
      if (mine === moves.current) setOrder(null);
    });
  };

  return {
    course: shown,
    /** As core last answered it, without the order still on its way. */
    stored: course,
    missing,
    error,
    actionError,
    marking,
    load,
    replace,
    mark,
    reorder,
  };
}

/**
 * The tasks and the resources linked to modules; `failed` when either could not be read. While a
 * file of `course` is being scanned, the resources alone are read again.
 */
export function useModuleLinks(teamId: string, course: Course | null) {
  // null until read
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [resources, setResources] = useState<Resource[]>([]);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    if (!teamId) return;
    const [ownTasks, ownResources] = await Promise.allSettled([
      workspacesApi.listTasks(teamId),
      learningApi.resources(teamId),
    ]);
    if (ownTasks.status === 'fulfilled') setTasks(ownTasks.value.filter((row) => row.moduleId));
    if (ownResources.status === 'fulfilled') {
      setResources(ownResources.value.filter((row) => row.moduleId));
    }
    setFailed(ownTasks.status === 'rejected' || ownResources.status === 'rejected');
  }, [teamId]);
  useEffect(() => {
    void load();
  }, [load]);
  const loadResources = useCallback(async () => {
    try {
      setResources((await learningApi.resources(teamId)).filter((row) => row.moduleId));
    } catch {
      // Asked again at the next turn; what is shown stays
    }
  }, [teamId]);
  const shown = course ? activeModules(course).map((row) => row.id) : [];
  useScanPoll(
    resources.filter((row) => row.moduleId && shown.includes(row.moduleId)),
    loadResources,
  );
  return { tasks, resources, failed, load };
}

/** The Team's courses for a module's choice, read once `wanted`; none where core has no courses. */
export function useCourseChoices(teamId: string, wanted: boolean): readonly Course[] {
  const [courses, setCourses] = useState<readonly Course[]>([]);
  useEffect(() => {
    if (!wanted || !teamId) return;
    let live = true;
    learningApi
      .courses(teamId)
      .then((rows) => live && setCourses(rows))
      // Without them there is no choice to make
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [teamId, wanted]);
  return courses;
}
