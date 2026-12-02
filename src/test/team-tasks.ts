// Fixtures for the Team workspace's task pages' tests (core docs/team-workspace.md, "Tasks").
import type {
  Assignment,
  AssignmentDetail,
  AssignmentLine,
  Submission,
  Task,
  TaskCounts,
  WorkspaceRole,
  WorkspaceSummary,
} from '@/lib/api/workspaces';

export const TEAM = {
  id: 'airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'AIR LAB' },
};

/** The workspace's summary as each role reads it; `subteam_leader` leads CV only. */
export function summaryFor(role: WorkspaceRole): WorkspaceSummary {
  const manage = role === 'leader' || role === 'privileged';
  return {
    team: TEAM,
    role,
    can: { read: true, manage, manageSome: manage || role === 'subteam_leader' },
    subTeams: [
      {
        id: 'cv',
        code: 'CV',
        path: '/UYELER/ARGE/AIRLAB/CV',
        displayName: { tr: 'CV' },
        canManage: manage || role === 'subteam_leader',
      },
      { id: 'rl', code: 'RL', path: '/UYELER/ARGE/AIRLAB/RL', canManage: manage },
    ],
    settings: { lateAfterMinutes: 10, absenceNoticeExcused: true },
  };
}

export function counts(over: Partial<TaskCounts> = {}): TaskCounts {
  const base: TaskCounts = {
    assigned: 0,
    missing: 0,
    submitted: 0,
    late: 0,
    returned: 0,
    accepted: 0,
    excused: 0,
    outOfScope: 0,
    total: 0,
    ...over,
  };
  if (over.total === undefined) {
    base.total =
      base.assigned +
      base.missing +
      base.submitted +
      base.late +
      base.returned +
      base.accepted +
      base.excused;
  }
  return base;
}

export function assignment(over: Partial<Assignment> = {}): Assignment {
  return {
    id: 'a1',
    taskId: 't1',
    userId: 'u1',
    status: 'assigned',
    state: 'assigned',
    dueAt: '2026-12-08T20:59:00Z',
    extendedDueAt: null,
    closeAt: null,
    outOfScope: false,
    submittedAt: null,
    late: false,
    versions: 0,
    score: null,
    reviewedBy: null,
    reviewedAt: null,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    ...over,
  };
}

export function task(over: Partial<Task> = {}): Task {
  return {
    id: 't1',
    teamId: 'airlab',
    seasonId: 'season',
    title: 'Hafta 9: CNN',
    description: 'CNN ile görüntü sınıflandırma.',
    dueAt: '2026-12-08T20:59:00Z',
    closeAt: null,
    submissionType: 'file',
    maxScore: 10,
    leadersIncluded: false,
    status: 'published',
    publishedAt: '2026-12-01T10:00:00Z',
    scope: [],
    people: [],
    createdBy: 'lead',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    can: { manage: true, review: true, self: false, readAssignments: true },
    counts: counts(),
    mine: null,
    ...over,
  };
}

export function line(over: Partial<AssignmentLine> = {}): AssignmentLine {
  return {
    ...assignment(),
    firstName: 'Ege',
    lastName: 'Kurt',
    erased: false,
    canReview: true,
    ...over,
  };
}

export function submission(over: Partial<Submission> = {}): Submission {
  return {
    id: 's1',
    version: 1,
    kind: 'file',
    files: [
      {
        mediaId: 'm1',
        name: 'cnn-rapor.pdf',
        type: 'application/pdf',
        size: 1_258_291,
        scan: 'clean',
      },
    ],
    links: [],
    text: '',
    late: false,
    submittedAt: '2026-12-02T18:40:00Z',
    contentRemoved: false,
    ...over,
  };
}

export function detail(over: Partial<AssignmentDetail> = {}): AssignmentDetail {
  return {
    ...line(),
    submissions: [],
    can: { submit: false, review: false, comment: false },
    ...over,
  };
}
