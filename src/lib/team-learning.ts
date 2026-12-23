import { ProblemError } from '@/lib/api/core';
import type {
  Course,
  CourseInput,
  CourseModule,
  ModuleCompletion,
  ModuleDone,
  ModuleInput,
} from '@/lib/api/workspace-learning';
import { WORKSPACE_PROBLEMS as P, type TeamRef, type WorkspaceSummary } from '@/lib/api/workspaces';
import { coreProblemMessage } from '@/lib/core-problems';
import type { StatusChipKind } from '@/lib/status-chip';
import { taskProblemMessage } from '@/lib/team-tasks';
import { TEAM_TIME_ZONE } from '@/lib/team-workspace';

// core's limits (docs/team-workspace.md, "Learning")
export const COURSE_TITLE_MAX = 120;
export const COURSE_SUMMARY_MAX = 5000;

export const COMPLETION_LABELS: Record<ModuleCompletion, string> = {
  manual: 'Üye "Tamamladım" der',
  task: 'Bağlı görevi kabul edilince',
};

export function learningHref(teamId: string): string {
  return `/my-teams/${encodeURIComponent(teamId)}/learning`;
}

export function courseHref(teamId: string, courseId: string): string {
  return `${learningHref(teamId)}/${encodeURIComponent(courseId)}`;
}

/** A core without courses, or a Team without a workspace: the list's 404. */
export function learningIsOff(error: unknown): boolean {
  return error instanceof ProblemError && error.status === 404;
}

/** The modules in use, in order. */
export function activeModules(course: Pick<Course, 'modules'>): CourseModule[] {
  return course.modules.filter((row) => !row.archivedAt);
}

/** "7 Aralık 2026", the day a module is planned for. */
export function dayText(day: string): string {
  return new Date(`${day}T12:00:00+03:00`).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: TEAM_TIME_ZONE,
  });
}

/** Where the reader stands with a module; none for whom it is not. */
export function moduleChip(
  row: Pick<CourseModule, 'mine' | 'startsOn'>,
  inScope: boolean,
  now: Date,
): { kind: StatusChipKind; label: string } | null {
  if (row.mine) {
    const day = new Date(row.mine.completedAt).toLocaleDateString('tr-TR', {
      day: 'numeric',
      month: 'long',
      timeZone: TEAM_TIME_ZONE,
    });
    return { kind: 'active', label: `Tamamlandı · ${day}` };
  }
  if (!inScope) return null;
  const today = now.toLocaleDateString('en-CA', { timeZone: TEAM_TIME_ZONE });
  return row.startsOn && row.startsOn > today
    ? { kind: 'neutral', label: 'Yakında' }
    : { kind: 'pending', label: 'Bekliyor' };
}

/** The course once core has written the reader's own completion of a module. */
export function withDone(course: Course, moduleId: string, mine: ModuleDone | null): Course {
  const modules = course.modules.map((row) => (row.id === moduleId ? { ...row, mine } : row));
  return {
    ...course,
    modules,
    completed: modules.filter((row) => row.mine && !row.archivedAt).length,
  };
}

/** core's answer to a write, which leaves the archived modules out, with the ones known here. */
export function keepArchived(shown: Course, answer: Course): Course {
  const kept = shown.modules.filter(
    (row) => row.archivedAt && !answer.modules.some((other) => other.id === row.id),
  );
  return { ...answer, modules: [...answer.modules, ...kept] };
}

/** The one module moved between two orders, and its new place from 1; null when none was. */
export function movedModule(
  before: readonly string[],
  after: readonly string[],
): { id: string; position: number } | null {
  const first = before.findIndex((id, index) => id !== after[index]);
  if (first < 0) return null;
  // Everything after the first difference moved up by one: it is the one taken out of there
  const id = before[first + 1] === after[first] ? before[first] : after[first];
  return { id, position: after.indexOf(id) + 1 };
}

/** The course with its modules in use in the order given. */
export function inOrder(course: Course, ids: readonly string[]): Course {
  const place = new Map(ids.map((id, index) => [id, index]));
  const sorted = activeModules(course)
    .sort((a, b) => (place.get(a.id) ?? ids.length) - (place.get(b.id) ?? ids.length))
    .map((row, index) => ({ ...row, position: index + 1 }));
  return { ...course, modules: [...sorted, ...course.modules.filter((row) => row.archivedAt)] };
}

