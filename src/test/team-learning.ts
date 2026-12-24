// Fixtures for the tests of a Team's courses and resources (core docs/team-workspace.md).
import type { Course, CourseModule, CourseProgress, Resource } from '@/lib/api/workspace-learning';
import { person } from '@/test/team-minutes';

const AT = '2026-12-01T10:00:00Z';

export function courseModule(over: Partial<CourseModule> = {}): CourseModule {
  return {
    id: 'm1',
    courseId: 'c1',
    position: 1,
    title: 'Python',
    summary: '',
    startsOn: null,
    completion: 'manual',
    createdAt: AT,
    updatedAt: AT,
    mine: null,
    ...over,
  };
}

export function course(over: Partial<Course> = {}): Course {
  return {
    id: 'c1',
    teamId: 'airlab',
    title: 'Derin öğrenme',
    summary: '',
    scope: [],
    createdBy: 'lead',
    createdAt: AT,
    updatedAt: AT,
    modules: [
      courseModule({ mine: { completedAt: AT, source: 'manual' } }),
      courseModule({ id: 'm2', position: 2, title: 'CNN', startsOn: '2026-12-01' }),
      courseModule({
        id: 'm3',
        position: 3,
        title: 'RNN',
        startsOn: '2026-12-14',
        completion: 'task',
      }),
    ],
    completed: 1,
    can: { manage: false, complete: true },
    ...over,
  };
}

export function progress(over: Partial<CourseProgress> = {}): CourseProgress {
  const tally = { completed: 1, total: 2, rate: 0.5 };
  return {
    courseId: 'c1',
    title: 'Derin öğrenme',
    scope: null,
    modules: [
      {
        id: 'm1',
        position: 1,
        title: 'Python',
        startsOn: null,
        completion: 'manual',
        ...tally,
        others: 1,
      },
      {
        id: 'm2',
        position: 2,
        title: 'CNN',
        startsOn: '2026-12-01',
        completion: 'manual',
        completed: 0,
        total: 2,
        rate: 0,
        others: 0,
      },
    ],
    people: [
      {
        userId: 'u1',
        firstName: 'Ada',
        lastName: 'Ateş',
        expected: true,
        former: false,
        ...tally,
        modules: { m1: { completedAt: AT, source: 'manual' } },
      },
      {
        userId: 'u2',
        firstName: 'Ege',
        lastName: 'Kurt',
        expected: false,
        former: true,
        completed: 0,
        total: 2,
        rate: 0,
        modules: {},
      },
    ],
    ...over,
  };
}

export function resource(over: Partial<Resource> = {}): Resource {
  return {
    id: 'r1',
    teamId: 'airlab',
    seasonId: 's1',
    kind: 'link',
    title: 'CS231n',
    url: 'https://cs231n.github.io/',
    note: null,
    excerpt: '',
    file: null,
    fileRemoved: false,
    tags: ['cnn'],
    moduleId: null,
    scope: [],
    addedBy: person('u1', 'Ada', 'Ateş'),
    createdAt: AT,
    updatedAt: AT,
    can: { edit: false },
    ...over,
  };
}

export function fileResource(over: Partial<Resource> = {}): Resource {
  return resource({
    id: 'r2',
    kind: 'file',
    title: 'CNN sunumu',
    url: '',
    file: {
      mediaId: 'media-1',
      name: 'cnn.pptx',
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      size: 482_113,
      scan: 'clean',
    },
    ...over,
  });
}

export function noteResource(over: Partial<Resource> = {}): Resource {
  return resource({
    id: 'r3',
    kind: 'note',
    title: 'Kurulum notu',
    url: '',
    excerpt: 'Önce **venv** aç.',
    tags: ['python'],
    ...over,
  });
}
