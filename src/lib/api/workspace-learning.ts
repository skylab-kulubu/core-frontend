import { coreFetch } from './core';
import type { PersonName, ReadLink, SubmissionFile, TeamRef } from './workspaces';

/**
 * A Team's courses with their modules, and its resource library (core docs/team-workspace.md,
 * "Learning" and "Resources"). Every route is 404 while the Team has no workspace.
 */

/** How a module completes: by the person themself, or once a linked task of theirs is accepted. */
export type ModuleCompletion = 'manual' | 'task';

export type ModuleDone = { completedAt: string; source: 'manual' | 'task' | 'import' };

export type CourseModule = {
  id: string;
  courseId: string;
  /** Its place in the course, from 1. */
  position: number;
  title: string;
  /** Markdown the panel draws as text (no HTML). */
  summary: string;
  /** The day it is planned for ("2026-12-07"); it locks nothing. */
  startsOn: string | null;
  completion: ModuleCompletion;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  /** The reader's own completion. */
  mine: ModuleDone | null;
};

export type Course = {
  id: string;
  teamId: string;
  title: string;
  /** Markdown the panel draws as text (no HTML). */
  summary: string;
  /** Group ids; empty: the whole Team. */
  scope: string[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  /** In order; the archived ones last, and only where they were asked for. */
  modules: CourseModule[];
  /** How many of the modules the reader completed, the archived ones aside. */
  completed: number;
  can: { manage?: boolean; complete?: boolean };
};

/** A field left out keeps its value; `archived` is a stored course's only. */
export type CourseInput = {
  title?: string;
  summary?: string;
  scope?: string[];
  archived?: boolean;
};

export type ModuleInput = {
  title?: string;
  summary?: string;
  /** null clears the day. */
  startsOn?: string | null;
  completion?: ModuleCompletion;
  /** Moves it there, from 1. */
  position?: number;
  archived?: boolean;
};

export type LearningTally = { completed: number; total: number; rate: number | null };

/** A column of the matrix; `others`: Leaders and people who left, not in `total`. */
export type ProgressModule = Pick<
  CourseModule,
  'id' | 'position' | 'title' | 'startsOn' | 'completion'
> &
  LearningTally & { others: number };

/** A row of the matrix. */
export type LearnerLine = LearningTally & {
  userId: string;
  firstName: string;
  lastName: string;
  /** A member of the scope now; a Leader who completed a module is not expected to. */
  expected: boolean;
  /** No longer in the scope. */
  former: boolean;
  /** What they completed, by module id. */
  modules: Record<string, ModuleDone>;
};

/** GET …/courses/{id}/progress; `scope`: the Sub-team it is of, null for the whole scope. */
export type CourseProgress = {
  courseId: string;
  title: string;
  scope: TeamRef | null;
  modules: ProgressModule[];
  people: LearnerLine[];
};

export type ResourceKind = 'link' | 'file' | 'note';

export type Resource = {
  id: string;
  teamId: string;
  seasonId: string | null;
  kind: ResourceKind;
  title: string;
  /** A link's address, '' for the others. */
  url: string;
  /** A note's Markdown on the resource alone; null in a list. */
  note: string | null;
  /** A note's beginning. */
  excerpt: string;
  /** A file's; null for the others and once `fileRemoved`. */
  file: SubmissionFile | null;
  /** Retention removed the file; the record stays. */
  fileRemoved: boolean;
  tags: string[];
  moduleId: string | null;
  scope: string[];
  addedBy: PersonName;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  can: { edit?: boolean };
};

/** `kind` and `mediaId` are a new resource's only. */
export type ResourceInput = {
  kind?: ResourceKind;
  title?: string;
  url?: string;
  note?: string;
  mediaId?: string;
  tags?: string[];
  /** null unlinks it. */
  moduleId?: string | null;
  scope?: string[];
  archived?: boolean;
};

const ws = (groupId: string) => `/v1/workspaces/${encodeURIComponent(groupId)}`;
const course = (groupId: string, id: string) => `${ws(groupId)}/courses/${encodeURIComponent(id)}`;
const step = (groupId: string, id: string) => `${ws(groupId)}/modules/${encodeURIComponent(id)}`;
const resource = (groupId: string, id: string) =>
  `${ws(groupId)}/resources/${encodeURIComponent(id)}`;
const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
// Completions and scans change while the page is open: every read is core's own
const live: RequestInit = { cache: 'no-store' };

export const learningApi = {
  /** Oldest first; `archived`: the archived ones too, where the reader may see them. */
  courses: (groupId: string, archived = false) =>
    coreFetch<Course[]>(`${ws(groupId)}/courses${archived ? '?archived=true' : ''}`, live),
  createCourse: (groupId: string, body: CourseInput) =>
    coreFetch<Course>(`${ws(groupId)}/courses`, json('POST', body)),
  // Every write of a course or a module answers the whole course, its archived modules left out
  updateCourse: (groupId: string, id: string, body: CourseInput) =>
    coreFetch<Course>(course(groupId, id), json('PATCH', body)),
  createModule: (groupId: string, courseId: string, body: ModuleInput) =>
    coreFetch<Course>(`${course(groupId, courseId)}/modules`, json('POST', body)),
  updateModule: (groupId: string, id: string, body: ModuleInput) =>
    coreFetch<Course>(step(groupId, id), json('PATCH', body)),
  complete: (groupId: string, moduleId: string) =>
    coreFetch<CourseModule>(`${step(groupId, moduleId)}/progress`, json('PUT')),
  uncomplete: (groupId: string, moduleId: string) =>
    coreFetch<void>(`${step(groupId, moduleId)}/progress`, json('DELETE')),
  /** Who completed what; `scope`: one Sub-team's people. */
  progress: (groupId: string, courseId: string, scope?: string) =>
    coreFetch<CourseProgress>(
      `${course(groupId, courseId)}/progress${scope ? `?scope=${encodeURIComponent(scope)}` : ''}`,
      live,
    ),

  /** Newest first; `q` looks in the titles, addresses, notes and tags. */
  resources: (groupId: string, query: { q?: string; archived?: boolean } = {}) => {
    const params = new URLSearchParams();
    if (query.q) params.set('q', query.q);
    if (query.archived) params.set('archived', 'true');
    const text = params.toString();
    return coreFetch<Resource[]>(`${ws(groupId)}/resources${text ? `?${text}` : ''}`, live);
  },
  resource: (groupId: string, id: string) => coreFetch<Resource>(resource(groupId, id), live),
  createResource: (groupId: string, body: ResourceInput) =>
    coreFetch<Resource>(`${ws(groupId)}/resources`, json('POST', body)),
  updateResource: (groupId: string, id: string, body: ResourceInput) =>
    coreFetch<Resource>(resource(groupId, id), json('PATCH', body)),
  /** A clean file's address, open for five minutes. */
  resourceLink: (groupId: string, id: string) =>
    coreFetch<ReadLink>(`${resource(groupId, id)}/link`, json('POST')),
};