/** Whether one of two Groups is the other, or under it. */
function related(a: string, b: string): boolean {
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

/**
 * Whose rows of the matrix the reader may ask for: `whole` the course's own scope (its managers
 * and who reads the whole club, in the Team or not), `subs` the Sub-teams it reaches (a
 * Sub-team's Leader: theirs). A course for a Sub-team reaches the ones under it and over it too.
 */
export function matrixScopes(
  course: Pick<Course, 'scope' | 'can'>,
  summary: Pick<WorkspaceSummary, 'team' | 'subTeams' | 'role'>,
  readsClub: boolean,
): { whole: boolean; subs: TeamRef[] } {
  const whole =
    readsClub ||
    Boolean(course.can.manage) ||
    summary.role === 'reader' ||
    summary.role === 'privileged';
  // A Group that is gone is for no Sub-team
  const named = [summary.team, ...summary.subTeams].filter((group) =>
    course.scope.includes(group.id),
  );
  const reached = summary.subTeams.filter(
    (sub) => !course.scope.length || named.some((group) => related(group.path, sub.path)),
  );
  return { whole, subs: whole ? reached : reached.filter((sub) => sub.canManage) };
}

type Checked<T> = { body: T } | { error: string };

export type CourseForm = { title: string; summary: string; scope: string[] };

export function courseForm(course: Course | null, scope: string[]): CourseForm {
  return {
    title: course?.title ?? '',
    summary: course?.summary ?? '',
    scope: course?.scope ?? scope,
  };
}

export type ModuleForm = {
  title: string;
  summary: string;
  startsOn: string;
  completion: ModuleCompletion;
};

export function moduleForm(row: CourseModule | null): ModuleForm {
  return {
    title: row?.title ?? '',
    summary: row?.summary ?? '',
    startsOn: row?.startsOn ?? '',
    completion: row?.completion ?? 'manual',
  };
}

/** The fields that differ from what the form opened with; all of them for a new record. */
function changes<T extends object>(form: T, start: T | null): Partial<T> {
  if (!start) return form;
  const differs = (key: keyof T) => JSON.stringify(form[key]) !== JSON.stringify(start[key]);
  return Object.fromEntries(
    Object.entries(form).filter(([key]) => differs(key as keyof T)),
  ) as Partial<T>;
}

/** What core takes for the form: everything of a new course, else only what changed. */
export function courseBody(form: CourseForm, start: CourseForm | null): Checked<CourseInput> {
  const title = form.title.trim();
  if (!title) return { error: 'Başlık yaz.' };
  return { body: changes({ ...form, title }, start) };
}

/** What core takes for the form: everything of a new module, else only what changed. */
export function moduleBody(form: ModuleForm, start: ModuleForm | null): Checked<ModuleInput> {
  const title = form.title.trim();
  if (!title) return { error: 'Başlık yaz.' };
  const { startsOn, ...rest } = changes({ ...form, title }, start);
  return { body: startsOn === undefined ? rest : { ...rest, startsOn: startsOn || null } };
}

/** What core refused, in Turkish. */
export function learningProblemMessage(error: unknown, fallback: string): string {
  if (error instanceof ProblemError) {
    const max = Number(error.fields.max);
    switch (error.code) {
      case P.courseArchived:
        return 'Kurs arşivde.';
      case P.moduleArchived:
        return 'Modül arşivde.';
      case P.moduleByTask:
        return 'Bu modül görevi kabul edilince tamamlanır.';
      case P.notInScope:
        return 'Bu kursun kapsamında değilsin.';
      case P.tooManyCourses:
        return `Ekipte en çok ${max || 100} kurs olur.`;
      case P.tooManyModules:
        return `Kursta en çok ${max || 100} modül olur.`;
      case P.moduleInvalid:
      case P.scopeInvalid:
      case P.directoryUnavailable:
        return taskProblemMessage(error, fallback);
    }
  }
  return coreProblemMessage(error, fallback);
}
